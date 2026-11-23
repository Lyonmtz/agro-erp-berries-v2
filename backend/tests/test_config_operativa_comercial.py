import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession


async def _login(client: AsyncClient, username: str, password: str) -> dict:
    resp = await client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


def _auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_modulo_1_1_calculo_base_y_recalculo_dinamico_con_historial_y_auditoria(
    async_client: AsyncClient, db_session: AsyncSession
):
    admin = await _login(async_client, "admin.dir", "AdminBerries2026!")
    h = _auth(admin["access_token"])

    # 1) Verificar gran total Frambuesa actualizado oficial Grower (M1-M8 + M9-M11 + M1.1 = 12 modulos, 100,992 macetas y 201,984 plantas)
    r_all_framb = await async_client.get(
        "/api/v1/config-operativa/modulos?cultivo_codigo=FRAMB&ciclo_clave=2026-2027",
        headers=h,
    )
    assert r_all_framb.status_code == 200, r_all_framb.text
    assert r_all_framb.json()["count"] == 12
    assert r_all_framb.json()["resumen_totales"]["total_macetas"] == 100992
    assert r_all_framb.json()["resumen_totales"]["total_plantas"] == 201984

    # Verificar detalle Norte 36m / Sur 40m en Frambuesa M01
    m01 = next(x for x in r_all_framb.json()["items"] if x["modulo_codigo"] == "NFA-FRAMB-M01")
    assert m01["largo_norte_m"] == 36.0
    assert m01["largo_sur_m"] == 40.0
    assert m01["lineas_totales"] == 40
    assert m01["superficie_m2"] == 7680.0

    # 2) Consultar Modulo 1.1 Frambuesa Diamond Jubilee (oficial Grower: 26,520 macetas y 53,040 plantas, 65 lineas)
    r_m11 = await async_client.get(
        "/api/v1/config-operativa/modulos?modulo_codigo=NFA-FRAMB-M1.1&ciclo_clave=2026-2027",
        headers=h,
    )
    assert r_m11.status_code == 200, r_m11.text
    items = r_m11.json()["items"]
    assert len(items) == 1
    m11 = items[0]

    assert m11["variedad_nombre"] == "Diamond Jubilee"
    assert m11["tuneles"] == 13
    assert m11["lineas_totales"] == 65
    assert m11["superficie_m2"] == 27657.5
    assert m11["espaciamiento_m"] == 0.44
    assert m11["contenedores_linea_norte"] == 204
    assert m11["contenedores_linea_sur"] == 204
    assert m11["macetas_totales"] == 26520
    assert m11["plantas_por_maceta"] == 2.0
    assert m11["plantas_totales"] == 53040
    assert m11["merma_recepcion_min_pct"] == 3.0
    assert m11["merma_recepcion_max_pct"] == 5.0
    assert m11["merma_ajustable_por_embarque"] is True
    assert m11["cajas_por_tarima"] == 240
    assert m11["tipo_tarima"] == "CHEP"
    assert m11["version_num"] == 1
    assert m11["activo"] is True

    # 2) Ajustar macetas_por_tramo de 327 -> 330 (recalcula 2,640/tunel, 34,320 macetas, 68,640 plantas)
    r_v2 = await async_client.put(
        f"/api/v1/config-operativa/modulos/{m11['id']}/ajustar-densidad",
        headers=h,
        json={
            "macetas_por_tramo": 330,
            "vigente_desde": "2026-11-21",
            "motivo_ajuste": "Ajuste real de campo tras medición de tramos Norte y Sur",
        },
    )
    assert r_v2.status_code == 200, r_v2.text
    v2 = r_v2.json()["nueva_version"]
    assert v2["version_num"] == 2
    assert v2["activo"] is True
    assert v2["macetas_por_tramo"] == 330
    assert v2["macetas_por_tunel"] == 2640
    assert v2["macetas_totales"] == 34320
    assert v2["plantas_totales"] == 68640

    # 3) Ajustar plantas_por_maceta de 2 -> 3 en version 2 -> version 3 (102,960 plantas)
    r_v3 = await async_client.put(
        f"/api/v1/config-operativa/modulos/{v2['id']}/ajustar-densidad",
        headers=h,
        json={
            "plantas_por_maceta": 3.0,
            "vigente_desde": "2026-11-22",
            "motivo_ajuste": "Simulación alta densidad 3 cañas por maceta",
        },
    )
    assert r_v3.status_code == 200, r_v3.text
    v3 = r_v3.json()["nueva_version"]
    assert v3["version_num"] == 3
    assert v3["plantas_totales"] == 102960

    # 4) Verificar historial completo y auditoria_universal
    r_hist = await async_client.get(
        "/api/v1/config-operativa/modulos/NFA-FRAMB-M1.1/historial?ciclo_clave=2026-2027",
        headers=h,
    )
    assert r_hist.status_code == 200, r_hist.text
    hist = r_hist.json()["historial"]
    assert [x["version_num"] for x in hist] == [3, 2, 1]
    assert hist[0]["activo"] is True and hist[0]["vigente_hasta"] is None
    assert hist[1]["activo"] is False and hist[1]["vigente_hasta"] == "2026-11-22"
    assert hist[2]["activo"] is False and hist[2]["vigente_hasta"] == "2026-11-21"

    aud_cnt = (
        await db_session.execute(
            text(
                "SELECT COUNT(*) FROM auditoria_universal "
                "WHERE modulo = 'config_operativa' AND accion = 'AJUSTAR_DENSIDAD_MODULO'"
            )
        )
    ).scalar()
    assert aud_cnt >= 2


@pytest.mark.asyncio
async def test_estandar_240_arandano_66000_orden_2_1_1_2_2_2_y_fresa_victor_presentaciones_nacionales(
    async_client: AsyncClient, db_session: AsyncSession
):
    admin = await _login(async_client, "admin.dir", "AdminBerries2026!")
    h = _auth(admin["access_token"])

    # 1) Estandar 240 cajas/tarima actualizado en tabla maestra cultivos
    cajas_framb = (
        await db_session.execute(text("SELECT cajas_por_tarima FROM cultivos WHERE codigo = 'FRAMB'"))
    ).scalar()
    assert cajas_framb == 240

    # 2) Arandano BIO oficial Grower: 100% Azra Blue, 60,790 plantas (20,020 + 20,020 + 20,750), orden 2.1 -> 1.2 -> 2.2
    r_arand = await async_client.get(
        "/api/v1/config-operativa/modulos?cultivo_codigo=ARAND&ciclo_clave=2026-2027",
        headers=h,
    )
    assert r_arand.status_code == 200, r_arand.text
    body_arand = r_arand.json()
    assert body_arand["count"] == 3
    assert body_arand["resumen_totales"]["total_plantas"] == 60790
    assert body_arand["resumen_totales"]["secuencia_entrada_cosecha"] == [
        "BIO-ARAND-M2.1",
        "BIO-ARAND-M1.2",
        "BIO-ARAND-M2.2",
    ]
    for mod in body_arand["items"]:
        assert mod["empresa_clave"] == "BIO"
        assert mod["variedad_nombre"] == "Azra Blue"
        assert mod["porcentaje_variedad"] == 100.0
        assert mod["sistema_cultivo"] == "MACETA_35L"
        assert mod["plantas_totales"] in (20020, 20750)
        assert mod["merma_umbral_pct"] == 1.0

    # 3) Fresa NFA: 100% Victor en M21 y M22, 8-9 plantas/slab, merma 5.0% y presentaciones nacionales 0.5 lb y 1.0 lb
    r_fresa = await async_client.get(
        "/api/v1/config-operativa/modulos?cultivo_codigo=FRESA&ciclo_clave=2026-2027",
        headers=h,
    )
    assert r_fresa.status_code == 200, r_fresa.text
    body_fresa = r_fresa.json()
    assert body_fresa["count"] == 2
    for mod in body_fresa["items"]:
        assert mod["variedad_nombre"] == "Victor"
        assert mod["sistema_cultivo"] == "CANALETA_ELEVADA_SLAB_COCO"
        assert mod["plantas_por_slab_min"] == 8.0
        assert mod["plantas_por_slab_max"] == 9.0
        assert mod["merma_umbral_pct"] == 5.0

    r_pres_fresa = await async_client.get(
        "/api/v1/config-operativa/presentaciones?cultivo_codigo=FRESA",
        headers=h,
    )
    assert r_pres_fresa.status_code == 200, r_pres_fresa.text
    formatos_fresa = {p["formato_envase"] for p in r_pres_fresa.json()["items"]}
    assert "Media Libra (0.5 lb / 8 oz)" in formatos_fresa
    assert "Una Libra (1.0 lb / 16 oz)" in formatos_fresa


@pytest.mark.asyncio
async def test_contrato_mastronardi_19_usd_4_semanas_gracia_y_adeudo_58505_35_aislado(
    async_client: AsyncClient, db_session: AsyncSession
):
    admin = await _login(async_client, "admin.dir", "AdminBerries2026!")
    h = _auth(admin["access_token"])

    r_cc = await async_client.get(
        "/api/v1/config-operativa/contratos-comerciales?codigo_contrato=MPL-FRAMB-2026-2027",
        headers=h,
    )
    assert r_cc.status_code == 200, r_cc.text
    body = r_cc.json()
    mpl = body["contratos"][0]
    assert mpl["comprador_nombre"] == "Mastronardi Produce Limited"
    assert mpl["precio_fijo_caja"] == 19.0
    assert mpl["cajas_por_tarima_estandar"] == 240
    assert mpl["semanas_gracia_planta_nueva"] == 4

    adeudo = next(a for a in body["adeudos_diferidos_separados"] if a["codigo_partida"] == "MPL-ADEUDO-HIST-2026")
    assert adeudo["monto_original"] == 58505.35
    assert adeudo["saldo_pendiente"] == 58505.35
    assert adeudo["independiente_retencion_planta"] is True

    # Semana 3 (gracia) -> $0 retencion y adeudo intacto
    r_sem3 = await async_client.post(
        f"/api/v1/config-operativa/contratos-comerciales/{mpl['id']}/simular-liquidacion-semanal",
        headers=h,
        json={"cajas_vendidas": 480, "semana_cosecha": 3},
    )
    assert r_sem3.status_code == 200, r_sem3.text
    s3 = r_sem3.json()
    assert s3["en_periodo_gracia"] is True
    assert s3["ingreso_bruto"] == 9120.0
    assert s3["retencion_planta_nueva"] == 0.0
    assert s3["descuento_adeudo_historico_semanal"] == 0.0
    assert s3["adeudo_historico_saldo_intacto"] == 58505.35

    # Semana 5 (post-gracia) -> retencion corriente de planta, adeudo sigue intacto
    r_sem5 = await async_client.post(
        f"/api/v1/config-operativa/contratos-comerciales/{mpl['id']}/simular-liquidacion-semanal",
        headers=h,
        json={"cajas_vendidas": 480, "semana_cosecha": 5},
    )
    assert r_sem5.status_code == 200, r_sem5.text
    s5 = r_sem5.json()
    assert s5["en_periodo_gracia"] is False
    assert s5["retencion_planta_nueva"] == 1200.0
    assert s5["adeudo_historico_saldo_intacto"] == 58505.35

    # Amortizacion independiente sobre adeudo diferido $58,505.35 -> $48,505.35
    r_am = await async_client.post(
        f"/api/v1/config-operativa/adeudos-diferidos/{adeudo['id']}/amortizaciones",
        headers=h,
        json={
            "fecha_aplicacion": "2026-11-21",
            "monto_amortizacion": 10000.00,
            "referencia_pago": "WIRE-MPL-DIF-001",
            "origen_pago": "TRANSFERENCIA_DIRECTA",
        },
    )
    assert r_am.status_code == 201, r_am.text
    assert r_am.json()["adeudo_actualizado"]["saldo_pendiente"] == 48505.35

    # Candado fisico CHECK en PostgreSQL impide mezclar adeudo con retencion de planta
    with pytest.raises(IntegrityError):
        await db_session.execute(
            text(
                "UPDATE contratos_adeudos_diferidos SET independiente_retencion_planta = FALSE "
                "WHERE id = CAST(:aid AS UUID)"
            ),
            {"aid": adeudo["id"]},
        )
        await db_session.flush()
    await db_session.rollback()


@pytest.mark.asyncio
async def test_hortifrut_multi_comercializador_presentaciones_sobrepeso_preenfrio_consignacion_etiqueta_y_dias_folio(
    async_client: AsyncClient, db_session: AsyncSession
):
    admin = await _login(async_client, "admin.dir", "AdminBerries2026!")
    h = _auth(admin["access_token"])

    # 1) Consultar contrato Hortifrut (~30% sin exclusividad, cooler Parque Industrial El Venado)
    r_hf = await async_client.get(
        "/api/v1/config-operativa/contratos-comerciales?codigo_contrato=HF-ARAND-2026-2027",
        headers=h,
    )
    assert r_hf.status_code == 200, r_hf.text
    hf = r_hf.json()["contratos"][0]
    assert hf["comprador_nombre"] == "Hortifrut"
    assert hf["canal_tipo"] == "EXPORTACION_SIN_EXCLUSIVIDAD"
    assert hf["exclusivo"] is False
    assert hf["participacion_objetivo_pct"] == 30.0
    assert "Parque Industrial El Venado" in hf["punto_entrega"]
    assert hf["preenfrio_facturado_aparte"] is True
    assert hf["material_en_consignacion"] is True
    assert hf["retencion_material_por_caja"] == 1.0
    assert hf["moneda_retencion_material"] == "MXN"
    assert hf["conciliacion_material_cierre_temporada"] is True
    assert hf["ciclo_semana_inicio_dia"] == "DOMINGO"
    assert hf["ciclo_semana_fin_dia"] == "SABADO"
    assert hf["dia_deposito"] == "MARTES"
    assert hf["vida_anaquel_dias"] == 15
    assert hf["max_dias_folio_cosecha_a_cooler"] == 3
    assert hf["frecuencia_embarque_sugerida"] == ["MARTES", "JUEVES", "SABADO"]

    # 2) Verificar las 6 presentaciones Hortifrut parametrizadas (pesos netos, estibas y Jumbo Naturipe 3.5 ton)
    r_pres = await async_client.get(
        f"/api/v1/config-operativa/presentaciones?contrato_id={hf['id']}",
        headers=h,
    )
    assert r_pres.status_code == 200, r_pres.text
    by_code = {p["codigo_presentacion"]: p for p in r_pres.json()["items"]}
    assert len(by_code) == 6

    assert by_code["HF-ARAND-STD-6OZ"]["kg_netos_por_caja"] == 2.04
    assert by_code["HF-ARAND-STD-6OZ"]["estiba_max_cajas_tarima"] == 240
    assert by_code["HF-ARAND-STD-6OZ"]["sobrepeso_deshidratacion_pct"] == 3.0

    assert by_code["HF-ARAND-STD-12X18OZ"]["kg_netos_por_caja"] == 6.12
    assert by_code["HF-ARAND-STD-12X18OZ"]["estiba_max_cajas_tarima"] == 100

    assert by_code["HF-ARAND-STD-PINTA11OZ"]["kg_netos_por_caja"] == 3.70
    assert by_code["HF-ARAND-STD-PINTA11OZ"]["estiba_max_cajas_tarima"] == 108

    assert by_code["HF-ARAND-JAP-4.4OZ"]["kg_netos_por_caja"] == 1.50
    assert by_code["HF-ARAND-JAP-11OZ"]["kg_netos_por_caja"] == 3.75

    jumbo = by_code["HF-ARAND-JUMBO-9.8OZ"]
    assert jumbo["calibre_min_mm"] == 19.0
    assert jumbo["etiqueta_marca_base"] == "Naturipe"
    assert jumbo["tope_operativo_transporte_ton"] == 3.5
    assert jumbo["tope_operativo_cajas_min"] == 190
    assert jumbo["tope_operativo_cajas_max"] == 198

    # 3) Simular empaque y liquidacion en 240 cajas Standard 6 oz:
    #    - Peso neto liquidable = 240 * 2.04 = 489.60 kg (pago sobre neto sin merma)
    #    - Peso empaque (+3.0% deshidratacion) = 489.60 * 1.03 = 504.288 kg
    #    - Preenfrio facturado aparte (240 * $8.50 MXN = $2,040 MXN) sin alterar precio/kg ($6.50 USD)
    #    - Retencion material consignado = 240 * $1.00 MXN = $240 MXN
    std6 = by_code["HF-ARAND-STD-6OZ"]
    r_sim = await async_client.post(
        f"/api/v1/config-operativa/contratos-comerciales/{hf['id']}/simular-empaque-liquidacion",
        headers=h,
        json={"presentacion_id": std6["id"], "cajas_entregadas": 240},
    )
    assert r_sim.status_code == 200, r_sim.text
    sim = r_sim.json()
    assert sim["kg_netos_liquidables"] == 489.6
    assert sim["kg_empaque_con_sobrepeso"] == 504.288
    assert sim["precio_por_kg_inalterado"] == 6.5
    assert sim["ingreso_fruta_sobre_peso_neto"] == 3182.4  # 489.6 * 6.50
    assert sim["cargo_preenfrio_separado"] == 2040.0       # 240 * 8.50 MXN aparte
    assert sim["retencion_material_consignado"] == 240.0   # 240 * $1.00 MXN
    assert sim["tarimas_requeridas"] == 1
    assert sim["excede_estiba_una_tarima"] is False

    # Validar tope operativo de transporte 3.5 ton en Jumbo Naturipe (205 cajas > 198 -> alerta)
    r_sim_j = await async_client.post(
        f"/api/v1/config-operativa/contratos-comerciales/{hf['id']}/simular-empaque-liquidacion",
        headers=h,
        json={"presentacion_id": jumbo["id"], "cajas_entregadas": 205},
    )
    assert r_sim_j.status_code == 200 and r_sim_j.json()["excede_tope_operativo_transporte"] is True

    # 4) Etiqueta 2 lineas basada ESTRICTAMENTE en FECHA DE COSECHA (nunca fecha de embarque)
    #    Cosecha = 2026-11-17 (MMDDAA = 111726), Embarque = 2026-11-19, Recepcion Cooler = 2026-11-19 (2 dias folio -> APROBADO)
    #    Sector = 02 -> L1 = "11172602"; Productor = 4123, Huerto = 1, Variedad = 031 -> L2 = "41231031"
    #    Ciclo Dom-Sab por recepcion cooler 2026-11-19 (jueves):
    #      Semana 1 entrega: 2026-11-15 (Dom) .. 2026-11-21 (Sab)
    #      Semana 2 cont.:   2026-11-22 .. 2026-11-28
    #      Semana 3 fact.:   2026-11-29 .. 2026-12-05
    #      Deposito martes Semana 4: 2026-12-08 (Martes!)
    r_etq_ok = await async_client.post(
        "/api/v1/config-operativa/trazabilidad/evaluar-etiqueta-folio",
        headers=h,
        json={
            "contrato_id": hf["id"],
            "fecha_cosecha": "2026-11-17",
            "fecha_embarque": "2026-11-19",
            "fecha_recepcion_cooler": "2026-11-19",
            "sector_codigo": "02",
            "productor_codigo": "4123",
            "huerto_codigo": "1",
            "variedad_codigo": "031",
        },
    )
    assert r_etq_ok.status_code == 200, r_etq_ok.text
    etq = r_etq_ok.json()
    assert etq["etiqueta_2_lineas"]["linea_1"] == "11172602"  # Usa fecha_cosecha (11/17/26), NO 11/19/26
    assert etq["etiqueta_2_lineas"]["linea_2"] == "41231031"
    assert etq["etiqueta_2_lineas"]["base_fecha_utilizada"] == "FECHA_COSECHA"
    assert etq["control_dias_folio"]["dias_folio"] == 2
    assert etq["control_dias_folio"]["estatus"] == "APROBADO"
    assert etq["control_dias_folio"]["vida_anaquel_restante_dias"] == 13
    assert etq["ciclo_liquidacion_semanal"]["semana_1_entrega"] == {
        "inicio": "2026-11-15",
        "fin": "2026-11-21",
    }
    assert etq["ciclo_liquidacion_semanal"]["semana_3_facturacion"] == {
        "inicio": "2026-11-29",
        "fin": "2026-12-05",
    }
    assert etq["ciclo_liquidacion_semanal"]["semana_4_deposito"]["fecha_deposito"] == "2026-12-08"

    # 5) Exceso de dias folio (> 3 dias: cosecha 2026-11-15 -> cooler 2026-11-19 = 4 dias) -> BLOQUEADO
    r_etq_blk = await async_client.post(
        "/api/v1/config-operativa/trazabilidad/evaluar-etiqueta-folio",
        headers=h,
        json={
            "contrato_id": hf["id"],
            "fecha_cosecha": "2026-11-15",
            "fecha_recepcion_cooler": "2026-11-19",
            "sector_codigo": "02",
            "productor_codigo": "4123",
            "huerto_codigo": "1",
            "variedad_codigo": "031",
        },
    )
    assert r_etq_blk.status_code == 200, r_etq_blk.text
    assert r_etq_blk.json()["control_dias_folio"]["dias_folio"] == 4
    assert r_etq_blk.json()["control_dias_folio"]["excede_limite"] is True
    assert r_etq_blk.json()["control_dias_folio"]["estatus"] == "BLOQUEADO"

    # 6) Conciliacion de material consignado al cierre de temporada:
    #    10,000 cajas x $1.00 MXN = $10,000 MXN retenidos; mermas reales = $1,850 MXN -> saldo neto $8,150 MXN a favor
    r_conc = await async_client.post(
        f"/api/v1/config-operativa/contratos-comerciales/{hf['id']}/conciliar-material-consignado",
        headers=h,
        json={
            "fecha_corte": "2026-11-21",
            "cajas_liquidadas_temporada": 10000,
            "tarimas_diferencia": 2,
            "carton_diferencia": 35,
            "clamshells_diferencia": 120,
            "valor_diferencias_reales": 1850.00,
            "observaciones": "Cierre temporada BIO-Hortifrut facturando solo diferencias reales",
        },
    )
    assert r_conc.status_code == 201, r_conc.text
    assert r_conc.json()["retencion_acumulada_total"] == 10000.0
    assert r_conc.json()["valor_diferencias_reales"] == 1850.0
    assert r_conc.json()["saldo_neto_cierre"] == 8150.0

    # 7) Alta de comercializador adicional sin exclusividad en BIO Arandano (multi-comercializador)
    bio_id = (await db_session.execute(text("SELECT id FROM empresas WHERE clave = 'BIO'"))).scalar()
    r_add = await async_client.post(
        "/api/v1/config-operativa/contratos-comerciales",
        headers=h,
        json={
            "empresa_id": bio_id,
            "cultivo_codigo": "ARAND",
            "codigo_contrato": "TEST-COM-ARAND-2026",
            "comprador_nombre": "Comercializador Exportación Adicional",
            "canal_tipo": "COMERCIALIZADOR_ADICIONAL",
            "exclusivo": False,
            "participacion_objetivo_pct": 50.0,
            "temporada": "2026-2027",
            "moneda": "USD",
            "precio_fijo_caja": 16.50,
            "cajas_por_tarima_estandar": 240,
            "vigente_desde": "2026-11-21",
            "motivo_cambio": "Alta de segundo canal comercializador en Arándano BIO",
        },
    )
    assert r_add.status_code == 201, r_add.text

    # Versionar presentacion Jumbo Naturipe conservando historial
    r_upd_j = await async_client.put(
        f"/api/v1/config-operativa/presentaciones/{jumbo['id']}",
        headers=h,
        json={
            "kg_netos_por_caja": 3.40,
            "tope_operativo_cajas_max": 195,
            "vigente_desde": "2026-11-21",
            "motivo_cambio": "Ajuste peso neto y tope operativo unidad 3.5 ton",
        },
    )
    assert r_upd_j.status_code == 200, r_upd_j.text
    assert r_upd_j.json()["nueva_version"]["version_num"] == 2
    assert r_upd_j.json()["nueva_version"]["kg_netos_por_caja"] == 3.4
    assert r_upd_j.json()["nueva_version"]["tope_operativo_cajas_max"] == 195
