"""MongoDB connection, collections and indexes."""

import logging

import gridfs
from pymongo import ASCENDING, DESCENDING, MongoClient

log = logging.getLogger(__name__)


class Database:
    def __init__(self):
        self.client = None
        self.db = None
        self.fs = None

    def init_app(self, app, client=None):
        if client is None:
            client = MongoClient(
                app.config["MONGO_URI"],
                maxPoolSize=app.config["MONGO_MAX_POOL"],
                retryWrites=True,
                serverSelectionTimeoutMS=5000,
                tz_aware=True,
            )
        self.client = client
        self.db = client[app.config["MONGO_DB"]]
        self.fs = gridfs.GridFS(self.db)
        app.extensions["quvon_db"] = self

    # Collections
    @property
    def users(self):
        return self.db["users"]

    @property
    def auth_tokens(self):
        return self.db["auth_tokens"]

    @property
    def sessions(self):
        return self.db["sessions"]

    @property
    def rooms(self):
        return self.db["rooms"]

    @property
    def room_keys(self):
        return self.db["room_keys"]

    @property
    def messages(self):
        return self.db["messages"]

    @property
    def files(self):
        return self.db["files"]

    @property
    def join_requests(self):
        return self.db["join_requests"]

    def ensure_indexes_with_retry(self, attempts=20, wait_seconds=15):
        """Create indexes in the background once MongoDB answers, so startup never blocks."""
        import time

        for attempt in range(1, attempts + 1):
            try:
                self.client.admin.command("ping")
            except Exception as error:
                log.warning("MongoDB not reachable (attempt %s): %s", attempt, str(error)[:200])
                time.sleep(wait_seconds)
                continue
            self.ensure_indexes()
            log.info("MongoDB indexes are in place")
            return
        log.error("Gave up creating indexes: MongoDB never answered")

    def ensure_indexes(self):
        """Create indexes. Safe to run on every start."""
        specs = [
            (self.users, [("email", ASCENDING)], {"unique": True}),
            (self.users, [("username", ASCENDING)], {"unique": True}),
            # Unverified accounts are removed after 7 days
            (
                self.users,
                [("createdAt", ASCENDING)],
                {
                    "expireAfterSeconds": 7 * 24 * 3600,
                    "partialFilterExpression": {"emailVerified": False},
                    "name": "unverified_ttl",
                },
            ),
            (self.auth_tokens, [("tokenHash", ASCENDING)], {"unique": True}),
            (self.auth_tokens, [("userId", ASCENDING), ("type", ASCENDING)], {}),
            (self.auth_tokens, [("expiresAt", ASCENDING)], {"expireAfterSeconds": 0}),
            (self.sessions, [("tokenHash", ASCENDING)], {"unique": True}),
            (self.sessions, [("userId", ASCENDING)], {}),
            (self.sessions, [("expiresAt", ASCENDING)], {"expireAfterSeconds": 0}),
            (self.rooms, [("roomId", ASCENDING)], {"unique": True}),
            (self.rooms, [("members", ASCENDING)], {}),
            (
                self.room_keys,
                [("roomId", ASCENDING), ("username", ASCENDING), ("version", ASCENDING)],
                {"unique": True},
            ),
            (self.messages, [("roomId", ASCENDING), ("_id", DESCENDING)], {}),
            (
                self.messages,
                [("senderId", ASCENDING), ("clientMsgId", ASCENDING)],
                {"unique": True},
            ),
            (self.files, [("roomId", ASCENDING), ("_id", DESCENDING)], {}),
            (self.join_requests, [("roomId", ASCENDING), ("status", ASCENDING)], {}),
            (self.join_requests, [("username", ASCENDING), ("status", ASCENDING)], {}),
            (
                self.join_requests,
                [("roomId", ASCENDING), ("username", ASCENDING)],
                {"unique": True, "partialFilterExpression": {"status": "pending"}},
            ),
        ]
        for collection, keys, options in specs:
            try:
                collection.create_index(keys, **options)
            except Exception as error:  # an index option the server doesn't support
                log.warning("Could not create index %s on %s: %s", keys, collection.name, error)


db = Database()
