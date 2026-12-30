"""Quvon backend application factory."""

import json
import logging
import sys
import time
import uuid

from flask import Flask, g, request
from flask_cors import CORS
from werkzeug.middleware.proxy_fix import ProxyFix

from .config import Config
from .db import db
from .errors import register_error_handlers
from .extensions import limiter, socketio


class JsonFormatter(logging.Formatter):
    def format(self, record):
        entry = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S"),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        for key in ("request_id", "method", "path", "status", "ms", "user"):
            if hasattr(record, key):
                entry[key] = getattr(record, key)
        if record.exc_info:
            entry["exc"] = self.formatException(record.exc_info)
        return json.dumps(entry)


def _setup_logging(level):
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(level)


def create_app(config=Config, mongo_client=None):
    app = Flask(__name__)
    app.config.from_object(config)
    if not app.config.get("TESTING"):
        config.validate()
        _setup_logging(app.config["LOG_LEVEL"])

    if app.config["TRUST_PROXY_HOPS"] > 0:
        app.wsgi_app = ProxyFix(
            app.wsgi_app,
            x_for=app.config["TRUST_PROXY_HOPS"],
            x_proto=app.config["TRUST_PROXY_HOPS"],
            x_host=app.config["TRUST_PROXY_HOPS"],
        )

    # Database
    db.init_app(app, mongo_client)

    # Redis (optional)
    redis_url = app.config["REDIS_URL"]
    if redis_url:
        import redis

        app.extensions["quvon_redis"] = redis.Redis.from_url(redis_url, socket_timeout=2)

    # CORS: only the frontend origin(s)
    CORS(
        app,
        resources={r"/api/*": {"origins": app.config["CORS_ORIGINS"]}},
        allow_headers=["Authorization", "Content-Type"],
        methods=["GET", "POST", "DELETE", "OPTIONS"],
        max_age=600,
    )

    # Rate limiting (shared across servers when Redis is set)
    app.config["RATELIMIT_STORAGE_URI"] = redis_url or "memory://"
    limiter.init_app(app)

    # Socket.IO
    socketio.init_app(
        app,
        cors_allowed_origins=app.config["CORS_ORIGINS"],
        message_queue=redis_url or None,
        async_mode=app.config.get("SOCKETIO_ASYNC_MODE"),
        ping_interval=25,
        ping_timeout=20,
        max_http_buffer_size=256 * 1024,
        logger=False,
        engineio_logger=False,
    )

    from .routes import auth, contact, files, health, messages, rooms, users
    from .sockets import register_socket_events

    app.register_blueprint(health.bp)
    app.register_blueprint(auth.bp, url_prefix="/api/v1/auth")
    app.register_blueprint(users.bp, url_prefix="/api/v1/users")
    app.register_blueprint(rooms.bp, url_prefix="/api/v1/rooms")
    app.register_blueprint(rooms.requests_bp, url_prefix="/api/v1/join-requests")
    app.register_blueprint(messages.bp, url_prefix="/api/v1/messages")
    app.register_blueprint(files.bp, url_prefix="/api/v1/files")
    app.register_blueprint(contact.bp, url_prefix="/api/v1/contact")
    register_socket_events()
    register_error_handlers(app)

    if app.config.get("TESTING"):
        db.ensure_indexes()
    else:
        socketio.start_background_task(db.ensure_indexes_with_retry)

    access_log = logging.getLogger("quvon.access")

    @app.before_request
    def _start():
        g.request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:16]
        g.started = time.perf_counter()

    @app.after_request
    def _finish(response):
        response.headers["X-Request-ID"] = g.get("request_id", "")
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers.setdefault("Cache-Control", "no-store")
        if request.is_secure:
            response.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains"
        if request.path.startswith("/api/"):
            access_log.info(
                "request",
                extra={
                    "request_id": g.get("request_id"),
                    "method": request.method,
                    "path": request.path,
                    "status": response.status_code,
                    "ms": round((time.perf_counter() - g.get("started", time.perf_counter())) * 1000, 1),
                    "user": (g.get("user") or {}).get("username"),
                },
            )
        return response

    return app
