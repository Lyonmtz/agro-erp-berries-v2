"""Router API Cosecha 2026-2027:
- Parámetros de temporada (cero hardcoding)
- Banco VIP 2025-2026 (146 cosechadores clasificados + seguimiento de confirmación)
- Control de Villas (160 camas, check-in/check-out, punto de equilibrio 21, eficiencia <15 cjs/día)
- Motor Antifraude (outliers >=40/>=45, correlación espejo r >= 0.95, 7 días sin descanso)
- Cuenta SOBRANTE_MODULO, conciliación diaria por módulo y ajustes auditados NIP
- Proyección oficial 2026-2027 (29 semanas, 3 cultivos, déficit de camas)
"""

from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.database import get_db
from app.core.security import AuthenticatedActor, require_permission
from app.modules.cosecha_2027.service import (
    ParametrosTemporada2027,
    analizar_antifraude_diario,
    calcular_prenomina_semanal_2027,
    evaluar_bandera_cama_villa,
    evaluar_economia_villas,
)

router = APIRouter(prefix="/api/v1/cosecha-2027", tags=["Cosecha 2026-2027, Villas y Antifraude"])


class UpdateVipConfirmacionIn(BaseModel):
    estatus_confirmacion: str = Field(..., pattern="^(POR_CONTACTAR|CONFIRMADO_ESCRITO|ACTIVO|BAJA|DESCARTADO|NO_LOCALIZADO)$")
    notas_rh: Optional[str] = None


class AsignarVillaIn(BaseModel):
    numero_cama: int = Field(..., ge=1, le=200)
    nombre_ocupante: str = Field(..., min_length=3, max_length=180)
    persona_id: Optional[str] = None
    origen: str = Field("FORANEO", pattern="^(LOCAL|FORANEO)$")
    fecha_entrada: Optional[date] = None
    recibio_comedor: bool = True
    kit_entregado: bool = False
    reglamento_firmado: bool = False
    promedio_cajas_dia_actual: Optional[float] = None
    observaciones: Optional[str] = None


class SobranteModuloIn(BaseModel):
    lote_id: int
    fecha: Optional[date] = None
    cajas_exportacion: float = Field(..., gt=0)
    cajas_nacional: float = Field(0, ge=0)
    cajas_merma_rezaga: float = Field(0, ge=0)
    observaciones: Optional[str] = None


class ConciliacionModuloIn(BaseModel):
    lote_id: int
    fecha: date
    cajas_embarcadas_fisicas: float = Field(..., ge=0)
    cajas_sobrante_declaradas: float = Field(0, ge=0)
    cajas_merma_empaque: float = Field(0, ge=0)
    observaciones: Optional[str] = None


class SolicitarAjusteCosechaIn(BaseModel):
    captura_id: str
    cajas_nueva: float = Field(..., ge=0)
    motivo: str = Field(..., min_length=5, max_length=500)


class ResolverAjusteIn(BaseModel):
    aprobar: bool


class SimularPrenomina2027In(BaseModel):
    cajas_semana: float = Field(..., ge=0)
    dias_asistidos: int = Field(..., ge=0, le=7)
    pct_rechazo_calidad: float = Field(0.0, ge=0, le=100)
    esquema_override: Optional[str] = Field(None, pattern="^(RETROACTIVO|ESCALONADO|PLANO)$")
    semana_iso: Optional[int] = Field(None, ge=1, le=53)
    faltas_injustificadas: int = Field(0, ge=0, le=7)
    bono_permanencia_semanal_mxn: float = Field(0.0, ge=0)


class UpdateParametrosTemporadaIn(BaseModel):
    salario_minimo_jornalero_dia: float = Field(..., gt=0)
    piso_semanal_7_dias: float = Field(..., gt=0)
    carga_social_pct: float = Field(..., ge=0, le=1)
    esquema_frambuesa: str = Field(..., pattern="^(RETROACTIVO|ESCALONADO|PLANO)$")
    tarifa_frambuesa_base: float = Field(..., gt=0)
    umbral_cajas_bono: int = Field(..., ge=1)
    tarifa_frambuesa_bono: float = Field(..., gt=0)
    factor_kg_caja_arandano: float = Field(..., gt=0)
    capacidad_camas_villas: int = Field(..., ge=1, le=500)
    costo_fijo_villas_mensual: float = Field(..., ge=0)
    costo_comida_semanal: float = Field(..., ge=0)
    umbral_merma_candado_pct: float = Field(..., ge=0, le=100)
    alerta_cajas_dia_amarilla: int = Field(..., ge=1)
    alerta_cajas_dia_roja: int = Field(..., ge=1)
    precio_venta_bruto_frambuesa_mxn: float = Field(..., gt=0)
    comision_comercializadora_pct: float = Field(..., ge=0, le=100)
    punto_equilibrio_villas: int = Field(..., ge=1)
    rendimiento_minimo_villa_dia: float = Field(..., ge=0)


async def _cargar_parametros_activos(db: AsyncSession) -> ParametrosTemporada2027:
    row = (
        await db.execute(
            text("SELECT * FROM parametros_temporada WHERE activo = TRUE ORDER BY id DESC LIMIT 1")
        )
    ).mappings().first()
    if not row:
        return ParametrosTemporada2027()
    return ParametrosTemporada2027(
        temporada=row["temporada"],
        salario_minimo_jornalero_dia=float(row["salario_minimo_jornalero_dia"]),
        piso_semanal_7_dias=float(row["piso_semanal_7_dias"]),
        carga_social_pct=float(row["carga_social_pct"]),
        esquema_frambuesa=row["esquema_frambuesa"],
        tarifa_frambuesa_base=float(row["tarifa_frambuesa_base"]),
        umbral_cajas_bono=int(row["umbral_cajas_bono"]),
        tarifa_frambuesa_bono=float(row["tarifa_frambuesa_bono"]),
        factor_kg_caja_arandano=float(row["factor_kg_caja_arandano"]),
        capacidad_camas_villas=int(row["capacidad_camas_villas"]),
        costo_fijo_villas_mensual=float(row["costo_fijo_villas_mensual"]),
        costo_comida_semanal=float(row["costo_comida_semanal"]),
        umbral_merma_candado_pct=float(row["umbral_merma_candado_pct"]),
        alerta_cajas_dia_amarilla=int(row["alerta_cajas_dia_amarilla"]),
        alerta_cajas_dia_roja=int(row["alerta_cajas_dia_roja"]),
        punto_equilibrio_villas=int(row["punto_equilibrio_villas"]),
        rendimiento_minimo_villa_dia=float(row["rendimiento_minimo_villa_dia"]),
    )


@router.get("/parametros")
async def get_parametros_temporada(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=1)),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    row = (
        await db.execute(
            text("SELECT * FROM parametros_temporada WHERE activo = TRUE ORDER BY id DESC LIMIT 1")
        )
    ).mappings().first()
    if not row:
        p = ParametrosTemporada2027()
        return {"temporada": p.temporada, "parametros": p.__dict__, "origen": "default"}
    return {"temporada": row["temporada"], "parametros": dict(row), "origen": "db"}


@router.put("/parametros")
async def update_parametros_temporada(
    payload: UpdateParametrosTemporadaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    if payload.alerta_cajas_dia_roja < payload.alerta_cajas_dia_amarilla:
        raise HTTPException(
            status_code=400,
            detail="La alerta roja de cajas/día debe ser mayor o igual a la alerta amarilla.",
        )

    antes = (
        await db.execute(
            text("SELECT * FROM parametros_temporada WHERE activo = TRUE ORDER BY id DESC LIMIT 1")
        )
    ).mappings().first()

    if not antes:
        await db.execute(
            text(
                """
                INSERT INTO parametros_temporada (temporada, activo)
                VALUES ('2026-2027', TRUE)
                ON CONFLICT (temporada) DO NOTHING
                """
            )
        )
        antes = (
            await db.execute(
                text("SELECT * FROM parametros_temporada WHERE temporada = '2026-2027'")
            )
        ).mappings().first()

    res = await db.execute(
        text(
            """
            UPDATE parametros_temporada
            SET
                salario_minimo_jornalero_dia = :sm_dia,
                piso_semanal_7_dias = :piso_sem,
                carga_social_pct = :carga_social,
                esquema_frambuesa = :esquema,
                tarifa_frambuesa_base = :t_base,
                umbral_cajas_bono = :umbral_bono,
                tarifa_frambuesa_bono = :t_bono,
                factor_kg_caja_arandano = :factor_arand,
                capacidad_camas_villas = :cap_villas,
                costo_fijo_villas_mensual = :costo_villas,
                costo_comida_semanal = :costo_comida,
                umbral_merma_candado_pct = :candado_merma,
                alerta_cajas_dia_amarilla = :alerta_am,
                alerta_cajas_dia_roja = :alerta_roja,
                precio_venta_bruto_frambuesa_mxn = :precio_bruto,
                comision_comercializadora_pct = :comision_pct,
                punto_equilibrio_villas = :eq_villas,
                rendimiento_minimo_villa_dia = :rend_min_villa,
                actualizado_en = NOW()
            WHERE id = :pid
            RETURNING *
            """
        ),
        {
            "pid": antes["id"],
            "sm_dia": payload.salario_minimo_jornalero_dia,
            "piso_sem": payload.piso_semanal_7_dias,
            "carga_social": payload.carga_social_pct,
            "esquema": payload.esquema_frambuesa,
            "t_base": payload.tarifa_frambuesa_base,
            "umbral_bono": payload.umbral_cajas_bono,
            "t_bono": payload.tarifa_frambuesa_bono,
            "factor_arand": payload.factor_kg_caja_arandano,
            "cap_villas": payload.capacidad_camas_villas,
            "costo_villas": payload.costo_fijo_villas_mensual,
            "costo_comida": payload.costo_comida_semanal,
            "candado_merma": payload.umbral_merma_candado_pct,
            "alerta_am": payload.alerta_cajas_dia_amarilla,
            "alerta_roja": payload.alerta_cajas_dia_roja,
            "precio_bruto": payload.precio_venta_bruto_frambuesa_mxn,
            "comision_pct": payload.comision_comercializadora_pct,
            "eq_villas": payload.punto_equilibrio_villas,
            "rend_min_villa": payload.rendimiento_minimo_villa_dia,
        },
    )
    despues = dict(res.mappings().first())
    await registrar_auditoria(
        db=db,
        usuario_id=actor.usuario_id,
        modulo="cosecha_2027_parametros",
        accion="ACTUALIZAR_PARAMETROS_TEMPORADA",
        entidad_tipo="parametros_temporada",
        entidad_id=str(antes["id"]),
        datos_antes={"esquema_frambuesa": antes["esquema_frambuesa"], "tarifa_frambuesa_base": float(antes["tarifa_frambuesa_base"])},
        datos_despues=payload.model_dump(),
    )
    await db.commit()
    return {"ok": True, "temporada": despues["temporada"], "parametros": despues}


@router.post("/simular-prenomina")
async def simular_prenomina_2027(
    payload: SimularPrenomina2027In,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=1)),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    params = await _cargar_parametros_activos(db)
    return calcular_prenomina_semanal_2027(
        cajas_semana=payload.cajas_semana,
        dias_asistidos=payload.dias_asistidos,
        pct_rechazo_calidad=payload.pct_rechazo_calidad,
        params=params,
        esquema_override=payload.esquema_override,
        semana_iso=payload.semana_iso,
        faltas_injustificadas=payload.faltas_injustificadas,
        bono_permanencia_semanal_mxn=payload.bono_permanencia_semanal_mxn,
    )


@router.get("/banco-vip")
async def listar_banco_vip_2026(
    segmento: Optional[str] = Query(None),
    estatus: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
    solo_alertas: bool = Query(False),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=1)),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    clauses = ["1=1"]
    params: Dict[str, Any] = {}
    if segmento and segmento != "TODOS":
        clauses.append("h.segmento_recontratacion = :segmento")
        params["segmento"] = segmento
    if estatus and estatus != "TODOS":
        clauses.append("h.estatus_confirmacion = :estatus")
        params["estatus"] = estatus
    if solo_alertas:
        clauses.append("COALESCE(h.alerta_auditoria, '') <> ''")
    if q and q.strip():
        clauses.append("(h.nombre_completo ILIKE :q OR h.id_cosechador_hist ILIKE :q)")
        params["q"] = f"%{q.strip()}%"

    rows = (
        await db.execute(
            text(
                f"""
                SELECT
                    h.id, h.id_cosechador_hist, h.nombre_completo, h.persona_id,
                    h.tipo_historico, h.semanas_totales, h.primera_semana, h.ultima_semana,
                    h.cajas_totales, h.salario_total_mxn, h.promedio_semanal_general,
                    h.semanas_pico_s9_s15, h.promedio_semanal_pico, h.salario_promedio_pico_mxn,
                    h.segmento_recontratacion, h.estatus_confirmacion, h.alerta_auditoria,
                    h.notas_rh, p.telefono, p.curp,
                    EXISTS (
                        SELECT 1 FROM relaciones_laborales rl
                        WHERE rl.persona_id = h.persona_id AND rl.estatus = 'ACTIVO'
                    ) AS ya_activo_nomina
                FROM hist_cosechadores_25_26 h
                LEFT JOIN personas p ON p.id = h.persona_id
                WHERE {' AND '.join(clauses)}
                ORDER BY h.cajas_totales DESC, h.id_cosechador_hist ASC
                """
            ),
            params,
        )
    ).mappings().all()

    kpis = (
        await db.execute(
            text(
                """
                SELECT
                    COUNT(*) AS total,
                    COUNT(*) FILTER (WHERE segmento_recontratacion = 'VIP_A_ELITE') AS vip_a_elite,
                    COUNT(*) FILTER (WHERE segmento_recontratacion = 'VIP_B_SOLIDO') AS vip_b_solido,
                    COUNT(*) FILTER (WHERE segmento_recontratacion = 'REGULAR_EVALUAR') AS regular_evaluar,
                    COUNT(*) FILTER (WHERE segmento_recontratacion = 'ROTACION_TEMPRANA_1_2_SEM') AS rotacion_temprana,
                    COUNT(*) FILTER (WHERE estatus_confirmacion = 'CONFIRMADO_ESCRITO') AS confirmados_escrito,
                    COUNT(*) FILTER (WHERE persona_id IS NOT NULL) AS vinculados_erp,
                    COUNT(*) FILTER (WHERE COALESCE(alerta_auditoria, '') <> '') AS con_alerta_auditoria
                FROM hist_cosechadores_25_26
                """
            )
        )
    ).mappings().first()

    return {
        "kpis": dict(kpis) if kpis else {},
        "items": [dict(r) for r in rows],
    }


@router.patch("/banco-vip/{id_cosechador_hist}")
async def actualizar_confirmacion_vip(
    id_cosechador_hist: str,
    payload: UpdateVipConfirmacionIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    res = await db.execute(
        text(
            """
            UPDATE hist_cosechadores_25_26
            SET estatus_confirmacion = :estatus,
                notas_rh = COALESCE(:notas, notas_rh),
                actualizado_en = NOW()
            WHERE id_cosechador_hist = :cid
            RETURNING id_cosechador_hist, nombre_completo, estatus_confirmacion, notas_rh
            """
        ),
        {"cid": id_cosechador_hist, "estatus": payload.estatus_confirmacion, "notas": payload.notas_rh},
    )
    row = res.mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Cosechador histórico no encontrado.")
    await registrar_auditoria(
        db=db,
        usuario_id=actor.usuario_id,
        modulo="cosecha_2027_vip",
        accion="ACTUALIZAR_CONFIRMACION_VIP",
        entidad_tipo="hist_cosechadores_25_26",
        entidad_id=id_cosechador_hist,
        datos_despues=dict(row),
    )
    await db.commit()
    return dict(row)


@router.get("/villas/resumen")
async def get_resumen_villas(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=1)),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    params = await _cargar_parametros_activos(db)
    activas = (
        await db.execute(
            text(
                """
                SELECT
                    av.id, av.cama_id, vc.numero_cama, vc.villa_cuarto, vc.tipo_colchon,
                    av.persona_id, av.nombre_ocupante, av.origen,
                    av.fecha_entrada, av.recibio_comedor, av.kit_entregado,
                    av.reglamento_firmado, av.promedio_cajas_dia_actual,
                    av.alerta_bajo_rendimiento, av.observaciones,
                    GREATEST(0, (CURRENT_DATE - av.fecha_entrada)) AS dias_estancia
                FROM asignaciones_villa av
                JOIN villas_camas vc ON vc.id = av.cama_id
                WHERE av.fecha_salida IS NULL
                ORDER BY vc.numero_cama ASC
                """
            )
        )
    ).mappings().all()

    inventario = (
        await db.execute(
            text(
                """
                SELECT
                    COUNT(*) AS total_camas,
                    COUNT(*) FILTER (WHERE tipo_colchon <> 'PENDIENTE') AS colchones_disponibles,
                    COUNT(*) FILTER (WHERE tipo_colchon = 'PENDIENTE') AS colchones_pendientes
                FROM villas_camas
                """
            )
        )
    ).mappings().first()

    ocupantes_list = []
    bajo_rendimiento = 0
    for r in activas:
        item = dict(r)
        semanas_est = float(item["dias_estancia"] or 0) / 7.0
        prom = float(item["promedio_cajas_dia_actual"]) if item["promedio_cajas_dia_actual"] is not None else None
        revisar = evaluar_bandera_cama_villa(semanas_est, prom, params.rendimiento_minimo_villa_dia) if prom is not None else bool(item["alerta_bajo_rendimiento"])
        item["revisar_cama_villa"] = revisar
        if revisar:
            bajo_rendimiento += 1
        ocupantes_list.append(item)

    economia = evaluar_economia_villas(len(ocupantes_list), params)
    economia["colchones_disponibles"] = int(inventario["colchones_disponibles"]) if inventario else 0
    economia["colchones_pendientes"] = int(inventario["colchones_pendientes"]) if inventario else 0
    economia["ocupantes_bajo_rendimiento"] = bajo_rendimiento
    economia["costo_comida_semanal"] = params.costo_comida_semanal

    camas_libres = (
        await db.execute(
            text(
                """
                SELECT vc.id, vc.numero_cama, vc.villa_cuarto, vc.tipo_colchon
                FROM villas_camas vc
                WHERE vc.disponible = TRUE
                  AND NOT EXISTS (
                      SELECT 1 FROM asignaciones_villa av
                      WHERE av.cama_id = vc.id AND av.fecha_salida IS NULL
                  )
                ORDER BY vc.numero_cama ASC
                LIMIT 50
                """
            )
        )
    ).mappings().all()

    return {
        "economia": economia,
        "ocupantes": ocupantes_list,
        "camas_libres_muestra": [dict(c) for c in camas_libres],
    }


@router.post("/villas/asignar", status_code=status.HTTP_201_CREATED)
async def asignar_cama_villa(
    payload: AsignarVillaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    cama = (
        await db.execute(
            text("SELECT id, numero_cama, villa_cuarto, disponible FROM villas_camas WHERE numero_cama = :n"),
            {"n": payload.numero_cama},
        )
    ).mappings().first()
    if not cama:
        raise HTTPException(status_code=404, detail=f"La cama #{payload.numero_cama} no existe en el inventario.")

    ocupada = (
        await db.execute(
            text("SELECT id, nombre_ocupante FROM asignaciones_villa WHERE cama_id = :cid AND fecha_salida IS NULL"),
            {"cid": cama["id"]},
        )
    ).mappings().first()
    if ocupada:
        raise HTTPException(
            status_code=409,
            detail=f"La cama #{payload.numero_cama} ya está ocupada por {ocupada['nombre_ocupante']}.",
        )

    aid = uuid.uuid4()
    f_ent = payload.fecha_entrada or date.today()
    pid = uuid.UUID(payload.persona_id) if payload.persona_id else None
    alerta = bool(payload.promedio_cajas_dia_actual is not None and payload.promedio_cajas_dia_actual < 15.0)
    await db.execute(
        text(
            """
            INSERT INTO asignaciones_villa (
                id, cama_id, persona_id, nombre_ocupante, origen,
                fecha_entrada, recibio_comedor, kit_entregado, reglamento_firmado,
                promedio_cajas_dia_actual, alerta_bajo_rendimiento, observaciones
            )
            VALUES (
                :id, :cama_id, :persona_id, :nombre_ocupante, :origen,
                :fecha_entrada, :recibio_comedor, :kit_entregado, :reglamento_firmado,
                :prom, :alerta, :obs
            )
            """
        ),
        {
            "id": str(aid),
            "cama_id": cama["id"],
            "persona_id": str(pid) if pid else None,
            "nombre_ocupante": payload.nombre_ocupante.strip().upper(),
            "origen": payload.origen,
            "fecha_entrada": f_ent,
            "recibio_comedor": payload.recibio_comedor,
            "kit_entregado": payload.kit_entregado,
            "reglamento_firmado": payload.reglamento_firmado,
            "prom": payload.promedio_cajas_dia_actual,
            "alerta": alerta,
            "obs": payload.observaciones,
        },
    )
    await db.commit()
    return {"id": str(aid), "numero_cama": payload.numero_cama, "villa_cuarto": cama["villa_cuarto"]}


@router.post("/villas/checkout/{asignacion_id}")
async def checkout_cama_villa(
    asignacion_id: str,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    res = await db.execute(
        text(
            """
            UPDATE asignaciones_villa
            SET fecha_salida = CURRENT_DATE
            WHERE id = :aid AND fecha_salida IS NULL
            RETURNING id, nombre_ocupante, fecha_salida
            """
        ),
        {"aid": asignacion_id},
    )
    row = res.mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Asignación activa no encontrada.")
    await db.commit()
    return dict(row)


@router.get("/antifraude/auditoria")
async def get_auditoria_antifraude(
    fuente: str = Query("HISTORICO_25_26", pattern="^(HISTORICO_25_26|VIVO)$"),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=1)),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    params = await _cargar_parametros_activos(db)
    if fuente == "HISTORICO_25_26":
        rows = (
            await db.execute(
                text(
                    """
                    SELECT
                        id_cosechador_hist AS id_trabajador,
                        nombre_completo AS nombre,
                        semana,
                        CONCAT('S', semana, '-', dia_semana) AS dia_clave,
                        estatus_dia,
                        cajas_dia
                    FROM hist_cosecha_diaria_25_26
                    """
                )
            )
        ).mappings().all()
    else:
        rows = (
            await db.execute(
                text(
                    """
                    SELECT
                        c.persona_id::text AS id_trabajador,
                        TRIM(CONCAT_WS(' ', p.nombre, p.apellido_paterno, p.apellido_materno)) AS nombre,
                        EXTRACT(WEEK FROM c.fecha)::int AS semana,
                        c.fecha::text AS dia_clave,
                        COALESCE(c.estatus_dia, 'ASISTIO') AS estatus_dia,
                        c.cajas_exportacion AS cajas_dia
                    FROM campo_capturas_cosecha c
                    JOIN personas p ON p.id = c.persona_id
                    WHERE c.es_sobrante_modulo = FALSE
                    """
                )
            )
        ).mappings().all()

    reporte = analizar_antifraude_diario(
        [dict(r) for r in rows],
        umbral_amarillo=params.alerta_cajas_dia_amarilla,
        umbral_rojo=params.alerta_cajas_dia_roja,
    )
    conciliacion = (
        await db.execute(text("SELECT * FROM v_conciliacion_diaria ORDER BY fecha DESC, modulo ASC LIMIT 60"))
    ).mappings().all()

    return {
        "fuente": fuente,
        "reporte": reporte,
        "conciliacion_diaria": [dict(c) for c in conciliacion],
    }


@router.post("/sobrante-modulo", status_code=status.HTTP_201_CREATED)
async def registrar_sobrante_modulo(
    payload: SobranteModuloIn,
    actor: AuthenticatedActor = Depends(require_permission("campo.cosecha.capturar", min_level=2)),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    lote = (
        await db.execute(
            text(
                """
                SELECT l.id, l.codigo_lote, l.empresa_id, l.sucursal_id, l.unidad_operativa_id, l.cultivo_id
                FROM lotes_produccion l
                WHERE l.id = :lid
                """
            ),
            {"lid": payload.lote_id},
        )
    ).mappings().first()
    if not lote:
        raise HTTPException(status_code=404, detail="Módulo/lote no encontrado.")

    f_cap = payload.fecha or date.today()
    cid = uuid.uuid4()
    total_cajas = payload.cajas_exportacion + payload.cajas_nacional + payload.cajas_merma_rezaga
    pct_merma = round((payload.cajas_merma_rezaga / total_cajas) * 100.0, 2) if total_cajas > 0 else 0.0
    codigo = f"SOBRANTE-{lote['codigo_lote']}-{f_cap.isoformat()}-{str(cid)[:6].upper()}"

    await db.execute(
        text(
            """
            INSERT INTO campo_capturas_cosecha (
                id, empresa_id, sucursal_id, unidad_operativa_id, fecha, es_domingo,
                lote_id, cultivo_id, persona_id, relacion_laboral_id,
                circuito_pago, modo_captura, codigo_trazabilidad_caja,
                cajas_exportacion, cajas_nacional, cajas_merma_rezaga,
                porcentaje_merma, alerta_merma_7pct, nip_confirmado,
                estatus_flujo, capturado_por_usuario_id,
                es_sobrante_modulo, estatus_dia, firmado_en
            )
            VALUES (
                :id, :emp, :suc, :uo, :fecha, :es_dom,
                :lote_id, :cultivo_id, NULL, NULL,
                'SOBRANTE_MODULO', 'DESTAJO', :codigo,
                :exp, :nac, :merma,
                :pct_merma, :alerta_merma, TRUE,
                'FIRMADO_INMUTABLE', :uid,
                TRUE, 'STAFF', :firmado_en
            )
            """
        ),
        {
            "id": str(cid),
            "emp": lote["empresa_id"],
            "suc": lote["sucursal_id"],
            "uo": lote["unidad_operativa_id"],
            "fecha": f_cap,
            "es_dom": f_cap.weekday() == 6,
            "lote_id": lote["id"],
            "cultivo_id": lote["cultivo_id"],
            "codigo": codigo,
            "exp": payload.cajas_exportacion,
            "nac": payload.cajas_nacional,
            "merma": payload.cajas_merma_rezaga,
            "pct_merma": pct_merma,
            "alerta_merma": pct_merma >= 7.0,
            "uid": str(actor.usuario_id),
            "firmado_en": datetime.now(timezone.utc),
        },
    )
    await db.commit()
    return {
        "id": str(cid),
        "cuenta": "SOBRANTE_MODULO",
        "codigo_trazabilidad": codigo,
        "modulo": lote["codigo_lote"],
        "cajas_exportacion": payload.cajas_exportacion,
        "es_sobrante_modulo": True,
    }


@router.post("/conciliacion-modulo")
async def registrar_conciliacion_modulo(
    payload: ConciliacionModuloIn,
    actor: AuthenticatedActor = Depends(require_permission("campo.cosecha.capturar", min_level=2)),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    await db.execute(
        text(
            """
            INSERT INTO conciliacion_diaria_modulo (
                fecha, lote_id, cajas_embarcadas_fisicas,
                cajas_sobrante_declaradas, cajas_merma_empaque,
                validado_por, observaciones
            )
            VALUES (:fecha, :lote_id, :emb, :sob, :merma, :val, :obs)
            ON CONFLICT (fecha, lote_id) DO UPDATE SET
                cajas_embarcadas_fisicas = EXCLUDED.cajas_embarcadas_fisicas,
                cajas_sobrante_declaradas = EXCLUDED.cajas_sobrante_declaradas,
                cajas_merma_empaque = EXCLUDED.cajas_merma_empaque,
                validado_por = EXCLUDED.validado_por,
                observaciones = EXCLUDED.observaciones
            """
        ),
        {
            "fecha": payload.fecha,
            "lote_id": payload.lote_id,
            "emb": payload.cajas_embarcadas_fisicas,
            "sob": payload.cajas_sobrante_declaradas,
            "merma": payload.cajas_merma_empaque,
            "val": actor.username,
            "obs": payload.observaciones,
        },
    )
    await db.commit()
    vista = (
        await db.execute(
            text(
                """
                SELECT v.*
                FROM v_conciliacion_diaria v
                JOIN lotes_produccion l ON l.codigo_lote = v.modulo
                WHERE v.fecha = :fecha AND l.id = :lote_id
                """
            ),
            {"fecha": payload.fecha, "lote_id": payload.lote_id},
        )
    ).mappings().first()
    return {"ok": True, "conciliacion": dict(vista) if vista else None}


@router.post("/ajustes-cosecha", status_code=status.HTTP_201_CREATED)
async def solicitar_ajuste_cosecha(
    payload: SolicitarAjusteCosechaIn,
    actor: AuthenticatedActor = Depends(require_permission("campo.cosecha.capturar", min_level=2)),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    cap = (
        await db.execute(
            text("SELECT id, cajas_exportacion, nip_confirmado, estatus_flujo FROM campo_capturas_cosecha WHERE id = :cid"),
            {"cid": payload.captura_id},
        )
    ).mappings().first()
    if not cap:
        raise HTTPException(status_code=404, detail="Captura de cosecha no encontrada.")

    aid = uuid.uuid4()
    await db.execute(
        text(
            """
            INSERT INTO campo_ajustes_cosecha (
                id, captura_id, cajas_anterior, cajas_nueva, motivo,
                estatus, solicitado_por_usuario_id
            )
            VALUES (:id, :cid, :ant, :nva, :motivo, 'PENDIENTE', :uid)
            """
        ),
        {
            "id": str(aid),
            "cid": payload.captura_id,
            "ant": float(cap["cajas_exportacion"]),
            "nva": payload.cajas_nueva,
            "motivo": payload.motivo.strip(),
            "uid": str(actor.usuario_id),
        },
    )
    await db.commit()
    return {"id": str(aid), "estatus": "PENDIENTE", "cajas_anterior": float(cap["cajas_exportacion"]), "cajas_nueva": payload.cajas_nueva}


@router.post("/ajustes-cosecha/{ajuste_id}/resolver")
async def resolver_ajuste_cosecha(
    ajuste_id: str,
    payload: ResolverAjusteIn,
    actor: AuthenticatedActor = Depends(require_permission("campo.cosecha.capturar", min_level=3)),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    aj = (
        await db.execute(
            text("SELECT * FROM campo_ajustes_cosecha WHERE id = :aid AND estatus = 'PENDIENTE'"),
            {"aid": ajuste_id},
        )
    ).mappings().first()
    if not aj:
        raise HTTPException(status_code=404, detail="Solicitud de ajuste pendiente no encontrada.")

    nuevo_estatus = "APROBADO" if payload.aprobar else "RECHAZADO"
    await db.execute(
        text(
            """
            UPDATE campo_ajustes_cosecha
            SET estatus = :est, aprobado_por_usuario_id = :uid, aprobado_en = NOW()
            WHERE id = :aid
            """
        ),
        {"est": nuevo_estatus, "uid": str(actor.usuario_id), "aid": ajuste_id},
    )
    if payload.aprobar:
        await db.execute(
            text("UPDATE campo_capturas_cosecha SET cajas_exportacion = :nva WHERE id = :cid"),
            {"nva": float(aj["cajas_nueva"]), "cid": str(aj["captura_id"])},
        )
    await registrar_auditoria(
        db=db,
        usuario_id=actor.usuario_id,
        modulo="cosecha_2027_ajustes",
        accion=f"AJUSTE_{nuevo_estatus}",
        entidad_tipo="campo_ajustes_cosecha",
        entidad_id=ajuste_id,
        datos_antes={"cajas_anterior": float(aj["cajas_anterior"])},
        datos_despues={"cajas_nueva": float(aj["cajas_nueva"]), "estatus": nuevo_estatus},
    )
    await db.commit()
    return {"id": ajuste_id, "estatus": nuevo_estatus}


@router.get("/proyeccion-2027")
async def get_proyeccion_2027(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=1)),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    rows = (
        await db.execute(
            text(
                """
                SELECT * FROM prod_proyeccion_cosecha_2026_2027
                ORDER BY anio_ref ASC, semana_iso ASC
                """
            )
        )
    ).mappings().all()
    return {"semanas": [dict(r) for r in rows]}
