"""Run the real API in-process with an in-memory MongoDB, for the end-to-end test.

    python tests/e2e_server.py   (listens on 127.0.0.1:5077)
"""

import os
import sys

import mongomock
import mongomock.gridfs

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from quvon import create_app  # noqa: E402
from quvon.config import Config  # noqa: E402
from quvon.extensions import socketio  # noqa: E402

mongomock.gridfs.enable_gridfs_integration()


class E2EConfig(Config):
    TESTING = True  # keeps emails in memory
    JWT_SECRET = "e2e-" + "z" * 40
    BCRYPT_ROUNDS = 4
    RATELIMIT_ENABLED = False
    REQUIRE_EMAIL_VERIFICATION = False
    CORS_ORIGINS = ["http://localhost:5173", "http://localhost:8080"]
    TRUST_PROXY_HOPS = 1
    SOCKETIO_ASYNC_MODE = "threading"


app = create_app(E2EConfig, mongo_client=mongomock.MongoClient())

if __name__ == "__main__":
    socketio.run(app, host="127.0.0.1", port=5077, allow_unsafe_werkzeug=True, log_output=False)
