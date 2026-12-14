"""Tokens, password hashing and the require_auth decorator."""

import hashlib
import secrets
import uuid
from datetime import datetime, timezone
from functools import wraps

import bcrypt
import jwt
from bson import ObjectId
from bson.errors import InvalidId
from flask import current_app, g, request

from .errors import bad_request, unauthorized


def utcnow():
    return datetime.now(timezone.utc)


def iso(value):
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def as_aware(value):
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def parse_object_id(value, what="id"):
    try:
        return ObjectId(value)
    except (InvalidId, TypeError):
        raise bad_request(f"Invalid {what}", "invalid_id")


# Passwords
def hash_password(password):
    rounds = current_app.config["BCRYPT_ROUNDS"]
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(rounds))


def check_password(password, hashed):
    if isinstance(hashed, str):
        hashed = hashed.encode("utf-8")
    try:
        return bcrypt.checkpw(password.encode("utf-8"), hashed)
    except ValueError:
        return False


# Opaque tokens (email links, refresh tokens): only the hash is stored
def new_opaque_token():
    return secrets.token_urlsafe(32)


def hash_token(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


# Access tokens (JWT)
def create_access_token(user):
    now = utcnow()
    payload = {
        "sub": str(user["_id"]),
        "usr": user["username"],
        "typ": "access",
        "iat": now,
        "exp": now + current_app.config["ACCESS_TOKEN_TTL"],
        "jti": uuid.uuid4().hex,
    }
    return jwt.encode(payload, current_app.config["JWT_SECRET"], algorithm="HS256")


def decode_access_token(token):
    try:
        payload = jwt.decode(
            token,
            current_app.config["JWT_SECRET"],
            algorithms=["HS256"],
            options={"require": ["sub", "usr", "exp", "typ"]},
        )
    except jwt.ExpiredSignatureError:
        raise unauthorized("Session expired", "token_expired")
    except jwt.PyJWTError:
        raise unauthorized("Invalid token", "invalid_token")
    if payload.get("typ") != "access":
        raise unauthorized("Invalid token", "invalid_token")
    return {"id": payload["sub"], "username": payload["usr"]}


def _bearer_token():
    header = request.headers.get("Authorization", "")
    if header.startswith("Bearer "):
        return header[7:].strip()
    return None


def require_auth(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        token = _bearer_token()
        if not token:
            raise unauthorized()
        g.user = decode_access_token(token)
        return view(*args, **kwargs)

    return wrapper
