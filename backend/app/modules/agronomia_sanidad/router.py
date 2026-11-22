"""
Router FastAPI Fase 7:
  - Bitacora de Fertirrigacion Priva (CE/pH entrada y drenaje) con alertas automaticas:
      * ARAND: pH objetivo 5.2 - 5.6
      * FRAMB / FRESA: pH objetivo 5.6 - 6.0
      * Alerta salinidad si (CE drenaje - CE entrada) > 0.8 mS/cm
  - Monitoreo Fitosanitario de Plagas (Drosophila suzukii, arana roja, trips, botrytis, etc.)
    con bloqueo automatico PHI en lotes_produccion cuando se indica requiere_bloqueo_phi=True.
"""

from datetime import date
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.database import get_db
from app.core.security import AuthenticatedActor, require_permission

router = APIRouter(
    prefix="/api/v1/agronomia",
    tags=["Fertirrigación Priva y Sanidad Vegetal PHI/REI (Fase 7)"],
)


class LecturaFertirrigacionIn(BaseModel):
    empresa_clave: str = Field(..., pattern="^(NFA|BIO)$")
    cultivo_codigo: str = Field(..., pattern="^(FRAMB|ARAND|FRESA)$")
    modulo_codigo: str = Field(..., min_length=2, max_length=40)
    fecha_lectura: date = Field(default_factory=date.today)
    turno: str = Field("MANANA", pattern="^(MANANA|TARDE)$")
    ph_entrada: float = Field(..., gt=0, le=14)
    ce_entrada_ms: float = Field(..., ge=0, le=20)
    ph_drenaje: float = Field(..., gt=0, le=14)
    ce_drenaje_ms: float = Field(..., ge=0, le=20)
    porcentaje_drenaje: float = Field(..., ge=0, le=100)
    pulsos_riego: int = Field(8, ge=0)
    observaciones: Optional[str] = None


class MonitoreoPlagaIn(BaseModel):
    empresa_clave: str = Field(..., pattern="^(NFA|BIO)$")
    cultivo_codigo: str = Field(..., pattern="^(FRAMB|ARAND|FRESA)$")
    lote_id: Optional[int] = None
    modulo_codigo: str = Field(..., min_length=2, max_length=40)
    fecha_monitoreo: date = Field(default_factory=date.today)
    plaga_o_enfermedad: str = Field(
        ...,
        pattern="^(DROSOPHILA_SUZUKII|ARANA_ROJA|TRIPS|BOTRYTIS|ROYA|PULGON|OTRA)$",
    )
    incidencia_pct: float = Field(..., ge=0, le=100)
    severidad: str = Field(..., pattern="^(BAJA|MEDIA|ALTA|CRITICA)$")
    accion_recomendada: str = Field(..., min_length=4)
    requiere_bloqueo_phi: bool = False
    observaciones: Optional[str] = None


def _evaluar_fertirrigacion(cultivo_codigo: str, ph_entrada: float, ce_entrada: float, ce_drenaje: float):
    if cultivo_codigo == "ARAND":
        ph_min, ph_max = 5.2, 5.6
    else:
        ph_min, ph_max = 5.6, 6.0

    alerta_ph = not (ph_min <= ph_entrada <= ph_max)
    delta_ce = round(ce_drenaje - ce_entrada, 2)
    alerta_ce = delta_ce > 0.8

    notas = []
    if alerta_ph:
        notas.append(f"ALERTA pH ({ph_entrada}) fuera de rango {ph_min}-{ph_max} para {cultivo_codigo}.")
    if alerta_ce:
        notas.append(f"ALERTA CE drenaje (delta +{delta_ce} mS/cm > 0.8 mS/cm): aplicar lavado/ajuste pulsos Priva.")
    if not notas:
        notas.append(f"ÓPTIMO: pH {ph_entrada} en rango ({ph_min}-{ph_max}) y delta CE +{delta_ce} mS/cm dentro de umbral.")

    return alerta_ph, alerta_ce, " ".join(notas)


@router.get("/fertirrigacion")
async def listar_fertirrigacion(
    empresa_clave: Optional[str] = Query(None),
    cultivo_codigo: Optional[str] = Query(None),
    modulo_codigo: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("agronomia.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["1=1"]
    params: Dict[str, Any] = {}
    if empresa_clave:
        clauses.append("e.clave = :emp")
        params["emp"] = empresa_clave.strip().upper()
    if cultivo_codigo:
        clauses.append("c.codigo = :cult")
        params["cult"] = cultivo_codigo.strip().upper()
    if modulo_codigo:
        clauses.append("bf.modulo_codigo = :mod")
        params["mod"] = modulo_codigo.strip()

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT
                    bf.id::text, e.clave AS empresa_clave, c.codigo AS cultivo_codigo,
                    bf.modulo_codigo, bf.fecha_lectura::text, bf.turno,
                    bf.ph_entrada::float, bf.ce_entrada_ms::float,
                    bf.ph_drenaje::float, bf.ce_drenaje_ms::float,
                    bf.porcentaje_drenaje::float, bf.pulsos_riego,
                    bf.alerta_ph, bf.alerta_ce_drenaje, bf.diagnostico_automatico,
                    bf.observaciones, bf.creado_en::text
                FROM bitacora_fertirrigacion bf
                JOIN empresas e ON e.id = bf.empresa_id
                JOIN cultivos c ON c.id = bf.cultivo_id
                WHERE {' AND '.join(clauses)}
                ORDER BY bf.fecha_lectura DESC, bf.creado_en DESC
                LIMIT 100
                """
            ),
            params,
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("/fertirrigacion", status_code=status.HTTP_201_CREATED)
async def registrar_fertirrigacion(
    data: LecturaFertirrigacionIn,
    actor: AuthenticatedActor = Depends(require_permission("agronomia.escribir", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    emp_id = (await db.execute(text("SELECT id FROM empresas WHERE clave = :cl"), {"cl": data.empresa_clave})).scalar()
    cult_id = (await db.execute(text("SELECT id FROM cultivos WHERE codigo = :co"), {"co": data.cultivo_codigo})).scalar()
    if not emp_id or not cult_id:
        raise HTTPException(status_code=404, detail="Empresa o cultivo no encontrado.")

    alerta_ph, alerta_ce, diag = _evaluar_fertirrigacion(
        data.cultivo_codigo, data.ph_entrada, data.ce_entrada_ms, data.ce_drenaje_ms
    )

    row = (
        await db.execute(
            text(
                """
                INSERT INTO bitacora_fertirrigacion (
                    empresa_id, cultivo_id, modulo_codigo, fecha_lectura, turno,
                    ph_entrada, ce_entrada_ms, ph_drenaje, ce_drenaje_ms,
                    porcentaje_drenaje, pulsos_riego, alerta_ph, alerta_ce_drenaje,
                    diagnostico_automatico, observaciones, registrado_por_usuario_id
                ) VALUES (
                    :emp, :cult, :mod, :flec, :tur,
                    :phe, :cee, :phd, :ced,
                    :pdren, :pul, :aph, :ace,
                    :diag, :obs, CAST(:uid AS UUID)
                )
                RETURNING
                    id::text, modulo_codigo, fecha_lectura::text, turno,
                    ph_entrada::float, ce_entrada_ms::float, ph_drenaje::float, ce_drenaje_ms::float,
                    porcentaje_drenaje::float, alerta_ph, alerta_ce_drenaje, diagnostico_automatico
                """
            ),
            {
                "emp": emp_id,
                "cult": cult_id,
                "mod": data.modulo_codigo.strip(),
                "flec": data.fecha_lectura,
                "tur": data.turno,
                "phe": data.ph_entrada,
                "cee": data.ce_entrada_ms,
                "phd": data.ph_drenaje,
                "ced": data.ce_drenaje_ms,
                "pdren": data.porcentaje_drenaje,
                "pul": data.pulsos_riego,
                "aph": alerta_ph,
                "ace": alerta_ce,
                "diag": diag,
                "obs": data.observaciones,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = dict(row)

    await registrar_auditoria(
        db, actor, modulo="agronomia_sanidad", accion="REGISTRAR_FERTIRRIGACION",
        tipo_entidad="bitacora_fertirrigacion", id_entidad=created["id"],
        empresa_id=emp_id, datos_despues=created,
    )
    await db.commit()
    return created


@router.get("/monitoreo-plagas")
async def listar_monitoreo_plagas(
    empresa_clave: Optional[str] = Query(None),
    cultivo_codigo: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("agronomia.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["1=1"]
    params: Dict[str, Any] = {}
    if empresa_clave:
        clauses.append("e.clave = :emp")
        params["emp"] = empresa_clave.strip().upper()
    if cultivo_codigo:
        clauses.append("c.codigo = :cult")
        params["cult"] = cultivo_codigo.strip().upper()

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT
                    mp.id::text, e.clave AS empresa_clave, c.codigo AS cultivo_codigo,
                    mp.lote_id, mp.modulo_codigo, mp.fecha_monitoreo::text,
                    mp.plaga_o_enfermedad, mp.incidencia_pct::float, mp.severidad,
                    mp.umbral_superado, mp.accion_recomendada, mp.requiere_bloqueo_phi,
                    mp.observaciones, mp.creado_en::text
                FROM monitoreo_plagas_sanidad mp
                JOIN empresas e ON e.id = mp.empresa_id
                JOIN cultivos c ON c.id = mp.cultivo_id
                WHERE {' AND '.join(clauses)}
                ORDER BY mp.fecha_monitoreo DESC, mp.creado_en DESC
                LIMIT 100
                """
            ),
            params,
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("/monitoreo-plagas", status_code=status.HTTP_201_CREATED)
async def registrar_monitoreo_plaga(
    data: MonitoreoPlagaIn,
    actor: AuthenticatedActor = Depends(require_permission("agronomia.escribir", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    emp_id = (await db.execute(text("SELECT id FROM empresas WHERE clave = :cl"), {"cl": data.empresa_clave})).scalar()
    cult_id = (await db.execute(text("SELECT id FROM cultivos WHERE codigo = :co"), {"co": data.cultivo_codigo})).scalar()
    if not emp_id or not cult_id:
        raise HTTPException(status_code=404, detail="Empresa o cultivo no encontrado.")

    umbral_superado = data.severidad in ("ALTA", "CRITICA") or data.incidencia_pct >= 5.0

    row = (
        await db.execute(
            text(
                """
                INSERT INTO monitoreo_plagas_sanidad (
                    empresa_id, cultivo_id, lote_id, modulo_codigo, fecha_monitoreo,
                    plaga_o_enfermedad, incidencia_pct, severidad, umbral_superado,
                    accion_recomendada, requiere_bloqueo_phi, observaciones, registrado_por_usuario_id
                ) VALUES (
                    :emp, :cult, :lid, :mod, :fmon,
                    :plaga, :inc, :sev, :umb,
                    :acc, :phi, :obs, CAST(:uid AS UUID)
                )
                RETURNING
                    id::text, modulo_codigo, fecha_monitoreo::text, plaga_o_enfermedad,
                    incidencia_pct::float, severidad, umbral_superado, requiere_bloqueo_phi, accion_recomendada
                """
            ),
            {
                "emp": emp_id,
                "cult": cult_id,
                "lid": data.lote_id,
                "mod": data.modulo_codigo.strip(),
                "fmon": data.fecha_monitoreo,
                "plaga": data.plaga_o_enfermedad,
                "inc": data.incidencia_pct,
                "sev": data.severidad,
                "umb": umbral_superado,
                "acc": data.accion_recomendada.strip(),
                "phi": data.requiere_bloqueo_phi,
                "obs": data.observaciones,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = dict(row)

    # Si requiere bloqueo PHI y hay lote_id, bloquear automaticamente el lote en lotes_produccion
    lote_bloqueado = False
    if data.requiere_bloqueo_phi and data.lote_id:
        await db.execute(
            text(
                """
                UPDATE lotes_produccion
                   SET estatus_fitosanitario = 'BLOQUEADO_INTERVALO_SEGURIDAD'
                 WHERE id = :lid
                """
            ),
            {"lid": data.lote_id},
        )
        lote_bloqueado = True

    await registrar_auditoria(
        db, actor, modulo="agronomia_sanidad", accion="REGISTRAR_MONITOREO_PLAGA",
        tipo_entidad="monitoreo_plagas_sanidad", id_entidad=created["id"],
        empresa_id=emp_id, datos_despues={**created, "lote_bloqueado_phi": lote_bloqueado},
    )
    await db.commit()
    return {**created, "lote_bloqueado_phi": lote_bloqueado}


@router.get("/resumen-alertas")
async def resumen_alertas_agronomia(
    actor: AuthenticatedActor = Depends(require_permission("agronomia.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    fert_alertas = (
        await db.execute(
            text(
                """
                SELECT COUNT(*) FROM bitacora_fertirrigacion
                WHERE (alerta_ph = TRUE OR alerta_ce_drenaje = TRUE)
                  AND fecha_lectura >= CURRENT_DATE - INTERVAL '7 days'
                """
            )
        )
    ).scalar()
    plagas_crit = (
        await db.execute(
            text(
                """
                SELECT COUNT(*) FROM monitoreo_plagas_sanidad
                WHERE umbral_superado = TRUE
                  AND fecha_monitoreo >= CURRENT_DATE - INTERVAL '7 days'
                """
            )
        )
    ).scalar()
    lotes_phi = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id, codigo_lote, nombre_sector, estatus_fitosanitario
                FROM lotes_produccion
                WHERE estatus_fitosanitario <> 'LIBRE_CORTE' AND activo = TRUE
                ORDER BY id
                """
            )
        )
    ]
    return {
        "alertas_fertirrigacion_7d": int(fert_alertas or 0),
        "alertas_plagas_7d": int(plagas_crit or 0),
        "lotes_bloqueados_phi": lotes_phi,
    }
