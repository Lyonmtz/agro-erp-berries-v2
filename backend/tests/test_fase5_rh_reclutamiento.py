"""
Pruebas de integracion Fase 5:
  - Catalogo de 18 puestos_perfiles en 4 areas funcionales
  - Baterias exactas P1-A3 (12 pruebas) con bloqueo duro de pruebas obligatorias (C3 25/25)
  - Reclutamiento publico QR (/api/v1/public/rh/*) con captura y sanitizacion de ?origen=
  - Metricas de conversion por canal de reclutamiento
  - Checklist digital de expediente, emision de paquete documental DOCX/PDF
  - Motor de plantillas editables/versionadas preservando snapshot inmutable de v1
  - Contratacion a personas + relaciones_laborales respetando circuitos IMSS_MERQRY vs ESPECIAL_CONTABILIDAD
"""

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
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_fase5_seeds_puestos_baterias_y_plantillas_downloads(
    async_client: AsyncClient,
    db_session: AsyncSession,
):
    headers = await _login_admin(async_client)

    # 1) 18 perfiles de puesto en 4 areas funcionales
    r_puestos = await async_client.get("/api/v1/rh/puestos", headers=headers)
    assert r_puestos.status_code == 200, r_puestos.text
    puestos = r_puestos.json()["items"]
    assert len(puestos) == 18
    areas = {p["area_funcional"] for p in puestos}
    assert areas == {"PRODUCCION", "COSECHA", "MANTENIMIENTO", "ADMINISTRATIVO"}

    # 2) 12 pruebas exactas P1-A3 y regla critica C3 (25/25 obligatorio 100%)
    r_bat = await async_client.get("/api/v1/rh/baterias", headers=headers)
    assert r_bat.status_code == 200, r_bat.text
    baterias = {b["codigo"]: b for b in r_bat.json()["items"]}
    assert set(baterias.keys()) == {
        "P1", "P2", "P3",
        "C1", "C2", "C3",
        "M1", "M2", "M3",
        "A1", "A2", "A3",
    }
    assert baterias["C3"]["ponderacion_maxima"] == 25.0
    assert baterias["C3"]["puntaje_minimo_aprobatorio"] == 25.0
    assert baterias["C3"]["obligatorio"] is True
    assert baterias["C3"]["puntaje_global_minimo_area"] == 85.0
    assert baterias["P1"]["puntaje_global_minimo_area"] == 80.0
    assert "pH 5.2-5.6" in baterias["P1"]["criterios_evaluacion"]
    assert "MMDDAA+SS" in baterias["C2"]["criterios_evaluacion"]
    assert "LOTO" in baterias["M2"]["criterios_evaluacion"]
    assert "PrimusGFS/Módulo 9" in baterias["A1"]["criterios_evaluacion"]

    # 3) Plantillas legales versionables precargadas (7 base + 22 ciclo laboral F06-F30 / Adendum / Actas)
    r_pl = await async_client.get("/api/v1/rh/plantillas", headers=headers)
    assert r_pl.status_code == 200, r_pl.text
    plantillas = {p["codigo_plantilla"]: p for p in r_pl.json()["items"]}
    expected_core = {
        "DOC_CONTRATO_TEMP",
        "DOC_CONTRATO_INDET",
        "DOC_CARTA_COMPROMISO",
        "DOC_RESP_INOCUIDAD",
        "DOC_RESP_EPP_HERR",
        "DOC_CONFIDENCIALIDAD",
        "DOC_AVISO_PRIVACIDAD",
        "DOC_ADENDUM_CONTRATO",
        "DOC_F15_SOLICITUD_PRESTAMO",
        "DOC_F17_ACTA_GENERAL",
        "DOC_F30_NO_ADEUDO",
    }
    assert expected_core.issubset(set(plantillas.keys()))
    assert len(plantillas) >= 29
    for cod, pl in plantillas.items():
        assert pl["version_num"] == 1
        assert pl["activo"] is True
        assert "{{nombre_completo}}" in pl["contenido_texto"], f"Falta marcador en {cod}"

    # 4) Nuevos flujos operativos v2.4.0: Seguimiento de Firmas, Requisiciones (F01-F02) y Prestamos (F15)
    r_seg = await async_client.get("/api/v1/rh/documentos-emitidos/seguimiento", headers=headers)
    assert r_seg.status_code == 200, r_seg.text

    r_req = await async_client.post(
        "/api/v1/rh/requisiciones",
        headers=headers,
        json={
            "empresa_clave": "NFA",
            "area_funcional": "COSECHA",
            "puesto_nombre": "Cosechador Frambuesa",
            "cantidad_vacantes": 10,
            "circuito_pago": "IMSS_MERQRY",
            "esquema_pago": "DESTAJO",
            "justificacion": "Pico de cosecha modulo 1",
        },
    )
    assert r_req.status_code == 201, r_req.text
    req_id = r_req.json()["id"]
    r_req_aut = await async_client.patch(
        f"/api/v1/rh/requisiciones/{req_id}/estatus",
        headers=headers,
        json={"estatus": "AUTORIZADA"},
    )
    assert r_req_aut.status_code == 200, r_req_aut.text
    assert r_req_aut.json()["estatus"] == "AUTORIZADA"

    r_pre = await async_client.post(
        "/api/v1/rh/prestamos",
        headers=headers,
        json={
            "trabajador_nombre": "TRABAJADOR PRUEBA F15",
            "circuito_pago": "ESPECIAL_CONTABILIDAD",
            "monto_solicitado_mxn": 2000.0,
            "plazo_semanas": 4,
            "motivo": "Apoyo medico",
        },
    )
    assert r_pre.status_code == 201, r_pre.text
    pre_id = r_pre.json()["id"]
    r_pre_ap = await async_client.patch(
        f"/api/v1/rh/prestamos/{pre_id}/accion",
        headers=headers,
        json={"accion": "APROBAR"},
    )
    assert r_pre_ap.status_code == 200, r_pre_ap.text
    r_pre_ab = await async_client.patch(
        f"/api/v1/rh/prestamos/{pre_id}/accion",
        headers=headers,
        json={"accion": "ABONAR"},
    )
    assert r_pre_ab.status_code == 200, r_pre_ab.text
    assert r_pre_ab.json()["saldo_pendiente_mxn"] == 1500.0
    r_pre_liq = await async_client.patch(
        f"/api/v1/rh/prestamos/{pre_id}/accion",
        headers=headers,
        json={"accion": "LIQUIDAR"},
    )
    assert r_pre_liq.status_code == 200, r_pre_liq.text
    assert r_pre_liq.json()["estatus"] == "LIQUIDADO"
    assert r_pre_liq.json()["saldo_pendiente_mxn"] == 0.0

    # 5) Planeacion semanal de cosecha por cultivo v2.5.0 (Frambuesa, Arandano, Fresa)
    r_plan = await async_client.get("/api/v1/rh/planeacion-cosecha/tablero", headers=headers)
    assert r_plan.status_code == 200, r_plan.text
    plan = r_plan.json()
    assert {"FRAMB", "ARAND", "FRESA"}.issubset(set(plan["por_cultivo"].keys()))
    assert plan["resumen_rancho"]["total_plantas_rancho"] > 0
    assert plan["por_cultivo"]["FRAMB"]["totales"]["cajas_totales"] > 130000
    assert plan["por_cultivo"]["ARAND"]["totales"]["cajas_totales"] > 32000
    assert plan["resumen_rancho"]["pico_rancho_personal"] > 200

    # Generar requisiciones F01 directo desde Semana 12 de Frambuesa
    r_f01 = await async_client.post(
        "/api/v1/rh/planeacion-cosecha/generar-requisiciones",
        headers=headers,
        json={
            "ciclo_clave": "2026-2027",
            "cultivo_clave": "FRAMB",
            "semana_objetivo": 12,
            "empresa_clave": "NFA",
            "circuito_pago": "IMSS_MERQRY",
        },
    )
    assert r_f01.status_code == 201, r_f01.text
    assert r_f01.json()["total"] == 3

    # 6) Planograma multi-cultivo y multi-estructura v2.6.0 (ej. Tomate + Macrotunel)
    r_cult = await async_client.post(
        "/api/v1/rh/planeacion-cosecha/cultivos",
        headers=headers,
        json={
            "ciclo_clave": "2026-2027",
            "cultivo_clave": "TOMATE",
            "cultivo_nombre": "Tomate Saladette",
            "color_hex": "#ea580c",
            "unidad_cosecha": "Cajas",
        },
    )
    assert r_cult.status_code == 201, r_cult.text
    r_bl = await async_client.post(
        "/api/v1/rh/planeacion-cosecha/planograma/bloque",
        headers=headers,
        json={
            "rancho_clave": "RANCHO_PRINCIPAL",
            "ciclo_clave": "2026-2027",
            "modulo_etiqueta": "Macrotúnel 1",
            "tipo_estructura": "MACROTUNEL",
            "cultivo_clave": "TOMATE",
            "variedad": "Saladette",
            "superficie_ha": 1.5,
            "estatus": "ACTIVO",
        },
    )
    assert r_bl.status_code == 201, r_bl.text
    r_plan2 = await async_client.get("/api/v1/rh/planeacion-cosecha/tablero", headers=headers)
    assert r_plan2.status_code == 200, r_plan2.text
    assert "TOMATE" in r_plan2.json()["por_cultivo"]
    assert any(b["modulo_etiqueta"] == "Macrotúnel 1" and b["tipo_estructura"] == "MACROTUNEL" for b in r_plan2.json()["planograma"])

    # 7) ATS / CRM de Reclutamiento v2.9.0 (resumen de avance y actividad)
    r_ats = await async_client.get("/api/v1/rh/ats/resumen", headers=headers)
    assert r_ats.status_code == 200, r_ats.text
    ats_data = r_ats.json()
    assert "vacantes" in ats_data and "bandeja" in ats_data and "actividad" in ats_data
    r_dup = await async_client.get(
        "/api/v1/rh/ats/verificar-duplicado",
        params={"curp": "PELJ950510HHGRZN01", "nombre": "JUAN", "apellido_paterno": "PEREZ"},
        headers=headers,
    )
    assert r_dup.status_code == 200, r_dup.text
    assert "curp_duplicada" in r_dup.json() and "homonimos" in r_dup.json()


@pytest.mark.asyncio
async def test_fase5_flujo_publico_qr_origen_y_metricas_canales(
    async_client: AsyncClient,
):
    # 1) Listar vacantes publicas sin JWT
    r_vac = await async_client.get("/api/v1/public/rh/vacantes", params={"area_funcional": "COSECHA"})
    assert r_vac.status_code == 200, r_vac.text
    vacantes = r_vac.json()["vacantes"]
    assert len(vacantes) >= 6
    cosechador = next(v for v in vacantes if v["codigo"] == "COS-CORTADOR")

    # 2) Postulacion con ?origen= sucio -> sanitizado a LONA_ACTOPAN_2026
    r_sol1 = await async_client.post(
        "/api/v1/public/rh/solicitud-empleo",
        params={"origen": "lona actopan 2026!!"},
        json={
            "nombre_completo": "María Guadalupe Hernández",
            "telefono": "7721002233",
            "curp": "HEGM950510MHGRZN01",
            "municipio": "Actopan",
            "empresa_preferida": "NFA",
            "area_interes": "COSECHA",
            "puesto_id": cosechador["id"],
        },
    )
    assert r_sol1.status_code == 201, r_sol1.text
    s1 = r_sol1.json()
    assert s1["folio"].startswith("SOL-")
    assert s1["canal_origen"] == "LONA_ACTOPAN_2026"
    assert s1["estado"] == "NUEVO"
    assert s1["accion_curp"] == "NUEVA_SOLICITUD"

    # 3) Postulacion sin origen -> fallback DIRECTO
    r_sol2 = await async_client.post(
        "/api/v1/public/rh/solicitud-empleo",
        json={
            "nombre_completo": "José Luis Ramírez",
            "telefono": "7721004455",
            "curp": "RALJ930412HHGRZN02",
            "municipio": "San Salvador",
            "empresa_preferida": "BIO",
            "area_interes": "COSECHA",
            "puesto_id": cosechador["id"],
        },
    )
    assert r_sol2.status_code == 201, r_sol2.text
    s2 = r_sol2.json()
    assert s2["canal_origen"] == "DIRECTO"

    # 4) Consulta publica por folio
    r_pub = await async_client.get(f"/api/v1/public/rh/solicitud-empleo/{s1['folio']}")
    assert r_pub.status_code == 200, r_pub.text
    assert r_pub.json()["canal_origen"] == "LONA_ACTOPAN_2026"
    assert r_pub.json()["estado"] == "NUEVO"

    # 5) Metricas por canal protegidas con JWT
    headers = await _login_admin(async_client)
    r_met = await async_client.get("/api/v1/rh/metricas-canales", headers=headers)
    assert r_met.status_code == 200, r_met.text
    canales = {c["canal_origen"]: c for c in r_met.json()["canales"]}
    assert canales["LONA_ACTOPAN_2026"]["total_solicitudes"] == 1
    assert canales["DIRECTO"]["total_solicitudes"] == 1


@pytest.mark.asyncio
async def test_fase5_bateria_cosecha_bloqueo_c3_plantillas_versionadas_y_contratacion(
    async_client: AsyncClient,
    db_session: AsyncSession,
):
    headers = await _login_admin(async_client)

    # Obtener puesto COS-CORTADOR
    r_vac = await async_client.get("/api/v1/public/rh/vacantes", params={"area_funcional": "COSECHA"})
    cosechador = next(v for v in r_vac.json()["vacantes"] if v["codigo"] == "COS-CORTADOR")

    # Crear 2 candidatos
    r_c1 = await async_client.post(
        "/api/v1/public/rh/solicitud-empleo",
        params={"origen": "FACEBOOK_ADS"},
        json={
            "nombre_completo": "Pedro Antonio Cruz",
            "telefono": "7721110001",
            "curp": "FCRH900101HHGRZN01",
            "domicilio": "Actopan, Hidalgo",
            "empresa_preferida": "NFA",
            "area_interes": "COSECHA",
            "puesto_id": cosechador["id"],
        },
    )
    assert r_c1.status_code == 201, r_c1.text
    c1 = r_c1.json()

    r_c2 = await async_client.post(
        "/api/v1/public/rh/solicitud-empleo",
        params={"origen": "REFERIDO"},
        json={
            "nombre_completo": "Ana Laura Morales",
            "telefono": "7721110002",
            "curp": "FCRH920202MHGRZN02",
            "domicilio": "Ixmiquilpan, Hidalgo",
            "empresa_preferida": "BIO",
            "area_interes": "COSECHA",
            "puesto_id": cosechador["id"],
        },
    )
    assert r_c2.status_code == 201, r_c2.text
    c2 = r_c2.json()

    # 1) Evaluar C1 con puntaje total 88 (>=85) pero reprobando C3 (20/25 en lugar de 25/25)
    r_eval_fail = await async_client.post(
        f"/api/v1/rh/candidatos/{c1['id']}/evaluaciones",
        headers=headers,
        json={
            "evaluaciones": [
                {"prueba_codigo": "C1", "calificacion": 40},
                {"prueba_codigo": "C2", "calificacion": 28},
                {"prueba_codigo": "C3", "calificacion": 20, "observaciones": "Falto lavado manos"},
            ]
        },
    )
    assert r_eval_fail.status_code == 200, r_eval_fail.text
    assert r_eval_fail.json()["bateria_aprobada"] is False
    assert "C3" in r_eval_fail.json()["obligatorias_faltantes_o_reprobadas"]

    # Intentar avanzar a PRUEBAS_APROBADAS -> BLOQUEO DURO 422
    r_block = await async_client.patch(
        f"/api/v1/rh/candidatos/{c1['id']}/estado",
        headers=headers,
        json={"nuevo_estado": "PRUEBAS_APROBADAS"},
    )
    assert r_block.status_code == 422
    assert r_block.json()["detail"]["code"] == "PRUEBAS_OBLIGATORIAS_PENDIENTES"

    # 2) Corregir C3 a 25/25 (total 93 >= 85) -> aprueba bateria y avanza estado
    r_eval_ok = await async_client.post(
        f"/api/v1/rh/candidatos/{c1['id']}/evaluaciones",
        headers=headers,
        json={"evaluaciones": [{"prueba_codigo": "C3", "calificacion": 25}]},
    )
    assert r_eval_ok.status_code == 200, r_eval_ok.text
    assert r_eval_ok.json()["bateria_aprobada"] is True
    assert r_eval_ok.json()["puntaje_total"] == 93.0

    r_adv = await async_client.patch(
        f"/api/v1/rh/candidatos/{c1['id']}/estado",
        headers=headers,
        json={"nuevo_estado": "DOCUMENTACION"},
    )
    assert r_adv.status_code == 200, r_adv.text

    # 3) Actualizar checklist digital de documentos
    r_doc_chk = await async_client.put(
        f"/api/v1/rh/candidatos/{c1['id']}/documentos",
        headers=headers,
        json={"tipo_documento": "INE", "estatus": "VALIDADO", "ruta_archivo": "/uploads/ine_c1.pdf"},
    )
    assert r_doc_chk.status_code == 200, r_doc_chk.text
    assert r_doc_chk.json()["estatus"] == "VALIDADO"

    # 4) Generar paquete documental v1 para Candidato 1 y descargar DOCX y PDF
    r_gen1 = await async_client.post(
        f"/api/v1/rh/candidatos/{c1['id']}/generar-documentos",
        headers=headers,
        json={
            "codigos_plantilla": [
                "DOC_CARTA_COMPROMISO",
                "DOC_RESP_INOCUIDAD",
                "DOC_RESP_EPP_HERR",
                "DOC_AVISO_PRIVACIDAD",
            ],
            "empresa_clave": "NFA",
            "modulo_asignado": "Módulo 1.1",
            "esquema_pago": "ESPECIAL_EFECTIVO",
            "salario_o_tarifa": "$28.00 MXN/caja (mínimo semanal $2,350.00)",
            "formato_descarga": "DOCX",
        },
    )
    assert r_gen1.status_code == 201, r_gen1.text
    docs_c1 = r_gen1.json()["documentos_emitidos"]
    assert len(docs_c1) == 4
    carta_c1 = next(d for d in docs_c1 if d["codigo_plantilla"] == "DOC_CARTA_COMPROMISO")
    assert carta_c1["version_plantilla"] == 1
    assert "Pedro Antonio Cruz" in carta_c1["contenido_renderizado"]
    assert c1["folio"] in carta_c1["contenido_renderizado"]
    assert "{{" not in carta_c1["contenido_renderizado"]
    v1_snapshot_hash = carta_c1["sha256_snapshot"]

    # Descargar DOCX (ZIP magic PK) y PDF (%PDF-1.4)
    r_docx = await async_client.get(
        f"/api/v1/rh/documentos-emitidos/{carta_c1['id']}/descargar",
        params={"formato": "DOCX"},
        headers=headers,
    )
    assert r_docx.status_code == 200
    assert r_docx.content[:2] == b"PK"

    r_pdf = await async_client.get(
        f"/api/v1/rh/documentos-emitidos/{carta_c1['id']}/descargar",
        params={"formato": "PDF"},
        headers=headers,
    )
    assert r_pdf.status_code == 200
    assert r_pdf.content.startswith(b"%PDF-1.4")

    # 5) Crear nueva version (v2) de DOC_CARTA_COMPROMISO
    r_pls = await async_client.get("/api/v1/rh/plantillas", headers=headers)
    carta_tpl_v1 = next(
        p for p in r_pls.json()["items"] if p["codigo_plantilla"] == "DOC_CARTA_COMPROMISO"
    )
    r_ver = await async_client.put(
        f"/api/v1/rh/plantillas/{carta_tpl_v1['id']}/nueva-version",
        headers=headers,
        json={
            "contenido_texto": carta_tpl_v1["contenido_texto"] + "\n\nCLAUSULA_ADENDUM_V2: Bono puntualidad 2026-2027.",
            "motivo_cambio": "Adendum operativo temporada 2026-2027",
        },
    )
    assert r_ver.status_code == 200, r_ver.text
    assert r_ver.json()["nueva_version"]["version_num"] == 2

    # Verificar que Candidato 1 CONSERVA intacto su snapshot v1 (sin CLAUSULA_ADENDUM_V2)
    r_det1 = await async_client.get(f"/api/v1/rh/solicitudes/{c1['id']}", headers=headers)
    assert r_det1.status_code == 200
    carta_c1_after = next(
        d for d in r_det1.json()["documentos_emitidos"] if d["id"] == carta_c1["id"]
    )
    assert carta_c1_after["version_plantilla"] == 1
    assert carta_c1_after["sha256_snapshot"] == v1_snapshot_hash
    assert "CLAUSULA_ADENDUM_V2" not in carta_c1_after["contenido_renderizado"]

    # Emitir DOC_CARTA_COMPROMISO para Candidato 2 -> debe recibir v2 con CLAUSULA_ADENDUM_V2
    r_gen2 = await async_client.post(
        f"/api/v1/rh/candidatos/{c2['id']}/generar-documentos",
        headers=headers,
        json={
            "codigos_plantilla": ["DOC_CARTA_COMPROMISO"],
            "empresa_clave": "BIO",
            "modulo_asignado": "Módulo 2.1",
            "esquema_pago": "DESTAJO",
            "salario_o_tarifa": "$30.00 MXN/caja",
            "formato_descarga": "PDF",
        },
    )
    assert r_gen2.status_code == 201, r_gen2.text
    carta_c2 = r_gen2.json()["documentos_emitidos"][0]
    assert carta_c2["version_plantilla"] == 2
    assert "CLAUSULA_ADENDUM_V2" in carta_c2["contenido_renderizado"]
    assert "Ana Laura Morales" in carta_c2["contenido_renderizado"]

    # 6) Contratar Candidato 1 en esquema ESPECIAL_EFECTIVO -> circuito ESPECIAL_CONTABILIDAD
    r_hire1 = await async_client.post(
        f"/api/v1/rh/candidatos/{c1['id']}/contratar",
        headers=headers,
        json={
            "empresa_clave": "NFA",
            "numero_empleado": "RH5-ESP-001",
            "esquema_pago": "ESPECIAL_EFECTIVO",
        },
    )
    assert r_hire1.status_code == 201, r_hire1.text
    h1 = r_hire1.json()
    assert h1["estado"] == "CONTRATADO"
    assert h1["circuito_pago"] == "ESPECIAL_CONTABILIDAD"

    # Aprobar bateria a Candidato 2 y contratar en DESTAJO -> circuito IMSS_MERQRY
    await async_client.post(
        f"/api/v1/rh/candidatos/{c2['id']}/evaluaciones",
        headers=headers,
        json={
            "evaluaciones": [
                {"prueba_codigo": "C1", "calificacion": 40},
                {"prueba_codigo": "C2", "calificacion": 28},
                {"prueba_codigo": "C3", "calificacion": 25},
            ]
        },
    )
    r_hire2 = await async_client.post(
        f"/api/v1/rh/candidatos/{c2['id']}/contratar",
        headers=headers,
        json={
            "empresa_clave": "BIO",
            "numero_empleado": "RH5-IMSS-002",
            "esquema_pago": "DESTAJO",
        },
    )
    assert r_hire2.status_code == 201, r_hire2.text
    assert r_hire2.json()["circuito_pago"] == "IMSS_MERQRY"

    # 7) Verificar rastro en auditoria_universal
    aud_cnt = (
        await db_session.execute(
            text("SELECT COUNT(*) FROM auditoria_universal WHERE modulo = 'rh_reclutamiento'")
        )
    ).scalar()
    assert int(aud_cnt) >= 5


@pytest.mark.asyncio
async def test_fase5_curp_obligatoria_actualiza_activa_y_crea_reingreso_otro_periodo(
    async_client: AsyncClient,
):
    headers = await _login_admin(async_client)
    r_vac = await async_client.get("/api/v1/public/rh/vacantes", params={"area_funcional": "COSECHA"})
    cosechador = next(v for v in r_vac.json()["vacantes"] if v["codigo"] == "COS-CORTADOR")

    # 1) CURP invalida -> 422
    r_bad = await async_client.post(
        "/api/v1/public/rh/solicitud-empleo",
        json={
            "nombre_completo": "Luis Ángel Torres",
            "telefono": "7729991111",
            "curp": "INVALIDA1234567890",
            "area_interes": "COSECHA",
            "puesto_id": cosechador["id"],
        },
    )
    assert r_bad.status_code == 422

    # 2) Primera postulacion valida -> NUEVA_SOLICITUD
    curp_valida = "TOAL940815HHGRZN05"
    r1 = await async_client.post(
        "/api/v1/public/rh/solicitud-empleo",
        json={
            "nombre_completo": "Luis Ángel Torres",
            "telefono": "7729991111",
            "curp": curp_valida,
            "localidad": "Actopan",
            "area_interes": "COSECHA",
            "puesto_id": cosechador["id"],
        },
    )
    assert r1.status_code == 201, r1.text
    s1 = r1.json()
    assert s1["accion_curp"] == "NUEVA_SOLICITUD"
    assert s1["es_reingreso"] is False

    # 3) Misma CURP mientras solicitud sigue abierta -> actualiza datos y conserva el mismo folio
    r2 = await async_client.post(
        "/api/v1/public/rh/solicitud-empleo",
        json={
            "nombre_completo": "Luis Ángel Torres",
            "telefono": "7729992222",
            "curp": curp_valida,
            "localidad": "San Salvador",
            "area_interes": "COSECHA",
            "puesto_id": cosechador["id"],
        },
    )
    assert r2.status_code == 201, r2.text
    s2 = r2.json()
    assert s2["accion_curp"] == "ACTUALIZADA_SOLICITUD_ACTIVA"
    assert s2["folio"] == s1["folio"]
    assert s2["telefono"] == "7729992222"
    assert s2["localidad"] == "San Salvador"

    # 4) Cerrar solicitud del periodo anterior (DESCARTADO) y volver a postular -> NUEVO_PERIODO_REINGRESO
    r_close = await async_client.patch(
        f"/api/v1/rh/candidatos/{s1['id']}/estado",
        headers=headers,
        json={"nuevo_estado": "DESCARTADO", "observaciones": "Cierre periodo anterior"},
    )
    assert r_close.status_code == 200, r_close.text

    r3 = await async_client.post(
        "/api/v1/public/rh/solicitud-empleo",
        json={
            "nombre_completo": "Luis Ángel Torres",
            "telefono": "7729993333",
            "curp": curp_valida,
            "localidad": "Actopan",
            "area_interes": "COSECHA",
            "puesto_id": cosechador["id"],
        },
    )
    assert r3.status_code == 201, r3.text
    s3 = r3.json()
    assert s3["accion_curp"] == "NUEVO_PERIODO_REINGRESO"
    assert s3["folio"] != s1["folio"]
    assert s3["es_reingreso"] is True
    assert s3["solicitud_anterior_id"] == s1["id"]
    assert "REINGRESO" in (s3["alerta_reingreso"] or "")


@pytest.mark.asyncio
async def test_fase5_politicas_aumento_calculo_incremento_finiquito_lft_y_expediente_activo(
    async_client: AsyncClient,
):
    headers = await _login_admin(async_client)

    # 1) Plantilla activa + tabulador + 4 politicas de aumento
    r_pl = await async_client.get("/api/v1/rh/personal/plantilla", headers=headers)
    assert r_pl.status_code == 200, r_pl.text
    trabajador = r_pl.json()["items"][0]

    r_pol = await async_client.get("/api/v1/rh/personal/politicas-aumento", headers=headers)
    assert r_pol.status_code == 200, r_pol.text
    assert len(r_pol.json()["items"]) == 4
    pol_merito = next(p for p in r_pol.json()["items"] if p["codigo_politica"] == "POL-MERITO-PROD")

    # 2) Registrar calculo de incremento salarial (+6% sobre $330 -> $349.80)
    r_inc = await async_client.post(
        "/api/v1/rh/personal/incrementos",
        headers=headers,
        json={
            "relacion_laboral_id": trabajador["relacion_id"],
            "politica_id": pol_merito["id"],
            "salario_diario_anterior": 330.00,
            "porcentaje_aplicado": 6.0,
            "motivo": "Productividad sobresaliente en temporada",
        },
    )
    assert r_inc.status_code == 201, r_inc.text
    assert r_inc.json()["salario_diario_nuevo"] == 349.8
    assert r_inc.json()["fuera_de_rango_politica"] is False

    # 3) Calcular Finiquito LFT (JSON + PDF)
    r_fin = await async_client.post(
        "/api/v1/rh/personal/finiquitos/calcular",
        headers=headers,
        json={
            "relacion_laboral_id": trabajador["relacion_id"],
            "salario_diario": 349.80,
            "dias_trabajados_pendientes": 5,
            "causa_baja": "RENUNCIA_VOLUNTARIA",
            "descargar_pdf": False,
        },
    )
    assert r_fin.status_code == 200, r_fin.text
    assert r_fin.json()["total_finiquito_mxn"] > 1749.0

    r_fin_pdf = await async_client.post(
        "/api/v1/rh/personal/finiquitos/calcular",
        headers=headers,
        json={
            "relacion_laboral_id": trabajador["relacion_id"],
            "salario_diario": 349.80,
            "dias_trabajados_pendientes": 5,
            "causa_baja": "RENUNCIA_VOLUNTARIA",
            "descargar_pdf": True,
        },
    )
    assert r_fin_pdf.status_code == 200
    assert r_fin_pdf.content.startswith(b"%PDF-1.4")

    # 4) Expediente digital del trabajador activo (10 docs) y validacion de INE
    r_exp = await async_client.get(
        f"/api/v1/rh/personal/plantilla/{trabajador['relacion_id']}/expediente",
        headers=headers,
    )
    assert r_exp.status_code == 200, r_exp.text
    assert len(r_exp.json()["documentos"]) == 10

    r_upd = await async_client.put(
        f"/api/v1/rh/personal/plantilla/{trabajador['relacion_id']}/expediente",
        headers=headers,
        json={"tipo_documento": "INE", "estatus": "VALIDADO"},
    )
    assert r_upd.status_code == 200, r_upd.text
    assert r_upd.json()["estatus"] == "VALIDADO"


