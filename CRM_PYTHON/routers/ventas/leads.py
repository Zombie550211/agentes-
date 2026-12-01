from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from database_mysql import AsyncSessionLocal
from sqlalchemy import text
from deps import current_user, team_seccion
from cifrado_datos import descifrar_fila
from datetime import datetime, timezone
from typing import Optional, Any
import re, json, calendar, asyncio, os
from geocoder import geocode_and_save
from scoring import score_for
from validators import ImagenUrl
import realtime
from tiempo_sv import ahora_sv
from estado_comision import (INICIAL as INICIAL_COMISION, SQL_REPRO_SI_PENDIENTE, grupo as grupo_comision,
                             inicial_para as comision_inicial_para, normalizar as normalizar_comision)
import rbac
import logging
log = logging.getLogger(__name__)
_GRUPOS_COMISION = ("completed", "cancelled", "pending", "hold", "oficina", "reserva", "repro")


def _utcnow() -> datetime:
    """UTC naive (reemplazo de datetime.utcnow() deprecado en Python 3.12+)."""
    return datetime.now(timezone.utc).replace(tzinfo=None)
router = APIRouter(tags=["Leads"])


async def _notify(channel: str, action: str = "change"):
    """Avisa a los clientes SSE del canal que los datos cambiaron.
    A prueba de excepciones (realtime.publish nunca lanza)."""
    await realtime.publish(channel, {"type": channel, "action": action})


async def _log_activity(activity_type: str, client_name: str, description: str, user: dict):
    try:
        async with AsyncSessionLocal() as s:
            await s.execute(text("""
                INSERT INTO activities (activity_type, lead_client_name, description, actor_username, actor_role, timestamp)
                VALUES (:type, :client, :desc, :actor, :role, :ts)
            """), {
                "type":   activity_type,
                "client": client_name or "Sin nombre",
                "desc":   description,
                "actor":  user.get("username") or "Sistema",
                "role":   user.get("role") or "Usuario",
                "ts":     _utcnow(),
            })
            await s.commit()
    except Exception:
        log.warning("leads: no se pudo registrar en el historial", exc_info=True)


def _is_admin_or_bo(user: dict) -> bool:
    """Permiso desde Roles y permisos (rbac.py): ventas.gestion."""
    return rbac.tiene(user, "ventas.gestion")


# Backoffice trabaja el status de COMISIÓN, no el status de la venta (05-10-2026): el
# servidor no le deja cambiar `status` y lo que intente no se guarda ni se registra.
_BO_NO_STATUS = "Backoffice no puede cambiar el status del cliente (solo el status de comisión)"


def _is_supervisor(user: dict) -> bool:
    """Permiso desde Roles y permisos (rbac.py): ventas.supervisar."""
    return rbac.tiene(user, "ventas.supervisar")


def _is_agent(user: dict) -> bool:
    return not _is_admin_or_bo(user) and not _is_supervisor(user)


async def _mercado_restrict(user: dict) -> str:
    """Delega en el resolver compartido (hack de rol + permiso dinámico por equipo/usuario)."""
    from permissions import resolve_market_restriction
    return await resolve_market_restriction(user)


# Columnas que salen de la BD pero NO se envían al navegador. Se comprobó una por
# una contra los 74 archivos .js/.html de frontend/ (en snake_case y camelCase) y
# ninguna se usa. Son sobre todo metadatos de auditoría y restos de la migración
# desde Mongo.
#
# Nota sobre created_by: costumer-main.js lo lista como fallback del agente, pero
# busca la clave "createdBy"; lo que se enviaba es "created_by", así que ese
# fallback nunca llegaba a activarse y quitarlo no cambia el comportamiento.
#
# updated_at se descarta DESPUÉS de derivar updatedAt (ver abajo), que sí se usa.
#
# Si alguna vez hace falta uno de estos campos en el frontend, quítalo de aquí; no
# hay ninguna otra capa filtrando. Ojo: el ahorro es modesto (~9 % sobre la
# respuesta ya comprimida) — el peso real se resolvió activando gzip en main.py.
# excluir_de_reporte SÍ se envía: la tarjeta «Ventas del día» de la lista de Clientes la usa
# para contar igual que Estadísticas (routers/estadisticas/estadisticas.py).
_CAMPOS_INTERNOS = frozenset({
    "created_by", "updated_by", "updated_at",
    "source_collection", "mongo_id",
    "fecha_completed", "fecha_ultima_llamada",
    "llamada_cliente", "llamadas_realizadas",
})


def _serialize_lead(row) -> dict:
    d = dict(row)
    d["_id"] = str(d.get("id", ""))
    d["id"]  = d["_id"]
    d["agenteNombre"] = d.get("agente_nombre", "")
    for col in ("servicios", "telefonos", "notas"):
        v = d.get(col)
        if isinstance(v, str):
            try: d[col] = json.loads(v)
            except (ValueError, TypeError): d[col] = [] if col == "notas" else None
        elif v is None and col == "notas":
            d[col] = []
    if d.get("dia_venta"):        d["dia_venta"]        = str(d["dia_venta"])
    if d.get("dia_instalacion"):  d["dia_instalacion"]  = str(d["dia_instalacion"])
    if d.get("fecha_contratacion"): d["fecha_contratacion"] = str(d["fecha_contratacion"])
    if d.get("created_at"):       d["createdAt"] = str(d["created_at"])
    if d.get("updated_at"):       d["updatedAt"] = str(d["updated_at"])
    # Se poda al final, para que updatedAt ya esté derivado de updated_at.
    return {k: v for k, v in d.items() if k not in _CAMPOS_INTERNOS}


def _serialize_lead_stats(row) -> dict:
    """Versión reducida para la página de Estadísticas: SOLO campos agregables
    (fechas, status, puntaje, mercado, equipo, servicios). NO incluye PII de
    clientes (nombre, teléfono, dirección, notas). Permite mostrar KPIs globales
    a cualquier rol —incluidos agentes— sin exponer datos individuales de otros."""
    d = dict(row)
    out = {
        "id":              str(d.get("id", "")),
        "dia_venta":       str(d["dia_venta"])       if d.get("dia_venta")       else None,
        "dia_instalacion": str(d["dia_instalacion"]) if d.get("dia_instalacion") else None,
        # Grupo del status de comisión (completed, pending…): el status que cuenta.
        "status":          d.get("status_grupo"),
        "puntaje":         d.get("puntaje"),
        "mercado":         d.get("mercado"),
        "team":            d.get("team"),
        "supervisor":      d.get("supervisor"),
        "tipo_servicio":   d.get("tipo_servicio"),
    }
    v = d.get("servicios")
    if isinstance(v, str):
        try: out["servicios"] = json.loads(v)
        except (ValueError, TypeError): out["servicios"] = None
    else:
        out["servicios"] = v
    return out


def _find_id(s: str) -> tuple[Optional[int], Optional[str]]:
    """Return (mysql_int_id, mongo_id_str) from an arbitrary ID string."""
    try:
        return int(s), None
    except (ValueError, TypeError):
        return None, s


# ── GET /api/leads/months ──────────────────────────────────────────
@router.get("/api/leads/months")
async def leads_months(
    limit: int = Query(60),
    user: dict = Depends(current_user),
):
    async with AsyncSessionLocal() as s:
        r = await s.execute(text("""
            SELECT DISTINCT
              CASE
                WHEN dia_venta IS NOT NULL THEN DATE_FORMAT(dia_venta, '%Y-%m')
                ELSE DATE_FORMAT(created_at, '%Y-%m')
              END AS ym
            FROM leads
            WHERE dia_venta IS NOT NULL OR created_at IS NOT NULL
            HAVING ym IS NOT NULL AND ym REGEXP '^[0-9]{4}-[0-9]{2}$'
            ORDER BY ym DESC
            LIMIT :lim
        """), {"lim": limit})
        months = [row["ym"] for row in r.mappings().all()]
    return {"success": True, "data": months, "months": months, "source": "leads", "count": len(months)}


# ── GET /api/leads/bootstrap ──────────────────────────────────────
# Una sola llamada que devuelve leads + teams + agents + months en paralelo
@router.get("/api/leads/bootstrap")
async def leads_bootstrap(
    month:       Optional[str] = Query(None),
    year:        Optional[str] = Query(None),
    noAutoMonth: Optional[str] = Query(None),
    allData:     Optional[str] = Query(None),
    stats:       Optional[str] = Query(None),
    seccion:     Optional[str] = Query(None),   # 'residencial' | 'lineas' — filtra la lista de teams
    salesTeams:  Optional[str] = Query(None),   # '1' → solo equipos con supervisor (venta)
    limit:       int           = Query(5000),
    por:         Optional[str] = Query(None),   # 'instalacion' | 'venta' → criterio del mes
    user: dict = Depends(current_user),
):
    return await _leads_bootstrap_core(
        month=month, year=year, noAutoMonth=noAutoMonth, allData=allData, stats=stats,
        seccion=seccion, salesTeams=salesTeams, limit=limit, por=por, user=user,
    )


async def _leads_bootstrap_core(
    month=None, year=None, noAutoMonth=None, allData=None, stats=None,
    seccion=None, salesTeams=None, limit=5000, por=None, user=None,
):
    """Lógica de /api/leads/bootstrap como función plana (sin defaults de FastAPI
    Query()), para poder llamarla en proceso desde otros lugares (ej. tools de la IA)
    sin pasar por la inyección de dependencias — reutiliza el mismo filtrado por
    permisos (_mercado_restrict, agente propio) que usa el endpoint HTTP."""
    # Modo estadísticas: devuelve totales GLOBALES (los mismos que ve el admin) con un
    # serializador reducido sin PII. No filtra por agente, así los KPIs de la página de
    # Estadísticas no quedan acotados a las ventas del propio agente. La restricción por
    # mercado (BAMO) sí se mantiene. La Lista de Clientes (sin stats) sigue filtrada.
    is_stats = str(stats or "").lower() in ("1", "true")
    por_instalacion = str(por or "").lower() == "instalacion"
    por_venta       = str(por or "").lower() == "venta"

    async def _get_leads():
        where = ["1=1"]
        params: dict = {}
        mercado_restrict = await _mercado_restrict(user)
        if mercado_restrict:
            where.append("UPPER(TRIM(COALESCE(mercado,''))) = :mer")
            params["mer"] = mercado_restrict
        if _is_agent(user) and not is_stats:
            username = user.get("username", "")
            if username:
                where.append("(agente_nombre = :u OR agente = :u OR created_by = :u)")
                params["u"] = username
        disable_auto = str(noAutoMonth or "").lower() in ("1", "true")
        is_global    = str(allData or "").lower() in ("true", "1")
        if not is_global and not disable_auto:
            _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
            if month and re.match(r"^\d{4}-\d{2}$", month):
                yr, mo = map(int, month.split("-"))
            else:
                yr, mo = _sv.year, _sv.month

            # Sin mes específico (primera carga) se devuelve SOLO el mes en curso.
            #
            # Antes se devolvían los últimos 4 meses "para permitir búsquedas" en el
            # cliente, pero eso hacía que la carga inicial trajera ~3.100 registros para
            # mostrar los ~500 del mes: cinco veces más datos de los que la tabla enseña.
            # Los meses anteriores se piden al cambiar el filtro de mes, que ya provoca
            # una nueva petición (ver el listener de monthFilter en costumer-main.js), y
            # la opción "Todos" sigue trayéndolo todo vía allData=true.
            params["dts"] = f"{yr}-{mo:02d}-01"

            params["dts"]
            _, last_day = calendar.monthrange(yr, mo)
            dte = f"{yr}-{mo:02d}-{last_day:02d}"
            _nm2 = mo + 1 if mo < 12 else 1
            _ny2 = yr if mo < 12 else yr + 1
            params["dte_excl"] = f"{_ny2}-{_nm2:02d}-01"
            params["dte"] = dte
            # YYYY-MM para comparaciones con LEFT() — mismo patrón que otros endpoints
            params["dts_ym"]      = params["dts"][:7]       # e.g. '2026-06'
            params["dte_excl_ym"] = params["dte_excl"][:7]  # e.g. '2026-07'

            if por_venta:
                # Lista de Clientes con un mes elegido en el filtro: ventas con día de venta
                # del primer al último día del mes (sin colchón de otros meses).
                where.append("""(
                    (dia_venta >= :dts AND dia_venta < :dte_excl)
                    OR (dia_venta IS NULL AND created_at >= :dts AND created_at < :dte_excl)
                )""")
            elif por_instalacion:
                # Lista de Clientes: las FILAS van por mes de INSTALACIÓN (sin fecha de
                # instalación, el de venta). Pero los KPIs, tarjetas y gráficas de la página
                # van por DÍA DE VENTA (regla del CRM, 24-nov-2026), así que también se mandan
                # todas las vendidas en el mes aunque se instalen otro mes; el filtro del
                # navegador (mesRef) las saca de la lista y los KPIs sí las cuentan.
                where.append("""(
                    (dia_instalacion >= :dts AND dia_instalacion < :dte_excl)
                    OR (dia_venta >= :dts AND dia_venta < :dte_excl)
                    OR (dia_venta IS NULL AND dia_instalacion IS NULL AND created_at >= :dts AND created_at < :dte_excl)
                )""")
            else:
                where.append("""(
                    (dia_venta >= :dts AND dia_venta < :dte_excl)
                    OR (dia_instalacion IS NOT NULL
                        AND LEFT(dia_instalacion,7) >= :dts_ym
                        AND LEFT(dia_instalacion,7) < :dte_excl_ym
                        AND (dia_venta IS NULL OR LEFT(dia_venta,7) < LEFT(dia_instalacion,7)))
                    OR (dia_venta IS NULL AND dia_instalacion IS NULL AND created_at >= :dts AND created_at < :dte_excl)
                )""")
        params["_lim"] = min(int(limit), 20000)
        where_sql = " AND ".join(where)
        count_params = {k: v for k, v in params.items() if k != "_lim"}
        async with AsyncSessionLocal() as s:
            rc = await s.execute(text(f"SELECT COUNT(*) AS total FROM leads WHERE {where_sql}"), count_params)
            total_mes = int(rc.scalar() or 0)
            r = await s.execute(text(f"SELECT * FROM leads WHERE {where_sql} ORDER BY created_at DESC LIMIT :_lim"), params)
            _ser = _serialize_lead_stats if is_stats else _serialize_lead
            return [_ser(row) for row in r.mappings().all()], total_mes

    async def _get_teams():
        only_sales = str(salesTeams or "").strip().lower() in ("1", "true", "yes")
        async with AsyncSessionLocal() as s:
            if only_sales:
                # Solo equipos de VENTA (con al menos un supervisor): excluye
                # Administración, Backoffice, TEAM BAMO/ICON, etc.
                r = await s.execute(text("""
                    SELECT TRIM(team) AS team FROM users
                    WHERE team IS NOT NULL AND TRIM(team) != ''
                    GROUP BY TRIM(team) HAVING SUM(LOWER(role) LIKE '%supervisor%') > 0
                    ORDER BY team
                """))
            else:
                r = await s.execute(text("SELECT DISTINCT team FROM users WHERE team IS NOT NULL AND team != '' ORDER BY team"))
            teams = [row["team"] for row in r.mappings().all()]
        sec = str(seccion or "").strip().lower()
        if sec:
            teams = [t for t in teams if team_seccion(t) == sec]
        return teams

    async def _get_agents():
        async with AsyncSessionLocal() as s:
            r = await s.execute(text("SELECT id, username, name, role, team, supervisor FROM users "
                                     "WHERE COALESCE(acceso_crm, 1) = 1 ORDER BY username"))
            # Nombre visible = username (users.name ya no se muestra).
            return [dict(row, name=row["username"]) for row in r.mappings().all()]

    async def _get_months():
        async with AsyncSessionLocal() as s:
            # Con por=instalacion (Clientes) el mes de cada venta es el de instalación.
            # Con por=venta, el de venta.
            fecha = ("COALESCE(dia_instalacion, dia_venta)" if por_instalacion else "dia_venta")
            r = await s.execute(text(f"""
                SELECT DISTINCT
                  CASE WHEN {fecha} IS NOT NULL THEN DATE_FORMAT({fecha},'%Y-%m')
                       ELSE DATE_FORMAT(created_at,'%Y-%m') END AS ym
                FROM leads
                WHERE dia_venta IS NOT NULL OR created_at IS NOT NULL
                HAVING ym IS NOT NULL AND ym REGEXP '^[0-9]{{4}}-[0-9]{{2}}$'
                ORDER BY ym DESC LIMIT 120
            """))
            return [row["ym"] for row in r.mappings().all()]

    async def _get_renames():
        try:
            async with AsyncSessionLocal() as s:
                r = await s.execute(text("""
                    SELECT old_name, new_name,
                           DATE_FORMAT(changed_at, '%Y-%m-%d') AS changed_at
                    FROM team_renames ORDER BY changed_at ASC
                """))
                return [dict(row) for row in r.mappings().all()]
        except Exception:
            return []

    async def _get_lineas_stats():
        try:
            now = _utcnow()  # noqa
            _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
            if month and re.match(r"^\d{4}-\d{2}$", month):
                yr, mo = map(int, month.split("-"))
            else:
                yr, mo = _sv.year, _sv.month
            _, last_day = calendar.monthrange(yr, mo)
            mes_ini = f"{yr}-{mo:02d}-01"
            mes_fin = f"{yr}-{mo:02d}-{last_day:02d}"
            hoy     = _sv.strftime("%Y-%m-%d")

            # Agrupar por supervisor directamente desde lineas_clientes
            async with AsyncSessionLocal() as s:
                r = await s.execute(text("""
                    SELECT
                      UPPER(TRIM(COALESCE(supervisor, 'SIN SUPERVISOR'))) AS sup,
                      SUM(CASE WHEN dia_venta BETWEEN :ini AND :fin THEN 1 ELSE 0 END) AS mes,
                      SUM(CASE WHEN DATE(dia_venta) = :hoy THEN 1 ELSE 0 END)          AS hoy
                    FROM lineas_clientes
                    WHERE LOWER(TRIM(COALESCE(status,''))) NOT IN
                          ('cancelled','cancelado','cancelada','cancel')
                    GROUP BY sup
                    ORDER BY mes DESC
                """), {"ini": mes_ini, "fin": mes_fin, "hoy": hoy})
                rows = r.mappings().all()

            # Clave del supervisor → team de Permisos (los teams nuevos de Líneas salen solos).
            from routers.lineas.lineas import _cargar_supervisores_lineas, _canon_supervisor, _team_de_supervisor
            await _cargar_supervisores_lineas()
            teams: dict = {}
            for row in rows:
                sup_raw = str(row["sup"] or "").strip().upper()
                canon = _canon_supervisor(sup_raw)
                team_lbl = _team_de_supervisor(canon) if canon else sup_raw
                if team_lbl not in teams:
                    teams[team_lbl] = {"team": team_lbl, "mes": 0, "hoy": 0}
                teams[team_lbl]["mes"] += int(row["mes"] or 0)
                teams[team_lbl]["hoy"] += int(row["hoy"] or 0)

            return sorted(teams.values(), key=lambda x: -x["mes"])
        except Exception as _le:
            import traceback as _tb
            print(f"[lineas_stats ERROR] {_le}\n{_tb.format_exc()}")
            return []

    (leads, total_mes), teams, agents, months, renames, lineas_stats = await asyncio.gather(
        _get_leads(), _get_teams(), _get_agents(), _get_months(), _get_renames(), _get_lineas_stats()
    )
    return {"success": True, "v": "v2", "leads": leads, "total_mes": total_mes,
            "teams": teams, "agents": agents,
            "months": months, "renames": renames, "lineas_stats": lineas_stats}


@router.get("/api/leads/collection-counts")
async def leads_collection_counts(user: dict = Depends(current_user)):
    async with AsyncSessionLocal() as s:
        r = await s.execute(text("SELECT COUNT(*) as cnt FROM leads"))
        total = r.scalar()
    return {"success": True, "data": {"leads": total}}


# ── GET /api/leads/agents-summary ─────────────────────────────────
@router.get("/api/leads/agents-summary")
async def leads_agents_summary(
    fechaInicio: Optional[str] = Query(None),
    fechaFin:    Optional[str] = Query(None),
    month:       Optional[str] = Query(None),
    user: dict = Depends(current_user),
):
    _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
    if month and re.match(r"^\d{4}-\d{2}$", month):
        yr, mo = map(int, month.split("-"))
    else:
        yr, mo = _sv.year, _sv.month

    start = fechaInicio or f"{yr}-{mo:02d}-01"
    end   = fechaFin   or _sv.strftime("%Y-%m-%d")

    async with AsyncSessionLocal() as s:
        r = await s.execute(text("""
            SELECT
              COALESCE(agente_nombre, agente) AS _agente,
              COUNT(*) AS total,
              SUM(CASE WHEN UPPER(TRIM(COALESCE(status_grupo,''))) REGEXP 'COMPLET|ACTIVE' THEN 1 ELSE 0 END) AS completed,
              SUM(CASE WHEN UPPER(TRIM(COALESCE(status_grupo,''))) REGEXP 'CANCEL' THEN 1 ELSE 0 END) AS cancelled,
              SUM(COALESCE(puntaje, 0)) AS puntaje
            FROM leads
            WHERE dia_venta BETWEEN :s AND :e
              AND COALESCE(agente_nombre, agente) IS NOT NULL
            GROUP BY COALESCE(agente_nombre, agente)
            ORDER BY total DESC
            LIMIT 200
        """), {"s": start, "e": end})
        rows = [dict(row) for row in r.mappings().all()]
    return {"success": True, "data": rows}


# ── GET /api/leads/kpis ───────────────────────────────────────────
@router.get("/api/leads/kpis")
async def leads_kpis(
    fechaInicio: Optional[str] = Query(None),
    fechaFin:    Optional[str] = Query(None),
    month:       Optional[str] = Query(None),
    user: dict = Depends(current_user),
):
    _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
    if month and re.match(r"^\d{4}-\d{2}$", month):
        yr, mo = map(int, month.split("-"))
    else:
        yr, mo = _sv.year, _sv.month

    start = fechaInicio or f"{yr}-{mo:02d}-01"
    end   = fechaFin   or _sv.strftime("%Y-%m-%d")

    async with AsyncSessionLocal() as s:
        r = await s.execute(text("""
            SELECT
              COUNT(*) AS total,
              SUM(CASE WHEN UPPER(TRIM(COALESCE(status_grupo,''))) REGEXP 'COMPLET|ACTIVE' THEN 1 ELSE 0 END) AS completed,
              SUM(CASE WHEN UPPER(TRIM(COALESCE(status_grupo,''))) REGEXP 'CANCEL' THEN 1 ELSE 0 END) AS cancelled,
              SUM(CASE WHEN UPPER(TRIM(COALESCE(status_grupo,''))) REGEXP 'PENDING|PENDIENTE' THEN 1 ELSE 0 END) AS `pending`,
              SUM(COALESCE(puntaje, 0)) AS puntajeTotal
            FROM leads
            WHERE dia_venta BETWEEN :s AND :e
        """), {"s": start, "e": end})
        row = r.mappings().first()
    kpi = dict(row) if row else {"total": 0, "completed": 0, "cancelled": 0, "pending": 0, "puntajeTotal": 0}
    kpi.pop("_id", None)
    return {"success": True, "data": kpi}


# ── GET /api/productividad ────────────────────────────────────────
# Devuelve SOLO conteos por agente y día (residencial + líneas) en un rango.
# Payload liviano (unos KB) para que la página de Productividad cargue al instante,
# en vez de bajar todos los leads/registros completos.
@router.get("/api/productividad")
async def productividad(
    start: str = Query(..., description="YYYY-MM-DD inicio inclusive"),
    end:   str = Query(..., description="YYYY-MM-DD fin inclusive"),
    user: dict = Depends(current_user),
):
    if not (re.match(r"^\d{4}-\d{2}-\d{2}$", start or "") and re.match(r"^\d{4}-\d{2}-\d{2}$", end or "")):
        return {"success": False, "error": "rango inválido", "residencial": [], "lineas": []}

    agg_sql = """
        SELECT COALESCE(agente_nombre, agente) AS agente,
               DATE(dia_venta) AS dia,
               COUNT(*) AS n
        FROM {table}
        WHERE dia_venta BETWEEN :s AND :e
          AND COALESCE(agente_nombre, agente) IS NOT NULL
          AND TRIM(COALESCE(agente_nombre, agente)) <> ''
        GROUP BY COALESCE(agente_nombre, agente), DATE(dia_venta)
    """
    def _pack(rows):
        return [{"agente": r["agente"], "dia": str(r["dia"]), "n": int(r["n"])} for r in rows]

    async with AsyncSessionLocal() as s:
        r1 = await s.execute(text(agg_sql.format(table="leads")),           {"s": start, "e": end})
        resi = _pack(r1.mappings().all())
        r2 = await s.execute(text(agg_sql.format(table="lineas_clientes")), {"s": start, "e": end})
        lin  = _pack(r2.mappings().all())

    return {"success": True, "residencial": resi, "lineas": lin}


# ── POST /api/leads ───────────────────────────────────────────────
class LeadCreateBody(BaseModel):
    nombre_cliente:     str = ""
    telefono_principal: str = ""
    telefono_2:         str = ""
    direccion:          str = ""
    zip_code:           str = ""
    servicios:          Any = ""
    tipo_servicio:      str = ""
    numero_cuenta:      str = ""
    mercado:            str = ""
    motivo_llamada:     str = ""
    status:             str = "PENDING"
    autopago:           str = ""
    sistema:            str = ""
    riesgo:             str = ""
    comentario:         str = ""
    imagen_url:         ImagenUrl = ""
    puntaje:            str = ""
    dia_venta:          str = ""
    dia_instalacion:    str = ""
    supervisor:         str = ""
    agente:             str = ""
    creadoEn:           Optional[str] = None
    # Semáforo de clientes. None = el formulario no los envía (versión anterior
    # abierta en el navegador): el lead se guarda sin caso, como antes.
    caso_solventar:     Optional[str] = None
    sin_caso:           Optional[bool] = None


_CASO_MAX = 2000


def _caso_de_alta(body: "LeadCreateBody") -> tuple:
    """(caso_solventar, caso_estado) para un lead nuevo. Obligatorio escribir el
    caso salvo que se marque 'sin caso pendiente'."""
    if body.caso_solventar is None and body.sin_caso is None:
        return None, None
    if body.sin_caso:
        return None, "sin_caso"
    caso = (body.caso_solventar or "").strip()
    if not caso:
        raise HTTPException(400, "El caso a solventar es obligatorio (o marca 'Sin caso pendiente')")
    if len(caso) > _CASO_MAX:
        raise HTTPException(400, f"El caso a solventar no puede superar {_CASO_MAX} caracteres")
    return caso, "pendiente"


def _parse_date_str(s: str) -> Optional[str]:
    if not s:
        return None
    s = s.strip()
    if re.match(r"^\d{4}-\d{2}-\d{2}$", s):
        return s
    m = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{4})$", s)
    if m:
        return f"{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}"
    return None


async def _count_llamadas_vencidas(user: dict) -> int:
    """Cuántos leads del usuario tienen llamada vencida.

    Solo informativo: el bloqueo server-side está DESACTIVADO (ver create_lead).
    Cuenta solo para agentes: admin, backoffice y supervisores quedan exentos
    (misma regla que /api/leads/llamadas-pendientes)."""
    if _is_admin_or_bo(user) or _is_supervisor(user):
        return 0
    try:
        async with AsyncSessionLocal() as s:
            r = await s.execute(text(
                f"SELECT COUNT(*) FROM leads WHERE {_owner_where()} AND {_LLAMADAS_DUE_SQL}"
            ), _owner_params(user))
            return int(r.scalar() or 0)
    except Exception:
        return 0  # si la tabla/columnas aún no existen, no bloquear


@router.post("/api/leads")
async def create_lead(body: LeadCreateBody, user: dict = Depends(current_user)):
    # Bloqueo por llamadas pendientes DESACTIVADO: al agente se le sigue
    # notificando (frontend/js/llamadas-bloqueo.js) pero puede crear leads.
    # Para reactivarlo, restaurar:
    #   if await _count_llamadas_vencidas(user) > 0:
    #       raise HTTPException(423, "Tienes clientes completados por llamar. ...")
    #
    # Semáforo de clientes (27-09-2026): el agente con llamadas que bloquean (la
    # del caso de un cliente completado, o un seguimiento vencido hace 3 días) no
    # puede registrar ventas hasta subirlas. La pantalla la bloquea el frontend
    # (js/componentes/llamadas-bloqueo.js); esto lo hace cumplir en el servidor.
    from casos import es_agente, tiene_bloqueo
    if es_agente(user):
        if await tiene_bloqueo(user):
            raise HTTPException(423, "Tienes llamadas pendientes: sube la captura o el audio de la llamada antes de registrar ventas nuevas")
    now = _utcnow()
    _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
    # Un agente solo registra ventas a su nombre y con su supervisor: lo que mande el
    # navegador en agente/supervisor se ignora (antes podía atribuirle la venta a otro).
    if _is_agent(user):
        # Al crear solo elige entre los status del formulario (PENDING o REPRO); el
        # puntaje lo calcula el servidor con el catálogo de servicios.
        # El supervisor SÍ lo elige el formulario (viene con el del agente y se puede
        # cambiar); el 5-nov se descartaba y las ventas quedaban sin equipo.
        st = str(body.status or "").strip().upper()
        body = body.model_copy(update={"agente": user.get("username", ""),
                                       "status": st if st in ("PENDING", "REPRO") else "PENDING",
                                       "puntaje": ""})
    # Auto-asignar supervisor desde el perfil del agente si no viene en el body y, si el
    # perfil tampoco lo tiene, el supervisor de su equipo.
    if not body.supervisor:
        if _is_supervisor(user):
            # El propio supervisor crea el lead → él ES el supervisor del lead
            sup_val = (user.get("username") or "").strip()
        else:
            sup_val = (user.get("supervisor") or "").strip() or (user.get("supervisorKey") or "").strip()
        if not sup_val:
            sup_val = await _supervisor_del_equipo(user)
        body = body.model_copy(update={"supervisor": sup_val})
    servicios_json = json.dumps(
        body.servicios if isinstance(body.servicios, list) else ([body.servicios] if body.servicios else [])
    )
    try:
        _client_puntaje = float(body.puntaje) if body.puntaje else 0.0
    except ValueError:
        _client_puntaje = 0.0
    _svc_key = body.servicios[0] if isinstance(body.servicios, list) and body.servicios else body.servicios
    caso_txt, caso_estado = _caso_de_alta(body)
    from casos import riesgo_por_status
    # Toda venta entra con el status de comisión inicial (REPRO si la mandan como Repro: no
    # cuenta como venta); `status` se guarda tal cual, solo informativo (estado_comision.py).
    _sc_inicial = comision_inicial_para(body.status)
    _rcx = riesgo_por_status(_sc_inicial)

    async with AsyncSessionLocal() as s:
        # Puntaje calculado en el BACKEND (tabla productos). Si el servicio no está
        # en el catálogo, se respeta lo enviado para no perder datos.
        puntaje_val = await score_for(s, str(_svc_key or ""), body.riesgo, body.tipo_servicio) or _client_puntaje
        r = await s.execute(text("""
            INSERT INTO leads
              (nombre_cliente, telefono_principal, telefono, telefono_alterno, direccion, zip_code, servicios,
               tipo_servicio, numero_cuenta, mercado, motivo_llamada, status, status_comision,
               autopago, sistema, riesgo,
               puntaje, dia_venta, dia_instalacion, supervisor, agente, agente_nombre,
               imagen_url, source_collection, created_by, created_at, updated_at,
               caso_solventar, caso_estado, caso_creado_at, riesgo_cx, riesgo_cx_at)
            VALUES
              (:nc, :tp, :t2, :talt, :dir, :zip, :srv,
               :ts, :nc2, :mer, :ml, :st, :sc,
               :ap, :sis, :rie,
               :pts, :dv, :di, :sup, :ag, :agn,
               :img, 'leads', :by, :now, :now,
               :caso, :caso_est, :caso_at, :rcx, :rcx_at)
        """), {
            # Riesgo CX automático según el status de comisión con que entra la venta.
            "rcx":      _rcx,
            "rcx_at":   now if _rcx else None,
            "caso":     caso_txt,
            "caso_est": caso_estado,
            "caso_at":  now if caso_estado == "pendiente" else None,
            "nc":   body.nombre_cliente,
            "tp":   body.telefono_principal,
            "t2":   body.telefono_2,
            "talt": getattr(body, "telefono_alterno", "") or body.telefono_2 or "",
            "dir":  body.direccion,
            "zip": body.zip_code,
            "srv": servicios_json,
            "ts":  body.tipo_servicio,
            "nc2": body.numero_cuenta,
            "mer": body.mercado,
            "ml":  body.motivo_llamada,
            "st":  body.status,
            "sc":  _sc_inicial,
            "ap":  1 if str(body.autopago or "").lower() in ("si","sí","yes","true","1") else (0 if str(body.autopago or "").lower() in ("no","false","0") else None),
            "sis": body.sistema or None,
            "rie": body.riesgo or None,
            "pts": puntaje_val,
            "dv":  _parse_date_str(body.dia_venta),
            "di":  _parse_date_str(body.dia_instalacion),
            "sup": body.supervisor or "",
            "ag":  body.agente or user.get("username", ""),
            "agn": body.agente or user.get("username", ""),
            "img": body.imagen_url or None,
            "by":  user.get("username", ""),
            "now": now,
        })
        await s.commit()
        new_id = r.lastrowid

    # Geocodificar en background — no bloquea la respuesta
    if body.direccion and body.direccion.strip():
        asyncio.create_task(geocode_and_save(new_id, body.direccion))

    asyncio.create_task(_log_activity(
        "Lead creado", body.nombre_cliente,
        f"Nuevo lead: {body.nombre_cliente} — {body.tipo_servicio or body.servicios or ''}",
        user
    ))
    await _notify("residencial", "create")
    return {"success": True, "message": "Lead guardado exitosamente", "id": str(new_id)}


# ── GET /api/leads ────────────────────────────────────────────────
@router.get("/api/leads")
async def list_leads(
    fechaInicio:        Optional[str] = Query(None),
    fechaFin:           Optional[str] = Query(None),
    status:             Optional[str] = Query(None),
    month:              Optional[str] = Query(None),
    allData:            Optional[str] = Query(None),
    noFilter:           Optional[str] = Query(None),
    skipDate:           Optional[str] = Query(None),
    noAutoMonth:        Optional[str] = Query(None),
    agentName:          Optional[str] = Query(None),
    agents:             Optional[str] = Query(None),
    vendedor:           Optional[str] = Query(None),
    telefono:           Optional[str] = Query(None),
    telefono_principal: Optional[str] = Query(None),
    nombre_cliente:     Optional[str] = Query(None),
    direccion:          Optional[str] = Query(None),
    year:               Optional[str] = Query(None),
    limit:              int           = Query(5000),
    user: dict = Depends(current_user),
):
    where = ["1=1"]
    params: dict = {}

    # Text search filters
    tel_val = str(telefono_principal or telefono or "").strip()
    if tel_val:
        # Buscar tanto con formato como sin él (strips paréntesis, guiones, espacios)
        tel_digits = re.sub(r'\D', '', tel_val)
        where.append("""(
            telefono_principal LIKE :tel OR telefono LIKE :tel OR telefono_alterno LIKE :tel
            OR REPLACE(REPLACE(REPLACE(REPLACE(telefono_principal,'(',''),')',''),'-',''),' ','') LIKE :teld
            OR REPLACE(REPLACE(REPLACE(REPLACE(telefono,'(',''),')',''),'-',''),' ','') LIKE :teld
            OR REPLACE(REPLACE(REPLACE(REPLACE(telefono_alterno,'(',''),')',''),'-',''),' ','') LIKE :teld
        )""")
        params["tel"]  = f"%{tel_val}%"
        params["teld"] = f"%{tel_digits}%"

    if nombre_cliente:
        where.append("nombre_cliente LIKE :nc")
        params["nc"] = f"%{nombre_cliente}%"

    if direccion:
        where.append("direccion LIKE :dir")
        params["dir"] = f"%{direccion}%"

    # Mercado restriction
    mercado_restrict = await _mercado_restrict(user)
    if mercado_restrict:
        where.append("UPPER(TRIM(COALESCE(mercado,''))) = :mer")
        params["mer"] = mercado_restrict

    # Status filter
    if status and status.lower() != "todos":
        # Filtra por el status de comisión: por grupo (completed, pending…) o por valor exacto.
        if status.lower() in _GRUPOS_COMISION:
            where.append("status_grupo = :status")
            params["status"] = status.lower()
        else:
            where.append("status_comision = :status")
            params["status"] = status

    # Role-based agent filter
    if _is_supervisor(user):
        agent_filter = str(agentName or vendedor or "").strip()
        if agent_filter:
            where.append("(agente_nombre LIKE :af OR agente LIKE :af)")
            params["af"] = f"%{agent_filter}%"
    elif _is_agent(user):
        username = user.get("username", "")
        if username:
            where.append("(agente_nombre = :u OR agente = :u OR created_by = :u)")
            params["u"] = username

    # Date filter - skip if there's an active search
    has_search = bool(tel_val or nombre_cliente or direccion)
    disable_auto = str(noAutoMonth or "").lower() in ("1", "true")
    is_global = any(str(v or "").lower() in ("true", "1") for v in [allData, noFilter, skipDate])
    if not is_global and not disable_auto and not fechaInicio and not fechaFin and not has_search:
        _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
        if month and re.match(r"^\d{4}-\d{2}$", month):
            yr, mo = map(int, month.split("-"))
        elif month and year and re.match(r"^\d{4}$", year or ""):
            yr, mo = int(year), int(month)
        else:
            yr, mo = _sv.year, _sv.month
        fechaInicio = f"{yr}-{mo:02d}-01"
        _, last_day = calendar.monthrange(yr, mo)
        fechaFin = f"{yr}-{mo:02d}-{last_day:02d}"

    if fechaInicio or fechaFin:
        s = fechaInicio or "2000-01-01"
        e = fechaFin   or "2099-12-31"
        where.append("""(
            (dia_venta BETWEEN :dts AND :dte)
            OR (dia_instalacion IS NOT NULL AND LEFT(dia_instalacion,7)=LEFT(:dts,7) AND (dia_venta IS NULL OR LEFT(dia_venta,7)<LEFT(:dts,7)))
            OR (dia_venta IS NULL AND dia_instalacion IS NULL AND created_at BETWEEN :dts AND :dte)
        )""")
        params["dts"] = s
        params["dte"] = e

    where_sql = " AND ".join(where)

    try:
        async with AsyncSessionLocal() as s:
            params["_lim"] = min(int(limit), 20000)
            r = await s.execute(text(f"""
                SELECT * FROM leads WHERE {where_sql}
                ORDER BY created_at DESC LIMIT :_lim
            """), params)
            leads = [_serialize_lead(row) for row in r.mappings().all()]
    except Exception as exc:
        import logging
        logging.getLogger("leads").error("list_leads error: %s", exc)
        leads = []

    return {"success": True, "data": leads, "queryUsed": {"where": where_sql}}


# ── LEADS STATS ────────────────────────────────────────────────────
@router.get("/api/estadisticas/leads-dashboard")
async def leads_dashboard(
    fechaInicio: Optional[str] = Query(None),
    fechaFin:    Optional[str] = Query(None),
    month:       Optional[str] = Query(None),
    user: dict = Depends(current_user),
):
    _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
    if month and re.match(r"^\d{4}-\d{2}$", month):
        yr, mo = map(int, month.split("-"))
    else:
        yr, mo = _sv.year, _sv.month

    start = fechaInicio or f"{yr}-{mo:02d}-01"
    end   = fechaFin   or _sv.strftime("%Y-%m-%d")
    p = {"s": start, "e": end}

    async with AsyncSessionLocal() as s:
        by_status = await s.execute(text("""
            SELECT UPPER(TRIM(COALESCE(status_grupo,''))) AS status_u, COUNT(*) AS count
            FROM leads WHERE dia_venta BETWEEN :s AND :e
            GROUP BY status_u ORDER BY count DESC
        """), p)
        by_mercado = await s.execute(text("""
            SELECT UPPER(COALESCE(mercado,'SIN MERCADO')) AS mercado_u, COUNT(*) AS count
            FROM leads WHERE dia_venta BETWEEN :s AND :e
            GROUP BY mercado_u ORDER BY count DESC
        """), p)
        totals_r = await s.execute(text("""
            SELECT COUNT(*) AS total,
              SUM(CASE WHEN UPPER(TRIM(COALESCE(status_grupo,''))) REGEXP 'COMPLET|ACTIVE' THEN 1 ELSE 0 END) AS completed,
              SUM(CASE WHEN UPPER(TRIM(COALESCE(status_grupo,''))) REGEXP 'CANCEL' THEN 1 ELSE 0 END) AS cancelled,
              SUM(COALESCE(puntaje, 0)) AS puntaje
            FROM leads WHERE dia_venta BETWEEN :s AND :e
        """), p)
        totals = dict(totals_r.mappings().first() or {})
        totals.pop("_id", None)

    return {"success": True, "data": {
        "byStatus":  [dict(r) for r in by_status.mappings().all()],
        "byMercado": [dict(r) for r in by_mercado.mappings().all()],
        "totals":    totals,
        "dateRange": {"start": start, "end": end},
    }}


# ── SEMAFORO ───────────────────────────────────────────────────────
@router.get("/api/semaforo")
async def semaforo(
    fechaInicio: Optional[str] = Query(None),
    fechaFin:    Optional[str] = Query(None),
    statuses:    Optional[str] = Query(None),
    user: dict = Depends(current_user),
):
    _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
    start = fechaInicio or datetime(_sv.year, _sv.month, 1).strftime("%Y-%m-%d")
    end   = fechaFin   or _sv.strftime("%Y-%m-%d")

    status_clause = ""
    params: dict = {"s": start, "e": end}
    if statuses:
        parsed = [x.strip().upper() for x in statuses.split(",") if x.strip()]
        if parsed:
            phs = ",".join([f":st{i}" for i in range(len(parsed))])
            status_clause = f"AND UPPER(TRIM(COALESCE(status_grupo,''))) IN ({phs})"
            for i, v in enumerate(parsed):
                params[f"st{i}"] = v

    async with AsyncSessionLocal() as s:
        try:
            # Cuenta SOLO por fecha de venta del mes (sin colchón): pendientes y
            # activas/completadas. Excluye cancel/reserva/hold/reagendada/repro/oficina,
            # igual que /api/equipos/estadisticas, para que la suma de agentes
            # cuadre con el total del equipo.
            _EXCL = "CANCEL|RESER|HOLD|RESCHED|REAGEND|REPRO|OFICINA"
            _INCL = "PEND|ACTIV|COMPLET|CERRAD"
            r = await s.execute(text(f"""
                SELECT
                  COALESCE(agente_nombre, agente) AS agente_fuente,
                  SUM(CASE
                        WHEN UPPER(TRIM(COALESCE(status_grupo,''))) REGEXP '{_EXCL}' THEN 0
                        WHEN TRIM(COALESCE(status_grupo,'')) = '' THEN 1
                        WHEN UPPER(TRIM(status_grupo)) REGEXP '{_INCL}' THEN 1
                        ELSE 0 END) AS ventas,
                  SUM(CASE
                        WHEN UPPER(TRIM(COALESCE(status_grupo,''))) REGEXP '{_EXCL}' THEN 0
                        WHEN TRIM(COALESCE(status_grupo,'')) = '' THEN COALESCE(puntaje,0)
                        WHEN UPPER(TRIM(status_grupo)) REGEXP '{_INCL}' THEN COALESCE(puntaje,0)
                        ELSE 0 END) AS sum_puntaje,
                  MAX(CASE
                        WHEN UPPER(TRIM(COALESCE(status_grupo,''))) REGEXP '{_EXCL}' THEN NULL
                        WHEN TRIM(COALESCE(status_grupo,'')) = '' THEN DATE(dia_venta)
                        WHEN UPPER(TRIM(status_grupo)) REGEXP '{_INCL}' THEN DATE(dia_venta)
                        ELSE NULL END) AS ultima_venta
                FROM leads
                WHERE dia_venta BETWEEN :s AND :e
                  AND (agente_nombre IS NOT NULL OR agente IS NOT NULL)
                  AND (excluir_de_reporte IS NULL OR excluir_de_reporte = FALSE)
                  {status_clause}
                GROUP BY COALESCE(agente_nombre, agente)
                ORDER BY sum_puntaje DESC, ventas DESC
            """), params)
            filas = r.mappings().all()
        except Exception:
            filas = []

    # Días sin venta (lista de agentes del semáforo): desde la última venta contada hasta
    # hoy, o hasta el fin del rango si es un mes pasado. Sin ventas en el rango, el rango entero.
    def _dia(v):
        try:
            return v if hasattr(v, "year") and not hasattr(v, "hour") else datetime.strptime(str(v)[:10], "%Y-%m-%d").date()
        except (TypeError, ValueError):
            return None
    d_ini, d_fin = _dia(start), _dia(end)
    ref = min(_sv.date(), d_fin) if d_fin else _sv.date()

    def _dias_sin(ultima):
        u = _dia(ultima) if ultima else None
        if u:
            return max(0, (ref - u).days)
        return max(0, (ref - d_ini).days + 1) if d_ini else 0

    rows = [{"agente": row["agente_fuente"], "ventas": row["ventas"], "puntaje": float(row["sum_puntaje"] or 0),
             "ultima_venta": str(row["ultima_venta"]) if row["ultima_venta"] else None,
             "daysWithout": _dias_sin(row["ultima_venta"])}
            for row in filas]

    return {"success": True, "data": rows, "dateRange": {"start": start, "end": end},
            "meta": {"today": ref.strftime("%Y-%m-%d"), "startDate": start}}


# ── COMISIONES ─────────────────────────────────────────────────────
@router.get("/api/comisiones/agents")
async def comisiones_agents(
    fechaInicio: Optional[str] = Query(None),
    fechaFin:    Optional[str] = Query(None),
    month:       Optional[str] = Query(None),
    year:        Optional[str] = Query(None),
    debug:       Optional[str] = Query(None),
    user: dict = Depends(current_user),
):
    _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
    if month and re.match(r"^\d{4}-\d{2}$", month):
        yr, mo = map(int, month.split("-"))
    elif month and year and re.match(r"^\d{4}$", year or ""):
        yr, mo = int(year), int(month)
    else:
        yr, mo = _sv.year, _sv.month

    start = fechaInicio or f"{yr}-{mo:02d}-01"
    is_current = (_sv.year == yr and _sv.month == mo)
    end_of_month = f"{yr}-{mo:02d}-{calendar.monthrange(yr, mo)[1]:02d}"
    end = fechaFin or (_sv.strftime("%Y-%m-%d") if is_current else end_of_month)

    async with AsyncSessionLocal() as s:
        try:
            r = await s.execute(text("""
                SELECT
                  COALESCE(agente_nombre, agente) AS nombre,
                  COUNT(*) AS ventas,
                  SUM(COALESCE(puntaje, 0)) AS puntos
                FROM leads
                WHERE dia_venta BETWEEN :s AND :e
                  AND LOWER(TRIM(COALESCE(status_grupo,'')))
                      REGEXP 'completed|completado|complete|active|activo|activa'
                  AND (agente_nombre IS NOT NULL OR agente IS NOT NULL)
                GROUP BY COALESCE(agente_nombre, agente)
                ORDER BY puntos DESC, ventas DESC
                LIMIT 500
            """), {"s": start, "e": end})
            rows = [dict(row) for row in r.mappings().all()]
        except Exception:
            rows = []

    return {"success": True, "data": rows, "meta": {"startDate": start, "endDate": end}}


@router.get("/api/comisiones/agentes-mes")
async def comisiones_agentes_mes(
    month: Optional[str] = Query(None),
    year:  Optional[str] = Query(None),
    user: dict = Depends(current_user),
):
    return await comisiones_agents(fechaInicio=None, fechaFin=None, month=month, year=year, debug=None, user=user)


# ── Configuración de comisiones de LÍNEAS ─────────────────────────
# Única fuente de verdad: el frontend NO debe tener tasas ni escalas.
_LINEAS_COMISION_CONFIG = {
    "tasaPorLinea": 0.50,          # USD por línea vendida
    "escalas": [
        {"min": 17, "max": 20,   "label": "Escala 17-20"},
        {"min": 21, "max": 25,   "label": "Escala 21-25"},
        {"min": 26, "max": 30,   "label": "Escala 26-30"},
        {"min": 31, "max": None, "label": "Escala 31+"},
    ],
    "sinEscalaLabel": "Sin escala",
}


def _lineas_escala(total_lineas: float) -> str:
    for e in reversed(_LINEAS_COMISION_CONFIG["escalas"]):
        if total_lineas >= e["min"]:
            return e["label"]
    return _LINEAS_COMISION_CONFIG["sinEscalaLabel"]


@router.get("/api/comisiones/agentes-lineas")
async def comisiones_agentes_lineas(
    month: Optional[str] = Query(None),
    year:  Optional[str] = Query(None),
    user: dict = Depends(current_user),
):
    _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
    if month and re.match(r"^\d{4}-\d{2}$", month):
        yr, mo = map(int, month.split("-"))
    elif month and year and re.match(r"^\d{4}$", year or ""):
        yr, mo = int(year), int(month)
    else:
        yr, mo = _sv.year, _sv.month

    start = f"{yr}-{mo:02d}-01"
    end   = f"{yr}-{mo:02d}-{calendar.monthrange(yr, mo)[1]:02d}"

    async with AsyncSessionLocal() as s:
        try:
            r = await s.execute(text("""
                SELECT
                  COALESCE(agente_nombre, agente) AS nombre,
                  COUNT(*) AS ventas,
                  COALESCE(SUM(COALESCE(cantidad_lineas, 1)), 0) AS lineas_total,
                  COALESCE(SUM(CASE WHEN UPPER(COALESCE(servicios,'')) LIKE '%WIRELESS%'
                                      OR UPPER(COALESCE(servicios,'')) LIKE '%LINEA + EQUIPO%'
                                    THEN COALESCE(cantidad_lineas, 1) ELSE 0 END), 0) AS lineas_wireless,
                  COALESCE(SUM(puntaje), 0) AS puntos
                FROM lineas_clientes
                WHERE dia_venta BETWEEN :s AND :e
                  -- REPRO no cuenta: reprocesa una venta de días atrás (se guarda como RESCHEDULED).
                  AND LOWER(TRIM(COALESCE(status,''))) NOT REGEXP 'repro|resched|reagend'
                GROUP BY COALESCE(agente_nombre, agente)
                ORDER BY puntos DESC, ventas DESC
            """), {"s": start, "e": end})
            rows = [descifrar_fila(dict(row)) for row in r.mappings().all()]
        except Exception:
            rows = []

    # Team ACTUAL de cada agente desde la página de permisos (tabla users).
    # Así un agente que se movió de team aparece bajo su team actual, sin hardcode.
    from routers.lineas.lineas import get_lineas_teams
    def _norm(s: str) -> str:
        return re.sub(r"\s+", " ", str(s or "").replace("_", " ").strip()).upper()
    name_to_team: dict = {}
    try:
        for t in await get_lineas_teams():
            info = {"team": t["team"], "team_token": t["token"], "team_label": t["label"]}
            for a in t.get("agents", []):
                name_to_team[_norm(a["name"])] = info
                name_to_team[_norm(a["username"])] = info
    except Exception:
        log.warning("leads: no se pudo armar el mapa agente→team", exc_info=True)

    tasa = _LINEAS_COMISION_CONFIG["tasaPorLinea"]
    for row in rows:
        wl = float(row.pop("lineas_wireless", 0) or 0)
        total = float(row.pop("lineas_total", 0) or 0)
        row["lineasWireless"] = int(wl)
        row["lineasSinWireless"] = int(max(total - wl, 0))
        # Comisión, escala y puntaje calculados AQUÍ (el frontend solo los muestra).
        # Puntaje de líneas = 0.5 por línea; si el registro no trae puntaje en BD,
        # se calcula con la misma regla.
        row["lineasTotal"] = int(total)
        row["comision"] = round(total * tasa, 2)
        row["escala"] = _lineas_escala(total)
        if not float(row.get("puntos") or 0):
            row["puntos"] = round(total * 0.5, 2)
        tm = name_to_team.get(_norm(row.get("nombre")))
        row["team"] = tm["team"] if tm else ""
        row["team_token"] = tm["team_token"] if tm else ""
        row["team_label"] = tm["team_label"] if tm else "Sin team"

    return {"success": True, "data": rows, "config": _LINEAS_COMISION_CONFIG}


# ── LEADS-LINEAS ───────────────────────────────────────────────────
@router.get("/api/leads-lineas")
async def leads_lineas(
    month:   Optional[str] = Query(None),
    year:    Optional[str] = Query(None),
    allData: Optional[str] = Query(None),
    user: dict = Depends(current_user),
):
    role     = str(user.get("role", "")).lower()
    username = user.get("username", "")
    is_privileged = (
        any(r in role for r in ["admin", "backoffice", "supervisor"])
        or "lineas" in role
    )
    full_export   = allData in ("true", "1", "yes") and is_privileged

    # Mes por defecto: mes actual si no se especifica
    target_month = month
    if not target_month:
        _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
        if year and re.match(r"^\d{4}$", year):
            target_month = f"{year}-{_sv.month:02d}"
        else:
            target_month = _sv.strftime("%Y-%m")

    where = ["1=1"]
    params: dict = {}

    # Filtro de agente para no-privilegiados
    if not is_privileged:
        display = username.replace(".", " ").replace("_", " ").upper()
        where.append("(agente = :u OR agente_nombre = :u OR agente = :d OR agente_nombre = :d)")
        params["u"] = username
        params["d"] = display

    # Filtro de mes en MySQL — solo mes actual (por defecto) o mes actual + anterior (para colchón)
    if not full_export and target_month and re.match(r"^\d{4}-\d{2}$", target_month):
        yr, mo = map(int, target_month.split("-"))
        _, last_day = calendar.monthrange(yr, mo)

        # Para ranking de líneas (sin colchón): solo mes actual
        dts = f"{yr}-{mo:02d}-01"   # inicio del mes actual
        dte = f"{yr}-{mo:02d}-{last_day:02d}"  # fin del mes actual

        where.append("""(
            (dia_venta IS NOT NULL AND dia_venta BETWEEN :dts AND :dte)
            OR (dia_venta IS NULL AND dia_instalacion IS NOT NULL AND dia_instalacion BETWEEN :dts AND :dte)
            OR (dia_venta IS NULL AND dia_instalacion IS NULL AND DATE(created_at) BETWEEN :dts AND :dte)
        )""")
        params["dts"] = dts
        params["dte"] = dte

    limit_clause = "" if full_export else "LIMIT 3000"

    async with AsyncSessionLocal() as s:
        r = await s.execute(text(f"""
            SELECT *, collection_name AS _collection
            FROM lineas_clientes
            WHERE {' AND '.join(where)}
            ORDER BY created_at DESC
            {limit_clause}
        """), params)
        leads = []
        for row in r.mappings().all():
            d = descifrar_fila(dict(row))
            d.pop("pin_seguridad", None)  # el PIN solo por /api/lineas-team/{id}/pin
            d["_id"] = str(d.get("id", ""))
            for col in ("servicios", "telefonos", "lineas_status", "lines_data"):
                v = d.get(col)
                if isinstance(v, str):
                    try: d[col] = json.loads(v)
                    except (ValueError, TypeError): d[col] = None
            if d.get("dia_venta"): d["dia_venta"] = str(d["dia_venta"])
            leads.append(d)

    cap = len(leads) if full_export else 3000
    return {"success": True, "data": leads[:cap], "count": len(leads),
            "month": target_month,
            "meta": {"total": len(leads), "returned": min(len(leads), cap), "month": target_month}}


# ── LLAMADAS DE VERIFICACIÓN / SEGUIMIENTO (bloqueo) ──────────────
# Condiciones de llamada vencida:
#  - cancelled: 1 sola llamada, inmediata (llamadas_realizadas = 0)
#  - completed: hasta 2 llamadas, cada una 15 días después de la anterior
#    (la 1ª cuenta desde fecha_completed)
_LLAMADAS_DUE_TPL = """(
    (LOWER(COALESCE({st},'')) LIKE '%cancel%'
     AND COALESCE(llamada_cliente,'') = 'Pendiente'
     AND COALESCE(llamadas_realizadas,0) = 0)
    OR
    (LOWER(COALESCE({st},'')) LIKE '%complet%'
     AND fecha_completed IS NOT NULL
     AND COALESCE(llamadas_realizadas,0) < 2
     AND COALESCE(fecha_ultima_llamada, fecha_completed) <= (UTC_TIMESTAMP() - INTERVAL 15 DAY))
)"""
# En leads manda el status de comisión (su grupo); lineas_clientes sigue con su status.
_LLAMADAS_DUE_SQL = _LLAMADAS_DUE_TPL.format(st="status_grupo")
_LLAMADAS_DUE_SQL_LINEAS = _LLAMADAS_DUE_TPL.format(st="status")


def _owner_where() -> str:
    return "(agente_nombre = :own_u OR agente = :own_u OR created_by = :own_u OR agente_nombre = :own_n OR agente = :own_n OR created_by = :own_n)"


def _owner_params(user: dict) -> dict:
    return {
        "own_u": (user.get("username") or "").strip(),
        "own_n": (user.get("name") or "").strip() or (user.get("username") or "").strip(),
    }


@router.get("/api/leads/llamadas-pendientes")
async def llamadas_pendientes(
    full: Optional[str] = Query(None),
    user: dict = Depends(current_user),
):
    """Leads del usuario actual con llamada de verificación/seguimiento vencida.
    Si hay alguno, el frontend AVISA (notificación + banner) sin bloquear el CRM.
    Con full=1 devuelve los leads completos (para la lista de costumer).

    `blocked` se conserva por compatibilidad: hoy significa "tiene pendientes".
    Aplica SOLO a agentes: admin, backoffice y supervisores quedan exentos."""
    if _is_admin_or_bo(user) or _is_supervisor(user):
        return {"success": True, "blocked": False, "total": 0, "leads": []}

    want_full = str(full or "").lower() in ("1", "true")
    cols = "*" if want_full else (
        "id, nombre_cliente, telefono_principal, telefono, status_comision AS status, "
        "COALESCE(llamadas_realizadas,0) AS llamadas_realizadas, "
        "fecha_completed, fecha_ultima_llamada"
    )
    try:
        async with AsyncSessionLocal() as s:
            r = await s.execute(text(f"""
                SELECT {cols}
                FROM leads
                WHERE {_owner_where()} AND {_LLAMADAS_DUE_SQL}
                ORDER BY COALESCE(fecha_ultima_llamada, fecha_completed, created_at) ASC
            """), _owner_params(user))
            rows = r.mappings().all()
    except Exception:
        return {"success": True, "blocked": False, "total": 0, "leads": []}

    leads = []
    for row in rows:
        d = dict(row)
        n = int(d.get("llamadas_realizadas") or 0)
        if want_full:
            doc = _serialize_lead(row)
            doc["llamadas_realizadas"] = n
            doc["numero_llamada"] = n + 1
            doc["tipo_llamada"] = "verificacion" if n == 0 else "seguimiento"
            doc["source"] = "leads"
            leads.append(doc)
        else:
            leads.append({
                "_id":              str(d.get("id", "")),
                "id":               str(d.get("id", "")),
                "nombre_cliente":   d.get("nombre_cliente") or "",
                "telefono":         d.get("telefono_principal") or d.get("telefono") or "",
                "status":           d.get("status") or "",
                "llamadas_realizadas": n,
                "numero_llamada":   n + 1,
                "tipo_llamada":     "verificacion" if n == 0 else "seguimiento",
                "source":           "leads",
            })

    # ── También clientes de líneas con llamada vencida ──
    # (solo en formato ligero; full=1 es para la tabla de costumer residencial)
    if want_full:
        return {"success": True, "blocked": len(leads) > 0, "total": len(leads), "leads": leads}
    try:
        async with AsyncSessionLocal() as s:
            r = await s.execute(text(f"""
                SELECT id, nombre_cliente, telefono_principal, status,
                       COALESCE(llamadas_realizadas,0) AS llamadas_realizadas
                FROM lineas_clientes
                WHERE (agente = :own_u OR agente_nombre = :own_u OR agente_asignado = :own_u
                       OR agente = :own_n OR agente_nombre = :own_n OR agente_asignado = :own_n)
                  AND {_LLAMADAS_DUE_SQL_LINEAS}
                ORDER BY COALESCE(fecha_ultima_llamada, fecha_completed, created_at) ASC
            """), _owner_params(user))
            for row in r.mappings().all():
                d = dict(row)
                n = int(d.get("llamadas_realizadas") or 0)
                leads.append({
                    "_id":              str(d.get("id", "")),
                    "id":               str(d.get("id", "")),
                    "nombre_cliente":   d.get("nombre_cliente") or "",
                    "telefono":         d.get("telefono_principal") or "",
                    "status":           d.get("status") or "",
                    "llamadas_realizadas": n,
                    "numero_llamada":   n + 1,
                    "tipo_llamada":     "verificacion" if n == 0 else "seguimiento",
                    "source":           "lineas",
                })
    except Exception:
        pass  # si las columnas aún no existen en lineas_clientes, ignorar

    return {"success": True, "blocked": len(leads) > 0, "total": len(leads), "leads": leads}


@router.get("/api/leads/{lead_id}/llamadas")
async def get_llamadas_lead(lead_id: str, user: dict = Depends(current_user)):
    """Historial de llamadas registradas de un lead (imágenes + notas)."""
    await lead_visible(lead_id, user)   # antes: cualquiera leía las de cualquier lead
    async with AsyncSessionLocal() as s:
        r = await s.execute(text("""
            SELECT id, lead_id, numero_llamada, tipo, imagen_url, nota, created_by, created_at
            FROM lead_llamadas WHERE lead_id = :lid ORDER BY numero_llamada ASC
        """), {"lid": str(lead_id)})
        rows = [dict(row) for row in r.mappings().all()]
    for d in rows:
        if d.get("created_at"):
            d["created_at"] = str(d["created_at"])
    return {"success": True, "data": rows, "total": len(rows)}


class LlamadaBody(BaseModel):
    imagen_url: ImagenUrl = ""
    nota:       str = ""


@router.post("/api/leads/{lead_id}/llamada")
async def registrar_llamada(
    lead_id: str,
    body: LlamadaBody,
    user: dict = Depends(current_user),
):
    """Registra una llamada de verificación/seguimiento: requiere imagen Y nota."""
    imagen = (body.imagen_url or "").strip()
    nota   = (body.nota or "").strip()
    if not imagen:
        raise HTTPException(400, "La captura de la llamada (imagen) es obligatoria")
    if not nota:
        raise HTTPException(400, "La nota de la llamada es obligatoria")

    mysql_id, mongo_id = _find_id(lead_id)
    async with AsyncSessionLocal() as s:
        r = await s.execute(text(
            "SELECT id, nombre_cliente, agente_nombre, agente, created_by, status, COALESCE(llamadas_realizadas,0) AS lr, notas "
            "FROM leads WHERE id = :id OR mongo_id = :mid LIMIT 1"
        ), {"id": mysql_id or 0, "mid": mongo_id or ""})
        row = r.mappings().first()
        if not row:
            raise HTTPException(404, "Lead no encontrado")

        # Solo el dueño del lead o un admin pueden registrar la llamada
        if not _is_admin_or_bo(user):
            own = {str(row["agente_nombre"] or "").strip().lower(),
                   str(row["agente"] or "").strip().lower(),
                   str(row["created_by"] or "").strip().lower()}
            me = {str(user.get("username") or "").strip().lower(),
                  str(user.get("name") or "").strip().lower()}
            if not (own & me):
                raise HTTPException(403, "Solo el dueño del lead puede registrar la llamada")

        n_actual = int(row["lr"] or 0)
        if n_actual >= 2:
            raise HTTPException(400, "Este lead ya tiene las 2 llamadas registradas")

        numero = n_actual + 1
        tipo   = "verificacion" if n_actual == 0 else "seguimiento"
        now    = _utcnow()
        _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
        autor  = user.get("name") or user.get("username") or "system"

        await s.execute(text("""
            INSERT INTO lead_llamadas (lead_id, numero_llamada, tipo, imagen_url, nota, created_by, created_at)
            VALUES (:lid, :num, :tipo, :img, :nota, :by, :now)
        """), {"lid": str(row["id"]), "num": numero, "tipo": tipo,
               "img": imagen, "nota": nota, "by": autor, "now": now})

        # Añadir la nota también al historial de notas del lead (visible en el modal)
        try:
            notas = json.loads(row["notas"]) if row["notas"] else []
            if not isinstance(notas, list):
                notas = []
        except Exception:
            notas = []
        notas.append({
            "tipo": "llamada",
            "texto": f"[Llamada {numero}/2 — {tipo}] {nota}",
            "autor": autor,
            "fecha": now.isoformat(),
        })

        await s.execute(text("""
            UPDATE leads SET
              llamadas_realizadas = :num,
              fecha_ultima_llamada = :now,
              llamada_cliente = 'Completada',
              notas = :notas,
              updated_at = :now
            WHERE id = :id
        """), {"num": numero, "now": now,
               "notas": json.dumps(notas, ensure_ascii=False), "id": row["id"]})
        await s.commit()

    asyncio.create_task(_log_activity(
        "Llamada registrada", str(row["nombre_cliente"] or ""),
        f"Llamada {numero}/2 ({tipo}) registrada con captura y nota",
        user
    ))
    await _notify("residencial", "llamada")
    return {"success": True, "message": f"Llamada {numero}/2 registrada",
            "data": {"numero_llamada": numero, "tipo": tipo, "restantes": 2 - numero}}


# ── SINGLE LEAD CRUD ───────────────────────────────────────────────
async def _supervisor_del_equipo(user: dict) -> str:
    """Supervisor activo del equipo del usuario (users.team); '' si no hay o hay varios."""
    try:
        async with AsyncSessionLocal() as s:
            r = await s.execute(text("""
                SELECT s.username FROM users s JOIN users u ON TRIM(s.team) = TRIM(u.team)
                WHERE u.id = :id AND LOWER(s.role) LIKE '%supervisor%' AND COALESCE(s.active, 1) = 1
            """), {"id": int(user.get("id") or 0)})
            sups = [x[0] for x in r.all() if x[0]]
    except Exception:
        return ""
    return sups[0] if len(sups) == 1 else ""


async def lead_visible(lead_id: str, user: dict) -> dict:
    """El lead si el usuario puede verlo; si no, 404 (no confirma que el id existe).

    Misma frontera que el listado y que GET /api/leads/{id}: restricción por mercado
    y, para agentes, solo sus propios leads. La usan también comentarios y llamadas.
    """
    mysql_id, mongo_id = _find_id(str(lead_id))
    async with AsyncSessionLocal() as s:
        if mysql_id:
            r = await s.execute(text("SELECT * FROM leads WHERE id = :id LIMIT 1"), {"id": mysql_id})
        else:
            r = await s.execute(text("SELECT * FROM leads WHERE mongo_id = :mid LIMIT 1"), {"mid": mongo_id})
        row = r.mappings().first()
    if not row or not fila_visible(row, user, await _mercado_restrict(user)):
        raise HTTPException(404, "Lead no encontrado")
    return dict(row)


def fila_visible(row, user: dict, mercado_restrict: str) -> bool:
    """La frontera de lead_visible sobre una fila ya cargada (para comprobar muchas de una vez).
    mercado_restrict: el de _mercado_restrict(user), calculado una vez por petición.
    La usa routers/estadisticas/auditoria.py (llamadas auditadas en la Lista de Clientes)."""
    if mercado_restrict and str(row.get("mercado") or "").strip().upper() != mercado_restrict:
        return False
    if _is_agent(user):
        username = user.get("username", "")
        propios = {str(row.get("agente_nombre") or ""), str(row.get("agente") or ""),
                   str(row.get("created_by") or "")}
        if not username or username not in propios:
            return False
    return True


@router.get("/api/leads/{lead_id}")
async def get_lead(lead_id: str, user: dict = Depends(current_user)):
    mysql_id, mongo_id = _find_id(lead_id)
    async with AsyncSessionLocal() as s:
        if mysql_id:
            r = await s.execute(text("SELECT * FROM leads WHERE id = :id LIMIT 1"), {"id": mysql_id})
        else:
            r = await s.execute(text("SELECT * FROM leads WHERE mongo_id = :mid LIMIT 1"), {"mid": mongo_id})
        row = r.mappings().first()
    if not row:
        raise HTTPException(404, "Lead no encontrado")

    # Frontera de propiedad — la misma que el listado (_leads_bootstrap_core).
    # Antes NO se aplicaba aquí: un agente leía CUALQUIER lead por su id (nombre,
    # teléfono, dirección de todos los clientes) aunque el listado solo le mostrara
    # los suyos. Se responde 404, no 403, para no confirmar la existencia del id.
    mercado_restrict = await _mercado_restrict(user)
    if mercado_restrict:
        mrow = str(row.get("mercado") or "").strip().upper()
        if mrow != mercado_restrict:
            raise HTTPException(404, "Lead no encontrado")
    if _is_agent(user):
        username = user.get("username", "")
        propios = {str(row.get("agente_nombre") or ""), str(row.get("agente") or ""),
                   str(row.get("created_by") or "")}
        if not username or username not in propios:
            raise HTTPException(404, "Lead no encontrado")

    doc = _serialize_lead(row)
    return {"success": True, "data": doc, "lead": doc, "foundInCollection": "leads"}


class UpdateStatusBody(BaseModel):
    status: str


def _llamada_sets_on_status_change(old_status: str, new_status: str) -> str:
    """SQL extra cuando el status de comisión cambia de GRUPO (recibe grupos: completed, cancelled…).

    - → completed: fecha_completed=now, llamada pendiente.
    - → cancelled: llamada pendiente inmediata.
    - Semáforo de clientes (casos.py): el Riesgo CX sigue al status mientras
      backoffice no lo haya fijado a mano (completed → bajo, pending → medio,
      cancelled → alto) y, si cambia, el reloj vuelve a arrancar. El cliente
      entra al semáforo aunque no tenga caso escrito; los marcados "sin caso
      pendiente" quedan fuera. Si el caso venció (estaba en oficina) y lo vuelven
      a completar, se reactiva.
    Orden: MySQL evalúa las asignaciones de izquierda a derecha con los valores
    ya actualizados, así que lo que compara con el valor viejo va primero.
    """
    from casos import riesgo_por_status
    old_n = str(old_status or "").lower()
    new_n = str(new_status or "").lower()
    if old_n == new_n:
        return ""
    sql = ""
    if "complet" in new_n:
        sql += (", fecha_completed = UTC_TIMESTAMP(), llamada_cliente = 'Pendiente'"
                ", caso_vencido_at = IF(caso_estado = 'vencido', NULL, caso_vencido_at)"
                ", caso_estado = IF(caso_estado IS NULL OR caso_estado = 'vencido', 'pendiente', caso_estado)")
    elif "cancel" in new_n:
        sql += ", llamada_cliente = 'Pendiente'"
    r = riesgo_por_status(new_n)
    if r:  # valor fijo de una lista cerrada: seguro en el SQL
        sql += (f", riesgo_cx_at = IF(COALESCE(riesgo_cx_manual,0) = 0 AND COALESCE(riesgo_cx,'') <> '{r}', UTC_TIMESTAMP(), riesgo_cx_at)"
                f", caso_estado = IF(COALESCE(riesgo_cx_manual,0) = 0 AND caso_estado IS NULL, 'pendiente', caso_estado)"
                f", riesgo_cx = IF(COALESCE(riesgo_cx_manual,0) = 0, '{r}', riesgo_cx)")
    return sql


@router.put("/api/leads/{lead_id}/status")
async def update_lead_status(
    lead_id: str,
    body: UpdateStatusBody,
    user: dict = Depends(current_user),
):
    """Cambia el status normal. Desde el 28-10-2026 es solo informativo: se guarda y queda en
    el historial, sin efectos (ni llamadas, ni Riesgo CX, ni avisos). Lo que mueve el CRM es el
    status de comisión (estado_comision.py)."""
    if not (_is_admin_or_bo(user) or _is_supervisor(user)):
        raise HTTPException(403, "No autorizado")
    if not rbac.tiene(user, "ventas.cambiar_status"):
        raise HTTPException(403, _BO_NO_STATUS)
    if not body.status:
        raise HTTPException(400, "status requerido")
    mysql_id, mongo_id = _find_id(lead_id)
    async with AsyncSessionLocal() as s:
        # Pasar a Repro saca la venta de los conteos si su comisión seguía en PENDING.
        extra = (", " + SQL_REPRO_SI_PENDIENTE) if grupo_comision(body.status) == "repro" else ""
        if mysql_id:
            r = await s.execute(text(f"UPDATE leads SET status = :st{extra} WHERE id = :id"),
                                {"st": body.status, "id": mysql_id})
        else:
            r = await s.execute(text(f"UPDATE leads SET status = :st{extra} WHERE mongo_id = :mid"),
                                {"st": body.status, "mid": mongo_id})
        await s.commit()
        if r.rowcount == 0:
            raise HTTPException(404, "Lead no encontrado")
        cr = await s.execute(text("SELECT nombre_cliente FROM leads WHERE id = :id OR mongo_id = :mid LIMIT 1"),
                             {"id": mysql_id or 0, "mid": mongo_id or ""})
        cn = (cr.first() or [None])[0] or "Sin nombre"

    asyncio.create_task(_log_activity(
        "Cambio de estado", cn,
        f"Estado cambiado a: {body.status}",
        user
    ))
    await _notify("residencial", "status")
    return {"success": True, "message": "Status actualizado", "data": {"id": lead_id, "status": body.status}}


class UpdateStatusComisionBody(BaseModel):
    status_comision: str


@router.put("/api/leads/{lead_id}/status-comision")
async def update_lead_status_comision(
    lead_id: str,
    body: UpdateStatusComisionBody,
    user: dict = Depends(current_user),
):
    """Cambia el status de comisión: el status que mueve el CRM (estado_comision.py).

    Solo valores de la lista. Si cambia de grupo dispara lo que antes hacía el status normal:
    llamada de verificación, fecha_completed y Riesgo CX automático del semáforo, más el aviso
    al agente y a su supervisor."""
    if not (_is_admin_or_bo(user) or _is_supervisor(user)):
        raise HTTPException(403, "No autorizado")
    nuevo = normalizar_comision(body.status_comision)
    if not nuevo:
        raise HTTPException(400, "Status de comisión no válido")
    mysql_id, mongo_id = _find_id(lead_id)
    async with AsyncSessionLocal() as s:
        pr = await s.execute(text(
            "SELECT status_comision, nombre_cliente, agente, agente_nombre, created_by, supervisor "
            "FROM leads WHERE id = :id OR mongo_id = :mid LIMIT 1"),
            {"id": mysql_id or 0, "mid": mongo_id or ""})
        _row = dict(pr.mappings().first() or {})
        if not _row:
            raise HTTPException(404, "Lead no encontrado")
        previo = _row.get("status_comision") or ""
        extra = _llamada_sets_on_status_change(grupo_comision(previo), grupo_comision(nuevo))
        if mysql_id:
            r = await s.execute(text(f"UPDATE leads SET status_comision = :sc{extra} WHERE id = :id"),
                                {"sc": nuevo, "id": mysql_id})
        else:
            r = await s.execute(text(f"UPDATE leads SET status_comision = :sc{extra} WHERE mongo_id = :mid"),
                                {"sc": nuevo, "mid": mongo_id})
        await s.commit()
        if r.rowcount == 0:
            raise HTTPException(404, "Lead no encontrado")
    cn = _row.get("nombre_cliente") or "Sin nombre"

    if previo != nuevo:
        from notifications import record_status_change
        asyncio.create_task(record_status_change(
            seccion="residencial", cliente=cn,
            old_status=previo, new_status=nuevo,
            actor=user.get("name") or user.get("username", ""),
            target_agente=_row.get("agente_nombre") or _row.get("agente") or _row.get("created_by") or "",
            target_supervisor=_row.get("supervisor") or "",
        ))
    # Registro para Productividad B.O (Back Office trabaja sobre este status)
    asyncio.create_task(_log_activity(
        "Cambio de estado comisión", cn,
        f"Estado → {nuevo}",
        user
    ))
    await _notify("residencial", "status")
    return {"success": True, "message": "Status de comisión actualizado",
            "data": {"id": lead_id, "status_comision": nuevo}}


class UpdateLeadBody(BaseModel):
    model_config = {"extra": "allow"}

    nombre_cliente:     Optional[str] = None
    telefono_principal: Optional[str] = None
    telefono:           Optional[str] = None
    telefono_alterno:   Optional[str] = None
    numero_cuenta:      Optional[str] = None
    direccion:          Optional[str] = None
    zip_code:           Optional[str] = None
    autopago:           Optional[str] = None
    riesgo:             Optional[str] = None
    tipo_servicio:      Optional[str] = None
    sistema:            Optional[str] = None
    mercado:            Optional[str] = None
    servicios:          Optional[Any] = None
    dia_venta:          Optional[str] = None
    dia_instalacion:    Optional[str] = None
    puntaje:            Optional[Any] = None
    status:             Optional[str] = None
    supervisor:         Optional[str] = None
    agente:             Optional[str] = None
    agenteNombre:       Optional[str] = None
    motivo_llamada:     Optional[str] = None
    nota:               Optional[str] = None
    notas:              Optional[Any] = None
    imagen_url:         Optional[ImagenUrl] = None
    was_reserva:        Optional[bool] = None


_LEAD_COL_MAP = {
    "nombre_cliente":     "nombre_cliente",
    "telefono_principal": "telefono_principal",
    "telefono":           "telefono",
    "telefono_alterno":   "telefono_alterno",
    "numero_cuenta":      "numero_cuenta",
    "direccion":          "direccion",
    "zip_code":           "zip_code",
    "tipo_servicio":      "tipo_servicio",
    "mercado":            "mercado",
    "status":             "status",
    "supervisor":         "supervisor",
    "agente":             "agente",
    "agenteNombre":       "agente_nombre",
    "motivo_llamada":     "motivo_llamada",
    "nota":               "nota",
    "imagen_url":         "imagen_url",
    "was_reserva":        "was_reserva",
    "sistema":            "sistema",
    "riesgo":             "riesgo",
}


@router.put("/api/leads/{lead_id}")
async def update_lead(
    lead_id: str,
    body: UpdateLeadBody,
    user: dict = Depends(current_user),
):
    if not (_is_admin_or_bo(user) or _is_supervisor(user) or _is_agent(user)):
        raise HTTPException(403, "No autorizado")
    data = body.model_dump(exclude_none=True)
    # No sobreescribir con strings vacíos — solo procesar campos con valor real
    data = {k: v for k, v in data.items() if v != "" and v is not None}
    # Agente: puede corregir los datos del cliente de SUS leads, pero no el status, el
    # puntaje ni a quién/qué equipo se atribuye la venta (eso decide comisiones y ranking).
    if _is_agent(user):
        for k in ("status", "puntaje", "agente", "agenteNombre", "supervisor", "riesgo", "was_reserva"):
            data.pop(k, None)
        if not data:
            raise HTTPException(403, "No puedes cambiar esos datos de la venta")
    # Backoffice: el status que mande se descarta (el resto de campos sí se guarda).
    if not rbac.tiene(user, "ventas.cambiar_status") and "status" in data:
        data.pop("status")
        if not data:
            raise HTTPException(403, _BO_NO_STATUS)
    if not data:
        raise HTTPException(400, "Sin campos para actualizar")

    sets = []
    params: dict = {"now": _utcnow(), "by": user.get("username", "system")}

    for field, col in _LEAD_COL_MAP.items():
        if field in data:
            sets.append(f"{col} = :{field}")
            params[field] = data[field]
    # Pasar a Repro saca la venta de los conteos si su comisión seguía en PENDING.
    if "status" in data and grupo_comision(data.get("status")) == "repro":
        sets.append(SQL_REPRO_SI_PENDIENTE)

    # Special handling
    if "autopago" in data:
        v = str(data["autopago"] or "").lower().strip()
        if v in ("si", "sí", "yes", "true", "1"):
            sets.append("autopago = :autopago_val")
            params["autopago_val"] = 1
        elif v in ("no", "false", "0"):
            sets.append("autopago = :autopago_val")
            params["autopago_val"] = 0
    if "servicios" in data:
        v = data["servicios"]
        sets.append("servicios = :servicios_json")
        params["servicios_json"] = json.dumps(v) if isinstance(v, list) else json.dumps([v]) if v else "[]"
    if "dia_venta" in data:
        sets.append("dia_venta = :dv_parsed")
        params["dv_parsed"] = _parse_date_str(data["dia_venta"])
    if "dia_instalacion" in data:
        sets.append("dia_instalacion = :di_parsed")
        params["di_parsed"] = _parse_date_str(data["dia_instalacion"])
    if "puntaje" in data:
        try: params["puntaje_val"] = float(data["puntaje"])
        except (ValueError, TypeError): params["puntaje_val"] = 0.0
        sets.append("puntaje = :puntaje_val")
    if "notas" in data:
        v = data["notas"]
        sets.append("notas = :notas_json")
        params["notas_json"] = json.dumps(v, ensure_ascii=False) if isinstance(v, (list, dict)) else (v or "[]")

    if not sets:
        raise HTTPException(400, "Sin campos válidos para actualizar")

    sets.append("updated_at = :now")
    sets.append("updated_by = :by")

    mysql_id, mongo_id = _find_id(lead_id)
    if mysql_id:
        params["id"] = mysql_id
        where = "id = :id"
    else:
        params["mid"] = mongo_id
        where = "mongo_id = :mid"

    async with AsyncSessionLocal() as s:
        # Puntaje: si cambió servicio/riesgo/tipo, se RECALCULA en el backend (tabla productos).
        if any(k in data for k in ("servicios", "riesgo", "tipo_servicio")):
            _svc = data.get("servicios")
            if isinstance(_svc, list):
                _svc = _svc[0] if _svc else ""
            _sc = await score_for(s, str(_svc or ""), data.get("riesgo", ""), data.get("tipo_servicio", ""))
            if _sc > 0:
                params["puntaje_val"] = _sc
                if "puntaje = :puntaje_val" not in sets:
                    sets.append("puntaje = :puntaje_val")
        # Control de acceso: un agente solo puede modificar SUS propios leads (lo que ve = lo que
        # puede editar). admin/backoffice/supervisor mantienen el alcance amplio del listado.
        if _is_agent(user):
            uname = user.get("username", "")
            own = await s.execute(text(
                "SELECT 1 FROM leads WHERE (id = :id OR mongo_id = :mid) "
                "AND (agente = :u OR agente_nombre = :u OR created_by = :u) LIMIT 1"
            ), {"id": mysql_id or 0, "mid": mongo_id or "", "u": uname})
            if own.first() is None:
                raise HTTPException(403, "No autorizado para modificar este lead")
        # `status` se guarda sin efectos: lo que dispara llamadas, Riesgo CX y avisos es el
        # status de comisión (PUT /status-comision).
        r = await s.execute(text(f"UPDATE leads SET {', '.join(sets)} WHERE {where}"), params)
        await s.commit()
        if r.rowcount == 0:
            raise HTTPException(404, "Lead no encontrado")
        cr = await s.execute(text("SELECT nombre_cliente FROM leads WHERE id = :id OR mongo_id = :mid LIMIT 1"),
                             {"id": mysql_id or 0, "mid": mongo_id or ""})
        cn = (cr.first() or [None])[0] or "Sin nombre"

    # Determinar tipo de actividad según campos modificados
    if "dia_venta" in data and data.get("dia_venta"):
        act_type = "Venta ingresada"
        act_desc = f"Venta registrada para {cn}"
    elif "status" in data:
        act_type = "Cambio de estado"
        act_desc = f"Estado → {data['status']}"
    else:
        act_type = "Lead actualizado"
        act_desc = f"Campos actualizados: {', '.join(data.keys())}"

    asyncio.create_task(_log_activity(act_type, cn, act_desc, user))
    await _notify("residencial", "update")
    return {"success": True, "message": "Lead actualizado"}


@router.delete("/api/leads/{lead_id}")
async def delete_lead(lead_id: str, user: dict = Depends(current_user)):
    if not _is_admin_or_bo(user):
        raise HTTPException(403, "No autorizado")
    mysql_id, mongo_id = _find_id(lead_id)
    async with AsyncSessionLocal() as s:
        if mysql_id:
            r = await s.execute(text("DELETE FROM leads WHERE id = :id"), {"id": mysql_id})
        else:
            r = await s.execute(text("DELETE FROM leads WHERE mongo_id = :mid"), {"mid": mongo_id})
        await s.commit()
        if r.rowcount == 0:
            raise HTTPException(404, "Lead no encontrado")
    await _notify("residencial", "delete")
    return {"success": True, "message": "Lead eliminado"}


# ── DEBUG ──────────────────────────────────────────────────────────
@router.get("/api/debug/search-lead/{lead_id}")
async def debug_search_lead(lead_id: str, user: dict = Depends(current_user)):
    # Endpoint de depuración: deshabilitado en producción y restringido a admin/backoffice.
    # Evita el IDOR de lectura (un agente no debe consultar leads ajenos por aquí).
    if os.getenv("NODE_ENV") == "production":
        raise HTTPException(404, "Not found")
    if not _is_admin_or_bo(user):
        raise HTTPException(403, "No autorizado")
    mysql_id, mongo_id = _find_id(lead_id)
    async with AsyncSessionLocal() as s:
        if mysql_id:
            r = await s.execute(text("SELECT * FROM leads WHERE id = :id LIMIT 1"), {"id": mysql_id})
        else:
            r = await s.execute(text("SELECT * FROM leads WHERE mongo_id = :mid LIMIT 1"), {"mid": mongo_id})
        row = r.mappings().first()
    if row:
        d = dict(row)
        return {"success": True, "found": True, "collection": "leads",
                "document": {"_id": str(d["id"]), "nombre_cliente": d.get("nombre_cliente"),
                             "status": d.get("status"), "agente": d.get("agente")}}
    return {"success": False, "found": False, "message": "Lead no encontrado", "id": lead_id}


# ── LINEAS-TEAM (duplicate routes from lineas.py for compatibility) ─
@router.get("/api/lineas-team")
async def get_lineas_team(
    month:      Optional[str] = Query(None),
    status:     Optional[str] = Query(None),
    supervisor: Optional[str] = Query(None),
    user: dict = Depends(current_user),
):
    role     = str(user.get("role", "")).lower()
    username = user.get("username", "")
    is_admin_bo  = any(r in role for r in ["admin", "backoffice"])
    is_supervisor = "supervisor" in role

    where = ["1=1"]
    params: dict = {}
    if not is_admin_bo and not is_supervisor:
        display = username.replace(".", " ").replace("_", " ").upper()
        where.append("(agente = :u OR agente_nombre = :u OR agente = :d OR agente_nombre = :d)")
        params["u"] = username
        params["d"] = display

    if status:
        where.append("LOWER(status) = :st")
        params["st"] = status.lower()

    async with AsyncSessionLocal() as s:
        r = await s.execute(text(f"""
            SELECT *, collection_name AS _collection
            FROM lineas_clientes WHERE {' AND '.join(where)}
            ORDER BY created_at DESC LIMIT 2000
        """), params)
        leads = []
        for row in r.mappings().all():
            d = descifrar_fila(dict(row))
            d.pop("pin_seguridad", None)  # el PIN solo por /api/lineas-team/{id}/pin
            d["_id"] = str(d.get("id", ""))
            for col in ("servicios", "telefonos", "lineas_status", "lines_data"):
                v = d.get(col)
                if isinstance(v, str):
                    try: d[col] = json.loads(v)
                    except (ValueError, TypeError): d[col] = None
            if d.get("dia_venta"): d["dia_venta"] = str(d["dia_venta"])
            leads.append(d)

    return {"success": True, "data": leads, "count": len(leads)}


class LineasTeamStatusBody(BaseModel):
    id: str
    status: str
    collectionName: Optional[str] = None


@router.put("/api/lineas-team/status")
async def update_lineas_team_status(body: LineasTeamStatusBody, user: dict = Depends(current_user)):
    if not body.id or not body.status:
        raise HTTPException(400, "id y status requeridos")
    mysql_id, mongo_id = _find_id(body.id)
    async with AsyncSessionLocal() as s:
        if mysql_id:
            r = await s.execute(text(
                "UPDATE lineas_clientes SET status = :st, updated_at = :now WHERE id = :id"
            ), {"st": body.status, "now": _utcnow(), "id": mysql_id})
        else:
            r = await s.execute(text(
                "UPDATE lineas_clientes SET status = :st, updated_at = :now WHERE mongo_id = :mid"
            ), {"st": body.status, "now": _utcnow(), "mid": mongo_id})
        await s.commit()
        if r.rowcount == 0:
            raise HTTPException(404, "Registro no encontrado")
    await _notify("lineas", "status")
    return {"success": True, "message": "Status actualizado"}


class LineasLineStatusBody(BaseModel):
    id: str
    lineIndex: int
    lineStatus: str
    collectionName: Optional[str] = None


@router.put("/api/lineas-team/line-status")
async def update_lineas_team_line_status(body: LineasLineStatusBody, user: dict = Depends(current_user)):
    if not body.id:
        raise HTTPException(400, "id requerido")
    mysql_id, mongo_id = _find_id(body.id)
    new_status = body.lineStatus.upper()
    idx = int(body.lineIndex)
    async with AsyncSessionLocal() as s:
        if mysql_id:
            r = await s.execute(text(
                "UPDATE lineas_clientes SET "
                "lineas_status = JSON_SET(COALESCE(lineas_status,'{}'), CONCAT('$.\"', :idx, '\"'), :st), "
                "lines_data = JSON_SET(COALESCE(lines_data,'[]'), CONCAT('$[', :idx, '].estado'), :st), "
                "updated_at = :now WHERE id = :id"
            ), {"idx": str(idx), "st": new_status, "now": _utcnow(), "id": mysql_id})
        else:
            r = await s.execute(text(
                "UPDATE lineas_clientes SET "
                "lineas_status = JSON_SET(COALESCE(lineas_status,'{}'), CONCAT('$.\"', :idx, '\"'), :st), "
                "lines_data = JSON_SET(COALESCE(lines_data,'[]'), CONCAT('$[', :idx, '].estado'), :st), "
                "updated_at = :now WHERE mongo_id = :mid"
            ), {"idx": str(idx), "st": new_status, "now": _utcnow(), "mid": mongo_id})
        await s.commit()
        if r.rowcount == 0:
            raise HTTPException(404, "Registro no encontrado")
    await _notify("lineas", "line-status")
    return {"success": True, "message": "Estado de línea actualizado"}


@router.get("/api/lineas-team/collections")
async def get_lineas_team_collections(user: dict = Depends(current_user)):
    async with AsyncSessionLocal() as s:
        r = await s.execute(text(
            "SELECT DISTINCT collection_name FROM lineas_clientes WHERE collection_name IS NOT NULL"
        ))
        cols = [row["collection_name"] for row in r.mappings().all()]
    return {"success": True, "collections": cols}


# ── POST /api/crm_agente ────────────────────────────────────────────
@router.post("/api/crm_agente")
async def crm_agente(raw_request: Request, user: dict = Depends(current_user)):
    # Crea una venta a nombre de CUALQUIER agente: solo administración y back office.
    # (Ninguna pantalla lo usa hoy; antes cualquier usuario podía atribuir ventas a otros.)
    if not _is_admin_or_bo(user):
        raise HTTPException(403, "No autorizado")
    try:
        request_data = await raw_request.json()
    except Exception:
        request_data = {}

    target_agent = str(
        request_data.get("agenteAsignado") or request_data.get("agente") or ""
    ).replace("_", " ").strip()
    if not target_agent:
        raise HTTPException(400, "Se requiere agente o agenteAsignado")

    # Find agent in users table
    async with AsyncSessionLocal() as s:
        r = await s.execute(text("""
            SELECT username, supervisor FROM users
            WHERE LOWER(username) = LOWER(:ag) OR LOWER(name) = LOWER(:ag)
            LIMIT 1
        """), {"ag": target_agent})
        agent_row = r.mappings().first()

    if not agent_row:
        raise HTTPException(404, "Agente no encontrado en el sistema")

    agent_username  = agent_row["username"]
    agent_supervisor = agent_row.get("supervisor") or ""
    col_name = f"costumers_{agent_username.replace('.','_').replace(' ','_')}"
    now = _utcnow()
    _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
    servicios = request_data.get("servicios")

    async with AsyncSessionLocal() as s:
        r = await s.execute(text("""
            INSERT INTO leads
              (nombre_cliente, telefono_principal, status, status_comision, agente, agente_nombre,
               servicios, mercado, supervisor, source_collection, created_by, created_at, updated_at)
            VALUES
              (:nc, :tp, :st, :sc, :ag, :agn, :srv, :mer, :sup, :src, :by, :now, :now)
        """), {
            "nc":  request_data.get("nombre_cliente", ""),
            "tp":  request_data.get("telefono_principal", ""),
            "st":  request_data.get("status", "pending"),
            "sc":  comision_inicial_para(request_data.get("status", "pending")),
            "ag":  agent_username,
            "agn": agent_username,
            "srv": json.dumps(servicios) if isinstance(servicios, list) else json.dumps([servicios] if servicios else []),
            "mer": request_data.get("mercado", ""),
            "sup": agent_supervisor,
            "src": col_name,
            "by":  user.get("username"),
            "now": now,
        })
        await s.commit()
        new_id = r.lastrowid

    await _notify("residencial", "create")
    return {"success": True, "message": f"Lead guardado en {col_name}",
            "id": str(new_id), "collection": col_name}
