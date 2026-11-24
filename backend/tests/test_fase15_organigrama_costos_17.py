"""
Pruebas de integración Fase 15 — Organigrama con Costos + Estado de Costos 17 Capítulos y Sensibilidad:
  - Organigrama jerárquico con costo directo y costo acumulado de rama (IMSS x 1.31 vs Efectivo x 1.07)
  - Creación/actualización de nodos
  - Ciclos Frambuesa (cifras reales exactas), Fresa y Arándano con 17 capítulos
  - Simulación de sensibilidad (precios objetivo 15/20/25% + Apoyo BIO 13%)
  - Checklist de mapeo Merqry
"""

import pytest


async def _login_admin(client):
    resp = await client.post(
        "/api/v1/auth/login",
        json={"username": "admin.dir", "password": "AdminBerries2026!"},
    )
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


@pytest.mark.asyncio
async def test_fase15_organigrama_costos_y_17_capitulos(async_client):
    headers = await _login_admin(async_client)

    # 1. Organigrama con costos y roll-up de ramas
    r_org = await async_client.get("/api/v1/costos-org/organigrama", headers=headers)
    assert r_org.status_code == 200
    org = r_org.json()
    assert org["resumen"]["total_nodos"] >= 16
    assert org["resumen"]["costo_semanal_imss_mxn"] > 0
    assert org["resumen"]["costo_semanal_efectivo_mxn"] > 0
    raiz = next(n for n in org["nodos"] if n["parent_id"] is None)
    assert abs(raiz["costo_semanal_rama_mxn"] - org["resumen"]["costo_semanal_total_mxn"]) < 1.0

    # 2. Listar 3 ciclos (Frambuesa, Fresa, Arándano)
    r_cic = await async_client.get("/api/v1/costos-org/ciclos", headers=headers)
    assert r_cic.status_code == 200
    ciclos = r_cic.json()["ciclos"]
    cultivos = {c["cultivo_codigo"] for c in ciclos}
    assert {"FRAMB", "FRESA", "ARAND"}.issubset(cultivos)

    framb = next(c for c in ciclos if c["cultivo_codigo"] == "FRAMB")
    assert abs(framb["ingresos_totales_mxn"] - 42403676.34) < 1.0
    assert abs(framb["costo_total_mxn"] - 36246091.98) < 1.0
    assert abs(framb["utilidad_neta_mxn"] - 6157584.36) < 1.0

    # 3. Detalle 17 capítulos + checklist Merqry + sensibilidad
    r_det = await async_client.get(f"/api/v1/costos-org/ciclos/{framb['id']}", headers=headers)
    assert r_det.status_code == 200
    det = r_det.json()
    assert len(det["capitulos"]) == 17
    assert len(det["sensibilidad"]) == 3
    assert len(det["checklist_merqry_pendiente"]) >= 1

    # 4. Simular sensibilidad personalizada
    r_sim = await async_client.post(
        f"/api/v1/costos-org/ciclos/{framb['id']}/simular-sensibilidad",
        headers=headers,
        json={"tipo_cambio_usd": 18.5, "precio_1_usd": 19.0, "precio_2_usd": 20.5, "apoyo_bio_pct": 13.0},
    )
    assert r_sim.status_code == 200
    assert len(r_sim.json()["escenarios"]) == 3
    assert r_sim.json()["escenarios"][0]["precio_objetivo_20_usd"] > 0
