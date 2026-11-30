import uuid
import pytest
from httpx import AsyncClient
from app.core.doc_crypto import ENC_PREFIX, decrypt_doc_bytes, encrypt_doc_bytes


async def _login_admin(client: AsyncClient) -> dict:
    r = await client.post(
        "/api/v1/auth/login",
        json={"username": "admin.dir", "password": "AdminBerries2026!"},
    )
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.mark.asyncio
async def test_fase18_qa_lab_porcentajes_clasificacion_real_sintetico_y_cifrado_docs(
    async_client: AsyncClient, db_session
):
    from sqlalchemy import text

    headers = await _login_admin(async_client)

    # 1) Verificar cifrado en reposo (Fernet AES) para documentos reales de expediente
    raw_pdf = b"%PDF-1.4 INE_TRABAJADOR_REAL_CONTENIDO_CONFIDENCIAL"
    enc = encrypt_doc_bytes(raw_pdf)
    assert enc.startswith(ENC_PREFIX)
    assert raw_pdf not in enc
    assert decrypt_doc_bytes(enc) == raw_pdf
    # Retrocompatibilidad con archivos legados sin cifrar
    assert decrypt_doc_bytes(raw_pdf) == raw_pdf

    # 2) Consultar Checklist QA Lab y verificar las 11 áreas completas del ERP + porcentajes
    r_chk = await async_client.get("/api/v1/qa-lab/checklist", headers=headers)
    assert r_chk.status_code == 200, r_chk.text
    chk = r_chk.json()
    assert chk["total_pasos"] >= 45
    assert len(chk["areas"]) >= 11

    # 3) Palomear manualmente un paso con nota y confirmar que sube el % de avance
    r_upd = await async_client.patch(
        "/api/v1/qa-lab/checklist/RH_LAND_02",
        headers=headers,
        json={"prueba_manual_ok": True, "notas": "Probado CURP invalida -> rechazo correcto"},
    )
    assert r_upd.status_code == 200, r_upd.text
    assert r_upd.json()["prueba_manual_ok"] is True

    r_chk2 = await async_client.get("/api/v1/qa-lab/checklist", headers=headers)
    assert r_chk2.json()["manual_completados"] >= 1
    assert r_chk2.json()["porcentaje_global"] > 0

    # 4) Crear persona REAL -> intento de borrado debe bloquearse con 409 PROTECCION_DATO_REAL
    p_real_id = (
        await db_session.execute(
            text(
                """
                INSERT INTO personas (nombre, apellido_paterno, clave_interna_qr, activo, es_sintetico)
                VALUES ('Trabajador', 'RealF18', :qr, TRUE, FALSE)
                RETURNING id::text
                """
            ),
            {"qr": f"QR-REAL-{uuid.uuid4().hex[:6]}"},
        )
    ).scalar()
    await db_session.commit()

    r_del_real = await async_client.delete(f"/api/v1/qa-lab/personas/{p_real_id}", headers=headers)
    assert r_del_real.status_code == 409, r_del_real.text

    # 5) Reclasificar a SINTÉTICO y eliminarla manualmente -> 200 OK
    r_clas = await async_client.patch(
        f"/api/v1/qa-lab/personas/{p_real_id}/clasificacion",
        headers=headers,
        json={"es_sintetico": True},
    )
    assert r_clas.status_code == 200, r_clas.text
    assert r_clas.json()["es_sintetico"] is True

    r_del_sint = await async_client.delete(f"/api/v1/qa-lab/personas/{p_real_id}", headers=headers)
    assert r_del_sint.status_code == 200, r_del_sint.text
    assert r_del_sint.json()["eliminado"] is True
