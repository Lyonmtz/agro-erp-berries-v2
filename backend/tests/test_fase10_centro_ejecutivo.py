"""
Pruebas de integracion Fase 10:
  - Centro Ejecutivo de Alertas Criticas Unificadas (/api/v1/ejecutivo/alertas)
  - Reporte Ejecutivo Diario en PDF (/api/v1/ejecutivo/reporte-diario-pdf)
  - Texto compacto listo para compartir por WhatsApp
"""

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
async def test_fase10_centro_ejecutivo_alertas_y_reporte_diario_pdf(
    async_client: AsyncClient,
):
    headers = await _login_admin(async_client)

    # Generar 2 alertas reales: 1 fertirrigacion fuera de rango + 1 unidad 3.5t NO APTA
    r_f = await async_client.post(
        "/api/v1/agronomia/fertirrigacion",
        headers=headers,
        json={
            "empresa_clave": "BIO",
            "cultivo_codigo": "ARAND",
            "modulo_codigo": "BIO-M2.1",
            "ph_entrada": 6.1,
            "ce_entrada_ms": 1.2,
            "ph_drenaje": 6.2,
            "ce_drenaje_ms": 2.4,
            "porcentaje_drenaje": 15.0,
        },
    )
    assert r_f.status_code == 201, r_f.text

    r_t = await async_client.post(
        "/api/v1/operacion-soporte/transporte/previaje",
        headers=headers,
        json={
            "empresa_clave": "BIO",
            "placas_unidad": "HGO-350-Z",
            "chofer_nombre": "Operador Prueba",
            "licencia_vigente": True,
            "luces_frenos_llantas_ok": False,
            "limpieza_inocuidad_ok": True,
            "kilometraje_salida": 90000,
        },
    )
    assert r_t.status_code == 201, r_t.text

    # 1) Consultar bandeja ejecutiva unificada
    r_al = await async_client.get("/api/v1/ejecutivo/alertas", headers=headers)
    assert r_al.status_code == 200, r_al.text
    data = r_al.json()
    assert data["total_criticas"] >= 1
    assert data["total_altas"] >= 1
    cats = {a["categoria"] for a in data["alertas"]}
    assert "FERTIRRIGACION_PRIVA" in cats
    assert "TRANSPORTE_NO_APTO" in cats
    assert "RESUMEN EJECUTIVO NFA & BIO" in data["resumen_whatsapp_texto"]

    # 2) Descargar Reporte Ejecutivo Diario en PDF
    r_pdf = await async_client.get("/api/v1/ejecutivo/reporte-diario-pdf", headers=headers)
    assert r_pdf.status_code == 200
    assert r_pdf.content.startswith(b"%PDF-1.4")
