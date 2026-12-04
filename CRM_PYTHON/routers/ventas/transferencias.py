"""Transferencias de llamadas entre secciones.

Residencial transfiere llamadas a un agente de un team de Líneas, y Líneas a un
agente de un team de Residencial. La sección de cada team sale de
deps.team_seccion (fuente única), así que el destino es siempre la sección
contraria a la de origen.

Resultado: el agente que RECIBIÓ la transferencia (o el supervisor de su team) la cierra con uno de los
estados de RESULTADOS y una captura (obligatoria para "Venta completada"). Si la transferencia
llegó a Líneas, la venta completada lleva además cuántas líneas se vendieron (1-5),
porque la promoción paga por línea. Una vez completada
solo admin / back office pueden cambiarla, porque es lo que cuenta para la
promoción de transferencias.

Cola: ninguna transferencia se dirige a mano. Se asigna sola al primero de la cola de la
sección que la recibe (Líneas para lo que transfiere Residencial y al revés) = sus agentes CONECTADOS (con el centro de notificaciones
abierto, realtime) ordenados por la última transferencia que recibieron (el que hace más
que no recibe, o nunca, va primero). Al recibir una baja al final. Un lock serializa las
asignaciones simultáneas (el despliegue corre con un solo worker, ver realtime.py).

Protección de 24 h: desde que una transferencia se asigna (asignada_at; las viejas, su
created_at), el agente que la recibió tiene PROTECCION_H horas para registrar el resultado.
Mientras tanto los demás agentes del departamento destino la ven con candado. Si pasa el
plazo sin resultado queda LIBRE: bucle_liberadas() avisa a todo ese departamento y
cualquiera de sus agentes puede tomarla (POST /{id}/tomar), con una protección nueva.

Visibilidad del historial:
  - admin / back office → todas las transferencias de la sección.
  - supervisor          → las que hizo o recibió su team.
  - agente              → las que hizo o recibió él.
"""
import asyncio
import io
import os
from datetime import datetime, timedelta, timezone
import re

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import text

from database_mysql import AsyncSessionLocal
from deps import current_user, team_seccion
import rbac
from tiempo_sv import TZ_SV
import realtime

router = APIRouter(prefix="/api/transferencias", tags=["Transferencias de llamadas"])

_SECCIONES = ("residencial", "lineas")
# Teams que no atienden llamadas (mismo criterio que Tiempo laboral). El filtro es por
# team y no por rol: quien está en un team de venta recibe transferencias aunque su rol
# sea otro (p.ej. Edward Ramirez, rol Administrador en TEAM LINEAS JONATHAN).
_TEAM_EXCLUIDO = re.compile(r"backoffice|back office|icon|usa|administra|monitoreo", re.I)

RESULTADOS = {
    "completada": "Venta completada",
    "fraude": "Fraude",
    "balance": "Balance",
    "pago_full": "Pago full",
    "no_interesado": "No interesado",
    "seguimiento": "En seguimiento",
}
# Antes también había "no_realizada": las filas que lo tienen se siguen mostrando, pero
# ya no se puede registrar.
# Solo capturas subidas al propio CRM como imagen (/api/files/upload las guarda en BD).
_URL_CAPTURA = re.compile(r"^/api/files/(\d+)/image$")
_MAX_LINEAS = 5


# «TRF-000123», «trf123», «#123» o «123» en el buscador → id 123.
_BUSCA_ID = re.compile(r"^(?:#|trf-?)?0*(\d{1,9})$", re.I)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _uid(user: dict) -> int:
    try:
        return int(user.get("id") or 0)
    except (TypeError, ValueError):
        return 0


def _contraria(seccion: str) -> str:
    return "lineas" if seccion == "residencial" else "residencial"


# Única persona que gestiona la cola de transferencias: poner/quitar pausa (a sí mismo o a
# cualquiera). Los administradores y supervisores de Líneas también (_puede_pausar);
# agentes y BO no.
# Se compara el username normalizado (minúsculas, «.»/«_» → espacio).
_GESTORES_COLA = {"jonathan figueroa", "jonathan f"}


def _es_gestor_cola(user: dict) -> bool:
    u = re.sub(r"[._]+", " ", str(user.get("username") or "")).strip().lower()
    return re.sub(r"\s+", " ", u) in _GESTORES_COLA


def _gestiona_cola(user: dict) -> bool:
    """Prioridad, pausa, status de otros y «Fuera de transferencias»: JONATHAN F, los
    administradores y los supervisores de Líneas."""
    # JONATHAN F por usuario; el resto por Roles y permisos (rbac.py).
    return _es_gestor_cola(user) or rbac.tiene(user, "transferencias.gestionar_cola")


def _puede_pausar(user: dict) -> bool:
    """Pausa de la cola: JONATHAN F, administradores y supervisores de Líneas."""
    return _gestiona_cola(user)


async def _sin_volver_a_dispo(s, user: dict) -> bool:
    """Agente de Líneas sin permiso de gestionar la cola: puede ponerse en LUNCH o NO DISPO,
    pero no volver solo a DISPO (ni por error ni a propósito, aunque cierre sesión y vuelva
    a entrar). Lo devuelve a DISPO un supervisor, JONATHAN F o un administrador."""
    if _gestiona_cola(user):
        return False
    return await _seccion_de(s, user) == "lineas"


def _es_agente(role: str) -> bool:
    """Agente de venta: roles «Agente», «Lineas-Agentes» y «vendedor»."""
    r = str(role or "").lower()
    return ("agente" in r or "vendedor" in r) and "supervisor" not in r


def _es_supervisor(role: str) -> bool:
    return "supervisor" in str(role or "").lower()


def _validar_seccion(seccion: str) -> str:
    s = str(seccion or "").strip().lower()
    if s not in _SECCIONES:
        raise HTTPException(400, "Sección inválida (residencial o lineas)")
    return s


async def _mi_team(s, user: dict) -> str:
    """Team actual del usuario según la BD (el del token puede estar desfasado)."""
    r = await s.execute(text("SELECT team FROM users WHERE id = :id"), {"id": _uid(user)})
    return ((r.scalar() or user.get("team") or "")).strip()


async def _puede_cerrar(s, user: dict, row) -> bool:
    """Quien recibió la transferencia, o el supervisor del team que la recibió."""
    if row["agente_destino_id"] == _uid(user):
        return True
    if not rbac.tiene(user, "transferencias.su_equipo"):
        return False
    mi_team = await _mi_team(s, user)
    return bool(mi_team) and mi_team.lower() == str(row["team_destino"] or "").strip().lower()


async def _agentes_por_team(s, seccion_destino: str, incluir_excluidos: bool = False) -> dict[str, list[dict]]:
    """Agentes activos de los teams de la sección indicada, agrupados por team.
    `incluir_excluidos`: también los apartados de transferencias (para reasignar una ya hecha)."""
    excluidos = "" if incluir_excluidos else \
        "AND id NOT IN (SELECT user_id FROM transferencias_excluidos WHERE hasta >= :hoy)"
    r = await s.execute(text(f"""
        SELECT id, username, name, role, TRIM(team) AS team FROM users
        WHERE COALESCE(active, 1) = 1 AND team IS NOT NULL AND TRIM(team) != ''
          AND COALESCE(acceso_crm, 1) = 1   -- sin usuario no puede atender la transferencia
          -- Apartados de transferencias hasta una fecha (tabla transferencias_excluidos, 0088)
          {excluidos}
        ORDER BY TRIM(team), username
    """), {"hoy": _hoy_sv()})
    teams: dict[str, list[dict]] = {}
    for u in r.mappings().all():
        team = u["team"]
        if team_seccion(team) != seccion_destino or _TEAM_EXCLUIDO.search(team):
            continue
        # Solo agentes: fuera supervisores, administradores, back office…
        if not _es_agente(u["role"]):
            continue
        teams.setdefault(team, []).append({
            "id": int(u["id"]),
            "nombre": (u["username"] or "").strip(),
            "username": u["username"],
            "role": u["role"] or "",
        })
    return teams


# Ranking: los supervisores y Control de calidad no venden; solo salen si tienen alguna
# transferencia en el periodo (siguen pudiendo recibirlas en el formulario).
_FUERA_RANKING = re.compile(r"calidad", re.I)


# ── GET /api/transferencias/destinos?origen=residencial ─────────────
@router.get("/destinos")
async def destinos(origen: str, user: dict = Depends(current_user)):
    origen = _validar_seccion(origen)
    async with AsyncSessionLocal() as s:
        teams = await _agentes_por_team(s, _contraria(origen))
    return {
        "success": True,
        "seccion_destino": _contraria(origen),
        "teams": [{"team": t, "agentes": a} for t, a in teams.items()],
    }


def _rango_dias_sv(desde: str, hasta: str) -> dict:
    """desde/hasta (YYYY-MM-DD) son días de El Salvador; created_at se guarda en UTC.

    Antes se comparaban tal cual: lo transferido de 18:00 a 23:59 (hora SV) caía en el
    día UTC siguiente y no salía en «Hoy» al crearlo. Devuelve los límites en UTC
    (desde = 00:00 SV de ese día; hasta = 00:00 SV del día siguiente, exclusivo)."""
    params: dict = {}
    for nombre, valor in (("desde", desde), ("hasta", hasta)):
        if not valor:
            continue
        try:
            dia = datetime.strptime(valor, "%Y-%m-%d")
        except ValueError:
            raise HTTPException(400, f"{nombre} debe ser YYYY-MM-DD")
        if nombre == "hasta":
            dia += timedelta(days=1)
        params[nombre] = dia.replace(tzinfo=TZ_SV).astimezone(timezone.utc).replace(tzinfo=None)
    return params


# ── GET /api/transferencias/ranking?seccion=residencial&desde=…&hasta=… ──
@router.get("/ranking")
async def ranking(seccion: str, desde: str = "", hasta: str = "",
                  user: dict = Depends(current_user)):
    """Por cada agente de la sección, en el periodo: transferencias que HIZO (enviadas) y
    que RECIBIÓ de la otra sección (recibidas), con las cerradas como venta de cada una.
    Lo ve cualquier usuario: solo nombres y cantidades, como los rankings. Entran todos los
    agentes de los teams de la sección, también con 0 (menos supervisores y Control de
    calidad sin movimiento). La página elige qué contar según su
    filtro Todas / Enviadas / Recibidas."""
    seccion = _validar_seccion(seccion)
    where = []
    params: dict = {"sec": seccion}
    params.update(_rango_dias_sv(desde, hasta))
    if "desde" in params:
        where.append("t.created_at >= :desde")
    if "hasta" in params:
        where.append("t.created_at < :hasta")
    rango = "".join(" AND " + w for w in where)
    async with AsyncSessionLocal() as s:
        teams = await _agentes_por_team(s, seccion)
        r = await s.execute(text(f"""
            SELECT LOWER(t.created_by) AS clave, COUNT(*) AS total,
                   SUM(t.resultado = 'completada') AS cerradas
            FROM transferencias_llamadas t
            WHERE t.seccion_origen = :sec{rango}
            GROUP BY LOWER(t.created_by)
        """), params)
        enviadas = {str(x["clave"] or ""): x for x in r.mappings().all()}
        r = await s.execute(text(f"""
            SELECT t.agente_destino_id AS clave, COUNT(*) AS total,
                   SUM(t.resultado = 'completada') AS cerradas
            FROM transferencias_llamadas t
            WHERE t.seccion_origen <> :sec{rango}
            GROUP BY t.agente_destino_id
        """), params)
        recibidas = {int(x["clave"] or 0): x for x in r.mappings().all()}
    filas = []
    for team, agentes in teams.items():
        for a in agentes:
            e = enviadas.get(str(a["username"] or "").lower())
            rc = recibidas.get(a["id"])
            if not e and not rc and (_es_supervisor(a["role"]) or _FUERA_RANKING.search(team)):
                continue
            filas.append({
                "nombre": a["nombre"], "team": team,
                "enviadas": int(e["total"]) if e else 0,
                "enviadas_cerradas": int(e["cerradas"] or 0) if e else 0,
                "recibidas": int(rc["total"]) if rc else 0,
                "recibidas_cerradas": int(rc["cerradas"] or 0) if rc else 0,
            })
    return {"success": True, "agentes": filas}


class TransferenciaIn(BaseModel):
    origen: str
    telefono: str = Field(..., max_length=30)
    motivo: str = Field(..., max_length=1000)
    nombre_cliente: str = Field(..., max_length=150)
    direccion: str = Field(..., max_length=300)
    # Solo Líneas → Residencial elige destino; Residencial → Líneas lo asigna la cola.
    team_destino: str = Field("", max_length=100)
    agente_destino_id: int = 0


# ── Valor de cada línea (monedero de quien transfirió) ─────────────
# Según los días desde la transferencia hasta que se cierra como venta completada.
# Las completadas antes de existir la regla no tienen valor_linea y cuentan $1.
VALOR_LINEA = ((15, 1.00), (22, 0.50))   # hasta el día 15: $1 · hasta el día 22: $0.50
VALOR_LINEA_DESPUES = 0.25                 # desde el día 23


def valor_por_linea(transferida, completada) -> float:
    dias = (completada - transferida).total_seconds() / 86400
    for tope, valor in VALOR_LINEA:
        if dias <= tope:
            return valor
    return VALOR_LINEA_DESPUES


# ── GET /api/transferencias/monedas-pendientes ── ventas completadas de lo que YO transferí
#    cuya moneda aún no vi (la página la anima una vez y luego llama a monedas-vistas) ──
@router.get("/monedas-pendientes")
async def monedas_pendientes(user: dict = Depends(current_user)):
    async with AsyncSessionLocal() as s:
        r = await s.execute(text("""
            SELECT id, nombre_cliente, lineas, COALESCE(valor_linea, 1.00) AS valor_linea
            FROM transferencias_llamadas
            WHERE created_by = :yo AND resultado = 'completada' AND moneda_vista_at IS NULL
            ORDER BY resultado_at ASC LIMIT 50"""), {"yo": user.get("username")})
        filas = [{"id": int(x["id"]), "cliente": x["nombre_cliente"], "lineas": int(x["lineas"] or 1),
                  "valor_linea": float(x["valor_linea"])} for x in r.mappings().all()]
    for f in filas:
        f["monto"] = round(f["lineas"] * f["valor_linea"], 2)
    return {"success": True, "ventas": filas}


# ── POST /api/transferencias/monedas-vistas {ids} ── la animación de la moneda ya se vio ──
@router.post("/monedas-vistas")
async def monedas_vistas(body: dict, user: dict = Depends(current_user)):
    ids = [int(x) for x in (body.get("ids") or []) if str(x).isdigit()][:200]
    if ids:
        async with AsyncSessionLocal() as s:
            await s.execute(text(f"""
                UPDATE transferencias_llamadas SET moneda_vista_at = :ahora
                WHERE id IN ({",".join(map(str, ids))}) AND created_by = :yo AND moneda_vista_at IS NULL"""),
                {"ahora": _utcnow(), "yo": user.get("username")})
            await s.commit()
    return {"success": True}


async def _supervisor_por_team(s) -> dict[str, str]:
    """team (minúsculas) → supervisor. users.supervisor guarda iniciales, así que se toma del
    team: quien tiene rol de supervisor (o administrador) en él, prefiriendo al que comparte
    nombre con el team («TEAM LINEAS JONATHAN» → JONATHAN F)."""
    r = await s.execute(text("""
        SELECT username, role, TRIM(team) AS team FROM users
        WHERE team IS NOT NULL AND TRIM(team) <> '' AND COALESCE(active, 1) = 1
          AND (LOWER(role) LIKE '%supervisor%' OR LOWER(role) LIKE '%admin%')"""))
    por_team: dict[str, list] = {}
    for u in r.mappings().all():
        por_team.setdefault(u["team"].lower(), []).append(u)
    out = {}
    for team, us in por_team.items():
        palabras = {w for w in re.split(r"\W+", team) if len(w) > 2 and w not in ("team", "lineas")}
        def puntos(u):
            nombre = {w for w in re.split(r"\W+", str(u["username"] or "").lower()) if w}
            return (len(palabras & nombre), "supervisor" in str(u["role"] or "").lower())
        out[team] = max(us, key=puntos)["username"].strip()
    return out


# ── Protección de 24 h y transferencias libres ──────────────────────
PROTECCION_H = 24
_FIN_PROTECCION = f"DATE_ADD(COALESCE(t.asignada_at, t.created_at), INTERVAL {PROTECCION_H} HOUR)"


def _vencida(iso_z) -> bool:
    if not iso_z:
        return False
    return datetime.strptime(iso_z, "%Y-%m-%dT%H:%M:%SZ") <= _utcnow()


async def _seccion_de(s, user: dict) -> str:
    mi_team = await _mi_team(s, user)
    return team_seccion(mi_team, user.get("role", "")) if mi_team else ""


# ── POST /api/transferencias/{id}/tomar ── un agente del departamento toma una libre ──
@router.post("/{tid}/tomar")
async def tomar(tid: int, user: dict = Depends(current_user)):
    async with _cola_lock, AsyncSessionLocal() as s:
        r = await s.execute(text(f"""
            SELECT t.id, t.seccion_origen, t.resultado, t.agente_destino_id,
                   DATE_FORMAT({_FIN_PROTECCION}, '%Y-%m-%dT%H:%i:%sZ') AS protegido_hasta
            FROM transferencias_llamadas t WHERE t.id = :id"""), {"id": tid})
        t = r.mappings().first()
        if not t:
            raise HTTPException(404, "Transferencia no encontrada")
        if t["resultado"]:
            raise HTTPException(409, "Esa transferencia ya fue gestionada")
        if not _vencida(t["protegido_hasta"]):
            raise HTTPException(409, "Sigue protegida para el agente que la recibió")
        if await _seccion_de(s, user) != _contraria(t["seccion_origen"]):
            raise HTTPException(403, "Solo los agentes del departamento que la recibió pueden tomarla")
        r = await s.execute(text("SELECT username, team FROM users WHERE id = :id"), {"id": _uid(user)})
        yo = r.mappings().first() or {}
        await s.execute(text("""
            UPDATE transferencias_llamadas
            SET agente_destino_id = :yo, agente_destino_nombre = :nombre, team_destino = :team,
                asignada_at = :ahora, libre_aviso_at = NULL
            WHERE id = :id AND resultado IS NULL"""), {
            "yo": _uid(user), "nombre": (yo.get("username") or user.get("username") or "").strip(),
            "team": (yo.get("team") or "").strip(), "ahora": _utcnow(), "id": tid})
        await s.commit()
    realtime.avisar_cola()
    return {"success": True, "message": f"La tomaste: tienes {PROTECCION_H} h para gestionarla"}


# ── Reasignar: la transferencia pasa al agente que de verdad cerró la venta ─────
class ReasignarIn(BaseModel):
    agente_id: int = Field(..., gt=0)
    motivo: Optional[str] = Field(None, max_length=300)


async def _puede_reasignar(s, user: dict, team_destino: str, team_nuevo: str = "") -> bool:
    """Administración (ver todas) siempre; un supervisor, si la transferencia la recibió su
    team o el agente al que se pasa es de su team."""
    if rbac.tiene(user, "transferencias.ver_todas"):
        return True
    if not rbac.tiene(user, "transferencias.su_equipo"):
        return False
    mi_team = (await _mi_team(s, user)).lower()
    return bool(mi_team) and mi_team in {str(team_destino or "").strip().lower(),
                                         str(team_nuevo or "").strip().lower()}


@router.get("/{tid}/candidatos")
async def candidatos_reasignar(tid: int, user: dict = Depends(current_user)):
    """Agentes del departamento que recibió la transferencia, para reasignarla."""
    async with AsyncSessionLocal() as s:
        r = await s.execute(text("SELECT seccion_origen, team_destino, agente_destino_id "
                                 "FROM transferencias_llamadas WHERE id = :id"), {"id": tid})
        t = r.mappings().first()
        if not t:
            raise HTTPException(404, "Transferencia no encontrada")
        gestion = rbac.tiene(user, "transferencias.ver_todas")
        if not gestion and not rbac.tiene(user, "transferencias.su_equipo"):
            raise HTTPException(403, "Solo supervisores y administración pueden reasignar")
        teams = await _agentes_por_team(s, _contraria(t["seccion_origen"]), incluir_excluidos=True)
        mi_team = "" if gestion else (await _mi_team(s, user)).lower()
    propia = gestion or mi_team == str(t["team_destino"] or "").strip().lower()
    salida = []
    for team, agentes in teams.items():
        # Un supervisor de otro team solo puede pasarla a un agente suyo.
        if not propia and team.lower() != mi_team:
            continue
        lista = [a for a in agentes if a["id"] != t["agente_destino_id"]]
        if lista:
            salida.append({"team": team, "agentes": lista})
    return {"success": True, "teams": salida}


@router.post("/{tid}/reasignar")
async def reasignar(tid: int, body: ReasignarIn, user: dict = Depends(current_user)):
    async with _cola_lock, AsyncSessionLocal() as s:
        r = await s.execute(text("""
            SELECT seccion_origen, agente_destino_id, agente_destino_nombre, team_destino, resultado
            FROM transferencias_llamadas WHERE id = :id"""), {"id": tid})
        t = r.mappings().first()
        if not t:
            raise HTTPException(404, "Transferencia no encontrada")
        if body.agente_id == t["agente_destino_id"]:
            raise HTTPException(400, "Ese agente ya es quien la tiene asignada")
        teams = await _agentes_por_team(s, _contraria(t["seccion_origen"]), incluir_excluidos=True)
        nuevo = next(({**a, "team": team} for team, ag in teams.items() for a in ag
                      if a["id"] == body.agente_id), None)
        if not nuevo:
            raise HTTPException(400, "Ese agente no es del departamento que recibió la transferencia")
        if not await _puede_reasignar(s, user, t["team_destino"], nuevo["team"]):
            raise HTTPException(403, "Solo supervisores (de su team) y administración pueden reasignar")
        ahora = _utcnow()
        await s.execute(text("""
            UPDATE transferencias_llamadas
               SET agente_destino_id = :aid, agente_destino_nombre = :nombre, team_destino = :team,
                   -- Si sigue pendiente, el nuevo agente recibe su propia protección.
                   asignada_at = IF(resultado IS NULL, :ahora, asignada_at),
                   libre_aviso_at = IF(resultado IS NULL, NULL, libre_aviso_at),
                   reasignada_de = :de, reasignada_por = :por, reasignada_at = :ahora,
                   reasignada_motivo = :motivo
             WHERE id = :id"""), {
            "aid": nuevo["id"], "nombre": nuevo["nombre"], "team": nuevo["team"], "ahora": ahora,
            "de": (t["agente_destino_nombre"] or "").strip() or None,
            "por": (user.get("name") or user.get("username") or "").strip(),
            "motivo": (body.motivo or "").strip() or None, "id": tid})
        await s.commit()
    realtime.avisar_cola()
    return {"success": True, "message": f"Transferencia reasignada a {nuevo['nombre']}"}


async def _avisar_liberadas() -> int:
    """Marca las transferencias que acaban de quedar libres y avisa a todo el departamento
    destino (canal personal de cada uno de sus usuarios). Devuelve cuántas liberó."""
    async with AsyncSessionLocal() as s:
        r = await s.execute(text(f"""
            SELECT t.id, t.seccion_origen, t.nombre_cliente, t.agente_destino_nombre
            FROM transferencias_llamadas t
            WHERE t.resultado IS NULL AND t.libre_aviso_at IS NULL
              AND {_FIN_PROTECCION} <= UTC_TIMESTAMP()
              AND t.created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 7 DAY)"""))
        libres = [dict(x) for x in r.mappings().all()]
        if not libres:
            return 0
        await s.execute(text(f"UPDATE transferencias_llamadas SET libre_aviso_at = :ahora "
                             f"WHERE id IN ({','.join(str(int(x['id'])) for x in libres)})"),
                        {"ahora": _utcnow()})
        await s.commit()
        r = await s.execute(text("""SELECT id, role, team FROM users
                                    WHERE COALESCE(active, 1) = 1 AND COALESCE(acceso_crm, 1) = 1"""))
        usuarios = [dict(x) for x in r.mappings().all()]
    for seccion in ("lineas", "residencial"):
        grupo = [x for x in libres if _contraria(x["seccion_origen"]) == seccion]
        if not grupo:
            continue
        evento = {"type": "transferencias_libres", "seccion": seccion, "cantidad": len(grupo),
                  "clientes": [x["nombre_cliente"] for x in grupo][:10]}
        for u in usuarios:
            if (u["team"] or "").strip() and team_seccion(u["team"], u["role"] or "") == seccion:
                await realtime.publish(realtime.canal_usuario(u["id"]), evento)
        await realtime.publish(realtime.CANAL_ADMIN, evento)   # los administradores ven todas
    return len(libres)


async def bucle_liberadas():
    """Cada minuto: avisa de las transferencias que cumplieron sus 24 h sin gestionar."""
    while True:
        try:
            n = await _avisar_liberadas()
            if n:
                print(f"[transferencias] {n} liberadas: aviso al departamento")
        except Exception as e:
            print(f"[transferencias] bucle_liberadas: {e}")
        await asyncio.sleep(60)


# ── Cola de agentes (de Líneas para lo que transfiere Residencial y viceversa) ──
_cola_lock = asyncio.Lock()

# «Pausa» (almuerzo, se levanta del puesto): el agente no recibe transferencias y sigue en la
# lista aunque se desconecte o se le cierre la sesión. Al quitarla va al FINAL de la cola
# (_al_final), como quien vuelve a DISPO. _turno_fijo es de la regla anterior (conservaba el
# lugar); ya no se crea, solo se limpia. Se guardan en la tabla
# transferencias_cola_pausa (migración 0086) para que un reinicio o despliegue no las borre;
# estos dicts son su copia en memoria (un solo worker), cargada en la primera consulta.
_pausas: dict[int, dict] = {}        # user_id -> {"turno": datetime|None, "desde": datetime}
_turno_fijo: dict[int, dict] = {}    # user_id -> {"turno": datetime|None, "desde": datetime}
_pausas_cargadas = False

# Status que elige el agente (o JONATHAN F / un administrador por él): sólo «dispo» recibe
# transferencias. «launch» (almuerzo) y «no_dispo» lo dejan suspendido —sigue en la cola
# con su turno, pero se lo salta— hasta que vuelva a «dispo». Evita que un agente que sale
# a almorzar sin cerrar sesión siga recibiendo. Tabla transferencias_estado_agente (0087);
# sin fila = dispo.
ESTADOS = ("dispo", "launch", "no_dispo")
_estados: dict[int, str] = {}        # user_id -> estado (sólo los distintos de dispo)
# Quien vuelve a DISPO desde LUNCH o NO DISPO va al final de la cola desde ese momento (como
# si acabara de recibir). Columna al_final (0109).
_al_final: dict[int, datetime] = {}  # user_id -> momento en que volvió a DISPO


async def _cargar_pausas(s) -> None:
    global _pausas_cargadas
    if _pausas_cargadas:
        return
    r = await s.execute(text("SELECT user_id, estado, turno, desde FROM transferencias_cola_pausa"))
    for x in r.mappings().all():
        (_pausas if x["estado"] == "pausa" else _turno_fijo)[int(x["user_id"])] = \
            {"turno": x["turno"], "desde": x["desde"]}
    r = await s.execute(text("SELECT user_id, estado, al_final FROM transferencias_estado_agente"))
    for x in r.mappings().all():
        if x["estado"] in ESTADOS and x["estado"] != "dispo":
            _estados[int(x["user_id"])] = x["estado"]
        if x["al_final"]:
            _al_final[int(x["user_id"])] = x["al_final"]
    _pausas_cargadas = True


async def _guardar_pausa(s, uid: int, estado: str | None, dato: dict | None = None) -> None:
    """Refleja en la BD el estado de pausa de un agente (None = sin pausa ni turno fijo)."""
    if estado is None:
        await s.execute(text("DELETE FROM transferencias_cola_pausa WHERE user_id = :u"), {"u": uid})
    else:
        await s.execute(text("""
            INSERT INTO transferencias_cola_pausa (user_id, estado, turno, desde)
            VALUES (:u, :e, :t, :d)
            ON DUPLICATE KEY UPDATE estado = VALUES(estado), turno = VALUES(turno), desde = VALUES(desde)
        """), {"u": uid, "e": estado, "t": dato["turno"], "d": dato["desde"]})
    await s.commit()


# En el CRM local (COLA_TODOS=1 en .env.local) los agentes reales están conectados a
# producción, no al local: la cola los muestra a todos para poder probarla.
_COLA_TODOS = os.getenv("COLA_TODOS", "").strip() == "1"


def _conectado(user_id: int) -> bool:
    return _COLA_TODOS or bool(realtime._subscribers.get(realtime.canal_usuario(user_id)))


async def _cola(s, seccion: str, solo_conectados: bool = True) -> list[dict]:
    """Agentes de la sección (destino) en orden de turno (el primero recibe la siguiente):
    los conectados, o todos con solo_conectados=False (cuando no hay nadie conectado)."""
    await _cargar_pausas(s)
    teams = await _agentes_por_team(s, seccion)
    agentes = [dict(a, team=t) for t, lista in teams.items() for a in lista
               if not solo_conectados or _conectado(a["id"]) or a["id"] in _pausas]
    if not agentes:
        return []
    r = await s.execute(text(f"""
        SELECT agente_destino_id AS id, MAX(created_at) AS ultima
        FROM transferencias_llamadas
        WHERE seccion_origen = :origen
          AND agente_destino_id IN ({",".join(str(int(a["id"])) for a in agentes)})
        GROUP BY agente_destino_id
    """), {"origen": _contraria(seccion)})
    ultima = {int(x["id"]): x["ultima"] for x in r.mappings().all()}
    for a in agentes:
        a["ultima"] = ultima.get(a["id"])
    # Turno = lo más reciente entre «recibió su última transferencia» y «se conectó»: quien
    # acaba de recibir o de conectarse va al final. Sin ninguna de las dos (desconectados en
    # la asignación de respaldo), primero.
    for a in agentes:
        desde = realtime.conectado_desde(a["id"]) if solo_conectados and not _COLA_TODOS else None
        a["turno"] = max([x for x in (a["ultima"], desde, _al_final.get(a["id"])) if x is not None],
                         default=None)
        a["pausado"] = a["id"] in _pausas
        a["estado"] = _estados.get(a["id"], "dispo")
        a["recibe"] = not a["pausado"] and a["estado"] == "dispo"
        if a["pausado"]:
            a["turno"] = _pausas[a["id"]]["turno"]
        elif a["id"] in _turno_fijo:
            fijo = _turno_fijo[a["id"]]
            if a["ultima"] and a["ultima"] > fijo["desde"]:
                _turno_fijo.pop(a["id"], None)   # ya recibió después de la pausa: turno normal
                await _guardar_pausa(s, a["id"], None)
            else:
                a["turno"] = fijo["turno"]
    agentes.sort(key=lambda a: (a["turno"] is not None,
                                a["turno"] or datetime.min, a["nombre"].lower()))
    return agentes


# ── GET /api/transferencias/cola?seccion=lineas|residencial ── agentes conectados de esa
#    sección (la que RECIBE), en orden de turno ──
@router.get("/cola")
async def cola(seccion: str = "lineas", user: dict = Depends(current_user)):
    seccion = _validar_seccion(seccion)
    async with AsyncSessionLocal() as s:
        agentes = await _cola(s, seccion)
        bloqueado = await _sin_volver_a_dispo(s, user)
    yo = _uid(user)
    return {"success": True, "mi_pausa": yo in _pausas, "sin_volver_a_dispo": bloqueado,
        "mi_estado": _estados.get(yo, "dispo"), "agentes": [{
        "id": a["id"], "nombre": a["nombre"], "team": a["team"], "conectado": True, "pausado": a["pausado"],
        "estado": a["estado"], "recibe": a["recibe"],
        "ultima": a["ultima"].replace(tzinfo=timezone.utc).isoformat() if a["ultima"] else None,
    } for a in agentes], "puede_pausar": _puede_pausar(user),
        "yo": _uid(user)}


# ── POST /api/transferencias/cola/pausa {pausar: bool, id?} ── JONATHAN F y los administradores
#    ponen o quitan la pausa (de sí mismos o de cualquiera, id); los agentes no pueden ──
@router.post("/cola/pausa")
async def cola_pausa(body: dict, user: dict = Depends(current_user)):
    if not _puede_pausar(user):
        raise HTTPException(403, "No tienes permiso para poner o quitar la pausa")
    aid = int(body.get("id") or 0) or _uid(user)
    pausar = bool(body.get("pausar"))
    async with _cola_lock, AsyncSessionLocal() as s:
        await _cargar_pausas(s)
        if pausar:
            if aid in _pausas:
                return {"success": True, "pausado": True}
            # El turno de este momento (con la conexión actual) es el que conserva.
            for seccion in ("lineas", "residencial"):
                fila = next((a for a in await _cola(s, seccion) if a["id"] == aid), None) or \
                    next((a for a in await _cola(s, seccion, solo_conectados=False) if a["id"] == aid), None)
                if fila:
                    break
            if not fila:
                raise HTTPException(400, "No estás en ninguna cola de transferencias")
            _pausas[aid] = {"turno": fila["turno"], "desde": _utcnow()}
            _turno_fijo.pop(aid, None)
            # Abre el intervalo de pausa para el reporte (GET /reporte). Si por lo que sea
            # quedó uno abierto, se cierra antes para no solapar.
            await s.execute(text("UPDATE transferencias_pausa_log SET fin = :t "
                                 "WHERE user_id = :u AND fin IS NULL"),
                            {"t": _pausas[aid]["desde"], "u": aid})
            await s.execute(text("INSERT INTO transferencias_pausa_log (user_id, inicio) VALUES (:u, :t)"),
                            {"u": aid, "t": _pausas[aid]["desde"]})
            await _guardar_pausa(s, aid, "pausa", _pausas[aid])
        else:
            # Al quitarle la pausa va al final de la cola desde ese momento (igual que al
            # volver a DISPO); no conserva el lugar que tenía.
            if _pausas.pop(aid, None) is not None or _turno_fijo.pop(aid, None) is not None:
                ahora = _utcnow()
                await s.execute(text("""
                    INSERT INTO transferencias_estado_agente (user_id, estado, desde, cambiado_por, al_final)
                    VALUES (:u, 'dispo', :d, :by, :d)
                    ON DUPLICATE KEY UPDATE al_final = VALUES(al_final)
                """), {"u": aid, "d": ahora, "by": str(user.get("username") or "")[:150]})
                _al_final[aid] = ahora
                # Cierra el intervalo de pausa abierto (para el reporte).
                await s.execute(text("UPDATE transferencias_pausa_log SET fin = :t "
                                     "WHERE user_id = :u AND fin IS NULL"),
                                {"t": ahora, "u": aid})
                await _guardar_pausa(s, aid, None)
    realtime.avisar_cola()
    return {"success": True, "pausado": aid in _pausas}


# ── POST /api/transferencias/cola/estado {estado: dispo|launch|no_dispo, id?} ── el agente
#    cambia el suyo; JONATHAN F y los administradores, el de cualquiera (id) ──
@router.post("/cola/estado")
async def cola_estado(body: dict, user: dict = Depends(current_user)):
    estado = str(body.get("estado") or "").strip().lower()
    if estado not in ESTADOS:
        raise HTTPException(400, "Status no válido (DISPO, LUNCH o NO DISPO)")
    yo = _uid(user)
    aid = int(body.get("id") or 0) or yo
    if aid != yo and not _puede_pausar(user):
        raise HTTPException(403, "Solo puedes cambiar tu propio status")
    ahora = _utcnow()
    por = str(user.get("username") or "")[:150]
    async with _cola_lock, AsyncSessionLocal() as s:
        await _cargar_pausas(s)
        # Historial: status anterior (sin fila = DISPO) y cuánto duró, antes de sobrescribirlo.
        r = await s.execute(text("""
            SELECT u.username, TRIM(COALESCE(u.team, '')) AS team, e.estado, e.desde
            FROM users u LEFT JOIN transferencias_estado_agente e ON e.user_id = u.id
            WHERE u.id = :u"""), {"u": aid})
        prev = r.mappings().first() or {}
        anterior = prev.get("estado") or "dispo"
        # Vuelve a DISPO desde LUNCH o NO DISPO: va al final de la cola.
        al_final = ahora if estado == "dispo" and anterior != "dispo" else None
        if aid == yo and estado == "dispo" and anterior != "dispo" and await _sin_volver_a_dispo(s, user):
            raise HTTPException(403, "Solo tu supervisor puede devolverte a DISPO")
        if anterior != estado:
            seg = int((ahora - prev["desde"]).total_seconds()) if prev.get("desde") else None
            await s.execute(text("""
                INSERT INTO transferencias_estado_historial
                    (created_at, user_id, username, team, estado, anterior, anterior_seg, cambiado_por)
                VALUES (:t, :u, :n, :team, :e, :a, :seg, :by)"""), {
                "t": ahora, "u": aid, "n": (prev.get("username") or "")[:150], "team": (prev.get("team") or "")[:150],
                "e": estado, "a": anterior, "seg": seg, "by": por})
        await s.execute(text("""
            INSERT INTO transferencias_estado_agente (user_id, estado, desde, cambiado_por, al_final)
            VALUES (:u, :e, :d, :by, :fin)
            -- Si vuelve a elegir el mismo status, «desde» no se reinicia (cuenta la duración real).
            ON DUPLICATE KEY UPDATE desde = IF(estado = VALUES(estado), desde, VALUES(desde)),
                                    al_final = COALESCE(VALUES(al_final), al_final),
                                    estado = VALUES(estado), cambiado_por = VALUES(cambiado_por)
        """), {"u": aid, "e": estado, "d": ahora, "by": por, "fin": al_final})
        if al_final:
            _al_final[aid] = al_final
            # Un turno conservado tras una pausa ya no vale: ahora va al final.
            if _turno_fijo.pop(aid, None):
                await _guardar_pausa(s, aid, None)
        await s.commit()
        if estado == "dispo":
            _estados.pop(aid, None)
        else:
            _estados[aid] = estado
    realtime.avisar_cola()
    return {"success": True, "estado": estado}


# ── Fuera de transferencias hasta una fecha (JONATHAN F y administradores) ──────
#    GET    /api/transferencias/excluidos          → vigentes + agentes que se pueden sacar
#    POST   /api/transferencias/excluidos {user_id, hasta: YYYY-MM-DD, motivo}
#    DELETE /api/transferencias/excluidos/{user_id} → vuelve a la cola ya
#    Mientras dure no salen en la cola, en la lista de destinos ni en el ranking
#    (_agentes_por_team). La fecha es inclusive, en hora SV; al pasar vuelven solos.
def _hoy_sv():
    return datetime.now(TZ_SV).date()


@router.get("/excluidos")
async def excluidos(user: dict = Depends(current_user)):
    # Quien no gestiona la cola recibe «no permitido» sin error: la página de
    # Transferencias la pide para todos y solo pinta la sección si está permitida.
    if not _puede_pausar(user):
        return {"success": True, "permitido": False}
    hoy = _hoy_sv()
    async with AsyncSessionLocal() as s:
        r = await s.execute(text("""
            SELECT x.user_id, x.hasta, x.motivo, u.username, TRIM(u.team) AS team
            FROM transferencias_excluidos x JOIN users u ON u.id = x.user_id
            WHERE x.hasta >= :hoy ORDER BY x.hasta, u.username
        """), {"hoy": hoy})
        vigentes = [{"id": int(x["user_id"]), "nombre": (x["username"] or "").strip(),
                     "team": x["team"] or "", "hasta": x["hasta"].isoformat(),
                     "motivo": x["motivo"] or ""} for x in r.mappings().all()]
        agentes = []
        for seccion in ("lineas", "residencial"):
            for team, lista in (await _agentes_por_team(s, seccion)).items():
                agentes += [{"id": a["id"], "nombre": a["nombre"], "team": team} for a in lista]
    agentes.sort(key=lambda a: (a["team"], a["nombre"].lower()))
    return {"success": True, "hoy": hoy.isoformat(), "excluidos": vigentes, "agentes": agentes}


@router.post("/excluidos")
async def excluir(body: dict, user: dict = Depends(current_user)):
    if not _puede_pausar(user):
        raise HTTPException(403, "No tienes permiso")
    uid = int(body.get("user_id") or 0)
    try:
        hasta = datetime.strptime(str(body.get("hasta") or ""), "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(400, "Fecha «hasta» no válida")
    hoy = _hoy_sv()
    if not hoy <= hasta <= hoy + timedelta(days=366):
        raise HTTPException(400, "La fecha «hasta» debe ser de hoy en adelante (máximo un año)")
    motivo = str(body.get("motivo") or "").strip()[:200]
    por = str(user.get("username") or "").strip()
    async with _cola_lock, AsyncSessionLocal() as s:
        r = await s.execute(text("SELECT id FROM users WHERE id = :id"), {"id": uid})
        if not r.first():
            raise HTTPException(404, "Ese agente no existe")
        await s.execute(text("""
            INSERT INTO transferencias_excluidos (user_id, hasta, motivo) VALUES (:u, :h, :m)
            ON DUPLICATE KEY UPDATE hasta = VALUES(hasta), motivo = VALUES(motivo)
        """), {"u": uid, "h": hasta, "m": (motivo + (" · " if motivo else "") + "por " + por)[:200]})
        await s.commit()
    realtime.avisar_cola()
    return {"success": True}


@router.delete("/excluidos/{uid}")
async def quitar_exclusion(uid: int, user: dict = Depends(current_user)):
    if not _puede_pausar(user):
        raise HTTPException(403, "No tienes permiso")
    async with _cola_lock, AsyncSessionLocal() as s:
        await s.execute(text("DELETE FROM transferencias_excluidos WHERE user_id = :u"), {"u": uid})
        await s.commit()
    realtime.avisar_cola()
    return {"success": True}


# ── GET /api/transferencias/reporte?fecha=YYYY-MM-DD ── reporte diario de la cola ──
#    Por agente y por día (hora SV): tiempo y veces en cada status (DISPO, LUNCH, NO DISPO,
#    PAUSA) y primera/última conexión al CRM. Lo ven solo supervisores (su propio team) y
#    administración / JONATHAN F (todos los teams). A quien no le toca: permitido=False (sin
#    error), igual que /excluidos, para que la página no pinte la sección.
@router.get("/reporte")
async def reporte(fecha: str = "", user: dict = Depends(current_user)):
    es_admin = rbac.tiene(user, "transferencias.ver_todas")
    ve_todo = es_admin or _es_gestor_cola(user)   # admin y JONATHAN F: los 3 teams
    async with AsyncSessionLocal() as s:
        mi_team = (await _mi_team(s, user)).strip()
    es_sup = _es_supervisor(user.get("role", "")) and rbac.tiene(user, "transferencias.su_equipo")
    if not ve_todo and not (es_sup and mi_team):
        return {"success": True, "permitido": False}
    team_filtro = None if ve_todo else mi_team.lower()

    hoy = _hoy_sv()
    try:
        dia = datetime.strptime(fecha, "%Y-%m-%d").date() if fecha else hoy
    except ValueError:
        raise HTTPException(400, "Fecha inválida (YYYY-MM-DD)")
    if dia > hoy:
        dia = hoy
    ini_sv = datetime(dia.year, dia.month, dia.day, tzinfo=TZ_SV)
    desde = ini_sv.astimezone(timezone.utc).replace(tzinfo=None)
    hasta = (ini_sv + timedelta(days=1)).astimezone(timezone.utc).replace(tzinfo=None)
    ahora = _utcnow()
    es_hoy = dia == hoy
    fin_vent = min(hasta, ahora) if es_hoy else hasta

    def _iso(dt):
        return dt.replace(tzinfo=timezone.utc).isoformat() if dt else None

    async with AsyncSessionLocal() as s:
        # Agentes visibles (incluye a los apartados de la cola: igual trabajaron ese día).
        agentes: dict[int, dict] = {}
        for seccion in _SECCIONES:
            for team, lista in (await _agentes_por_team(s, seccion, incluir_excluidos=True)).items():
                if team_filtro and team.strip().lower() != team_filtro:
                    continue
                for a in lista:
                    agentes[a["id"]] = {"id": a["id"], "nombre": a["nombre"], "team": team,
                                        "seccion": seccion,
                                        "dispo_seg": 0, "launch_seg": 0, "no_dispo_seg": 0, "pausa_seg": 0,
                                        "dispo_n": 0, "launch_n": 0, "no_dispo_n": 0, "pausa_n": 0,
                                        "primera": None, "ultima": None}
        if not agentes:
            return {"success": True, "permitido": True, "fecha": dia.isoformat(),
                    "hoy": hoy.isoformat(), "agentes": []}
        enid = "user_id IN (" + ",".join(str(int(i)) for i in agentes) + ")"

        # 1) El reporte es DIARIO y cuenta solo desde el PRIMER cambio de status del día: el
        #    status que el agente traía puesto de días anteriores (que se queda fijo hasta que
        #    lo cambie) no se cuenta, porque no refleja tiempo trabajado ese día. Así, el primer
        #    cambio del día de cada agente se usa solo para su conteo; su `anterior_seg` (que
        #    venía de antes) se ignora. Los cambios siguientes sí suman: el tiempo entre dos
        #    cambios del mismo día es intradía.
        r = await s.execute(text(f"""
            SELECT user_id, estado, anterior, anterior_seg, created_at
            FROM transferencias_estado_historial
            WHERE created_at >= :d AND created_at < :h AND {enid}
            ORDER BY user_id, created_at"""), {"d": desde, "h": hasta})
        visto: set[int] = set()
        for x in r.mappings().all():
            a = agentes.get(x["user_id"])
            if not a:
                continue
            if x["estado"] in ESTADOS:
                a[x["estado"] + "_n"] += 1
            primero = x["user_id"] not in visto   # primer cambio del día de este agente
            visto.add(x["user_id"])
            if primero:
                continue   # lo anterior a su primer cambio venía de días atrás: no se cuenta
            if x["anterior"] in ESTADOS and x["anterior_seg"]:
                a[x["anterior"] + "_seg"] += int(x["anterior_seg"])

        # 2) Status abierto (solo hoy): el tiempo en el status actual DESDE su último cambio,
        #    si ese cambio fue hoy (desde >= 00:00) y el agente sigue CONECTADO. Si no cambió su
        #    status hoy (lo trae de días atrás) no se cuenta, igual que en el punto 1.
        if es_hoy:
            r = await s.execute(text(f"SELECT user_id, estado, desde FROM transferencias_estado_agente WHERE {enid}"))
            abiertos = {x["user_id"]: x for x in r.mappings().all()}
            for a in agentes.values():
                fila = abiertos.get(a["id"])
                if not fila or fila["desde"] < desde:   # sin cambio hoy → no se cuenta
                    continue
                conect = realtime.conectado_desde(a["id"])
                if not conect:
                    continue
                estado = fila["estado"] if fila["estado"] in ESTADOS else "dispo"
                seg = int((fin_vent - max(fila["desde"], conect)).total_seconds())
                if seg > 0:
                    a[estado + "_seg"] += seg

        # 3) Pausa: intervalos [inicio, fin] que se solapan con el día. `fin` NULL = en pausa
        #    ahora: se resuelve en Python. (Antes el COALESCE(fin, :a) en SQL con un parámetro
        #    datetime hacía que MySQL devolviera `fin` como texto cuando la pausa estaba abierta,
        #    y min()/max() reventaba con TypeError str/datetime — 500 intermitente del reporte.)
        r = await s.execute(text(f"""
            SELECT user_id, inicio, fin
            FROM transferencias_pausa_log
            WHERE inicio < :h AND (fin IS NULL OR fin > :d) AND {enid}"""),
            {"d": desde, "h": hasta})
        for x in r.mappings().all():
            a = agentes.get(x["user_id"])
            if not a:
                continue
            fin = x["fin"] if x["fin"] is not None else ahora
            seg = int((min(fin, fin_vent) - max(x["inicio"], desde)).total_seconds())
            if seg > 0:
                a["pausa_seg"] += seg
            if desde <= x["inicio"] < hasta:
                a["pausa_n"] += 1

        # 4) Conexión del día: primera y última (hora SV).
        r = await s.execute(text(f"SELECT user_id, primera, ultima FROM transferencias_conexion_dia "
                                 f"WHERE dia = :dia AND {enid}"), {"dia": dia})
        for x in r.mappings().all():
            a = agentes.get(x["user_id"])
            if a:
                a["primera"], a["ultima"] = _iso(x["primera"]), _iso(x["ultima"])

    orden = {"residencial": 0, "lineas": 1}
    filas = sorted(agentes.values(),
                   key=lambda a: (orden.get(a["seccion"], 9), a["team"], a["nombre"].lower()))
    return {"success": True, "permitido": True, "fecha": dia.isoformat(),
            "hoy": hoy.isoformat(), "agentes": filas}


# ── POST /api/transferencias ────────────────────────────────────────
@router.post("")
async def crear(body: TransferenciaIn, user: dict = Depends(current_user)):
    origen = _validar_seccion(body.origen)
    telefono = re.sub(r"\D", "", body.telefono or "")
    if not 7 <= len(telefono) <= 15:
        raise HTTPException(400, "Número de teléfono inválido")
    motivo = (body.motivo or "").strip()
    nombre = (body.nombre_cliente or "").strip()
    direccion = (body.direccion or "").strip()
    if not motivo or not nombre or not direccion:
        raise HTTPException(400, "Todos los campos son obligatorios")

    async with _cola_lock, AsyncSessionLocal() as s:
        # El primero de la cola de la sección contraria (sus agentes conectados). Las mismas
        # reglas en las dos direcciones.
        destino = _contraria(origen)
        # Los que están en pausa o no están DISPO conservan su lugar pero no reciben.
        turno = [a for a in await _cola(s, destino) if a["recibe"]]
        if not turno:
            # Nunca se asigna a un desconectado: quien no vino al trabajo figura como DISPO
            # (sin fila = dispo) y se quedaría con la transferencia y sus 24 h de protección.
            raise HTTPException(409, "No hay agentes conectados y en DISPO para recibir la transferencia")
        agente, team = turno[0], turno[0]["team"]

        r = await s.execute(text("SELECT name, username, team FROM users WHERE id = :id"),
                            {"id": _uid(user)})
        yo = r.mappings().first() or {}

        r = await s.execute(text("""
            INSERT INTO transferencias_llamadas
                (seccion_origen, telefono, motivo, nombre_cliente, direccion,
                 team_destino, agente_destino_id, agente_destino_nombre,
                 created_by, created_by_nombre, created_by_team, created_at, asignada_at)
            VALUES (:origen, :tel, :motivo, :nombre, :dir, :team, :ag_id, :ag_nombre,
                    :by, :by_nombre, :by_team, :now, :now)
        """), {
            "origen": origen, "tel": telefono, "motivo": motivo, "nombre": nombre,
            "dir": direccion, "team": team, "ag_id": agente["id"],
            "ag_nombre": agente["nombre"], "by": user.get("username"),
            "by_nombre": (yo.get("username") or user.get("username") or "").strip(),
            "by_team": (yo.get("team") or user.get("team") or "").strip(),
            "now": _utcnow(),
        })
        nuevo_id = int(r.lastrowid or 0)
        # Notificación guardada (campana del CRM): le llega al agente aunque en ese momento
        # no esté escuchando el aviso en vivo. old_status «TRANSFERENCIA» la distingue.
        await s.execute(text("""
            INSERT INTO status_notifications
                (seccion, cliente, old_status, new_status, actor, target_agente, target_supervisor, created_at)
            VALUES (:sec, :cli, 'TRANSFERENCIA', 'ASIGNADA', :act, :ag, '', :ts)"""), {
            "sec": _contraria(origen), "cli": nombre[:150],
            "act": (yo.get("username") or user.get("username") or "").strip(),
            "ag": agente["nombre"], "ts": _utcnow()})
        await s.commit()
    # Aviso al agente que la recibe y a los administradores (centro de notificaciones).
    evento = {
        "type": "transferencia_asignada", "id": nuevo_id, "cliente": nombre,
        "seccion": _contraria(origen), "horas": PROTECCION_H, "agente": agente["nombre"],
        "de": (yo.get("username") or user.get("username") or "").strip()}
    await realtime.publish(realtime.canal_usuario(agente["id"]), evento)
    await realtime.publish(realtime.CANAL_ADMIN, evento)
    realtime.avisar_cola()
    return {"success": True, "message": "Transferencia registrada",
            "id": nuevo_id, "agente": agente["nombre"], "team": team}


# ── GET /api/transferencias?seccion=residencial&desde=YYYY-MM-DD&hasta=YYYY-MM-DD
@router.get("")
async def listar(seccion: str, desde: str = "", hasta: str = "", buscar: str = "",
                 user: dict = Depends(current_user)):
    """Transferencias en las que participa la sección: hechas desde ella
    (seccion_origen) o recibidas por ella (la contraria las originó).

    Con `buscar` (nombre del cliente, teléfono o ID «TRF-000123») se ignora el rango de fechas, para
    encontrar la venta aunque sea antigua; la visibilidad por rol se mantiene."""
    seccion = _validar_seccion(seccion)
    where = ["1=1"]
    params: dict = {}
    buscar = (buscar or "").strip()[:100]
    if buscar:
        if len(buscar) < 2:
            raise HTTPException(400, "Escribe al menos 2 caracteres para buscar")
        # % y _ son comodines de LIKE: se escapan para buscar el texto tal cual.
        literal = re.sub(r"([\\%_])", r"\\\1", buscar)
        cond = ["t.nombre_cliente LIKE :q_nombre"]
        params["q_nombre"] = f"%{literal}%"
        m_id = _BUSCA_ID.match(buscar.replace(" ", ""))
        if m_id:
            cond.append("t.id = :q_id")
            params["q_id"] = int(m_id.group(1))
        digitos = re.sub(r"\D", "", buscar)
        if len(digitos) >= 3:
            cond.append("t.telefono LIKE :q_tel")
            params["q_tel"] = f"%{digitos}%"
        where.append("(" + " OR ".join(cond) + ")")
    else:
        params.update(_rango_dias_sv(desde, hasta))
        if "desde" in params:
            where.append("t.created_at >= :desde")
        if "hasta" in params:
            where.append("t.created_at < :hasta")

    role = user.get("role", "")
    mi_team = ""
    if not rbac.tiene(user, "transferencias.ver_todas"):
        async with AsyncSessionLocal() as s:
            mi_team = await _mi_team(s, user)
        mi_seccion = team_seccion(mi_team, role) if mi_team else ""
        # Lo que llegó a la sección del usuario lo ve todo ese departamento (con candado
        # mientras está protegido para otro), además de lo que hizo o recibió él / su team.
        depto = "t.seccion_origen <> :mi_sec" if mi_seccion else "0"
        params["mi_sec"] = mi_seccion
        if rbac.tiene(user, "transferencias.su_equipo") and mi_team:
            where.append(f"(t.created_by_team = :team OR t.team_destino = :team OR {depto})")
            params["team"] = mi_team
        else:
            where.append(f"(t.created_by = :yo OR t.agente_destino_id = :yo_id OR {depto})")
            params["yo"] = user.get("username")
            params["yo_id"] = _uid(user)

    async with AsyncSessionLocal() as s:
        r = await s.execute(text(f"""
            SELECT t.id, t.seccion_origen, t.telefono, t.motivo, t.nombre_cliente,
                   t.direccion, t.team_destino, t.agente_destino_id,
                   t.agente_destino_nombre, t.created_by, t.created_by_nombre,
                   t.created_by_team, t.resultado, t.resultado_nota, t.lineas,
                   t.captura_file_id, t.resultado_por, t.valor_linea,
                   t.reasignada_de, t.reasignada_por, t.reasignada_motivo,
                   DATE_FORMAT(t.reasignada_at, '%Y-%m-%dT%H:%i:%sZ') AS reasignada_at,
                   (t.resultado = 'completada' AND t.moneda_vista_at IS NULL) AS moneda_pendiente,
                   DATE_FORMAT(t.resultado_at, '%Y-%m-%dT%H:%i:%sZ') AS resultado_at,
                   DATE_FORMAT(t.created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at,
                   DATE_FORMAT({_FIN_PROTECCION}, '%Y-%m-%dT%H:%i:%sZ') AS protegido_hasta
            FROM transferencias_llamadas t
            WHERE {' AND '.join(where)}
            ORDER BY t.created_at DESC
            LIMIT 500
        """), params)
        filas = [dict(x) for x in r.mappings().all()]
        sup_de = await _supervisor_por_team(s)
    for f in filas:   # para el filtro Supervisor de la página
        f["created_by_supervisor"] = sup_de.get(str(f["created_by_team"] or "").strip().lower(), "")
        f["destino_supervisor"] = sup_de.get(str(f["team_destino"] or "").strip().lower(), "")

    gestion = rbac.tiene(user, "transferencias.ver_todas")
    yo_id = _uid(user)
    mi_seccion = team_seccion(mi_team, role) if mi_team else ""
    mi_team_sup = mi_team.lower() if rbac.tiene(user, "transferencias.su_equipo") else ""
    for f in filas:
        f["direccion_tipo"] = "enviada" if f["seccion_origen"] == seccion else "recibida"
        f["libre"] = not f["resultado"] and _vencida(f["protegido_hasta"])
        f["valor_linea"] = float(f["valor_linea"]) if f["valor_linea"] is not None else (1.0 if f["resultado"] == "completada" else None)
        # La animación de la moneda es solo para quien transfirió.
        f["moneda_pendiente"] = bool(f["moneda_pendiente"]) and \
            str(f["created_by"] or "").lower() == str(user.get("username") or "").lower()
        mia = f["agente_destino_id"] == yo_id
        # La puede tomar (al vencer la protección) un agente del departamento que la recibió.
        f["tomable"] = (not f["resultado"] and not mia and bool(mi_seccion)
                        and _contraria(f["seccion_origen"]) == mi_seccion)
        # Protegida para otro: sin datos de contacto del cliente.
        if f["tomable"] and not f["libre"] and str(f["created_by"] or "").lower() != str(user.get("username") or "").lower():
            f["telefono"] = f["direccion"] = f["motivo"] = None
            f["protegida_otro"] = True
        fid = f.pop("captura_file_id", None)
        f["captura_url"] = f"/api/files/{fid}/image" if fid else None
        receptor = f["agente_destino_id"] == yo_id or (
            bool(mi_team_sup) and str(f["team_destino"] or "").strip().lower() == mi_team_sup)
        f["puede_registrar"] = gestion or (receptor and f["resultado"] != "completada")
        # Reasignar (al agente que cerró la venta): administración, o el supervisor del team
        # que la recibió. Un supervisor de otro team lo hace desde la búsqueda/lista igual:
        # el servidor lo deja si el agente nuevo es suyo (ver _puede_reasignar).
        f["puede_reasignar"] = gestion or (bool(mi_team_sup) and f["direccion_tipo"] == "recibida")
        # Supervisor: puede poner las líneas que falten en las ventas de su team.
        f["puede_lineas"] = (gestion or receptor) and f["resultado"] == "completada" and \
            f["seccion_origen"] == "residencial" and not f["lineas"]
    return {"success": True, "transferencias": filas}


# ── GET /api/transferencias/export.xlsx ─────────────────────────────
# Exporta a Excel las transferencias de la sección (enviadas/recibidas) en un
# rango, filtrando por los status elegidos. Solo gestión (transferencias.ver_todas):
# un agente o supervisor no exporta datos de todos. openpyxl arma el .xlsx en memoria.
_EXPORT_COLUMNAS = [
    ("id", "ID"),
    ("fecha", "Fecha transferencia"),
    ("origen", "Dirección"),
    ("agente_origen", "Agente que transfirió"),
    ("team_origen", "Team origen"),
    ("nombre_cliente", "Cliente"),
    ("telefono", "Teléfono"),
    ("direccion", "Dirección cliente"),
    ("motivo", "Motivo"),
    ("team_destino", "Team destino"),
    ("agente_destino", "Agente que recibió"),
    ("resultado", "Status"),
    ("resultado_nota", "Nota del status"),
    ("resultado_fecha", "Fecha del status"),
    ("resultado_por", "Cerrada por"),
    ("lineas", "Líneas vendidas"),
    ("valor_linea", "Valor por línea"),
]
_EXPORT_MAX = 20000


@router.get("/export.xlsx")
async def exportar_xlsx(
    seccion: str,
    tipo: str = Query("", description="enviada | recibida | '' (ambas)"),
    desde: str = "",
    hasta: str = "",
    estados: str = Query("", description="claves de status separadas por coma; 'pendiente' = sin cerrar"),
    user: dict = Depends(current_user),
):
    if not rbac.tiene(user, "transferencias.ver_todas"):
        raise HTTPException(403, "No autorizado")
    seccion = _validar_seccion(seccion)

    where = ["1=1"]
    params: dict = {}
    if tipo == "enviada":
        where.append("t.seccion_origen = :sec"); params["sec"] = seccion
    elif tipo == "recibida":
        where.append("t.seccion_origen = :sec"); params["sec"] = _contraria(seccion)
    else:
        where.append("t.seccion_origen IN (:sec, :sec2)")
        params["sec"], params["sec2"] = seccion, _contraria(seccion)

    params.update(_rango_dias_sv(desde, hasta))
    if "desde" in params:
        where.append("t.created_at >= :desde")
    if "hasta" in params:
        where.append("t.created_at < :hasta")

    # Status: solo claves conocidas (lista blanca RESULTADOS); 'pendiente' = sin resultado.
    pedidos = [e.strip() for e in (estados or "").split(",") if e.strip()]
    validos = [e for e in pedidos if e in RESULTADOS]
    conds = []
    if validos:
        marcas = {f"st{i}": v for i, v in enumerate(validos)}
        conds.append("t.resultado IN (" + ", ".join(":" + k for k in marcas) + ")")
        params.update(marcas)
    if "pendiente" in pedidos:
        conds.append("(t.resultado IS NULL OR t.resultado = '')")
    if conds:
        where.append("(" + " OR ".join(conds) + ")")

    async with AsyncSessionLocal() as s:
        r = await s.execute(text(f"""
            SELECT t.id, t.seccion_origen,
                   DATE_FORMAT(t.created_at, '%Y-%m-%d %H:%i') AS fecha,
                   t.created_by_nombre AS agente_origen, t.created_by_team AS team_origen,
                   t.nombre_cliente, t.telefono, t.direccion, t.motivo,
                   t.team_destino, t.agente_destino_nombre AS agente_destino,
                   t.resultado, t.resultado_nota,
                   DATE_FORMAT(t.resultado_at, '%Y-%m-%d %H:%i') AS resultado_fecha,
                   t.resultado_por, t.lineas, t.valor_linea
            FROM transferencias_llamadas t
            WHERE {' AND '.join(where)}
            ORDER BY t.created_at DESC
            LIMIT {_EXPORT_MAX}
        """), params)
        filas = [dict(x) for x in r.mappings().all()]

    for f in filas:
        f["origen"] = "Residencial → Líneas" if f["seccion_origen"] == "residencial" else "Líneas → Residencial"
        res = f.get("resultado")
        f["resultado"] = RESULTADOS.get(res, res) if res else "Sin cerrar"
        f["valor_linea"] = float(f["valor_linea"]) if f["valor_linea"] is not None else None

    datos = await asyncio.to_thread(_xlsx_bytes, filas)
    nombre = f"transferencias_{seccion}_{_hoy_sv().isoformat()}.xlsx"
    return StreamingResponse(
        io.BytesIO(datos),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{nombre}"'},
    )


_EXPORT_ANCHOS = {"ID": 8, "Fecha transferencia": 17, "Dirección": 20, "Cliente": 22,
                  "Teléfono": 14, "Dirección cliente": 28, "Motivo": 26,
                  "Nota del status": 28, "Fecha del status": 16}


def _col_letra(n: int) -> str:
    """1 → A, 27 → AA (para las referencias de celda del .xlsx)."""
    s = ""
    while n > 0:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def _xml_esc(v: str) -> str:
    return (v.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;"))


def _xlsx_bytes(filas: list[dict]) -> bytes:
    """Genera un .xlsx (ZIP + XML) solo con la librería estándar: así el servidor no
    necesita openpyxl. Cabecera con estilo (fondo azul, texto blanco), fila fija y
    autofiltro. Los números van como celda numérica; el resto como texto en línea."""
    import zipfile

    ncols = len(_EXPORT_COLUMNAS)
    ult = _col_letra(ncols)
    nfilas = len(filas) + 1

    def celda(ref: str, valor, estilo: str = "") -> str:
        s = f' s="{estilo}"' if estilo else ""
        if valor is None or valor == "" or isinstance(valor, bool):
            return f'<c r="{ref}"{s}/>'
        if isinstance(valor, (int, float)):
            return f'<c r="{ref}"{s}><v>{valor}</v></c>'
        return (f'<c r="{ref}"{s} t="inlineStr"><is>'
                f'<t xml:space="preserve">{_xml_esc(str(valor))}</t></is></c>')

    filas_xml = ["<row r=\"1\">" + "".join(
        celda(f"{_col_letra(i + 1)}1", et, "1") for i, (_, et) in enumerate(_EXPORT_COLUMNAS)
    ) + "</row>"]
    for n, f in enumerate(filas, start=2):
        filas_xml.append(f'<row r="{n}">' + "".join(
            celda(f"{_col_letra(i + 1)}{n}", f.get(k)) for i, (k, _) in enumerate(_EXPORT_COLUMNAS)
        ) + "</row>")

    cols_xml = "".join(
        f'<col min="{i + 1}" max="{i + 1}" width="{_EXPORT_ANCHOS.get(et, 18)}" customWidth="1"/>'
        for i, (_, et) in enumerate(_EXPORT_COLUMNAS))

    sheet = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<sheetViews><sheetView workbookViewId="0">'
        '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
        '</sheetView></sheetViews>'
        f'<cols>{cols_xml}</cols>'
        f'<sheetData>{"".join(filas_xml)}</sheetData>'
        f'<autoFilter ref="A1:{ult}{nfilas}"/>'
        '</worksheet>'
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        '</Types>'
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        '</Relationships>'
    )
    workbook = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        '<sheets><sheet name="Transferencias" sheetId="1" r:id="rId1"/></sheets></workbook>'
    )
    wb_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        '</Relationships>'
    )
    styles = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<fonts count="2">'
        '<font><sz val="11"/><name val="Calibri"/></font>'
        '<font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font>'
        '</fonts>'
        '<fills count="3">'
        '<fill><patternFill patternType="none"/></fill>'
        '<fill><patternFill patternType="gray125"/></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FF1F4E78"/></patternFill></fill>'
        '</fills>'
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        '<cellXfs count="2">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1">'
        '<alignment horizontal="center" vertical="center" wrapText="1"/></xf>'
        '</cellXfs>'
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
        '</styleSheet>'
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", content_types)
        z.writestr("_rels/.rels", rels)
        z.writestr("xl/workbook.xml", workbook)
        z.writestr("xl/_rels/workbook.xml.rels", wb_rels)
        z.writestr("xl/styles.xml", styles)
        z.writestr("xl/worksheets/sheet1.xml", sheet)
    return buf.getvalue()


# ── GET /api/transferencias/lineas-pendientes ───────────────────────
@router.get("/lineas-pendientes")
async def lineas_pendientes(user: dict = Depends(current_user)):
    """Ventas completadas que el usuario RECIBIÓ en Líneas antes de que existiera el campo
    de líneas (lineas NULL), de cualquier fecha: la página le obliga a completarlas para
    recalcular lo que se paga por línea."""
    async with AsyncSessionLocal() as s:
        r = await s.execute(text("""
            SELECT t.id, t.telefono, t.nombre_cliente, t.direccion, t.created_by_nombre,
                   t.created_by_team, t.captura_file_id,
                   DATE_FORMAT(t.created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at
            FROM transferencias_llamadas t
            WHERE t.agente_destino_id = :yo AND t.seccion_origen = 'residencial'
              AND t.resultado = 'completada' AND t.lineas IS NULL
            ORDER BY t.created_at
            LIMIT 200
        """), {"yo": _uid(user)})
        filas = [dict(x) for x in r.mappings().all()]
    for f in filas:
        fid = f.pop("captura_file_id", None)
        f["captura_url"] = f"/api/files/{fid}/image" if fid else None
    return {"success": True, "transferencias": filas}


class LineasIn(BaseModel):
    lineas: int


# ── PUT /api/transferencias/{id}/lineas ─────────────────────────────
@router.put("/{tid}/lineas")
async def registrar_lineas(tid: int, body: LineasIn, user: dict = Depends(current_user)):
    """Solo la cantidad de líneas de una venta completada que llegó a Líneas. El agente que
    la recibió o su supervisor pueden ponerla una vez (si aún falta); admin / back office, siempre."""
    if not 1 <= body.lineas <= _MAX_LINEAS:
        raise HTTPException(400, f"La cantidad de líneas va de 1 a {_MAX_LINEAS}")
    gestion = rbac.tiene(user, "transferencias.ver_todas")
    async with AsyncSessionLocal() as s:
        r = await s.execute(text("""
            SELECT seccion_origen, agente_destino_id, team_destino, resultado, lineas
            FROM transferencias_llamadas WHERE id = :id
        """), {"id": tid})
        row = r.mappings().first()
        if not row:
            raise HTTPException(404, "Transferencia no encontrada")
        if row["resultado"] != "completada" or _contraria(row["seccion_origen"]) != "lineas":
            raise HTTPException(400, "Solo las ventas completadas que llegaron a Líneas llevan líneas")
        if not gestion:
            if not await _puede_cerrar(s, user, row):
                raise HTTPException(403, "Solo el agente que recibió la transferencia o su supervisor pueden indicar las líneas")
            if row["lineas"] is not None:
                raise HTTPException(403, "Las líneas ya están registradas; solo administración o back office pueden cambiarlas")
        await s.execute(text("UPDATE transferencias_llamadas SET lineas = :n WHERE id = :id"),
                        {"n": body.lineas, "id": tid})
        await s.commit()
    return {"success": True, "message": "Líneas registradas"}


class ResultadoIn(BaseModel):
    resultado: str
    captura_url: Optional[str] = Field(None, max_length=200)
    nota: Optional[str] = Field(None, max_length=500)
    lineas: Optional[int] = None


# ── PUT /api/transferencias/{id}/resultado ──────────────────────────
@router.put("/{tid}/resultado")
async def registrar_resultado(tid: int, body: ResultadoIn, user: dict = Depends(current_user)):
    resultado = str(body.resultado or "").strip().lower()
    if resultado not in RESULTADOS:
        raise HTTPException(400, "Resultado inválido")
    gestion = rbac.tiene(user, "transferencias.ver_todas")
    username = str(user.get("username") or "")

    async with AsyncSessionLocal() as s:
        r = await s.execute(text("""
            SELECT seccion_origen, agente_destino_id, team_destino, resultado, captura_file_id,
                   created_at, valor_linea
            FROM transferencias_llamadas WHERE id = :id
        """), {"id": tid})
        row = r.mappings().first()
        if not row:
            raise HTTPException(404, "Transferencia no encontrada")
        if not gestion and not await _puede_cerrar(s, user, row):
            raise HTTPException(403, "Solo el agente que recibió la transferencia o su supervisor pueden registrar el resultado")
        if not gestion and row["resultado"] == "completada":
            raise HTTPException(403, "Ya está registrada como venta completada; solo administración o back office pueden cambiarla")

        captura_id = row["captura_file_id"]
        url = (body.captura_url or "").strip()
        if url:
            m = _URL_CAPTURA.match(url)
            if not m:
                raise HTTPException(400, "La captura debe subirse al CRM como imagen")
            fid = int(m.group(1))
            r = await s.execute(text("""
                SELECT uploaded_by, content_type FROM note_files WHERE id = :id
            """), {"id": fid})
            arch = r.mappings().first()
            # Solo una imagen que haya subido el propio usuario: no se puede
            # adjuntar el archivo de otro adivinando su id.
            if (not arch or str(arch["uploaded_by"] or "") != username
                    or not str(arch["content_type"] or "").startswith("image/")):
                raise HTTPException(400, "Captura no válida")
            captura_id = fid
        if resultado == "completada" and not captura_id:
            raise HTTPException(400, "Para registrar la venta completada sube la captura de la venta cerrada")

        # Solo una venta completada que llegó a Líneas (origen residencial) lleva líneas.
        lineas = None
        if resultado == "completada" and _contraria(row["seccion_origen"]) == "lineas":
            lineas = body.lineas
            if not isinstance(lineas, int) or not 1 <= lineas <= _MAX_LINEAS:
                raise HTTPException(400, f"Indica la cantidad de líneas vendidas (1 a {_MAX_LINEAS})")

        nota = (body.nota or "").strip() or None
        ahora = _utcnow()
        # Valor de cada línea para quien transfirió: se fija la primera vez que pasa a
        # «Venta completada», según lo que tardó desde la transferencia (valor_por_linea).
        valor = row["valor_linea"]
        if resultado == "completada" and row["resultado"] != "completada":
            valor = valor_por_linea(row["created_at"], ahora)
        elif resultado != "completada":
            valor = None
        await s.execute(text("""
            UPDATE transferencias_llamadas
               SET resultado = :res, resultado_nota = :nota, captura_file_id = :cap,
                   lineas = :lineas, resultado_por = :por, resultado_at = :now,
                   valor_linea = :valor,
                   moneda_vista_at = IF(:nueva_venta = 1, NULL, moneda_vista_at)
             WHERE id = :id
        """), {"res": resultado, "nota": nota, "cap": captura_id, "lineas": lineas,
               "por": (user.get("name") or username).strip(), "now": ahora, "valor": valor, "id": tid,
               # Recién pasa a venta completada: quien transfirió verá la moneda al entrar.
               "nueva_venta": int(resultado == "completada" and row["resultado"] != "completada")})
        await s.commit()
    return {"success": True, "message": RESULTADOS[resultado]}
