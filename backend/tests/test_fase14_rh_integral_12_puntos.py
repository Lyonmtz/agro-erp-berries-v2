"""
Pruebas de integración Fase 14 — RH Integral (12 Puntos):
  - Ficha 360° (emergencia, alergias, salud, multicultivo y comidas destajo)
  - Subida y descarga real de documento digital del expediente
  - Capacitaciones por persona
  - Paquetes de entrevista + registro + VoBo Dirección
  - Salario mínimo CONASAMI configurable
  - Proyector / Negociador de Finiquito (Percepciones - Deducciones = Neto + escenarios 0/15/30/45/60/90d + PDF)
  - Plantilla autorizada por departamento con presupuesto semanal y mensual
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
async def test_fase14_rh_integral_12_puntos(async_client):
    headers = await _login_admin(async_client)

    # 1. Tomar un trabajador activo existente de la plantilla
    r_pl = await async_client.get("/api/v1/rh/personal/plantilla", headers=headers)
    assert r_pl.status_code == 200
    rel_id = r_pl.json()["items"][0]["relacion_id"]

    # 2. Actualizar contacto emergencia, salud, multicultivo y comidas destajo
    r_em = await async_client.put(
        f"/api/v1/rh/integral/ficha-360/{rel_id}/emergencia-operacion",
        headers=headers,
        json={
            "contacto_emergencia_nombre": "María Reyes",
            "contacto_emergencia_parentesco": "Madre",
            "contacto_emergencia_telefono": "7721234567",
            "tipo_sangre": "O+",
            "alergias": "Penicilina",
            "multicultivo_habilitado": True,
            "cultivos_autorizados": ["ARAND", "FRAMB"],
            "actividades_autorizadas": ["CULTURALES", "COSECHA"],
            "aplica_calculo_comidas_destajo": True,
        },
    )
    assert r_em.status_code == 200

    # 3. Subir archivo digital real y descargarlo
    r_up = await async_client.post(
        f"/api/v1/rh/integral/expediente/{rel_id}/subir-archivo",
        headers=headers,
        data={"tipo_documento": "ACTA_NACIMIENTO", "observaciones": "Copia digital validada"},
        files={"file": ("acta_prueba.pdf", b"%PDF-1.4\nTEST ACTA\n", "application/pdf")},
    )
    assert r_up.status_code == 201, r_up.text
    doc_id = r_up.json()["id"]

    r_dl = await async_client.get(f"/api/v1/rh/integral/expediente/archivo/{doc_id}", headers=headers)
    assert r_dl.status_code == 200
    assert r_dl.content.startswith(b"%PDF")

    # 4. Registrar capacitación
    r_cap = await async_client.post(
        f"/api/v1/rh/integral/capacitaciones/{rel_id}",
        headers=headers,
        json={
            "curso_nombre": "Inocuidad PrimusGFS Temporada 2026",
            "categoria": "INOCUIDAD_PRIMUSGFS",
            "calificacion": 98.0,
            "constancia_folio": "CAP-2026-01",
        },
    )
    assert r_cap.status_code == 201

    # 5. Consultar Ficha 360° completa
    r_360 = await async_client.get(f"/api/v1/rh/integral/ficha-360/{rel_id}", headers=headers)
    assert r_360.status_code == 200
    f360 = r_360.json()
    assert f360["persona"]["contacto_emergencia_telefono"] == "7721234567"
    assert f360["persona"]["alergias"] == "Penicilina"
    assert f360["persona"]["multicultivo_habilitado"] is True
    assert len(f360["capacitaciones"]) >= 1

    # 6. Salarios mínimos CONASAMI
    r_sm = await async_client.get("/api/v1/rh/integral/salarios-minimos", headers=headers)
    assert r_sm.status_code == 200
    assert r_sm.json()["count"] >= 1

    # 7. Proyector / Negociador de Finiquito (Percepciones - Deducciones + 15/30/45/90d + PDF)
    r_proy = await async_client.post(
        "/api/v1/rh/integral/finiquito-proyector",
        headers=headers,
        json={
            "relacion_laboral_id": rel_id,
            "salario_diario": 380.0,
            "dias_trabajados_pendientes": 5,
            "dias_compensacion_negociada": 30,
            "deduccion_isr_mxn": 300.0,
            "deduccion_imss_mxn": 120.0,
            "deduccion_prestamos_adeudos_mxn": 500.0,
        },
    )
    assert r_proy.status_code == 200
    p = r_proy.json()
    assert p["percepciones"]["total_percepciones_mxn"] > 0
    assert p["deducciones"]["total_deducciones_mxn"] == 920.0
    assert len(p["escenarios_negociacion"]) == 6

    r_proy_pdf = await async_client.post(
        "/api/v1/rh/integral/finiquito-proyector",
        headers=headers,
        json={"salario_diario": 380.0, "dias_compensacion_negociada": 45, "descargar_pdf": True},
    )
    assert r_proy_pdf.status_code == 200
    assert r_proy_pdf.content.startswith(b"%PDF")

    # 7B. Proyector de Finiquitos por Lote (múltiples personas + PDF tesorería)
    all_ids = [x["relacion_id"] for x in r_pl.json()["items"][:3]]
    r_lote = await async_client.post(
        "/api/v1/rh/integral/finiquito-proyector-lote",
        headers=headers,
        json={"relaciones_laborales_ids": all_ids, "dias_compensacion_negociada": 15, "etiqueta_lote": "Cierre Cosecha Test"},
    )
    assert r_lote.status_code == 200
    assert r_lote.json()["total_personas"] == len(all_ids)
    assert r_lote.json()["totales"]["gran_total_presupuesto_mxn"] > 0

    r_lote_pdf = await async_client.post(
        "/api/v1/rh/integral/finiquito-proyector-lote",
        headers=headers,
        json={"relaciones_laborales_ids": all_ids, "descargar_pdf": True},
    )
    assert r_lote_pdf.status_code == 200
    assert r_lote_pdf.content.startswith(b"%PDF")

    # 8. Plantilla autorizada por departamento con costo semanal y mensual
    r_aut = await async_client.get("/api/v1/rh/integral/plantilla-autorizada", headers=headers)
    assert r_aut.status_code == 200
    aut = r_aut.json()
    assert aut["resumen"]["total_plazas_autorizadas"] >= 100
    assert aut["resumen"]["costo_semanal_total_mxn"] > 0
    deptos = {d["departamento"] for d in aut["por_departamento"]}
    assert "MANTENIMIENTO" in deptos
    assert "NORMATIVIDAD_INOCUIDAD" in deptos

    # 9. Paquetes de entrevista: mínimo 10 preguntas por puesto y mínimo 5 contestadas para RECOMENDADO
    r_paq = await async_client.get("/api/v1/rh/integral/entrevistas/paquetes", headers=headers)
    assert r_paq.status_code == 200
    paq_data = r_paq.json()
    assert paq_data["minimo_preguntas_recomendado"] == 5
    assert len(paq_data["paquetes"]) >= 1
    first_paq = paq_data["paquetes"][0]
    assert len(first_paq["preguntas_json"]) >= 10

    r_sols = await async_client.get("/api/v1/rh/solicitudes", headers=headers)
    if r_sols.status_code == 200 and r_sols.json().get("items"):
        sid = r_sols.json()["items"][0]["id"]
        # Menos de 5 respuestas con RECOMENDADO debe ser 422
        r_ent_bad = await async_client.post(
            "/api/v1/rh/integral/entrevistas/registrar",
            headers=headers,
            json={
                "solicitud_id": sid,
                "paquete_id": first_paq["id"],
                "entrevistador_nombre": "Jefe RH Prueba",
                "recomendacion": "RECOMENDADO",
                "respuestas": [
                    {"pregunta": first_paq["preguntas_json"][i], "respuesta": f"Respuesta {i+1}"}
                    for i in range(4)
                ],
            },
        )
        assert r_ent_bad.status_code == 422

        # 5 respuestas con RECOMENDADO debe pasar (201)
        r_ent_ok = await async_client.post(
            "/api/v1/rh/integral/entrevistas/registrar",
            headers=headers,
            json={
                "solicitud_id": sid,
                "paquete_id": first_paq["id"],
                "entrevistador_nombre": "Jefe RH Prueba",
                "recomendacion": "RECOMENDADO",
                "respuestas": [
                    {"pregunta": first_paq["preguntas_json"][i], "respuesta": f"Respuesta válida {i+1}"}
                    for i in range(5)
                ],
            },
        )
        assert r_ent_ok.status_code == 201

        # 10. Exámenes psicométricos libres + configuración por puesto + aplicación en línea
        r_cat = await async_client.get("/api/v1/rh/psicometria/catalogo", headers=headers)
        assert r_cat.status_code == 200
        assert r_cat.json()["count"] == 6

        r_cfg = await async_client.get("/api/v1/rh/psicometria/config-puestos", headers=headers)
        assert r_cfg.status_code == 200
        assert len(r_cfg.json()["puestos"]) >= 1

        r_cand_psi = await async_client.get(f"/api/v1/rh/psicometria/candidato/{sid}", headers=headers)
        assert r_cand_psi.status_code == 200
        ex_list = r_cand_psi.json()["examenes_puesto"]
        assert len(ex_list) >= 1
        ex_test = ex_list[0]
        r_aplic = await async_client.post(
            "/api/v1/rh/psicometria/aplicar",
            headers=headers,
            json={
                "solicitud_id": sid,
                "examen_codigo": ex_test["codigo"],
                "respuestas": [
                    {"reactivo_id": r["id"], "opcion_index": 0}
                    for r in ex_test["reactivos_json"]
                ],
            },
        )
        assert r_aplic.status_code == 201
        assert r_aplic.json()["porcentaje"] >= 0
        assert r_aplic.json()["resultado"] in {"APTO", "APTO_CON_OBSERVACIONES", "NO_APTO"}

    # 11. Importadores masivos Excel/CSV: Merqry Personal IMSS + Prospectos Históricos Efectivo
    csv_mq = (
        "NUMERO_EMPLEADO,NOMBRE_COMPLETO,CURP,RFC,NSS,EMPRESA,FECHA_INGRESO,TELEFONO_EMERGENCIA\n"
        "MQ-IMP-01,Roberto Carlos Lopez Diaz,LODR920115HHGRRN01,LODR920115AB1,12345678901,NFA,2026-01-10,7721112233\n"
    ).encode("utf-8")
    r_imp_mq = await async_client.post(
        "/api/v1/rh/integral/importar/merqry-personal",
        headers=headers,
        files={"file": ("merqry_rh.csv", csv_mq, "text/csv")},
    )
    assert r_imp_mq.status_code == 201, r_imp_mq.text
    assert r_imp_mq.json()["nuevos"] + r_imp_mq.json()["actualizados"] >= 1

    csv_efec = (
        "NOMBRE_COMPLETO,CURP,TELEFONO,LOCALIDAD,PUESTO,TRANSPORTE,VILLAS,EXPERIENCIA\n"
        "Juana Perez Hernandez,PEHJ950320MGTLRR02,7725551234,Actopan,Cosechador,SI,NO,Cosecha frambuesa 2025\n"
    ).encode("utf-8")
    r_imp_ef = await async_client.post(
        "/api/v1/rh/integral/importar/prospectos-efectivo",
        headers=headers,
        files={"file": ("historico_efectivo.csv", csv_efec, "text/csv")},
    )
    assert r_imp_ef.status_code == 201, r_imp_ef.text
    assert r_imp_ef.json()["prospectos_nuevos"] + r_imp_ef.json()["actualizados"] >= 1
