"""
Pruebas de integración Fase 12 — Ciclo de Vida Completo de Administración de Personal:
Contratación directa (CURP + QR) -> Inducción/Onboarding -> Movimientos ->
Incidencias/Actas (+ PDF) -> Baja Formal con No Adeudo (+ Constancia PDF).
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
async def test_fase12_ciclo_vida_completo_contratacion_a_baja(async_client):
    client = async_client
    headers = await _login_admin(client)

    # 1. Catálogo de puestos nominales
    r_puestos = await client.get("/api/v1/rh/ciclo-vida/puestos-catalogo", headers=headers)
    assert r_puestos.status_code == 200
    puestos = r_puestos.json()["items"]
    assert len(puestos) >= 1

    # 2. Contratación / Alta directa con CURP válida (18 caracteres)
    curp_test = "FCRH910815HGTLRR08"
    r_alta = await client.post(
        "/api/v1/rh/ciclo-vida/alta-directa",
        headers=headers,
        json={
            "empresa_clave": "NFA",
            "circuito_pago": "IMSS_MERQRY",
            "numero_empleado": "RH5-CICLO-991",
            "curp": curp_test,
            "nombre": "Roberto",
            "apellido_paterno": "Mendoza",
            "apellido_materno": "Cruz",
            "puesto_nominal_id": puestos[0]["id"],
            "modulo_asignado": "Módulo 1.1",
        },
    )
    assert r_alta.status_code == 201, r_alta.text
    alta = r_alta.json()
    rel_id = alta["relacion_laboral_id"]
    assert alta["estatus"] == "ACTIVO"
    assert alta["clave_interna_qr"] == "QR-RH5-CICLO-991"

    # 3. Completar etapa de Inducción / Onboarding
    r_onb = await client.put(
        f"/api/v1/rh/ciclo-vida/{rel_id}/onboarding",
        headers=headers,
        json={
            "etapa_codigo": "INDUCCION_PRIMUSGFS",
            "completado": True,
            "observaciones": "Aprobó capacitación inicial PrimusGFS.",
        },
    )
    assert r_onb.status_code == 200
    assert r_onb.json()["completado"] is True

    # 4. Registrar Movimiento / Promoción
    r_mov = await client.post(
        f"/api/v1/rh/ciclo-vida/{rel_id}/movimientos",
        headers=headers,
        json={
            "tipo_movimiento": "PROMOCION",
            "valor_anterior": "Operador Agrícola",
            "valor_nuevo": "Líder de Cuadrilla Módulo 1.1",
            "motivo": "Excelente rendimiento y cero rechazos en cosecha.",
        },
    )
    assert r_mov.status_code == 201

    # 5. Registrar Incidencia (Vacaciones) y Acta Administrativa + Descargar PDF
    r_inc = await client.post(
        f"/api/v1/rh/ciclo-vida/{rel_id}/incidencias",
        headers=headers,
        json={
            "tipo_evento": "ACTA_ADMINISTRATIVA",
            "dias_afectados": 1,
            "folio_referencia": "ACTA-2026-014",
            "articulo_lft_o_reglamento": "Art. 47 LFT / Reglamento Inocuidad",
            "motivo_detalle": "Ingreso a invernadero sin lavado reglamentario de manos.",
            "testigos": "Supervisor Norte, Auxiliar RH",
        },
    )
    assert r_inc.status_code == 201
    inc_id = r_inc.json()["id"]

    r_inc_pdf = await client.get(f"/api/v1/rh/ciclo-vida/incidencias/{inc_id}/pdf", headers=headers)
    assert r_inc_pdf.status_code == 200
    assert r_inc_pdf.content.startswith(b"%PDF")

    # 6. Procedimiento Formal de Baja + Checklist de No Adeudo + Ejecución + Constancia PDF
    r_baja = await client.post(
        f"/api/v1/rh/ciclo-vida/{rel_id}/baja",
        headers=headers,
        json={
            "causa_baja": "RENUNCIA_VOLUNTARIA",
            "entrega_herramienta_epp": True,
            "entrega_gafete_qr": True,
            "no_adeudo_almacen_villas": True,
            "baja_imss_o_cierre_circuito": True,
            "entrevista_salida_realizada": True,
            "firma_carta_renuncia_o_convenio": True,
            "monto_finiquito_mxn": 4250.50,
            "motivo_salida_entrevista": "Cambio de residencia familiar.",
        },
    )
    assert r_baja.status_code == 200
    assert r_baja.json()["estatus_proceso"] == "LIBERADA"

    r_exec = await client.post(f"/api/v1/rh/ciclo-vida/{rel_id}/baja/ejecutar", headers=headers)
    assert r_exec.status_code == 200
    assert r_exec.json()["estatus"] == "BAJA"
    assert r_exec.json()["estatus_proceso"] == "CERRADA"

    r_const = await client.get(f"/api/v1/rh/ciclo-vida/{rel_id}/baja/constancia-pdf", headers=headers)
    assert r_const.status_code == 200
    assert r_const.content.startswith(b"%PDF")

    # 7. Verificar Kardex 360° consolidado
    r_kardex = await client.get(f"/api/v1/rh/ciclo-vida/{rel_id}/resumen", headers=headers)
    assert r_kardex.status_code == 200
    k = r_kardex.json()
    assert k["trabajador"]["estatus"] == "BAJA"
    assert k["onboarding"]["completadas"] >= 1
    assert len(k["movimientos"]) >= 2  # ALTA_INICIAL + PROMOCION
    assert len(k["incidencias_actas"]) >= 1
    assert k["proceso_baja"]["estatus_proceso"] == "CERRADA"
