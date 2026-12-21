from fastapi import APIRouter, Depends, HTTPException, Header, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from database_mysql import AsyncSessionLocal
from sqlalchemy import text
from deps import current_user
from limiter import limiter
from validators import ImagenUrl
from datetime import datetime, timezone
from typing import Optional, List, Any
from cifrado_datos import cifrar
import re, random, unicodedata, time, json, os, secrets, asyncio
import realtime
from tiempo_sv import ahora_sv
import rbac
import logging
log = logging.getLogger(__name__)


def _utcnow() -> datetime:
    """UTC naive (reemplazo no-deprecado de datetime.utcnow()).

    Mantiene el valor sin tzinfo para que coincida con las columnas DATETIME de
    MySQL (que se leen como naive) y no rompa comparaciones.
    """
    return datetime.now(timezone.utc).replace(tzinfo=None)

_LINEAS_CACHE: dict = {}
_LINEAS_TTL = 45

# Referencias a tareas fire-and-forget de notificación SSE (evita que el GC
# las recoja antes de completarse).
_notify_tasks: set = set()


def _cache_get(key: str):
    entry = _LINEAS_CACHE.get(key)
    if entry and (time.monotonic() - entry["ts"]) < _LINEAS_TTL:
        return entry["data"]
    return None


def _cache_set(key: str, data: list):
    _LINEAS_CACHE[key] = {"ts": time.monotonic(), "data": data}


def _notify_lineas(action: str = "change"):
    """Avisa (sin bloquear) a los clientes SSE del canal 'lineas'.

    Fire-and-forget: si no hay loop activo (p. ej. en tests sync), no hace nada.
    realtime.publish es a prueba de excepciones, así que nunca rompe la escritura.
    """
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return
    task = loop.create_task(realtime.publish("lineas", {"type": "lineas", "action": action}))
    _notify_tasks.add(task)
    task.add_done_callback(_notify_tasks.discard)


def _cache_invalidate():
    _LINEAS_CACHE.clear()
    _notify_lineas()


router = APIRouter(tags=["Lineas"])

def _team_token(team_name: str) -> str:
    """'TEAM LINEAS JONATHAN' -> 'JONATHAN' (palabra distintiva del team).
    Sirve para cruzar con lead.supervisor ('JONATHAN F', 'VICTOR H', …)."""
    u = (team_name or "").upper().replace("TEAM LINEAS", "").replace("TEAM", "").strip()
    parts = u.split()
    return parts[0] if parts else ""


# Claves con las que se guarda el supervisor en la BD de Líneas. Es la forma
# canónica: todo lo demás (nombre completo, usuario, nombre del team) se reduce
# a una de estas tres con _canon_supervisor.
# Las tres históricas se mantienen (hay ventas guardadas con ellas aunque el supervisor ya no
# exista); las demás salen de Roles y permisos: cada supervisor de un «TEAM LINEAS …» suma la
# suya (nombre + inicial del apellido) y su team. Así un team nuevo de Líneas no toca el código.
_SUP_CANON_BASE = ("jonathan f", "luis g", "victor h")
_SUP_TEAM_BASE = {"jonathan f": "TEAM LINEAS JONATHAN", "luis g": "TEAM LINEAS LUIS", "victor h": "TEAM LINEAS VICTOR"}
# clave corta → team de Permisos (se llena con _cargar_supervisores_lineas).
_SUP_TEAM: dict = {}


def _sup_canon_lista() -> list:
    return list(dict.fromkeys([*_SUP_CANON_BASE, *_SUP_TEAM.keys()]))


def _clave_corta(nombre: str) -> str:
    """'Carlos Pérez' / 'carlos.perez' / 'LUIS G' → 'carlos p' (nombre + inicial del apellido)."""
    import unicodedata
    v = unicodedata.normalize("NFD", str(nombre or "")).encode("ascii", "ignore").decode().lower()
    w = re.sub(r"[._\-]+", " ", v).split()
    return f"{w[0]} {w[1][0]}" if len(w) >= 2 else (w[0] if w else "")


async def _cargar_supervisores_lineas() -> None:
    """Refresca las claves de supervisores de Líneas desde `users` (página de permisos)."""
    try:
        async with AsyncSessionLocal() as s:
            r = await s.execute(text("""
                SELECT username, name, TRIM(team) AS team FROM users
                WHERE UPPER(COALESCE(team,'')) LIKE 'TEAM LINEAS%'
                  AND LOWER(COALESCE(role,'')) LIKE '%supervisor%'
                  AND COALESCE(active, 1) = 1
            """))
            nuevo = {}
            for u in r.mappings().all():
                # Si ya coincide con una histórica por nombre de pila, se usa esa (no se duplica).
                k = _canon_supervisor(u["username"]) or _canon_supervisor(u["name"]) or _clave_corta(u["username"] or u["name"])
                if k:
                    nuevo[k] = u["team"]
        _SUP_TEAM.clear()
        _SUP_TEAM.update(nuevo)
    except Exception as e:  # sin BD se sigue con lo que hubiera
        print(f"[lineas] no se pudieron leer los supervisores: {e}")


def _team_de_supervisor(clave: str) -> str:
    return _SUP_TEAM.get(clave) or _SUP_TEAM_BASE.get(clave) or (f"TEAM LINEAS {clave.split()[0].upper()}" if clave else "TEAM LINEAS")

# Variantes conocidas que no se resuelven por nombre de pila.
_SUP_ALIAS = {
    "jonathan figueroa": "jonathan f",
    "victor hurtado":    "victor h",
}


def _canon_supervisor(valor: str) -> str:
    """'Jonathan Figueroa' / 'jonathan.figueroa' / 'TEAM LINEAS JONATHAN' -> 'jonathan f'.

    Devuelve '' si el valor no corresponde a ningún supervisor de Líneas.
    """
    v = str(valor or "").replace(".", " ").replace("_", " ").lower()
    v = re.sub(r"\s+", " ", v).strip()
    if not v:
        return ""
    canon_lista = _sup_canon_lista()
    if v in canon_lista:
        return v
    if v in _SUP_ALIAS:
        return _SUP_ALIAS[v]
    # Nombre de pila: cubre nombres completos y nombres de team ('team lineas luis').
    nombre = v.replace("team lineas", "").replace("team", "").strip()
    # Primero la clave exacta (nombre + inicial): distingue a dos supervisores con el mismo nombre.
    if _clave_corta(nombre) in canon_lista:
        return _clave_corta(nombre)
    for canon in canon_lista:
        if nombre.startswith(canon.split()[0]):
            return canon
    return ""


def _supervisor_asignado(user: dict) -> str:
    """Supervisor que le toca al usuario según permisos (users.supervisor / users.team).

    Es la fuente de verdad del campo: el formulario ya no lo elige, solo lo muestra.
    Devuelve '' cuando no se puede determinar — admin y backoffice no cuelgan de
    ningún team, y ésos sí siguen eligiendo.
    """
    return (_canon_supervisor(user.get("supervisor") or "")
            or _canon_supervisor(user.get("team") or ""))


async def get_lineas_teams() -> list:
    """Teams de Líneas derivados de la tabla `users` (página de permisos).

    Fuente ÚNICA de verdad de roles/teams/agentes — sin nombres hardcodeados.
    Si en permisos se crea un team o se mueve/asciende un agente, esto lo refleja.
    """
    async with AsyncSessionLocal() as s:
        r = await s.execute(text("""
            SELECT username, name, role, team
            FROM users
            WHERE UPPER(COALESCE(team,'')) LIKE 'TEAM LINEAS%'
              AND COALESCE(acceso_crm, 1) = 1
            ORDER BY team, name
        """))
        rows = r.mappings().all()
    teams: dict = {}
    for u in rows:
        team_db = str(u["team"] or "").strip()
        if not team_db:
            continue
        token = _team_token(team_db)
        t = teams.setdefault(team_db, {
            "team": team_db, "token": token,
            "label": ("Team " + token.title()) if token else team_db.title(),
            "supervisor": None, "agents": [],
        })
        role  = str(u["role"] or "").lower()
        uname = str(u["username"] or "")
        name  = str(u["name"] or uname).strip()
        if "supervisor" in role:
            t["supervisor"] = {"username": uname, "name": name}
        elif not re.match(r"^lineas[\s-]", uname, re.I):  # excluir cuentas legacy duplicadas
            t["agents"].append({"username": uname, "name": name})
    return list(teams.values())


@router.get("/api/lineas/teams")
async def lineas_teams(user: dict = Depends(current_user)):
    """Teams/agentes de Líneas según la página de permisos (tabla users).
    Fuente única para todas las pantallas de Líneas — nada hardcodeado.

    `assigned` dice qué supervisor le corresponde a QUIEN pregunta. Con
    locked=true el formulario de alta no ofrece opciones: pinta ese y punto
    (el POST lo impone igualmente, esto es solo para que la UI no mienta).
    Los demás consumidores (ranking, estadísticas…) siguen leyendo `teams`.
    """
    await _cargar_supervisores_lineas()
    teams    = await get_lineas_teams()
    asignado = "" if _is_admin_bo_lineas(user) else _supervisor_asignado(user)

    label = ""
    if asignado:
        for t in teams:
            sup_name = (t.get("supervisor") or {}).get("name") or ""
            if _canon_supervisor(sup_name) == asignado or _canon_supervisor(t.get("team", "")) == asignado:
                label = t.get("label") or ""
                break

    return {
        "success": True,
        "teams": teams,
        "assigned": {
            "supervisor": asignado.upper(),
            "label":      label or asignado.upper(),
            "locked":     bool(asignado),
        },
    }


# ── Autorización por alcance (visibilidad = permiso de edición) ──────
# Un usuario solo puede MODIFICAR los registros que también puede VER. La
# cláusula de abajo es la fuente única de verdad y la reutiliza tanto el
# listado (GET /api/lineas-team) como las comprobaciones de modificación.

def _is_admin_bo_lineas(user: dict) -> bool:
    """Permiso desde Roles y permisos (rbac.py): lineas.gestion."""
    return rbac.tiene(user, "lineas.gestion")


def _user_scope_clause(user: dict) -> tuple[str, dict]:
    """Devuelve (condición_sql, params) que delimita los registros del usuario.

    Cadena vacía ('') = acceso total (admin/backoffice). Mantener alineado con
    el filtrado de GET /api/lineas-team.
    """
    username = str(user.get("username", ""))
    is_supervisor = rbac.tiene(user, "lineas.supervisar")

    if _is_admin_bo_lineas(user):
        return "", {}

    if is_supervisor:
        # Team del supervisor desde el JWT (poblado en login desde users/permisos)
        token = _team_token(user.get("team", ""))
        if token:
            return ("""(
                UPPER(TRIM(supervisor)) LIKE :sup_like
                OR UPPER(REPLACE(supervisor, '.', ' ')) LIKE :sup_like
            )""", {"sup_like": f"{token}%"})
        return "supervisor = '__none__'", {}

    display = username.replace(".", " ").replace("_", " ").upper()
    return ("""(agente = :ag1 OR agente_nombre = :ag1
                OR agente = :ag2 OR agente_nombre = :ag2
                OR agente_asignado = :ag1 OR agente_asignado = :ag2)""",
            {"ag1": username, "ag2": display})


async def _ensure_can_view(s, client_id, user: dict) -> None:
    """Mismo alcance que _ensure_can_modify, para leer notas y llamadas de un cliente
    (antes cualquiera las leía o añadía por id). 404 si el id no es numérico."""
    try:
        mid = int(str(client_id))
    except (ValueError, TypeError):
        raise HTTPException(404, "Cliente no encontrado")
    await _ensure_can_modify(s, mid, user)


async def _ensure_can_modify(s, mid: int, user: dict) -> None:
    """Lanza 403 si el usuario no tiene alcance sobre el registro `mid`.

    admin/backoffice → cualquiera; supervisor → los de su equipo; agente → los suyos.
    Debe llamarse dentro de una sesión activa, antes del UPDATE.
    """
    clause, params = _user_scope_clause(user)
    if not clause:
        return  # acceso total
    r = await s.execute(
        text(f"SELECT 1 FROM lineas_clientes WHERE id = :id AND {clause} LIMIT 1"),
        {"id": mid, **params},
    )
    if r.first() is None:
        raise HTTPException(403, "No autorizado para modificar este registro")

WEBHOOK_ALLOWED_ORIGINS = {
    "https://www.lineas-moviles.com", "https://lineas-moviles.com",
    "http://www.lineas-moviles.com",  "http://lineas-moviles.com",
}
WEBHOOK_KEY = os.getenv("WEBHOOK_LINEAS_KEY", "")


def _normalize_col_name(s: str) -> str:
    try:
        n = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode()
        n = re.sub(r"[^A-Za-z0-9_\s-]", " ", n)
        n = re.sub(r"[\s-]+", " ", n).strip().replace(" ", "_")
        return (n or "UNKNOWN").upper()
    except Exception:
        return re.sub(r"[\s-]+", "_", str(s or "").strip()).upper() or "UNKNOWN"


def _normalize_agent_display(s: str) -> str:
    return re.sub(r"\s+", " ", str(s or "").strip().replace("_", " ")).upper()


def _normalize_status(s: str) -> str:
    v = str(s or "").strip().lower()
    if v in ("repro", "rescheduled", "reagendado"):
        return "rescheduled"
    if v in ("pending", "pendiente"):
        return "pending"
    return v


def _normalize_date(s) -> Optional[str]:
    if not s:
        return None
    v = str(s).strip()
    m = re.match(r"^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$", v)
    if m:
        return f"{int(m.group(1))}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    m = re.match(r"^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$", v)
    if m:
        return f"{int(m.group(3))}-{int(m.group(2)):02d}-{int(m.group(1)):02d}"
    return v


def _llamada_sets_lineas(old_status: str, new_status: str) -> str:
    """SQL extra al cambiar status: dispara el ciclo de llamadas de verificación.
    → COMPLETED: fecha_completed=now, llamada Pendiente (1ª a los 7 días).
    → CANCELLED: llamada Pendiente inmediata."""
    old_n = str(old_status or "").lower()
    new_n = str(new_status or "").lower()
    if old_n == new_n:
        return ""
    if "complet" in new_n:
        return ", fecha_completed = UTC_TIMESTAMP(), llamada_cliente = 'Pendiente'"
    if "cancel" in new_n:
        return ", llamada_cliente = 'Pendiente'"
    return ""


def _fmt_lc(row) -> dict:
    from cifrado_datos import descifrar_fila
    d = descifrar_fila(dict(row))
    d["_id"] = str(d.get("id", ""))
    for col in ("servicios", "telefonos"):
        v = d.get(col)
        if isinstance(v, str):
            try: d[col] = json.loads(v)
            except (ValueError, TypeError): d[col] = []
        elif v is None:
            d[col] = []
    for col in ("lineas_status", "lines_data", "lineas_status_comision"):
        if col == "lineas_status_comision" and col not in d:
            continue  # solo viene en la lista de clientes (GET /api/lineas-team)
        v = d.get(col)
        if isinstance(v, str):
            try: d[col] = json.loads(v)
            except (ValueError, TypeError): d[col] = {}
        elif v is None:
            d[col] = {}
    for col in ("dia_venta", "dia_instalacion", "created_at", "updated_at"):
        if d.get(col) is not None:
            d[col] = str(d[col])
    d["creadoEn"]      = d.get("created_at")
    d["actualizadoEn"] = d.get("updated_at")
    d["agenteNombre"]  = d.get("agente_nombre")
    d["agenteAsignado"] = d.get("agente_asignado")
    d["_collection"]   = d.get("collection_name")
    d["imagen_url"]    = d.get("imagen_url") or ""
    return d


async def _rr_pick(rr_key: str, choices: list):
    try:
        async with AsyncSessionLocal() as s:
            await s.execute(text("""
                INSERT INTO rr_config (rr_key, idx) VALUES (:k, 1)
                ON DUPLICATE KEY UPDATE idx = idx + 1
            """), {"k": rr_key})
            r = await s.execute(text("SELECT idx FROM rr_config WHERE rr_key = :k"), {"k": rr_key})
            await s.commit()
            row = r.mappings().first()
            if row:
                return choices[(row["idx"] - 1) % len(choices)]
    except Exception:
        log.warning("lineas: no se pudo elegir por rotación", exc_info=True)
    return random.choice(choices)


async def _pick_supervisor_key() -> str:
    # Round-robin entre supervisores de Líneas que tienen agentes (desde permisos)
    teams = [t for t in await get_lineas_teams() if t["agents"] and t.get("supervisor")]
    if not teams:
        return ""
    keys = [t["supervisor"]["name"] for t in teams]
    return await _rr_pick("rr_supervisor", keys)


async def _pick_agent(supervisor_key: str) -> Optional[str]:
    keyU = (supervisor_key or "").upper()
    team = next((t for t in await get_lineas_teams()
                 if t["token"] and t["token"] in keyU and t["agents"]), None)
    if not team:
        return None
    return await _rr_pick(f"rr_agent_{team['token']}", [a["name"] for a in team["agents"]])


# ── WEBHOOK ─────────────────────────────────────────────────────────

@router.options("/api/webhook/lineas")
async def webhook_options(request: Request):
    origin = request.headers.get("origin", "")
    headers = {}
    if origin in WEBHOOK_ALLOWED_ORIGINS:
        headers["Access-Control-Allow-Origin"] = origin
        headers["Access-Control-Allow-Methods"] = "POST, OPTIONS"
        headers["Access-Control-Allow-Headers"] = "Content-Type, x-api-key"
    return JSONResponse(content=None, status_code=204, headers=headers)


@router.post("/api/webhook/lineas")
@limiter.limit("20/minute")
async def webhook_post(request: Request, x_api_key: str = Header(default="")):
    origin = request.headers.get("origin", "")
    cors_headers = {}
    if origin in WEBHOOK_ALLOWED_ORIGINS:
        cors_headers["Access-Control-Allow-Origin"] = origin

    # Comparación en tiempo constante para no filtrar la clave por timing.
    if not WEBHOOK_KEY or not secrets.compare_digest(str(x_api_key), str(WEBHOOK_KEY)):
        return JSONResponse({"success": False, "message": "API key inválida"}, 401, headers=cors_headers)

    body = await request.json()
    clean      = lambda s: str(s or "").strip()
    digits_only = lambda s: re.sub(r"\D+", "", str(s or ""))

    nombre   = clean(body.get("nombre") or body.get("nombre_cliente", ""))
    telefono = digits_only(body.get("telefono") or body.get("telefono_principal", ""))
    if not nombre:
        return JSONResponse({"success": False, "message": "Campo requerido: nombre"}, 400, headers=cors_headers)
    if not telefono:
        return JSONResponse({"success": False, "message": "Campo requerido: telefono"}, 400, headers=cors_headers)

    now            = _utcnow()
    _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
    supervisor_key = clean(body.get("supervisor", "")).upper() or await _pick_supervisor_key()
    assigned_agent = await _pick_agent(supervisor_key) or "SIN ASIGNAR"

    async with AsyncSessionLocal() as s:
        r = await s.execute(text("""
            INSERT INTO lineas_clientes
                (collection_name, nombre_cliente, telefono_principal, telefono_alt,
                 direccion, zip_code, mercado, supervisor, servicio_interes, notas, fuente,
                 status, dia_venta, agente, agente_nombre, cantidad_lineas, created_at, updated_at)
            VALUES
                ('ENTRANTES_CHATBOT', :nc, :tp, :ta,
                 :dir, :zip, :merc, :sup, :si, :notas, :fuente,
                 'pending', :dv, :ag, :ag, :cl, :now, :now)
        """), {
            "nc":    nombre.upper(),
            "tp":    telefono,
            "ta":    digits_only(body.get("telefono_alt", "")),
            "dir":   clean(body.get("direccion") or body.get("address", "")),
            "zip":   clean(body.get("zip") or body.get("zip_code", "")),
            "merc":  str(body.get("mercado", "BAMO")).upper(),
            "sup":   supervisor_key,
            "si":    clean(body.get("servicio") or body.get("servicio_interes", "")),
            "notas": clean(body.get("notas") or body.get("mensaje", "")),
            "fuente": clean(body.get("fuente", "Chatbot AI")),
            "dv":    _sv.strftime("%Y-%m-%d"),
            "ag":    assigned_agent,
            "cl":    int(body.get("cantidad_lineas", 1) or 1),
            "now":   now,
        })
        await s.commit()
        new_id = r.lastrowid

    # Refresca caché y avisa a los dashboards conectados (venta entrante del chatbot).
    _cache_invalidate()

    return JSONResponse(
        {"success": True, "message": "Lead registrado correctamente en Team Líneas", "id": str(new_id)},
        201, headers=cors_headers,
    )


@router.get("/api/webhook/lineas")
async def webhook_get(
    limit: int = 100,
    skip:  int = 0,
    user: dict = Depends(current_user),
):
    username = str(user.get("username", ""))
    is_admin_bo  = rbac.tiene(user, "lineas.gestion")
    is_supervisor = rbac.tiene(user, "lineas.supervisar")

    where:  list = ["(collection_name = 'ENTRANTES_CHATBOT')"]
    params: dict = {}

    if is_supervisor:
        token = _team_token(user.get("team", ""))
        if token:
            where.append("""(UPPER(TRIM(supervisor)) LIKE :sup_like
                             OR UPPER(REPLACE(supervisor,'.', ' ')) LIKE :sup_like)""")
            params["sup_like"] = f"{token}%"
        else:
            where.append("supervisor = '__none__'")
    elif not is_admin_bo:
        display = username.replace(".", "").replace("_", " ").upper()
        where.append("(agente = :ag1 OR agente_nombre = :ag1 OR agente = :ag2 OR agente_nombre = :ag2)")
        params["ag1"] = username
        params["ag2"] = display

    where_sql = " AND ".join(f"({w})" for w in where)
    lim = min(limit, 500)

    async with AsyncSessionLocal() as s:
        r = await s.execute(text(f"""
            SELECT * FROM lineas_clientes
            WHERE {where_sql}
            ORDER BY created_at DESC
            LIMIT :lim OFFSET :skip
        """), {**params, "lim": lim, "skip": skip})
        leads = [_fmt_lc(row) for row in r.mappings().all()]

    return {"success": True, "data": leads, "total": len(leads)}


# ── LINEAS INTERNAS (lineas_internal) ───────────────────────────────

@router.get("/api/lineas")
async def get_lineas(user: dict = Depends(current_user)):
    username = user.get("username", "")
    is_priv  = rbac.tiene(user, "lineas.gestion") or rbac.tiene(user, "lineas.supervisar")

    where:  list = []
    params: dict = {}
    if not is_priv:
        where.append("(agente = :u OR agente_nombre = :u OR created_by = :u OR registered_by = :u)")
        params["u"] = username

    where_sql = ("WHERE " + " AND ".join(where)) if where else ""

    async with AsyncSessionLocal() as s:
        r = await s.execute(text(f"""
            SELECT * FROM lineas_internal {where_sql}
            ORDER BY created_at DESC
        """), params)
        docs = []
        for row in r.mappings().all():
            d = dict(row)
            d["_id"] = str(d.get("id", ""))
            raw = d.get("data")
            if isinstance(raw, str):
                try:
                    extra = json.loads(raw)
                    if isinstance(extra, dict):
                        d.update(extra)
                except Exception:
                    pass
            for col in ("created_at", "updated_at"):
                if d.get(col) is not None:
                    d[col] = str(d[col])
            d["creadoEn"] = d.get("created_at")
            docs.append(d)

    return {"success": True, "data": docs, "count": len(docs), "user": username, "filtered": not is_priv}


class LineasBody(BaseModel):
    nombre_cliente:    str
    telefono_principal: str
    numero_cuenta:     str
    autopay:           str
    pin_seguridad:     str
    direccion:         str
    dia_venta:         str
    dia_instalacion:   str
    status:            str
    cantidad_lineas:   int
    id:                str
    mercado:           str
    # Opcional a propósito: lo resuelve el servidor desde los permisos del usuario.
    # Solo se tiene en cuenta para admin/backoffice (ver post_lineas).
    supervisor:        Optional[str] = ""
    telefonos:         Optional[List[str]] = []
    servicios:         Optional[List[str]] = []
    agenteAsignado:    Optional[str] = None
    lineas_status:     Optional[Any] = None
    lines:             Optional[List[Any]] = []
    imagen_url:        Optional[ImagenUrl] = None


@router.post("/api/lineas")
async def post_lineas(body: LineasBody, user: dict = Depends(current_user)):
    errors = []
    autopay_val  = str(body.autopay or "").lower()
    status_norm  = _normalize_status(body.status)
    mercado      = str(body.mercado or "").lower()

    if autopay_val not in ("si", "no"):
        errors.append("autopay debe ser si | no")
    if status_norm not in ("pending", "rescheduled"):
        errors.append("status inválido (permitidos: pending, repro/rescheduled)")
    if mercado not in ("bamo", "icon"):
        errors.append("mercado debe ser bamo | icon")

    # El supervisor NO lo decide el cliente. Sale de los permisos del usuario
    # (users.supervisor / users.team): antes viajaba en el body, así que un agente
    # podía registrar el lead en otro equipo simplemente cambiando la petición.
    # Admin y backoffice sí eligen — son los únicos que dan de alta por cualquier
    # team — y a ellos el formulario les sigue mostrando las opciones.
    await _cargar_supervisores_lineas()
    asignado = _supervisor_asignado(user)
    if _is_admin_bo_lineas(user):
        supervisor_val = _canon_supervisor(body.supervisor) or asignado
    else:
        # Sin supervisor asignado (agente suelto, sin team en permisos) se acepta
        # el del body: dejarlo sin salida sería peor que el riesgo que cubre.
        supervisor_val = asignado or _canon_supervisor(body.supervisor)

    if not supervisor_val:
        errors.append("No se pudo determinar el supervisor")
    elif supervisor_val not in _sup_canon_lista():
        errors.append("supervisor inválido (permitidos: " + ", ".join(k.upper() for k in _sup_canon_lista()) + ")")

    cantidad_lineas = int(body.cantidad_lineas or 0)
    if cantidad_lineas < 1 or cantidad_lineas > 10:
        errors.append("cantidad_lineas debe ser 1-10")

    telefonos = [re.sub(r"\D+", "", t) for t in (body.telefonos or []) if t]
    if len(telefonos) != cantidad_lineas:
        errors.append("La cantidad de teléfonos debe coincidir con cantidad_lineas")

    if errors:
        raise HTTPException(400, {"message": "Validación fallida", "errors": errors})

    username     = user.get("username", "")
    target_agent = username
    if rbac.tiene(user, "lineas.supervisar") and body.agenteAsignado:
        target_agent = body.agenteAsignado
    target_col_name = _normalize_col_name(target_agent)

    # Determinar nombre del team según supervisor
    # Team de Permisos del supervisor (los nuevos salen solos de users).
    team_name = _team_de_supervisor(supervisor_val)

    servicios = [str(s) for s in (body.servicios or [])]
    payload_lineas_st = body.lineas_status if isinstance(body.lineas_status, dict) else {}
    payload_lines     = body.lines or []
    initial_lineas_status: dict = {}
    initial_lines: list = []

    for i in range(cantidad_lineas):
        st = str(payload_lineas_st.get(i) or payload_lineas_st.get(str(i)) or "").strip().upper()
        if not st and i < len(payload_lines) and isinstance(payload_lines[i], dict):
            pl = payload_lines[i]
            st = str(pl.get("estado") or pl.get("status") or "").strip().upper()
        if not st:
            st = "PENDING" if status_norm == "pending" else status_norm.upper()
        initial_lineas_status[i] = st
        telf = telefonos[i] if i < len(telefonos) else ""
        serv = servicios[i] if i < len(servicios) else ""
        initial_lines.append({"telefono": telf, "servicio": serv, "estado": st})

    now = _utcnow()
    _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador

    async with AsyncSessionLocal() as s:
        r = await s.execute(text("""
            INSERT INTO lineas_clientes
                (collection_name, team, nombre_cliente, telefono_principal, numero_cuenta,
                 autopago, pin_seguridad, direccion, servicios, dia_venta, dia_instalacion,
                 status, cantidad_lineas, telefonos, mercado, supervisor,
                 agente, agente_nombre, agente_asignado, lineas_status, lines_data,
                 fuente, imagen_url, created_at, updated_at)
            VALUES
                (:col, :team_name, :nc, :tp, :nuc,
                 :ap, :pin, :dir, :svc, :dv, :di,
                 :st, :cl, :tel, :merc, :sup,
                 :ag, :ag, :aga, :lst, :ldat,
                 'CRM', :img, :now, :now)
        """), {
            "col":       target_col_name,
            "team_name": team_name,
            "nc":   body.nombre_cliente.strip().upper(),
            "tp":   re.sub(r"\D+", "", body.telefono_principal),
            "nuc":  str(body.numero_cuenta).strip(),
            "ap":   autopay_val == "si",
            "pin":  cifrar(str(body.pin_seguridad).strip()),
            "dir":  str(body.direccion).strip(),
            "svc":  json.dumps(servicios),
            "dv":   _normalize_date(body.dia_venta),
            "di":   _normalize_date(body.dia_instalacion),
            "st":   status_norm.upper(),
            "cl":   cantidad_lineas,
            "tel":  json.dumps(telefonos),
            "merc": mercado.upper(),
            "sup":  supervisor_val.upper(),
            "ag":   _normalize_agent_display(username),
            "aga":  _normalize_agent_display(target_agent),
            "lst":  json.dumps(initial_lineas_status),
            "ldat": json.dumps(initial_lines),
            "img":  str(body.imagen_url).strip() if body.imagen_url else None,
            "now":  now,
        })
        await s.commit()
        new_id = r.lastrowid

    _cache_invalidate()
    return JSONResponse({
        "success": True,
        "message": f"Guardado en TEAM_LINEAS > {target_col_name}",
        "id": str(new_id),
        "data": {
            "_id": str(new_id),
            "collection_name": target_col_name,
            "nombre_cliente": body.nombre_cliente.strip().upper(),
            "status": status_norm.upper(),
            "agente": _normalize_agent_display(username),
            "agenteAsignado": _normalize_agent_display(target_agent),
            "ID": str(body.id).strip(),
        },
    }, 201)


# ── LINEAS-TEAM update/notes/delete ─────────────────────────────────

class LineasTeamUpdateBody(BaseModel):
    id:                 str
    nombre_cliente:     Optional[str] = None
    telefono_principal: Optional[str] = None
    numero_cuenta:      Optional[str] = None
    pin_seguridad:      Optional[str] = None
    direccion:          Optional[str] = None
    cantidad_lineas:    Optional[int] = None
    status:             Optional[str] = None
    dia_venta:          Optional[str] = None
    dia_instalacion:    Optional[str] = None
    imagen_url:         Optional[ImagenUrl] = None
    supervisor:         Optional[str] = None
    mercado:            Optional[str] = None
    line_index:         Optional[int] = None
    line_telefono:      Optional[str] = None
    line_servicio:      Optional[str] = None


@router.put("/api/lineas-team/update")
async def lineas_team_update(body: LineasTeamUpdateBody, user: dict = Depends(current_user)):
    if not body.id:
        raise HTTPException(400, "ID requerido")
    try:
        mid = int(body.id)
    except ValueError:
        raise HTTPException(400, "ID inválido")

    sets:   list = ["updated_at = :now"]
    params: dict = {"id": mid, "now": _utcnow()}

    if body.nombre_cliente:
        sets.append("nombre_cliente = :nc"); params["nc"] = body.nombre_cliente.strip().upper()
    if body.telefono_principal:
        sets.append("telefono_principal = :tp"); params["tp"] = re.sub(r"\D+", "", body.telefono_principal)
    if body.numero_cuenta:
        sets.append("numero_cuenta = :nuc"); params["nuc"] = str(body.numero_cuenta).strip()
    if body.pin_seguridad is not None:
        sets.append("pin_seguridad = :pin"); params["pin"] = cifrar(str(body.pin_seguridad).strip())
    if body.direccion is not None:
        sets.append("direccion = :dir"); params["dir"] = str(body.direccion).strip()
    if body.cantidad_lineas:
        sets.append("cantidad_lineas = :cl"); params["cl"] = int(body.cantidad_lineas)
    if body.status:
        sets.append("status = :st"); params["st"] = _normalize_status(body.status).upper()
    if body.dia_venta:
        sets.append("dia_venta = :dv"); params["dv"] = _normalize_date(body.dia_venta)
    if body.dia_instalacion:
        sets.append("dia_instalacion = :di"); params["di"] = _normalize_date(body.dia_instalacion)
    if body.imagen_url is not None:
        sets.append("imagen_url = :img"); params["img"] = body.imagen_url or None
    if body.mercado is not None and body.mercado.strip():
        merc = body.mercado.strip().upper()
        if merc not in ("BAMO", "ICON"):
            raise HTTPException(400, "mercado debe ser BAMO o ICON")
        sets.append("mercado = :merc"); params["merc"] = merc
    if body.supervisor is not None and body.supervisor.strip():
        # Mismo criterio que el alta: el supervisor sale de los permisos, no del
        # cliente. Sin esta comprobación bastaba con crear el registro y editarlo
        # después para moverlo al team de otro. Admin y backoffice sí lo cambian.
        await _cargar_supervisores_lineas()
        sup_pedido = _canon_supervisor(body.supervisor)
        asignado   = _supervisor_asignado(user)
        if not _is_admin_bo_lineas(user) and asignado and sup_pedido != asignado:
            raise HTTPException(403, "No puedes mover un registro al team de otro supervisor")
        # _canon_supervisor deja la clave corta con la que se guarda ("VICTOR H");
        # antes VICTOR se escapaba de la normalización y entraba tal cual.
        sets.append("supervisor = :sup")
        params["sup"] = (sup_pedido or body.supervisor.strip()).upper()

    if body.line_index is not None:
        li = int(body.line_index)
        if li < 0 or li > 50:
            raise HTTPException(400, "line_index fuera de rango")
        if body.line_telefono is not None:
            clean_tel = re.sub(r"\D+", "", str(body.line_telefono))
            params["ltel"] = clean_tel
            params["ltel_path1"] = f"$[{li}]"
            params["ltel_path2"] = f"$[{li}].telefono"
            sets.append("telefonos = JSON_SET(COALESCE(telefonos, JSON_ARRAY()), :ltel_path1, :ltel)")
        if body.line_servicio is not None:
            params["lserv"] = body.line_servicio.strip().upper()
            params["lserv_path"] = f"$[{li}].servicio"
            # La lista de clientes, las estadísticas y el consolidado leen el servicio de la
            # columna `servicios` (un elemento por línea). Antes solo se cambiaba lines_data:
            # se guardaba, pero la ficha seguía mostrando el servicio viejo al recargar.
            params["lserv_path1"] = f"$[{li}]"
            sets.append("servicios = JSON_SET(COALESCE(servicios, JSON_ARRAY()), :lserv_path1, :lserv)")
        if body.line_telefono is not None and body.line_servicio is not None:
            sets.append("lines_data = JSON_SET(JSON_SET(COALESCE(lines_data, JSON_ARRAY()), :ltel_path2, :ltel), :lserv_path, :lserv)")
        elif body.line_telefono is not None:
            sets.append("lines_data = JSON_SET(COALESCE(lines_data, JSON_ARRAY()), :ltel_path2, :ltel)")
        elif body.line_servicio is not None:
            sets.append("lines_data = JSON_SET(COALESCE(lines_data, JSON_ARRAY()), :lserv_path, :lserv)")

    async with AsyncSessionLocal() as s:
        await _ensure_can_modify(s, mid, user)
        extra_llamada = ""
        prev_status, notif_row = "", None
        if body.status:
            pr = await s.execute(text(
                "SELECT status, nombre_cliente, agente_nombre, agente, agente_asignado, supervisor "
                "FROM lineas_clientes WHERE id = :id LIMIT 1"), {"id": mid})
            notif_row = pr.mappings().first() or {}
            prev_status = notif_row.get("status") or ""
            extra_llamada = _llamada_sets_lineas(prev_status, body.status)
        r = await s.execute(
            text(f"UPDATE lineas_clientes SET {', '.join(sets)}{extra_llamada} WHERE id = :id"), params
        )
        await s.commit()
        if r.rowcount == 0:
            raise HTTPException(404, "Registro no encontrado")

    # Notificación persistente de cambio de status (se muestra al entrar al CRM)
    if body.status and notif_row is not None:
        from notifications import record_status_change
        asyncio.create_task(record_status_change(
            seccion="lineas",
            cliente=notif_row.get("nombre_cliente") or "Sin nombre",
            old_status=prev_status,
            new_status=_normalize_status(body.status).upper(),
            actor=user.get("name") or user.get("username", ""),
            target_agente=(notif_row.get("agente_nombre") or notif_row.get("agente")
                           or notif_row.get("agente_asignado") or ""),
            target_supervisor=notif_row.get("supervisor") or "",
        ))

    _cache_invalidate()
    return {"success": True, "message": "Registro actualizado"}


class NoteBody(BaseModel):
    clientId: str
    texto:    Optional[str] = ""
    type:     Optional[str] = "general"


class NoteEditBody(BaseModel):
    clientId: str
    noteId:   str
    texto:    Optional[str] = ""


class NoteDeleteBody(BaseModel):
    noteId: str


@router.post("/api/lineas-team/notes")
async def lineas_notes_add(body: NoteBody, user: dict = Depends(current_user)):
    if not body.clientId:
        raise HTTPException(400, "clientId requerido")
    now   = _utcnow()
    _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
    texto = str(body.texto or "")[:1000]
    autor = user.get("username", "Sistema")

    async with AsyncSessionLocal() as s:
        await _ensure_can_view(s, body.clientId, user)
        r = await s.execute(text("""
            INSERT INTO lineas_notes (lead_id, texto, type, autor, created_at, updated_at)
            VALUES (:lid, :txt, :type, :autor, :now, :now)
        """), {
            "lid":   str(body.clientId),
            "txt":   texto,
            "type":  body.type or "general",
            "autor": autor,
            "now":   now,
        })
        await s.commit()
        new_id = r.lastrowid

    return {"success": True, "message": "Nota guardada", "data": {
        "_id": str(new_id), "leadId": str(body.clientId),
        "texto": texto, "type": body.type or "general",
        "autor": autor, "createdAt": str(now),
    }}


@router.post("/api/lineas-team/notes/edit")
async def lineas_notes_edit(body: NoteEditBody, user: dict = Depends(current_user)):
    if not body.clientId or not body.noteId:
        raise HTTPException(400, "clientId y noteId requeridos")
    try:
        note_id = int(body.noteId)
    except ValueError:
        raise HTTPException(400, "noteId inválido")

    async with AsyncSessionLocal() as s:
        nr = await s.execute(text("SELECT autor FROM lineas_notes WHERE id = :id LIMIT 1"), {"id": note_id})
        note_row = nr.first()
        if note_row is None:
            raise HTTPException(404, "Nota no encontrada")
        # Solo el autor de la nota o administración/backoffice pueden editarla.
        if not _is_admin_bo_lineas(user) and (note_row[0] or "") != user.get("username"):
            raise HTTPException(403, "Solo el autor puede editar esta nota")
        r = await s.execute(text("""
            UPDATE lineas_notes
            SET texto = :txt, updated_at = :now, updated_by = :by
            WHERE id = :id
        """), {
            "txt": str(body.texto or "")[:1000],
            "now": _utcnow(),
            "by":  user.get("username"),
            "id":  note_id,
        })
        await s.commit()
        if r.rowcount == 0:
            raise HTTPException(404, "Nota no encontrada")

    return {"success": True, "message": "Nota actualizada"}


@router.post("/api/lineas-team/notes/delete")
async def lineas_notes_delete(body: NoteDeleteBody, user: dict = Depends(current_user)):
    if not body.noteId:
        raise HTTPException(400, "noteId requerido")
    try:
        note_id = int(body.noteId)
    except ValueError:
        raise HTTPException(400, "noteId inválido")

    async with AsyncSessionLocal() as s:
        nr = await s.execute(text("SELECT autor FROM lineas_notes WHERE id = :id LIMIT 1"), {"id": note_id})
        note_row = nr.first()
        if note_row is None:
            raise HTTPException(404, "Nota no encontrada")
        # Solo el autor de la nota o administración/backoffice pueden borrarla.
        if not _is_admin_bo_lineas(user) and (note_row[0] or "") != user.get("username"):
            raise HTTPException(403, "Solo el autor puede eliminar esta nota")
        r = await s.execute(text("DELETE FROM lineas_notes WHERE id = :id"), {"id": note_id})
        await s.commit()
        if r.rowcount == 0:
            raise HTTPException(404, "Nota no encontrada")

    return {"success": True, "message": "Nota eliminada"}


# El listado (/api/lineas-team) ya NO trae el PIN: antes mandaba descifrados los PIN de
# todos los clientes (2.000+ para admin) y la página lo repetía cada 30 s. Ahora se pide
# uno a la vez, al pulsar «Mostrar» en la ficha, con el mismo alcance que ver la ficha,
# límite por minuto y registro en logs/audit.log (quién vio qué PIN y cuándo).
@router.get("/api/lineas-team/{client_id}/pin")
@limiter.limit("30/minute")
async def lineas_team_pin(request: Request, client_id: str, user: dict = Depends(current_user)):
    from cifrado_datos import descifrar
    import audit
    async with AsyncSessionLocal() as s:
        await _ensure_can_view(s, client_id, user)
        r = await s.execute(text("SELECT pin_seguridad FROM lineas_clientes WHERE id = :id"),
                            {"id": int(client_id)})
        fila = r.first()
    if fila is None:
        raise HTTPException(404, "Cliente no encontrado")
    audit._log("lineas_pin_ver", str(user.get("username", "")),
               request.client.host if request.client else "", {"cliente_id": int(client_id)})
    return {"success": True, "pin": descifrar(fila[0]) or ""}


@router.get("/api/lineas-team/notes/{lead_id}")
async def lineas_notes_get(lead_id: str, user: dict = Depends(current_user)):
    async with AsyncSessionLocal() as s:
        await _ensure_can_view(s, lead_id, user)
        r = await s.execute(text("""
            SELECT * FROM lineas_notes WHERE lead_id = :lid ORDER BY created_at DESC
        """), {"lid": lead_id})
        notes = []
        for row in r.mappings().all():
            n = dict(row)
            n["_id"] = str(n.get("id", ""))
            for col in ("created_at", "updated_at"):
                if n.get(col) is not None:
                    n[col] = str(n[col])
            notes.append(n)
    return {"success": True, "data": notes}


class LineasTeamDeleteBody(BaseModel):
    id: str


@router.delete("/api/lineas-team/delete")
async def lineas_team_delete(body: LineasTeamDeleteBody, user: dict = Depends(current_user)):
    # Borrado irreversible: restringido a administración / backoffice.
    if not _is_admin_bo_lineas(user):
        raise HTTPException(403, "No autorizado para eliminar registros")
    if not body.id:
        raise HTTPException(400, "ID requerido")
    try:
        mid = int(body.id)
    except ValueError:
        raise HTTPException(400, "ID inválido")

    async with AsyncSessionLocal() as s:
        r = await s.execute(text("DELETE FROM lineas_clientes WHERE id = :id"), {"id": mid})
        await s.commit()
        if r.rowcount == 0:
            raise HTTPException(404, "Registro no encontrado")

    _cache_invalidate()
    return {"success": True, "message": "Registro eliminado"}


# ── GET /api/lineas-team ─────────────────────────────────────────────

@router.get("/api/lineas-team")
async def lineas_team_list(
    month: Optional[str] = None,   # YYYY-MM — si se pasa, filtra por ese mes
    user: dict = Depends(current_user),
):
    username = str(user.get("username", ""))
    is_admin_bo   = rbac.tiene(user, "lineas.gestion")
    is_supervisor = rbac.tiene(user, "lineas.supervisar")

    cache_key = (f"__admin__{month}" if is_admin_bo else f"{username}__{month}") if month else ("__admin__" if is_admin_bo else username)
    cached = _cache_get(cache_key)
    if cached is not None:
        return {"success": True, "data": cached, "count": len(cached)}

    where:  list = []
    params: dict = {}

    if is_supervisor:
        # Team del supervisor desde el JWT (poblado en login desde permisos)
        token = _team_token(user.get("team", ""))
        if token:
            where.append("""(
                UPPER(TRIM(supervisor)) LIKE :sup_like
                OR UPPER(REPLACE(supervisor, '.', ' ')) LIKE :sup_like
            )""")
            params["sup_like"] = f"{token}%"
        else:
            where.append("supervisor = '__none__'")
    elif not is_admin_bo:
        display = username.replace(".", " ").replace("_", " ").upper()
        where.append("""(agente = :ag1 OR agente_nombre = :ag1
                         OR agente = :ag2 OR agente_nombre = :ag2
                         OR agente_asignado = :ag1 OR agente_asignado = :ag2)""")
        params["ag1"] = username
        params["ag2"] = display

    # Filtro de mes si se especifica (optimiza mucho el payload)
    if month and re.match(r"^\d{4}-\d{2}$", month):
        where.append("LEFT(COALESCE(dia_venta, created_at), 7) = :month_filter")
        params["month_filter"] = month

    where_sql = ("WHERE " + " AND ".join(f"({w})" for w in where)) if where else ""

    row_limit = 10000 if is_admin_bo else 3000

    async with AsyncSessionLocal() as s:
        r = await s.execute(text(f"""
            SELECT id, team, supervisor, agente, agente_nombre,
                   cantidad_lineas, dia_venta, dia_instalacion, status, mercado, nombre_cliente,
                   telefono_principal, numero_cuenta,
                   (pin_seguridad IS NOT NULL AND pin_seguridad <> '') AS tiene_pin, direccion,
                   telefonos, lineas_status, lines_data, servicios, imagen_url, autopago,
                   status_comision, lineas_status_comision,
                   created_at
            FROM lineas_clientes
            {where_sql}
            ORDER BY created_at DESC
            LIMIT :_lim
        """), {**params, "_lim": row_limit})
        records = [_fmt_lc(row) for row in r.mappings().all()]

    _cache_set(cache_key, records)
    return {"success": True, "data": records, "count": len(records)}


# ── PUT /api/lineas-team/status ──────────────────────────────────────

class LineasTeamStatusBody(BaseModel):
    id:     str
    status: str


@router.put("/api/lineas-team/status")
async def lineas_team_status(body: LineasTeamStatusBody, user: dict = Depends(current_user)):
    if not body.id or not body.status:
        raise HTTPException(400, "id y status requeridos")
    try:
        mid = int(body.id)
    except ValueError:
        raise HTTPException(400, "ID inválido")

    async with AsyncSessionLocal() as s:
        await _ensure_can_modify(s, mid, user)
        pr = await s.execute(text("SELECT status FROM lineas_clientes WHERE id = :id LIMIT 1"), {"id": mid})
        prev_status = (pr.first() or [""])[0] or ""
        extra = _llamada_sets_lineas(prev_status, body.status)
        r = await s.execute(text(f"""
            UPDATE lineas_clientes
            SET status = :st, updated_at = :now{extra}
            WHERE id = :id
        """), {"st": body.status.upper(), "now": _utcnow(), "id": mid})
        await s.commit()
        if r.rowcount == 0:
            raise HTTPException(404, "Registro no encontrado")

    _cache_invalidate()
    return {"success": True, "message": "Status actualizado", "status": body.status}


# ── PUT /api/lineas-team/line-status ────────────────────────────────

class LineStatusBody(BaseModel):
    clientId:  str
    lineIndex: int
    status:    str


@router.put("/api/lineas-team/line-status")
async def lineas_team_line_status(body: LineStatusBody, user: dict = Depends(current_user)):
    if not body.clientId:
        raise HTTPException(400, "clientId requerido")
    try:
        mid = int(body.clientId)
    except ValueError:
        raise HTTPException(400, "clientId inválido")

    new_status = body.status.upper()
    idx        = body.lineIndex

    async with AsyncSessionLocal() as s:
        await _ensure_can_modify(s, mid, user)
        r = await s.execute(text("""
            UPDATE lineas_clientes
            SET lineas_status = JSON_SET(COALESCE(lineas_status, '{}'),
                                         CONCAT('$.\"', :idx, '\"'), :st),
                lines_data    = JSON_SET(COALESCE(lines_data, '[]'),
                                         CONCAT('$[', :idx, '].estado'), :st),
                updated_at    = :now
            WHERE id = :id
        """), {"idx": str(idx), "st": new_status, "now": _utcnow(), "id": mid})
        await s.commit()
        if r.rowcount == 0:
            raise HTTPException(404, "Registro no encontrado")

    _cache_invalidate()
    return {"success": True, "message": "Estado de línea actualizado",
            "lineIndex": idx, "status": new_status}


# ── Status de comisión (por cliente y por línea) ─────────────────────
# Mismo catálogo que residencial (estado_comision.LISTA). Lo cambian quienes gestionan
# o supervisan Líneas, cada uno dentro de su alcance (_ensure_can_modify).

class LineasStatusComisionBody(BaseModel):
    id:              str
    status_comision: str
    lineIndex:       Optional[int] = None   # None = el del cliente; 0.. = el de esa línea


def _puede_status_comision_lineas(user: dict) -> bool:
    return _is_admin_bo_lineas(user) or rbac.tiene(user, "lineas.supervisar")


@router.put("/api/lineas-team/status-comision")
async def lineas_team_status_comision(body: LineasStatusComisionBody,
                                      user: dict = Depends(current_user)):
    from estado_comision import normalizar as normalizar_comision
    if not _puede_status_comision_lineas(user):
        raise HTTPException(403, "No autorizado")
    nuevo = normalizar_comision(body.status_comision)
    if not nuevo:
        raise HTTPException(400, "Status de comisión no válido")
    try:
        mid = int(body.id)
    except (ValueError, TypeError):
        raise HTTPException(400, "ID inválido")
    idx = body.lineIndex
    if idx is not None and not (0 <= idx < 100):
        raise HTTPException(400, "Línea inválida")

    async with AsyncSessionLocal() as s:
        await _ensure_can_modify(s, mid, user)
        if idx is None:
            r = await s.execute(text(
                "UPDATE lineas_clientes SET status_comision = :sc, updated_at = :now WHERE id = :id"),
                {"sc": nuevo, "now": _utcnow(), "id": mid})
        else:
            r = await s.execute(text("""
                UPDATE lineas_clientes
                SET lineas_status_comision = JSON_SET(COALESCE(lineas_status_comision, JSON_OBJECT()),
                                                      CONCAT('$.\"', :idx, '\"'), :sc),
                    updated_at = :now
                WHERE id = :id
            """), {"idx": str(idx), "sc": nuevo, "now": _utcnow(), "id": mid})
        await s.commit()
        if r.rowcount == 0:
            raise HTTPException(404, "Registro no encontrado")

    _cache_invalidate()
    return {"success": True, "message": "Status de comisión actualizado",
            "lineIndex": idx, "status_comision": nuevo}


# ── LLAMADAS DE VERIFICACIÓN / SEGUIMIENTO (líneas) ─────────────────

@router.get("/api/lineas-team/{client_id}/llamadas")
async def lineas_get_llamadas(client_id: str, user: dict = Depends(current_user)):
    """Historial de llamadas registradas de un cliente de líneas."""
    async with AsyncSessionLocal() as s:
        await _ensure_can_view(s, client_id, user)
        r = await s.execute(text("""
            SELECT id, lead_id, numero_llamada, tipo, imagen_url, nota, created_by, created_at
            FROM lead_llamadas
            WHERE lead_id = :lid AND source = 'lineas'
            ORDER BY numero_llamada ASC
        """), {"lid": str(client_id)})
        rows = [dict(row) for row in r.mappings().all()]
    for d in rows:
        if d.get("created_at"):
            d["created_at"] = str(d["created_at"])
    return {"success": True, "data": rows, "total": len(rows)}


class LlamadaLineasBody(BaseModel):
    imagen_url: ImagenUrl = ""
    nota:       str = ""


@router.post("/api/lineas-team/{client_id}/llamada")
async def lineas_registrar_llamada(
    client_id: str,
    body: LlamadaLineasBody,
    user: dict = Depends(current_user),
):
    """Registra una llamada de verificación/seguimiento de líneas: imagen + nota obligatorias."""
    imagen = (body.imagen_url or "").strip()
    nota   = (body.nota or "").strip()
    if not imagen:
        raise HTTPException(400, "La captura de la llamada (imagen) es obligatoria")
    if not nota:
        raise HTTPException(400, "La nota de la llamada es obligatoria")
    try:
        mid = int(client_id)
    except ValueError:
        raise HTTPException(400, "ID inválido")

    now   = _utcnow()
    _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
    autor = user.get("name") or user.get("username") or "system"

    async with AsyncSessionLocal() as s:
        r = await s.execute(text("""
            SELECT id, nombre_cliente, agente, agente_nombre, agente_asignado, status,
                   COALESCE(llamadas_realizadas,0) AS lr
            FROM lineas_clientes WHERE id = :id LIMIT 1
        """), {"id": mid})
        row = r.mappings().first()
        if not row:
            raise HTTPException(404, "Cliente no encontrado")

        if not _is_admin_bo_lineas(user):
            own = {str(row["agente"] or "").strip().lower(),
                   str(row["agente_nombre"] or "").strip().lower(),
                   str(row["agente_asignado"] or "").strip().lower()}
            me = {str(user.get("username") or "").strip().lower(),
                  str(user.get("name") or "").strip().lower()}
            if not (own & me):
                raise HTTPException(403, "Solo el dueño del cliente puede registrar la llamada")

        n_actual = int(row["lr"] or 0)
        if n_actual >= 2:
            raise HTTPException(400, "Este cliente ya tiene las 2 llamadas registradas")

        numero = n_actual + 1
        tipo   = "verificacion" if n_actual == 0 else "seguimiento"

        await s.execute(text("""
            INSERT INTO lead_llamadas (lead_id, numero_llamada, tipo, imagen_url, nota, created_by, created_at, source)
            VALUES (:lid, :num, :tipo, :img, :nota, :by, :now, 'lineas')
        """), {"lid": str(mid), "num": numero, "tipo": tipo,
               "img": imagen, "nota": nota, "by": autor, "now": now})

        # Nota también en el historial de notas de líneas
        await s.execute(text("""
            INSERT INTO lineas_notes (lead_id, texto, type, autor, created_at, updated_at)
            VALUES (:lid, :txt, 'llamada', :autor, :now, :now)
        """), {"lid": str(mid),
               "txt": f"[Llamada {numero}/2 — {tipo}] {nota}",
               "autor": autor, "now": now})

        await s.execute(text("""
            UPDATE lineas_clientes SET
              llamadas_realizadas = :num,
              fecha_ultima_llamada = :now,
              llamada_cliente = 'Completada',
              updated_at = :now
            WHERE id = :id
        """), {"num": numero, "now": now, "id": mid})
        await s.commit()

    _cache_invalidate()
    return {"success": True, "message": f"Llamada {numero}/2 registrada",
            "data": {"numero_llamada": numero, "tipo": tipo, "restantes": 2 - numero}}


# ── GET /api/lineas/team-stats ─────────────────────────────────────────────
# Devuelve ventas del mes y del día por equipo de líneas, usando los supervisores
# registrados como "Supervisor Team Lineas" en la tabla users.
# ── GET /api/lineas-stats — datos GLOBALES para métricas (sanitizados) ──
# Las pantallas de métricas de Líneas (inicio, ranking, estadísticas) son
# globales por diseño: todo agente ve el ranking/las ventas de TODOS. Lo que
# sí queda restringido por alcance es la lista de clientes con sus datos
# (GET /api/lineas-team → costumer). Por eso este endpoint devuelve todos los
# registros pero SOLO columnas no sensibles: sin teléfonos, número de cuenta,
# PIN, dirección ni imágenes (de lines_data se conserva solo el servicio).

# Estadísticas y Ranking de Líneas: lo ve cualquier usuario y abarca TODOS los clientes,
# así que no lleva datos del cliente (ni nombre, ni teléfonos: lines_data se recorta al
# servicio más abajo). Auditoría E2-9.
_STATS_COLS = ("id, team, supervisor, agente, agente_nombre, agente_asignado, "
               "collection_name, cantidad_lineas, dia_venta, dia_instalacion, "
               "status, mercado, servicios, lineas_status, "
               "lines_data, created_at")


@router.get("/api/lineas-stats")
async def lineas_stats_global(
    month:   Optional[str] = None,   # YYYY-MM → solo ese mes
    allData: Optional[str] = None,   # true → sin filtro de fecha (colchón)
    user: dict = Depends(current_user),
):
    where = ""
    params: dict = {}
    if allData not in ("true", "1", "yes"):
        if month and re.match(r"^\d{4}-\d{2}$", month):
            where = "WHERE LEFT(COALESCE(dia_venta, created_at), 7) = :p"
            params["p"] = month
        else:
            # Sin mes → año actual completo (la gráfica anual de inicio lo usa)
            where = "WHERE LEFT(COALESCE(dia_venta, created_at), 4) = :p"
            params["p"] = str(ahora_sv().year)

    cache_key = f"__stats__{params.get('p', '__all__')}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return {"success": True, "data": cached, "count": len(cached)}

    async with AsyncSessionLocal() as s:
        r = await s.execute(text(f"""
            SELECT {_STATS_COLS}
            FROM lineas_clientes
            {where}
            ORDER BY created_at DESC
            LIMIT 20000
        """), params)
        records = []
        for row in r.mappings().all():
            d = _fmt_lc(row)
            ld = d.get("lines_data")
            if isinstance(ld, list):
                d["lines_data"] = [
                    {"servicio": (x.get("servicio") if isinstance(x, dict) else None)}
                    for x in ld
                ]
            records.append(d)

    _cache_set(cache_key, records)
    return {"success": True, "data": records, "count": len(records)}


@router.get("/api/lineas-equipos/stats")
async def lineas_team_stats(
    month: Optional[str] = None,   # YYYY-MM, default: mes actual
    user: dict = Depends(current_user),
):
    _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
    if month and re.match(r"^\d{4}-\d{2}$", month):
        yr, mo = map(int, month.split("-"))
    else:
        yr, mo = _sv.year, _sv.month

    import calendar as _cal
    _, last_day = _cal.monthrange(yr, mo)
    mes_ini = f"{yr}-{mo:02d}-01"
    mes_fin = f"{yr}-{mo:02d}-{last_day:02d}"
    hoy     = _sv.strftime("%Y-%m-%d")

    # Obtener supervisores de Team Lineas desde users
    async with AsyncSessionLocal() as s:
        r = await s.execute(text("""
            SELECT username, name, team FROM users
            WHERE LOWER(role) LIKE '%supervisor team lineas%'
               OR LOWER(role) LIKE '%supervisor%lineas%'
            ORDER BY name
        """))
        supervisors = r.mappings().all()

    # Si no hay supervisores registrados, usar los conocidos como fallback
    if not supervisors:
        sup_keys = [
            {"username": "jonathan.figueroa", "name": "TEAM LINEAS JONATHAN", "team": "TEAM LINEAS JONATHAN"},
            {"username": "luis.g",            "name": "TEAM LINEAS LUIS",     "team": "TEAM LINEAS LUIS"},
        ]
    else:
        sup_keys = [dict(s) for s in supervisors]

    teams_out = []
    for sup in sup_keys:
        sup_u    = str(sup.get("username") or "").lower()
        team_lbl = str(sup.get("team") or sup.get("name") or sup_u).upper()

        async with AsyncSessionLocal() as s:
            r = await s.execute(text("""
                SELECT
                  SUM(CASE WHEN dia_venta BETWEEN :ini AND :fin THEN 1 ELSE 0 END) AS mes,
                  SUM(CASE WHEN DATE(dia_venta) = :hoy             THEN 1 ELSE 0 END) AS hoy
                FROM lineas_clientes
                WHERE (
                    LOWER(TRIM(supervisor))      = :sup
                    OR LOWER(TRIM(supervisor))   LIKE :sup_like
                )
                AND LOWER(TRIM(COALESCE(status,''))) NOT IN ('cancelled','cancelado','cancelada','cancel')
            """), {
                "ini": mes_ini, "fin": mes_fin, "hoy": hoy,
                "sup": sup_u, "sup_like": f"%{sup_u.replace('.', ' ')}%",
            })
            row = r.mappings().first()

        teams_out.append({
            "team":  team_lbl,
            "mes":   int(row["mes"]  or 0) if row else 0,
            "hoy":   int(row["hoy"]  or 0) if row else 0,
        })

    return {"success": True, "teams": teams_out, "month": f"{yr}-{mo:02d}"}
