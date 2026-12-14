"""Registration, email verification, login, sessions and password reset."""

import uuid

from flask import Blueprint, current_app, g, request
from pymongo.errors import DuplicateKeyError

from ..db import db
from ..errors import ApiError, bad_request, conflict, forbidden, unauthorized
from ..extensions import limiter, socketio
from ..security import (
    as_aware,
    check_password,
    create_access_token,
    hash_password,
    hash_token,
    iso,
    new_opaque_token,
    require_auth,
    utcnow,
)
from ..services import email as mail
from ..services.rooms import delete_file_record, delete_room, remove_member_record
from ..validation import (
    ChangePasswordBody,
    DeleteAccountBody,
    EmailBody,
    LoginBody,
    RefreshBody,
    RegisterBody,
    ResetPasswordBody,
    TokenBody,
    parse_json,
)

bp = Blueprint("auth", __name__)

GENERIC_EMAIL_REPLY = {"message": "If that email is registered, we've sent a link to it."}


_DUMMY = {}


def _dummy_hash():
    rounds = current_app.config["BCRYPT_ROUNDS"]
    if rounds not in _DUMMY:
        _DUMMY[rounds] = hash_password(uuid.uuid4().hex)
    return _DUMMY[rounds]


def public_user(user):
    return {
        "id": str(user["_id"]),
        "username": user["username"],
        "email": user["email"],
        "emailVerified": user.get("emailVerified", False),
        "publicKey": user["publicKey"],
        "signPublicKey": user["signPublicKey"],
        "createdAt": iso(user.get("createdAt")),
    }


def _email_key():
    data = request.get_json(silent=True) or {}
    return str(data.get("email", "")).strip().lower() or request.remote_addr


def _issue_link_token(user, kind):
    """Create a one-time token for an email link. Older tokens of the same kind are removed."""
    ttl = current_app.config["VERIFY_TOKEN_TTL" if kind == "verify" else "RESET_TOKEN_TTL"]
    db.auth_tokens.delete_many({"userId": user["_id"], "type": kind})
    token = new_opaque_token()
    db.auth_tokens.insert_one(
        {
            "tokenHash": hash_token(token),
            "userId": user["_id"],
            "type": kind,
            "createdAt": utcnow(),
            "expiresAt": utcnow() + ttl,
        }
    )
    page = "verify-email" if kind == "verify" else "reset-password"
    return f"{current_app.config['FRONTEND_URL']}/{page}?token={token}"


def _consume_link_token(token, kind):
    doc = db.auth_tokens.find_one_and_delete({"tokenHash": hash_token(token), "type": kind})
    if not doc or as_aware(doc["expiresAt"]) < utcnow():
        raise bad_request("This link is invalid or has expired", "invalid_or_expired_token")
    return doc


def _new_session(user, family=None):
    token = new_opaque_token()
    db.sessions.insert_one(
        {
            "tokenHash": hash_token(token),
            "userId": user["_id"],
            "family": family or uuid.uuid4().hex,
            "revoked": False,
            "createdAt": utcnow(),
            "expiresAt": utcnow() + current_app.config["REFRESH_TOKEN_TTL"],
            "userAgent": request.headers.get("User-Agent", "")[:200],
        }
    )
    return token


def _token_response(user, family=None):
    return {
        "accessToken": create_access_token(user),
        "refreshToken": _new_session(user, family),
        "expiresIn": int(current_app.config["ACCESS_TOKEN_TTL"].total_seconds()),
        "user": public_user(user),
    }


def _sign_out_everywhere(user):
    db.sessions.delete_many({"userId": user["_id"]})
    socketio.emit("force_logout", {"reason": "password_changed"}, to=f"user:{user['username']}")


@bp.post("/register")
@limiter.limit("5 per hour")
def register():
    body = parse_json(RegisterBody)
    if db.users.find_one({"username": body.username}, {"_id": 1}):
        raise conflict("That username is taken", "username_taken")
    if db.users.find_one({"email": body.email}, {"_id": 1}):
        raise conflict("An account with that email already exists", "email_taken")

    verified = not current_app.config["REQUIRE_EMAIL_VERIFICATION"]
    user = {
        "username": body.username,
        "email": body.email,
        "password": hash_password(body.password),
        "publicKey": body.publicKey,
        "signPublicKey": body.signPublicKey,
        "emailVerified": verified,
        "emailVerifiedAt": utcnow() if verified else None,
        "failedLogins": 0,
        "lockedUntil": None,
        "createdAt": utcnow(),
        "lastLoginAt": None,
    }
    try:
        user["_id"] = db.users.insert_one(user).inserted_id
    except DuplicateKeyError:
        raise conflict("That username or email is already registered", "already_registered")

    if not verified:
        mail.send_verification_email(user["email"], _issue_link_token(user, "verify"))
    return {
        "message": "Account created. Check your email to verify it."
        if not verified
        else "Account created.",
        "emailVerificationRequired": not verified,
    }, 201


@bp.post("/verify-email")
@limiter.limit("20 per hour")
def verify_email():
    body = parse_json(TokenBody)
    doc = _consume_link_token(body.token, "verify")
    db.users.update_one(
        {"_id": doc["userId"]},
        {"$set": {"emailVerified": True, "emailVerifiedAt": utcnow()}},
    )
    return {"message": "Email verified. You can now log in."}


@bp.post("/resend-verification")
@limiter.limit("3 per hour", key_func=_email_key)
@limiter.limit("10 per hour")
def resend_verification():
    body = parse_json(EmailBody)
    user = db.users.find_one({"email": body.email})
    if user and not user.get("emailVerified"):
        mail.send_verification_email(user["email"], _issue_link_token(user, "verify"))
    return GENERIC_EMAIL_REPLY


@bp.post("/login")
@limiter.limit("20 per hour", key_func=_email_key)
@limiter.limit("10 per minute")
def login():
    body = parse_json(LoginBody)
    cfg = current_app.config
    user = db.users.find_one({"email": body.email})
    if not user:
        # Spend similar time as a real check so timing doesn't reveal accounts
        check_password(body.password, _dummy_hash())
        raise unauthorized("Invalid email or password", "invalid_credentials")

    locked_until = as_aware(user.get("lockedUntil"))
    if locked_until and locked_until > utcnow():
        raise ApiError(429, "account_locked", "Too many failed attempts. Try again in 15 minutes.")

    if not check_password(body.password, user["password"]):
        failed = user.get("failedLogins", 0) + 1
        update = {"failedLogins": failed}
        if failed >= cfg["MAX_FAILED_LOGINS"]:
            update = {"failedLogins": 0, "lockedUntil": utcnow() + cfg["LOCKOUT_TIME"]}
        db.users.update_one({"_id": user["_id"]}, {"$set": update})
        raise unauthorized("Invalid email or password", "invalid_credentials")

    if not user.get("emailVerified"):
        raise forbidden("Verify your email before logging in", "email_not_verified")

    db.users.update_one(
        {"_id": user["_id"]},
        {"$set": {"failedLogins": 0, "lockedUntil": None, "lastLoginAt": utcnow()}},
    )
    return _token_response(user)


@bp.post("/refresh")
@limiter.limit("60 per minute")
def refresh():
    body = parse_json(RefreshBody)
    token_hash = hash_token(body.refreshToken)
    session = db.sessions.find_one({"tokenHash": token_hash})
    if not session or as_aware(session["expiresAt"]) < utcnow():
        raise unauthorized("Session expired", "session_expired")
    if session.get("revoked"):
        # An old refresh token was used again: assume it was stolen and end the whole family
        db.sessions.delete_many({"family": session["family"]})
        raise unauthorized("Session expired", "session_reused")

    claimed = db.sessions.update_one(
        {"_id": session["_id"], "revoked": False},
        {"$set": {"revoked": True, "rotatedAt": utcnow()}},
    )
    if claimed.modified_count != 1:
        raise unauthorized("Session expired", "session_reused")

    user = db.users.find_one({"_id": session["userId"]})
    if not user:
        raise unauthorized("Session expired", "session_expired")
    return _token_response(user, family=session["family"])


@bp.post("/logout")
def logout():
    data = request.get_json(silent=True) or {}
    token = data.get("refreshToken")
    if isinstance(token, str) and token:
        session = db.sessions.find_one({"tokenHash": hash_token(token)}, {"family": 1})
        if session:
            db.sessions.delete_many({"family": session["family"]})
    return {"message": "Logged out"}


@bp.post("/forgot-password")
@limiter.limit("3 per hour", key_func=_email_key)
@limiter.limit("10 per hour")
def forgot_password():
    body = parse_json(EmailBody)
    user = db.users.find_one({"email": body.email})
    if user and user.get("emailVerified"):
        mail.send_reset_email(user["email"], _issue_link_token(user, "reset"))
    return GENERIC_EMAIL_REPLY


@bp.post("/reset-password")
@limiter.limit("10 per hour")
def reset_password():
    body = parse_json(ResetPasswordBody)
    doc = _consume_link_token(body.token, "reset")
    user = db.users.find_one({"_id": doc["userId"]})
    if not user:
        raise bad_request("This link is invalid or has expired", "invalid_or_expired_token")
    if check_password(body.newPassword, user["password"]):
        raise bad_request("Choose a password you haven't used before", "password_reused")

    db.users.update_one(
        {"_id": user["_id"]},
        {
            "$set": {
                "password": hash_password(body.newPassword),
                "failedLogins": 0,
                "lockedUntil": None,
                "passwordChangedAt": utcnow(),
            }
        },
    )
    db.auth_tokens.delete_many({"userId": user["_id"], "type": "reset"})
    _sign_out_everywhere(user)
    mail.send_password_changed_email(user["email"])
    return {"message": "Password updated. Log in with your new password."}


@bp.post("/change-password")
@require_auth
@limiter.limit("5 per hour")
def change_password():
    body = parse_json(ChangePasswordBody)
    user = db.users.find_one({"username": g.user["username"]})
    if not user or not check_password(body.currentPassword, user["password"]):
        raise unauthorized("Current password is incorrect", "invalid_credentials")
    if body.currentPassword == body.newPassword:
        raise bad_request("Choose a password you haven't used before", "password_reused")
    db.users.update_one(
        {"_id": user["_id"]},
        {"$set": {"password": hash_password(body.newPassword), "passwordChangedAt": utcnow()}},
    )
    db.sessions.delete_many({"userId": user["_id"]})
    mail.send_password_changed_email(user["email"])
    # Keep this device signed in with a fresh session
    return _token_response(user)


@bp.get("/me")
@require_auth
def me():
    user = db.users.find_one({"username": g.user["username"]})
    if not user:
        raise unauthorized("Account not found", "account_missing")
    return {"user": public_user(user)}


@bp.delete("/me")
@require_auth
@limiter.limit("5 per hour")
def delete_account():
    body = parse_json(DeleteAccountBody)
    user = db.users.find_one({"username": g.user["username"]})
    if not user or not check_password(body.password, user["password"]):
        raise unauthorized("Password is incorrect", "invalid_credentials")
    username = user["username"]

    for room in db.rooms.find({"owner": username}, {"roomId": 1}):
        delete_room(room["roomId"])
    for room in db.rooms.find({"members": username}, {"roomId": 1}):
        remove_member_record(room["roomId"], username)
    for file_doc in db.files.find({"sender": username}, {"gridId": 1}):
        delete_file_record(file_doc)
    db.messages.delete_many({"sender": username})
    db.join_requests.delete_many({"username": username})
    db.auth_tokens.delete_many({"userId": user["_id"]})
    db.sessions.delete_many({"userId": user["_id"]})
    db.users.delete_one({"_id": user["_id"]})
    socketio.emit("force_logout", {"reason": "account_deleted"}, to=f"user:{username}")
    return {"message": "Account deleted"}
