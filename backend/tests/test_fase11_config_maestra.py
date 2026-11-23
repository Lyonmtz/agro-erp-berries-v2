"""
Pruebas de integracion Fase 11:
  - Configuracion Maestra: Usuarios, Roles y Matriz RBAC (/api/v1/config-maestra/seguridad)
  - Parametros Generales Editables (Horarios RH, Expedientes, Costos Operativos)
  - Resumen seguro / fail-closed de Merqry (/api/v1/config-maestra/merqry-resumen)
"""

import pytest
from httpx import AsyncClient


async def _login_admin(client: AsyncClient) -> dict[str, str]:
    resp = await client.post(
        "/api/v1/auth/login",
        json={"username": "admin.dir", "password": "AdminBerries2026!"},
    )
    assert resp.status_code == 200, resp.text
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


@pytest.mark.asyncio
async def test_fase11_config_maestra_usuarios_matriz_rbac_parametros_y_merqry(
    async_client: AsyncClient,
):
    headers = await _login_admin(async_client)

    # 1) Consultar matriz de seguridad y usuarios
    r_seg = await async_client.get("/api/v1/config-maestra/seguridad", headers=headers)
    assert r_seg.status_code == 200, r_seg.text
    seg = r_seg.json()
    assert len(seg["usuarios"]) >= 1
    assert len(seg["roles"]) >= 4
    assert len(seg["permisos"]) >= 10

    # 2) Crear usuario nuevo (username test.*) y verificar toggle activo
    r_u = await async_client.post(
        "/api/v1/config-maestra/usuarios",
        headers=headers,
        json={
            "username": "test.config.rh",
            "nombre_completo": "Usuario Prueba Config RH",
            "password": "Password2026!",
            "rol_codigo": "JEFE_RH",
            "empresa_clave": "NFA",
        },
    )
    assert r_u.status_code == 201, r_u.text
    uid = r_u.json()["id"]

    r_tog = await async_client.patch(
        f"/api/v1/config-maestra/usuarios/{uid}/activo",
        headers=headers,
        json={"activo": False},
    )
    assert r_tog.status_code == 200, r_tog.text
    assert r_tog.json()["activo"] is False

    # 3) Consultar y actualizar parametro de horarios/costos
    r_par = await async_client.get("/api/v1/config-maestra/parametros", headers=headers)
    assert r_par.status_code == 200, r_par.text
    assert len(r_par.json()["items"]) >= 10

    r_upd = await async_client.put(
        "/api/v1/config-maestra/parametros/COSTO_MINIMO_SEMANAL_DESTAJO",
        headers=headers,
        json={"valor": "2400.00"},
    )
    assert r_upd.status_code == 200, r_upd.text
    assert r_upd.json()["valor"] == "2400.00"

    # Restaurar valor base 2350.00
    await async_client.put(
        "/api/v1/config-maestra/parametros/COSTO_MINIMO_SEMANAL_DESTAJO",
        headers=headers,
        json={"valor": "2350.00"},
    )

    # 4) Verificar resumen Merqry fail-closed
    r_mq = await async_client.get("/api/v1/config-maestra/merqry-resumen", headers=headers)
    assert r_mq.status_code == 200, r_mq.text
    mq = r_mq.json()
    assert mq["merqry_readonly_mode"] is True
    assert mq["merqry_write_enabled"] is False
