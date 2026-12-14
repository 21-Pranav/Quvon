"""Local development server: python app.py

Production uses wsgi.py with Gunicorn (see Dockerfile).
"""

import os

from quvon import create_app
from quvon.config import Config
from quvon.extensions import socketio

Config.SOCKETIO_ASYNC_MODE = "threading"
app = create_app(Config)

if __name__ == "__main__":
    if Config.APP_ENV == "production":
        raise SystemExit("Use Gunicorn in production: gunicorn -c gunicorn.conf.py wsgi:app")
    socketio.run(
        app,
        host="127.0.0.1",
        port=int(os.getenv("PORT", "5000")),
        debug=False,
        allow_unsafe_werkzeug=True,
    )
