"""Production entry point (Gunicorn + gevent).

    gunicorn -c gunicorn.conf.py wsgi:app
"""

from gevent import monkey

monkey.patch_all()

from quvon import create_app  # noqa: E402
from quvon.config import Config  # noqa: E402

Config.SOCKETIO_ASYNC_MODE = "gevent"
app = create_app(Config)
