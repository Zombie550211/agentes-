"""Subida de avatar (9-dic-2026): se valida por la firma real del archivo y con tope de tamaño.
Antes cualquier usuario con sesión podía subir cualquier archivo, de cualquier tamaño."""
import pytest
from fastapi.testclient import TestClient

import deps
import main
from routers.comun import avatars


@pytest.fixture
def cliente():
    main.app.dependency_overrides[deps.current_user] = lambda: {"username": "agente.prueba", "role": "Agente"}
    yield TestClient(main.app)
    main.app.dependency_overrides.clear()


@pytest.mark.parametrize("datos, mime", [
    (b"\x89PNG\r\n\x1a\n" + b"0" * 20, "image/png"),
    (b"\xff\xd8\xff\xe0" + b"0" * 20, "image/jpeg"),
    (b"GIF89a" + b"0" * 20, "image/gif"),
    (b"RIFF\x00\x00\x00\x00WEBPVP8 " + b"0" * 20, "image/webp"),
])
def test_firma_de_imagen_reconocida(datos, mime):
    assert avatars._mime_por_firma(datos) == mime


@pytest.mark.parametrize("datos", [
    b"<html><script>alert(1)</script></html>",
    b"<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>",
    b"MZ\x90\x00 ejecutable",
    b"RIFF\x00\x00\x00\x00WAVEfmt ",
    b"",
])
def test_lo_que_no_es_imagen_no_se_reconoce(datos):
    assert avatars._mime_por_firma(datos) is None


def test_rechaza_html_aunque_diga_ser_png(cliente):
    r = cliente.post("/api/users/me/avatar",
                     files={"avatar": ("foto.png", b"<html><script>alert(1)</script></html>", "image/png")})
    assert r.status_code == 415


def test_rechaza_archivo_demasiado_grande(cliente):
    grande = b"\x89PNG\r\n\x1a\n" + b"0" * (avatars._MAX_AVATAR_BYTES + 10)
    r = cliente.post("/api/users/me/avatar", files={"avatar": ("foto.png", grande, "image/png")})
    assert r.status_code == 413
