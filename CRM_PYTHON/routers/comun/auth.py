from fastapi import APIRouter, Request, Response, HTTPException, Depends
from pydantic import BaseModel
from typing import List, Optional
import asyncio
import bcrypt as _bcrypt
from database_mysql import AsyncSessionLocal
from sqlalchemy import text
from pathlib import Path
from limiter import limiter
from audit import log_login_ok, log_login_fail, log_logout, log_password_reset_request, log_password_reset_ok
# Auth/JWT: fuente única en deps.py — no redefinir aquí (ver mejora #5).
from deps import (
    JWT_EXPIRES, JWT_EXPIRES_REMEMBER, COOKIE_SAMESITE, current_user, _get_token, rol_efectivo,
    make_token as _make_token,
    decode_token as _decode_token,
    set_token_cookie as _set_token_cookie,
    clear_token_cookie as _clear_token_cookie,
)
import session_guard
import rbac
import auditoria_acceso
import unicodedata, re, os, json, math, time, secrets, smtplib
import datetime as _dt
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart

router = APIRouter(prefix="/api/auth", tags=["Auth"])


# ── Bloqueo de fuerza bruta POR CUENTA ───────────────────────────
# El rate limit de slowapi es por IP de origen: frena a un atacante desde una
# sola IP, pero NO protege una cuenta concreta atacada desde muchas IPs (botnet).
# Esto añade un freno independiente de la IP: tras varios fallos seguidos sobre
# el MISMO usuario, se bloquea esa cuenta un rato. En memoria del proceso (el
# despliegue corre 1 worker); un reinicio limpia los contadores, lo cual es
# aceptable para este fin. Un login correcto limpia el contador de esa cuenta.
import time as _time
import logging
log = logging.getLogger(__name__)

_LOGIN_MAX_FALLOS   = 8       # fallos seguidos antes de bloquear
_LOGIN_BLOQUEO_SEGS = 15 * 60 # duración del bloqueo
# username_normalizado -> {"n": fallos, "hasta": epoch_desbloqueo}
_login_fallos: dict[str, dict] = {}


def _login_key(username: str) -> str:
    return str(username or "").strip().lower()


def _login_bloqueado(username: str) -> int:
    """Segundos que quedan de bloqueo para esa cuenta (0 si no está bloqueada)."""
    e = _login_fallos.get(_login_key(username))
    if not e:
        return 0
    restante = int(e.get("hasta", 0) - _time.time())
    return restante if restante > 0 else 0


def _login_registra_fallo(username: str) -> None:
    k = _login_key(username)
    e = _login_fallos.get(k) or {"n": 0, "hasta": 0}
    e["n"] += 1
    if e["n"] >= _LOGIN_MAX_FALLOS:
        e["hasta"] = _time.time() + _LOGIN_BLOQUEO_SEGS
        e["n"] = 0   # reinicia el conteo; el bloqueo temporal toma el relevo
    _login_fallos[k] = e


def _login_limpia(username: str) -> None:
    _login_fallos.pop(_login_key(username), None)


# Hash bcrypt de relleno: se compara contra él cuando el usuario no existe, para que la
# respuesta tarde lo mismo y no delate qué usuarios existen.
_HASH_FALSO = _bcrypt.hashpw(b"no-existe-este-usuario", _bcrypt.gensalt(rounds=12)).decode()


async def _login_fallo_cuenta(user_id) -> None:
    """Suma un fallo a la cuenta; al llegar al máximo la bloquea _LOGIN_BLOQUEO_SEGS."""
    try:
        async with AsyncSessionLocal() as s:
            await s.execute(text("""
                UPDATE users SET
                  login_bloqueado_hasta = IF(login_fallos + 1 >= :mx, :hasta, login_bloqueado_hasta),
                  login_fallos = IF(login_fallos + 1 >= :mx, 0, login_fallos + 1)
                WHERE id = :id
            """), {"mx": _LOGIN_MAX_FALLOS, "id": user_id,
                   "hasta": _utcnow() + _dt.timedelta(seconds=_LOGIN_BLOQUEO_SEGS)})
            await s.commit()
    except Exception as e:
        print(f"[login] no se pudo anotar el fallo de {user_id}: {e}")
        _login_registra_fallo(f"id:{user_id}")


async def _login_limpia_cuenta(user_id) -> None:
    try:
        async with AsyncSessionLocal() as s:
            await s.execute(text("UPDATE users SET login_fallos = 0, login_bloqueado_hasta = NULL WHERE id = :id"),
                            {"id": user_id})
            await s.commit()
    except Exception as e:
        print(f"[login] no se pudo limpiar el contador de {user_id}: {e}")


async def marcar_cambio_password(s, user_id) -> None:
    """Las sesiones abiertas antes de este momento dejan de valer (session_guard).
    Va dentro de la misma transacción que cambia la contraseña."""
    await s.execute(text("UPDATE users SET sesion_desde = :now, login_fallos = 0, login_bloqueado_hasta = NULL WHERE id = :id"),
                    {"now": _utcnow().replace(microsecond=0), "id": user_id})


def _utcnow() -> _dt.datetime:
    """UTC naive (reemplazo no-deprecado de datetime.utcnow())."""
    return _dt.datetime.now(_dt.timezone.utc).replace(tzinfo=None)

def _hash_pwd(plain: str) -> str:
    return _bcrypt.hashpw(plain[:72].encode(), _bcrypt.gensalt(rounds=12)).decode()

def _verify_pwd(plain: str, hashed: str) -> bool:
    try:
        return _bcrypt.checkpw(plain[:72].encode(), hashed.encode())
    except Exception:
        return False

# bcrypt (rounds=12) tarda ~0.25 s de CPU. Con 1 worker, llamarlo directo en una ruta async
# congelaba TODO el CRM mientras tanto (picos de login en la mañana, o login bombardeado):
# se corre en un hilo aparte y el servidor sigue atendiendo al resto (9-dic-2026).
async def _averify_pwd(plain: str, hashed: str) -> bool:
    return await asyncio.to_thread(_verify_pwd, plain, hashed)

async def _ahash_pwd(plain: str) -> str:
    return await asyncio.to_thread(_hash_pwd, plain)

MAINTENANCE_FILE = Path(__file__).parent.parent.parent.parent / "maintenance.json"

class LoginBody(BaseModel):
    username: str
    password: str
    remember: bool = False

class MaintenanceBody(BaseModel):
    active: bool
    message: str = "El sistema se encuentra en mantenimiento. Por favor, intenta más tarde."

class RegisterBody(BaseModel):
    username: str
    password: str
    role: str
    name: str = ""
    email: str = ""
    team: str = ""
    supervisor: str = ""
    supervisorName: str = ""
    supervisorId: Optional[str] = None
    permissions: List[str] = []
    fecha_ingreso: Optional[str] = None

class ForgotPasswordBody(BaseModel):
    username: str

class VerifyCodeBody(BaseModel):
    username: str
    code: str

class ResetPasswordBody(BaseModel):
    username: str
    newPassword: str
    resetToken: Optional[str] = None

# ── Helpers ──────────────────────────────────────────────────────
def _normalize(s: str) -> str:
    return unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode()

def _username_variants(raw: str) -> list[str]:
    u = raw.strip()
    un = _normalize(u)
    is_camel = not re.search(r"[\s.]", u) and re.search(r"[a-z][A-Z]", u)
    camel_sp  = re.sub(r"([a-z])([A-Z])", r"\1 \2", u) if is_camel else u
    camel_dot = re.sub(r"([a-z])([A-Z])", r"\1.\2", u) if is_camel else u
    raw_list = [
        u, un,
        re.sub(r"\s+", ".", u),  re.sub(r"\.+", " ", u),
        re.sub(r"\s+", ".", un), re.sub(r"\.+", " ", un),
        camel_sp, camel_dot,
        _normalize(camel_sp), _normalize(camel_dot),
    ]
    return list(dict.fromkeys(v for v in raw_list if v))

def _row_to_user(row) -> dict:
    u = dict(row)
    for col in ("aliases", "permissions"):
        v = u.get(col)
        if isinstance(v, str):
            try: u[col] = json.loads(v)
            except (ValueError, TypeError): u[col] = []
        elif v is None:
            u[col] = []
    u["_id"] = str(u["id"])
    u["password"] = u.pop("password_hash", "") or ""
    return u

async def _find_user_by_variants(variants: list[str]) -> dict | None:
    async with AsyncSessionLocal() as s:
        for v in variants:
            v = v.strip()
            if not v:
                continue
            # Los empleados sin acceso al CRM (acceso_crm = 0, alta desde Horarios) no
            # existen para el login.
            q = text("SELECT * FROM users WHERE (TRIM(username) = :v OR TRIM(name) = :v) "
                     "AND COALESCE(acceso_crm, 1) = 1 LIMIT 1")
            r = await s.execute(q, {"v": v})
            row = r.mappings().first()
            if row:
                return _row_to_user(row)
    return None

async def _find_user_by_username(username: str) -> dict | None:
    async with AsyncSessionLocal() as s:
        q = text("SELECT * FROM users WHERE username = :u AND COALESCE(acceso_crm, 1) = 1 LIMIT 1")
        r = await s.execute(q, {"u": username})
        row = r.mappings().first()
        return _row_to_user(row) if row else None

def _load_maintenance() -> dict:
    try:
        if MAINTENANCE_FILE.exists():
            return json.loads(MAINTENANCE_FILE.read_text())
    except Exception as e:
        # Si el fichero está corrupto se cae al estado "sin mantenimiento", que es
        # lo seguro (no deja a nadie fuera). Pero hay que avisar: en silencio, un
        # mantenimiento activo se ignoraría sin que nadie se entere.
        print(f"[maintenance] no se pudo leer {MAINTENANCE_FILE}: {e}")
    return {"active": False, "message": "", "activeSince": None}

def _save_maintenance(state: dict):
    try:
        MAINTENANCE_FILE.write_text(json.dumps(state, indent=2))
    except Exception:
        log.warning("auth: no se pudo guardar el estado de mantenimiento", exc_info=True)

# ── RUTAS ────────────────────────────────────────────────────────

@router.post("/login")
@limiter.limit("3/minute")
async def login(request: Request, body: LoginBody, response: Response):
    ip = request.client.host if request.client else "unknown"

    # Freno por cuenta (independiente de la IP): si esta cuenta acumuló demasiados
    # fallos, se rechaza sin ni siquiera comprobar la contraseña.
    bloqueo = _login_bloqueado(body.username)
    if bloqueo:
        log_login_fail(body.username, ip)
        raise HTTPException(
            status_code=429,
            detail=f"Demasiados intentos fallidos. Intenta de nuevo en {bloqueo // 60 + 1} min.",
        )

    variants = _username_variants(body.username)
    user = await _find_user_by_variants(variants)

    # Bloqueo por la CUENTA REAL (no por lo que se escribió): el login acepta variantes
    # del mismo usuario («Daniel Martinez», «daniel.martinez»…) y antes cada una tenía
    # sus propios intentos. Se guarda en la BD para que un reinicio no lo borre.
    if user:
        hasta = user.get("login_bloqueado_hasta")
        if hasta and hasta > _utcnow():
            log_login_fail(body.username, ip)
            restante = int((hasta - _utcnow()).total_seconds())
            raise HTTPException(
                status_code=429,
                detail=f"Demasiados intentos fallidos. Intenta de nuevo en {restante // 60 + 1} min.",
            )
        # Suspendida: se avisa SIN comprobar la contraseña (antes el aviso solo salía
        # con la contraseña correcta, y así la confirmaba).
        if int(user.get("active", 1)) == 0:
            log_login_fail(body.username, ip)
            raise HTTPException(403, "Cuenta suspendida. Contacta al administrador.")

    if not user or not await _averify_pwd(body.password, user.get("password", "")):
        if user:
            await _login_fallo_cuenta(user["id"])
        else:
            await _averify_pwd(body.password, _HASH_FALSO)   # mismo tiempo de respuesta exista o no
            _login_registra_fallo(body.username)
        log_login_fail(body.username, ip)
        raise HTTPException(401, "Credenciales inválidas")

    _login_limpia(body.username)   # login correcto: se reinicia el contador
    if user.get("login_fallos") or user.get("login_bloqueado_hasta"):
        await _login_limpia_cuenta(user["id"])
    log_login_ok(user.get("username", ""), ip)
    token = _make_token(user, remember=body.remember)
    _set_token_cookie(response, token, max_age=(JWT_EXPIRES_REMEMBER if body.remember else JWT_EXPIRES))
    # El token viaja SOLO en la cookie httpOnly; no se expone en el body para
    # que JavaScript (y por tanto un XSS) nunca pueda leerlo.
    return {
        "success": True,
        "message": "Inicio de sesión exitoso",
        "user": {
            "id":         str(user.get("_id") or user.get("id")),
            "username":   user.get("username"),
            "role":       rol_efectivo(user.get("role"), user.get("permissions")),
            "rolReal":    user.get("role"),
            "team":       user.get("team"),
            "supervisor": user.get("supervisor"),
            "name":       user.get("username"),   # nombre visible = username
        },
    }


@router.post("/logout")
async def logout(request: Request, response: Response):
    token = _get_token(request)
    if token:
        decoded = _decode_token(token)
        if decoded:
            ip = request.client.host if request.client else "unknown"
            log_logout(decoded.get("username", ""), ip)
    response.delete_cookie("token", path="/", samesite=COOKIE_SAMESITE)
    return {"success": True, "message": "Sesión cerrada exitosamente"}


@router.get("/me")
async def me(user: dict = Depends(current_user)):
    doc = await _find_user_by_username(user["username"])
    if not doc:
        raise HTTPException(404, "Usuario no encontrado")
    doc.pop("password", None)
    doc["id"] = doc.get("_id")
    doc["rolReal"] = doc.get("role")
    doc["role"] = rol_efectivo(doc.get("role"), doc.get("permissions"))
    return {"success": True, "user": doc}


@router.get("/verify-server")
async def verify_server(request: Request, response: Response):
    token = _get_token(request)
    if not token:
        return {"success": False, "authenticated": False, "role": None, "username": None}

    decoded = _decode_token(token)
    if not decoded:
        return {"success": False, "authenticated": False, "role": None, "username": None}

    # Este endpoint es el que el frontend consulta para decidir si sigue logueado
    # (ver fetch-interceptor.js: ante un 401 pregunta aquí y solo redirige al login
    # si la respuesta dice que no). Por eso tiene que aplicar las mismas revocaciones
    # que deps.current_user: sin esto, a un usuario suspendido le fallaban todas las
    # peticiones con 401 pero aquí se le respondía "authenticated: true", así que se
    # quedaba atrapado en una página rota en vez de volver al login.
    revocado = await session_guard.is_session_revoked(decoded)
    if revocado:
        _clear_token_cookie(response)
        return {"success": False, "authenticated": False, "role": None,
                "username": None, "reason": revocado}

    # Sliding session: renovar el token si queda menos de la mitad de vida.
    # Respeta el claim "remember" para no recortar una sesión "recordada"
    # (30 días) al criterio de una sesión corta (30 min).
    try:
        exp = int(decoded.get("exp") or 0)
        iat = int(decoded.get("iat") or 0)
        remember = bool(decoded.get("remember"))
        own_ttl = (exp - iat) if (exp and iat and exp > iat) else JWT_EXPIRES
        if exp - time.time() < own_ttl / 2:
            ttl = JWT_EXPIRES_REMEMBER if remember else JWT_EXPIRES
            _set_token_cookie(response, _make_token(decoded, remember=remember), max_age=ttl)
    except Exception as e:
        # Igual que en deps.current_user: no rompe la petición, pero se avisa.
        print(f"[auth] no se pudo renovar la sesión de {decoded.get('username','?')}: {e}")

    maint = _load_maintenance()
    if maint.get("active") and maint.get("activeSince") and decoded.get("iat", 0) < maint["activeSince"]:
        return {"success": False, "authenticated": False, "maintenance": True, "maintenanceMessage": maint["message"]}

    user_data = {
        "id":          decoded.get("id"),
        "username":    decoded.get("username"),
        "role":        decoded.get("role"),
        "team":        decoded.get("team"),
        "supervisor":  decoded.get("supervisor"),
        "permissions": decoded.get("permissions", []),
    }

    doc = await _find_user_by_username(decoded["username"])
    if doc:
        # name: el nombre visible es siempre el username (en todos los roles)
        user_data["name"]       = doc.get("username") or decoded.get("username", "")
        if doc.get("team"):       user_data["team"]       = doc["team"]
        if doc.get("role"):
            user_data["role"]    = rol_efectivo(doc["role"], doc.get("permissions"))
            user_data["rolReal"] = doc["role"]
        if doc.get("supervisor"): user_data["supervisor"] = doc["supervisor"]
        if doc.get("avatar_url"): user_data["avatarUrl"]  = doc["avatar_url"]
        # El sidebar muestra el correo del propio usuario bajo su nombre. La columna
        # ya existía en la tabla; simplemente no se devolvía.
        if doc.get("email"):      user_data["email"]      = doc["email"]

    # Acciones que tiene (Roles y permisos): el menú y las pantallas muestran solo lo
    # que puede hacer. Es solo para la interfaz; cada API vuelve a comprobarlo.
    user_data["acciones"] = sorted(rbac.acciones_de(user_data))
    # Auditoría de llamadas: solo Monitoreo (ver auditoria_acceso.py).
    user_data["auditor"] = auditoria_acceso.puede_ver(user_data)
    return {"success": True, "authenticated": True, "user": user_data}


@router.get("/auditoria")
async def auditoria_sesion(user: dict = Depends(current_user)):
    """Para el panel del auditor (Reintento/auditor/panel): con la cookie del CRM dice quién es y si
    puede usar la Auditoría de llamadas. Así el panel no tiene login propio: es una opción más del CRM."""
    if not auditoria_acceso.puede_ver(user):
        raise HTTPException(status_code=403, detail="La Auditoría de llamadas es solo para Monitoreo")
    nombre = user.get("username") or user.get("name") or ""
    return {"success": True, "user": {"id": user.get("id"), "username": nombre, "nombre": nombre}}


@router.get("/verify")
async def verify(request: Request, response: Response):
    return await verify_server(request, response)


@router.get("/maintenance")
async def get_maintenance():
    m = _load_maintenance()
    return {"success": True, "active": m.get("active", False),
            "message": m.get("message", ""), "activeSince": m.get("activeSince")}


@router.post("/maintenance")
async def set_maintenance(body: MaintenanceBody, user: dict = Depends(rbac.requiere("sistema.administrar"))):
    if body.active:
        state = {"active": True, "message": body.message, "activeSince": math.floor(time.time())}
    else:
        state = {"active": False, "message": "", "activeSince": None}
    _save_maintenance(state)
    return {"success": True, "maintenance": state}


# ── Email helpers ────────────────────────────────────────────────
SMTP_HOST   = os.getenv("SMTP_HOST", "")
SMTP_PORT   = int(os.getenv("SMTP_PORT", "587"))
SMTP_SECURE = os.getenv("SMTP_SECURE", "").lower() == "true"
EMAIL_USER  = os.getenv("EMAIL_USER", "")
EMAIL_PASS  = os.getenv("EMAIL_PASS", "")
EMAIL_FROM  = os.getenv("EMAIL_FROM", EMAIL_USER)


def _send_email(to: str, subject: str, html: str):
    if not SMTP_HOST:
        raise RuntimeError(
            "SMTP no configurado. Agrega SMTP_HOST, SMTP_PORT, EMAIL_USER y EMAIL_PASS en .env"
        )
    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"]    = EMAIL_FROM
    msg["To"]      = to
    msg.attach(MIMEText(html, "html"))
    try:
        srv = smtplib.SMTP(SMTP_HOST, SMTP_PORT)
        if not SMTP_SECURE:
            srv.starttls()
        if EMAIL_USER and EMAIL_PASS:
            srv.login(EMAIL_USER, EMAIL_PASS)
        srv.sendmail(EMAIL_FROM, [to], msg.as_string())
        srv.quit()
    except Exception as e:
        raise RuntimeError(f"Email error: {e}")


# ── Register ─────────────────────────────────────────────────────
# Códigos viejos del formulario para áreas sin supervisor. Los teams de venta ya no van aquí:
# salen de Roles y permisos (equipos_permisos), así un team nuevo no toca el código.
TEAM_CODE_MAP = {
    "backoffice": "Backoffice",
    "administracion": "Administración",
}


def _norm_team_key(v: str) -> str:
    s = str(v or "").strip().lower()
    s = unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", s)


@router.post("/register")
async def register(body: RegisterBody, user: dict = Depends(rbac.requiere("usuarios.gestionar"))):
    username = body.username.strip()
    if not username or not body.password or not body.role:
        raise HTTPException(400, "Faltan campos obligatorios (usuario, contraseña, rol)")
    from politica_password import exigir
    from routers.admin.users import validar_username, rol_canonico, validar_equipo
    validar_username(username)
    validar_equipo(body.team)
    body.role = rol_canonico(body.role)
    exigir(body.password, username)

    async with AsyncSessionLocal() as s:
        exists = await s.execute(text("SELECT id FROM users WHERE username = :u LIMIT 1"), {"u": username})
        if exists.first():
            raise HTTPException(409, "El usuario ya existe")

        hashed = await _ahash_pwd(body.password)

        team_key = _norm_team_key(body.team)
        normalized_team = TEAM_CODE_MAP.get(team_key, body.team.strip())

        # Team y supervisor según Roles y permisos: si viene el supervisor, manda su team; si
        # viene solo el team, el supervisor es el de ese team.
        from equipos_permisos import cargar_resolver, clave
        equipos = await cargar_resolver(s)
        sup_dado = (body.supervisor or body.supervisorName or "").strip()
        team_from_supervisor = equipos.por_supervisor.get(clave(sup_dado), "") if sup_dado else ""
        normalized_team_final = team_from_supervisor or normalized_team or ""
        sup_del_team = ""
        if not sup_dado and normalized_team_final:
            r = await s.execute(text("""
                SELECT username FROM users WHERE TRIM(team) = :t AND LOWER(role) LIKE '%supervisor%'
                ORDER BY COALESCE(active, 1) DESC, id LIMIT 1
            """), {"t": normalized_team_final})
            sup_del_team = (r.scalar() or "").strip()
        sup_user_final = (body.supervisor or sup_del_team).strip()
        sup_name_final = (body.supervisorName or "").strip()

        res = await s.execute(text("""
            INSERT INTO users (username, password_hash, role, permissions, team, name, email, supervisor, fecha_ingreso)
            VALUES (:username, :password_hash, :role, :permissions, :team, :name, :email, :supervisor, :fecha_ingreso)
        """), {
            "username":      username,
            "password_hash": hashed,
            "role":          body.role,
            "permissions":   json.dumps(body.permissions),
            "team":          normalized_team_final,
            "name":          body.name,
            "email":         body.email,
            "supervisor":    sup_user_final or sup_name_final,
            "fecha_ingreso": (body.fecha_ingreso or "").strip() or None,
        })
        # id capturado ANTES del commit (tras commit el pool puede cambiar de conexión)
        new_id = res.lastrowid
        from registro_usuarios import registrar
        await registrar(user, "alta", username,
                        f"Creó el usuario con rol {body.role}"
                        + (f" en {normalized_team_final}" if normalized_team_final else "")
                        + (" y permisos de administrador" if "admin:full" in (body.permissions or []) else ""),
                        session=s)
        await s.commit()

    return {"success": True, "message": "Usuario creado", "userId": str(new_id)}


# ── Password reset helpers ────────────────────────────────────────
_RESET_EXPIRY_SECS = int(os.getenv("RESET_CODE_EXPIRY_MINUTES", "10")) * 60
_MAX_ATTEMPTS      = 5
_RESET_TOKEN_SECS  = 15 * 60
_hash_code   = _hash_pwd
_verify_code = _verify_pwd


def _gen_code() -> str:
    return str(secrets.randbelow(900000) + 100000)


def _gen_reset_token() -> str:
    return secrets.token_hex(32)


@router.post("/forgot-password")
@limiter.limit("5/minute")
async def forgot_password(request: Request, body: ForgotPasswordBody):
    username = body.username.strip()
    if not username or len(username) < 3:
        return {"success": True, "message": "Si el usuario existe, recibirás un código en tu correo."}

    async with AsyncSessionLocal() as s:
        r = await s.execute(text("SELECT id, username, email FROM users WHERE username = :u "
                                 "AND COALESCE(acceso_crm, 1) = 1 LIMIT 1"), {"u": username})
        row = r.mappings().first()

    if not row or not row.get("email"):
        return {"success": True, "message": "Si el usuario existe, recibirás un código en tu correo."}

    code       = _gen_code()
    code_hash  = await _ahash_pwd(code)
    expires_at = _utcnow() + _dt.timedelta(seconds=_RESET_EXPIRY_SECS)
    expiry_min = _RESET_EXPIRY_SECS // 60

    async with AsyncSessionLocal() as s:
        await s.execute(text("""
            UPDATE users SET
                reset_code_hash = :hash,
                reset_code_expires_at = :exp,
                reset_code_attempts = 0,
                reset_token_hash = NULL,
                reset_token_expires_at = NULL,
                reset_token_used = FALSE
            WHERE username = :u
        """), {"hash": code_hash, "exp": expires_at, "u": username})
        await s.commit()

    html = f"""<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#f5f2ed;font-family:'Helvetica Neue',Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 20px;">
  <tr><td align="center">
    <table width="520" cellpadding="0" cellspacing="0"
      style="background:#ffffff;border-radius:8px;overflow:hidden;box-shadow:0 4px 24px rgba(28,25,23,0.10);">
      <tr><td style="background:#c0392b;padding:28px 40px;">
        <span style="color:#ffffff;font-size:14px;font-weight:600;">Connecting CRM</span>
      </td></tr>
      <tr><td style="padding:40px 40px 20px;">
        <h1 style="margin:0 0 8px;font-size:24px;font-weight:700;color:#1c1917;">Código de verificación</h1>
        <p style="margin:0 0 28px;font-size:14px;color:#6b6560;">
          Solicitaste restablecer la contraseña de <strong>{username}</strong>.
        </p>
        <div style="text-align:center;margin:0 0 28px;">
          <div style="display:inline-block;background:#faf8f5;border:2px solid #e8e3db;border-radius:8px;padding:20px 40px;">
            <div style="font-size:42px;font-weight:800;letter-spacing:16px;color:#c0392b;">{code}</div>
          </div>
          <p style="margin:12px 0 0;font-size:12px;color:#b8b2aa;">
            Expira en <strong>{expiry_min} minutos</strong>.
          </p>
        </div>
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>"""

    ip = request.client.host if request.client else "unknown"
    log_password_reset_request(username, ip)
    try:
        _send_email(row["email"], "Código de verificación — Restablecer contraseña", html)
    except Exception:
        log.warning("auth: no se pudo enviar el correo con el código de restablecimiento", exc_info=True)

    # Misma respuesta exista o no el usuario (antes el correo enmascarado lo delataba).
    return {"success": True, "message": "Si el usuario existe, recibirás un código en tu correo."}


@router.post("/verify-reset-code")
@limiter.limit("10/minute")
async def verify_reset_code(request: Request, body: VerifyCodeBody):
    username = body.username.strip()
    code     = body.code.strip()
    if not username or not code or not re.match(r"^\d{6}$", code):
        raise HTTPException(400, "Datos inválidos.")

    async with AsyncSessionLocal() as s:
        r = await s.execute(text("""
            SELECT id, reset_code_hash, reset_code_expires_at, reset_code_attempts
            FROM users WHERE username = :u LIMIT 1
        """), {"u": username})
        row = r.mappings().first()

    if not row or not row.get("reset_code_hash"):
        raise HTTPException(400, "No hay solicitud de recuperación activa. Vuelve al paso 1.")

    now = _utcnow()
    exp = row["reset_code_expires_at"]
    if exp and now > exp:
        async with AsyncSessionLocal() as s:
            await s.execute(text("UPDATE users SET reset_code_hash=NULL, reset_code_expires_at=NULL, reset_code_attempts=0 WHERE username=:u"), {"u": username})
            await s.commit()
        raise HTTPException(400, "El código ha expirado. Solicita uno nuevo.")

    attempts = row.get("reset_code_attempts") or 0
    if attempts >= _MAX_ATTEMPTS:
        async with AsyncSessionLocal() as s:
            await s.execute(text("UPDATE users SET reset_code_hash=NULL, reset_code_expires_at=NULL, reset_code_attempts=0 WHERE username=:u"), {"u": username})
            await s.commit()
        raise HTTPException(400, "Superaste el máximo de intentos. Solicita un nuevo código.")

    async with AsyncSessionLocal() as s:
        await s.execute(text("UPDATE users SET reset_code_attempts = reset_code_attempts + 1 WHERE username = :u"), {"u": username})
        await s.commit()

    if not await _averify_pwd(code, row["reset_code_hash"]):
        remaining = _MAX_ATTEMPTS - (attempts + 1)
        msg = (f"Código incorrecto. Te quedan {remaining} intento{'s' if remaining != 1 else ''}."
               if remaining > 0 else "Código incorrecto. Sin intentos restantes. Solicita un nuevo código.")
        raise HTTPException(400, msg)

    reset_token      = _gen_reset_token()
    reset_token_hash = await _ahash_pwd(reset_token)
    token_expiry     = now + _dt.timedelta(seconds=_RESET_TOKEN_SECS)

    async with AsyncSessionLocal() as s:
        await s.execute(text("""
            UPDATE users SET
                reset_code_hash = NULL,
                reset_code_expires_at = NULL,
                reset_code_attempts = 0,
                reset_token_hash = :th,
                reset_token_expires_at = :te,
                reset_token_used = FALSE
            WHERE username = :u
        """), {"th": reset_token_hash, "te": token_expiry, "u": username})
        await s.commit()

    return {"success": True, "resetToken": reset_token}


@router.post("/reset-password")
@limiter.limit("5/minute")
async def reset_password(request: Request, body: ResetPasswordBody):
    username     = body.username.strip()
    new_password = body.newPassword

    if not username or not new_password:
        raise HTTPException(400, "Campos requeridos: username, newPassword")

    from politica_password import exigir
    exigir(new_password, username)

    if body.resetToken:
        reset_token = body.resetToken
        if len(reset_token) != 64:
            raise HTTPException(400, "Token de recuperación inválido.")

        async with AsyncSessionLocal() as s:
            r = await s.execute(text("""
                SELECT id, reset_token_hash, reset_token_expires_at, reset_token_used
                FROM users WHERE username = :u LIMIT 1
            """), {"u": username})
            row = r.mappings().first()

        if not row or not row.get("reset_token_hash"):
            raise HTTPException(400, "Token de recuperación no válido o ya utilizado.")

        now = _utcnow()
        if row.get("reset_token_expires_at") and now > row["reset_token_expires_at"]:
            async with AsyncSessionLocal() as s:
                await s.execute(text("UPDATE users SET reset_token_hash=NULL, reset_token_expires_at=NULL, reset_token_used=TRUE WHERE username=:u"), {"u": username})
                await s.commit()
            raise HTTPException(400, "El token de recuperación ha expirado. Inicia el proceso nuevamente.")

        if row.get("reset_token_used"):
            raise HTTPException(400, "Este token ya fue utilizado.")

        if not await _averify_pwd(reset_token, row["reset_token_hash"]):
            raise HTTPException(400, "Token de recuperación inválido.")

        hashed = await _ahash_pwd(new_password)
        async with AsyncSessionLocal() as s:
            await s.execute(text("""
                UPDATE users SET
                    password_hash = :h,
                    reset_token_hash = NULL,
                    reset_token_expires_at = NULL,
                    reset_token_used = TRUE
                WHERE username = :u
            """), {"h": hashed, "u": username})
            await marcar_cambio_password(s, row["id"])
            await s.commit()
        session_guard.invalidate_user(row["id"])
        ip = request.client.host if request.client else "unknown"
        log_password_reset_ok(username, ip)
        return {"success": True, "message": "Contraseña actualizada exitosamente."}

    # Admin reset flow
    token = _get_token(request)
    if not token:
        raise HTTPException(401, "Acceso denegado. Token no proporcionado.")
    decoded = _decode_token(token)
    if not decoded or decoded.get("role") not in ("admin", "Administrador", "administrador"):
        raise HTTPException(403, "Sin permiso")
    # Mismas comprobaciones que current_user: una sesión cerrada, suspendida o con el
    # rol cambiado no puede resetear contraseñas aunque el token siga firmado.
    if await session_guard.is_session_revoked(decoded):
        raise HTTPException(401, "Sesión no válida. Vuelve a iniciar sesión.")

    variants = list(dict.fromkeys([
        username,
        re.sub(r"\s+", ".", username),
        re.sub(r"[.]+", " ", username),
        re.sub(r"[.\s]+", " ", username),
        re.sub(r"[.\s]+", ".", username),
    ]))

    user_doc = await _find_user_by_variants(variants)
    if not user_doc:
        raise HTTPException(404, "Usuario no encontrado")

    hashed = await _ahash_pwd(new_password)
    async with AsyncSessionLocal() as s:
        await s.execute(text("UPDATE users SET password_hash = :h WHERE id = :id"), {"h": hashed, "id": user_doc["id"]})
        await marcar_cambio_password(s, user_doc["id"])
        from registro_usuarios import registrar
        await registrar(decoded, "cuenta", user_doc.get("username"), "Cambió la contraseña", session=s)
        await s.commit()
    session_guard.invalidate_user(user_doc["id"])
    return {"success": True, "message": "Contraseña restablecida"}
