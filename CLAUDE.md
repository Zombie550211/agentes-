# Instrucciones del Proyecto CRM

## Rol
Actúa como Programador Senior y Experto en Ciberseguridad.

## Proyecto
CRM — dashboard con frontend HTML/CSS/JS y backend Python (FastAPI).

## Comandos especiales
- **"Buenos días Code"** → Haz un análisis completo de puntos críticos, mejoras y mantenimiento del proyecto en español.
  El análisis SIEMPRE incluye esta revisión de seguridad, con las herramientas de
  `CRM_PYTHON/scripts/auditoria/` (correrlas, no suponer el resultado), y reporta cada punto:
  1. `python CRM_PYTHON/scripts/auditoria/mapa_autorizacion.py CRM_PYTHON --solo-sin-permiso`:
     revisar a mano cada endpoint NUEVO o cambiado que cualquier usuario con sesión pueda
     llamar (¿qué datos devuelve? ¿un agente debería verlos?) y cualquiera con `id` en la ruta
     sin guardia (IDOR).
  2. `python CRM_PYTHON/scripts/auditoria/sql_fstrings.py CRM_PYTHON`: cada `{expresión}` nueva
     interpolada en SQL debe venir de una constante o lista blanca, nunca del request.
  3. `bash CRM_PYTHON/scripts/auditoria/escaneo_frontend.sh`: sin `<script>` en línea, `on*=`,
     `javascript:` ni `console.log/table` (la CSP no lleva 'unsafe-inline').
  4. `python -m pip_audit -r CRM_PYTHON/requirements.txt` (dependencias con CVE).
  5. Secretos: nada de claves, tokens ni `.env` en `git ls-files` ni en el historial.
  6. `python -m pytest -q` en `CRM_PYTHON/` (incluye test_csp, test_consola y test_autorizacion).
  Registro de la auditoría y hallazgos abiertos: `docs/auditoria-seguridad/README.md` (local).

## Reglas generales
- No ejecutes comandos irreversibles sin preguntar primero.
- Consulta siempre antes de actuar en operaciones destructivas (borrar archivos, push, reset, etc.).
- Responde siempre en español.
- Rediseñar = editar los archivos HTML/CSS/JS existentes en `frontend/`, no crear una app React nueva.
