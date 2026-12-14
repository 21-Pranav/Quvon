from flask import Blueprint, request

from ..db import db
from ..errors import bad_request
from ..security import require_auth
from ..validation import USERNAME_RE

bp = Blueprint("users", __name__)


@bp.get("/keys")
@require_auth
def public_keys():
    """Public keys for up to 100 users in one request: /users/keys?u=alice,bob"""
    names = {n.strip().lower() for n in request.args.get("u", "").split(",") if n.strip()}
    if not names:
        raise bad_request("Pass usernames as ?u=name1,name2", "missing_usernames")
    if len(names) > 100:
        raise bad_request("At most 100 usernames per request", "too_many")
    names = [n for n in names if USERNAME_RE.match(n)]
    keys = {
        u["username"]: {"publicKey": u["publicKey"], "signPublicKey": u["signPublicKey"]}
        for u in db.users.find(
            {"username": {"$in": names}},
            {"username": 1, "publicKey": 1, "signPublicKey": 1, "_id": 0},
        )
    }
    # Public keys change rarely; let the browser reuse them for a few minutes
    return {"keys": keys}, 200, {"Cache-Control": "private, max-age=300"}
