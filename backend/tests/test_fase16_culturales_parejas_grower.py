"""
Pruebas de integración Fase 16 — Labores Culturales Integrales (Grower -> Jefatura Ydania -> Supervisión Tablet):
  - Encargo Grower independiente de camiones
  - Reparto Jefatura en pareja + bloqueo de ocupación simultánea (409)
  - Bloqueo de inicio de jornada futura (409 JORNADA_FUTURA)
  - Pausa individual en pareja: línea hecha durante ausencia se atribuye solo a quien trabajó
  - Bloqueo de línea duplicada (409) + Retrabajo separado del avance original
  - No doble conteo físico en pareja
  - Cierre de turno con reprogramación automática del saldo pendiente (38 de 40 líneas)
"""

from datetime import date, timedelta
import pytest
from httpx import AsyncClient


async def _login_admin(client: AsyncClient) -> dict:
    r = await client.post(
        "/api/v1/auth/login",
        json={"username": "admin.dir", "password": "AdminBerries2026!"},
    )
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.mark.asyncio
async def test_fase16_culturales_grower_jefatura_parejas_pausas_retrabajo_y_reprogramacion(
    async_client: AsyncClient,
    db_session,
):
    from sqlalchemy import text

    await db_session.execute(text("DELETE FROM cult_capturas_lineas"))
    await db_session.execute(text("DELETE FROM cult_asignaciones_equipo"))
    await db_session.execute(text("DELETE FROM cult_encargos_grower"))
    await db_session.commit()
    headers = await _login_admin(async_client)
    hoy = date.today()
    manana = hoy + timedelta(days=1)

    # 1) Obtener 2 trabajadores disponibles hoy (si la BD de prueba tiene < 2, crear 2 de prueba)
    r_disp = await async_client.get(
        "/api/v1/culturales-pro/disponibles",
        params={"fecha": str(hoy)},
        headers=headers,
    )
    assert r_disp.status_code == 200, r_disp.text
    libres = [x for x in r_disp.json()["items"] if not x["ocupado_hoy"]]
    if len(libres) < 2:
        import uuid
        for idx in range(2 - len(libres)):
            p_row = (
                await db_session.execute(
                    text(
                        """
                        INSERT INTO personas (nombre, apellido_paterno, clave_interna_qr, activo)
                        VALUES ('Cultural', :ap, :qr, TRUE)
                        RETURNING id::text AS id
                        """
                    ),
                    {"ap": f"F16-{idx}", "qr": f"QR-F16-{uuid.uuid4().hex[:6]}"},
                )
            ).mappings().first()
            await db_session.execute(
                text(
                    """
                    INSERT INTO relaciones_laborales (
                        persona_id, empresa_id, numero_empleado, circuito_pago,
                        puesto_nominal_id, estatus, fecha_ingreso
                    )
                    VALUES (
                        CAST(:pid AS uuid), 1, :num, 'IMSS_MERQRY',
                        (SELECT id FROM puestos ORDER BY id LIMIT 1), 'ACTIVO', CURRENT_DATE
                    )
                    """
                ),
                {"pid": p_row["id"], "num": f"F16-{uuid.uuid4().hex[:5]}"},
            )
        await db_session.commit()
        r_disp = await async_client.get(
            "/api/v1/culturales-pro/disponibles",
            params={"fecha": str(hoy)},
            headers=headers,
        )
        libres = [x for x in r_disp.json()["items"] if not x["ocupado_hoy"]]
    assert len(libres) >= 2, "Se requieren al menos 2 trabajadores activos para probar pareja."
    p1, p2 = libres[0]["persona_id"], libres[1]["persona_id"]

    # 2) Grower crea encargo para HOY (40 líneas de Tutoreo en M01 Norte) y otro para MAÑANA
    r_enc = await async_client.post(
        "/api/v1/culturales-pro/encargos",
        headers=headers,
        json={
            "fecha_programada": str(hoy),
            "cultivo_codigo": "FRAMB",
            "modulo_codigo": "NFA-FRAMB-M01",
            "lado": "NORTE",
            "labor_codigo": "TUTOREO",
            "labor_nombre": "Tutoreo / Amarrado",
            "unidad_medida": "LINEA",
            "meta_unidades": 40,
            "ritmo_esperado_hora": 5.0,
        },
    )
    assert r_enc.status_code == 201, r_enc.text
    enc_id = r_enc.json()["id"]

    r_enc_fut = await async_client.post(
        "/api/v1/culturales-pro/encargos",
        headers=headers,
        json={
            "fecha_programada": str(manana),
            "cultivo_codigo": "FRAMB",
            "modulo_codigo": "NFA-FRAMB-M02",
            "lado": "SUR",
            "labor_codigo": "LIMPIEZA",
            "labor_nombre": "Limpieza Surco",
            "meta_unidades": 20,
        },
    )
    assert r_enc_fut.status_code == 201, r_enc_fut.text

    # 3) Jefatura reparte encargo de HOY a una pareja (p1 + p2)
    r_rep = await async_client.post(
        f"/api/v1/culturales-pro/encargos/{enc_id}/repartir",
        headers=headers,
        json={
            "tramos": [
                {
                    "lado": "NORTE",
                    "tramo_texto": "Líneas 1 a 40",
                    "meta_unidades": 40,
                    "supervisor_nombre": "Supervisor Bloque 1",
                    "personas_ids": [p1, p2],
                }
            ]
        },
    )
    assert r_rep.status_code == 201, r_rep.text
    asig_id = r_rep.json()["asignaciones"][0]["id"]

    # 4) Intentar asignar a p1 en otro encargo el mismo día -> 409 OCUPACION_SIMULTANEA
    r_dup_p = await async_client.post(
        f"/api/v1/culturales-pro/encargos/{enc_id}/repartir",
        headers=headers,
        json={
            "tramos": [
                {
                    "lado": "SUR",
                    "meta_unidades": 10,
                    "personas_ids": [p1],
                }
            ]
        },
    )
    assert r_dup_p.status_code == 409

    # 5) Verificar que una labor programada para MAÑANA no puede iniciarse hoy (409 JORNADA_FUTURA)
    r_disp_fut = await async_client.get(
        f"/api/v1/culturales-pro/disponibles?fecha={manana}",
        headers=headers,
    )
    assert r_disp_fut.status_code == 200
    libres_fut = [w["persona_id"] for w in r_disp_fut.json()["items"] if not w["ocupado_hoy"]]
    p_fut = libres_fut[0] if libres_fut else p1
    r_rep_fut = await async_client.post(
        f"/api/v1/culturales-pro/encargos/{r_enc_fut.json()['id']}/repartir",
        headers=headers,
        json={"tramos": [{"lado": "SUR", "meta_unidades": 20, "personas_ids": [p_fut]}]},
    )
    assert r_rep_fut.status_code == 201, r_rep_fut.text
    asig_fut_id = r_rep_fut.json()["asignaciones"][0]["id"]
    r_ini_fut = await async_client.post(f"/api/v1/culturales-pro/asignaciones/{asig_fut_id}/iniciar", headers=headers)
    assert r_ini_fut.status_code == 409

    # 6) Iniciar labor de HOY -> EN_CURSO
    r_ini = await async_client.post(f"/api/v1/culturales-pro/asignaciones/{asig_id}/iniciar", headers=headers)
    assert r_ini.status_code == 200, r_ini.text
    assert r_ini.json()["estatus"] == "EN_CURSO"

    # 7) p1 sale a BAÑO; p2 termina Línea #1 -> solo se atribuye a p2
    r_pausa = await async_client.post(
        f"/api/v1/culturales-pro/asignaciones/{asig_id}/pausa",
        headers=headers,
        json={"persona_id": p1, "accion": "INICIAR", "motivo": "BANO"},
    )
    assert r_pausa.status_code == 200

    r_l1 = await async_client.post(
        f"/api/v1/culturales-pro/asignaciones/{asig_id}/capturar-linea",
        headers=headers,
        json={"numero_linea": 1, "unidades": 1, "es_retrabajo": False},
    )
    assert r_l1.status_code == 201, r_l1.text
    assert len(r_l1.json()["integrantes_atribuidos"]) == 1

    # 8) Repetir Línea #1 como original -> 409 LINEA_DUPLICADA; como Retrabajo -> 201 sin inflar original
    r_l1_dup = await async_client.post(
        f"/api/v1/culturales-pro/asignaciones/{asig_id}/capturar-linea",
        headers=headers,
        json={"numero_linea": 1, "unidades": 1, "es_retrabajo": False},
    )
    assert r_l1_dup.status_code == 409

    r_l1_ret = await async_client.post(
        f"/api/v1/culturales-pro/asignaciones/{asig_id}/capturar-linea",
        headers=headers,
        json={"numero_linea": 1, "unidades": 1, "es_retrabajo": True},
    )
    assert r_l1_ret.status_code == 201

    # 9) p1 regresa de pausa; juntos terminan Línea #2 -> módulo suma 2 físicas (NO 4), p1=1, p2=2
    r_reg = await async_client.post(
        f"/api/v1/culturales-pro/asignaciones/{asig_id}/pausa",
        headers=headers,
        json={"persona_id": p1, "accion": "REGRESAR", "motivo": "BANO"},
    )
    assert r_reg.status_code == 200

    r_l2 = await async_client.post(
        f"/api/v1/culturales-pro/asignaciones/{asig_id}/capturar-linea",
        headers=headers,
        json={"numero_linea": 2, "unidades": 1, "es_retrabajo": False},
    )
    assert r_l2.status_code == 201
    assert len(r_l2.json()["integrantes_atribuidos"]) == 2

    # 10) Verificar Tablero Oficina: avance físico = 2, retrabajo = 1, p1=1 orig, p2=2 orig
    r_tab = await async_client.get(
        "/api/v1/culturales-pro/tablero",
        params={"fecha": str(hoy)},
        headers=headers,
    )
    assert r_tab.status_code == 200
    tab = r_tab.json()
    asig_tab = next(a for a in tab["asignaciones"] if a["id"] == asig_id)
    assert asig_tab["lineas_originales_hechas"] == 2.0
    assert asig_tab["lineas_retrabajo_hechas"] == 1.0
    assert asig_tab["saldo_pendiente"] == 38.0
    by_p = {ig["persona_id"]: ig for ig in asig_tab["integrantes"]}
    assert by_p[p1]["lineas_atribuidas"] == 1.0
    assert by_p[p2]["lineas_atribuidas"] == 2.0

    # 11) Cerrar turno reprogramando las 38 líneas pendientes para mañana
    r_cerr = await async_client.post(
        f"/api/v1/culturales-pro/asignaciones/{asig_id}/cerrar",
        headers=headers,
        json={"reprogramar_para_fecha": str(manana)},
    )
    assert r_cerr.status_code == 200, r_cerr.text
    assert r_cerr.json()["saldo_pendiente"] == 38.0
    assert r_cerr.json()["encargo_reprogramado_id"] is not None
