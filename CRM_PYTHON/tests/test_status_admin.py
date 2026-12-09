"""Status de la vista de administradores en Clientes (8-dic-2026): Reasignada y Reprogramada
pendiente («pending_rp»). La pantalla solo los ofrece al Administrador; el servidor lo exige
en toda ruta que escribe leads.status (rbac.exigir_status_admin)."""
import pytest
from fastapi import HTTPException

import estado_comision as ec
import rbac


@pytest.mark.parametrize("rol", ["Administrador", "admin"])
@pytest.mark.parametrize("status", ["reasignada", "pending_rp", "REASIGNADA", " Pending_RP "])
def test_admin_puede_poner_status_de_admin(rol, status):
    rbac.exigir_status_admin({"role": rol}, status)   # no lanza


@pytest.mark.parametrize("rol", ["Supervisor", "Rol_icon", "Backoffice", "Agente", "Supervisor_lineas", ""])
@pytest.mark.parametrize("status", ["reasignada", "pending_rp", "REASIGNADA"])
def test_otros_roles_no_pueden_poner_status_de_admin(rol, status):
    with pytest.raises(HTTPException) as e:
        rbac.exigir_status_admin({"role": rol}, status)
    assert e.value.status_code == 403


@pytest.mark.parametrize("status", ["pending", "completed", "hold", "cancelled", "REPRO", "", None])
def test_status_normales_no_se_bloquean(status):
    rbac.exigir_status_admin({"role": "Supervisor"}, status)   # no lanza


def test_permiso_por_defecto_solo_administrador():
    assert rbac.tiene("Administrador", "ventas.status_administrador")
    for rol in ("Supervisor", "Rol_icon", "Backoffice", "Agente"):
        assert not rbac.tiene(rol, "ventas.status_administrador")


def test_reprogramada_pendiente_cuenta_como_pending_no_como_repro():
    # Si llevara «repro» el backend la tomaría por venta REPROCESADA (no cuenta).
    assert ec.grupo("pending_rp") == "pending"
    assert "repro" not in "pending_rp"
