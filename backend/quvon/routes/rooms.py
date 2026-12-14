"""Rooms, membership, room keys and join requests."""

from flask import Blueprint, current_app, g
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from ..db import db
from ..errors import bad_request, conflict, forbidden, not_found
from ..extensions import limiter, socketio
from ..security import iso, parse_object_id, require_auth, utcnow
from ..services.access import assert_member, assert_owner, get_room_access, invalidate_room
from ..services.rooms import delete_room, remove_member_record
from ..validation import (
    ApproveBody,
    CreateRoomBody,
    RotateBody,
    check_room_id,
    check_username,
    page_args,
    parse_json,
)

bp = Blueprint("rooms", __name__)
requests_bp = Blueprint("join_requests", __name__)


def _room_summary(room):
    return {
        "roomId": room["roomId"],
        "roomName": room.get("roomName") or "Unnamed room",
        "owner": room["owner"],
        "memberCount": len(room.get("members", [])),
        "keyVersion": room.get("keyVersion", 1),
        "createdAt": iso(room.get("createdAt")),
    }


def _request_out(req, room_name=None):
    out = {
        "id": str(req["_id"]),
        "roomId": req["roomId"],
        "username": req["username"],
        "status": req["status"],
        "createdAt": iso(req.get("createdAt")),
    }
    if room_name is not None:
        out["roomName"] = room_name
    return out


# ---------------------------------------------------------------- rooms


@bp.post("")
@require_auth
@limiter.limit("30 per hour")
def create_room():
    body = parse_json(CreateRoomBody)
    username = g.user["username"]
    now = utcnow()
    room_id = body.roomId
    room = {
        "roomId": room_id,
        "roomName": body.roomName,
        "owner": username,
        "members": [username],
        "keyVersion": 1,
        "createdAt": now,
    }
    try:
        db.rooms.insert_one(room)
    except DuplicateKeyError:
        raise conflict("That room id is taken, try again", "room_id_taken")

    db.room_keys.insert_one(
        {
            "roomId": room_id,
            "username": username,
            "version": 1,
            "envelope": body.envelope.model_dump(),
            "createdAt": now,
        }
    )
    return {"room": _room_summary(room)}, 201


@bp.get("")
@require_auth
def my_rooms():
    limit, before = page_args(default=50, maximum=100)
    query = {"members": g.user["username"]}
    if before:
        query["_id"] = {"$lt": parse_object_id(before, "cursor")}
    rooms = list(
        db.rooms.find(
            query,
            {"roomId": 1, "roomName": 1, "owner": 1, "members": 1, "keyVersion": 1, "createdAt": 1},
        )
        .sort("_id", -1)
        .limit(limit + 1)
    )
    has_more = len(rooms) > limit
    rooms = rooms[:limit]
    return {
        "rooms": [_room_summary(r) for r in rooms],
        "nextCursor": str(rooms[-1]["_id"]) if has_more else None,
    }


@bp.get("/<room_id>/preview")
@require_auth
def preview(room_id):
    """What a non-member may see before asking to join."""
    check_room_id(room_id)
    room = db.rooms.find_one({"roomId": room_id}, {"roomName": 1, "owner": 1, "members": 1})
    if not room:
        raise not_found("Room not found", "room_not_found")
    username = g.user["username"]
    pending = db.join_requests.find_one(
        {"roomId": room_id, "username": username, "status": "pending"}, {"_id": 1}
    )
    return {
        "roomId": room_id,
        "roomName": room.get("roomName") or "Unnamed room",
        "owner": room["owner"],
        "isMember": username in room.get("members", []),
        "hasPendingRequest": bool(pending),
    }


@bp.get("/<room_id>")
@require_auth
def room_detail(room_id):
    check_room_id(room_id)
    username = g.user["username"]
    assert_member(room_id, username)
    room = db.rooms.find_one({"roomId": room_id})
    envelopes = [
        {"version": k["version"], "envelope": k["envelope"]}
        for k in db.room_keys.find(
            {"roomId": room_id, "username": username}, {"version": 1, "envelope": 1}
        ).sort("version", 1)
    ]
    return {
        "room": {
            **_room_summary(room),
            "members": room.get("members", []),
            "isOwner": room["owner"] == username,
        },
        "envelopes": envelopes,
    }


@bp.delete("/<room_id>")
@require_auth
def remove_room(room_id):
    check_room_id(room_id)
    assert_owner(room_id, g.user["username"])
    delete_room(room_id)
    return {"message": "Room deleted"}


@bp.post("/<room_id>/leave")
@require_auth
def leave_room(room_id):
    check_room_id(room_id)
    username = g.user["username"]
    access = assert_member(room_id, username)
    if access["owner"] == username:
        raise bad_request("The owner can't leave; delete the room instead", "owner_cannot_leave")
    remove_member_record(room_id, username)
    socketio.emit("member_left", {"roomId": room_id, "username": username}, to=room_id)
    return {"message": "You left the room"}


@bp.post("/<room_id>/members/<member>/remove")
@require_auth
def remove_member(room_id, member):
    """Owner removes a member and rotates the room key in the same step.

    The body carries the new key version wrapped for every remaining member, so the
    removed member can't read anything sent after this point.
    """
    check_room_id(room_id)
    member = check_username(member)
    owner = g.user["username"]
    access = assert_owner(room_id, owner)
    if member == owner:
        raise bad_request("The owner can't be removed", "cannot_remove_owner")
    if member not in access["members"]:
        raise not_found("That user isn't a member", "not_member")

    body = parse_json(RotateBody)
    remaining = set(access["members"]) - {member}
    if set(body.envelopes) != remaining:
        raise bad_request("Provide a new key envelope for every remaining member", "envelopes_mismatch")

    room = db.rooms.find_one_and_update(
        {"roomId": room_id, "keyVersion": body.newVersion - 1, "members": member},
        {"$set": {"keyVersion": body.newVersion}, "$pull": {"members": member}},
        return_document=ReturnDocument.AFTER,
    )
    if not room:
        raise conflict("The room changed while you were editing it. Reload and try again.", "stale_room")

    db.room_keys.delete_many({"roomId": room_id, "username": member})
    now = utcnow()
    db.room_keys.insert_many(
        [
            {
                "roomId": room_id,
                "username": name,
                "version": body.newVersion,
                "envelope": env.model_dump(),
                "createdAt": now,
            }
            for name, env in body.envelopes.items()
        ]
    )
    invalidate_room(room_id)
    socketio.emit("member_removed", {"roomId": room_id, "username": member}, to=f"user:{member}")
    socketio.emit(
        "room_key_rotated",
        {"roomId": room_id, "keyVersion": body.newVersion, "removed": member},
        to=room_id,
    )
    return {"room": _room_summary(room)}


# ---------------------------------------------------------- messages / files


@bp.get("/<room_id>/messages")
@require_auth
def room_messages(room_id):
    from .messages import list_messages

    check_room_id(room_id)
    assert_member(room_id, g.user["username"])
    return list_messages(room_id)


@bp.get("/<room_id>/files")
@require_auth
def room_files(room_id):
    from .files import list_files

    check_room_id(room_id)
    assert_member(room_id, g.user["username"])
    return list_files(room_id)


@bp.post("/<room_id>/files")
@require_auth
@limiter.limit("30 per hour")
def upload_file(room_id):
    from .files import save_upload

    check_room_id(room_id)
    assert_member(room_id, g.user["username"])
    return save_upload(room_id)


# ------------------------------------------------------------ join requests


@bp.post("/<room_id>/join-requests")
@require_auth
@limiter.limit("20 per hour")
def create_join_request(room_id):
    check_room_id(room_id)
    username = g.user["username"]
    access = get_room_access(room_id)
    if not access:
        raise not_found("Room not found", "room_not_found")
    if username in access["members"]:
        raise conflict("You're already a member", "already_member")
    req = {"roomId": room_id, "username": username, "status": "pending", "createdAt": utcnow()}
    try:
        req["_id"] = db.join_requests.insert_one(req).inserted_id
    except DuplicateKeyError:
        raise conflict("You already asked to join this room", "request_exists")
    socketio.emit("join_request_created", _request_out(req), to=f"user:{access['owner']}")
    return {"request": _request_out(req)}, 201


@bp.get("/<room_id>/join-requests")
@require_auth
def room_join_requests(room_id):
    check_room_id(room_id)
    assert_owner(room_id, g.user["username"])
    reqs = db.join_requests.find({"roomId": room_id, "status": "pending"}).sort("_id", 1).limit(200)
    return {"requests": [_request_out(r) for r in reqs]}


@requests_bp.get("/mine")
@require_auth
def my_requests():
    reqs = list(
        db.join_requests.find({"username": g.user["username"], "status": "pending"})
        .sort("_id", -1)
        .limit(100)
    )
    names = {
        r["roomId"]: r.get("roomName")
        for r in db.rooms.find({"roomId": {"$in": [q["roomId"] for q in reqs]}}, {"roomId": 1, "roomName": 1})
    }
    return {"requests": [_request_out(r, names.get(r["roomId"]) or "Unnamed room") for r in reqs]}


@requests_bp.get("/incoming")
@require_auth
def incoming_requests():
    """Pending requests for every room the caller owns (dashboard)."""
    owned = list(db.rooms.find({"owner": g.user["username"]}, {"roomId": 1, "roomName": 1}))
    names = {r["roomId"]: r.get("roomName") or "Unnamed room" for r in owned}
    reqs = db.join_requests.find({"roomId": {"$in": list(names)}, "status": "pending"}).sort("_id", 1).limit(200)
    return {"requests": [_request_out(r, names[r["roomId"]]) for r in reqs]}


def _owned_pending_request(request_id):
    req = db.join_requests.find_one({"_id": parse_object_id(request_id, "request id")})
    if not req:
        raise not_found("Request not found", "request_not_found")
    assert_owner(req["roomId"], g.user["username"])
    if req["status"] != "pending":
        raise conflict("This request was already handled", "request_handled")
    return req


@requests_bp.post("/<request_id>/approve")
@require_auth
def approve(request_id):
    """Approve a request and store the room key wrapped for the new member, in one call."""
    body = parse_json(ApproveBody)
    req = _owned_pending_request(request_id)
    room_id, username = req["roomId"], req["username"]
    room = db.rooms.find_one({"roomId": room_id}, {"keyVersion": 1, "members": 1})
    versions = {int(v) for v in body.envelopes}
    if versions != set(range(1, room.get("keyVersion", 1) + 1)):
        raise bad_request("Provide an envelope for every key version of the room", "envelopes_mismatch")
    if len(room.get("members", [])) >= current_app.config["MAX_ROOM_MEMBERS"]:
        raise forbidden("This room is full", "room_full")

    claimed = db.join_requests.find_one_and_update(
        {"_id": req["_id"], "status": "pending"},
        {"$set": {"status": "approved", "decidedAt": utcnow()}},
    )
    if not claimed:
        raise conflict("This request was already handled", "request_handled")

    now = utcnow()
    db.room_keys.delete_many({"roomId": room_id, "username": username})
    db.room_keys.insert_many(
        [
            {
                "roomId": room_id,
                "username": username,
                "version": int(v),
                "envelope": env.model_dump(),
                "createdAt": now,
            }
            for v, env in body.envelopes.items()
        ]
    )
    db.rooms.update_one({"roomId": room_id}, {"$addToSet": {"members": username}})
    invalidate_room(room_id)
    socketio.emit("join_request_decided", {"roomId": room_id, "status": "approved"}, to=f"user:{username}")
    socketio.emit("member_joined", {"roomId": room_id, "username": username}, to=room_id)
    return {"message": "Request approved"}


@requests_bp.post("/<request_id>/reject")
@require_auth
def reject(request_id):
    req = _owned_pending_request(request_id)
    db.join_requests.update_one(
        {"_id": req["_id"], "status": "pending"},
        {"$set": {"status": "rejected", "decidedAt": utcnow()}},
    )
    socketio.emit(
        "join_request_decided",
        {"roomId": req["roomId"], "status": "rejected"},
        to=f"user:{req['username']}",
    )
    return {"message": "Request rejected"}


@requests_bp.delete("/<request_id>")
@require_auth
def cancel(request_id):
    result = db.join_requests.delete_one(
        {
            "_id": parse_object_id(request_id, "request id"),
            "username": g.user["username"],
            "status": "pending",
        }
    )
    if result.deleted_count == 0:
        raise not_found("Request not found", "request_not_found")
    return {"message": "Request cancelled"}
