from fastapi import APIRouter, Depends, Query
from database_mysql import AsyncSessionLocal
from sqlalchemy import text
from deps import current_user
from permissions import resolve_market_restriction
from datetime import datetime, timezone
from typing import Optional
import unicodedata, re, time, json
from tiempo_sv import ahora_sv
import logging
log = logging.getLogger(__name__)


def _utcnow() -> datetime:
    """UTC naive (reemplazo de datetime.utcnow() deprecado en Python 3.12+)."""
    return datetime.now(timezone.utc).replace(tzinfo=None)
router = APIRouter(prefix="/api/ranking", tags=["Ranking"])

_cache: dict = {}
_CACHE_TTL = 120
_CACHE_TTL_CERRADO = 900   # meses ya cerrados: no cambian, se guardan 15 min


def _normalize_key(v: str) -> str:
    if not v:
        return ""
    n = unicodedata.normalize("NFKD", str(v)).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-zA-Z0-9]", "", n).lower()


def _humanize_name(v: str) -> str:
    if not v or " " in v:
        return v
    return re.sub(r"([a-z])([A-Z])", r"\1 \2", v).strip() or v


def _sanitize_avatar(v: str) -> str:
    if not v:
        return ""
    v = str(v).strip()
    if v.startswith("data:image/") or re.match(r"^https?://", v):
        return v
    if v.startswith("//"):
        return f"https:{v}"
    if v.startswith("/"):
        return v
    if v.lower().startswith("uploads/"):
        return f"/{v}"
    return ""


def _norm_strip(s: str) -> str:
    return re.sub(r"[ ._]", "", str(s or "")).lower()


@router.get("")
async def get_ranking(
    fechaInicio: Optional[str] = Query(None),
    fechaFin:    Optional[str] = Query(None),
    month:       Optional[str] = Query(None),
    year:        Optional[str] = Query(None),
    statuses:    Optional[str] = Query(None),
    agente:      Optional[str] = Query(None),
    mercado:     Optional[str] = Query(None),
    servicio:    Optional[str] = Query(None),
    limit:       Optional[int] = Query(None),
    debug:       Optional[str] = Query(None),
    hasta:       Optional[str] = Query(None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    user: dict = Depends(current_user),
):
    return await _get_ranking_core(
        fechaInicio=fechaInicio, fechaFin=fechaFin, month=month, year=year,
        statuses=statuses, agente=agente, mercado=mercado, servicio=servicio,
        limit=limit, debug=debug, user=user, hasta=hasta,
    )


def _status_venta(valor: str) -> str:
    """Agrupa leads.status (status de la venta) como la lista de clientes (costumer-main.js)."""
    s = (valor or "").strip().lower()
    if s == "pending_rp":
        return "reprog_pend"
    if not s or "pend" in s:
        return "pending"
    if "reser" in s:
        return "reserva"
    if "cancel" in s:
        return "cancelled"
    if "hold" in s:
        return "hold"
    if "reasign" in s:
        return "reasignada"
    if "resched" in s or "reagend" in s or "repro" in s:
        return "repro"
    if "oficina" in s:
        return "oficina"
    if s in ("active", "activo", "activa") or "complet" in s or "cerrad" in s:
        return "active"
    return "otros"


async def _get_ranking_core(
    fechaInicio=None, fechaFin=None, month=None, year=None, statuses=None,
    agente=None, mercado=None, servicio=None, limit=None, debug=None, user=None,
    hasta=None,
):
    """Lógica de GET /api/ranking como función plana (sin defaults de FastAPI Query()),
    para poder llamarla en proceso desde otros lugares (ej. tools de la IA) reutilizando
    el mismo filtrado por permisos (resolve_market_restriction)."""
    _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador

    # Permiso 'market:restrict_view' (por equipo o usuario): si aplica, ignora el
    # mercado pedido por query y fuerza el asignado — el cliente no puede sortearlo.
    mercado_restrict = await resolve_market_restriction(user)
    if mercado_restrict:
        mercado = mercado_restrict

    allowed_statuses = None
    if statuses:
        parsed = [s.strip().upper() for s in statuses.split(",") if s.strip()]
        if parsed:
            allowed_statuses = parsed

    if fechaInicio and fechaFin:
        start_date = fechaInicio
        end_date   = fechaFin
    else:
        if month and re.match(r"^\d{4}-\d{2}$", month):
            yr, mo = map(int, month.split("-"))
        elif month and year and re.match(r"^\d{4}$", year or ""):
            yr, mo = int(year), int(month)
        else:
            yr, mo = _sv.year, _sv.month
        start_date = f"{yr}-{mo:02d}-01"
        end_date   = _sv.strftime("%Y-%m-%d")

    hard_limit = min(int(limit) if limit else 100, 500)

    cache_key = f"{start_date}|{end_date}|{statuses}|{agente}|{mercado}|{servicio}|{hard_limit}|{hasta}"
    cached = _cache.get(cache_key)
    ttl = _CACHE_TTL_CERRADO if start_date[:7] < f"{_sv.year}-{_sv.month:02d}" else _CACHE_TTL
    if cached and time.time() - cached["ts"] < ttl and debug != "1":
        return cached["response"]

    # ── SQL query ──────────────────────────────────────────────────
    # Calcular fecha exclusiva del mes siguiente para capturar todas las horas del último día
    from datetime import date as _date
    _s_date = _date.fromisoformat(start_date)
    _nm = _s_date.month + 1 if _s_date.month < 12 else 1
    _ny = _s_date.year if _s_date.month < 12 else _s_date.year + 1
    end_excl = f"{_ny}-{_nm:02d}-01"
    # `hasta` (opcional, YYYY-MM-DD): corta el mes en ese día inclusive. Sirve para comparar
    # «del 1 al día N» contra el mismo tramo del mes anterior (página Ranking de Ventas).
    if hasta:
        from datetime import timedelta as _td
        _h = (_date.fromisoformat(hasta) + _td(days=1)).isoformat()
        if start_date < _h < end_excl:
            end_excl = _h

    params: dict = {
        "s": start_date, "e": end_date, "lim": hard_limit, "end_excl": end_excl,
        "s_ym": start_date[:7], "e_ym": end_excl[:7],
    }

    where = [
        # Ventas del mes por DÍA DE VENTA (regla del CRM, 24-nov-2026: solo la lista de clientes
        # y Comisiones van por instalación). Antes se sumaban también las colchón (instaladas
        # este mes, vendidas antes); ahora «colchon» sale siempre en 0.
        "(dia_venta >= :s AND dia_venta < :end_excl)",
        "(agente_nombre IS NOT NULL AND agente_nombre != '') OR (agente IS NOT NULL AND agente != '')",
        "excluir_de_reporte = FALSE OR excluir_de_reporte IS NULL",
    ]
    # Filtro por status de comisión (grupo): solo el ranking; el conteo «porStatus» no lo lleva.
    cond_comision = """UPPER(TRIM(COALESCE(status_grupo,''))) IN (
            'PENDING','PENDIENTE','PENDIENTES',
            'COMPLETED','ACTIVE','COMPLETADO','ACTIVO','ACTIVA','VENDIDO','CERRADO','CERRADA','VENTA CERRADA',
            'RESERVA'
        )"""

    if agente:
        where.append("(LOWER(agente_nombre) LIKE :ag OR LOWER(agente) LIKE :ag)")
        params["ag"] = f"%{agente.lower()}%"

    if mercado:
        where.append("UPPER(TRIM(COALESCE(mercado,''))) = :mercado")
        params["mercado"] = mercado.strip().upper()

    if servicio:
        # Busca en tipo_servicio o dentro del campo servicios (JSON array guardado como texto)
        where.append("(UPPER(COALESCE(tipo_servicio,'')) LIKE :svc OR UPPER(COALESCE(servicios,'')) LIKE :svc)")
        params["svc"] = f"%{servicio.strip().upper()}%"

    where_status_sql = " AND ".join(f"({w})" for w in where)   # sin el filtro de comisión
    where_sql = " AND ".join(f"({w})" for w in where + [cond_comision])

    try:
        async with AsyncSessionLocal() as s:
            r = await s.execute(text(f"""
                SELECT
                    agente                                          AS agente_key,
                    COALESCE(agente_nombre, agente)                AS agente_fuente,
                    UPPER(TRIM(COALESCE(status_grupo, '')))              AS status_u,
                    COALESCE(puntaje, 0)                           AS puntaje,
                    UPPER(TRIM(COALESCE(mercado, '')))             AS mercado_u,
                    dia_venta, dia_instalacion,
                    numero_cuenta, telefono_principal, nombre_cliente
                FROM leads
                WHERE {where_sql}
                ORDER BY dia_venta DESC, created_at DESC
            """), params)
            rows = r.mappings().all()
            # «Estado de las ventas» (página Ranking de Ventas): ventas del mes por el STATUS de
            # la venta (leads.status), no por el de comisión. Mismo mes, agentes y mercado.
            # Va también por mercado para «Distribución por mercado» (una fila por status).
            r2 = await s.execute(text(f"""
                SELECT LOWER(TRIM(COALESCE(status, ''))) AS st,
                       UPPER(TRIM(COALESCE(mercado, ''))) AS mk, COUNT(*) AS n,
                       COALESCE(SUM(COALESCE(puntaje, 0)), 0) AS p
                FROM leads
                WHERE {where_status_sql}
                GROUP BY LOWER(TRIM(COALESCE(status, ''))), UPPER(TRIM(COALESCE(mercado, '')))
            """), params)
            # Ranking de Activaciones: ventas con status de la venta «Active» (mismo grupo que
            # «Estado de las ventas»: active/completed/cerrada) y sus puntos, por agente.
            r3 = await s.execute(text(f"""
                SELECT agente AS agente_key, COALESCE(agente_nombre, agente) AS agente_fuente,
                       LOWER(TRIM(COALESCE(status, ''))) AS st,
                       COUNT(*) AS n, COALESCE(SUM(COALESCE(puntaje, 0)), 0) AS p
                FROM leads
                WHERE {where_status_sql}
                GROUP BY agente, COALESCE(agente_nombre, agente), LOWER(TRIM(COALESCE(status, '')))
            """), params)
            filas_active = [f for f in r3.mappings().all() if _status_venta(f["st"]) == "active"]
            por_status: dict = {}
            por_status_mercado: dict = {}   # {status: {"ICON": n, "BAMO": n, "OTRO": n}}
            # Lo mismo sumando el puntaje (vista Ranking de Activaciones)
            por_status_puntos: dict = {}
            por_status_mercado_puntos: dict = {}
            for st, mk, n, p in r2.all():
                k = _status_venta(st)
                n = int(n or 0)
                p = float(p or 0)
                por_status[k] = por_status.get(k, 0) + n
                por_status_puntos[k] = por_status_puntos.get(k, 0) + p
                mk = mk if mk in ("ICON", "BAMO") else "OTRO"
                fila = por_status_mercado.setdefault(k, {})
                fila[mk] = fila.get(mk, 0) + n
                fila_p = por_status_mercado_puntos.setdefault(k, {})
                fila_p[mk] = fila_p.get(mk, 0) + p
    except Exception as exc:
        import logging
        logging.getLogger("ranking").error("query error: %s", exc)
        rows = []
        por_status = {}
        por_status_mercado = {}
        por_status_puntos = {}
        por_status_mercado_puntos = {}
        filas_active = []

    # ── Aggregate in Python ────────────────────────────────────────
    # Agrupa por agente (username), separa ventas normales de colchón
    s_ym = start_date[:7]   # e.g. "2026-06"

    agg: dict = {}
    por_mercado: dict = {}   # ventas del mes (sin colchón ni canceladas) por mercado
    for row in rows:
        agente_key  = str(row["agente_key"] or "")
        agente_raw  = str(row["agente_fuente"] or agente_key)
        status_u    = str(row["status_u"] or "")
        puntaje_val = float(row["puntaje"] or 0)
        is_cancel   = "CANCEL" in status_u

        dv   = str(row["dia_venta"] or "")[:7]
        dinst = str(row["dia_instalacion"] or "")[:7]
        # Lead colchón: dia_instalacion en el mes Y dia_venta en mes anterior
        is_colchon = bool(dinst and dinst == s_ym and (not dv or dv < s_ym))
        # Lead completed/active para "activas"
        is_active_status = any(t in status_u for t in ("COMPLET", "ACTIV", "VENDIDO", "CERRADO"))

        # Usar agente (username) como clave de agrupación
        key = _norm_strip(agente_key) if agente_key else _norm_strip(agente_raw)
        if not key:
            continue

        # Optional: filter by allowed statuses
        if allowed_statuses:
            status_norm = (
                "CANCEL"    if "CANCEL"   in status_u else
                "COMPLETED" if "COMPLET"  in status_u else
                "ACTIVE"    if "ACTIVE"   in status_u else
                "PENDING"   if ("PENDIENT" in status_u or "PENDING" in status_u) else
                status_u
            )
            if status_norm not in allowed_statuses:
                continue

        if key not in agg:
            agg[key] = {
                "nombreOriginal": agente_raw,
                "nombreNormalizado": key,
                "agente_username": agente_key,
                "ventas": 0,
                "colchon": 0,
                "activas": 0,
                "sumPuntaje": 0.0,
                "sumPuntajeVentas": 0.0,
                "sumPuntajeColchon": 0.0,
                "ventasActive": 0,
                "puntosActive": 0.0,
                "sigs": set(),
            }
        entry = agg[key]
        if is_colchon:
            entry["colchon"] += 1
            entry["sumPuntaje"] += puntaje_val
            entry["sumPuntajeColchon"] += puntaje_val
            if is_active_status:
                entry["activas"] += 1
        elif not is_cancel:
            m_u = str(row["mercado_u"] or "") or "OTRO"
            por_mercado[m_u] = por_mercado.get(m_u, 0) + 1
            entry["ventas"] += 1
            entry["sumPuntaje"] += puntaje_val
            entry["sumPuntajeVentas"] += puntaje_val
            if is_active_status:
                entry["activas"] += 1
        # Preferir nombre de display más largo
        if len(agente_raw) > len(entry["nombreOriginal"]):
            entry["nombreOriginal"] = agente_raw

    # Ventas con status «Active» por agente (Ranking de Activaciones). Solo a los agentes que
    # ya están en el ranking: así la vista de ventas no cambia.
    for f in filas_active:
        ak = str(f["agente_key"] or "")
        key = _norm_strip(ak) if ak else _norm_strip(str(f["agente_fuente"] or ""))
        if key in agg:
            agg[key]["ventasActive"] += int(f["n"] or 0)
            agg[key]["puntosActive"] += float(f["p"] or 0)

    # ── Enrich with user data ──────────────────────────────────────
    try:
        async with AsyncSessionLocal() as s:
            r = await s.execute(text("""
                SELECT id, username, name, email, aliases, avatar_url, role,
                       COALESCE(team, supervisor, '') AS team
                FROM users
            """))
            users_rows = r.mappings().all()
    except Exception:
        users_rows = []

    user_map: dict = {}
    for u in users_rows:
        aliases = u.get("aliases")
        if isinstance(aliases, str):
            try: aliases = json.loads(aliases)
            except (ValueError, TypeError): aliases = []
        for val in [u.get("username"), u.get("name"), (u.get("email") or "").split("@")[0]]:
            k = _normalize_key(val)
            if k and k not in user_map:
                user_map[k] = dict(u)
        for alias in (aliases or []):
            k = _normalize_key(alias)
            if k and k not in user_map:
                user_map[k] = dict(u)

    def build_avatar(u_doc):
        if not u_doc:
            return {"url": None, "fileId": None, "updatedAt": None}
        raw = u_doc.get("avatar_url") or ""
        url = _sanitize_avatar(str(raw))
        return {"url": url or None, "fileId": None, "updatedAt": None}

    sorted_agg = sorted(agg.values(), key=lambda x: (-x["sumPuntaje"], -x["ventas"]))
    if len(sorted_agg) > hard_limit:
        sorted_agg = sorted_agg[:hard_limit]

    ranking_data = []
    for i, item in enumerate(sorted_agg):
        raw_name   = item["nombreOriginal"]
        norm_key   = item["nombreNormalizado"]
        username   = item.get("agente_username", "")
        candidates = [_normalize_key(username), norm_key, _normalize_key(raw_name)]
        matched_user = next((user_map[c] for c in candidates if c and c in user_map), None)

        avatar_info  = build_avatar(matched_user)
        display_name = (
            (matched_user or {}).get("username")
            or _humanize_name(raw_name)
            or "—"
        )
        ventas         = int(item["ventas"])
        colchon        = int(item["colchon"])
        activas        = int(item["activas"])
        puntos         = float(item["sumPuntaje"])
        puntos_ventas  = float(item["sumPuntajeVentas"])
        puntos_colchon = float(item["sumPuntajeColchon"])
        total          = ventas + colchon

        ranking_data.append({
            "nombre":           display_name,
            "nombreOriginal":   raw_name,
            "nombreLimpio":     _humanize_name(raw_name),
            "nombreNormalizado": norm_key,
            "username":         (matched_user or {}).get("username"),
            "userId":           str(matched_user["id"]) if matched_user else None,
            "team":             str((matched_user or {}).get("team") or ""),
            "avatarUrl":        avatar_info["url"],
            "imageUrl":         avatar_info["url"],
            "ventas":           ventas,
            "colchon":          colchon,
            "activas":          activas,
            "ventasActive":     int(item["ventasActive"]),
            "puntosActive":     round(float(item["puntosActive"]), 2),
            "total":            total,
            "puntos":           puntos,
            "puntos_ventas":    puntos_ventas,
            "puntos_colchon":   puntos_colchon,
            "sumPuntaje":       puntos,
            "avgPuntaje":       puntos / total if total > 0 else 0,
            "promedio":         puntos / total if total > 0 else 0,
            "position":         i + 1,
            "signatures":       None,
        })

    # Ordenar por puntos de ventas normales (sin colchón) — el frontend re-ordena si activa colchón
    ranking_data.sort(key=lambda x: (-x["puntos_ventas"], -x["ventas"], x["nombre"]))
    for i, row in enumerate(ranking_data):
        row["position"] = i + 1

    response = {
        "success": True,
        "message": "Datos de ranking obtenidos",
        "ranking": ranking_data,
        "data":    {"ranking": ranking_data},
        "meta": {
            "count":       len(ranking_data),
            "dateRange":   {"startDate": start_date, "endDate": end_date},
            "collectionUsed": "leads",
            "porStatus":   por_status,
            "porMercado":  por_mercado,
            "porStatusMercado": por_status_mercado,
            "porStatusPuntos": {k: round(v, 2) for k, v in por_status_puntos.items()},
            "porStatusMercadoPuntos": {k: {m: round(v, 2) for m, v in f.items()}
                                       for k, f in por_status_mercado_puntos.items()},
        },
    }
    _cache[cache_key] = {"ts": time.time(), "response": response}
    return response


@router.get("/instalaciones-dia")
async def instalaciones_dia(
    fecha: Optional[str] = Query(None),
    user: dict = Depends(current_user),
):
    """Instalaciones del día: total de leads con dia_instalacion = fecha
    y cuántos ya tienen status activo/completed. Para el KPI 'Activas del Día'."""
    if fecha and re.match(r"^\d{4}-\d{2}-\d{2}$", fecha):
        f = fecha
    else:
        f = ahora_sv().strftime("%Y-%m-%d")

    total = 0
    completadas = 0
    try:
        async with AsyncSessionLocal() as s:
            r = await s.execute(text("""
                SELECT
                    COUNT(*) AS total,
                    COALESCE(SUM(CASE
                        WHEN UPPER(COALESCE(status_grupo,'')) LIKE '%COMPLET%'
                          OR UPPER(COALESCE(status_grupo,'')) LIKE '%ACTIV%'
                          OR UPPER(COALESCE(status_grupo,'')) LIKE '%VENDIDO%'
                          OR UPPER(COALESCE(status_grupo,'')) LIKE '%CERRAD%'
                        THEN 1 ELSE 0 END), 0) AS completadas
                FROM leads
                WHERE LEFT(dia_instalacion, 10) = :f
                  AND (excluir_de_reporte = FALSE OR excluir_de_reporte IS NULL)
            """), {"f": f})
            row = r.mappings().first()
            if row:
                total = int(row["total"] or 0)
                completadas = int(row["completadas"] or 0)
    except Exception as exc:
        import logging
        logging.getLogger("ranking").error("instalaciones-dia query error: %s", exc)

    return {
        "success": True,
        "fecha": f,
        "total": total,
        "completadas": completadas,
        "pendientes": max(total - completadas, 0),
    }


# ── Tablero «Ranking de Ventas» (ranking/ranking.html) en una sola llamada ─────────────
# Antes la página hacía 9 llamadas (mes, mes anterior, ICON, BAMO y 5 meses de las gráficas).
# Reúsa _get_ranking_core (mismos permisos y caché); los meses cerrados quedan 15 min en caché.
META_AGENTE = 17   # puntos por agente (la meta de Comisiones); la usa también la página


def _mes_menos(y: int, m: int, k: int) -> tuple[int, int]:
    t = y * 12 + (m - 1) - k
    return t // 12, t % 12 + 1


@router.get("/tablero")
async def ranking_tablero(
    month: Optional[str] = Query(None, pattern=r"^\d{4}-\d{2}$"),
    user: dict = Depends(current_user),
):
    import asyncio, calendar
    sv = ahora_sv()
    y, m = (map(int, month.split("-")) if month else (sv.year, sv.month))
    en_curso = (y, m) == (sv.year, sv.month)
    ay, am = _mes_menos(y, m, 1)
    hasta = None
    if en_curso:   # mes anterior solo del 1 al mismo día de hoy, para comparar parejo
        hasta = f"{ay}-{am:02d}-{min(sv.day, calendar.monthrange(ay, am)[1]):02d}"

    sem = asyncio.Semaphore(3)   # no más de 3 consultas a la vez contra la base

    async def core(mes: str, hasta_=None):
        async with sem:
            return await _get_ranking_core(month=mes, limit=500, user=user, hasta=hasta_)

    meses = [_mes_menos(y, m, k) for k in range(5, 0, -1)]   # los 5 anteriores, del más viejo
    res = await asyncio.gather(
        core(f"{y}-{m:02d}"),
        core(f"{ay}-{am:02d}", hasta),
        *[core(f"{yy}-{mm:02d}") for yy, mm in meses],
    )
    actual, anterior, previos = res[0], res[1], res[2:]

    def resumen(r: dict) -> dict:
        ag = r.get("ranking") or []
        return {
            "ventas":  sum(int(a.get("ventas") or 0) for a in ag),
            "puntos":  round(sum(float(a.get("puntos") or 0) for a in ag), 2),
            "activas": sum(int(a.get("activas") or 0) for a in ag),
            "ventasActive": sum(int(a.get("ventasActive") or 0) for a in ag),
            "puntosActive": round(sum(float(a.get("puntosActive") or 0) for a in ag), 2),
            "enMeta":  sum(1 for a in ag if float(a.get("puntos") or 0) >= META_AGENTE),
            # Ranking de Activaciones: en meta con los puntos de sus ventas «Active»
            "enMetaActive": sum(1 for a in ag if float(a.get("puntosActive") or 0) >= META_AGENTE),
        }

    serie = [{"month": f"{yy}-{mm:02d}", **resumen(r)} for (yy, mm), r in zip(meses, previos)]
    serie.append({"month": f"{y}-{m:02d}", **resumen(actual), "actual": True, "enCurso": en_curso})
    return {
        "success": True,
        "month": f"{y}-{m:02d}",
        "enCurso": en_curso,
        "hoy": sv.strftime("%Y-%m-%d"),
        "metaAgente": META_AGENTE,
        "actual": actual,
        # Del mes anterior solo lo que usa la página (flechas y comparación de puntos).
        "anterior": [
            {"nombreNormalizado": a.get("nombreNormalizado"), "username": a.get("username"),
             "nombre": a.get("nombre"), "puntos": a.get("puntos"), "ventas": a.get("ventas"),
             # vista Ranking de Activaciones (?vista=activaciones)
             "activas": a.get("activas"), "ventasActive": a.get("ventasActive"),
             "puntosActive": a.get("puntosActive")}
            for a in (anterior.get("ranking") or [])
        ],
        "serie": serie,
    }


@router.get("/init")
async def ranking_init(
    fechaInicio: Optional[str] = Query(None),
    fechaFin:    Optional[str] = Query(None),
    all:         Optional[str] = Query(None),
    limit:       int           = Query(500),
    user: dict = Depends(current_user),
):
    """Endpoint combinado: ranking + media en una sola llamada."""
    # Fechas por defecto: mes actual
    _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
    fi = fechaInicio or f"{_sv.year}-{_sv.month:02d}-01"
    last_day = (datetime(_sv.year, _sv.month % 12 + 1, 1) - __import__('datetime').timedelta(days=1)).day if _sv.month < 12 else 31
    ff = fechaFin or f"{_sv.year}-{_sv.month:02d}-{last_day:02d}"

    # _get_ranking_core y no get_ranking: llamado en proceso, los parámetros que no
    # se pasan a un endpoint valen el objeto Query() de FastAPI, no None, y
    # `mercado.strip()` reventaba con 500 (la página se quedaba sin la media promo).
    ranking_resp = await _get_ranking_core(
        fechaInicio=fi, fechaFin=ff, limit=limit, user=user,
    )

    # Obtener última media de marketing
    media_data = None
    try:
        async with AsyncSessionLocal() as s:
            r = await s.execute(text("""
                SELECT id, filename, original_name, content_type, file_type, file_path, uploaded_at
                FROM note_files
                WHERE file_type IN ('image','video')
                  AND (original_name LIKE '%marketing%' OR file_path LIKE '%marketing%'
                       OR original_name LIKE '%promo%' OR file_path LIKE '%promo%')
                ORDER BY uploaded_at DESC
                LIMIT 1
            """))
            row = r.mappings().first()
            if row:
                fp = row["file_path"] or ""
                url = fp if fp.startswith("/") else f"/{fp}"
                media_data = {
                    "id":           row["id"],
                    "url":          url,
                    "content_type": row["content_type"],
                    "file_type":    row["file_type"],
                    "filename":     row["original_name"] or row["filename"],
                    "uploaded_at":  str(row["uploaded_at"]),
                }
    except Exception:
        log.warning("ranking: no se pudo leer la imagen del ranking", exc_info=True)

    return {
        "success": True,
        "ranking": ranking_resp.get("ranking", []),
        "media":   media_data,
        "meta":    ranking_resp.get("meta", {}),
    }
