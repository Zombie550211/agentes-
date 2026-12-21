import asyncio, sys, warnings

# Python 3.14 en Windows: ProactorEventLoop no soporta SSL con aiomysql.
# SelectorEventLoop sí. El API está marcado deprecated en 3.14 → silenciar.
if sys.platform == "win32":
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", DeprecationWarning)
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from fastapi import FastAPI, Request
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, Response, RedirectResponse
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.gzip import GZipMiddleware
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from contextlib import asynccontextmanager
from pathlib import Path
import os
from dotenv import load_dotenv

# Ruta explícita, no búsqueda por cwd: en la raíz del repo hay otro .env (legado de
# la época Node/Mongo) con un JWT_SECRET DISTINTO y sin MYSQL_URL. Arrancando desde
# ahí, load_dotenv() lo encontraba primero e invalidaba todas las sesiones vivas.
# CRM_ENV_FILE permite apuntar a otro archivo (p.ej. .env.local, que va contra el
# MySQL en Docker) sin tocar el .env de produccion. Sin definir, se usa .env.
load_dotenv(Path(__file__).resolve().parent / os.getenv("CRM_ENV_FILE", ".env"))

from limiter import limiter
import auditoria_acceso
from deps import decode_token
from database_mysql import init_mysql, close_mysql, engine
from sqlalchemy import text as _sa_text
from estado_comision import SQL_GRUPO as _SQL_GRUPO
from routers.comun import auth as auth_router
from routers.ventas import dashboard as dashboard_router
from routers.admin import teams
from routers.ranking import premios
from routers.facturacion import facturacion
from routers.comun import chat
from routers.comun import media
from routers.ventas import pre_leads
from routers.ranking import employees_month
from routers.lineas import facturacion_lineas
from routers.lineas import facturacion_lineas_pub
from routers.facturacion import facturacion_externa
from routers.facturacion import recibos_google
from routers.facturacion import portal
from routers.lineas import llamadas_ventas_lineas
from routers.ventas import bulk_status
from routers.admin import users as users_router
from routers.lineas import lineas as lineas_router
from routers.ranking import ranking as ranking_router
from routers.estadisticas import equipo as equipo_router
from routers.ventas import leads as leads_router
from routers.comun import init as init_router
from routers.ventas import comentarios as comentarios_router
from routers.comun import files as files_router
from routers.comun import avatars as avatars_router
from routers.comun import misc as misc_router
from routers.comun import stream as stream_router
from routers.ventas import productos as productos_router
from routers.ventas import catalogos as catalogos_router
from routers.admin import schedule as schedule_router
from routers.admin import ui_config as ui_config_router
from routers.estadisticas import productividad_bo as productividad_bo_router
from routers.facturacion import comisiones_stats as comisiones_stats_router
from routers.admin import permissions_admin as permissions_admin_router
from routers.comun import ai_chat as ai_chat_router
from routers.estadisticas import casos as casos_router
from routers.admin import horarios as horarios_router
from routers.admin import cuadratura_entrada as cuadratura_entrada_router
from routers.ventas import transferencias as transferencias_router
from routers.estadisticas import cxc_xfinity as cxc_xfinity_router
from routers.admin import rbac_admin as rbac_admin_router
from routers.admin import rendimiento as rendimiento_router
from routers.admin import tickets as tickets_router
from routers.ventas import promociones as promociones_router
from routers.ventas import promo_video as promo_video_router
from routers.estadisticas import monitoreo as monitoreo_router
from routers.estadisticas import consolidado as consolidado_router
from routers.lineas import consolidado_lineas as consolidado_lineas_router
from routers.estadisticas import auditoria as auditoria_router
from routers.estadisticas import calis as calis_router
from routers.estadisticas import estadisticas as estadisticas_router

# ── Rutas base ──────────────────────────────────────────────────
BASE_DIR     = Path(__file__).parent.parent          # CRM_CONNECTING/
FRONTEND_DIR = BASE_DIR / "frontend"
UPLOADS_DIR  = BASE_DIR / "uploads"
COMPONENTS   = BASE_DIR / "components"

# Migraciones estructurales (DDL). Cada una lleva un NOMBRE estable y se registra
# en la tabla `schema_migrations` tras aplicarse: así solo corren UNA vez en vez de
# ejecutarse (y fallar con "ya existe") en cada arranque. Para añadir una nueva,
# agrégala al final con un nombre nuevo; nunca renombres ni reordenes las previas.
# Las migraciones de datos (UPDATE masivos) viven en scripts/data_migrations.py.
_MIGRATIONS: list[tuple[str, str]] = [
    ("0001_create_note_files", """CREATE TABLE note_files (
        id INT AUTO_INCREMENT PRIMARY KEY,
        filename VARCHAR(500) NOT NULL,
        original_name VARCHAR(500),
        content_type VARCHAR(200),
        file_type VARCHAR(50),
        file_size INT,
        file_path VARCHAR(1000),
        lead_id VARCHAR(100),
        uploaded_by VARCHAR(200),
        uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )"""),
    ("0002_lineas_clientes_imagen_url", "ALTER TABLE lineas_clientes ADD COLUMN imagen_url VARCHAR(500) NULL AFTER fuente"),
    ("0003_leads_sistema", "ALTER TABLE leads ADD COLUMN sistema VARCHAR(100) NULL"),
    ("0004_leads_riesgo", "ALTER TABLE leads ADD COLUMN riesgo VARCHAR(50) NULL"),
    ("0005_leads_notas", "ALTER TABLE leads ADD COLUMN notas JSON NULL"),
    ("0006_users_active", "ALTER TABLE users ADD COLUMN active TINYINT(1) NOT NULL DEFAULT 1"),
    ("0007_note_files_content", "ALTER TABLE note_files ADD COLUMN content LONGBLOB NULL"),
    # Índices para consultas frecuentes en leads
    ("0008_idx_leads_dia_venta",  "CREATE INDEX idx_leads_dia_venta   ON leads (dia_venta)"),
    ("0009_idx_leads_dia_inst",   "CREATE INDEX idx_leads_dia_inst    ON leads (dia_instalacion)"),
    ("0010_idx_leads_created",    "CREATE INDEX idx_leads_created     ON leads (created_at)"),
    ("0011_idx_leads_status",     "CREATE INDEX idx_leads_status      ON leads (status(50))"),
    ("0012_idx_leads_agente",     "CREATE INDEX idx_leads_agente      ON leads (agente_nombre(100))"),
    ("0013_idx_leads_supervisor", "CREATE INDEX idx_leads_supervisor  ON leads (supervisor(100))"),
    ("0014_idx_leads_venta_stat", "CREATE INDEX idx_leads_venta_stat  ON leads (dia_venta, status(50))"),
    # Índices para lineas_clientes
    ("0015_idx_lc_agente",        "CREATE INDEX idx_lc_agente         ON lineas_clientes (agente(100))"),
    ("0016_idx_lc_supervisor",    "CREATE INDEX idx_lc_supervisor     ON lineas_clientes (supervisor(100))"),
    ("0017_idx_lc_status",        "CREATE INDEX idx_lc_status         ON lineas_clientes (status(50))"),
    ("0018_idx_lc_created",       "CREATE INDEX idx_lc_created        ON lineas_clientes (created_at)"),
    ("0019_employees_month_period_date", "ALTER TABLE employees_month MODIFY COLUMN period_date VARCHAR(100)"),
    # Coordenadas para el mapa de clientes
    ("0020_leads_lat", "ALTER TABLE leads ADD COLUMN lat  DOUBLE NULL"),
    ("0021_leads_lng", "ALTER TABLE leads ADD COLUMN lng  DOUBLE NULL"),
    ("0022_idx_leads_coords", "CREATE INDEX idx_leads_coords ON leads (lat, lng)"),
    ("0023_create_employees_month", """CREATE TABLE IF NOT EXISTS employees_month (
        id INT AUTO_INCREMENT PRIMARY KEY,
        employee VARCHAR(20) NOT NULL UNIQUE,
        name VARCHAR(200) NOT NULL DEFAULT '',
        description TEXT,
        image_url TEXT,
        period_date VARCHAR(50),
        updated_at DATETIME
    )"""),
    # Historial de cambios de nombre de equipos
    ("0024_create_team_renames", """CREATE TABLE IF NOT EXISTS team_renames (
        id INT AUTO_INCREMENT PRIMARY KEY,
        old_name VARCHAR(200) NOT NULL,
        new_name VARCHAR(200) NOT NULL,
        changed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        created_by VARCHAR(200) NULL,
        INDEX idx_tr_old (old_name(100))
    )"""),
    # ── Llamadas de verificación/seguimiento (bloqueo de agentes) ──
    ("0025_leads_fecha_completed",      "ALTER TABLE leads ADD COLUMN fecha_completed DATETIME NULL"),
    ("0026_leads_llamada_cliente",      "ALTER TABLE leads ADD COLUMN llamada_cliente VARCHAR(20) NULL"),
    ("0027_leads_llamadas_realizadas",  "ALTER TABLE leads ADD COLUMN llamadas_realizadas TINYINT NOT NULL DEFAULT 0"),
    ("0028_leads_fecha_ultima_llamada", "ALTER TABLE leads ADD COLUMN fecha_ultima_llamada DATETIME NULL"),
    ("0029_create_lead_llamadas", """CREATE TABLE IF NOT EXISTS lead_llamadas (
        id INT AUTO_INCREMENT PRIMARY KEY,
        lead_id VARCHAR(100) NOT NULL,
        numero_llamada TINYINT NOT NULL,
        tipo VARCHAR(30) NOT NULL DEFAULT 'verificacion',
        imagen_url VARCHAR(500) NOT NULL,
        nota TEXT NOT NULL,
        created_by VARCHAR(200),
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_ll_lead (lead_id)
    )"""),
    # Llamadas de verificación también para la sección de líneas
    ("0030_lead_llamadas_source",          "ALTER TABLE lead_llamadas ADD COLUMN source VARCHAR(20) NOT NULL DEFAULT 'leads'"),
    ("0031_lc_fecha_completed",            "ALTER TABLE lineas_clientes ADD COLUMN fecha_completed DATETIME NULL"),
    ("0032_lc_llamada_cliente",            "ALTER TABLE lineas_clientes ADD COLUMN llamada_cliente VARCHAR(20) NULL"),
    ("0033_lc_llamadas_realizadas",        "ALTER TABLE lineas_clientes ADD COLUMN llamadas_realizadas TINYINT NOT NULL DEFAULT 0"),
    ("0034_lc_fecha_ultima_llamada",       "ALTER TABLE lineas_clientes ADD COLUMN fecha_ultima_llamada DATETIME NULL"),
    # Status de comisión: columna independiente del status normal. SOLO la usa la página de
    # Comisiones residenciales; no afecta semáforo/estadísticas/inicio ni nada del status normal.
    ("0035_leads_status_comision",         "ALTER TABLE leads ADD COLUMN status_comision VARCHAR(50) NULL"),
    # Inicializar con el status actual para que la comisión no cambie al desplegar (transición transparente).
    ("0036_leads_status_comision_init",    "UPDATE leads SET status_comision = status WHERE status_comision IS NULL"),
    # Notificaciones persistentes de cambio de status: el agente/supervisor las ve
    # al entrar al CRM aunque no estuviera conectado cuando ocurrió el cambio.
    ("0037_create_status_notifications", """CREATE TABLE IF NOT EXISTS status_notifications (
        id INT AUTO_INCREMENT PRIMARY KEY,
        seccion VARCHAR(20) NOT NULL DEFAULT 'residencial',
        cliente VARCHAR(200),
        old_status VARCHAR(50),
        new_status VARCHAR(50),
        actor VARCHAR(150),
        target_agente VARCHAR(150),
        target_supervisor VARCHAR(150),
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_sn_agente (target_agente),
        INDEX idx_sn_sup (target_supervisor),
        INDEX idx_sn_created (created_at)
    )"""),
    # Log de TODOS los cambios de status con su autor (productividad Back Office).
    # A diferencia de status_notifications no filtra por destinatario ni se purga a 14 días.
    ("0038_create_status_change_log", """CREATE TABLE IF NOT EXISTS status_change_log (
        id INT AUTO_INCREMENT PRIMARY KEY,
        seccion VARCHAR(20) NOT NULL DEFAULT 'residencial',
        cliente VARCHAR(200),
        old_status VARCHAR(50),
        new_status VARCHAR(50),
        actor VARCHAR(150),
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_scl_actor (actor),
        INDEX idx_scl_created (created_at)
    )"""),
    # Semilla con el histórico disponible en status_notifications (≤14 días).
    ("0039_seed_status_change_log", """INSERT INTO status_change_log
        (seccion, cliente, old_status, new_status, actor, created_at)
        SELECT seccion, cliente, old_status, new_status, actor, created_at
        FROM status_notifications WHERE COALESCE(actor,'') <> ''"""),
    # Tipos de servicio de LÍNEAS al catálogo gestionable (antes hardcodeados en lead.html)
    ("0040_seed_catalogo_servicio_linea", """INSERT INTO catalogos (tipo, valor, label, orden, activo)
        SELECT v.tipo, v.valor, v.label, v.orden, v.activo FROM (
            SELECT 'servicio_linea' AS tipo, 'LINEA + EQUIPO' AS valor, 'LÍNEA + EQUIPO' AS label, 0 AS orden, 1 AS activo
            UNION ALL SELECT 'servicio_linea', 'ESIM CARD', 'ESIM CARD', 1, 1
            UNION ALL SELECT 'servicio_linea', 'WEARABLE', 'WEARABLE (TABLETS / SMARTWATCH / OTROS)', 2, 1
        ) v
        WHERE NOT EXISTS (SELECT 1 FROM catalogos WHERE tipo = 'servicio_linea')"""),
    # Catálogo administrable de permisos (constructor dinámico desde la página de Permisos)
    # y sus asignaciones por equipo/usuario — ver CRM_PYTHON/permissions_data.py y permissions.py.
    ("0041_create_permission_definitions", """CREATE TABLE IF NOT EXISTS permission_definitions (
        id           INT AUTO_INCREMENT PRIMARY KEY,
        perm_key     VARCHAR(100) NOT NULL UNIQUE,
        label        VARCHAR(200) NOT NULL,
        description  TEXT,
        group_name   VARCHAR(80)  NOT NULL DEFAULT 'General',
        scope        ENUM('user','team','both') NOT NULL DEFAULT 'user',
        enforced     TINYINT(1) NOT NULL DEFAULT 0,
        is_system    TINYINT(1) NOT NULL DEFAULT 0,
        active       TINYINT(1) NOT NULL DEFAULT 1,
        created_by   VARCHAR(150),
        created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )"""),
    ("0042_create_permission_assignments", """CREATE TABLE IF NOT EXISTS permission_assignments (
        id           INT AUTO_INCREMENT PRIMARY KEY,
        perm_key     VARCHAR(100) NOT NULL,
        scope_type   ENUM('user','team') NOT NULL,
        scope_value  VARCHAR(150) NOT NULL,
        config       JSON NULL,
        enabled      TINYINT(1) NOT NULL DEFAULT 1,
        created_by   VARCHAR(150),
        created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_assignment (perm_key, scope_type, scope_value)
    )"""),
    # Fecha de ingreso del empleado, para calcular antigüedad en "Tiempo laboral".
    ("0043_users_fecha_ingreso", "ALTER TABLE users ADD COLUMN fecha_ingreso DATE NULL"),
    # Velocidad ATT 2G+ en el catálogo de servicios (puntaje fijo 1.5). ensure_productos
    # solo siembra una tabla vacía; esto la añade a la BD ya poblada. INSERT IGNORE:
    # si el admin ya la creó desde Permisos, no se toca.
    ("0044_seed_producto_att_2g", """INSERT IGNORE INTO productos
        (servicio, categoria, tipo, sistema, score_base)
        VALUES ('ATT 2G+', 'ATT', 'INTERNET', 'SARA', 1.50)"""),
    # ATT 2G+ se sustituye por las velocidades concretas 2G, 3G, 4G y 5G (1.5 fijo,
    # igual que ATT 1G). INSERT IGNORE: no pisa filas que el admin ya haya creado.
    ("0045_seed_productos_att_2g_5g", """INSERT IGNORE INTO productos
        (servicio, categoria, tipo, sistema, score_base) VALUES
        ('ATT 2G', 'ATT', 'INTERNET', 'SARA', 1.50),
        ('ATT 3G', 'ATT', 'INTERNET', 'SARA', 1.50),
        ('ATT 4G', 'ATT', 'INTERNET', 'SARA', 1.50),
        ('ATT 5G', 'ATT', 'INTERNET', 'SARA', 1.50)"""),
    # Retira ATT 2G+ del catálogo, salvo que ya haya ventas guardadas con él: en ese
    # caso se conserva para que esas ventas sigan teniendo su servicio en el select.
    ("0046_retirar_producto_att_2g_plus", """DELETE FROM productos
        WHERE servicio = 'ATT 2G+'
          AND NOT EXISTS (SELECT 1 FROM leads
                          WHERE JSON_CONTAINS(servicios, '"ATT 2G+"'))"""),
    # ── Semáforo de clientes: casos a solventar (ver CRM_PYTHON/casos.py) ──
    ("0047_leads_caso_a_solventar", """ALTER TABLE leads
        ADD COLUMN caso_solventar     TEXT         NULL,
        ADD COLUMN caso_estado        VARCHAR(20)  NULL,
        ADD COLUMN caso_creado_at     DATETIME     NULL,
        ADD COLUMN caso_solventado_at DATETIME     NULL,
        ADD COLUMN caso_vencido_at    DATETIME     NULL,
        ADD INDEX idx_leads_caso_estado (caso_estado)"""),
    # Comprobantes de que el caso se solventó (captura, audio o documento).
    ("0048_create_lead_caso_comprobantes", """CREATE TABLE IF NOT EXISTS lead_caso_comprobantes (
        id          INT AUTO_INCREMENT PRIMARY KEY,
        lead_id     VARCHAR(50)  NOT NULL,
        tipo        VARCHAR(20)  NOT NULL,
        url         VARCHAR(1000) NOT NULL,
        nombre      VARCHAR(255) NULL,
        nota        TEXT         NULL,
        created_by  VARCHAR(150) NULL,
        created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_caso_comp_lead (lead_id)
    )"""),
    ("0049_create_app_config", """CREATE TABLE IF NOT EXISTS app_config (
        clave      VARCHAR(100) PRIMARY KEY,
        valor      VARCHAR(255) NULL,
        updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )"""),
    # Activación del semáforo = hora del primer arranque con esta versión (el
    # despliegue). Solo cuentan los casos cuyo reloj arranca después; las ventas
    # anteriores no pasan a oficina. INSERT IGNORE: no se mueve en reinicios.
    ("0050_semaforo_casos_inicio", """INSERT IGNORE INTO app_config (clave, valor)
        VALUES ('semaforo_casos_inicio', CAST(UTC_TIMESTAMP() AS CHAR))"""),
    # Llamadas de seguimiento tras la llamada del caso: a los 14 y 28 días y luego
    # cada 30, mientras el cliente siga completed (reglas en casos.py).
    ("0051_leads_seguimiento", """ALTER TABLE leads
        ADD COLUMN seg_ultima_llamada_at DATETIME NULL,
        ADD COLUMN seg_llamadas          INT      NOT NULL DEFAULT 0"""),
    # Cada comprobante dice de qué llamada es: la del caso o un seguimiento (nº).
    ("0052_comprobantes_llamada", """ALTER TABLE lead_caso_comprobantes
        ADD COLUMN llamada VARCHAR(20) NOT NULL DEFAULT 'caso',
        ADD COLUMN numero  INT         NULL"""),
    # El semáforo arranca con los clientes completados desde el viernes 25-09-2026
    # a las 00:00 hora del centro de EE. UU. (05:00 UTC), no desde el despliegue.
    ("0053_semaforo_inicio_25sep", """UPDATE app_config SET valor = '2026-09-25 05:00:00'
        WHERE clave = 'semaforo_casos_inicio'"""),
    # Y esos clientes entran aunque se registraran antes del campo "caso a
    # solventar": su reloj cuenta desde fecha_completed (caso_creado_at NULL).
    ("0054_semaforo_completados_desde_25sep", """UPDATE leads
        SET caso_estado = 'pendiente'
        WHERE caso_estado IS NULL
          AND fecha_completed >= '2026-09-25 05:00:00'
          AND (LOWER(COALESCE(status,'')) LIKE 'complet%'
               OR LOWER(COALESCE(status,'')) IN ('active','activo','activa'))"""),
    # Bloqueo de pantalla por llamadas pendientes: APAGADO al arrancar (solo aviso).
    # Se activa con valor = '1' (ver casos.bloqueo_activo).
    ("0055_semaforo_bloqueo_apagado", """INSERT IGNORE INTO app_config (clave, valor)
        VALUES ('semaforo_bloqueo', '0')"""),
    # Riesgo CX (lo fijan administración y backoffice): color de salida del semáforo.
    ("0056_leads_riesgo_cx", """ALTER TABLE leads
        ADD COLUMN riesgo_cx        VARCHAR(10)  NULL,
        ADD COLUMN riesgo_cx_at     DATETIME     NULL,
        ADD COLUMN riesgo_cx_manual TINYINT(1)   NOT NULL DEFAULT 0,
        ADD COLUMN riesgo_cx_por    VARCHAR(150) NULL,
        ADD INDEX idx_leads_riesgo_cx (riesgo_cx)"""),
    # Riesgo CX inicial según el status para los clientes que cambiaron desde el
    # viernes 25-09-2026 (creados, completados o con cambio de status registrado):
    # completed → bajo, pending → medio, cancelled → alto. Su reloj arranca ahora.
    ("0057_riesgo_cx_desde_25sep", """UPDATE leads SET
            riesgo_cx_at = UTC_TIMESTAMP(),
            caso_estado  = IF(caso_estado IS NULL, 'pendiente', caso_estado),
            riesgo_cx    = CASE WHEN LOWER(COALESCE(status,'')) LIKE 'complet%' OR LOWER(COALESCE(status,'')) IN ('active','activo','activa') THEN 'bajo'
                    WHEN LOWER(COALESCE(status,'')) LIKE 'pend%' THEN 'medio'
                    WHEN LOWER(COALESCE(status,'')) LIKE 'cancel%' THEN 'alto' ELSE NULL END
        WHERE riesgo_cx IS NULL
          AND (CASE WHEN LOWER(COALESCE(status,'')) LIKE 'complet%' OR LOWER(COALESCE(status,'')) IN ('active','activo','activa') THEN 'bajo'
                    WHEN LOWER(COALESCE(status,'')) LIKE 'pend%' THEN 'medio'
                    WHEN LOWER(COALESCE(status,'')) LIKE 'cancel%' THEN 'alto' ELSE NULL END) IS NOT NULL
          AND (created_at >= '2026-09-25 05:00:00'
               OR fecha_completed >= '2026-09-25 05:00:00'
               OR (updated_at >= '2026-09-25 05:00:00'
                   AND nombre_cliente IN (SELECT cliente FROM status_change_log
                                          WHERE seccion = 'residencial'
                                            AND created_at >= '2026-09-25 05:00:00')))"""),
    # Paso automático a oficina al llegar a negro: APAGADO al arrancar. Se activa
    # con valor = '1' (ver casos.oficina_activa).
    ("0058_semaforo_oficina_apagado", """INSERT IGNORE INTO app_config (clave, valor)
        VALUES ('semaforo_oficina', '0')"""),
    # ── Horarios de agentes → Sistema de Cuadratura (ver routers/admin/horarios.py) ──
    # ID con el que el agente marca en el reloj biométrico (enlaza horario ↔ marcaciones).
    ("0059_users_reloj_id", "ALTER TABLE users ADD COLUMN reloj_id VARCHAR(32) NULL"),
    ("0060_uq_users_reloj_id", "CREATE UNIQUE INDEX uq_users_reloj_id ON users (reloj_id)"),
    ("0061_create_agent_schedules", """CREATE TABLE IF NOT EXISTS agent_schedules (
        id            INT AUTO_INCREMENT PRIMARY KEY,
        user_id       INT UNSIGNED NOT NULL,
        work_date     DATE NOT NULL,
        start_time    TIME NULL,
        end_time      TIME NULL,
        break_minutes SMALLINT NOT NULL DEFAULT 60,
        rest_day      TINYINT(1) NOT NULL DEFAULT 0,
        notes         VARCHAR(500) NULL,
        updated_by    VARCHAR(150) NULL,
        updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_as_user_date (user_id, work_date),
        INDEX idx_as_date (work_date)
    ) ENGINE=InnoDB"""),
    ("0062_create_cuadratura_envios", """CREATE TABLE IF NOT EXISTS cuadratura_envios (
        id           INT AUTO_INCREMENT PRIMARY KEY,
        date_from    DATE NOT NULL,
        date_to      DATE NOT NULL,
        payload_hash CHAR(64) NOT NULL,
        estado       VARCHAR(20) NOT NULL,
        http_status  SMALLINT NULL,
        agentes      INT NOT NULL DEFAULT 0,
        resumen      JSON NULL,
        error        TEXT NULL,
        origen       VARCHAR(20) NOT NULL DEFAULT 'auto',
        enviado_por  VARCHAR(150) NULL,
        created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_ce_semana (date_from, id)
    ) ENGINE=InnoDB"""),
    # Nombre legal completo del agente (lo muestra Horarios y va a Cuadratura).
    ("0063_users_nombre_completo", "ALTER TABLE users ADD COLUMN nombre_completo VARCHAR(160) NULL"),
    # Fecha de ingreso del agente (Horarios; va a Cuadratura como hire_date).
    ("0064_users_fecha_ingreso", "ALTER TABLE users ADD COLUMN fecha_ingreso DATE NULL"),
    # SPECTRUM BUSINESS pasa al grupo SPECTRUM del select de servicios (estaba en
    # LINEA BUSINESS y no lo encontraban). La categoría solo agrupa el select:
    # tipo, sistema y puntaje (1.0) no cambian.
    ("0065_spectrum_business_grupo_spectrum", """UPDATE productos SET categoria = 'SPECTRUM'
        WHERE servicio = 'SPECTRUM BUSINESS' AND categoria = 'LINEA BUSINESS'"""),
    # Transferencias de llamadas entre secciones (ver routers/ventas/transferencias.py):
    # residencial → agente de un team de líneas, y líneas → agente de residencial.
    ("0066_create_transferencias_llamadas", """CREATE TABLE IF NOT EXISTS transferencias_llamadas (
        id                    INT AUTO_INCREMENT PRIMARY KEY,
        seccion_origen        VARCHAR(20)  NOT NULL,
        telefono              VARCHAR(30)  NOT NULL,
        motivo                TEXT         NOT NULL,
        nombre_cliente        VARCHAR(150) NOT NULL,
        direccion             VARCHAR(300) NOT NULL,
        team_destino          VARCHAR(100) NOT NULL,
        agente_destino_id     INT UNSIGNED NOT NULL,
        agente_destino_nombre VARCHAR(150) NULL,
        created_by            VARCHAR(100) NOT NULL,
        created_by_nombre     VARCHAR(150) NULL,
        created_by_team       VARCHAR(100) NULL,
        created_at            DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_tl_created (created_at),
        INDEX idx_tl_by (created_by),
        INDEX idx_tl_by_team (created_by_team),
        INDEX idx_tl_team_dest (team_destino),
        INDEX idx_tl_agente_dest (agente_destino_id)
    ) ENGINE=InnoDB"""),
    # Promociones activas (ver routers/ventas/promociones.py). `items` es la lista de
    # montos de cada promoción: [{"label": "Por giga", "amount": 3}, ...].
    ("0067_create_promociones", """CREATE TABLE IF NOT EXISTS promociones (
        id             INT AUTO_INCREMENT PRIMARY KEY,
        titulo         VARCHAR(120) NOT NULL,
        items          JSON         NOT NULL,
        destacada      TINYINT(1)   NOT NULL DEFAULT 0,
        creado_por     VARCHAR(150) NULL,
        actualizado_por VARCHAR(150) NULL,
        created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB"""),
    # Las cuatro promociones vigentes al crear la sección (06-10-2026).
    ("0068_seed_promociones", """INSERT INTO promociones (titulo, items, destacada, creado_por) VALUES
        ('Mejor team y mejor supervisor',
         '[{"label": "Mejor team", "amount": 200}, {"label": "Mejor supervisor", "amount": 100}]', 1, 'sistema'),
        ('Todos los gigas menos Xfinity', '[{"label": "Por giga", "amount": 3}]', 0, 'sistema'),
        ('Bono por 23 puntos activos, o más', '[{"label": "Bono", "amount": 35}]', 0, 'sistema'),
        ('Transfer a Líneas y venta efectiva', '[{"label": "Por línea", "amount": 1}]', 0, 'sistema')"""),
    # Resultado de una transferencia, que registra el agente que la recibió:
    # completada | seguimiento | no_realizada (NULL = pendiente). La captura es
    # un note_files (imagen subida por /api/files/upload).
    ("0069_transferencias_resultado", """ALTER TABLE transferencias_llamadas
        ADD COLUMN resultado       VARCHAR(20)  NULL,
        ADD COLUMN resultado_nota  VARCHAR(500) NULL,
        ADD COLUMN captura_file_id INT UNSIGNED NULL,
        ADD COLUMN resultado_por   VARCHAR(150) NULL,
        ADD COLUMN resultado_at    DATETIME     NULL,
        ADD INDEX idx_tl_resultado (resultado),
        ADD INDEX idx_tl_captura (captura_file_id)"""),
    # Empleado sin acceso al CRM (acceso_crm = 0): se da de alta desde Horarios para
    # cargarle turnos antes de tener usuario (los agentes nuevos no entran al CRM hasta
    # sus primeras ventas). No puede iniciar sesión; se activa desde Permisos.
    ("0070_users_acceso_crm", "ALTER TABLE users ADD COLUMN acceso_crm TINYINT(1) NOT NULL DEFAULT 1"),
    # Líneas vendidas (1-5) en una transferencia a Líneas cerrada como venta completada:
    # la promoción paga por línea. NULL en el resto (las de Residencial se pagan por venta).
    ("0071_transferencias_lineas", "ALTER TABLE transferencias_llamadas ADD COLUMN lineas TINYINT UNSIGNED NULL"),
    # Nombres equivalentes de cada servicio del catálogo (se editan en Permisos →
    # Servicios y Puntajes): las ventas guardadas con otro nombre del mismo servicio
    # puntúan como él y Estadísticas las suma bajo su nombre.
    ("0072_productos_equivalentes", "ALTER TABLE productos ADD COLUMN equivalentes JSON NULL"),
    # AIR / AT&T AIR / att-air son el servicio ATT AIR del catálogo.
    ("0073_seed_equivalentes_att_air", """UPDATE productos
        SET equivalentes = JSON_ARRAY('AIR', 'AT&T AIR', 'ATT-AIR')
        WHERE servicio = 'ATT AIR' AND equivalentes IS NULL"""),
    # Monitoreo (routers/estadisticas/monitoreo.py): cada fila es una «falta en sus llamadas» de un agente en
    # un día; un mismo día puede tener varias.
    # nota: el porqué de la falta, lo escribe quien la marca (área de monitoreo / supervisor).
    # aviso_visto: el agente ya cerró el aviso de «Tienes N faltas» que incluía esta marca.
    ("0074_create_monitoreo_faltas", """CREATE TABLE IF NOT EXISTS monitoreo_faltas (
        id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        user_id      INT UNSIGNED NOT NULL,
        fecha        DATE         NOT NULL,
        nota         VARCHAR(500) NULL,
        marcado_por  VARCHAR(150) NULL,
        aviso_visto  TINYINT(1)   NOT NULL DEFAULT 0,
        created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_monitoreo_faltas_user_fecha (user_id, fecha),
        KEY idx_monitoreo_faltas_fecha (fecha)
    ) ENGINE=InnoDB"""),
    # Estado de la cuenta según el sistema del proveedor (ACTIVE BY SYSTEM, CXNC, NEXT PAY…),
    # columna "Sistema" de Clientes. Distinto de leads.sistema (SARA/CHUZO).
    ("0075_leads_estado_sistema", "ALTER TABLE leads ADD COLUMN estado_sistema VARCHAR(40) NULL"),
    # 28-10-2026: el status de comisión pasa a ser EL status del CRM, con la lista de Sistema
    # (estado_comision.py). 1) Donde ya hay Sistema (septiembre, cargado del Excel) manda ese valor.
    ("0076_status_comision_desde_sistema", """UPDATE leads SET status_comision = UPPER(TRIM(estado_sistema))
        WHERE estado_sistema IS NOT NULL AND TRIM(estado_sistema) <> ''"""),
    # 2) El resto se traduce de los valores viejos: completed → ACTIVE, cancelled → CANCEL,
    #    pending → PENDING; los que ya son de la lista quedan en mayúsculas.
    ("0077_status_comision_lista", """UPDATE leads SET status_comision = CASE
            WHEN UPPER(TRIM(COALESCE(status_comision,''))) IN ('ACTIVE','CANCEL','COLLECTION','HOLD','IL','FES','REC AUD','CHECK','CXNC','EDAB','ACTIVE BY SYSTEM','CHB ALERT','CUENTA SUSPENDIDA','CASO PTE','CHB','CANCEL BY SYSTEM','SNAR','NO SE PUEDE VALIDAR','ACTIVE BY FASTGM','NEXT PAY','PENDING','OFICINA','RESERVA','REPRO')
                 THEN UPPER(TRIM(status_comision))
            WHEN LOWER(TRIM(COALESCE(status_comision,''))) = 'active oficina' THEN 'OFICINA'
            WHEN LOWER(TRIM(COALESCE(status_comision,''))) LIKE 'complet%'
                 OR LOWER(TRIM(COALESCE(status_comision,''))) IN ('activo','activa') THEN 'ACTIVE'
            WHEN LOWER(TRIM(COALESCE(status_comision,''))) LIKE 'cancel%' THEN 'CANCEL'
            WHEN LOWER(TRIM(COALESCE(status_comision,''))) LIKE 'reser%' THEN 'RESERVA'
            WHEN LOWER(TRIM(COALESCE(status_comision,''))) LIKE '%repro%'
                 OR LOWER(TRIM(COALESCE(status_comision,''))) LIKE 'resched%' THEN 'REPRO'
            ELSE 'PENDING' END
        WHERE estado_sistema IS NULL OR TRIM(estado_sistema) = ''"""),
    # 3) Grupo del status de comisión (completed/cancelled/pending/hold/oficina/reserva/repro),
    #    calculado por MySQL: es lo que leen KPIs, ranking, semáforo… en lugar de `status`.
    ("0078_leads_status_grupo", f"ALTER TABLE leads ADD COLUMN status_grupo VARCHAR(10) "
        f"GENERATED ALWAYS AS {_SQL_GRUPO} VIRTUAL"),
    ("0079_idx_leads_status_grupo", "CREATE INDEX idx_leads_status_grupo ON leads (status_grupo, dia_venta)"),
    # 29-10-2026: CHARGEBACK entra a la lista y cuenta como cancelada (no comisiona).
    ("0080_status_grupo_chargeback", f"ALTER TABLE leads MODIFY COLUMN status_grupo VARCHAR(10) "
        f"GENERATED ALWAYS AS {_SQL_GRUPO} VIRTUAL"),
    # Protección de 24 h de cada transferencia (routers/ventas/transferencias.py): desde cuándo está
    # asignada (al tomarla otro agente se reinicia) y cuándo se avisó al departamento que quedó libre.
    ("0082_transferencias_proteccion", """ALTER TABLE transferencias_llamadas
        ADD COLUMN asignada_at DATETIME NULL, ADD COLUMN libre_aviso_at DATETIME NULL"""),
    # Las que ya están fuera del plazo no se avisan de golpe al desplegar: solo las nuevas.
    ("0083_transferencias_proteccion_viejas", """UPDATE transferencias_llamadas
        SET asignada_at = created_at,
            libre_aviso_at = IF(created_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 24 HOUR), UTC_TIMESTAMP(), NULL)"""),
    # Monedero de quien transfiere: valor de cada línea según lo que tardó en cerrarse
    # ($1 / $0.50 / $0.25, ver transferencias.valor_por_linea) y si ya vio la animación de
    # la moneda. Las completadas antes de la regla quedan sin valor (= $1) y ya vistas.
    ("0084_transferencias_valor_linea", """ALTER TABLE transferencias_llamadas
        ADD COLUMN valor_linea DECIMAL(4,2) NULL, ADD COLUMN moneda_vista_at DATETIME NULL"""),
    ("0085_transferencias_monedas_viejas", """UPDATE transferencias_llamadas
        SET moneda_vista_at = UTC_TIMESTAMP() WHERE resultado = 'completada'"""),
    # Pausa en la cola de transferencias (routers/ventas/transferencias.py): el turno que el agente
    # conserva. estado 'pausa' = no recibe; 'fijo' = ya quitó la pausa y mantiene ese turno
    # hasta su próxima transferencia. En BD para que un reinicio/despliegue no las borre.
    ("0086_create_transferencias_cola_pausa", """CREATE TABLE IF NOT EXISTS transferencias_cola_pausa (
        user_id  INT          NOT NULL PRIMARY KEY,
        estado   VARCHAR(10)  NOT NULL,
        turno    DATETIME     NULL,
        desde    DATETIME     NOT NULL
    ) ENGINE=InnoDB"""),
    # Status del agente en la cola de transferencias: dispo | launch | no_dispo. Sin fila = dispo.
    ("0087_create_transferencias_estado_agente", """CREATE TABLE IF NOT EXISTS transferencias_estado_agente (
        user_id      INT          NOT NULL PRIMARY KEY,
        estado       VARCHAR(10)  NOT NULL,
        desde        DATETIME     NOT NULL,
        cambiado_por VARCHAR(150) NULL
    ) ENGINE=InnoDB"""),
    # Agentes fuera de transferencias hasta una fecha (inclusive, hora SV): no salen en la
    # cola, ni en la lista de destinos, ni en el ranking. Al pasar la fecha vuelven solos.
    ("0088_create_transferencias_excluidos", """CREATE TABLE IF NOT EXISTS transferencias_excluidos (
        user_id    INT          NOT NULL PRIMARY KEY,
        hasta      DATE         NOT NULL,
        motivo     VARCHAR(200) NULL,
        created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB"""),
    # TEAM LINEAS LUIS (lista de Daniel, 2-nov-2026): fuera hasta el sábado 7-nov.
    # 197 Carolina Martinez · 74 OSCAR RIVERA · 69 FERNANDO BELTRAN · 70 KARLA RODRIGUEZ · 108 Manuel Flores
    ("0089_excluir_team_luis_7nov", """INSERT INTO transferencias_excluidos (user_id, hasta, motivo) VALUES
        (197, '2026-11-07', 'TEAM LINEAS LUIS, semana 2-7 nov'),
        (74,  '2026-11-07', 'TEAM LINEAS LUIS, semana 2-7 nov'),
        (69,  '2026-11-07', 'TEAM LINEAS LUIS, semana 2-7 nov'),
        (70,  '2026-11-07', 'TEAM LINEAS LUIS, semana 2-7 nov'),
        (108, '2026-11-07', 'TEAM LINEAS LUIS, semana 2-7 nov')
        ON DUPLICATE KEY UPDATE hasta = VALUES(hasta), motivo = VALUES(motivo)"""),
    # Agentes que no comisionan un mes (casilla «Comisiona este mes» de Comisiones).
    ("0081_create_comision_excluidos", """CREATE TABLE IF NOT EXISTS comision_excluidos (
        ym           CHAR(7)      NOT NULL,
        agente_key   VARCHAR(150) NOT NULL,
        excluido_por VARCHAR(150) NULL,
        created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (ym, agente_key)
    ) ENGINE=InnoDB"""),
    # Cantidad de CXC Xfinity (Estadísticas, ver routers/estadisticas/cxc_xfinity.py): por mes, por
    # team (clave = team) o por agente (clave = users.id).
    ("0090_create_cxc_xfinity", """CREATE TABLE IF NOT EXISTS cxc_xfinity (
        ym              CHAR(7)      NOT NULL,
        tipo            VARCHAR(10)  NOT NULL,
        clave           VARCHAR(150) NOT NULL,
        nombre          VARCHAR(150) NOT NULL,
        team            VARCHAR(150) NULL,
        cantidad        INT          NOT NULL DEFAULT 0,
        actualizado_por VARCHAR(150) NULL,
        updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (ym, tipo, clave)
    ) ENGINE=InnoDB"""),
    # Registro de cambios de usuarios (Permisos → Registro, ver registro_usuarios.py).
    ("0091_create_usuarios_registro", """CREATE TABLE IF NOT EXISTS usuarios_registro (
        id         INT AUTO_INCREMENT PRIMARY KEY,
        created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        actor      VARCHAR(150) NOT NULL,
        tipo       VARCHAR(20)  NOT NULL,
        a_quien    VARCHAR(150) NOT NULL,
        cambio     VARCHAR(500) NOT NULL,
        INDEX idx_ur_created (created_at),
        INDEX idx_ur_tipo (tipo)
    ) ENGINE=InnoDB"""),
    # Seguridad de sesión y login (ver session_guard.py y routers/comun/auth.py):
    # sesion_desde = los tokens emitidos antes de esta hora (UTC) ya no valen (se pone
    # al cambiar la contraseña o el usuario); login_fallos / login_bloqueado_hasta =
    # bloqueo por intentos fallidos por cuenta, guardado para que sobreviva reinicios.
    ("0092_users_sesion_desde", "ALTER TABLE users ADD COLUMN sesion_desde DATETIME NULL"),
    ("0093_users_login_fallos", "ALTER TABLE users ADD COLUMN login_fallos INT NOT NULL DEFAULT 0"),
    ("0094_users_login_bloqueado_hasta", "ALTER TABLE users ADD COLUMN login_bloqueado_hasta DATETIME NULL"),
    # PIN de seguridad cifrado (cifrado_datos.py): «enc1:» + token Fernet ≈ 110 caracteres.
    ("0095_lineas_pin_255", "ALTER TABLE lineas_clientes MODIFY pin_seguridad VARCHAR(255) NULL"),
    # Roles y permisos (rbac.py): qué roles existen y qué acciones tiene cada uno.
    ("0096_create_roles", """CREATE TABLE IF NOT EXISTS roles (
        clave       VARCHAR(60)  NOT NULL PRIMARY KEY,
        nombre      VARCHAR(80)  NOT NULL,
        descripcion VARCHAR(300) NOT NULL DEFAULT '',
        orden       INT          NOT NULL DEFAULT 100,
        sistema     TINYINT(1)   NOT NULL DEFAULT 0,
        activo      TINYINT(1)   NOT NULL DEFAULT 1,
        created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB"""),
    ("0097_create_rbac_acciones", """CREATE TABLE IF NOT EXISTS rbac_acciones (
        clave       VARCHAR(60)  NOT NULL PRIMARY KEY,
        modulo      VARCHAR(60)  NOT NULL,
        etiqueta    VARCHAR(120) NOT NULL,
        descripcion VARCHAR(300) NOT NULL DEFAULT ''
    ) ENGINE=InnoDB"""),
    ("0098_create_rol_permisos", """CREATE TABLE IF NOT EXISTS rol_permisos (
        rol    VARCHAR(60) NOT NULL,
        accion VARCHAR(60) NOT NULL,
        PRIMARY KEY (rol, accion)
    ) ENGINE=InnoDB"""),
    # Rendimiento de usuarios (routers/admin/rendimiento.py): una fila por carga de pantalla.
    ("0099_create_rendimiento_cargas", """CREATE TABLE IF NOT EXISTS rendimiento_cargas (
        id            BIGINT AUTO_INCREMENT PRIMARY KEY,
        created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        user_id       INT          NULL,
        username      VARCHAR(150) NOT NULL DEFAULT '',
        team          VARCHAR(150) NOT NULL DEFAULT '',
        rol           VARCHAR(60)  NOT NULL DEFAULT '',
        pagina        VARCHAR(160) NOT NULL,
        total_ms      INT          NOT NULL,
        servidor_ms   INT          NULL,
        descarga_ms   INT          NULL,
        dom_ms        INT          NULL,
        congelado_ms  INT          NULL,
        n_congelados  INT          NOT NULL DEFAULT 0,
        cores         SMALLINT     NULL,
        memoria_gb    DECIMAL(6,2) NULL,
        conexion      VARCHAR(20)  NULL,
        lentas        JSON         NULL,
        INDEX idx_rc_created (created_at),
        INDEX idx_rc_user (username)
    ) ENGINE=InnoDB"""),
    # Tickets (routers/admin/tickets.py): pedidos y reportes a administración.
    ("0100_create_tickets", """CREATE TABLE IF NOT EXISTS tickets (
        id            INT AUTO_INCREMENT PRIMARY KEY,
        created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        creado_por_id INT          NOT NULL,
        creado_por    VARCHAR(150) NOT NULL,
        team          VARCHAR(150) NOT NULL DEFAULT '',
        rol           VARCHAR(60)  NOT NULL DEFAULT '',
        titulo        VARCHAR(150) NOT NULL,
        descripcion   TEXT         NOT NULL,
        tipo          VARCHAR(20)  NOT NULL,
        prioridad     VARCHAR(20)  NOT NULL,
        pagina        VARCHAR(200) NOT NULL DEFAULT '',
        estado        VARCHAR(20)  NOT NULL DEFAULT 'nuevo',
        asignado_a    VARCHAR(150) NULL,
        resuelto_at   DATETIME     NULL,
        INDEX idx_tk_estado (estado),
        INDEX idx_tk_creador (creado_por_id)
    ) ENGINE=InnoDB"""),
    ("0101_create_ticket_mensajes", """CREATE TABLE IF NOT EXISTS ticket_mensajes (
        id         INT AUTO_INCREMENT PRIMARY KEY,
        ticket_id  INT          NOT NULL,
        created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        autor      VARCHAR(150) NOT NULL,
        autor_id   INT          NULL,
        es_admin   TINYINT(1)   NOT NULL DEFAULT 0,
        sistema    TINYINT(1)   NOT NULL DEFAULT 0,
        texto      TEXT         NOT NULL,
        INDEX idx_tm_ticket (ticket_id)
    ) ENGINE=InnoDB"""),
    ("0102_create_ticket_adjuntos", """CREATE TABLE IF NOT EXISTS ticket_adjuntos (
        id         INT AUTO_INCREMENT PRIMARY KEY,
        ticket_id  INT          NOT NULL,
        mensaje_id INT          NULL,
        created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        nombre     VARCHAR(150) NOT NULL,
        archivo    VARCHAR(60)  NOT NULL,
        mime       VARCHAR(30)  NOT NULL,
        tamano     INT          NOT NULL,
        subido_por VARCHAR(150) NOT NULL,
        INDEX idx_ta_ticket (ticket_id)
    ) ENGINE=InnoDB"""),
    # CXC Xfinity pasa a ser por día (conserva el historial; ver routers/estadisticas/cxc_xfinity.py).
    ("0103_create_cxc_xfinity_dia", """CREATE TABLE IF NOT EXISTS cxc_xfinity_dia (
        fecha           DATE         NOT NULL,
        tipo            VARCHAR(10)  NOT NULL,
        clave           VARCHAR(150) NOT NULL,
        nombre          VARCHAR(150) NOT NULL,
        team            VARCHAR(150) NULL,
        cantidad        INT          NOT NULL DEFAULT 0,
        actualizado_por VARCHAR(150) NULL,
        updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (fecha, tipo, clave),
        INDEX idx_cxd_tipo_fecha (tipo, fecha)
    ) ENGINE=InnoDB"""),
    # Lo cargado por mes pasa al día en que se escribió (hora de El Salvador), o al último
    # día de su mes si se escribió en otro mes: así el total del mes no cambia. La tabla
    # cxc_xfinity queda intacta como respaldo.
    ("0104_copiar_cxc_xfinity_a_dia", """INSERT IGNORE INTO cxc_xfinity_dia
        (fecha, tipo, clave, nombre, team, cantidad, actualizado_por, updated_at)
        SELECT IF(DATE_FORMAT(updated_at - INTERVAL 6 HOUR, '%Y-%m') = ym,
                  DATE(updated_at - INTERVAL 6 HOUR),
                  LAST_DAY(CONCAT(ym, '-01'))),
               tipo, clave, nombre, team, cantidad, actualizado_por, updated_at
        FROM cxc_xfinity"""),
    # Nuevo motivo del formulario de registro; la tabla CXC Xfinity cuenta estos registros.
    ("0105_motivo_cxc_xfinity", """INSERT IGNORE INTO catalogos (tipo, valor, label, orden)
        SELECT 'motivo', 'CXC XFINITY', 'CXC Xfinity', COALESCE(MAX(orden), -1) + 1
        FROM catalogos WHERE tipo = 'motivo'"""),
    # Reasignar una transferencia al agente que de verdad cerró la venta
    # (routers/ventas/transferencias.py, POST /{id}/reasignar; solo supervisores y administración).
    ("0106_transferencias_reasignada", """ALTER TABLE transferencias_llamadas
        ADD COLUMN reasignada_de VARCHAR(150) NULL, ADD COLUMN reasignada_por VARCHAR(150) NULL,
        ADD COLUMN reasignada_at DATETIME NULL, ADD COLUMN reasignada_motivo VARCHAR(300) NULL"""),
    # Historial de status de la cola (DISPO / LUNCH / NO DISPO): cada cambio queda guardado
    # con el status anterior y cuánto duró (transferencias_estado_agente solo tiene el actual).
    ("0107_create_transferencias_estado_historial", """CREATE TABLE IF NOT EXISTS transferencias_estado_historial (
        id            BIGINT AUTO_INCREMENT PRIMARY KEY,
        created_at    DATETIME     NOT NULL,
        user_id       INT          NOT NULL,
        username      VARCHAR(150) NOT NULL DEFAULT '',
        team          VARCHAR(150) NOT NULL DEFAULT '',
        estado        VARCHAR(10)  NOT NULL,
        anterior      VARCHAR(10)  NULL,
        anterior_seg  INT          NULL,
        cambiado_por  VARCHAR(150) NULL,
        INDEX idx_teh_user (user_id, created_at),
        INDEX idx_teh_fecha (created_at)
    ) ENGINE=InnoDB"""),
    # Ventas mandadas como Repro desde el formulario: entraban con comisión PENDING y se contaban
    # como venta del día. Pasan a REPRO solo las que nadie tocó (las que ya tienen ACTIVE,
    # CANCEL… se quedan como están). Las nuevas ya entran así (estado_comision.inicial_para).
    ("0108_repro_formulario_no_cuenta", """UPDATE leads SET status_comision = 'REPRO'
        WHERE status_comision = 'PENDING'
          AND (UPPER(TRIM(status)) LIKE '%REPRO%' OR UPPER(TRIM(status)) LIKE 'RESCHED%')"""),
    # Cola de transferencias: quien vuelve a DISPO desde LUNCH o NO DISPO pasa al final de la
    # cola desde ese momento (routers/ventas/transferencias.py, _al_final).
    ("0109_transferencias_estado_al_final", """ALTER TABLE transferencias_estado_agente
        ADD COLUMN al_final DATETIME NULL"""),
    # Reporte de status (routers/ventas/transferencias.py, GET /reporte): los 3 status DISPO/LUNCH/
    # NO DISPO salen de transferencias_estado_historial (ya existe). Lo que faltaba:
    # — Pausa: intervalos [inicio, fin] que un supervisor abre/cierra (cola_pausa). fin NULL = en
    #   pausa ahora. Da «tiempo en pausa» y «cuántas veces» sin tocar el historial de status.
    ("0110_create_transferencias_pausa_log", """CREATE TABLE IF NOT EXISTS transferencias_pausa_log (
        id      BIGINT AUTO_INCREMENT PRIMARY KEY,
        user_id INT      NOT NULL,
        inicio  DATETIME NOT NULL,
        fin     DATETIME NULL,
        INDEX idx_tpl_user (user_id, inicio),
        INDEX idx_tpl_abierta (user_id, fin)
    ) ENGINE=InnoDB"""),
    # — Conexión al CRM por día (realtime.py): primera y última conexión de cada agente ese día
    #   (hora SV). Se llena desde el stream de notificaciones; antes no se guardaba, así que solo
    #   hay datos a partir del despliegue.
    ("0111_create_transferencias_conexion_dia", """CREATE TABLE IF NOT EXISTS transferencias_conexion_dia (
        user_id INT      NOT NULL,
        dia     DATE     NOT NULL,
        primera DATETIME NOT NULL,
        ultima  DATETIME NOT NULL,
        PRIMARY KEY (user_id, dia),
        INDEX idx_tcd_dia (dia)
    ) ENGINE=InnoDB"""),
    # Calis del día (routers/estadisticas/calis.py): una cifra por team y día, escrita a mano.
    ("0112_create_calis_dia", """CREATE TABLE IF NOT EXISTS calis_dia (
        team        VARCHAR(150) NOT NULL,
        fecha       DATE         NOT NULL,
        cantidad    INT          NOT NULL,
        editado_por VARCHAR(150) NOT NULL DEFAULT '',
        updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (team, fecha),
        INDEX idx_calis_fecha (fecha)
    ) ENGINE=InnoDB"""),
    # Calis por mercado (20-nov-2026): una cifra por team, día y mercado (ICON / BAMO).
    # La tabla estaba vacía en producción al hacer el cambio.
    ("0113_calis_dia_mercado", """ALTER TABLE calis_dia
        ADD COLUMN mercado VARCHAR(10) NOT NULL DEFAULT 'ICON' AFTER fecha,
        DROP PRIMARY KEY,
        ADD PRIMARY KEY (team, fecha, mercado)"""),
    # Status de comisión en Líneas (15-dic-2026): mismo catálogo que residencial
    # (estado_comision.LISTA), por cliente y por línea ({"0": "ACTIVE", ...}).
    # Solo informativo: no mueve KPIs ni ranking de Líneas.
    ("0114_lineas_status_comision", """ALTER TABLE lineas_clientes
        ADD COLUMN status_comision VARCHAR(40) NULL,
        ADD COLUMN lineas_status_comision JSON NULL"""),
]

# Subcadenas de error MySQL que significan "el objeto ya existe" → la migración
# ya estaba aplicada (DB previa al control de versión): se marca como aplicada.
_MIGRATION_ALREADY_APPLIED = (
    "duplicate column", "already exists", "duplicate key name",
    "check that column/key exists",
)


async def _run_migrations():
    """Aplica las migraciones DDL pendientes UNA sola vez (ver tabla schema_migrations)."""
    from database_mysql import AsyncSessionLocal
    # 1. Tabla de control (idempotente).
    async with engine.begin() as conn:
        await conn.execute(_sa_text("""
            CREATE TABLE IF NOT EXISTS schema_migrations (
                name VARCHAR(190) PRIMARY KEY,
                applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """))
    # 2. Migraciones ya aplicadas.
    async with AsyncSessionLocal() as s:
        r = await s.execute(_sa_text("SELECT name FROM schema_migrations"))
        applied = {row[0] for row in r.fetchall()}

    pending = [(n, sql) for n, sql in _MIGRATIONS if n not in applied]
    if not pending:
        return
    done = 0
    for name, sql in pending:
        record = True
        try:
            async with engine.begin() as conn:
                await conn.execute(_sa_text(sql))
        except Exception as e:
            if any(sig in str(e).lower() for sig in _MIGRATION_ALREADY_APPLIED):
                pass  # el objeto ya existía: estado deseado alcanzado → registrar
            else:
                print(f"[migration:{name}] ERROR (se reintentará en el próximo arranque): {e}")
                record = False
        if record:
            try:
                async with engine.begin() as conn:
                    await conn.execute(
                        _sa_text("INSERT IGNORE INTO schema_migrations (name) VALUES (:n)"),
                        {"n": name},
                    )
                done += 1
            except Exception as e:
                print(f"[migration:{name}] no se pudo registrar: {e}")
    print(f"[migrations] {done}/{len(pending)} migraciones aplicadas/registradas en este arranque")

async def _fix_api_file_urls():
    """Resuelve /api/files/{id} → /uploads/files/... para leads y lineas_clientes."""
    from database_mysql import AsyncSessionLocal
    uploads_root = BASE_DIR / "uploads"
    async with AsyncSessionLocal() as s:
        for table in ("leads", "lineas_clientes"):
            r = await s.execute(_sa_text(
                f"SELECT id, imagen_url FROM {table} WHERE imagen_url REGEXP '^/api/files/[0-9]+$'"
            ))
            rows = r.fetchall()
            for row in rows:
                lead_id, img_url = row[0], row[1]
                file_id = int(img_url.split("/")[-1])
                nf = await s.execute(_sa_text(
                    "SELECT file_path FROM note_files WHERE id = :fid"
                ), {"fid": file_id})
                nf_row = nf.mappings().first()
                if nf_row:
                    fp = nf_row["file_path"] or ""
                    disk = uploads_root / fp.lstrip("/").replace("uploads/", "", 1)
                    new_url = fp if disk.exists() else None
                else:
                    new_url = None
                await s.execute(_sa_text(
                    f"UPDATE {table} SET imagen_url = :u WHERE id = :id"
                ), {"u": new_url, "id": lead_id})
        await s.commit()
        print("[fix-images] URLs de imágenes resueltas")


def _debe_inicializar_bd() -> bool:
    """¿Esta instancia debe crear/migrar el esquema y sembrar datos al arrancar?

    El arranque escribe en la BD: migraciones DDL (ALTER/CREATE), un UPDATE masivo
    (_fix_api_file_urls) y varios seeds. Eso es correcto para la instancia DUEÑA del
    esquema (el backend en producción), pero era un peligro real en desarrollo:
    el .env local apunta a la RDS de producción vía túnel, así que arrancar el
    servidor en el portátil —o probar un ALTER nuevo— impactaba la base real.

    Regla:
      - RUN_DB_INIT=1/true/yes  → inicializa siempre (para migrar a propósito, p.ej.
        contra una BD local de pruebas).
      - RUN_DB_INIT=0/false/no  → NO inicializa nunca (arranque de un worker extra
        que no debe re-migrar).
      - sin definir              → inicializa solo si NODE_ENV=production.
    Así el despliegue del EC2 (NODE_ENV=production) sigue migrando solo, y ninguna
    máquina de desarrollo toca el esquema aunque apunte a la RDS de producción.
    """
    flag = os.getenv("RUN_DB_INIT", "").strip().lower()
    if flag in ("1", "true", "yes"):
        return True
    if flag in ("0", "false", "no"):
        return False
    return os.getenv("NODE_ENV") == "production"


async def _inicializar_esquema_y_datos():
    """Migraciones DDL + seeds. Solo la corre la instancia dueña del esquema
    (ver _debe_inicializar_bd). Cada paso va aislado: que uno falle no impide
    los siguientes ni tumba el arranque."""
    # Migraciones DDL: solo las pendientes, registradas en schema_migrations
    # (ya no se ejecutan ni fallan en cada arranque).
    try:
        await _run_migrations()
    except Exception as e:
        print(f"[migrations] error general: {e}")
    try:
        await _fix_api_file_urls()
    except Exception as e:
        print(f"[fix-images] {e}")
    try:
        await _seed_team_renames()
    except Exception as e:
        print(f"[team-renames] {e}")
    try:
        await facturacion_lineas_pub.ensure_table()
    except Exception as e:
        print(f"[facturacion-lineas-pub] ensure_table: {e}")
    try:
        await recibos_google.ensure_table()
    except Exception as e:
        print(f"[recibos-google] ensure_table: {e}")
    try:
        await portal.ensure_table()
    except Exception as e:
        print(f"[portal] ensure_table: {e}")
    try:
        from scoring import ensure_productos
        from database_mysql import AsyncSessionLocal
        async with AsyncSessionLocal() as s:
            await ensure_productos(s)
    except Exception as e:
        print(f"[productos] ensure: {e}")
    try:
        from catalogos import ensure_catalogos
        from database_mysql import AsyncSessionLocal
        async with AsyncSessionLocal() as s:
            await ensure_catalogos(s)
    except Exception as e:
        print(f"[catalogos] ensure: {e}")
    try:
        from routers.admin.schedule import ensure_schedule
        from database_mysql import AsyncSessionLocal
        async with AsyncSessionLocal() as s:
            await ensure_schedule(s)
    except Exception as e:
        print(f"[schedule] ensure: {e}")
    try:
        from permissions_data import ensure_permission_defs
        from database_mysql import AsyncSessionLocal
        async with AsyncSessionLocal() as s:
            await ensure_permission_defs(s)
    except Exception as e:
        print(f"[permission-defs] ensure: {e}")
    try:
        import rbac
        from database_mysql import AsyncSessionLocal
        async with AsyncSessionLocal() as s:
            await rbac.asegurar(s)
    except Exception as e:
        print(f"[rbac] asegurar: {e}")
    try:
        # Cifra los PIN de Líneas que sigan en claro (solo si CRM_DATA_KEY está puesta).
        from cifrado_datos import cifrar_pendientes
        from database_mysql import AsyncSessionLocal
        async with AsyncSessionLocal() as s:
            n = await cifrar_pendientes(s)
        if n:
            print(f"[cifrado] {n} PIN de Líneas cifrados")
    except Exception as e:
        print(f"[cifrado] cifrar_pendientes: {e}")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_mysql()
    tarea_semaforo = tarea_horarios = tarea_recibos = tarea_liberadas = None
    if _debe_inicializar_bd():
        await _inicializar_esquema_y_datos()
        # Semáforo de clientes: pasa a oficina los casos vencidos cada 5 min.
        # Solo en la instancia dueña del esquema, para no duplicar los avisos.
        from casos import bucle_vencimientos
        tarea_semaforo = asyncio.create_task(bucle_vencimientos())
        # Horarios de agentes → Cuadratura: envío automático (semana actual y, desde
        # el sábado, la siguiente) solo cuando cambian. Ver cuadratura_sync.py.
        from cuadratura_sync import bucle_envio_horarios
        tarea_horarios = asyncio.create_task(bucle_envio_horarios())
        # Recibos de Google Ads → Cuadratura (solo lectura allí): reintenta los pendientes.
        from recibos_cuadratura import bucle_envio_recibos
        tarea_recibos = asyncio.create_task(bucle_envio_recibos())
        # Transferencias que cumplen 24 h sin gestionar: aviso a todo su departamento.
        from routers.ventas.transferencias import bucle_liberadas
        tarea_liberadas = asyncio.create_task(bucle_liberadas())
    else:
        print("[init] Migraciones y seeds OMITIDOS: esta instancia no es dueña del "
              "esquema (NODE_ENV != production y RUN_DB_INIT no activo). La app "
              "arranca y sirve, pero NO altera el esquema ni siembra datos. Para "
              "forzarlo (p.ej. contra una BD local), exporta RUN_DB_INIT=1.")
    # Roles y permisos en memoria (rbac.py). En todas las instancias, no solo la dueña.
    try:
        import rbac
        await rbac.recargar()
    except Exception as e:
        print(f"[rbac] no se pudo cargar (se usan los permisos por defecto del código): {e}")
    # Presencia de la cola de transferencias: sobrevive al reinicio (ver realtime.py).
    import realtime
    realtime.cargar_presencia()
    tarea_presencia = asyncio.create_task(realtime.bucle_guardar_presencia())
    yield
    tarea_presencia.cancel()
    realtime.guardar_presencia()
    for tarea in (tarea_semaforo, tarea_horarios, tarea_recibos, tarea_liberadas):
        if tarea:
            tarea.cancel()
    await close_mysql()


async def _seed_team_renames():
    """Inserta renames conocidos si aún no existen (idempotente)."""
    from database_mysql import AsyncSessionLocal
    _known = [
        # Todas las variantes de Bryan/Pleitez → TEAM RANDAL MARTINEZ desde 25 mayo 2026 14:00
        ("TEAM BRYAN PLEITEZ", "TEAM RANDAL MARTINEZ", "2026-05-25 14:00:00"),
        ("TEAM_BRYAN",         "TEAM RANDAL MARTINEZ", "2026-05-25 14:00:00"),
        ("BRYAN PLEITEZ",      "TEAM RANDAL MARTINEZ", "2026-05-25 14:00:00"),
        ("BRYAN",              "TEAM RANDAL MARTINEZ", "2026-05-25 14:00:00"),
        ("PLEITEZ",            "TEAM RANDAL MARTINEZ", "2026-05-25 14:00:00"),
    ]
    async with AsyncSessionLocal() as s:
        for old, new, dt in _known:
            exists = await s.execute(
                _sa_text("SELECT id FROM team_renames WHERE old_name=:o AND new_name=:n LIMIT 1"),
                {"o": old, "n": new}
            )
            if not exists.first():
                await s.execute(
                    _sa_text("INSERT INTO team_renames (old_name,new_name,changed_at,created_by) VALUES(:o,:n,:d,'system')"),
                    {"o": old, "n": new, "d": dt}
                )
        await s.commit()
    print("[team-renames] Seeds aplicados")

# En producción no exponemos la documentación interactiva ni el esquema OpenAPI
# (evita filtrar el mapa completo de la API a usuarios no autenticados).
_IS_PROD = os.getenv("NODE_ENV") == "production"
# La documentación de la API (Swagger/OpenAPI) revela TODOS los endpoints a cualquiera.
# Apagada por defecto en todos los entornos; solo se enciende con CRM_DOCS=1, y nunca en
# producción. Antes se exponía salvo en producción, lo que la dejaba abierta en dev/local.
_DOCS_ON = os.getenv("CRM_DOCS") == "1" and not _IS_PROD

app = FastAPI(
    title="CRM Connecting — Python",
    description="FastAPI — migración completa desde Node.js",
    docs_url="/py-docs" if _DOCS_ON else None,
    redoc_url="/py-redoc" if _DOCS_ON else None,
    openapi_url="/openapi.json" if _DOCS_ON else None,
    lifespan=lifespan,
)

app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# ── CORS ─────────────────────────────────────────────────────────
_CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]
if not _CORS_ORIGINS:
    _CORS_ORIGINS = ["http://localhost:8001", "http://127.0.0.1:8001", "http://localhost:3000"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Compresión gzip ──────────────────────────────────────────────
# Nada se comprimía: /api/leads/bootstrap son ~4,2 MB de JSON que el navegador
# descarga en cada carga de Costumer, y comprimen a ~0,57 MB (−86 %). Afecta
# igual al resto de respuestas JSON y a los .js/.css grandes.
#
# Las rutas SSE quedan FUERA a propósito: comprimir un text/event-stream hace que
# los eventos se queden en el búfer del compresor, y el tiempo real (semáforo,
# notificaciones, chat) deja de llegar al instante. Es un fallo difícil de
# diagnosticar después, así que se excluye por ruta en vez de confiar en que el
# compresor haga flush por cada chunk.
_SSE_PATHS = {"/api/stream", "/api/stream/notificaciones", "/api/chat/stream"}


class _GzipSalvoSSE:
    """GZipMiddleware para todo excepto las rutas SSE."""

    def __init__(self, app, **kwargs):
        self._directo = app
        self._comprimido = GZipMiddleware(app, **kwargs)

    async def __call__(self, scope, receive, send):
        if scope.get("type") == "http" and scope.get("path", "") in _SSE_PATHS:
            await self._directo(scope, receive, send)
        else:
            await self._comprimido(scope, receive, send)


# minimum_size=1000: por debajo de ~1 KB comprimir cuesta más de lo que ahorra.
app.add_middleware(_GzipSalvoSSE, minimum_size=1000, compresslevel=6)

# ── IP real del cliente detrás de nginx (auditoría E2-8) ─────────
# En producción solo nginx (en 127.0.0.1) se conecta a uvicorn, que arranca SIN
# --proxy-headers. Sin esto request.client.host sería SIEMPRE 127.0.0.1: el límite de
# login (3/min por IP) quedaba global —3 fallos de cualquiera bloqueaban el login de
# todos— y las IP de logs/audit.log eran inútiles. Este middleware lee la IP real de
# X-Forwarded-For, PERO solo cuando quien se conecta es 127.0.0.1 (nginx); un cliente
# externo no puede falsificarla porque no habla directo con uvicorn. Es el más externo
# (se añade al final), así el resto —rate limiter, cabeceras, auditoría— ya ve la IP real.
# Requiere que nginx mande la cabecera: proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware  # noqa: E402
app.add_middleware(ProxyHeadersMiddleware, trusted_hosts="127.0.0.1")

# ── Cabeceras de seguridad ───────────────────────────────────────
# Defensa en profundidad para todas las respuestas (incluidas las páginas HTML).
# CSP ACTIVA (modo bloqueo). Antes era sólo "frame-ancestors/object-src/base-uri"
# y esta política vivía en modo reporte; se activó tras recorrer las 42 páginas del
# CRM con un navegador real y comprobar que no produce ni una violación
# (scripts/csp-audit.js repite esa comprobación cuando haga falta).
#
# Lo que aporta frente a la versión anterior:
#   - script-src acotado: un XSS ya no puede traerse código de un host cualquiera.
#   - connect-src 'self': corta la exfiltración: no hay un solo fetch/XHR/EventSource
#     a dominio externo en todo el frontend, así que no rompe nada.
#   - form-action 'self': un XSS tampoco puede postear un formulario a otro dominio.
#
# SIN CDNs de JavaScript. Antes script-src listaba jsdelivr, unpkg, cdnjs,
# code.jquery.com y cdn.tailwindcss.com: cinco terceros con permiso para ejecutar
# código en un CRM con datos de clientes, y ninguna de las etiquetas <script>
# llevaba integrity=, así que ni siquiera se detectaría un fichero alterado. Todas
# esas librerías se descargaron a frontend/vendor/ y las páginas las sirven desde
# el propio dominio. Al no haber origen externo, sobra el SRI: nada puede cambiar
# bajo nuestros pies.
#
# SIN 'unsafe-eval'. Sólo hacía falta por @babel/standalone, que compilaba el JSX
# de lineas/comisiones.html EN EL NAVEGADOR. Ese JSX ahora se precompila
# (scripts/build-comisiones.js) y se sirve como JS plano. Se verificó que ninguna
# librería vendorizada usa eval() ni Function().
#
# SIN 'unsafe-inline' en script-src (01-12-2026): un XSS que logre meter <script> o
# un onclick="…" en la página ya no se ejecuta. Para eso:
#   - los <script> en línea de las páginas están en frontend/js/inline/;
#   - los on*= del HTML fijo se enganchan con data-ev (js/inline/*-ev.js);
#   - los on*= que el JS mete en innerHTML usan CRMAcciones.attr (js/core/acciones.js),
#     que solo llama funciones registradas por la pantalla.
# REGLA: no volver a escribir <script> en línea ni on*= (tampoco generados desde JS):
# el navegador los bloquea en silencio y el botón deja de responder. Usar
# CRMAcciones.attr o addEventListener. tests/test_csp.py lo vigila.
# Los estilos siguen con 'unsafe-inline' (style="…" en todo el frontend): un estilo
# no ejecuta código, así que no abre XSS.
#
# Lo único externo que queda son las tipografías de Google (fonts.googleapis.com /
# fonts.gstatic.com), que no pueden ejecutar JavaScript, y los tiles de los mapas.
#
# Ojo con los falsos positivos al rebarrer el frontend: schemas.openxmlformats.org,
# w3.org y apache.org salen muchísimo, pero son namespaces XML de SheetJS, no
# cargas de red. www.gstatic.com sólo lo cita vendor/model-viewer.min.js, que no
# lo carga ninguna página.
_CSP = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
    "font-src 'self' data: https://fonts.gstatic.com; "
    "img-src 'self' data: blob: https://tiles.stadiamaps.com https://www.gstatic.com "
        "https://*.basemaps.cartocdn.com; "
    "media-src 'self' blob: data:; "
    "worker-src 'self' blob:; "
    "connect-src 'self'; "
    "form-action 'self'; "
    "frame-ancestors 'none'; object-src 'none'; base-uri 'self'"
)

# Modo SOLO-REPORTE para medir el siguiente endurecimiento sin romper nada: el navegador
# avisa por consola de lo que bloquearía. Ahora mide quitar 'unsafe-inline' de style-src.
# Apagado por defecto; se activa con CSP_REPORT_ONLY=1 en el .env.
_CSP_REPORT_ONLY_ACTIVA = os.getenv("CSP_REPORT_ONLY", "0").strip().lower() in ("1", "true", "si", "sí")
_CSP_REPORT_ONLY = _CSP.replace("style-src 'self' 'unsafe-inline' ", "style-src 'self' ")


@app.middleware("http")
async def _security_headers(request: Request, call_next):
    resp = await call_next(request)
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    resp.headers["Content-Security-Policy"] = _CSP
    if _CSP_REPORT_ONLY_ACTIVA:
        resp.headers["Content-Security-Policy-Report-Only"] = _CSP_REPORT_ONLY
    # El CRM no usa ninguna de estas APIs del navegador (se comprobó en todo el
    # frontend), así que se niegan: si un XSS llegara a colarse, no puede pedirlas.
    # `clipboard` NO se bloquea — sí se usa, para copiar datos de leads.
    resp.headers["Permissions-Policy"] = (
        "geolocation=(), camera=(), microphone=(), payment=(), usb=()"
    )
    # Auditoría de llamadas: muestra en un marco el revisor de la PC del auditor
    # (localhost:8777, que necesita el micrófono para «En vivo») y el panel /auditor/
    # (en el CRM local, el panel de prueba de localhost:8010).
    # Solo esta página abre esas puertas; el resto del CRM sigue sin marcos ni micrófono.
    if request.url.path == "/estadisticas/auditoria.html":
        resp.headers["Content-Security-Policy"] = _CSP + (
            "; frame-src 'self' http://localhost:8777 http://127.0.0.1:8777 http://localhost:8010")
        resp.headers["Permissions-Policy"] = (
            'geolocation=(), camera=(), microphone=("http://localhost:8777"), payment=(), usb=()')
    # Aislamiento entre sitios: otra página no puede quedarse con una referencia a esta
    # ventana (COOP) ni incrustar/leer nuestros recursos desde otro dominio (CORP).
    resp.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    resp.headers["Cross-Origin-Resource-Policy"] = "same-origin"
    # Las respuestas de la API traen datos de clientes (nombres, teléfonos, PIN…): que el
    # navegador no las guarde en disco (PCs compartidas del call center). Las que ya fijan
    # su propia caché (imágenes de /api/files…) se respetan.
    if request.url.path.startswith("/api/") and "cache-control" not in resp.headers:
        resp.headers["Cache-Control"] = "no-store"
    if _IS_PROD:
        resp.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return resp

# ── Routers ──────────────────────────────────────────────────────
app.include_router(auth_router.router)
app.include_router(dashboard_router.router)
app.include_router(teams.router)
app.include_router(premios.router)
app.include_router(facturacion.router)
app.include_router(facturacion_lineas.router)
app.include_router(facturacion_lineas_pub.router)
app.include_router(facturacion_externa.router)   # API de solo lectura con llave (resumen diario)
app.include_router(recibos_google.router)
app.include_router(portal.router)
app.include_router(llamadas_ventas_lineas.router)
app.include_router(chat.router)
app.include_router(media.router)
app.include_router(media._upload_alias)
app.include_router(pre_leads.router)
app.include_router(employees_month.router)
app.include_router(bulk_status.router)
app.include_router(users_router.router)
app.include_router(lineas_router.router)
app.include_router(ranking_router.router)
app.include_router(equipo_router.router)
app.include_router(leads_router.router)
app.include_router(init_router.router)
app.include_router(comentarios_router.router)
app.include_router(files_router.router)
app.include_router(avatars_router.router)
app.include_router(misc_router.router)
app.include_router(stream_router.router)
app.include_router(productos_router.router)
app.include_router(catalogos_router.router)
app.include_router(schedule_router.router)
app.include_router(ui_config_router.router)
app.include_router(productividad_bo_router.router)
app.include_router(comisiones_stats_router.router)
app.include_router(permissions_admin_router.router)
app.include_router(ai_chat_router.router)
app.include_router(casos_router.router)
app.include_router(horarios_router.router)
app.include_router(cuadratura_entrada_router.router)
app.include_router(transferencias_router.router)
app.include_router(cxc_xfinity_router.router)
app.include_router(rbac_admin_router.router)
app.include_router(rendimiento_router.router)
app.include_router(tickets_router.router)
app.include_router(promociones_router.router)
app.include_router(promo_video_router.router)
app.include_router(monitoreo_router.router)
app.include_router(calis_router.router)
app.include_router(estadisticas_router.router)
app.include_router(consolidado_router.router)
app.include_router(consolidado_lineas_router.router)
app.include_router(auditoria_router.router)

# ── Archivos estáticos ───────────────────────────────────────────
class _RevalidateStaticFiles(StaticFiles):
    """Sirve assets con Cache-Control: no-cache — el navegador SIEMPRE revalida
    (vía ETag → 304 si no cambió). Así, editar un .js/.css se refleja al recargar
    la página SIN tener que bumpear ?v= en cada archivo HTML. nosniff por seguridad."""
    async def get_response(self, path, scope):
        resp = await super().get_response(path, scope)
        resp.headers["Cache-Control"] = "no-cache"
        resp.headers["X-Content-Type-Options"] = "nosniff"
        return resp


class _CacheableStaticFiles(StaticFiles):
    """Assets que NO cambian salvo que se suba un archivo nuevo: imágenes y las
    librerías de frontend/vendor.

    Starlette pone ETag y Last-Modified pero NO Cache-Control. Sin esa cabecera el
    navegador revalida en CADA navegación: devuelve 304 y no baja los bytes, pero
    paga un viaje de ida y vuelta por imagen y por librería. Con ~20 recursos por
    página y 240 ms de ida y vuelta hasta el EC2, eso era la mayor parte del tiempo
    que tardaba en aparecer la página.

    Una semana con `must-revalidate`: si se reemplaza un archivo, el peor caso es
    que alguien vea el anterior hasta 7 días. Se acepta porque estas imágenes
    cambian con el rediseño de una página, no a diario; si alguna vez hay que
    forzar el cambio antes, se le añade ?v= a la referencia (como ya hace el CSS)
    o se le cambia el nombre.
    """
    async def get_response(self, path, scope):
        resp = await super().get_response(path, scope)
        resp.headers["Cache-Control"] = "public, max-age=604800, must-revalidate"
        resp.headers["X-Content-Type-Options"] = "nosniff"
        return resp


# Condicionales: no crashea si el directorio no existe (ej. un deploy solo-API sin frontend)
# css/js se revalidan siempre (evita la pelea de la caché); images/vendor se cachean.
_static_dirs = {"images": "images", "css": "css", "js": "js", "vendor": "vendor"}
_revalidate_dirs = {"css", "js"}

# Rediseño sólo para administración: los demás reciben la versión clásica de los archivos
# que el rediseño cambió (frontend/_clasico/, ver clasico.py). Sin esa carpeta no hace nada.
from clasico import Clasico, SIN_CACHE as _SIN_CACHE_ROL
_clasico = Clasico(FRONTEND_DIR)


class _RevalidatePorRol(_RevalidateStaticFiles):
    """css/js: como _RevalidateStaticFiles, pero con la versión clásica para quien no es
    administrador en los archivos que el rediseño cambió."""
    def __init__(self, *a, prefijo: str, **kw):
        super().__init__(*a, **kw)
        self.prefijo = prefijo

    async def get_response(self, path, scope):
        rel = f"{self.prefijo}/{path}".replace("\\", "/")   # en Windows StaticFiles da la ruta con «\»
        if _clasico.afecta(rel):
            f = _clasico.archivo(Request(scope), FRONTEND_DIR / rel, rel)
            if f is not None:
                return FileResponse(str(f), headers=_SIN_CACHE_ROL)
            resp = await super().get_response(path, scope)
            for k, v in _SIN_CACHE_ROL.items():
                resp.headers[k] = v
            return resp
        return await super().get_response(path, scope)


for _name, _rel in _static_dirs.items():
    _d = FRONTEND_DIR / _rel
    if _d.exists():
        if _name in _revalidate_dirs:
            app.mount(f"/{_name}", _RevalidatePorRol(directory=str(_d), prefijo=_rel), name=_name)
        else:
            app.mount(f"/{_name}", _CacheableStaticFiles(directory=str(_d)), name=_name)

class _UploadsStaticFiles(StaticFiles):
    """Sirve /uploads SOLO a usuarios con sesión válida.

    Antes era un montaje estático abierto: cualquiera sin autenticar podía leer
    /uploads/files/... (grabaciones de llamadas, documentos, capturas de
    verificación) si conocía o adivinaba el nombre. Proteger /api/files/{id} no
    bastaba, porque _fix_api_file_urls() reescribe imagen_url justo hacia aquí y
    cualquier respuesta de API que devuelva imagen_url filtra el nombre.

    Se comprueba la sesión en get_response en vez de sustituir el montaje por un
    endpoint propio para no perder lo que StaticFiles ya hace bien: peticiones
    Range (streaming de audio/vídeo), ETag y 304. Las URLs no cambian, así que
    las que ya están guardadas en la BD siguen siendo válidas — sin migración.

    Además, contenido activo (html/svg/js/xml) se fuerza como descarga para que
    un archivo subido no pueda ejecutar scripts (XSS almacenado).
    """
    _ACTIVE_TYPES = ("html", "svg", "javascript", "xml")

    @staticmethod
    def _tiene_sesion(scope) -> bool:
        # Mismo orden que deps._get_token: cookie primero, cabecera después.
        request = Request(scope)
        token = request.cookies.get("token")
        if not token:
            auth = request.headers.get("Authorization", "")
            if auth.startswith("Bearer "):
                token = auth[7:]
        return bool(token) and decode_token(token) is not None

    async def get_response(self, path, scope):
        if not self._tiene_sesion(scope):
            return Response(
                content="No autenticado",
                status_code=401,
                headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
            )
        resp = await super().get_response(path, scope)
        resp.headers["X-Content-Type-Options"] = "nosniff"
        # Contenido privado: que no quede en cachés compartidas.
        resp.headers["Cache-Control"] = "private, max-age=86400"
        ctype = resp.headers.get("content-type", "")
        if any(t in ctype for t in self._ACTIVE_TYPES):
            resp.headers["Content-Disposition"] = "attachment"
            resp.headers["Content-Type"] = "application/octet-stream"
        return resp

if UPLOADS_DIR.exists():
    app.mount("/uploads", _UploadsStaticFiles(directory=str(UPLOADS_DIR)), name="uploads")

if COMPONENTS.exists():
    app.mount("/components", _RevalidateStaticFiles(directory=str(COMPONENTS)), name="components")

# Archivos de frontend/agentes/js accesibles en /agentes/js
agentes_js = FRONTEND_DIR / "agentes" / "js"
if agentes_js.exists():
    app.mount("/agentes/js", StaticFiles(directory=str(agentes_js)), name="agentes-js")

# frontend/public (404.html, images extra)
public_dir = FRONTEND_DIR / "public"
if public_dir.exists():
    app.mount("/public", StaticFiles(directory=str(public_dir)), name="public")


# ── App nueva (React, carpeta app/; `npm run build` deja el resultado en app/dist) ──
# Los archivos de app/dist/assets llevan el hash del contenido en el nombre: se guardan en
# caché un año sin volver a preguntar, porque un cambio siempre trae un nombre nuevo.
# index.html, en cambio, nunca se guarda: así cada recarga pide los archivos del último build.
class _AssetsInmutables(StaticFiles):
    async def get_response(self, path, scope):
        resp = await super().get_response(path, scope)
        if resp.status_code == 200:
            resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        resp.headers["X-Content-Type-Options"] = "nosniff"
        return resp


APP_DIST = BASE_DIR / "app" / "dist"
if (APP_DIST / "assets").is_dir():
    app.mount("/app/assets", _AssetsInmutables(directory=str(APP_DIST / "assets")), name="app-assets")


@app.get("/app")
@app.get("/app/{ruta:path}")
async def app_react(ruta: str = ""):
    """Todas las rutas de la app (/app, /app/formulario…) cargan el mismo index.html; el
    enrutador de React decide qué pantalla mostrar. La sesión la comprueba la propia app
    contra /api/auth/verify-server, igual que las páginas clásicas."""
    indice = APP_DIST / "index.html"
    if not indice.is_file():
        return Response("La app no está compilada: corre `npm run build` en app/.", status_code=503,
                        media_type="text/plain; charset=utf-8")
    return FileResponse(str(indice), headers=_NO_CACHE_APP)


_NO_CACHE_APP = {"Cache-Control": "no-cache, no-store, must-revalidate", "Pragma": "no-cache"}

# ── HTML — sirve páginas del frontend ──────────────────────────
# Directorios donde buscar HTML, en orden de prioridad
HTML_DIRS = [
    FRONTEND_DIR,
    FRONTEND_DIR / "public",
    # Bloques (mismo orden que el menú). Van antes de lineas/ porque inicio.html y
    # consolidado.html existen en los dos: /inicio.html sin carpeta es el de residencial.
    FRONTEND_DIR / "ventas",
    FRONTEND_DIR / "estadisticas",
    FRONTEND_DIR / "ranking",
    FRONTEND_DIR / "facturacion",
    FRONTEND_DIR / "admin",
    FRONTEND_DIR / "lineas",
]

def _resolve_within(base: Path, rel: str) -> Path | None:
    """Resuelve base/rel y garantiza que el resultado quede DENTRO de base.

    Defensa contra path traversal (../, rutas absolutas, symlinks): si la ruta
    pedida se sale del directorio permitido, devuelve None en vez de la ruta.
    """
    try:
        candidate = (base / rel).resolve()
    except (ValueError, OSError):
        return None
    if candidate.is_relative_to(base.resolve()):
        return candidate
    return None

def find_html(name: str) -> Path | None:
    if not name.endswith(".html"):
        name += ".html"
    for d in HTML_DIRS:
        candidate = _resolve_within(d, name)
        if candidate and candidate.is_file():
            return candidate
    return None

@app.get("/")
async def root():
    return RedirectResponse(url="/login.html")

@app.head("/")
async def root_head():
    return Response(status_code=200)

_NO_CACHE = {"Cache-Control": "no-cache, no-store, must-revalidate", "Pragma": "no-cache"}


def _pagina(request: Request, f: Path, **kw) -> FileResponse:
    """FileResponse de una página HTML, con la versión clásica si toca (ver clasico.py)."""
    alt = _clasico.respuesta(request, f)
    if alt is not None:
        return alt
    return FileResponse(str(f), headers=dict(_NO_CACHE, Vary="Cookie"), **kw)

# Portal de facturación (routers/facturacion/portal.py): /portal y /portal/ abren su login; inicio.html
# está en frontend/portal/. Facturación y Recibos de Google Ads son las MISMAS páginas que en
# el CRM: dentro de /portal/ funcionan con la sesión del portal (js/portal/portal.js).
_PORTAL_PAGINAS = {
    "facturacion.html": FRONTEND_DIR / "facturacion" / "facturacion.html",
    "recibos-google.html": FRONTEND_DIR / "facturacion" / "recibos-google.html",
}

@app.get("/portal")
@app.get("/portal/")
async def portal_raiz():
    return FileResponse(str(FRONTEND_DIR / "portal" / "index.html"), headers=_NO_CACHE)

@app.get("/portal/{pagina}")
async def portal_pagina(pagina: str):
    f = _PORTAL_PAGINAS.get(pagina) or _resolve_within(FRONTEND_DIR / "portal", pagina)
    if f is None or not f.is_file():
        f = FRONTEND_DIR / "public" / "404.html"
        return FileResponse(str(f), status_code=404, headers=_NO_CACHE)
    return FileResponse(str(f), headers=_NO_CACHE)

@app.get("/inicio")
async def inicio(request: Request):
    f = find_html("ventas/inicio")
    if f:
        return _pagina(request, f)
    return RedirectResponse(url="/login.html")

# ── Mapa de rutas antiguas → nuevas (redirects 301) ─────────────
_LEGACY_REDIRECTS: dict[str, str] = {
    # TEAM LINEAS/ → /lineas/
    "TEAM LINEAS/COSTUMER-LINEAS.html":        "/lineas/costumer.html",
    "TEAM LINEAS/LEAD-LINEAS.html":            "/lineas/lead.html",
    "TEAM LINEAS/INICIO-LINEAS.html":          "/lineas/inicio.html",
    "TEAM LINEAS/FACTURACION-LINEAS.html":     "/lineas/facturacion.html",
    "TEAM LINEAS/COMISIONES-LINEAS.html":      "/lineas/comisiones.html",
    "TEAM LINEAS/ESTADISTICAS-LINEAS.html":    "/lineas/estadisticas.html",
    "TEAM LINEAS/EMPLEADO-LINEAS.html":        "/lineas/empleado-mes.html",
    "TEAM LINEAS/RANKING-LINEAS.html":         "/lineas/ranking.html",
    "TEAM LINEAS/LLAMADAS-VENTAS-LINEAS.html": "/lineas/llamadas-ventas.html",
    "TEAM LINEAS/REGLAS-LINEAS.html":          "/lineas/reglas.html",
    # Rutas raíz antiguas (ver también _MOVIDAS)
    "Costumer.html":               "/ventas/costumer.html",
    "formulario-registro.html":    "/ventas/formulario-registro.html",
    "Estadisticas.html":           "/estadisticas/estadisticas.html",
    "facturacion.html":            "/facturacion/facturacion.html",
    "inicio.html":                 "/ventas/inicio.html",
    "Premios.html":                "/ranking/premios.html",
    "Comisiones.html":             "/facturacion/comisiones.html",
    "Reglas.html":                 "/ranking/reglas.html",
    "El semaforo.html":            "/estadisticas/semaforo.html",
    "empleado-del-mes.html":       "/ranking/empleado-mes.html",
    "historial-agentes.html":      "/residencial/historial-agentes.html",
    "multimedia.html":             "/residencial/multimedia.html",
    "Ranking y Promociones.html":  "/ranking/ranking.html",
    "rankingAgente.html":          "/ranking/ranking.html",  # Ranking de Activaciones eliminado (11-12-2026)
    "Tabla de puntaje.html":       "/ranking/tabla-puntaje.html",
    "llamadas y ventas por team.html": "/ventas/llamadas-ventas.html",
    "lead-lineas.html":            "/lineas/lead.html",
    "costumer-lineas.html":        "/lineas/costumer.html",
    "permisos.html":               "/admin/crear-cuenta.html",
}

# Reorden por bloques (01-12-2026): las páginas de /residencial/ (y Permisos y Horarios, que
# estaban en la raíz) pasaron a una carpeta por bloque del menú. Las direcciones viejas llevan
# a la nueva conservando la consulta (?casos=1…). 302 y no 301: el navegador no lo guarda
# para siempre, así se puede volver atrás sin dejar enlaces rotos.
_MOVIDAS: dict[str, str] = {
    "residencial/costumer.html": "/ventas/costumer.html",
    "residencial/formulario-registro.html": "/ventas/formulario-registro.html",
    "residencial/inicio.html": "/ventas/inicio.html",
    "residencial/llamadas-ventas.html": "/ventas/llamadas-ventas.html",
    "residencial/promociones-validas.html": "/ventas/promociones-validas.html",
    "residencial/transferencia.html": "/ventas/transferencia.html",
    "residencial/auditoria.html": "/estadisticas/auditoria.html",
    "residencial/consolidado.html": "/estadisticas/consolidado.html",
    "residencial/estadisticas.html": "/estadisticas/estadisticas.html",
    "residencial/monitoreo.html": "/estadisticas/monitoreo.html",
    "residencial/productividad-bo.html": "/estadisticas/productividad-bo.html",
    "residencial/productividad.html": "/estadisticas/productividad.html",
    "residencial/semaforo.html": "/estadisticas/semaforo.html",
    "residencial/empleado-mes.html": "/ranking/empleado-mes.html",
    "residencial/premios.html": "/ranking/premios.html",
    "residencial/ranking-agente.html": "/ranking/ranking.html",
    "ranking/ranking-agente.html": "/ranking/ranking.html",  # página eliminada (11-12-2026)
    "residencial/ranking.html": "/ranking/ranking.html",
    "residencial/reglas.html": "/ranking/reglas.html",
    "residencial/tabla-puntaje.html": "/ranking/tabla-puntaje.html",
    "residencial/comisiones.html": "/facturacion/comisiones.html",
    "residencial/facturacion.html": "/facturacion/facturacion.html",
    "residencial/portal-usuarios.html": "/facturacion/portal-usuarios.html",
    "residencial/recibos-google.html": "/facturacion/recibos-google.html",
    "crear-cuenta.html": "/admin/crear-cuenta.html",
    "horarios.html": "/admin/horarios.html",
    "residencial/tiempo-laboral.html": "/admin/tiempo-laboral.html",
}

# Páginas apagadas por ahora: redirigen a inicio con 302 (no 301, que el navegador guarda
# para siempre y estorbaría al volver a activarlas). Los archivos siguen en frontend/.
_PAGINAS_DESACTIVADAS: dict[str, str] = {
    "chat.html": "/ventas/inicio.html",   # 26-10-2026, ver js/layout/sidebar.js
    "ventas/llamadas-ventas.html": "/ventas/inicio.html",   # 15-12-2026: página eliminada
}

# Pantallas ya migradas a la app React (app/): la página vieja redirige a la nueva. El login,
# los menús viejos y los marcadores siguen enlazando a la página vieja; así todos llegan a la
# nueva sin tocar cada enlace. El archivo viejo sigue en frontend/ hasta que se dé por buena:
# para volver atrás basta con quitar su línea de aquí.
# Vacío desde el 15-dic-2026: se volvió a las páginas de frontend/ (la app React quedó en pausa).
_MIGRADAS_A_APP: dict[str, str] = {}


@app.get("/{page:path}")
async def serve_page(page: str, request: Request):
    page_lower = page.lower()
    destino_app = _MIGRADAS_A_APP.get(page_lower.removesuffix(".html") + ".html")
    if destino_app and (APP_DIST / "index.html").is_file():
        return RedirectResponse(url=destino_app, status_code=302)
    if page_lower.removesuffix(".html") + ".html" in _PAGINAS_DESACTIVADAS:
        return RedirectResponse(url=_PAGINAS_DESACTIVADAS[page_lower.removesuffix(".html") + ".html"], status_code=302)

    # 0. Revisar mapa de redirects legacy (case-insensitive)
    for old, new in _LEGACY_REDIRECTS.items():
        if page_lower == old.lower():
            return RedirectResponse(url=new, status_code=301)

    nueva = _MOVIDAS.get(page_lower.removesuffix(".html") + ".html")
    if nueva:
        q = request.url.query
        return RedirectResponse(url=nueva + (f"?{q}" if q else ""), status_code=302)

    # Auditoría de llamadas: solo Monitoreo (auditoria_acceso.py), aunque escriban la dirección.
    if page_lower.removesuffix(".html") == "estadisticas/auditoria":
        try:
            from deps import current_user as _cu
            _u = await _cu(request, Response())
        except Exception:
            return RedirectResponse(url="/login.html")
        if not auditoria_acceso.puede_ver(_u):
            return RedirectResponse(url="/ventas/inicio.html", status_code=302)

    # 1. Intentar como archivo HTML exacto (con contención anti-traversal)
    for d in HTML_DIRS:
        candidate = _resolve_within(d, page)
        if candidate and candidate.is_file():
            return _pagina(request, candidate)

    # 2. Intentar añadiendo .html
    f = find_html(page)
    if f:
        return _pagina(request, f)

    # 3. Fallback — 404
    not_found = FRONTEND_DIR / "public" / "404.html"
    if not_found.is_file():
        return FileResponse(str(not_found), status_code=404, headers=_NO_CACHE)

    return Response(content="404 — Página no encontrada", status_code=404)
