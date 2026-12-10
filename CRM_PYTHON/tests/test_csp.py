"""CSP sin 'unsafe-inline' en scripts: que nadie la rompa sin enterarse.

Desde el 01-12-2026 script-src no lleva 'unsafe-inline' (main.py → _CSP). El navegador
bloquea EN SILENCIO cualquier <script> en línea o atributo on*="…", y el botón
simplemente deja de responder. Esta prueba falla antes de que eso llegue a producción.

Cómo arreglar lo que marque:
- <script> en línea → moverlo a un .js (frontend/js/inline/ o el de la página).
- on*= en el HTML fijo → data-ev + addEventListener (ver js/inline/*-ev.js).
- on*= que el JS mete en innerHTML → CRMAcciones.attr(…) (js/core/acciones.js) y
  registrar la función con CRMAcciones.registrar([...]).
"""
import re
from pathlib import Path

from fastapi.testclient import TestClient

import main

FRONTEND = Path(__file__).resolve().parents[2] / "frontend"
EXCLUIR = {"vendor", "socket.io", "node_modules"}


def _archivos(ext):
    for f in FRONTEND.rglob(f"*.{ext}"):
        if not EXCLUIR & set(f.relative_to(FRONTEND).parts):
            yield f


def _sin_comentarios_js(texto: str) -> str:
    # Suficiente para esta prueba: quita /* … */ y las líneas que empiezan con //.
    texto = re.sub(r"/\*.*?\*/", "", texto, flags=re.S)
    return "\n".join("" if l.lstrip().startswith("//") else l for l in texto.split("\n"))


def test_cabecera_csp_sin_unsafe_inline_en_scripts():
    r = TestClient(main.app).get("/login.html")
    csp = r.headers["content-security-policy"]
    script_src = next(d for d in csp.split(";") if d.strip().startswith("script-src"))
    assert "'unsafe-inline'" not in script_src
    assert "'unsafe-eval'" not in script_src


def test_html_sin_script_en_linea():
    malos = []
    for f in _archivos("html"):
        for m in re.finditer(r"<script\b([^>]*)>", f.read_text(encoding="utf-8", errors="replace"), re.I):
            if "src=" not in m.group(1).lower():
                malos.append(f"{f.relative_to(FRONTEND)}: {m.group(0)}")
    assert not malos, "Scripts en línea (la CSP los bloquea):\n" + "\n".join(malos)


ATRIBUTO_EVENTO = re.compile(r"""\son[a-z]+\s*=\s*\\?["']""", re.I)


def test_html_sin_atributos_on():
    malos = []
    for f in _archivos("html"):
        txt = re.sub(r"<!--.*?-->", "", f.read_text(encoding="utf-8", errors="replace"), flags=re.S)
        for m in ATRIBUTO_EVENTO.finditer(txt):
            n = txt.count("\n", 0, m.start()) + 1
            malos.append(f"{f.relative_to(FRONTEND)}:{n}")
    assert not malos, "Atributos on*= en HTML (la CSP los bloquea):\n" + "\n".join(malos)


def test_js_no_genera_atributos_on():
    malos = []
    for f in _archivos("js"):
        txt = _sin_comentarios_js(f.read_text(encoding="utf-8", errors="replace"))
        for m in re.finditer(r"""\bon[a-z]+=\\?["']""", txt):
            n = txt.count("\n", 0, m.start()) + 1
            malos.append(f"{f.relative_to(FRONTEND)}:{n}")
    assert not malos, ("El JS genera atributos on*= (la CSP los bloquea; usar CRMAcciones.attr):\n"
                       + "\n".join(malos))


def test_sin_urls_javascript():
    malos = []
    for ext in ("html", "js"):
        for f in _archivos(ext):
            txt = f.read_text(encoding="utf-8", errors="replace")
            if ext == "js":
                txt = _sin_comentarios_js(txt)
            for m in re.finditer(r"""href\s*=\s*\\?["']\s*javascript:""", txt, re.I):
                malos.append(f"{f.relative_to(FRONTEND)}:{txt.count(chr(10), 0, m.start()) + 1}")
    assert not malos, "href=\"javascript:…\" (la CSP lo bloquea):\n" + "\n".join(malos)


def test_api_no_se_guarda_en_cache_y_aislamiento_entre_sitios():
    # Datos de clientes: el navegador no debe guardar las respuestas de la API en disco.
    c = TestClient(main.app)
    r = c.get("/api/auth/verify")
    assert r.headers.get("cache-control") == "no-store"
    assert r.headers.get("cross-origin-opener-policy") == "same-origin"
    assert r.headers.get("cross-origin-resource-policy") == "same-origin"
    # Las páginas mantienen su propia política de caché.
    assert "no-store" not in (c.get("/js/core/acciones.js").headers.get("cache-control") or "")
