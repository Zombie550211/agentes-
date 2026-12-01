"""Dependencias de autenticación — fuente única de verdad.

Aquí viven la configuración de JWT/cookie y los helpers de sesión que usan TODOS
los routers (incluido routers/comun/auth.py). No dupliques esta lógica en otros módulos:
si necesitas crear/decodificar tokens o leer al usuario actual, impórtalo de aquí.
"""
from fastapi import Request, Response, HTTPException, Depends
import jwt
from jwt import PyJWTError as JWTError
import os, time, math

import session_guard

JWT_SECRET = os.getenv("JWT_SECRET")
if not JWT_SECRET:
    raise RuntimeError("JWT_SECRET no configurado en variables de entorno. "
                       "Genera uno con: python -c \"import secrets; print(secrets.token_hex(32))\"")
JWT_ALGO    = "HS256"
JWT_EXPIRES_REMEMBER = 30 * 24 * 60 * 60  # 30 días — se renueva sola con el uso
# El cierre tras 1 hora sin actividad lo hace el navegador (js/core/inactivity-manager.js,
# desde el 6-nov-2026): aquí no se puede medir, porque las peticiones automáticas de las
# pestañas abiertas parecerían uso. Todas las sesiones son de 30 días renovables, con o sin
# «Recordar sesión»; los tokens cortos que ya existían pasan a 30 días en su próxima renovación.
JWT_EXPIRES = JWT_EXPIRES_REMEMBER
IS_PROD     = os.getenv("NODE_ENV") == "production"
# Debe coincidir con routers/comun/auth.py. Por defecto "lax": el frontend usa URLs
# relativas (API_BASE_URL=''), así que todas las peticiones son same-origin
# (nginx en el EC2 sirve el frontend y la API bajo el mismo dominio). Lax mitiga
# CSRF. Poner "none" solo si
# alguna vez el frontend hace fetch cross-origin directo a la API.
COOKIE_SAMESITE = os.getenv("COOKIE_SAMESITE", "lax").lower()

ADMIN_ROLES  = ("Administrador", "admin", "administrador", "Administrativo", "administrador general")

# Permiso por usuario (users.permissions) que da acceso de administrador sin cambiar el
# rol: p.ej. un supervisor sigue siendo supervisor de su equipo en Permisos, Horarios y
# Cuadratura (que leen users.role), pero su sesión entra con rol "Administrador".
PERM_ADMIN_TOTAL = "admin:full"


def rol_efectivo(role: str | None, permissions=None) -> str:
    """Rol con el que el usuario usa el CRM (el que viaja en el token)."""
    perms = permissions
    if isinstance(perms, str):
        try:
            import json
            perms = json.loads(perms)
        except ValueError:
            perms = []
    if isinstance(perms, list) and PERM_ADMIN_TOTAL in perms:
        return "Administrador"
    return str(role or "")


def _normalize_role(value: str | None) -> str:
    """Normaliza roles para comparar sin depender de mayúsculas, espacios o variantes."""
    if value is None:
        return ""
    value = str(value).strip().lower()
    value = value.replace("_", " ").replace("-", " ")
    while "  " in value:
        value = value.replace("  ", " ")
    return value


def team_seccion(team: str = "", role: str = "") -> str:
    """Clasifica un equipo/usuario en 'lineas' o 'residencial' (fuente única).

    Convención de negocio: si el nombre del EQUIPO o el ROL contienen 'linea(s)',
    pertenece a la sección de Líneas; en cualquier otro caso, a Residencial.
    Se usa para que cada sección (costumer residencial vs líneas) solo muestre
    supervisores/agentes/equipos de su propia área.
    """
    import unicodedata
    def _n(x: str) -> str:
        return unicodedata.normalize("NFD", str(x or "")).encode("ascii", "ignore").decode().lower()
    return "lineas" if ("linea" in _n(team) or "linea" in _n(role)) else "residencial"


def _get_token(request: Request) -> str | None:
    token = request.cookies.get("token")
    if not token:
        auth = request.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            token = auth[7:]
    return token


def make_token(user: dict, remember: bool = False) -> str:
    """Crea un JWT firmado a partir de un registro de usuario (flujo de login).

    `remember=True` (checkbox "Recordar sesión") emite un token de larga
    duración (30 días) en vez de la sesión corta de 30 min. La elección
    queda grabada en el propio claim "remember" para que la renovación
    por sliding-session (ver _renew_token_cookie) la respete.
    """
    now = math.floor(time.time())
    ttl = JWT_EXPIRES_REMEMBER if remember else JWT_EXPIRES
    payload = {
        "id":         str(user.get("_id") or user.get("id")),
        "username":   user.get("username", ""),
        # Nombre visible = username en todos los roles (users.name ya no se muestra;
        # el nombre legal va en users.nombre_completo, solo para Horarios/Cuadratura).
        "name":       user.get("username", ""),
        "role":       rol_efectivo(user.get("role", ""), user.get("permissions")),
        "team":       user.get("team", ""),
        "supervisor": user.get("supervisor", ""),
        "remember":   bool(remember),
        "iat":        now,
        "exp":        now + ttl,
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGO)


def decode_token(token: str) -> dict | None:
    """Devuelve el payload del JWT si es válido, o None."""
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGO])
    except JWTError:
        return None


def set_token_cookie(response: Response, token: str, max_age: int = JWT_EXPIRES) -> None:
    response.set_cookie(
        key="token", value=token,
        httponly=True,
        secure=IS_PROD,
        samesite=COOKIE_SAMESITE,
        max_age=max_age,
        path="/",
    )


def clear_token_cookie(response: Response) -> None:
    """Borra la cookie de sesión (logout, o token revocado del lado servidor)."""
    response.delete_cookie("token", path="/", samesite=COOKIE_SAMESITE)


def _renew_token_cookie(response: Response, payload: dict) -> None:
    """Sliding session: re-emite el token preservando sus claims con exp fresca.

    Respeta el claim "remember" del token original: una sesión "recordada"
    se sigue renovando a 30 días, no se recorta a los 30 min por defecto.
    """
    now = math.floor(time.time())
    remember = bool(payload.get("remember"))
    ttl = JWT_EXPIRES_REMEMBER if remember else JWT_EXPIRES
    new_payload = dict(payload)
    new_payload["iat"] = now
    new_payload["exp"] = now + ttl
    set_token_cookie(response, jwt.encode(new_payload, JWT_SECRET, algorithm=JWT_ALGO), max_age=ttl)


async def current_user(request: Request, response: Response) -> dict:
    token = _get_token(request)
    if not token:
        raise HTTPException(status_code=401, detail="No autenticado")
    decoded = decode_token(token)
    if decoded is None:
        raise HTTPException(status_code=401, detail="Token inválido")
    # Tokens emitidos antes de la regla «nombre visible = username» traen users.name.
    decoded["name"] = decoded.get("username") or decoded.get("name") or ""

    # La firma sea válida no basta: el token pudo emitirse antes de que
    # suspendieran al usuario o de que un admin cerrara todas las sesiones.
    # Ver session_guard (ambas comprobaciones van cacheadas).
    revocado = await session_guard.is_session_revoked(decoded)
    if revocado:
        # La cookie va en la propia excepción: al lanzar HTTPException, FastAPI
        # descarta este `response` y arma otro, así que tocarlo aquí no serviría.
        _borrar = Response()
        clear_token_cookie(_borrar)
        raise HTTPException(
            status_code=401, detail=revocado,
            headers={"set-cookie": _borrar.headers["set-cookie"]},
        )

    # Renovar el token si le queda menos de la mitad de vida —
    # mientras el usuario esté activo, la sesión nunca se cierra.
    # El umbral es proporcional a la duración propia del token, para que
    # una sesión "recordada" (30 días) no se renueve con el criterio de
    # 15 min de una sesión corta.
    try:
        exp = int(decoded.get("exp") or 0)
        iat = int(decoded.get("iat") or 0)
        own_ttl = (exp - iat) if (exp and iat and exp > iat) else JWT_EXPIRES
        if exp - time.time() < own_ttl / 2:
            _renew_token_cookie(response, decoded)
    except Exception as e:
        # No se corta la petición: el token sigue siendo válido, sólo no se ha
        # renovado. Pero se avisa, porque si esto falla de forma sistemática los
        # usuarios acaban expulsados al llegar al exp sin entender por qué.
        print(f"[auth] no se pudo renovar la sesión de {decoded.get('username','?')}: {e}")
    return decoded


def require_roles(*roles):
    allowed = {_normalize_role(r) for r in roles}

    async def checker(user: dict = Depends(current_user)):
        if _normalize_role(user.get("role")) not in allowed:
            raise HTTPException(status_code=403, detail="Sin permiso")
        return user
    return checker
