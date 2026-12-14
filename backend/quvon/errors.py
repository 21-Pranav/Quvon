"""One JSON error shape for the whole API: {"error": {"code", "message"}}."""

import logging

from flask import jsonify, request
from pydantic import ValidationError
from werkzeug.exceptions import HTTPException

log = logging.getLogger(__name__)


class ApiError(Exception):
    def __init__(self, status, code, message, details=None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details


def bad_request(message, code="bad_request"):
    return ApiError(400, code, message)


def unauthorized(message="Authentication required", code="unauthorized"):
    return ApiError(401, code, message)


def forbidden(message="You do not have access to this resource", code="forbidden"):
    return ApiError(403, code, message)


def not_found(message="Not found", code="not_found"):
    return ApiError(404, code, message)


def conflict(message, code="conflict"):
    return ApiError(409, code, message)


def _body(code, message, details=None):
    error = {"code": code, "message": message}
    if details:
        error["details"] = details
    return {"error": error}


def register_error_handlers(app):
    @app.errorhandler(ApiError)
    def handle_api_error(error):
        return jsonify(_body(error.code, error.message, error.details)), error.status

    @app.errorhandler(ValidationError)
    def handle_validation(error):
        details = [
            {"field": ".".join(str(p) for p in e["loc"]), "message": e["msg"]}
            for e in error.errors()
        ]
        return jsonify(_body("validation_error", "Some fields are invalid", details)), 400

    @app.errorhandler(HTTPException)
    def handle_http(error):
        code = (error.name or "error").lower().replace(" ", "_")
        if error.code == 429:
            return jsonify(_body("rate_limited", "Too many requests. Try again later.")), 429
        if error.code == 413:
            return jsonify(_body("too_large", "The upload is too large.")), 413
        return jsonify(_body(code, error.description or error.name)), error.code

    @app.errorhandler(Exception)
    def handle_unexpected(error):
        log.exception("Unhandled error on %s %s", request.method, request.path)
        return jsonify(_body("server_error", "Something went wrong")), 500
