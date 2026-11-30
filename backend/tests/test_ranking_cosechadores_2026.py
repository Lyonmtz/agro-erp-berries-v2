"""Pruebas de integración para Ranking Cosechadores 2026 y completado de expediente RH."""

from __future__ import annotations

import json
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import text


async def _login_admin(client: AsyncClient) -> dict:
    resp = await client.post(
        "/api/v1/auth/login",
        json={"username": "admin.dir", "password": "AdminBerries2026!"},
    )
    assert resp.status_code == 200, resp.text
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


@pytest.mark.asyncio
async def test_ranking_cosechadores_2026_listar_y_completar_datos(
    async_client: AsyncClient, db_session
):
    test_norm = f"TEST COSECHADOR {uuid4().hex[:8].upper()}"
    row_id = (
        await db_session.execute(
            text(
                """
                INSERT INTO rh_historial_cosechadores_2026 (
                    ciclo, cultivo, etapa, ranking_posicion, merqry_id,
                    curp, curp_observacion, puesto_historico, es_abandono,
                    nombre_completo, nombre_normalizado, cajas_por_semana_json,
                    total_cajas, semanas_activas, promedio_semanal,
                    mejor_semana, max_cajas_semana, estatus_cruce,
                    datos_faltantes_json, prioridad_reclutamiento, notas_rh
                )
                VALUES (
                    '2025-2026', 'FRAMBUESA', 'PRIMOCANA_S22_S37', 999, '99999',
                    NULL, 'SIN_CURP', 'COSECHADOR', FALSE,
                    :nombre, :norm, CAST(:cajas AS jsonb),
                    1250.0, 10, 125.0,
                    'S33', 180.0, 'PROSPECTO_NUEVO_CREADO',
                    CAST(:faltantes AS jsonb), 'ALTA_ESTRELLA', 'Prueba QA'
                )
                RETURNING id::text
                """
            ),
            {
                "nombre": test_norm,
                "norm": test_norm,
                "cajas": json.dumps({"S32": 150, "S33": 180}),
                "faltantes": json.dumps(["CURP", "TELEFONO", "EXPEDIENTE_DOCS"]),
            },
        )
    ).scalar_one()
    await db_session.commit()

    try:
        headers = await _login_admin(async_client)

        res = await async_client.get(
            "/api/v1/rh/ranking-cosechadores-2026",
            params={"filtro": "POR_RECLUTAR", "q": test_norm},
            headers=headers,
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert "resumen" in body
        assert len(body["semanas_clave"]) == 16
        matched = [i for i in body["items"] if i["id"] == row_id]
        assert len(matched) == 1
        assert matched[0]["prioridad_reclutamiento"] == "ALTA_ESTRELLA"
        assert "CURP" in matched[0]["datos_faltantes_json"]

        # CURP invalida -> 422
        bad = await async_client.patch(
            f"/api/v1/rh/ranking-cosechadores-2026/{row_id}/completar-datos",
            json={"curp": "INVALIDA"},
            headers=headers,
        )
        assert bad.status_code == 422

        # Completar CURP y telefono validos
        ok = await async_client.patch(
            f"/api/v1/rh/ranking-cosechadores-2026/{row_id}/completar-datos",
            json={
                "curp": "AEMF900530HGRRNR02",
                "telefono": "7719998877",
                "notas_rh": "Confirmado para 15 dic",
            },
            headers=headers,
        )
        assert ok.status_code == 200, ok.text
        ok_body = ok.json()
        assert ok_body["curp"] == "AEMF900530HGRRNR02"
        assert "CURP" not in ok_body["datos_faltantes_json"]
        assert "TELEFONO" not in ok_body["datos_faltantes_json"]
        assert "EXPEDIENTE_DOCS" in ok_body["datos_faltantes_json"]
    finally:
        await db_session.execute(
            text("DELETE FROM rh_historial_cosechadores_2026 WHERE id = CAST(:iid AS UUID)"),
            {"iid": row_id},
        )
        await db_session.commit()


@pytest.mark.asyncio
async def test_vacaciones_saldos_imss_vs_especial(async_client: AsyncClient, db_session):
    test_norm = f"TEST VACACIONES {uuid4().hex[:8].upper()}"
    sid = (
        await db_session.execute(
            text(
                """
                INSERT INTO rh_saldos_vacaciones (
                    empresa_clave, merqry_id, nombre_completo, nombre_normalizado,
                    puesto, area, dias_pendientes_especial, dias_pendientes_imss
                )
                VALUES ('BIO', '99888', :nom, :nnorm, 'JORNALERO', 'EMPAQUE', 4, 12)
                RETURNING id::text
                """
            ),
            {"nom": test_norm, "nnorm": test_norm},
        )
    ).scalar_one()
    await db_session.commit()

    try:
        headers = await _login_admin(async_client)
        r_list = await async_client.get(
            "/api/v1/rh/vacaciones-saldos",
            params={"filtro": "CON_ESPECIAL", "q": test_norm},
            headers=headers,
        )
        assert r_list.status_code == 200, r_list.text
        items = r_list.json()["items"]
        assert len(items) == 1
        assert items[0]["saldo_especial"] == 4.0
        assert items[0]["saldo_imss"] == 12.0

        r_upd = await async_client.patch(
            f"/api/v1/rh/vacaciones-saldos/{sid}/registrar-goce",
            json={"dias_tomados_especial": 2, "dias_tomados_imss": 3, "notas": "Goce QA"},
            headers=headers,
        )
        assert r_upd.status_code == 200, r_upd.text
        body = r_upd.json()
        assert body["saldo_especial"] == 2.0
        assert body["saldo_imss"] == 9.0
    finally:
        await db_session.execute(
            text("DELETE FROM rh_saldos_vacaciones WHERE id = CAST(:sid AS UUID)"),
            {"sid": sid},
        )
        await db_session.commit()


@pytest.mark.asyncio
async def test_config_maestra_eliminar_usuario(async_client: AsyncClient):
    headers = await _login_admin(async_client)
    uname = f"qa.temp.{uuid4().hex[:6]}"
    r_new = await async_client.post(
        "/api/v1/config-maestra/usuarios",
        json={
            "username": uname,
            "nombre_completo": "Usuario Temporal QA",
            "password": "TempPassword2026!",
            "rol_codigo": "SUPERVISOR_CAMPO",
            "empresa_clave": "NFA",
        },
        headers=headers,
    )
    assert r_new.status_code == 201, r_new.text
    uid = r_new.json()["id"]

    r_del = await async_client.delete(f"/api/v1/config-maestra/usuarios/{uid}", headers=headers)
    assert r_del.status_code == 200, r_del.text
    assert r_del.json()["eliminado_fisicamente"] is True
