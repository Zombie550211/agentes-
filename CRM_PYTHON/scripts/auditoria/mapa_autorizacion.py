"""Mapa de autorización de la API: qué comprueba cada endpoint.

Uso (desde la raíz del repo):
    python CRM_PYTHON/scripts/auditoria/mapa_autorizacion.py [CRM_PYTHON] [--solo-sin-permiso]

Para cada @router.<método>(…) de CRM_PYTHON/routers/ indica:
  sesion   — si exige usuario (Depends(current_user) u otra dependencia de sesión)
  permiso  — si llama a algo que restringe por rol/permiso (rbac.tiene, _es_admin…, require_*)
  alcance  — si filtra por dueño/team/mercado (lead_visible, _user_scope_clause, mi_team…)
  id       — si recibe un identificador en la ruta ({lead_id}, {id}…): candidato a IDOR

Es una heurística por nombres: sirve para decidir QUÉ revisar a mano, no para dar por
bueno un endpoint. Las listas de nombres están abajo; ampliarlas si el código usa otros.
"""
import ast
import re
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
args = [a for a in sys.argv[1:] if not a.startswith("--")]
base = Path(args[0] if args else "CRM_PYTHON") / "routers"
SOLO = "--solo-sin-permiso" in sys.argv

SESION = re.compile(r"current_user|rbac\.requiere|solo_admin|get_current_user|require_|admin_o_portal|_verificar_clave|portal_user|verify_api_key|_auth_externa|api_key")
PERMISO = re.compile(
    r"rbac\.tiene|rbac\.requiere|requiere\(|solo_admin|_solo_|tiene_permiso|require_|_es_admin|_is_admin|es_admin|_admin_only|_solo_admin|is_admin|"
    r"_es_administrador|_es_supervisor|_is_supervisor|_is_admin_or_bo|admin_o_portal|_puede|puede_|"
    r"HTTPException\(\s*403|status_code\s*=\s*403|role\s*(==|in|not in)|ROLES_|_verificar_clave|permissions\.")
ALCANCE = re.compile(
    r"lead_visible|fila_visible|_user_scope_clause|_owner_where|_mercado_restrict|mi_team|_mi_team|"
    r"user\.get\(\s*['\"](id|username|team)['\"]\s*\)|user\[['\"](id|username|team)['\"]\]|_agente_marcable|scope")

# Funciones guardia: cualquier función del backend que lance un 403 o compruebe
# permisos. Si un endpoint llama a una de ellas, cuenta como control de acceso.
# Se repite hasta que no aparezcan nuevas (una guardia puede llamar a otra).
GUARDIA_DIRECTA = re.compile(r"HTTPException\(\s*(status_code\s*=\s*)?403|rbac\.tiene|rbac\.requiere")
_cuerpos = {}
for f in base.parent.rglob("*.py"):
    if {".venv", "tests", "__pycache__"} & set(f.parts):
        continue
    s = f.read_text(encoding="utf-8")
    for n in ast.walk(ast.parse(s)):
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
            _cuerpos.setdefault(n.name, []).append(ast.get_source_segment(s, n) or "")
GUARDIAS = {n for n, cs in _cuerpos.items() if any(GUARDIA_DIRECTA.search(c) for c in cs)}
while True:
    patron = re.compile(r"\b(" + "|".join(map(re.escape, GUARDIAS)) + r")\s*\(")
    nuevas = {n for n, cs in _cuerpos.items() if n not in GUARDIAS and any(patron.search(c) for c in cs)
              and not any(re.search(r"@router\.", c) for c in cs)}
    if not nuevas:
        break
    GUARDIAS |= nuevas
LLAMA_GUARDIA = re.compile(r"\b(" + "|".join(map(re.escape, GUARDIAS)) + r")\s*\(")

filas = []
for f in sorted(base.rglob("*.py")):
    src = f.read_text(encoding="utf-8")
    arbol = ast.parse(src)
    prefijo = ""
    m = re.search(r"APIRouter\([^)]*prefix\s*=\s*['\"]([^'\"]+)", src)
    if m:
        prefijo = m.group(1)
    for nodo in ast.walk(arbol):
        if not isinstance(nodo, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        for d in nodo.decorator_list:
            if not (isinstance(d, ast.Call) and isinstance(d.func, ast.Attribute)
                    and d.func.attr in ("get", "post", "put", "patch", "delete")):
                continue
            ruta = d.args[0].value if d.args and isinstance(d.args[0], ast.Constant) else "?"
            cuerpo = ast.get_source_segment(src, nodo) or ""
            firma = cuerpo.split(":\n", 1)[0]
            # La propia función del endpoint no cuenta como «llamada a guardia».
            cuerpo_sin_def = cuerpo.split(":\n", 1)[-1]
            guardia = bool(LLAMA_GUARDIA.search(cuerpo_sin_def) or LLAMA_GUARDIA.search(firma.split("(", 1)[-1]))
            filas.append({
                "metodo": d.func.attr.upper(),
                "ruta": prefijo + ruta,
                "archivo": f"{f.relative_to(base.parent).as_posix()}:{nodo.lineno}",
                "sesion": bool(SESION.search(firma) or SESION.search(cuerpo[:400])),
                "permiso": bool(PERMISO.search(cuerpo)) or guardia,
                "alcance": bool(ALCANCE.search(cuerpo)),
                "id": bool(re.search(r"\{[a-z_]*id[a-z_]*\}", ruta)),
            })

def marca(b):
    return "sí" if b else "—"

print(f"{len(filas)} endpoints\n")
print(f"{'MÉTODO':6} {'RUTA':52} {'sesión':6} {'permiso':7} {'alcance':7} {'id':3}  ARCHIVO")
for r in sorted(filas, key=lambda r: (r["permiso"], r["alcance"], r["ruta"])):
    if SOLO and r["permiso"]:
        continue
    print(f"{r['metodo']:6} {r['ruta'][:52]:52} {marca(r['sesion']):6} {marca(r['permiso']):7} "
          f"{marca(r['alcance']):7} {marca(r['id']):3}  {r['archivo']}")
sin = [r for r in filas if not r["permiso"] and not r["alcance"]]
print(f"\nSin permiso NI alcance (cualquier usuario con sesión): {len(sin)}")
print(f"Con id en la ruta y sin permiso ni alcance (revisar IDOR): {sum(r['id'] for r in sin)}")
