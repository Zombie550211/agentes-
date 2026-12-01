"""Autorización de la API: hallazgos de la Etapa 2 de la auditoría (docs/auditoria-seguridad/).

No necesitan base de datos: el usuario se simula con dependency_overrides y, donde hace
falta, la sesión de base de datos con un doble que devuelve filas fijas.
"""
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

import deps
import main

AGENTE = {"id": "7", "username": "ana", "role": "Agente", "team": "TEAM A"}
ADMIN = {"id": "1", "username": "jefa", "role": "Administrador", "team": "ADMINISTRACION"}


def _cliente_como(user):
    main.app.dependency_overrides[deps.current_user] = lambda: user
    return TestClient(main.app)


def teardown_function():
    main.app.dependency_overrides.clear()


def _rutas():
    for r in main.app.routes:
        if isinstance(r, APIRoute):
            for m in r.methods - {"HEAD", "OPTIONS"}:
                yield m, r.path, f"{r.endpoint.__module__}.{r.endpoint.__name__}"


# E2-1, E2-2, E2-5: endpoints muertos que exponían teléfonos y clientes de toda la empresa.
RETIRADAS = {
    ("GET", "/api/equipos/telefonos"),
    ("POST", "/api/equipos/comparar-telefonos"),
    ("GET", "/api/equipos/debug"),
    ("GET", "/api/equipos/test"),
}


def test_endpoints_retirados_no_vuelven():
    vivas = {(m, p) for m, p, _ in _rutas()}
    assert not (RETIRADAS & vivas), f"Volvieron rutas retiradas por la auditoría: {RETIRADAS & vivas}"


# E2-4: con rutas duplicadas gana la primera registrada; si se reordenan los routers,
# podría activarse una versión sin los controles de la otra.
def test_sin_rutas_duplicadas():
    vistas: dict = {}
    dup = []
    for m, p, fn in _rutas():
        if (m, p) in vistas:
            dup.append(f"{m} {p}: {vistas[(m, p)]} y {fn}")
        vistas[(m, p)] = fn
    assert not dup, "Rutas definidas dos veces:\n" + "\n".join(dup)


# E2-3: teléfonos y nombres de todos los clientes, solo para quien ve todos los equipos.
def test_phones_unified_prohibido_para_agente():
    r = _cliente_como(AGENTE).get("/api/phones-unified")
    assert r.status_code == 403


# E2-6: la lista de usuarios no entrega correos ni permisos a cualquiera.
class _Resultado:
    def __init__(self, filas):
        self._filas = filas

    def mappings(self):
        return self

    def all(self):
        return self._filas


class _SesionFalsa:
    FILAS = [{"id": 1, "username": "jefa", "name": "Jefa", "email": "jefa@empresa.com",
              "role": "Administrador", "team": "ADMINISTRACION", "supervisor": None,
              "avatar_url": None, "permissions": '["admin:full"]', "active": 1}]

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    async def execute(self, *a, **k):
        return _Resultado([dict(f) for f in self.FILAS])


def _agentes_como(user, monkeypatch):
    import routers.admin.users as users_router
    monkeypatch.setattr(users_router, "AsyncSessionLocal", _SesionFalsa)
    r = _cliente_como(user).get("/api/users/agents")
    assert r.status_code == 200, r.text
    return r.json()["agents"]


def test_users_agents_sin_correo_ni_permisos_para_agente(monkeypatch):
    (u,) = _agentes_como(AGENTE, monkeypatch)
    assert u["username"] == "jefa"
    assert "email" not in u and "permissions" not in u


def test_users_agents_completo_para_admin(monkeypatch):
    (u,) = _agentes_como(ADMIN, monkeypatch)
    assert u["email"] == "jefa@empresa.com"
    assert "permissions" in u


# E2-9: Estadísticas/Ranking de Líneas abarcan a todos los clientes: sin datos del cliente.
def test_lineas_stats_sin_datos_del_cliente():
    from routers.lineas.lineas import _STATS_COLS
    cols = {c.strip() for c in _STATS_COLS.split(",")}
    assert not cols & {"nombre_cliente", "telefono_principal", "telefono_alt", "direccion",
                       "numero_cuenta", "pin_seguridad"}


# E2-11, E2-12: datos de toda la empresa solo para quien tiene el permiso.
def test_listados_de_toda_la_empresa_prohibidos_para_agente():
    c = _cliente_como(AGENTE)
    for url in ("/api/dashboard/actividades", "/api/comisiones/agents", "/api/comisiones/agentes-mes"):
        assert c.get(url).status_code == 403, url


# E2-10: la Agenda de inicio muestra las ventas de todos, pero el cliente solo si es suyo.
class _SesionVentasDia(_SesionFalsa):
    FILAS = [
        {"nombre_cliente": "CLIENTE DE ANA", "agente": "ana", "team": "TEAM A", "created_at": None},
        {"nombre_cliente": "CLIENTE AJENO", "agente": "pedro", "team": "TEAM B", "created_at": None},
    ]


def _ventas_dia_como(user, monkeypatch):
    import routers.ventas.dashboard as dash
    monkeypatch.setattr(dash, "AsyncSessionLocal", _SesionVentasDia)
    r = _cliente_como(user).get("/api/dashboard/ventas-dia?fecha=2026-12-01")
    assert r.status_code == 200, r.text
    return [v["cliente"] for v in r.json()["ventas"]]


def test_ventas_dia_agente_solo_ve_sus_clientes(monkeypatch):
    assert _ventas_dia_como(AGENTE, monkeypatch) == ["CLIENTE DE ANA", "Cliente de otro equipo"]


def test_ventas_dia_admin_ve_todos(monkeypatch):
    assert _ventas_dia_como(ADMIN, monkeypatch) == ["CLIENTE DE ANA", "CLIENTE AJENO"]


# E2-13: montos de comisión de Líneas: el agente solo el suyo, el supervisor su team,
# quien gestiona comisiones todos.
class _SesionComisionesLineas(_SesionFalsa):
    FILAS = [
        {"nombre": "ana", "ventas": 3, "lineas_total": 4, "lineas_wireless": 1, "puntos": 2},
        {"nombre": "pedro", "ventas": 5, "lineas_total": 9, "lineas_wireless": 0, "puntos": 4},
        {"nombre": "luis", "ventas": 1, "lineas_total": 1, "lineas_wireless": 0, "puntos": 1},
    ]


def _comisiones_lineas_como(user, monkeypatch):
    import routers.ventas.leads as leads
    import routers.lineas.lineas as lineas

    async def _teams():
        return [{"team": "TEAM A", "token": "a", "label": "A",
                 "agents": [{"name": "ana", "username": "ana"}, {"name": "luis", "username": "luis"}]},
                {"team": "TEAM B", "token": "b", "label": "B",
                 "agents": [{"name": "pedro", "username": "pedro"}]}]
    monkeypatch.setattr(leads, "AsyncSessionLocal", _SesionComisionesLineas)
    monkeypatch.setattr(lineas, "get_lineas_teams", _teams)
    r = _cliente_como(user).get("/api/comisiones/agentes-lineas?month=2026-12")
    assert r.status_code == 200, r.text
    return sorted(x["nombre"] for x in r.json()["data"])


def test_comisiones_lineas_agente_solo_la_suya(monkeypatch):
    assert _comisiones_lineas_como(AGENTE, monkeypatch) == ["ana"]


def test_comisiones_lineas_supervisor_su_team(monkeypatch):
    sup = {"id": "8", "username": "sup_a", "role": "Supervisor Team Lineas", "team": "TEAM A"}
    assert _comisiones_lineas_como(sup, monkeypatch) == ["ana", "luis"]


def test_comisiones_lineas_admin_todas(monkeypatch):
    assert _comisiones_lineas_como(ADMIN, monkeypatch) == ["ana", "luis", "pedro"]


# E2-7: la IP de auditoría no se toma de una cabecera que pone el cliente.
def test_ip_de_horarios_ignora_x_forwarded_for():
    from starlette.requests import Request
    from routers.admin.horarios import _ip
    req = Request({"type": "http", "headers": [(b"x-forwarded-for", b"6.6.6.6, 10.0.0.1")],
                   "client": ("203.0.113.9", 5555)})
    assert _ip(req) == "203.0.113.9"
