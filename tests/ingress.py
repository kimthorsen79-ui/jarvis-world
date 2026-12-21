"""Efterligner Home Assistants ingress: samme sti og samme header."""
from app.main import app as inner
P = "/api/hassio_ingress/test-token"
async def app(scope, receive, send):
    if scope["type"] in ("http", "websocket"):
        if not scope["path"].startswith(P):
            if scope["type"] == "http": await send({"type": "http.response.start", "status": 404, "headers": []}); await send({"type": "http.response.body", "body": b"udenfor ingress"})
            return
        scope = {**scope, "path": scope["path"][len(P):] or "/", "raw_path": None, "headers": [*scope["headers"], (b"x-ingress-path", P.encode())]}
    await inner(scope, receive, send)
