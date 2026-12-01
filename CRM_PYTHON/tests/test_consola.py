"""La consola del navegador en producción no debe mostrar datos del CRM.

Cualquier usuario abre F12 y ve lo que el JS imprime. El 01-12-2026 Customer Líneas
volcaba con console.table clientes, agentes y status (lineas-costumer-3.js). Esta prueba
falla si vuelve a aparecer console.log / table / dir / debug / info en el frontend
propio. console.warn y console.error sí se permiten, para avisar de fallos, pero con un
mensaje, no con registros completos.
"""
import re
from pathlib import Path

FRONTEND = Path(__file__).resolve().parents[2] / "frontend"
EXCLUIR = {"vendor", "socket.io", "node_modules", "prototipos"}
PROHIBIDO = re.compile(r"\bconsole\.(log|table|dir|dirxml|debug|info|trace)\s*\(")


def _sin_comentarios(texto: str) -> str:
    texto = re.sub(r"/\*.*?\*/", lambda m: "\n" * m.group(0).count("\n"), texto, flags=re.S)
    return "\n".join("" if l.lstrip().startswith("//") else l for l in texto.split("\n"))


def test_frontend_sin_volcados_en_consola():
    malos = []
    for f in FRONTEND.rglob("*.js"):
        if EXCLUIR & set(f.relative_to(FRONTEND).parts):
            continue
        txt = _sin_comentarios(f.read_text(encoding="utf-8", errors="replace"))
        for m in PROHIBIDO.finditer(txt):
            malos.append(f"{f.relative_to(FRONTEND)}:{txt.count(chr(10), 0, m.start()) + 1} console.{m.group(1)}")
    assert not malos, "Volcados a la consola (los ve cualquier usuario con F12):\n" + "\n".join(malos)
