"""
Pruebas de integracion Fase 6 (Empaque, Tarimas CHEP, Embarques, Manifiesto PDF/CSV y Kardex Consignado)
y Fase 7 (Fertirrigacion Priva CE/pH/Drenaje y Monitoreo Fitosanitario con bloqueo PHI).
"""

from datetime import date, timedelta
import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


async def _login_admin(client: AsyncClient) -> dict[str, str]:
    resp = await client.post(
        "/api/v1/auth/login",
        json={"username": "admin.dir", "password": "AdminBerries2026!"},
    )
    assert resp.status_code == 200, resp.text
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


@pytest.mark.asyncio
async def test_fase6_tarima_etiqueta_bloqueo_dias_folio_embarque_manifiesto_y_kardex(
    async_client: AsyncClient,
):
    headers = await _login_admin(async_client)

    # Obtener contrato Hortifrut y presentacion 6 oz (2.04 kg, +3% sobrepeso, max 240 cajas)
    r_con = await async_client.get(
        "/api/v1/config-operativa/contratos-comerciales",
        params={"codigo_contrato": "HF-ARAND-2026-2027"},
        headers=headers,
    )
    assert r_con.status_code == 200, r_con.text
    contrato = r_con.json()["contratos"][0]

    r_pres = await async_client.get(
        "/api/v1/config-operativa/presentaciones",
        params={"cultivo_codigo": "ARAND"},
        headers=headers,
    )
    assert r_pres.status_code == 200, r_pres.text
    pres_6oz = next(p for p in r_pres.json()["items"] if p["codigo_presentacion"] == "HF-ARAND-STD-6OZ")

    # 1) Exceso de estiba (>240 cajas) rechazado con 422
    fecha_cos = date(2026, 11, 18)
    r_over = await async_client.post(
        "/api/v1/empaque/tarimas",
        headers=headers,
        json={
            "contrato_id": contrato["id"],
            "presentacion_id": pres_6oz["id"],
            "fecha_cosecha": fecha_cos.isoformat(),
            "cajas_totales": 250,
            "sector_codigo": "02",
            "productor_codigo": "1042",
            "huerto_codigo": "2",
            "variedad_codigo": "AZR",
        },
    )
    assert r_over.status_code == 422

    # 2) Armar tarima valida (200 cajas * 2.04 kg = 408.000 kg netos; +3% = 420.240 kg brutos)
    r_tar = await async_client.post(
        "/api/v1/empaque/tarimas",
        headers=headers,
        json={
            "contrato_id": contrato["id"],
            "presentacion_id": pres_6oz["id"],
            "fecha_cosecha": fecha_cos.isoformat(),
            "cajas_totales": 200,
            "sector_codigo": "02",
            "productor_codigo": "1042",
            "huerto_codigo": "2",
            "variedad_codigo": "AZR",
            "temp_preenfrio_c": 1.8,
        },
    )
    assert r_tar.status_code == 201, r_tar.text
    tar = r_tar.json()
    assert tar["folio_tarima"].startswith("TAR-")
    assert tar["etiqueta_linea_1"] == "11182602"
    assert tar["etiqueta_linea_2"] == "10422AZR"
    assert tar["peso_neto_kg"] == 408.0
    assert tar["peso_bruto_con_sobrepeso_kg"] == 420.24
    assert tar["estatus"] == "EN_PREENFRIO"

    # 3) Registrar entrada inicial en kardex consignado
    r_kin = await async_client.post(
        "/api/v1/empaque/kardex-consignado",
        headers=headers,
        json={
            "contrato_id": contrato["id"],
            "tipo_movimiento": "ENTRADA_PROVEEDOR",
            "material_tipo": "CARTON",
            "cantidad": 500,
            "referencia_folio": "REM-HF-001",
        },
    )
    assert r_kin.status_code == 201, r_kin.text

    # 4) Intentar embarcar con 5 dias de cosecha a cooler (>3 dias) -> BLOQUEO DURO 422
    r_blk = await async_client.post(
        "/api/v1/empaque/embarques",
        headers=headers,
        json={
            "contrato_id": contrato["id"],
            "tarima_ids": [tar["id"]],
            "fecha_embarque": (fecha_cos + timedelta(days=5)).isoformat(),
            "fecha_recepcion_cooler": (fecha_cos + timedelta(days=5)).isoformat(),
            "chofer_nombre": "Carlos Méndez",
            "placas_unidad": "HGO-350-A",
        },
    )
    assert r_blk.status_code == 422
    assert r_blk.json()["detail"]["code"] == "EXCESO_DIAS_FOLIO"

    # 5) Embarque valido (2 dias a cooler <= 3) -> calcula preenfrio separado, retencion $1/caja y descuenta kardex
    r_emb = await async_client.post(
        "/api/v1/empaque/embarques",
        headers=headers,
        json={
            "contrato_id": contrato["id"],
            "tarima_ids": [tar["id"]],
            "fecha_embarque": (fecha_cos + timedelta(days=2)).isoformat(),
            "fecha_recepcion_cooler": (fecha_cos + timedelta(days=2)).isoformat(),
            "chofer_nombre": "Carlos Méndez",
            "placas_unidad": "HGO-350-A",
        },
    )
    assert r_emb.status_code == 201, r_emb.text
    emb = r_emb.json()
    assert emb["folio_embarque"].startswith("EMB-")
    assert emb["total_tarimas"] == 1
    assert emb["total_cajas"] == 200
    assert emb["retencion_material_consignado"] == 200.0
    assert emb["monto_preenfrio_separado"] == 1700.0  # 200 * 8.50 MXN
    assert len(emb["sha256_manifiesto"]) == 64

    # 6) Descargar Manifiesto / Packing List en PDF y CSV
    r_pdf = await async_client.get(
        f"/api/v1/empaque/embarques/{emb['id']}/manifiesto",
        params={"formato": "PDF"},
        headers=headers,
    )
    assert r_pdf.status_code == 200
    assert r_pdf.content.startswith(b"%PDF-1.4")

    r_csv = await async_client.get(
        f"/api/v1/empaque/embarques/{emb['id']}/manifiesto",
        params={"formato": "CSV"},
        headers=headers,
    )
    assert r_csv.status_code == 200
    assert tar["folio_tarima"] in r_csv.text

    # 7) Verificar saldo actualizado en kardex consignado (500 entrada - 200 embarque = 300 CARTON)
    r_k = await async_client.get(
        "/api/v1/empaque/kardex-consignado",
        params={"contrato_id": contrato["id"]},
        headers=headers,
    )
    assert r_k.status_code == 200
    saldos = {s["material_tipo"]: s["saldo_actual"] for s in r_k.json()["saldos"]}
    assert saldos["CARTON"] == 300
    assert saldos["TARIMA_CHEP"] == -1


@pytest.mark.asyncio
async def test_fase7_fertirrigacion_priva_alertas_ph_ce_y_monitoreo_plagas_bloqueo_phi(
    async_client: AsyncClient,
    db_session: AsyncSession,
):
    headers = await _login_admin(async_client)

    # 1) Arandano optimo (pH 5.4 en 5.2-5.6, delta CE 0.5 <= 0.8)
    r_ok = await async_client.post(
        "/api/v1/agronomia/fertirrigacion",
        headers=headers,
        json={
            "empresa_clave": "BIO",
            "cultivo_codigo": "ARAND",
            "modulo_codigo": "BIO-M2.1",
            "ph_entrada": 5.4,
            "ce_entrada_ms": 1.2,
            "ph_drenaje": 5.5,
            "ce_drenaje_ms": 1.7,
            "porcentaje_drenaje": 24.0,
            "pulsos_riego": 10,
        },
    )
    assert r_ok.status_code == 201, r_ok.text
    assert r_ok.json()["alerta_ph"] is False
    assert r_ok.json()["alerta_ce_drenaje"] is False

    # 2) Arandano con alerta pH (5.9 > 5.6) y alerta CE drenaje (delta 1.1 > 0.8 mS/cm)
    r_al = await async_client.post(
        "/api/v1/agronomia/fertirrigacion",
        headers=headers,
        json={
            "empresa_clave": "BIO",
            "cultivo_codigo": "ARAND",
            "modulo_codigo": "BIO-M1.2",
            "ph_entrada": 5.9,
            "ce_entrada_ms": 1.2,
            "ph_drenaje": 6.1,
            "ce_drenaje_ms": 2.3,
            "porcentaje_drenaje": 12.0,
            "pulsos_riego": 8,
        },
    )
    assert r_al.status_code == 201, r_al.text
    assert r_al.json()["alerta_ph"] is True
    assert r_al.json()["alerta_ce_drenaje"] is True

    # 3) Frambuesa con pH 5.8 -> valido (rango 5.6-6.0)
    r_fr = await async_client.post(
        "/api/v1/agronomia/fertirrigacion",
        headers=headers,
        json={
            "empresa_clave": "NFA",
            "cultivo_codigo": "FRAMB",
            "modulo_codigo": "NFA-M1.1",
            "ph_entrada": 5.8,
            "ce_entrada_ms": 1.8,
            "ph_drenaje": 5.9,
            "ce_drenaje_ms": 2.4,
            "porcentaje_drenaje": 28.0,
            "pulsos_riego": 12,
        },
    )
    assert r_fr.status_code == 201, r_fr.text
    assert r_fr.json()["alerta_ph"] is False
    assert r_fr.json()["alerta_ce_drenaje"] is False

    # 4) Monitoreo de Drosophila suzukii CRITICA con bloqueo PHI automatico en lote activo
    lote_id = (
        await db_session.execute(
            text("SELECT id FROM lotes_produccion WHERE activo = TRUE ORDER BY id LIMIT 1")
        )
    ).scalar()
    r_plaga = await async_client.post(
        "/api/v1/agronomia/monitoreo-plagas",
        headers=headers,
        json={
            "empresa_clave": "NFA",
            "cultivo_codigo": "FRAMB",
            "lote_id": lote_id,
            "modulo_codigo": "NFA-M1.1",
            "plaga_o_enfermedad": "DROSOPHILA_SUZUKII",
            "incidencia_pct": 8.5,
            "severidad": "CRITICA",
            "accion_recomendada": "Aplicacion autorizada y cierre PHI 3 dias",
            "requiere_bloqueo_phi": True,
        },
    )
    assert r_plaga.status_code == 201, r_plaga.text
    assert r_plaga.json()["umbral_superado"] is True
    assert r_plaga.json()["lote_bloqueado_phi"] is True

    # 5) Verificar resumen de alertas
    r_res = await async_client.get("/api/v1/agronomia/resumen-alertas", headers=headers)
    assert r_res.status_code == 200, r_res.text
    res = r_res.json()
    assert res["alertas_fertirrigacion_7d"] >= 1
    assert res["alertas_plagas_7d"] >= 1
    assert any(l["id"] == lote_id and l["estatus_fitosanitario"] == "BLOQUEADO_INTERVALO_SEGURIDAD" for l in res["lotes_bloqueados_phi"])


@pytest.mark.asyncio
async def test_fase7_curvas_primocana_proyeccion_vs_real_y_historico_2022_2026(
    async_client: AsyncClient,
):
    headers = await _login_admin(async_client)

    # 1) Consultar las 4 curvas sembradas (Caña Larga, Primocaña, Arándano, Fresa) + histórico 2022-2026
    r_cur = await async_client.get(
        "/api/v1/agronomia/curvas",
        params={"ciclo_clave": "2026-2027"},
        headers=headers,
    )
    assert r_cur.status_code == 200, r_cur.text
    body = r_cur.json()
    curvas_map = {c["cultivo_codigo"]: c for c in body["curvas"]}
    assert {"FRAMB_CL", "FRAMB_PRIMO", "ARAND", "FRESA"}.issubset(curvas_map.keys())
    assert curvas_map["FRAMB_CL"]["total_cajas_proyectadas"] == pytest.approx(120765.6, abs=1.0)
    assert curvas_map["FRAMB_PRIMO"]["total_cajas_proyectadas"] == pytest.approx(33934.0, abs=1.0)
    assert curvas_map["ARAND"]["total_cajas_proyectadas"] == pytest.approx(59602.0, abs=1.0)
    assert curvas_map["FRESA"]["total_cajas_proyectadas"] == pytest.approx(18010.0, abs=1.0)
    assert len(body["historico_2022_2026"]) == 4

    # 2) Capturar cosecha real en Semana 30 de Primocaña y validar desviación y cumplimiento
    r_real = await async_client.patch(
        "/api/v1/agronomia/curvas/real",
        headers=headers,
        json={
            "ciclo_clave": "2026-2027",
            "cultivo_codigo": "FRAMB_PRIMO",
            "semana_num": 30,
            "cajas_reales": 5000.0,
            "observaciones": "Pico de primocaña superó proyección",
        },
    )
    assert r_real.status_code == 200, r_real.text
    data_real = r_real.json()
    assert data_real["cajas_reales"] == 5000.0
    assert data_real["desviacion_cajas"] > 0
    assert data_real["cumplimiento_pct"] > 100.0
