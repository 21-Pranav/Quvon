from html import escape as html_escape

from flask import Blueprint, current_app
from pydantic import EmailStr, Field

from ..errors import ApiError
from ..extensions import limiter
from ..services.email import send_email
from ..validation import Strict, parse_json

bp = Blueprint("contact", __name__)


class ContactBody(Strict):
    name: str = Field(min_length=1, max_length=100, pattern=r"^[^\r\n]+$")
    email: EmailStr
    message: str = Field(min_length=10, max_length=3000)


@bp.post("")
@limiter.limit("5 per hour")
def contact():
    body = parse_json(ContactBody)
    recipient = current_app.config.get("CONTACT_EMAIL")
    if not recipient:
        raise ApiError(503, "contact_unavailable", "Contact is not available right now")

    text = f"Name: {body.name}\nEmail: {body.email}\n\n{body.message}"
    html = f"<pre style=\"font-family:monospace;white-space:pre-wrap\">{html_escape(text)}</pre>"
    send_email(recipient, f"Quvon enquiry from {body.name}", html, text)
    return {"status": "sent"}, 202
