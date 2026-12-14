"""Socket.IO events. Every connection must present a valid access token, and every
room event checks membership on the server.

Client -> server events (all return an ack {ok, error?, ...}):
  join_room     {roomId}
  leave_room    {roomId}
  send_message  {roomId, ciphertext, iv, signature, keyVersion, clientMsgId, sentAt}

Server -> client events:
  receive_message, message_deleted, file_shared, file_deleted,
  join_request_created, join_request_decided, member_joined, member_left,
  member_removed, room_key_rotated, room_deleted, force_logout
"""

import logging
import time

from flask import request
from flask_socketio import ConnectionRefusedError, join_room, leave_room
from pydantic import ValidationError
from pymongo.errors import DuplicateKeyError

from .db import db
from .errors import ApiError
from .extensions import socketio
from .routes.messages import message_out
from .security import decode_access_token, utcnow
from .services.access import is_member
from .validation import ROOM_ID_RE, MessageBody

log = logging.getLogger(__name__)

# Per-connection state lives on the server process that holds the connection.
_conn = {}

RATE_PER_SECOND = 5
RATE_BURST = 10


def _user():
    state = _conn.get(request.sid)
    return state["user"] if state else None


def _allow(sid):
    """Token bucket: about 5 messages per second with bursts of 10."""
    state = _conn.get(sid)
    if state is None:
        return False
    now = time.monotonic()
    tokens = min(RATE_BURST, state["tokens"] + (now - state["stamp"]) * RATE_PER_SECOND)
    state["stamp"] = now
    if tokens < 1:
        state["tokens"] = tokens
        return False
    state["tokens"] = tokens - 1
    return True


def _fail(code, message):
    return {"ok": False, "error": {"code": code, "message": message}}


def register_socket_events():
    @socketio.on("connect")
    def on_connect(auth=None):
        token = (auth or {}).get("token") if isinstance(auth, dict) else None
        if not token:
            raise ConnectionRefusedError("unauthorized")
        try:
            user = decode_access_token(token)
        except ApiError as error:
            raise ConnectionRefusedError(error.code)
        _conn[request.sid] = {"user": user, "tokens": RATE_BURST, "stamp": time.monotonic()}
        join_room(f"user:{user['username']}")

    @socketio.on("disconnect")
    def on_disconnect(*_args):
        _conn.pop(request.sid, None)

    @socketio.on("join_room")
    def on_join(data):
        user = _user()
        room_id = (data or {}).get("roomId", "") if isinstance(data, dict) else ""
        if not user:
            return _fail("unauthorized", "Not signed in")
        if not ROOM_ID_RE.match(room_id):
            return _fail("invalid_id", "Invalid room id")
        if not is_member(room_id, user["username"]):
            return _fail("not_member", "You are not a member of this room")
        join_room(room_id)
        return {"ok": True}

    @socketio.on("leave_room")
    def on_leave(data):
        room_id = (data or {}).get("roomId", "") if isinstance(data, dict) else ""
        if ROOM_ID_RE.match(room_id):
            leave_room(room_id)
        return {"ok": True}

    @socketio.on("send_message")
    def on_send(data):
        user = _user()
        if not user:
            return _fail("unauthorized", "Not signed in")
        if not _allow(request.sid):
            return _fail("rate_limited", "You're sending messages too fast")
        try:
            body = MessageBody.model_validate(data if isinstance(data, dict) else {})
        except ValidationError:
            return _fail("validation_error", "Invalid message")
        if not is_member(body.roomId, user["username"]):
            return _fail("not_member", "You are not a member of this room")
        room = db.rooms.find_one({"roomId": body.roomId}, {"keyVersion": 1})
        if body.keyVersion != room.get("keyVersion", 1):
            return _fail("stale_key", "The room key changed. Reload the room.")

        doc = {
            "roomId": body.roomId,
            "sender": user["username"],
            "senderId": user["id"],
            "ciphertext": body.ciphertext,
            "iv": body.iv,
            "signature": body.signature,
            "keyVersion": body.keyVersion,
            "clientMsgId": body.clientMsgId,
            "sentAt": body.sentAt,
            "createdAt": utcnow(),
        }
        try:
            doc["_id"] = db.messages.insert_one(doc).inserted_id
        except DuplicateKeyError:
            # Same message sent again after a reconnect: return the saved copy
            existing = db.messages.find_one({"senderId": user["id"], "clientMsgId": body.clientMsgId})
            return {"ok": True, "message": message_out(existing), "duplicate": True}

        out = message_out(doc)
        socketio.emit("receive_message", out, to=body.roomId)
        return {"ok": True, "message": out}
