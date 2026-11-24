"""
Pruebas de integración Fase 15 — Organigrama con Costos + Estado de Costos 17 Capítulos y Sensibilidad:
  - Organigrama jerárquico con costo directo y costo acumulado de rama (IMSS x 1.31 vs Efectivo x 1.07)
  - Creación/actualización de nodos
  - Ciclos Frambuesa (cifras reales exactas), Fresa y Arándano con 17 capítulos
  - Simulación de sensibilidad (precios objetivo 15/20/25% + Apoyo BIO 13%)
  - Checklist de mapeo Merqry
"""

import uuid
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

    # 5. Control semanal en tiempo real (Fresa): movimiento semanal + importador CSV Merqry + factura cajas + pago
    fresa = next(c for c in ciclos if c["cultivo_codigo"] == "FRESA")
    r_mov = await async_client.post(
        f"/api/v1/costos-org/ciclos/{fresa['id']}/movimiento-semanal",
        headers=headers,
        json={
            "anio": 2026,
            "semana_num": 48,
            "codigo_capitulo": "MO_COSECHA",
            "fuente": "ERP_EFECTIVO",
            "concepto": "Destajo cosecha fresa semana 48",
            "cantidad": 400,
            "unidad": "CAJA",
            "precio_unitario_mxn": 28.0,
        },
    )
    assert r_mov.status_code == 201
    assert r_mov.json()["monto_mxn"] == 11200.0

    csv_merqry = (
        "CUENTA,MOV,FECHAEMISION,REFERENCIA,OBSERVACIONES,CARGO,ABONO,DESCRIPCION,EMPRESANOMBRE\n"
        "490-002-006,Diario D999,2026-11-23,NC999,FLETE TEST,15000.00,0,DESCUENTO DE CLIENTE POR FLETE,NFA\n"
        "400-003-006,Ventas V999,2026-11-23,NX999,VENTA EXP TEST,0,180000.00,INGRESOS FRESA EXT,NFA\n"
    ).encode("utf-8")
    r_imp = await async_client.post(
        f"/api/v1/costos-org/ciclos/{fresa['id']}/importar-merqry-csv",
        headers=headers,
        files={"file": ("merqry_sem48.csv", csv_merqry, "text/csv")},
    )
    assert r_imp.status_code == 201, r_imp.text
    assert r_imp.json()["movimientos_costos_importados"] == 1
    assert r_imp.json()["facturas_ingresos_importadas"] == 1

    folio_unico = f"F-TEST-{uuid.uuid4().hex[:6].upper()}"
    r_fac = await async_client.post(
        f"/api/v1/costos-org/ciclos/{fresa['id']}/facturas-cajas",
        headers=headers,
        json={
            "anio": 2026,
            "semana_num": 48,
            "canal": "NACIONAL",
            "cliente": "Patricia Vega Perez",
            "folio_factura": folio_unico,
            "cajas_facturadas": 100,
            "precio_unitario_origen": 200.0,
            "moneda": "MXN",
            "tipo_cambio": 1.0,
            "comision_pct": 5.0,
        },
    )
    assert r_fac.status_code == 201
    fid = r_fac.json()["id"]
    assert r_fac.json()["importe_neto_mxn"] == 19000.0

    r_pago = await async_client.patch(
        f"/api/v1/costos-org/ciclos/{fresa['id']}/facturas-cajas/{fid}/pago",
        headers=headers,
        json={"monto_abono_mxn": 19000.0, "referencia_pago": "SPEI-4801"},
    )
    assert r_pago.status_code == 200
    assert r_pago.json()["estatus_pago"] == "PAGADA"

    r_sem = await async_client.get(f"/api/v1/costos-org/ciclos/{fresa['id']}/semanal", headers=headers)
    assert r_sem.status_code == 200
    assert len(r_sem.json()["serie_semanal"]) >= 1
    assert r_sem.json()["resumen_cobranza"]["total_cobrado_mxn"] >= 19000.0


@pytest.mark.asyncio
async def test_destajo_meta_vigencia_y_empaque_auto_desde_factura(async_client):
    headers = await _login_admin(async_client)

    # 1. Crear regla temporal de 2 semanas ($28 base, meta >60 cajas a $30 todas, domingo >10 a $40)
    r_reg = await async_client.post(
        "/api/v1/prenomina/reglas",
        headers=headers,
        json={
            "empresa_id": 1,
            "nombre": f"Tarifa Pico 2 Semanas {uuid.uuid4().hex[:6].upper()}",
            "cultivo_codigo": "FRAMB",
            "semana_inicio": 48,
            "semana_fin": 49,
            "tarifa_caja_ls": 28.0,
            "meta_cajas_ls": 60.0,
            "tarifa_caja_ls_meta": 30.0,
            "meta_aplica_todo": True,
            "domingo_umbral_cajas": 10.0,
            "domingo_tarifa_base": 28.0,
            "domingo_tarifa_excedente": 40.0,
            "minimo_semanal_garantizado": 2350.0,
            "dias_minimos_para_garantia": 5,
            "alerta_merma_pct": 7.0,
            "activa": True,
        },
    )
    assert r_reg.status_code == 201
    rid = r_reg.json()["id"]

    # 2. Simular: 70 cajas L-S (supera meta 60 -> 70*30=2100) + 15 cajas domingo (10*28 + 5*40 = 480) = 2580
    r_sim = await async_client.post(
        "/api/v1/prenomina/reglas/simular",
        headers=headers,
        json={
            "regla_id": rid,
            "cajas_ls": 70,
            "cajas_domingo": 15,
            "cajas_merma": 2,
            "dias_trabajados": 6,
        },
    )
    assert r_sim.status_code == 200
    sim = r_sim.json()
    assert sim["meta_superada"] is True
    assert sim["pago_ls"] == 2100.0
    assert sim["pago_domingo_base"] == 280.0
    assert sim["pago_domingo_excedente"] == 200.0
    assert sim["total_pagar"] == 2580.0

    # 3. Verificar recetas de empaque y auto-costeo al facturar exportación (EXP_12OZ = $30.1972/caja + Cámara Fría)
    r_rec = await async_client.get("/api/v1/costos-org/recetas-empaque", headers=headers)
    assert r_rec.status_code == 200
    cods = {x["codigo"]: x["costo_caja_mxn"] for x in r_rec.json()["recetas"]}
    assert cods["EXP_6OZ"] == pytest.approx(27.4370, rel=1e-4)
    assert cods["EXP_12OZ"] == pytest.approx(30.1972, rel=1e-4)
    assert cods["NAC_6OZ"] == pytest.approx(33.4644, rel=1e-4)

    r_cic = await async_client.get("/api/v1/costos-org/ciclos", headers=headers)
    fresa = next(c for c in r_cic.json()["ciclos"] if c["cultivo_codigo"] == "FRESA")
    folio_exp = f"NX-AUTO-{uuid.uuid4().hex[:6].upper()}"
    r_fac = await async_client.post(
        f"/api/v1/costos-org/ciclos/{fresa['id']}/facturas-cajas",
        headers=headers,
        json={
            "anio": 2026,
            "semana_num": 49,
            "canal": "EXPORTACION",
            "cliente": "Mastronardi Produce",
            "folio_factura": folio_exp,
            "cajas_facturadas": 240,
            "precio_unitario_origen": 19.0,
            "moneda": "USD",
            "tipo_cambio": 18.5,
            "presentacion_empaque": "EXP_12OZ",
            "generar_costos_empaque_auto": True,
            "incluir_camara_fria_auto": True,
        },
    )
    assert r_fac.status_code == 201
    fac_data = r_fac.json()
    assert fac_data["costo_empaque_generado_mxn"] == pytest.approx(240 * 30.1972, abs=0.05)
    assert fac_data["costo_camara_fria_generado_mxn"] == pytest.approx(240 * 0.77 * 18.5, abs=0.1)
