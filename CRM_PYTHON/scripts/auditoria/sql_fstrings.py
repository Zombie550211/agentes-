"""Lista las consultas SQL armadas con f-string y lo que interpolan.

Uso (desde la raíz del repo):  python CRM_PYTHON/scripts/auditoria/sql_fstrings.py [CRM_PYTHON]

Un f-string en text()/execute() solo es inyección SQL si alguna {expresión} trae texto
del usuario sin pasar por una lista blanca. Este script no decide eso: lista cada
expresión con su archivo y línea para revisarla a mano (Etapa 2 de la auditoría).
"""
import ast
import sys
from collections import defaultdict
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
base = Path(sys.argv[1] if len(sys.argv) > 1 else "CRM_PYTHON")
por_expr = defaultdict(list)
total = 0

for f in sorted(base.rglob("*.py")):
    if {".venv", "tests", "__pycache__"} & set(f.parts):
        continue
    try:
        arbol = ast.parse(f.read_text(encoding="utf-8"))
    except SyntaxError:
        continue
    for nodo in ast.walk(arbol):
        if not isinstance(nodo, ast.Call):
            continue
        nombre = getattr(nodo.func, "id", None) or getattr(nodo.func, "attr", None)
        if nombre not in ("text", "execute") or not nodo.args:
            continue
        arg = nodo.args[0]
        if not isinstance(arg, ast.JoinedStr):
            continue
        total += 1
        for parte in arg.values:
            if isinstance(parte, ast.FormattedValue):
                expr = ast.unparse(parte.value)
                por_expr[expr].append(f"{f.relative_to(base).as_posix()}:{nodo.lineno}")

print(f"{total} consultas con f-string; {len(por_expr)} expresiones distintas interpoladas\n")
for expr, sitios in sorted(por_expr.items(), key=lambda kv: (-len(kv[1]), kv[0])):
    print(f"{{{expr}}}  ×{len(sitios)}")
    for s in sitios[:6]:
        print(f"    {s}")
    if len(sitios) > 6:
        print(f"    … y {len(sitios) - 6} más")
