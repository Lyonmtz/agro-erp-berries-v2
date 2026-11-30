from datetime import date
import uuid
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
async def test_fase17_cosecha_3_cultivos_rotacion_arandano_y_pesaje_clams_2140(
    async_client: AsyncClient, db_session
):
    from sqlalchemy import text

    client = async_client
    admin_headers = await _login_admin(client)

    # 1) Buscar lotes de los 3 cultivos + 1 trabajador elegible
    lotes = {}
    for cod in ("FRAMB", "FRESA", "ARAND"):
        row = (
            await db_session.execute(
                text(
                    """
                    SELECT l.id, l.codigo_lote, l.empresa_id, l.unidad_operativa_id
                    FROM lotes_produccion l
                    JOIN cultivos c ON c.id = l.cultivo_id
                    WHERE c.codigo = :cod AND l.activo = TRUE AND l.estatus_fitosanitario = 'LIBRE_CORTE'
                    ORDER BY l.id
                    LIMIT 1
                    """
                ),
                {"cod": cod},
            )
        ).mappings().first()
        assert row is not None, f"Falta lote activo para {cod}"
        lotes[cod] = dict(row)

    # Crear 2 trabajadores (1 NFA para Frambuesa/Fresa, 1 BIO para Arándano) o usar existentes
    async def get_or_create_worker(empresa_id: int, suffix: str):
        existing = (
            await db_session.execute(
                text(
                    """
                    SELECT p.id::text AS persona_id, rl.id::text AS relacion_laboral_id
                    FROM relaciones_laborales rl
                    JOIN personas p ON p.id = rl.persona_id
                    WHERE rl.empresa_id = :emp AND rl.estatus = 'ACTIVO'
                    LIMIT 1
                    """
                ),
                {"emp": empresa_id},
            )
        ).mappings().first()
        if existing:
            return dict(existing)

        p_row = (
            await db_session.execute(
                text(
                    """
                    INSERT INTO personas (nombre, apellido_paterno, clave_interna_qr, activo)
                    VALUES ('Cosechador', :ap, :qr, TRUE)
                    RETURNING id::text AS id
                    """
                ),
                {"ap": suffix, "qr": f"QR-F17-{suffix}-{uuid.uuid4().hex[:6]}"},
            )
        ).mappings().first()
        rl_row = (
            await db_session.execute(
                text(
                    """
                    INSERT INTO relaciones_laborales (
                        persona_id, empresa_id, numero_empleado, circuito_pago,
                        puesto_nominal_id, estatus, fecha_ingreso
                    )
                    VALUES (
                        CAST(:pid AS uuid), :emp, :num, 'IMSS_MERQRY',
                        (SELECT id FROM puestos ORDER BY id LIMIT 1), 'ACTIVO', CURRENT_DATE
                    )
                    RETURNING id::text AS id
                    """
                ),
                {"pid": p_row["id"], "emp": empresa_id, "num": f"F17-{suffix}-{uuid.uuid4().hex[:4]}"},
            )
        ).mappings().first()
        await db_session.commit()
        return {"persona_id": p_row["id"], "relacion_laboral_id": rl_row["id"]}

    w_nfa = await get_or_create_worker(lotes["FRAMB"]["empresa_id"], "NFA")
    w_bio = await get_or_create_worker(lotes["ARAND"]["empresa_id"], "BIO")
    hoy = date(2026, 12, 15)  # Martes 15 de diciembre 2026 (arranque cosecha)

    # Limpiar posibles corridas previas del 2026-12-15 y restaurar Martes -> BIO-ARAND-M1.2 SUR
    await db_session.execute(text("DELETE FROM campo_capturas_cosecha WHERE fecha = :f"), {"f": hoy})
    await db_session.execute(
        text(
            """
            UPDATE arandano_rotacion_semanal
            SET lote_id = (SELECT id FROM lotes_produccion WHERE codigo_lote = 'BIO-ARAND-M1.2' LIMIT 1),
                lado_modulo = 'SUR'
            WHERE dia_semana = 2
            """
        )
    )
    await db_session.commit()

    # 2) Captura FRAMBUESA: cajas completas + clams sueltos
    r_framb = await client.post(
        "/api/v1/cosecha/capturas",
        headers=admin_headers,
        json={
            "client_command_id": str(uuid.uuid4()),
            "fecha": hoy.isoformat(),
            "lote_id": lotes["FRAMB"]["id"],
            "persona_id": w_nfa["persona_id"],
            "relacion_laboral_id": w_nfa["relacion_laboral_id"],
            "codigo_trazabilidad_caja": f"FRAMB-F17-{uuid.uuid4().hex[:6]}",
            "unidad_campo": "CAJA",
            "cajas_exportacion": 12,
            "clams_sueltos": 7,
            "clams_por_caja": 12,
            "nip_confirmado": True,
        },
    )
    assert r_framb.status_code == 201, r_framb.text
    b_framb = r_framb.json()
    assert b_framb["unidad_campo"] == "CAJA"
    assert b_framb["clams_sueltos"] == 7
    assert float(b_framb["cajas_exportacion"]) == 12.0

    # 3) Captura FRESA: clams por cosechador (24 clams / 8 por caja = 3.0 cajas equiv)
    r_fresa = await client.post(
        "/api/v1/cosecha/capturas",
        headers=admin_headers,
        json={
            "client_command_id": str(uuid.uuid4()),
            "fecha": hoy.isoformat(),
            "lote_id": lotes["FRESA"]["id"],
            "persona_id": w_nfa["persona_id"],
            "relacion_laboral_id": w_nfa["relacion_laboral_id"],
            "codigo_trazabilidad_caja": f"FRESA-F17-{uuid.uuid4().hex[:6]}",
            "unidad_campo": "CLAM",
            "clams_sueltos": 24,
            "clams_por_caja": 8,
            "nip_confirmado": True,
        },
    )
    assert r_fresa.status_code == 201, r_fresa.text
    b_fresa = r_fresa.json()
    assert b_fresa["unidad_campo"] == "CLAM"
    assert b_fresa["clams_sueltos"] == 24
    assert float(b_fresa["cajas_exportacion"]) == 3.0

    # 4) Rotación Semanal de Arándano (6 medios módulos) + edición
    r_rot = await client.get(f"/api/v1/cosecha/arandano/rotacion?fecha={hoy.isoformat()}", headers=admin_headers)
    assert r_rot.status_code == 200, r_rot.text
    rot_data = r_rot.json()
    assert len(rot_data["rotacion"]) == 6
    # Martes 15 dic 2026 es dia_semana=2 -> BIO-ARAND-M1.2 SUR
    assert rot_data["hoy_sugerido"]["dia_semana"] == 2
    assert rot_data["hoy_sugerido"]["codigo_lote"] == "BIO-ARAND-M1.2"
    assert rot_data["hoy_sugerido"]["lado_modulo"] == "SUR"

    # Editar rotación del Martes a NORTE temporalmente y verificar
    r_upd = await client.put(
        "/api/v1/cosecha/arandano/rotacion/2",
        headers=admin_headers,
        json={"lote_id": lotes["ARAND"]["id"], "lado_modulo": "NORTE", "activo": True, "notas": "Ajuste maduración"},
    )
    assert r_upd.status_code == 200, r_upd.text
    assert r_upd.json()["lado_modulo"] == "NORTE"

    # 5) Captura ARÁNDANO: cubetas por persona/sección (sin requerir cajas aún)
    r_arand = await client.post(
        "/api/v1/cosecha/capturas",
        headers=admin_headers,
        json={
            "client_command_id": str(uuid.uuid4()),
            "fecha": hoy.isoformat(),
            "lote_id": lotes["ARAND"]["id"],
            "persona_id": w_bio["persona_id"],
            "relacion_laboral_id": w_bio["relacion_laboral_id"],
            "codigo_trazabilidad_caja": f"ARAND-F17-{uuid.uuid4().hex[:6]}",
            "unidad_campo": "CUBETA",
            "cubetas_cantidad": 6.5,
            "lado_modulo": "NORTE",
            "nip_confirmado": True,
        },
    )
    assert r_arand.status_code == 201, r_arand.text
    b_arand = r_arand.json()
    assert b_arand["unidad_campo"] == "CUBETA"
    assert b_arand["cubetas_cantidad"] == 6.5
    assert b_arand["lado_modulo"] == "NORTE"

    # 6) Resumen diario por cultivo
    r_dia = await client.get(f"/api/v1/cosecha/capturas-dia?fecha={hoy.isoformat()}", headers=admin_headers)
    assert r_dia.status_code == 200, r_dia.text
    totales = {t["cultivo_codigo"]: t for t in r_dia.json()["totales_por_cultivo"]}
    assert totales["FRAMB"]["clams_sueltos"] == 7
    assert totales["FRESA"]["clams_sueltos"] == 24
    assert totales["ARAND"]["cubetas_cantidad"] == 6.5

    # 7) Empaque: Pesaje individual de 12 clams (sin tara) hacia 2.140 kg netos
    r_caja = await client.post(
        "/api/v1/empaque/pesaje-clams/cajas",
        headers=admin_headers,
        json={
            "fecha": hoy.isoformat(),
            "cultivo_codigo": "ARAND",
            "lote_id": lotes["ARAND"]["id"],
            "lado_modulo": "NORTE",
            "presentacion_etiqueta": "12x6oz",
            "clams_esperados": 12,
            "peso_meta_neto_kg": 2.140,
        },
    )
    assert r_caja.status_code == 201, r_caja.text
    caja = r_caja.json()
    caja_id = caja["id"]
    assert caja["sin_tara"] is True
    assert caja["peso_meta_neto_kg"] == 2.140
    assert caja["peso_meta_clam_g"] == 178.33

    # Intentar cerrar sin completar los 12 clams -> 409
    r_cerrar_prem = await client.post(
        f"/api/v1/empaque/pesaje-clams/cajas/{caja_id}/cerrar",
        headers=admin_headers,
        json={"nip_confirmado": True},
    )
    assert r_cerrar_prem.status_code == 409

    # Pesar los 12 clams individuales (178.5 g c/u -> 2.142 kg netos, +2.0 g sobre meta 2.140 kg -> COMPLETA_OK)
    last_state = None
    for idx in range(12):
        r_cl = await client.post(
            f"/api/v1/empaque/pesaje-clams/cajas/{caja_id}/clams",
            headers=admin_headers,
            json={"peso_neto_g": 178.5},
        )
        assert r_cl.status_code == 201, r_cl.text
        last_state = r_cl.json()

    assert last_state["clams_pesados"] == 12
    assert last_state["peso_neto_acumulado_kg"] == 2.142
    assert last_state["variacion_vs_meta_g"] == 2.0
    assert last_state["estatus"] == "COMPLETA_OK"

    # Cerrar caja con NIP
    r_cerrar = await client.post(
        f"/api/v1/empaque/pesaje-clams/cajas/{caja_id}/cerrar",
        headers=admin_headers,
        json={"nip_confirmado": True, "observaciones": "Peso exacto sin tara"},
    )
    assert r_cerrar.status_code == 200, r_cerrar.text
    assert r_cerrar.json()["estatus"] == "CERRADA"
    assert r_cerrar.json()["nip_confirmado"] is True

    # Consultar listado y KPIs del día
    r_list = await client.get(f"/api/v1/empaque/pesaje-clams?fecha={hoy.isoformat()}", headers=admin_headers)
    assert r_list.status_code == 200, r_list.text
    kpis = r_list.json()["kpis"]
    assert kpis["total_cajas"] >= 1
    assert kpis["cajas_cerradas"] >= 1
    assert kpis["kg_netos_empacados"] >= 2.142

    # 8) Sincronizar automáticamente los reales de Campo + Empaque hacia las Curvas (Proyectado vs Real)
    r_sync = await client.post(
        "/api/v1/agronomia/curvas/sincronizar-reales-campo",
        headers=admin_headers,
        json={"ciclo_clave": "2026-2027", "fecha_inicio": "2026-10-01", "fecha_fin": "2027-09-30"},
    )
    assert r_sync.status_code == 200, r_sync.text
    sync_data = r_sync.json()
    assert sync_data["semanas_actualizadas"] >= 2
    by_key = {(x["curva_codigo"], x["semana_num"]): x for x in sync_data["actualizadas"]}
    # 2026-12-15 corresponde a la Semana ISO 51 -> FRESA (3.0 cajas equiv de 24 clams) y ARAND (1+ caja pesada 2.142 kg)
    assert ("FRESA", 51) in by_key
    assert by_key[("FRESA", 51)]["cajas_reales"] == 3.0
    assert ("ARAND", 51) in by_key
    assert by_key[("ARAND", 51)]["cajas_reales"] >= 1.0
    assert by_key[("ARAND", 51)]["kg_reales"] >= 2.14

    # 9) Conexión a Prenómina Semanal: Resumen Operativo -> Autorizar Rango -> Generar Prenómina (incluye clams sueltos)
    r_res = await client.get(
        f"/api/v1/prenomina/semanal/resumen-operativo?empresa_id={lotes['FRAMB']['empresa_id']}&fecha_inicio=2026-12-14&fecha_fin=2026-12-20",
        headers=admin_headers,
    )
    assert r_res.status_code == 200, r_res.text
    assert r_res.json()["pendientes_autorizar"] >= 2

    r_aut = await client.post(
        "/api/v1/prenomina/semanal/autorizar-capturas-rango",
        headers=admin_headers,
        json={"empresa_id": lotes["FRAMB"]["empresa_id"], "fecha_inicio": "2026-12-14", "fecha_fin": "2026-12-20"},
    )
    assert r_aut.status_code == 200, r_aut.text
    assert r_aut.json()["capturas_autorizadas"] >= 2

    r_pre = await client.post(
        "/api/v1/prenomina/semanal/generar",
        headers=admin_headers,
        json={
            "empresa_id": lotes["FRAMB"]["empresa_id"],
            "anio": 2026,
            "semana_seah": 51,
            "fecha_inicio": "2026-12-14",
            "fecha_fin": "2026-12-20",
        },
    )
    assert r_pre.status_code == 201, r_pre.text
    pre_data = r_pre.json()
    assert pre_data["total_trabajadores"] >= 1
    # 12 cjs + 7/12 clams (0.58) Frambuesa + 3.0 cjs Fresa = 15.58 cajas L-S
    det_w = pre_data["detalles"][0]
    assert det_w["cajas_ls"] >= 15.5
    assert det_w["clams_sueltos"] >= 31  # 7 Frambuesa + 24 Fresa

    # 10) Descargar Recibo Semanal PDF (todos y por trabajador)
    r_pdf = await client.get(
        f"/api/v1/prenomina/semanal/{pre_data['prenomina_id']}/recibos.pdf",
        headers=admin_headers,
    )
    assert r_pdf.status_code == 200, r_pdf.text
    assert r_pdf.headers["content-type"].startswith("application/pdf")
    assert r_pdf.content.startswith(b"%PDF")
