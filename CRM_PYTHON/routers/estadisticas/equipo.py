from fastapi import APIRouter, Depends, Query
from database_mysql import AsyncSessionLocal
from sqlalchemy import text
from deps import current_user
from permissions import resolve_market_restriction
from datetime import datetime, timezone
from typing import Optional
from tiempo_sv import ahora_sv
from equipos_permisos import cargar_resolver


def _utcnow() -> datetime:
    """UTC naive (reemplazo de datetime.utcnow() deprecado en Python 3.12+)."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


router = APIRouter(prefix="/api/equipos", tags=["Equipos"])


def _to_ymd(d: datetime) -> str:
    return d.strftime("%Y-%m-%d")




@router.get("/lista")
async def equipo_lista(user: dict = Depends(current_user)):
    async with AsyncSessionLocal() as s:
        try:
            r = await s.execute(text(
                "SELECT DISTINCT UPPER(TRIM(supervisor)) as sup FROM leads WHERE supervisor IS NOT NULL AND supervisor != ''"
            ))
            teams = sorted({row["sup"] for row in r.mappings().all() if row["sup"]})
        except Exception:
            teams = []
    return {"success": True, "data": teams, "total": len(teams)}


@router.get("/estadisticas")
async def equipo_estadisticas(
    fechaInicio: Optional[str] = Query(None),
    fechaFin:    Optional[str] = Query(None),
    scope:       Optional[str] = Query(None),
    user: dict = Depends(current_user),
):
    return await _equipo_estadisticas_core(fechaInicio=fechaInicio, fechaFin=fechaFin, scope=scope, user=user)


async def _equipo_estadisticas_core(fechaInicio=None, fechaFin=None, scope=None, user=None):
    """Lógica de GET /api/equipos/estadisticas como función plana (sin defaults de
    FastAPI Query()), para poder llamarla en proceso desde otros lugares (ej. tools de
    la IA) reutilizando el mismo filtrado por permisos (resolve_market_restriction)."""
    now = _utcnow()
    _sv = ahora_sv()  # «hoy»/«mes en curso» en hora de El Salvador
    if not fechaInicio or not fechaFin:
        fi = _to_ymd(datetime(_sv.year, _sv.month, 1))
        ff = _to_ymd(now)
        if scope == "day":
            fi = ff = _to_ymd(now)
        fechaInicio, fechaFin = fi, ff

    params = {"fi": fechaInicio, "ff": fechaFin}

    # Permiso 'market:restrict_view' (por equipo o usuario): limita también esta
    # vista global de productividad al mercado asignado.
    mercado_restrict = await resolve_market_restriction(user)
    mercado_where = ""
    if mercado_restrict:
        mercado_where = "AND UPPER(TRIM(COALESCE(mercado,''))) = :mer"
        params["mer"] = mercado_restrict

    try:
        async with AsyncSessionLocal() as s:
            r = await s.execute(text(f"""
                SELECT
                    UPPER(TRIM(COALESCE(supervisor, team, equipo, ''))) AS team_raw,
                    supervisor, agente,
                    UPPER(TRIM(COALESCE(mercado, 'SIN MERCADO')))       AS mercado_norm,
                    LOWER(TRIM(COALESCE(status_grupo, '')))                   AS status_lower,
                    COALESCE(puntaje, 0)                                AS puntaje
                FROM leads
                WHERE dia_venta BETWEEN :fi AND :ff
                {mercado_where}
            """), params)
            rows = r.mappings().all()
            # Team de cada venta según Roles y permisos (supervisor → su team), no por alias fijos.
            equipos = await cargar_resolver(s)
    except Exception as e:
        return {"success": False, "message": f"Error: {e}", "data": []}

    # Aggregate in Python with team normalization.
    # El semáforo cuenta como venta del mes SOLO pendientes y activas/completadas.
    # Se excluyen canceladas, reserva, hold, reagendadas (repro) y oficina.
    agg: dict = {}
    exclude_re = ("cancel", "reser", "hold", "resched", "reagend", "repro", "oficina")
    active_re  = ("completed", "completado", "complete", "active", "activo", "activa", "cerrad")
    pending_re = ("pend",)  # pending / pendiente
    repro_re   = ("repro", "rescheduled", "reagendado", "reprogram", "resched")

    for row in rows:
        team_norm  = equipos.team(row["supervisor"], row["agente"], row["team_raw"])
        mercado    = row["mercado_norm"]
        sl         = (row["status_lower"] or "").strip()
        puntaje    = float(row["puntaje"] or 0)
        is_excluded = any(x in sl for x in exclude_re)
        is_active  = (not is_excluded) and any(a in sl for a in active_re)
        is_pending = (not is_excluded) and (sl == "" or any(p in sl for p in pending_re))
        is_repro   = any(r in sl for r in repro_re)
        # Solo pendientes + activas/completadas suman a Total.
        is_counted = is_pending or is_active

        if team_norm not in agg:
            agg[team_norm] = {"TEAM": team_norm, "ICON": 0, "BAMO": 0, "Total": 0,
                              "ACTIVAS": 0, "Repro": 0, "Puntaje": 0.0}
        entry = agg[team_norm]
        if is_counted:
            entry["Total"]  += 1
            entry["Puntaje"] += puntaje
            if "ICON" in mercado:
                entry["ICON"] += 1
            elif "BAMO" in mercado:
                entry["BAMO"] += 1
        if is_active:
            entry["ACTIVAS"] += 1
        if is_repro:
            entry["Repro"] += 1

    data = [v for v in agg.values() if v["Total"] > 0]
    data.sort(key=lambda x: -x["Total"])

    return {
        "success":     True,
        "data":        data,
        "total":       len(data),
        "fechaInicio": fechaInicio,
        "fechaFin":    fechaFin,
    }



