"""Sonda de autorización: llama a CADA endpoint de la API como tres personas y anota qué pasa.

Uso (desde CRM_PYTHON/):  python scripts/auditoria/sonda_roles.py [--todo]

Personas: sin sesión, Agente y Administrador, con tokens firmados de verdad
(deps.make_token), así que recorre la autenticación real de la app. A diferencia de
mapa_autorizacion.py (que lee el código), esto mide el COMPORTAMIENTO.

SEGURO: antes de importar la app apunta MYSQL_URL a un puerto cerrado Y reemplaza
AsyncSessionLocal por una sesión que falla al instante, así que ninguna consulta llega a
una base de datos (ni local ni de producción): lo que no se bloquea por permisos falla al
abrir la sesión. Correo e IA tampoco se alcanzan sin base. Los endpoints de tiempo real
(SSE: /stream) se saltan: con sesión válida quedan abiertos para siempre.

Lectura del resultado para cada persona:
  BLOQ  → 401/403: la autenticación o el permiso lo frenó.
  PASA  → cualquier otra respuesta (200, 404, 422, 500 por falta de base…): las comprobaciones
          que corren ANTES de tocar la base lo dejaron pasar. Si el endpoint comprueba el rol
          después de consultar la base, aquí sale PASA aunque luego frenara: revisar a mano.
Sin --todo lista solo lo que un AGENTE puede usar.
"""
import os
import sys
import warnings

warnings.filterwarnings("ignore")
sys.stdout.reconfigure(encoding="utf-8")
os.environ["MYSQL_URL"] = "mysql+aiomysql://sonda:sonda@127.0.0.1:1/sonda"
os.environ.setdefault("ENVIRONMENT", "test")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

import re  # noqa: E402

import database_mysql  # noqa: E402


class _SinBase:
    """Sustituye a AsyncSessionLocal. La sesión se ABRE (para que corran las comprobaciones
    de rol que el código hace dentro del «async with», antes de consultar) pero cualquier
    consulta o escritura falla al momento: nada llega a una base de datos."""
    def __call__(self, *a, **k):
        return self

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    def __getattr__(self, nombre):
        async def _falla(*a, **k):
            raise RuntimeError(f"sonda: sin base de datos ({nombre})")
        return _falla


# Antes de importar main/routers: hacen «from database_mysql import AsyncSessionLocal».
database_mysql.AsyncSessionLocal = _SinBase()

from fastapi.routing import APIRoute  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import deps  # noqa: E402
import main  # noqa: E402
import session_guard  # noqa: E402


async def _no_revocada(_payload):
    return None


session_guard.is_session_revoked = _no_revocada   # la revocación necesita base; aquí no se prueba

PERSONAS = {
    "anon": None,
    "agente": deps.make_token({"id": 900001, "username": "sonda_agente", "role": "Agente", "team": "TEAM SONDA"}),
    "admin": deps.make_token({"id": 900002, "username": "sonda_admin", "role": "Administrador", "team": "ADMINISTRACION"}),
}


def _valor(nombre: str) -> str:
    n = nombre.lower()
    if "fecha" in n or "date" in n or n == "dia":
        return "2026-12-01"
    if n in ("anio", "year"):
        return "2026"
    if n in ("mes", "month"):
        return "12"
    return "1"


def _url(path: str) -> str:
    return re.sub(r"\{([^}:]+)(:[^}]+)?\}", lambda m: _valor(m.group(1)), path)


def _ejemplo(esquema: dict, defs: dict, nombre: str = "", prof: int = 0):
    """Un valor mínimo que cumple el esquema JSON (para pasar la validación de FastAPI
    y llegar a las comprobaciones de rol que hay dentro del endpoint)."""
    if prof > 6:
        return None
    if "$ref" in esquema:
        return _ejemplo(defs.get(esquema["$ref"].split("/")[-1], {}), defs, nombre, prof + 1)
    for clave in ("anyOf", "oneOf", "allOf"):
        if clave in esquema:
            opciones = [o for o in esquema[clave] if o.get("type") != "null"] or esquema[clave]
            return _ejemplo(opciones[0], defs, nombre, prof + 1)
    if "enum" in esquema:
        return esquema["enum"][0]
    if "const" in esquema:
        return esquema["const"]
    if "default" in esquema and esquema["default"] is not None:
        return esquema["default"]
    t = esquema.get("type")
    fmt = esquema.get("format", "")
    if t == "object" or "properties" in esquema:
        props = esquema.get("properties", {})
        return {k: _ejemplo(v, defs, k, prof + 1) for k, v in props.items()
                if k in esquema.get("required", props.keys())}
    if t == "array":
        return []
    if t == "integer":
        return max(1, int(esquema.get("minimum", 1)))
    if t == "number":
        return 1
    if t == "boolean":
        return False
    if fmt in ("date",) or "fecha" in nombre.lower():
        return "2026-12-01"
    if fmt == "date-time":
        return "2026-12-01T10:00:00"
    return "x" * max(1, int(esquema.get("minLength", 1)))


def _peticion(r: APIRoute) -> dict:
    kw: dict = {}
    d = r.dependant
    params = {}
    for q in d.query_params:
        if q.field_info.is_required():
            params[q.alias] = _valor(q.alias)
    if params:
        kw["params"] = params
    if r.body_field is not None:
        esq = r.body_field.type_ if hasattr(r.body_field, "type_") else None
        try:
            from pydantic import TypeAdapter
            js = TypeAdapter(r.body_field.field_info.annotation).json_schema()
            kw["json"] = _ejemplo(js, js.get("$defs", {}))
        except Exception:
            kw["json"] = {}
        if d.body_params and len(d.body_params) > 1:   # varios Body(): FastAPI los espera por nombre
            kw["json"] = {}
            for b in d.body_params:
                try:
                    from pydantic import TypeAdapter
                    js = TypeAdapter(b.field_info.annotation).json_schema()
                    kw["json"][b.alias] = _ejemplo(js, js.get("$defs", {}), b.alias)
                except Exception:
                    kw["json"][b.alias] = "x"
        del esq
    return kw


# Endpoints que escriben en ARCHIVOS (no en la base), así que la base falsa no los frena:
# no se llaman con ninguna persona. El 01-12-2026 la sonda, como admin, reescribió
# maintenance.json (sin cambiar su contenido, pero lo tocó).
NO_LLAMAR = {("POST", "/api/auth/maintenance")}

cliente = TestClient(main.app, raise_server_exceptions=False)
filas = []
for r in main.app.routes:
    if not isinstance(r, APIRoute) or not r.path.startswith(("/api", "/uploads")):
        continue
    if "stream" in r.path:
        print(f"(saltado, tiempo real) {r.path}", file=sys.stderr, flush=True)
        continue
    print(f"… {r.path}", file=sys.stderr, flush=True)
    for metodo in sorted(r.methods - {"HEAD", "OPTIONS"}):
        res = {}
        if (metodo, r.path) in NO_LLAMAR:
            filas.append((metodo, r.path, {"anon": 0, "agente": 0, "admin": 0}, "SALTADO (escribe en archivo)"))
            continue
        for quien, tok in PERSONAS.items():
            # El administrador pasa todos los controles: en escrituras llegaría a ejecutarlas.
            # Solo interesa saber si anon y agente quedan fuera, así que admin solo lee.
            if quien == "admin" and metodo != "GET":
                res[quien] = 0
                continue
            cliente.cookies.clear()
            if tok:
                cliente.cookies.set("token", tok)
            kw = _peticion(r)
            if metodo in ("POST", "PUT", "PATCH") and "json" not in kw and not r.dependant.body_params:
                kw["json"] = {}
            try:
                code = cliente.request(metodo, _url(r.path), **kw).status_code
            except Exception:
                code = 599
            res[quien] = code
        filas.append((metodo, r.path, res, f"{r.endpoint.__module__.removeprefix('routers.')}"))


def tag(c):
    if c == 0:
        return "----"      # no se llamó (admin en escrituras, o endpoint saltado)
    return "BLOQ" if c in (401, 403) else "PASA"


todo = "--todo" in sys.argv
print(f"{len(filas)} endpoints sondeados (método + ruta)\n")
print(f"{'MÉTODO':6} {'RUTA':55} {'anon':9} {'agente':9} {'admin':9} MÓDULO")
for m, p, res, mod in sorted(filas, key=lambda x: (x[1], x[0])):
    if not todo and tag(res["agente"]) == "BLOQ":
        continue
    print(f"{m:6} {p[:55]:55} {tag(res['anon'])} {res['anon']:<4} {tag(res['agente'])} {res['agente']:<4} "
          f"{tag(res['admin'])} {res['admin']:<4} {mod}")

anon = [f for f in filas if tag(f[2]["anon"]) == "PASA"]
ag = [f for f in filas if tag(f[2]["agente"]) == "PASA"]
print(f"\nSin sesión pasan: {len(anon)}  ·  Un agente pasa: {len(ag)} de {len(filas)}")
print("Sin sesión:", ", ".join(f"{m} {p}" for m, p, *_ in sorted(anon, key=lambda x: x[1])))
