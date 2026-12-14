from flask import Blueprint, current_app

from ..db import db
from ..extensions import limiter

bp = Blueprint("health", __name__)


@bp.get("/")
@limiter.exempt
def root():
    return {"service": "quvon-api", "status": "ok"}


@bp.get("/health")
@limiter.exempt
def health():
    """Liveness: the process is up."""
    return {"status": "ok"}


@bp.get("/ready")
@limiter.exempt
def ready():
    """Readiness: MongoDB (and Redis, if configured) answer."""
    checks = {}
    try:
        db.client.admin.command("ping")
        checks["mongo"] = "ok"
    except Exception:
        checks["mongo"] = "down"
    r = current_app.extensions.get("quvon_redis")
    if r is not None:
        try:
            r.ping()
            checks["redis"] = "ok"
        except Exception:
            checks["redis"] = "down"
    healthy = all(v == "ok" for v in checks.values())
    return {"status": "ok" if healthy else "degraded", "checks": checks}, 200 if healthy else 503
