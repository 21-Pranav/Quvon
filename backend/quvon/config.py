"""Application settings, read from environment variables only."""

import os
from datetime import timedelta

from dotenv import load_dotenv

load_dotenv()


def _bool(name, default=False):
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


def _list(name, default=""):
    raw = os.getenv(name, default)
    return [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]


class Config:
    APP_ENV = os.getenv("APP_ENV", "development")
    TESTING = False

    # Database
    MONGO_URI = os.getenv("MONGO_URI", "mongodb://localhost:27017")
    MONGO_DB = os.getenv("MONGO_DB", "quvon")
    MONGO_MAX_POOL = int(os.getenv("MONGO_MAX_POOL", "50"))

    # Redis (optional): Socket.IO message queue, rate limits, membership cache
    REDIS_URL = os.getenv("REDIS_URL", "")

    # Auth
    JWT_SECRET = os.getenv("JWT_SECRET", "")
    ACCESS_TOKEN_TTL = timedelta(minutes=int(os.getenv("ACCESS_TOKEN_MINUTES", "15")))
    REFRESH_TOKEN_TTL = timedelta(days=int(os.getenv("REFRESH_TOKEN_DAYS", "14")))
    BCRYPT_ROUNDS = int(os.getenv("BCRYPT_ROUNDS", "12"))
    VERIFY_TOKEN_TTL = timedelta(hours=24)
    RESET_TOKEN_TTL = timedelta(minutes=30)
    MAX_FAILED_LOGINS = 10
    LOCKOUT_TIME = timedelta(minutes=15)
    REQUIRE_EMAIL_VERIFICATION = _bool("REQUIRE_EMAIL_VERIFICATION", True)

    # Web
    FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173").rstrip("/")
    CORS_ORIGINS = _list("CORS_ORIGINS") or [FRONTEND_URL]
    TRUST_PROXY_HOPS = int(os.getenv("TRUST_PROXY_HOPS", "1"))
    MAX_FILE_MB = int(os.getenv("MAX_FILE_MB", "25"))
    MAX_CONTENT_LENGTH = (MAX_FILE_MB + 1) * 1024 * 1024
    MAX_ROOM_MEMBERS = int(os.getenv("MAX_ROOM_MEMBERS", "200"))

    # Email
    EMAIL_PROVIDER = os.getenv("EMAIL_PROVIDER", "console")  # console | resend | brevo | smtp
    EMAIL_API_KEY = os.getenv("EMAIL_API_KEY", "")
    MAIL_FROM = os.getenv("MAIL_FROM", "Quvon <no-reply@example.com>")
    # Inbox that receives messages from the website contact form
    CONTACT_EMAIL = os.getenv("CONTACT_EMAIL", "")
    SMTP_HOST = os.getenv("SMTP_HOST", "")
    SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
    SMTP_USER = os.getenv("SMTP_USER", "")
    SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")

    # Rate limiting
    RATELIMIT_ENABLED = _bool("RATELIMIT_ENABLED", True)

    # Logging
    LOG_LEVEL = os.getenv("LOG_LEVEL", "INFO")

    @classmethod
    def validate(cls):
        problems = []
        if len(cls.JWT_SECRET) < 32:
            problems.append("JWT_SECRET must be set and at least 32 characters long")
        if cls.APP_ENV == "production":
            if cls.EMAIL_PROVIDER == "console" and cls.REQUIRE_EMAIL_VERIFICATION:
                problems.append("EMAIL_PROVIDER must be resend, brevo or smtp in production")
            if any(o == "*" for o in cls.CORS_ORIGINS):
                problems.append("CORS_ORIGINS may not be * in production")
            if not cls.FRONTEND_URL.startswith("https://"):
                problems.append("FRONTEND_URL must use https in production")
        if problems:
            raise RuntimeError("Invalid configuration: " + "; ".join(problems))
