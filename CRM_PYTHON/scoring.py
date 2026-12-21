"""
Servicios y puntajes — GESTIONADOS POR EL BACKEND (fuente única, BD).

El catálogo vive en la tabla `productos` y se edita desde la página de permisos.
El frontend NO tiene tabla de puntajes hardcodeada: consulta /api/productos.

- SCORING_SEED: catálogo inicial (se siembra solo si la tabla está vacía).
- service_meta(): deriva tipo_servicio y sistema por categoría.
- Reglas especiales XFINITY / DOUBLE PLAY se aplican en el router (lógica de negocio del backend).
- ensure_productos(): crea la tabla y siembra si está vacía (no pisa ediciones del admin).
- equivalentes: otros nombres con los que llega el mismo servicio en las ventas (p. ej.
  ATT AIR ← AIR, AT&T AIR). Puntúan como el servicio y Estadísticas los suma bajo su nombre.
"""

# ── Catálogo inicial (por nombre de servicio, incluye la velocidad) ──
SCORING_SEED = {
    'VIDEO DIRECTV VIA INTERNET': {'categoria': 'VIDEO', 'byRisk': {'LOW': 1.0, 'MEDIUM': 0.35, 'HIGH': 0.35, 'N/A': 1.0}},
    'VIDEO DIRECTV VIA SATELITE': {'categoria': 'VIDEO', 'byRisk': {'LOW': 1.0, 'MEDIUM': 0.35, 'HIGH': 1.0, 'N/A': 1.0}},
    'ATT AIR': {'categoria': 'ATT', 'base': 0.45},
    'ATT 18 - 25 MB': {'categoria': 'ATT', 'base': 0.25},
    'ATT 50 - 100 MB': {'categoria': 'ATT', 'base': 0.35},
    'ATT 100 FIBRA': {'categoria': 'ATT', 'base': 0.7},
    'ATT 300': {'categoria': 'ATT', 'base': 1.25},
    'ATT 500': {'categoria': 'ATT', 'base': 1.25},
    'ATT 1G': {'categoria': 'ATT', 'base': 1.5},
    'ATT 2G': {'categoria': 'ATT', 'base': 1.5},
    'ATT 3G': {'categoria': 'ATT', 'base': 1.5},
    'ATT 4G': {'categoria': 'ATT', 'base': 1.5},
    'ATT 5G': {'categoria': 'ATT', 'base': 1.5},
    'SPECTRUM 500': {'categoria': 'SPECTRUM', 'base': 1.0},
    'SPECTRUM 1G': {'categoria': 'SPECTRUM', 'base': 1.0},
    'SPECTRUM 2G': {'categoria': 'SPECTRUM', 'base': 1.25},
    'SPECTRUM BUSINESS': {'categoria': 'SPECTRUM', 'base': 1.0},
    'FRONTIER 7G': {'categoria': 'FRONTIER', 'base': 1.5},
    'FRONTIER 5G': {'categoria': 'FRONTIER', 'base': 1.5},
    'FRONTIER 2G': {'categoria': 'FRONTIER', 'base': 1.5},
    'FRONTIER 1G': {'categoria': 'FRONTIER', 'base': 1.25},
    'FRONTIER 500 MB': {'categoria': 'FRONTIER', 'base': 1.0},
    'FRONTIER -500 MB': {'categoria': 'FRONTIER', 'base': 0.35},
    'CONSOLIDATED 100 MB': {'categoria': 'CONSOLIDATED', 'base': 0.35},
    'CONSOLIDATED 300 MB': {'categoria': 'CONSOLIDATED', 'base': 0.35},
    'CONSOLIDATED 1G': {'categoria': 'CONSOLIDATED', 'base': 1.25},
    'CONSOLIDATED 2G': {'categoria': 'CONSOLIDATED', 'base': 1.25},
    'XFINITY 300': {'categoria': 'XFINITY', 'base': 0.35},
    'XFINITY 500': {'categoria': 'XFINITY', 'base': 0.75},
    'XFINITY 1G': {'categoria': 'XFINITY', 'base': 0.75},
    'BRIGHTSPEED 900 MB': {'categoria': 'BRIGHTSPEED', 'base': 1.0},
    'BRIGHTSPEED 100-899 MB': {'categoria': 'BRIGHTSPEED', 'base': 1.0},
    'BRIGHTSPEED 40-99 MB': {'categoria': 'BRIGHTSPEED', 'base': 0.35},
    'BRIGHTSPEED 10-39 MB': {'categoria': 'BRIGHTSPEED', 'base': 0.35},
    'CENTURYLINK ALL FIBER': {'categoria': 'CENTURYLINK', 'base': 1.25},
    'CENTURYLINK 40-99 MB': {'categoria': 'CENTURYLINK', 'base': 0.35},
    'CENTURYLINK 10-39 MB': {'categoria': 'CENTURYLINK', 'base': 0.25},
    'EARTHLINK 300+': {'categoria': 'EARTHLINK', 'base': 1.0},
    'ZIPLY FIBER 10G': {'categoria': 'ZIPLY', 'base': 1.0},
    'ZIPLY FIBER 5G': {'categoria': 'ZIPLY', 'base': 1.25},
    'ZIPLY FIBER 2G': {'categoria': 'ZIPLY', 'base': 1.0},
    'ZIPLY FIBER 1G': {'categoria': 'ZIPLY', 'base': 1.0},
    'ZIPLY FIBER 300': {'categoria': 'ZIPLY', 'base': 0.35},
    'ZIPLY FIBER 200': {'categoria': 'ZIPLY', 'base': 0.35},
    'ALTAFIBER 100 MB': {'categoria': 'ALTAFIBER', 'base': 0.25},
    'ALTAFIBER 200 MB': {'categoria': 'ALTAFIBER', 'base': 0.25},
    'ALTAFIBER 300 MB': {'categoria': 'ALTAFIBER', 'base': 0.25},
    'ALTAFIBER 400 MB': {'categoria': 'ALTAFIBER', 'base': 0.25},
    'ALTAFIBER 500 MB': {'categoria': 'ALTAFIBER', 'base': 0.25},
    'ALTAFIBER 600 MB': {'categoria': 'ALTAFIBER', 'base': 0.25},
    'ALTAFIBER 800 MB': {'categoria': 'ALTAFIBER', 'base': 0.35},
    'ALTAFIBER 1G': {'categoria': 'ALTAFIBER', 'base': 0.35},
    'HAWAIIAN 1G': {'categoria': 'HAWAIIAN', 'base': 0.35},
    'HAWAIIAN 750 MB': {'categoria': 'HAWAIIAN', 'base': 0.25},
    'HAWAIIAN 500 MB': {'categoria': 'HAWAIIAN', 'base': 0.25},
    'HAWAIIAN 300 MB': {'categoria': 'HAWAIIAN', 'base': 0.25},
    'OPTIMUM 5G': {'categoria': 'OPTIMUM', 'base': 1.25},
    'OPTIMUM 2G': {'categoria': 'OPTIMUM', 'base': 1.25},
    'OPTIMUM 1G': {'categoria': 'OPTIMUM', 'base': 1.0},
    'OPTIMUM 500': {'categoria': 'OPTIMUM', 'base': 0.35},
    'WINDSTREAM 1G+': {'categoria': 'WINDSTREAM', 'base': 1.25},
    'WINDSTREAM 500-999 MB': {'categoria': 'WINDSTREAM', 'base': 1.0},
    'WINDSTREAM -499 MB': {'categoria': 'WINDSTREAM', 'base': 1.0},
    'WOW 1200 MB': {'categoria': 'WOW', 'base': 0.35},
    'WOW 1G': {'categoria': 'WOW', 'base': 0.35},
    'WOW 500 MB': {'categoria': 'WOW', 'base': 0.25},
    'WOW 200 MB': {'categoria': 'WOW', 'base': 0.25},
    'HUGHESNET': {'categoria': 'HUGHESNET', 'base': 0.35},
    'VIASAT': {'categoria': 'VIASAT', 'base': 0.75},
    'STARLINK': {'categoria': 'STARLINK', 'base': 0.35},
    'METRONET': {'categoria': 'METRONET', 'base': 1.0},
    'VIVINT': {'categoria': 'VIVINT', 'base': 1.0},
    'MOBILITY': {'categoria': 'MOBILITY', 'base': 0.5},

    # ── BUSINESS (solo Residencial) ──────────────────────────────
    # Nombres con prefijo de marca para no chocar con los residenciales
    # (la columna `servicio` es UNIQUE) y para que el reporte por producto
    # distinga business de residencial.
    'AT&T CONSUMER INTERNET FIBRA': {'categoria': 'LINEA BUSINESS', 'base': 1.5},
    'AT&T CONSUMER INTERNET AIR':   {'categoria': 'LINEA BUSINESS', 'base': 1.25},
    # SPECTRUM BUSINESS está arriba, en el grupo SPECTRUM (migración 0065).
    'VIASAT BUSINESS':              {'categoria': 'LINEA BUSINESS', 'base': 1.0, 'sistema': 'CHUZO'},
    'OPTIMUM BUSINESS':             {'categoria': 'LINEA BUSINESS', 'base': 1.0},
    'DIRECTV BUSINESS':                      {'categoria': 'DIRECTV BUSINESS', 'base': 1.5},
    'LINEAS AT&T CON DISPOSITIVO/BUSINESS':  {'categoria': 'DIRECTV BUSINESS', 'base': 1.0},
    'STARLINK BUSINESS 500 GB': {'categoria': 'STARLINK BUSINESS', 'base': 0.5},
    'STARLINK BUSINESS 1 TB':   {'categoria': 'STARLINK BUSINESS', 'base': 0.8},
    'STARLINK BUSINESS 2 TB':   {'categoria': 'STARLINK BUSINESS', 'base': 1.25},
    'STARLINK BUSINESS 4 TB':   {'categoria': 'STARLINK BUSINESS', 'base': 2.0},
    'STARLINK BUSINESS 10 TB':  {'categoria': 'STARLINK BUSINESS', 'base': 3.5},
    'STARLINK BUSINESS 20 TB':  {'categoria': 'STARLINK BUSINESS', 'base': 3.5},
}

# ── tipo_servicio / sistema por categoría ────────────────────────
_TIPO_BY_CAT = {
    'VIDEO': 'VIDEO', 'XFINITY': 'XFINITY', 'SPECTRUM': 'INTERNET',
    'FRONTIER': 'FRONTIER', 'CONSOLIDATED': 'CONSOLIDATE', 'ALTAFIBER': 'ALTAFIBER',
    'BRIGHTSPEED': 'BRIGHTSPEED', 'CENTURYLINK': 'CENTURYLINK', 'HAWAIIAN': 'HAWAIIAN',
    'OPTIMUM': 'OPTIMUM', 'WINDSTREAM': 'WINDSTREAM', 'WOW': 'WOW', 'ZIPLY': 'ZIPLY FIBER',
    'EARTHLINK': 'EARTHLINK', 'STARLINK': 'STARLINK', 'VIASAT': 'VIASAT',
    'HUGHESNET': 'HUGHESNET', 'MOBILITY': 'WIRELESS', 'VIVINT': 'VIVINT', 'METRONET': 'METRONET',
    # Business: el tipo de servicio es la misma categoría, para que el select
    # "Tipo de servicio" muestre la sección business igual que la tabla.
    'LINEA BUSINESS': 'LINEA BUSINESS', 'DIRECTV BUSINESS': 'DIRECTV BUSINESS',
    'STARLINK BUSINESS': 'STARLINK BUSINESS',
}
_SISTEMA_CHUZO = {'HUGHESNET', 'VIASAT', 'STARLINK', 'VIVINT', 'MOBILITY', 'STARLINK BUSINESS'}


def service_meta(servicio: str, categoria: str) -> tuple:
    """(tipo_servicio, sistema) para un servicio, según su categoría.

    El seed puede fijar 'sistema' por servicio (ver SCORING_SEED) cuando no
    coincide con el de su categoría — p. ej. VIASAT BUSINESS, que va en
    LINEA BUSINESS pero se provisiona por CHUZO.
    """
    if categoria == 'ATT':
        tipo = 'AT&T AIR' if 'AIR' in (servicio or '').upper() else 'INTERNET'
    else:
        tipo = _TIPO_BY_CAT.get(categoria, 'INTERNET')
    if categoria == 'XFINITY':
        sistema = 'N/A'
    elif categoria in _SISTEMA_CHUZO:
        sistema = 'CHUZO'
    else:
        sistema = 'SARA'
    return tipo, sistema


# Reglas especiales XFINITY / DOUBLE PLAY: (tipo de servicio, servicio) → puntaje. Mandan sobre el
# catálogo. Son datos (no if/else) para que la Tabla de Puntaje las muestre tal cual (/api/productos).
REGLAS_ESPECIALES = {
    ('DOUBLE PLAY', 'XFINITY 1G'): 1.0,
    ('DOUBLE PLAY', 'XFINITY 500'): 0.85,
    ('DOUBLE PLAY', 'XFINITY 300'): 0.85,
    ('XFINITY', 'XFINITY 1G'): 0.75,
    ('XFINITY', 'XFINITY 500'): 0.60,
}


def special_score(servicio: str, tipo_servicio: str):
    """Reglas especiales XFINITY / DOUBLE PLAY. Devuelve el puntaje o None."""
    svc = str(servicio or '').strip().upper()
    tipo = str(tipo_servicio or '').strip().upper()
    return REGLAS_ESPECIALES.get((tipo, svc))


# El riesgo se guarda en inglés (LOW/MEDIUM/HIGH/N/A, catálogo `riesgo`), pero la lista de
# clientes lo muestra y lo devuelve al editar en español (Alto/Medio/Bajo). Antes «Medio» no
# coincidía con ninguna columna y caía en N/A: VIDEO DIRECTV VIA INTERNET valía 1.0 en vez de 0.35.
_RIESGO_CANON = {
    "low": "LOW", "bajo": "LOW", "l": "LOW",
    "medium": "MEDIUM", "medio": "MEDIUM", "m": "MEDIUM",
    "high": "HIGH", "alto": "HIGH", "h": "HIGH",
    "n/a": "N/A", "na": "N/A",
}


def normalizar_riesgo(riesgo) -> str:
    """Valor canónico del riesgo (LOW/MEDIUM/HIGH/N/A); lo desconocido se devuelve tal cual."""
    s = str(riesgo or "").strip()
    return _RIESGO_CANON.get(s.lower(), s)


async def score_for(session, servicio: str, riesgo: str = "", tipo_servicio: str = "") -> float:
    """Puntaje autoritativo desde la BD (tabla productos) + reglas especiales.
    Fuente única: se usa tanto en el endpoint como al crear/editar leads."""
    from sqlalchemy import text
    sp = special_score(servicio, tipo_servicio)
    if sp is not None:
        return float(sp)
    svc = str(servicio or "").strip().upper()
    if not svc:
        return 0.0
    r = await session.execute(text("""
        SELECT score_base, score_low, score_medium, score_high, score_na
        FROM productos WHERE UPPER(servicio) = :s LIMIT 1
    """), {"s": svc})
    row = r.mappings().first()
    if not row:
        # Nombre equivalente de un servicio del catálogo (se guardan en mayúsculas).
        r = await session.execute(text("""
            SELECT score_base, score_low, score_medium, score_high, score_na
            FROM productos WHERE JSON_CONTAINS(equivalentes, JSON_QUOTE(:s)) LIMIT 1
        """), {"s": svc})
        row = r.mappings().first()
    if not row:
        return 0.0
    if row["score_base"] is not None:
        return float(row["score_base"])
    risk = normalizar_riesgo(riesgo).upper()
    col = {"LOW": "score_low", "MEDIUM": "score_medium", "HIGH": "score_high", "N/A": "score_na"}.get(risk, "score_na")
    val = row[col] if row[col] is not None else row["score_na"]
    return float(val or 0)


async def ensure_productos(session) -> None:
    """Crea la tabla `productos` y la siembra SOLO si está vacía (no pisa ediciones)."""
    from sqlalchemy import text
    await session.execute(text("""
        CREATE TABLE IF NOT EXISTS productos (
            id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            servicio     VARCHAR(120) NOT NULL UNIQUE,
            categoria    VARCHAR(60),
            tipo         VARCHAR(60),
            sistema      VARCHAR(30),
            score_base   DECIMAL(4,2) NULL,
            score_low    DECIMAL(4,2) NULL,
            score_medium DECIMAL(4,2) NULL,
            score_high   DECIMAL(4,2) NULL,
            score_na     DECIMAL(4,2) NULL,
            equivalentes JSON NULL,
            activo       BOOLEAN DEFAULT TRUE,
            updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_categoria (categoria)
        ) ENGINE=InnoDB
    """))
    r = await session.execute(text("SELECT COUNT(*) FROM productos"))
    if (r.scalar() or 0) > 0:
        return  # ya sembrada; el admin la gestiona desde permisos
    for servicio, cfg in SCORING_SEED.items():
        base = cfg.get("base")
        br = cfg.get("byRisk") or {}
        tipo, sistema = service_meta(servicio, cfg.get("categoria") or "")
        sistema = cfg.get("sistema") or sistema
        await session.execute(text("""
            INSERT INTO productos (servicio, categoria, tipo, sistema, score_base, score_low, score_medium, score_high, score_na)
            VALUES (:s, :c, :tp, :sis, :b, :l, :m, :h, :n)
        """), {
            "s": servicio, "c": cfg.get("categoria"), "tp": tipo, "sis": sistema,
            "b": base, "l": br.get("LOW"), "m": br.get("MEDIUM"),
            "h": br.get("HIGH"), "n": br.get("N/A"),
        })
    await session.commit()
