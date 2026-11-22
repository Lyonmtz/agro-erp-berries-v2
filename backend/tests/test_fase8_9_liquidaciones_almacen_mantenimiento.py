"""
Pruebas de integracion Fase 8 (Liquidaciones Reales Multi-Comercializador, cruce contra embarques,
deteccion de discrepancias, marcado PAGADA y exportacion CSV) y Fase 9 (Almacen agricola con alerta
stock minimo, Ordenes de Trabajo LOTO y Bitacora Pre-Viaje 3.5 ton).
"""

from datetime import date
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
async def test_fase8_liquidacion_cruce_discrepancia_pago_y_exportacion_csv(
    async_client: AsyncClient,
):
    headers = await _login_admin(async_client)

    # Obtener contrato Mastronardi ($19 USD/caja, 4 semanas gracia)
    r_con = await async_client.get(
        "/api/v1/config-operativa/contratos-comerciales",
        params={"codigo_contrato": "MPL-FRAMB-2026-2027"},
        headers=headers,
    )
    assert r_con.status_code == 200, r_con.text
    mpl = r_con.json()["contratos"][0]

    # 1) Liquidacion semana 2 (en gracia 0%) con discrepancia de -10 cajas vs embarcadas
    r_liq = await async_client.post(
        "/api/v1/liquidaciones",
        headers=headers,
        json={
            "contrato_id": mpl["id"],
            "temporada": "2026-2027",
            "semana_numero": 2,
            "fecha_inicio_semana": date(2026, 11, 8).isoformat(),
            "fecha_fin_semana": date(2026, 11, 14).isoformat(),
            "cajas_embarcadas": 1000,
            "cajas_liquidadas": 990,
            "precio_unitario_liquidado": 19.00,
            "observaciones": "10 cajas ajustadas por calidad en destino",
        },
    )
    assert r_liq.status_code == 201, r_liq.text
    liq = r_liq.json()
    assert liq["folio_liquidacion"].startswith("LIQ-")
    assert liq["diferencia_cajas"] == -10
    assert liq["estatus"] == "CON_DISCREPANCIA"
    assert liq["retencion_planta_nueva"] == 0.0
    assert liq["ingreso_bruto"] == 18810.0
    assert liq["monto_neto_deposito"] == 18810.0

    # 2) Marcar liquidacion como PAGADA con referencia bancaria
    r_pag = await async_client.patch(
        f"/api/v1/liquidaciones/{liq['id']}/marcar-pagada",
        headers=headers,
        json={"referencia_deposito": "WIRE-MPL-20261124"},
    )
    assert r_pag.status_code == 200, r_pag.text
    assert r_pag.json()["estatus"] == "PAGADA"

    # 3) Exportar CSV
    r_csv = await async_client.get("/api/v1/liquidaciones/exportar-csv", headers=headers)
    assert r_csv.status_code == 200
    assert liq["folio_liquidacion"] in r_csv.text
    assert "WIRE-MPL-20261124" in r_csv.text


@pytest.mark.asyncio
async def test_fase9_almacen_alerta_stock_bajo_orden_trabajo_loto_y_previaje_3_5t(
    async_client: AsyncClient,
):
    headers = await _login_admin(async_client)

    # 1) Consultar insumos sembrados (AGRO-SPINOSAD-B: stock 45, minimo 15)
    r_ins = await async_client.get("/api/v1/operacion-soporte/almacen/insumos", headers=headers)
    assert r_ins.status_code == 200, r_ins.text
    spinosad = next(i for i in r_ins.json()["items"] if i["codigo_insumo"] == "AGRO-SPINOSAD-B")

    # Salida de 35 LT -> stock baja a 10 <= 15 (alerta_stock_bajo = True)
    r_mov = await async_client.post(
        "/api/v1/operacion-soporte/almacen/movimientos",
        headers=headers,
        json={
            "insumo_id": spinosad["id"],
            "tipo_movimiento": "SALIDA_CAMPO",
            "cantidad": 35.0,
            "modulo_destino": "NFA-M1.1",
            "referencia": "VALE-001",
        },
    )
    assert r_mov.status_code == 201, r_mov.text
    assert r_mov.json()["stock_nuevo"] == 10.0
    assert r_mov.json()["alerta_stock_bajo"] is True

    # Salida mayor al stock disponible (20 > 10) -> rechazado 422
    r_err = await async_client.post(
        "/api/v1/operacion-soporte/almacen/movimientos",
        headers=headers,
        json={
            "insumo_id": spinosad["id"],
            "tipo_movimiento": "SALIDA_CAMPO",
            "cantidad": 20.0,
        },
    )
    assert r_err.status_code == 422

    # 2) Crear y cerrar Orden de Trabajo de Mantenimiento (LOTO)
    r_ot = await async_client.post(
        "/api/v1/operacion-soporte/mantenimiento/ordenes-trabajo",
        headers=headers,
        json={
            "empresa_clave": "NFA",
            "area_equipo": "BOMBAS_RIEGO",
            "modulo_o_ubicacion": "Caseta Priva M1.1",
            "tipo_mantenimiento": "CORRECTIVO",
            "prioridad": "ALTA",
            "descripcion_falla": "Presion diferencial elevada en bateria de filtros de arena",
            "loto_aplicado": True,
            "epp_verificado": True,
        },
    )
    assert r_ot.status_code == 201, r_ot.text
    ot = r_ot.json()
    assert ot["folio_ot"].startswith("OT-")

    r_cls = await async_client.patch(
        f"/api/v1/operacion-soporte/mantenimiento/ordenes-trabajo/{ot['id']}/cerrar",
        headers=headers,
        json={"loto_aplicado": True, "epp_verificado": True, "refacciones_usadas": "Empaque 2 pulgadas y purga"},
    )
    assert r_cls.status_code == 200, r_cls.text
    assert r_cls.json()["estatus"] == "CERRADA"

    # 3) Bitacora pre-viaje 3.5 ton: unidad NO apta (limpieza=False) vs unidad APTA
    r_no = await async_client.post(
        "/api/v1/operacion-soporte/transporte/previaje",
        headers=headers,
        json={
            "empresa_clave": "BIO",
            "placas_unidad": "HGO-350-B",
            "chofer_nombre": "Roberto Gómez",
            "licencia_vigente": True,
            "luces_frenos_llantas_ok": True,
            "limpieza_inocuidad_ok": False,
            "temp_caja_fria_c": 4.0,
            "kilometraje_salida": 84210,
        },
    )
    assert r_no.status_code == 201, r_no.text
    assert r_no.json()["apto_para_salir"] is False

    r_si = await async_client.post(
        "/api/v1/operacion-soporte/transporte/previaje",
        headers=headers,
        json={
            "empresa_clave": "BIO",
            "placas_unidad": "HGO-350-B",
            "chofer_nombre": "Roberto Gómez",
            "licencia_vigente": True,
            "luces_frenos_llantas_ok": True,
            "limpieza_inocuidad_ok": True,
            "temp_caja_fria_c": 2.1,
            "kilometraje_salida": 84215,
        },
    )
    assert r_si.status_code == 201, r_si.text
    assert r_si.json()["apto_para_salir"] is True
