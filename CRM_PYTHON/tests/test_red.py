"""Capa de red: la IP real del cliente detrás de nginx (auditoría E2-8).

En producción uvicorn solo recibe conexiones de nginx (127.0.0.1). Sin resolver la IP
real, el límite de login y el registro de auditoría usarían 127.0.0.1 para todos.
ProxyHeadersMiddleware (main.py) lo arregla: lee X-Forwarded-For SOLO cuando el que se
conecta es de confianza (127.0.0.1); un cliente externo no puede falsificarla.
"""
import asyncio

from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

import main


def _ip_vista(peer_ip: str, xff: str | None):
    """IP que vería la app para una petición que llega de `peer_ip` con ese X-Forwarded-For."""
    visto = {}

    async def app(scope, receive, send):
        visto["client"] = scope.get("client")
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b""})

    mw = ProxyHeadersMiddleware(app, trusted_hosts="127.0.0.1")
    headers = [(b"x-forwarded-for", xff.encode())] if xff else []
    scope = {"type": "http", "client": (peer_ip, 12345), "headers": headers,
             "method": "GET", "path": "/", "scheme": "http"}

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(_msg):
        pass

    asyncio.run(mw(scope, receive, send))
    return visto["client"][0] if visto["client"] else None


def test_middleware_instalado():
    assert "ProxyHeadersMiddleware" in [m.cls.__name__ for m in main.app.user_middleware]


def test_ip_real_cuando_viene_de_nginx():
    # nginx (127.0.0.1) añade la IP real al final de X-Forwarded-For.
    assert _ip_vista("127.0.0.1", "203.0.113.9") == "203.0.113.9"


def test_no_se_puede_falsificar_desde_un_peer_no_confiable():
    # Si el que se conecta NO es 127.0.0.1, se ignora X-Forwarded-For: vale el peer real.
    assert _ip_vista("8.8.8.8", "1.2.3.4") == "8.8.8.8"
