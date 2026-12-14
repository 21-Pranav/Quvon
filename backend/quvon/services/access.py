"""Room membership and ownership checks, shared by HTTP routes and sockets.

When REDIS_URL is set, member lists are cached for 60 seconds and the cache is
cleared on every membership change, so all servers see changes immediately.
"""

import json
import logging

from flask import current_app

from ..db import db
from ..errors import forbidden, not_found

log = logging.getLogger(__name__)

_CACHE_TTL = 60


def _redis():
    return current_app.extensions.get("quvon_redis")


def _cache_key(room_id):
    return f"quvon:room:{room_id}:access"


def get_room_access(room_id):
    """Return {"owner": str, "members": [str]} or None if the room doesn't exist."""
    r = _redis()
    if r is not None:
        try:
            cached = r.get(_cache_key(room_id))
            if cached:
                return json.loads(cached)
        except Exception:
            log.warning("Redis read failed; falling back to MongoDB")
    room = db.rooms.find_one({"roomId": room_id}, {"owner": 1, "members": 1, "_id": 0})
    if not room:
        return None
    access = {"owner": room["owner"], "members": room.get("members", [])}
    if r is not None:
        try:
            r.setex(_cache_key(room_id), _CACHE_TTL, json.dumps(access))
        except Exception:
            log.warning("Redis write failed")
    return access


def invalidate_room(room_id):
    r = _redis()
    if r is not None:
        try:
            r.delete(_cache_key(room_id))
        except Exception:
            log.warning("Redis delete failed")


def is_member(room_id, username):
    access = get_room_access(room_id)
    return bool(access) and username in access["members"]


def assert_member(room_id, username):
    access = get_room_access(room_id)
    if not access:
        raise not_found("Room not found", "room_not_found")
    if username not in access["members"]:
        raise forbidden("You are not a member of this room", "not_member")
    return access


def assert_owner(room_id, username):
    access = get_room_access(room_id)
    if not access:
        raise not_found("Room not found", "room_not_found")
    if access["owner"] != username:
        raise forbidden("Only the room owner can do this", "not_owner")
    return access
