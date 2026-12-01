"""Quita funciones (con sus decoradores) y asignaciones de nivel módulo de un archivo Python.

Uso:  python quitar_endpoints.py <archivo.py> <nombre> [<nombre> …]

Usa el árbol de sintaxis (ast): corta desde el primer decorador hasta la última línea de
la función, sin depender de buscar texto. Usado en la Etapa 2 para retirar endpoints
muertos que exponían datos (E2-1, E2-2, E2-4, E2-5). Falla si algún nombre no existe.
"""
import ast
import sys
from pathlib import Path

ruta = Path(sys.argv[1])
nombres = set(sys.argv[2:])
src = ruta.read_text(encoding="utf-8")
lineas = src.split("\n")
arbol = ast.parse(src)

cortes, hallados = [], set()
for nodo in arbol.body:
    nombre = None
    if isinstance(nodo, (ast.FunctionDef, ast.AsyncFunctionDef)):
        nombre = nodo.name
        ini = min([d.lineno for d in nodo.decorator_list] + [nodo.lineno])
    elif isinstance(nodo, ast.Assign) and len(nodo.targets) == 1 and isinstance(nodo.targets[0], ast.Name):
        nombre = nodo.targets[0].id
        ini = nodo.lineno
    if nombre in nombres:
        hallados.add(nombre)
        cortes.append((ini, nodo.end_lineno))

faltan = nombres - hallados
if faltan:
    sys.exit(f"{ruta}: no se encontró {sorted(faltan)}")

for ini, fin in sorted(cortes, reverse=True):
    # Quitar también las líneas en blanco que quedan sobrando antes del bloque.
    while ini > 1 and not lineas[ini - 2].strip() and (ini < 3 or not lineas[ini - 3].strip()):
        ini -= 1
    del lineas[ini - 1:fin]

nuevo = "\n".join(lineas)
compile(nuevo, str(ruta), "exec")   # si queda mal, no se escribe
ruta.write_text(nuevo, encoding="utf-8", newline="")
print(f"{ruta}: quitados {sorted(hallados)}")
