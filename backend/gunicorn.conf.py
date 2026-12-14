import os

# One gevent worker per container: each handles thousands of WebSocket connections.
# Scale by running more containers behind the load balancer, with REDIS_URL set.
bind = f"0.0.0.0:{os.getenv('PORT', '5000')}"
workers = 1
worker_class = "geventwebsocket.gunicorn.workers.GeventWebSocketWorker"
worker_connections = int(os.getenv("WORKER_CONNECTIONS", "2000"))
timeout = 60
graceful_timeout = 30
keepalive = 5
accesslog = None  # the app writes its own JSON access log
errorlog = "-"
loglevel = os.getenv("LOG_LEVEL", "info").lower()
forwarded_allow_ips = "*"
