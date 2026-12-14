from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from flask_socketio import SocketIO

socketio = SocketIO()

limiter = Limiter(
    key_func=get_remote_address,
    default_limits=["300 per minute"],
    headers_enabled=True,
)
