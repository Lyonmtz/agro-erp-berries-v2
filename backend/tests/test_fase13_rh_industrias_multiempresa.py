"""
Pruebas de integración Fase 13 — RH Multi-Empresa y Tropicalización por Industria:
  - 6 perfiles de industria pre-cargados (Agro, Manufactura, Retail, Logística, Construcción, Tecnología)
  - Alta de nueva empresa de Manufactura (TEST-MFG)
  - Contratación directa de trabajador en la nueva empresa (sin restricción a NFA/BIO)
  - Tropicalización de la empresa a Logística con norma y etiqueta personalizadas
"""

import pytest
from sqlalchemy import text


async def _login_admin(client):
    resp = await client.post(
        "/api/v1/auth/login",
        json={"username": "admin.dir", "password": "AdminBerries2026!"},
    )
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


@pytest.mark.asyncio
async def test_fase13_rh_multiempresa_y_tropicalizacion_industrias(async_client, db_session):
    headers = await _login_admin(async_client)

    try:
        # 1. Verificar catálogo de 6 perfiles de industria
        r_perf = await async_client.get("/api/v1/rh/industrias/perfiles", headers=headers)
        assert r_perf.status_code == 200
        codigos = {p["codigo"] for p in r_perf.json()["items"]}
        assert {
            "AGROINDUSTRIA_BERRIES",
            "MANUFACTURA_INDUSTRIAL",
            "COMERCIO_RETAIL_SERVICIOS",
            "LOGISTICA_TRANSPORTE",
            "CONSTRUCCION_OBRA",
            "TECNOLOGIA_OFICINA",
        }.issubset(codigos)

        # 2. Registrar nueva empresa en giro Manufactura
        r_new = await async_client.post(
            "/api/v1/rh/industrias/empresas",
            headers=headers,
            json={
                "clave": "TEST-MFG",
                "razon_social": "Manufactura Industrial del Bajío S.A. de C.V.",
                "rfc": "MIB260101AA1",
                "industria_codigo": "MANUFACTURA_INDUSTRIAL",
                "pais_codigo": "MX",
                "moneda_codigo": "MXN",
            },
        )
        assert r_new.status_code == 201, r_new.text
        assert r_new.json()["industria_codigo"] == "MANUFACTURA_INDUSTRIAL"

        # 3. Contratar trabajador directamente en la nueva empresa TEST-MFG
        r_alta = await async_client.post(
            "/api/v1/rh/ciclo-vida/alta-directa",
            headers=headers,
            json={
                "empresa_clave": "TEST-MFG",
                "circuito_pago": "IMSS_MERQRY",
                "numero_empleado": "RH5-MFG-001",
                "curp": "FCRH930410HGTLRR04",
                "nombre": "Carlos",
                "apellido_paterno": "Vega",
                "modulo_asignado": "Planta 1 / Línea Ensamble A",
            },
        )
        assert r_alta.status_code == 201, r_alta.text

        # 4. Tropicalizar TEST-MFG a Logística con norma y etiqueta personalizadas
        r_trop = await async_client.put(
            "/api/v1/rh/industrias/empresas/TEST-MFG/tropicalizar",
            headers=headers,
            json={
                "industria_codigo": "LOGISTICA_TRANSPORTE",
                "norma_certificacion_personalizada": "SCT / ISO 39001 Seguridad Vial",
                "etiqueta_unidad_personalizada": "CEDIS / Flotilla",
            },
        )
        assert r_trop.status_code == 200
        assert r_trop.json()["industria_codigo"] == "LOGISTICA_TRANSPORTE"

        # 5. Verificar en listado de empresas tropicalizadas
        r_list = await async_client.get("/api/v1/rh/industrias/empresas", headers=headers)
        assert r_list.status_code == 200
        found = next((e for e in r_list.json()["items"] if e["empresa_clave"] == "TEST-MFG"), None)
        assert found is not None
        assert found["norma_efectiva"] == "SCT / ISO 39001 Seguridad Vial"
        assert found["etiqueta_unidad_efectiva"] == "CEDIS / Flotilla"
    finally:
        # Limpiar empresa sintética TEST-MFG y su empleado de prueba respetando FKs
        await db_session.rollback()
        await db_session.execute(text("DELETE FROM relaciones_laborales WHERE numero_empleado = 'RH5-MFG-001'"))
        await db_session.execute(
            text("DELETE FROM auditoria_universal WHERE empresa_id IN (SELECT id FROM empresas WHERE clave = 'TEST-MFG')")
        )
        await db_session.execute(text("DELETE FROM unidades_operativas WHERE clave = 'TEST-MFG-UO-01'"))
        await db_session.execute(text("DELETE FROM sucursales WHERE clave = 'TEST-MFG-MATRIZ'"))
        await db_session.execute(text("DELETE FROM empresas WHERE clave = 'TEST-MFG'"))
        await db_session.commit()
