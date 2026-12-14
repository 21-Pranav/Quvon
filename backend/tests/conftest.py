import base64
import hashlib
import os
import re
import sys

import mongomock
import mongomock.gridfs
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from quvon import create_app  # noqa: E402
from quvon.config import Config  # noqa: E402
from quvon.extensions import socketio  # noqa: E402

mongomock.gridfs.enable_gridfs_integration()


class TestConfig(Config):
    TESTING = True
    JWT_SECRET = "test-secret-" + "x" * 40
    BCRYPT_ROUNDS = 4
    RATELIMIT_ENABLED = False
    REDIS_URL = ""
    EMAIL_PROVIDER = "console"
    REQUIRE_EMAIL_VERIFICATION = True
    FRONTEND_URL = "http://localhost:5173"
    CORS_ORIGINS = ["http://localhost:5173"]
    SOCKETIO_ASYNC_MODE = "threading"
    MAX_FILE_MB = 1
    MAX_CONTENT_LENGTH = 2 * 1024 * 1024


def b64(n, fill=b"\x01"):
    return base64.b64encode(fill * n).decode()


KEM_PK = 1568
DSA_PK = 2592
DSA_SIG = 4627


def envelope():
    return {"kemCiphertext": b64(1568), "encryptedRoomKey": b64(48), "iv": b64(12)}


@pytest.fixture
def app():
    application = create_app(TestConfig, mongo_client=mongomock.MongoClient())
    yield application


@pytest.fixture
def client(app):
    return app.test_client()


def last_link(app, kind):
    emails = app.extensions.get("sent_emails", [])
    for mail in reversed(emails):
        m = re.search(rf"/{kind}\?token=([\w-]+)", mail["text"])
        if m:
            return m.group(1)
    raise AssertionError(f"no {kind} email sent")


class Api:
    def __init__(self, app, client):
        self.app = app
        self.client = client

    def register(self, username, password="correct-horse-1"):
        return self.client.post(
            "/api/v1/auth/register",
            json={
                "username": username,
                "email": f"{username}@example.com",
                "password": password,
                "publicKey": b64(KEM_PK),
                "signPublicKey": b64(DSA_PK),
            },
        )

    def verify(self):
        token = last_link(self.app, "verify-email")
        return self.client.post("/api/v1/auth/verify-email", json={"token": token})

    def login(self, username, password="correct-horse-1"):
        return self.client.post(
            "/api/v1/auth/login", json={"email": f"{username}@example.com", "password": password}
        )

    def signup(self, username):
        assert self.register(username).status_code == 201
        assert self.verify().status_code == 200
        r = self.login(username)
        assert r.status_code == 200, r.json
        return r.json

    @staticmethod
    def h(tokens):
        return {"Authorization": f"Bearer {tokens['accessToken']}"}

    def socket(self, tokens):
        return socketio.test_client(self.app, flask_test_client=self.client, auth={"token": tokens["accessToken"]})


@pytest.fixture
def api(app, client):
    return Api(app, client)


def sha256_hex(data):
    return hashlib.sha256(data).hexdigest()
