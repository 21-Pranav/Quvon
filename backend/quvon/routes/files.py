"""Encrypted file storage in MongoDB GridFS.

Files arrive already encrypted by the browser; the server never sees plaintext.
Uploads are streamed into GridFS in chunks while their SHA-256 is checked against
the hash the sender signed. Downloads are streamed back in chunks.
"""

import hashlib

from flask import Blueprint, Response, current_app, g, request

from ..db import db
from ..errors import bad_request, forbidden, not_found
from ..extensions import socketio
from ..security import iso, parse_object_id, require_auth, utcnow
from ..services.access import assert_member, get_room_access
from ..services.rooms import delete_file_record
from ..validation import FileForm, page_args

bp = Blueprint("files", __name__)

CHUNK = 256 * 1024


def file_out(doc):
    return {
        "id": str(doc["_id"]),
        "roomId": doc["roomId"],
        "sender": doc["sender"],
        "encryptedFilename": doc["encryptedFilename"],
        "fileNameIV": doc["fileNameIV"],
        "iv": doc["iv"],
        "signature": doc["signature"],
        "contentHash": doc["contentHash"],
        "keyVersion": doc.get("keyVersion", 1),
        "size": doc.get("size"),
        "createdAt": iso(doc.get("createdAt")),
    }


def list_files(room_id):
    limit, before = page_args(default=50, maximum=100)
    query = {"roomId": room_id}
    if before:
        query["_id"] = {"$lt": parse_object_id(before, "cursor")}
    docs = list(db.files.find(query).sort("_id", -1).limit(limit + 1))
    has_more = len(docs) > limit
    docs = docs[:limit]
    return {"files": [file_out(d) for d in docs], "nextCursor": str(docs[-1]["_id"]) if has_more else None}


def save_upload(room_id):
    upload = request.files.get("file")
    if upload is None:
        raise bad_request("No file was sent", "file_missing")
    meta = FileForm.model_validate(request.form.to_dict())
    max_bytes = current_app.config["MAX_FILE_MB"] * 1024 * 1024

    digest = hashlib.sha256()
    size = 0
    grid_in = db.fs.new_file(metadata={"roomId": room_id})
    try:
        while True:
            chunk = upload.stream.read(CHUNK)
            if not chunk:
                break
            size += len(chunk)
            if size > max_bytes:
                raise bad_request(f"Files can be at most {current_app.config['MAX_FILE_MB']} MB", "too_large")
            digest.update(chunk)
            grid_in.write(chunk)
        grid_in.close()
    except Exception:
        for cleanup in (grid_in.abort, lambda: db.fs.delete(grid_in._id)):
            try:
                cleanup()
            except Exception:
                pass
        raise

    if size == 0 or digest.hexdigest() != meta.contentHash:
        db.fs.delete(grid_in._id)
        raise bad_request("The file doesn't match its signed hash", "hash_mismatch")

    doc = {
        "roomId": room_id,
        "sender": g.user["username"],
        "gridId": grid_in._id,
        "encryptedFilename": meta.encryptedFilename,
        "fileNameIV": meta.fileNameIV,
        "iv": meta.iv,
        "signature": meta.signature,
        "contentHash": meta.contentHash,
        "keyVersion": meta.keyVersion,
        "size": size,
        "createdAt": utcnow(),
    }
    doc["_id"] = db.files.insert_one(doc).inserted_id
    out = file_out(doc)
    socketio.emit("file_shared", out, to=room_id)
    return {"file": out}, 201


def _member_file(file_id):
    doc = db.files.find_one({"_id": parse_object_id(file_id, "file id")})
    if not doc:
        raise not_found("File not found", "file_not_found")
    assert_member(doc["roomId"], g.user["username"])
    return doc


@bp.get("/<file_id>/download")
@require_auth
def download(file_id):
    doc = _member_file(file_id)
    grid_out = db.fs.get(doc["gridId"])

    def stream():
        while True:
            chunk = grid_out.read(CHUNK)
            if not chunk:
                break
            yield chunk

    return Response(
        stream(),
        mimetype="application/octet-stream",
        headers={
            "Content-Length": str(grid_out.length),
            "Content-Disposition": 'attachment; filename="encrypted.bin"',
            "Cache-Control": "private, no-store",
        },
    )


@bp.delete("/<file_id>")
@require_auth
def delete(file_id):
    doc = _member_file(file_id)
    access = get_room_access(doc["roomId"])
    username = g.user["username"]
    if username not in (doc["sender"], access["owner"]):
        raise forbidden("Only the sender or the room owner can delete this file", "not_allowed")
    delete_file_record(doc)
    socketio.emit("file_deleted", {"roomId": doc["roomId"], "id": file_id}, to=doc["roomId"])
    return {"message": "Deleted"}
