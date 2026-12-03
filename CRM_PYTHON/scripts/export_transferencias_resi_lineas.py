"""Exporta a Excel las transferencias de llamadas de Residencial → Líneas.

Pensado para correrse EN PRODUCCIÓN (EC2), donde la BD es accesible. Usa la misma
conexión del CRM (database_mysql, que lee el .env del propio EC2). Solo LEE datos.

Uso (desde CRM_PYTHON/, con el venv del proyecto):
    .venv/bin/python scripts/export_transferencias_resi_lineas.py
    # opcional, acotar por fecha (hora El Salvador, sobre created_at):
    .venv/bin/python scripts/export_transferencias_resi_lineas.py --desde 2026-11-01 --hasta 2026-11-30

Escribe:  transferencias_residencial_lineas_<AAAA-MM-DD>.xlsx  en el directorio actual.
"""
import argparse
import asyncio
import os
import sys
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from sqlalchemy import text  # noqa: E402
from database_mysql import AsyncSessionLocal  # noqa: E402

COLUMNAS = [
    ("id",                 "ID"),
    ("fecha",              "Fecha transferencia"),
    ("agente_residencial", "Agente Residencial (transfirió)"),
    ("team_residencial",   "Team Residencial"),
    ("nombre_cliente",     "Cliente"),
    ("telefono",           "Teléfono"),
    ("direccion",          "Dirección"),
    ("motivo",             "Motivo"),
    ("team_lineas",        "Team Líneas (recibió)"),
    ("agente_lineas",      "Agente Líneas (recibió)"),
    ("resultado",          "Resultado"),
    ("resultado_nota",     "Nota del resultado"),
    ("resultado_fecha",    "Fecha resultado"),
    ("resultado_por",      "Cerrada por"),
    ("lineas",             "Líneas vendidas"),
    ("valor_linea",        "Valor por línea"),
    ("reasignada_de",      "Reasignada de"),
    ("reasignada_por",     "Reasignada por"),
]

RESULTADO_ETIQUETA = {
    "completada": "Venta completada", "fraude": "Fraude", "balance": "Balance",
    "pago_full": "Pago full", "no_interesado": "No interesado",
    "seguimiento": "En seguimiento", "no_realizada": "No realizada",
}


async def leer(desde: str, hasta: str, solo_ventas: bool = False) -> list[dict]:
    where = ["t.seccion_origen = 'residencial'"]
    params: dict = {}
    if solo_ventas:
        where.append("t.resultado = 'completada'")
    if desde:
        where.append("t.created_at >= :desde")
        params["desde"] = f"{desde} 00:00:00"
    if hasta:
        where.append("t.created_at <= :hasta")
        params["hasta"] = f"{hasta} 23:59:59"
    sql = f"""
        SELECT t.id,
               DATE_FORMAT(t.created_at, '%Y-%m-%d %H:%i') AS fecha,
               t.created_by_nombre AS agente_residencial,
               t.created_by_team   AS team_residencial,
               t.nombre_cliente, t.telefono, t.direccion, t.motivo,
               t.team_destino          AS team_lineas,
               t.agente_destino_nombre AS agente_lineas,
               t.resultado, t.resultado_nota,
               DATE_FORMAT(t.resultado_at, '%Y-%m-%d %H:%i') AS resultado_fecha,
               t.resultado_por, t.lineas, t.valor_linea,
               t.reasignada_de, t.reasignada_por
        FROM transferencias_llamadas t
        WHERE {' AND '.join(where)}
        ORDER BY t.created_at DESC
    """
    async with AsyncSessionLocal() as s:
        r = await s.execute(text(sql), params)
        filas = [dict(x) for x in r.mappings().all()]
    for f in filas:
        f["resultado"] = RESULTADO_ETIQUETA.get(f.get("resultado") or "", f.get("resultado") or "(sin cerrar)")
        if f.get("valor_linea") is not None:
            f["valor_linea"] = float(f["valor_linea"])
    return filas


def escribir_xlsx(filas: list[dict], ruta: str) -> None:
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from openpyxl.utils import get_column_letter

    wb = Workbook()
    ws = wb.active
    ws.title = "Residencial → Líneas"

    azul = PatternFill("solid", fgColor="1F4E78")
    blanco = Font(bold=True, color="FFFFFF")
    _linea = Side(style="thin", color="E0E0E0")
    borde = Border(left=_linea, right=_linea, top=_linea, bottom=_linea)

    # Encabezado
    ws.append([et for _, et in COLUMNAS])
    for c, _ in enumerate(COLUMNAS, start=1):
        cell = ws.cell(row=1, column=c)
        cell.fill = azul
        cell.font = blanco
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = borde
    ws.row_dimensions[1].height = 32

    # Filas
    for f in filas:
        ws.append([f.get(k) for k, _ in COLUMNAS])
    for row in ws.iter_rows(min_row=2, max_row=ws.max_row, max_col=len(COLUMNAS)):
        for cell in row:
            cell.border = borde
            cell.alignment = Alignment(vertical="top", wrap_text=True)

    # Anchos de columna aproximados
    anchos = {"ID": 8, "Fecha transferencia": 17, "Cliente": 22, "Teléfono": 14,
              "Dirección": 30, "Motivo": 28, "Nota del resultado": 30}
    for i, (_, et) in enumerate(COLUMNAS, start=1):
        ws.column_dimensions[get_column_letter(i)].width = anchos.get(et, 20)

    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(COLUMNAS))}{ws.max_row}"
    wb.save(ruta)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--desde", default="", help="AAAA-MM-DD (inclusive)")
    ap.add_argument("--hasta", default="", help="AAAA-MM-DD (inclusive)")
    ap.add_argument("--solo-ventas", action="store_true",
                    help="Solo transferencias con Venta completada")
    args = ap.parse_args()

    filas = asyncio.run(leer(args.desde, args.hasta, args.solo_ventas))
    sufijo = "_ventas" if args.solo_ventas else ""
    ruta = f"transferencias_residencial_lineas{sufijo}_{date.today().isoformat()}.xlsx"
    try:
        escribir_xlsx(filas, ruta)
    except ModuleNotFoundError:
        print("Falta openpyxl. Instálalo en el venv:  .venv/bin/pip install openpyxl", file=sys.stderr)
        sys.exit(1)
    print(f"OK: {len(filas)} transferencias -> {ruta}")


if __name__ == "__main__":
    main()
