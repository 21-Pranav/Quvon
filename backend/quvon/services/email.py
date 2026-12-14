"""Transactional email: verification, password reset, password changed.

Providers (EMAIL_PROVIDER):
  console - prints the email to the log (development only)
  resend  - Resend HTTP API (EMAIL_API_KEY)
  brevo   - Brevo HTTP API (EMAIL_API_KEY)
  smtp    - any SMTP server (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD)

HTTP providers are preferred on hosts that block outbound SMTP ports.
"""

import html
import logging
import smtplib
from email.message import EmailMessage
from email.utils import parseaddr

import requests
from flask import current_app

from ..extensions import socketio

log = logging.getLogger(__name__)


def _settings():
    c = current_app.config
    return {
        "provider": c["EMAIL_PROVIDER"],
        "api_key": c["EMAIL_API_KEY"],
        "mail_from": c["MAIL_FROM"],
        "smtp": (c["SMTP_HOST"], c["SMTP_PORT"], c["SMTP_USER"], c["SMTP_PASSWORD"]),
        "testing": c.get("TESTING", False),
    }


def _layout(title, intro, button_text=None, link=None, footer=""):
    button = ""
    if link:
        safe_link = html.escape(link, quote=True)
        button = (
            f'<p style="margin:28px 0"><a href="{safe_link}" style="background:#22d3ee;color:#04121a;'
            f'padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600">'
            f"{html.escape(button_text)}</a></p>"
            f'<p style="color:#64748b;font-size:13px">Or paste this link into your browser:<br>{safe_link}</p>'
        )
    return (
        '<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#0f172a">'
        f'<h2 style="margin-bottom:8px">{html.escape(title)}</h2>'
        f"<p>{html.escape(intro)}</p>{button}"
        f'<p style="color:#64748b;font-size:13px">{html.escape(footer)}</p></div>'
    )


def _deliver(settings, to, subject, html_body, text_body):
    provider = settings["provider"]
    try:
        if provider == "console":
            log.info("EMAIL to=%s subject=%s\n%s", to, subject, text_body)
        elif provider == "resend":
            r = requests.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {settings['api_key']}"},
                json={
                    "from": settings["mail_from"],
                    "to": [to],
                    "subject": subject,
                    "html": html_body,
                    "text": text_body,
                },
                timeout=10,
            )
            r.raise_for_status()
        elif provider == "brevo":
            name, address = parseaddr(settings["mail_from"])
            r = requests.post(
                "https://api.brevo.com/v3/smtp/email",
                headers={"api-key": settings["api_key"], "accept": "application/json"},
                json={
                    "sender": {"name": name or "Quvon", "email": address},
                    "to": [{"email": to}],
                    "subject": subject,
                    "htmlContent": html_body,
                    "textContent": text_body,
                },
                timeout=10,
            )
            r.raise_for_status()
        elif provider == "smtp":
            host, port, user, password = settings["smtp"]
            msg = EmailMessage()
            msg["From"] = settings["mail_from"]
            msg["To"] = to
            msg["Subject"] = subject
            msg.set_content(text_body)
            msg.add_alternative(html_body, subtype="html")
            with smtplib.SMTP(host, port, timeout=15) as smtp:
                smtp.starttls()
                if user:
                    smtp.login(user, password)
                smtp.send_message(msg)
        else:
            log.error("Unknown EMAIL_PROVIDER %s", provider)
    except Exception:
        log.exception("Email delivery failed (provider=%s, subject=%s)", provider, subject)


def send_email(to, subject, html_body, text_body):
    settings = _settings()
    if settings["testing"]:
        sent = current_app.extensions.setdefault("sent_emails", [])
        sent.append({"to": to, "subject": subject, "text": text_body})
        return
    # Never make the request wait for the email provider
    socketio.start_background_task(_deliver, settings, to, subject, html_body, text_body)


def send_verification_email(to, link):
    send_email(
        to,
        "Verify your Quvon account",
        _layout(
            "Confirm your email",
            "Click the button below to verify your Quvon account. The link expires in 24 hours.",
            "Verify email",
            link,
            "If you didn't create a Quvon account, you can ignore this email.",
        ),
        f"Verify your Quvon account (link expires in 24 hours):\n{link}\n\n"
        "If you didn't create a Quvon account, ignore this email.",
    )


def send_reset_email(to, link):
    send_email(
        to,
        "Reset your Quvon password",
        _layout(
            "Reset your password",
            "Click the button below to choose a new password. The link expires in 30 minutes and works once.",
            "Reset password",
            link,
            "If you didn't ask to reset your password, you can ignore this email.",
        ),
        f"Reset your Quvon password (link expires in 30 minutes):\n{link}\n\n"
        "If you didn't ask for this, ignore this email.",
    )


def send_password_changed_email(to):
    send_email(
        to,
        "Your Quvon password was changed",
        _layout(
            "Password changed",
            "Your Quvon password was just changed and all sessions were signed out. "
            "If this wasn't you, reset your password right away.",
        ),
        "Your Quvon password was just changed and all sessions were signed out. "
        "If this wasn't you, reset your password right away.",
    )
