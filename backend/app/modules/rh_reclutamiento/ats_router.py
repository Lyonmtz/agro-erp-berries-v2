from datetime import datetime
from typing import Any, Dict, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.database import get_db
from app.core.security import AuthenticatedActor, require_permission

router = APIRouter(prefix="/api/v1/rh/ats", tags=["RH ATS Seguimiento Reclutamiento"])


class RegistrarContactoAtsIn(BaseModel):
    canal_contacto: str = Field(..., pattern="^(TELEFONO|WHATSAPP|PRESENCIAL|OTRO)$")
    resultado: str = Field(
        ...,
        pattern="^(CONTESTO_CITADO|NO_CONTESTO|VOLVER_A_LLAMAR|CONFIRMO_INGRESO|NO_INTERESADO|NUMERO_INCORRECTO)$",
    )
    proxima_accion_en: Optional[datetime] = None
    nota: Optional[str] = Field(None, max_length=600)


def _uuid(val: str, field_name: str = "id") -> str:
    try:
        return str(uuid.UUID(val))
    except Exception:
        raise HTTPException(status_code=400, detail=f"{field_name} inválido.")


@router.get("/resumen")
async def obtener_resumen_ats(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    # 1. Vacantes pedidas/autorizadas en Requisiciones F01-F02
    req_row = (
        await db.execute(
            text(
                """
                SELECT
                    COALESCE(SUM(cantidad_vacantes) FILTER (WHERE estatus IN ('AUTORIZADA', 'EN_RECLUTAMIENTO')), 0)::int AS vacantes_autorizadas,
                    COALESCE(SUM(cantidad_vacantes) FILTER (WHERE estatus = 'PENDIENTE_AUTORIZACION'), 0)::int AS vacantes_por_autorizar,
                    COALESCE(SUM(cantidad_vacantes) FILTER (WHERE estatus = 'CUBIERTA'), 0)::int AS vacantes_cubiertas
                FROM rh_requisiciones_personal
                """
            )
        )
    ).mappings().first()

    # 2. Avance del embudo y bandeja del reclutador
    emb_row = (
        await db.execute(
            text(
                """
                SELECT
                    COUNT(*) FILTER (WHERE estado = 'NUEVO' AND COALESCE(total_contactos, 0) = 0)::int AS sin_contactar,
                    COUNT(*) FILTER (
                        WHERE estado NOT IN ('CONTRATADO', 'DESCARTADO')
                          AND proxima_accion_en IS NOT NULL
                          AND proxima_accion_en <= (NOW() + INTERVAL '24 hours')
                    )::int AS llamar_hoy_o_vencidos,
                    COUNT(*) FILTER (
                        WHERE estado NOT IN ('CONTRATADO', 'DESCARTADO')
                          AND ultimo_resultado_contacto = 'CONTESTO_CITADO'
                    )::int AS citados,
                    COUNT(*) FILTER (
                        WHERE estado NOT IN ('CONTRATADO', 'DESCARTADO')
                          AND ultimo_resultado_contacto = 'CONFIRMO_INGRESO'
                    )::int AS confirmados_ingreso,
                    COUNT(*) FILTER (WHERE estado IN ('EN_SELECCION', 'PRUEBAS_APROBADAS', 'DOCUMENTACION'))::int AS en_proceso,
                    COUNT(*) FILTER (WHERE estado = 'CONTRATADO')::int AS contratados_portal
                FROM solicitudes_empleo
                """
            )
        )
    ).mappings().first()

    # 3. Actividad de llamadas / WhatsApp hoy y ultimos 7 dias
    act_row = (
        await db.execute(
            text(
                """
                SELECT
                    COUNT(*) FILTER (WHERE creado_en >= CURRENT_DATE)::int AS contactos_hoy,
                    COUNT(*) FILTER (WHERE creado_en >= NOW() - INTERVAL '7 days')::int AS contactos_7d,
                    COUNT(*) FILTER (WHERE creado_en >= NOW() - INTERVAL '7 days' AND canal_contacto = 'TELEFONO')::int AS llamadas_7d,
                    COUNT(*) FILTER (WHERE creado_en >= NOW() - INTERVAL '7 days' AND canal_contacto = 'WHATSAPP')::int AS whatsapp_7d,
                    COUNT(*) FILTER (WHERE creado_en >= NOW() - INTERVAL '7 days' AND canal_contacto = 'PRESENCIAL')::int AS presencial_7d,
                    COUNT(*) FILTER (WHERE creado_en >= NOW() - INTERVAL '7 days' AND resultado IN ('CONTESTO_CITADO', 'CONFIRMO_INGRESO'))::int AS exitosos_7d
                FROM rh_ats_contactos
                """
            )
        )
    ).mappings().first()

    # 4. Productividad por reclutador (ultimos 7 dias)
    por_reclutador = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    registrado_por_nombre AS reclutador,
                    COUNT(*) FILTER (WHERE creado_en >= CURRENT_DATE)::int AS hoy,
                    COUNT(*)::int AS ultimos_7d,
                    COUNT(*) FILTER (WHERE resultado IN ('CONTESTO_CITADO', 'CONFIRMO_INGRESO'))::int AS citados_o_confirmados
                FROM rh_ats_contactos
                WHERE creado_en >= NOW() - INTERVAL '7 days'
                GROUP BY registrado_por_nombre
                ORDER BY ultimos_7d DESC
                LIMIT 10
                """
            )
        )
    ]

    # 5. Agenda prioritaria del dia (llamar hoy / vencidos / citados)
    agenda = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    id::text, folio, nombre_completo, telefono, area_interes,
                    estado, canal_origen, es_reingreso,
                    ultimo_resultado_contacto, ultimo_contacto_en::text,
                    proxima_accion_en::text, COALESCE(total_contactos, 0)::int AS total_contactos
                FROM solicitudes_empleo
                WHERE estado NOT IN ('CONTRATADO', 'DESCARTADO')
                  AND (
                      (proxima_accion_en IS NOT NULL AND proxima_accion_en <= NOW() + INTERVAL '48 hours')
                      OR ultimo_resultado_contacto IN ('CONTESTO_CITADO', 'VOLVER_A_LLAMAR', 'CONFIRMO_INGRESO')
                  )
                ORDER BY proxima_accion_en ASC NULLS LAST, ultimo_contacto_en DESC NULLS LAST
                LIMIT 25
                """
            )
        )
    ]

    return {
        "vacantes": dict(req_row) if req_row else {},
        "bandeja": dict(emb_row) if emb_row else {},
        "actividad": dict(act_row) if act_row else {},
        "por_reclutador": por_reclutador,
        "agenda": agenda,
    }


@router.get("/candidatos/{solicitud_id}/contactos")
async def listar_contactos_candidato(
    solicitud_id: str,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    sid = _uuid(solicitud_id, "solicitud_id")
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    id::text, solicitud_id::text, canal_contacto, resultado,
                    proxima_accion_en::text, nota, registrado_por_nombre, creado_en::text
                FROM rh_ats_contactos
                WHERE solicitud_id = CAST(:sid AS UUID)
                ORDER BY creado_en DESC
                LIMIT 50
                """
            ),
            {"sid": sid},
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("/candidatos/{solicitud_id}/contactos", status_code=status.HTTP_201_CREATED)
async def registrar_contacto_candidato(
    solicitud_id: str,
    data: RegistrarContactoAtsIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    sid = _uuid(solicitud_id, "solicitud_id")
    sol = (
        await db.execute(
            text("SELECT id::text, estado FROM solicitudes_empleo WHERE id = CAST(:sid AS UUID)"),
            {"sid": sid},
        )
    ).mappings().first()
    if not sol:
        raise HTTPException(status_code=404, detail="Candidato no encontrado.")

    nom_rec = (actor.nombre_completo or actor.username).strip()
    uid = str(actor.user_id) if getattr(actor, "user_id", None) else None

    row = (
        await db.execute(
            text(
                """
                INSERT INTO rh_ats_contactos (
                    solicitud_id, canal_contacto, resultado, proxima_accion_en,
                    nota, registrado_por_usuario_id, registrado_por_nombre
                ) VALUES (
                    CAST(:sid AS UUID), :canal, :res, :prox,
                    :nota, CAST(:uid AS UUID), :nom
                )
                RETURNING id::text, solicitud_id::text, canal_contacto, resultado,
                          proxima_accion_en::text, nota, registrado_por_nombre, creado_en::text
                """
            ),
            {
                "sid": sid,
                "canal": data.canal_contacto,
                "res": data.resultado,
                "prox": data.proxima_accion_en,
                "nota": data.nota.strip() if data.nota else None,
                "uid": uid,
                "nom": nom_rec,
            },
        )
    ).mappings().first()
    created = dict(row)

    # Si estaba NUEVO y contesto citado o confirmo ingreso, avanzar automatico a EN_SELECCION
    nuevo_estado = sol["estado"]
    if sol["estado"] == "NUEVO" and data.resultado in ("CONTESTO_CITADO", "CONFIRMO_INGRESO"):
        nuevo_estado = "EN_SELECCION"
    elif data.resultado == "NO_INTERESADO" and sol["estado"] == "NUEVO":
        nuevo_estado = "DESCARTADO"

    await db.execute(
        text(
            """
            UPDATE solicitudes_empleo
               SET ultimo_contacto_en = NOW(),
                   ultimo_resultado_contacto = CAST(:res AS VARCHAR),
                   proxima_accion_en = :prox,
                   total_contactos = COALESCE(total_contactos, 0) + 1,
                   estado = CAST(:est AS VARCHAR),
                   actualizado_en = NOW()
             WHERE id = CAST(:sid AS UUID)
            """
        ),
        {
            "sid": sid,
            "res": data.resultado,
            "prox": data.proxima_accion_en,
            "est": nuevo_estado,
        },
    )

    await registrar_auditoria(
        db, actor, modulo="rh_ats", accion="REGISTRAR_CONTACTO_ATS",
        tipo_entidad="rh_ats_contactos", id_entidad=created["id"], datos_despues=created,
    )
    await db.commit()
    return {**created, "estado_actualizado": nuevo_estado}


@router.get("/verificar-duplicado")
async def verificar_duplicado_y_homonimos(
    curp: Optional[str] = Query(None),
    nombre: Optional[str] = Query(None),
    apellido_paterno: Optional[str] = Query(None),
    telefono: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    curp_norm = (curp or "").strip().upper()
    nom_norm = (nombre or "").strip().upper()
    ap_norm = (apellido_paterno or "").strip().upper()
    tel_digits = "".join(ch for ch in (telefono or "") if ch.isdigit())

    duplicado_curp: Optional[Dict[str, Any]] = None
    if len(curp_norm) == 18:
        # 1. Buscar primero en solicitudes_empleo
        s_row = (
            await db.execute(
                text(
                    """
                    SELECT id::text AS solicitud_id, folio, nombre_completo, estado, es_reingreso, canal_origen
                    FROM solicitudes_empleo
                    WHERE UPPER(COALESCE(curp, '')) = :curp
                    ORDER BY creado_en DESC
                    LIMIT 1
                    """
                ),
                {"curp": curp_norm},
            )
        ).mappings().first()
        # 2. Buscar en personas / relaciones_laborales
        p_row = (
            await db.execute(
                text(
                    """
                    SELECT
                        p.id::text AS persona_id,
                        CONCAT_WS(' ', p.nombre, p.apellido_paterno, p.apellido_materno) AS nombre_completo,
                        rl.numero_empleado, rl.estatus AS estatus_laboral
                    FROM personas p
                    LEFT JOIN relaciones_laborales rl ON rl.persona_id = p.id
                    WHERE UPPER(COALESCE(p.curp, '')) = :curp
                    ORDER BY (rl.estatus = 'ACTIVO') DESC, rl.creado_en DESC NULLS LAST
                    LIMIT 1
                    """
                ),
                {"curp": curp_norm},
            )
        ).mappings().first()
        if s_row or p_row:
            duplicado_curp = {
                "solicitud_id": s_row["solicitud_id"] if s_row else None,
                "folio": s_row["folio"] if s_row else None,
                "estado_solicitud": s_row["estado"] if s_row else None,
                "persona_id": p_row["persona_id"] if p_row else None,
                "numero_empleado": p_row["numero_empleado"] if p_row else None,
                "estatus_laboral": p_row["estatus_laboral"] if p_row else None,
                "nombre_completo": (
                    p_row["nombre_completo"] if p_row else s_row["nombre_completo"]
                ),
            }

    # 3. Filtro de Homonimos (mismo nombre + apellido paterno o telefono repetido)
    homonimos = []
    seen_keys = set()
    if len(nom_norm) >= 2 and len(ap_norm) >= 2:
        patron = f"%{nom_norm}%{ap_norm}%"
        h_rows = await db.execute(
            text(
                """
                SELECT id::text AS solicitud_id, folio, nombre_completo, curp, estado, telefono
                FROM solicitudes_empleo
                WHERE UPPER(nombre_completo) LIKE :pat
                  AND (:curp = '' OR UPPER(COALESCE(curp, '')) <> :curp)
                ORDER BY creado_en DESC
                LIMIT 5
                """
            ),
            {"pat": patron, "curp": curp_norm},
        )
        for r in h_rows:
            m = dict(r._mapping)
            k = (m["nombre_completo"], m["curp"])
            if k not in seen_keys:
                seen_keys.add(k)
                homonimos.append({**m, "motivo": "Nombre y apellido similares (posible homónimo o error de dedo en CURP)"})

    if len(tel_digits) >= 10:
        t_rows = await db.execute(
            text(
                """
                SELECT id::text AS solicitud_id, folio, nombre_completo, curp, estado, telefono
                FROM solicitudes_empleo
                WHERE REGEXP_REPLACE(COALESCE(telefono, ''), '[^0-9]', '', 'g') LIKE :tpat
                  AND (:curp = '' OR UPPER(COALESCE(curp, '')) <> :curp)
                ORDER BY creado_en DESC
                LIMIT 3
                """
            ),
            {"tpat": f"%{tel_digits[-10:]}", "curp": curp_norm},
        )
        for r in t_rows:
            m = dict(r._mapping)
            k = (m["nombre_completo"], m["curp"])
            if k not in seen_keys:
                seen_keys.add(k)
                homonimos.append({**m, "motivo": "Teléfono ya registrado en otro candidato"})

    return {
        "curp_duplicada": duplicado_curp is not None,
        "duplicado_curp": duplicado_curp,
        "homonimos": homonimos[:6],
    }
