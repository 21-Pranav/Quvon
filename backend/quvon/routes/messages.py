from flask import Blueprint, g

from ..db import db
from ..errors import not_found
from ..extensions import socketio
from ..security import iso, parse_object_id, require_auth
from ..validation import page_args

bp = Blueprint("messages", __name__)


def message_out(msg):
    return {
        "id": str(msg["_id"]),
        "roomId": msg["roomId"],
        "sender": msg["sender"],
        "ciphertext": msg["ciphertext"],
        "iv": msg["iv"],
        "signature": msg["signature"],
        "keyVersion": msg.get("keyVersion", 1),
        "clientMsgId": msg.get("clientMsgId"),
        "sentAt": msg.get("sentAt"),
        "createdAt": iso(msg.get("createdAt")),
    }


def list_messages(room_id):
    """Newest first, 50 at a time. Pass ?before=<id> for older pages."""
    limit, before = page_args(default=50, maximum=100)
    query = {"roomId": room_id}
    if before:
        query["_id"] = {"$lt": parse_object_id(before, "cursor")}
    docs = list(db.messages.find(query).sort("_id", -1).limit(limit + 1))
    has_more = len(docs) > limit
    docs = docs[:limit]
    return {
        "messages": [message_out(m) for m in docs],
        "nextCursor": str(docs[-1]["_id"]) if has_more else None,
    }


@bp.delete("/<message_id>")
@require_auth
def delete_message(message_id):
    msg = db.messages.find_one_and_delete(
        {"_id": parse_object_id(message_id, "message id"), "sender": g.user["username"]}
    )
    if not msg:
        raise not_found("Message not found", "message_not_found")
    socketio.emit("message_deleted", {"roomId": msg["roomId"], "id": message_id}, to=msg["roomId"])
    return {"message": "Deleted"}
