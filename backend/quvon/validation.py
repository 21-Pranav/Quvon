"""Request schemas. Every JSON body goes through one of these."""

import base64
import binascii
import re
from typing import Dict, Optional

from flask import request
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from .errors import bad_request

USERNAME_RE = re.compile(r"^[a-z0-9_]{3,32}$")
ROOM_ID_RE = re.compile(r"^QS-[A-Za-z0-9]{6,12}$")

# Byte sizes for the algorithms the frontend uses
ML_KEM_1024_PUBLIC_KEY = 1568
ML_KEM_1024_CIPHERTEXT = 1568
ML_DSA_87_PUBLIC_KEY = 2592
ML_DSA_87_SIGNATURE = 4627
AES_GCM_IV = 12
WRAPPED_ROOM_KEY = 48  # 32-byte key + 16-byte GCM tag


def b64_len(value, field):
    try:
        return len(base64.b64decode(value, validate=True))
    except (binascii.Error, ValueError):
        raise ValueError(f"{field} must be base64")


def check_b64(value, field, exact=None, maximum=None):
    size = b64_len(value, field)
    if exact is not None and size != exact:
        raise ValueError(f"{field} must decode to {exact} bytes")
    if maximum is not None and size > maximum:
        raise ValueError(f"{field} is too large")
    return value


class Strict(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)


Password = Field(min_length=10, max_length=128)


class RegisterBody(Strict):
    username: str
    email: EmailStr
    password: str = Password
    publicKey: str
    signPublicKey: str

    @field_validator("username")
    @classmethod
    def username_ok(cls, v):
        v = v.lower()
        if not USERNAME_RE.match(v):
            raise ValueError("Use 3-32 lowercase letters, digits or underscores")
        return v

    @field_validator("email")
    @classmethod
    def email_lower(cls, v):
        return v.lower()

    @field_validator("publicKey")
    @classmethod
    def kem_key(cls, v):
        return check_b64(v, "publicKey", exact=ML_KEM_1024_PUBLIC_KEY)

    @field_validator("signPublicKey")
    @classmethod
    def dsa_key(cls, v):
        return check_b64(v, "signPublicKey", exact=ML_DSA_87_PUBLIC_KEY)


class LoginBody(Strict):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def email_lower(cls, v):
        return v.lower()


class EmailBody(Strict):
    email: EmailStr

    @field_validator("email")
    @classmethod
    def email_lower(cls, v):
        return v.lower()


class TokenBody(Strict):
    token: str = Field(min_length=20, max_length=200)


class RefreshBody(Strict):
    refreshToken: str = Field(min_length=20, max_length=200)


class ResetPasswordBody(Strict):
    token: str = Field(min_length=20, max_length=200)
    newPassword: str = Password


class ChangePasswordBody(Strict):
    currentPassword: str = Field(min_length=1, max_length=128)
    newPassword: str = Password


class DeleteAccountBody(Strict):
    password: str = Field(min_length=1, max_length=128)


class Envelope(Strict):
    """A room key wrapped for one member with ML-KEM + AES-GCM."""

    kemCiphertext: str
    encryptedRoomKey: str
    iv: str

    @field_validator("kemCiphertext")
    @classmethod
    def kem_ct(cls, v):
        return check_b64(v, "kemCiphertext", exact=ML_KEM_1024_CIPHERTEXT)

    @field_validator("encryptedRoomKey")
    @classmethod
    def wrapped(cls, v):
        return check_b64(v, "encryptedRoomKey", exact=WRAPPED_ROOM_KEY)

    @field_validator("iv")
    @classmethod
    def iv_ok(cls, v):
        return check_b64(v, "iv", exact=AES_GCM_IV)


class CreateRoomBody(Strict):
    # The browser picks the id so the creator's key envelope can be bound to it
    roomId: str
    roomName: str = Field(min_length=1, max_length=64)
    envelope: Envelope

    @field_validator("roomId")
    @classmethod
    def room_ok(cls, v):
        if not ROOM_ID_RE.match(v):
            raise ValueError("Invalid room id")
        return v


class ApproveBody(Strict):
    # version number (as string) -> envelope for the new member
    envelopes: Dict[str, Envelope]

    @field_validator("envelopes")
    @classmethod
    def versions(cls, v):
        if not v:
            raise ValueError("At least one envelope is required")
        for key in v:
            if not key.isdigit() or int(key) < 1:
                raise ValueError("Envelope keys must be key version numbers")
        return v


class RotateBody(Strict):
    newVersion: int = Field(ge=2)
    # username -> envelope for every remaining member
    envelopes: Dict[str, Envelope]


class MessageBody(Strict):
    roomId: str
    ciphertext: str
    iv: str
    signature: str
    keyVersion: int = Field(ge=1)
    clientMsgId: str = Field(min_length=8, max_length=64)
    sentAt: str = Field(min_length=10, max_length=40)

    @field_validator("roomId")
    @classmethod
    def room_ok(cls, v):
        if not ROOM_ID_RE.match(v):
            raise ValueError("Invalid room id")
        return v

    @field_validator("ciphertext")
    @classmethod
    def ct_ok(cls, v):
        return check_b64(v, "ciphertext", maximum=64 * 1024)

    @field_validator("iv")
    @classmethod
    def iv_ok(cls, v):
        return check_b64(v, "iv", exact=AES_GCM_IV)

    @field_validator("signature")
    @classmethod
    def sig_ok(cls, v):
        return check_b64(v, "signature", exact=ML_DSA_87_SIGNATURE)


class FileForm(Strict):
    encryptedFilename: str
    fileNameIV: str
    iv: str
    signature: str
    contentHash: str = Field(pattern=r"^[0-9a-f]{64}$")
    keyVersion: int = Field(ge=1)

    @field_validator("encryptedFilename")
    @classmethod
    def name_ok(cls, v):
        return check_b64(v, "encryptedFilename", maximum=1024)

    @field_validator("fileNameIV", "iv")
    @classmethod
    def iv_ok(cls, v):
        return check_b64(v, "iv", exact=AES_GCM_IV)

    @field_validator("signature")
    @classmethod
    def sig_ok(cls, v):
        return check_b64(v, "signature", exact=ML_DSA_87_SIGNATURE)


def parse_json(model):
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise bad_request("Expected a JSON object body", "invalid_body")
    return model.model_validate(data)


def check_room_id(room_id):
    if not ROOM_ID_RE.match(room_id or ""):
        raise bad_request("Invalid room id", "invalid_id")
    return room_id


def check_username(username):
    username = (username or "").lower()
    if not USERNAME_RE.match(username):
        raise bad_request("Invalid username", "invalid_username")
    return username


def page_args(default=50, maximum=100) -> tuple:
    try:
        limit = int(request.args.get("limit", default))
    except ValueError:
        limit = default
    limit = max(1, min(limit, maximum))
    before: Optional[str] = request.args.get("before")
    return limit, before
