"""Room helpers used by several routes."""

import logging

from ..db import db
from ..extensions import socketio
from .access import invalidate_room

log = logging.getLogger(__name__)


def delete_file_record(file_doc):
    try:
        db.fs.delete(file_doc["gridId"])
    except Exception:
        log.warning("GridFS object %s already gone", file_doc.get("gridId"))
    db.files.delete_one({"_id": file_doc["_id"]})


def delete_room(room_id):
    """Delete a room and everything stored for it."""
    for file_doc in db.files.find({"roomId": room_id}, {"gridId": 1}):
        delete_file_record(file_doc)
    db.messages.delete_many({"roomId": room_id})
    db.room_keys.delete_many({"roomId": room_id})
    db.join_requests.delete_many({"roomId": room_id})
    db.rooms.delete_one({"roomId": room_id})
    invalidate_room(room_id)
    socketio.emit("room_deleted", {"roomId": room_id}, to=room_id)


def remove_member_record(room_id, username):
    db.rooms.update_one({"roomId": room_id}, {"$pull": {"members": username}})
    db.room_keys.delete_many({"roomId": room_id, "username": username})
    invalidate_room(room_id)
