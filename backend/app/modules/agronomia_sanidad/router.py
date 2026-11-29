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
from typing import Any, Dict, List, Optional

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


# ============================================================================
# CURVAS DE PRODUCCIÓN (CAÑA LARGA, PRIMOCAÑA, ARÁNDANO, FRESA) — PROY VS REAL
# ============================================================================

HISTORICO_PLANTA_GLOBAL_2022_2026 = [
    {
        "ciclo": "2022-2023",
        "plantas_frambuesa": 170314,
        "precio_planta_usd": 3.50,
        "cajas_cana_larga_real": 78500,
        "cajas_primocana_real": 34200,
        "notas": "Referencia histórica PLANTA GLOBAL 2022-2026",
    },
    {
        "ciclo": "2023-2024",
        "plantas_frambuesa": 139232,
        "precio_planta_usd": 2.75,
        "cajas_cana_larga_real": 69800,
        "cajas_primocana_real": 31500,
        "notas": "Referencia histórica PLANTA GLOBAL 2022-2026",
    },
    {
        "ciclo": "2024-2025",
        "plantas_frambuesa": 136422,
        "precio_planta_usd": 2.00,
        "cajas_cana_larga_proy": 67632,
        "cajas_cana_larga_real": 63696,
        "cajas_primocana_proy": 33816,
        "cajas_primocana_real": 31095,
        "notas": "Real 94,791 cajas (67% Caña Larga / 33% Primocaña)",
    },
    {
        "ciclo": "2025-2026",
        "plantas_frambuesa": 138404,
        "precio_planta_usd": 3.50,
        "cajas_cana_larga_proy": 78723,
        "cajas_primocana_proy": 31005,
        "cajas_cana_larga_real": 84594,
        "cajas_primocana_real": 33934,
        "notas": "Real combinado 118,528 cajas (Caña Larga + Primocaña)",
    },
]


class SemanaCurvaIn(BaseModel):
    semana_num: int = Field(..., ge=1, le=53)
    orden_semana: int = Field(..., ge=1, le=53)
    cajas_proyectadas: float = Field(..., ge=0)
    kg_proyectados: float = Field(..., ge=0)
    cajas_reales: Optional[float] = Field(None, ge=0)
    kg_reales: Optional[float] = Field(None, ge=0)


class GuardarCurvaCicloIn(BaseModel):
    ciclo_clave: str = Field("2026-2027", min_length=4, max_length=20)
    cultivo_codigo: str = Field(..., pattern="^(FRAMB_CL|FRAMB_PRIMO|ARAND|FRESA)$")
    etiqueta_curva: str = Field(..., min_length=3, max_length=120)
    plantas_base: int = Field(..., ge=0)
    kg_por_planta: float = Field(..., gt=0)
    kg_por_caja: float = Field(..., gt=0)
    merma_pct: float = Field(5.0, ge=0, le=50)
    desfase_semanas: int = Field(0, ge=-10, le=10)
    semanas: List[SemanaCurvaIn]


class RegistrarRealSemanaIn(BaseModel):
    ciclo_clave: str = Field("2026-2027", min_length=4, max_length=20)
    cultivo_codigo: str = Field(..., pattern="^(FRAMB_CL|FRAMB_PRIMO|ARAND|FRESA)$")
    semana_num: int = Field(..., ge=1, le=53)
    cajas_reales: float = Field(..., ge=0)
    kg_reales: Optional[float] = Field(None, ge=0)
    observaciones: Optional[str] = None


@router.get("/curvas")
async def obtener_curvas_produccion(
    ciclo_clave: str = Query("2026-2027"),
    cultivo_codigo: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("agronomia.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["ciclo_clave = :cic"]
    params: Dict[str, Any] = {"cic": ciclo_clave.strip()}
    if cultivo_codigo:
        clauses.append("cultivo_codigo = :cult")
        params["cult"] = cultivo_codigo.strip().upper()

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT id, ciclo_clave, cultivo_codigo, etiqueta_curva,
                       semana_num, orden_semana, plantas_base,
                       kg_por_planta::float, kg_por_caja::float,
                       merma_pct::float, desfase_semanas,
                       cajas_proyectadas::float, kg_proyectados::float,
                       cajas_reales::float, kg_reales::float,
                       observaciones, actualizado_en::text
                FROM prod_curvas_ciclo_semanal
                WHERE {' AND '.join(clauses)}
                ORDER BY cultivo_codigo, orden_semana, semana_num
                """
            ),
            params,
        )
    ]

    agrupadas: Dict[str, Dict[str, Any]] = {}
    for r in rows:
        cod = r["cultivo_codigo"]
        grp = agrupadas.setdefault(
            cod,
            {
                "cultivo_codigo": cod,
                "etiqueta_curva": r["etiqueta_curva"],
                "plantas_base": r["plantas_base"],
                "kg_por_planta": r["kg_por_planta"],
                "kg_por_caja": r["kg_por_caja"],
                "merma_pct": r["merma_pct"],
                "desfase_semanas": r["desfase_semanas"],
                "total_cajas_proyectadas": 0.0,
                "total_kg_proyectados": 0.0,
                "total_cajas_reales": 0.0,
                "total_kg_reales": 0.0,
                "semanas": [],
            },
        )
        grp["total_cajas_proyectadas"] = round(grp["total_cajas_proyectadas"] + r["cajas_proyectadas"], 2)
        grp["total_kg_proyectados"] = round(grp["total_kg_proyectados"] + r["kg_proyectados"], 2)
        grp["total_cajas_reales"] = round(grp["total_cajas_reales"] + r["cajas_reales"], 2)
        grp["total_kg_reales"] = round(grp["total_kg_reales"] + r["kg_reales"], 2)
        grp["semanas"].append(r)

    for grp in agrupadas.values():
        proy = grp["total_cajas_proyectadas"]
        real = grp["total_cajas_reales"]
        grp["cumplimiento_pct"] = round((real / proy) * 100.0, 1) if proy > 0 else 0.0

    # Ventanas de precio fijo vigentes desde contratos_comerciales_config (ej. Mastronardi $19 USD)
    contratos_rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT cc.id::text, cc.codigo_contrato, cc.comprador_nombre AS comercializador_nombre,
                       c.codigo AS cultivo_codigo, cc.moneda, cc.precio_fijo_caja::float,
                       cc.semanas_contrato_precio_fijo
                FROM contratos_comerciales_config cc
                JOIN cultivos c ON c.id = cc.cultivo_id
                WHERE cc.activo = TRUE
                  AND cc.precio_fijo_caja > 0
                ORDER BY cc.codigo_contrato
                """
            )
        )
    ]
    ventanas = []
    for cr in contratos_rows:
        raw_sems = cr.get("semanas_contrato_precio_fijo") or []
        sem_nums = []
        for item in raw_sems:
            s = str(item).upper().replace("S", "").replace("W", "").strip()
            if s.isdigit():
                sem_nums.append(int(s))
        ventanas.append(
            {
                "contrato_id": cr["id"],
                "codigo_contrato": cr["codigo_contrato"],
                "comercializador_nombre": cr["comercializador_nombre"],
                "cultivo_codigo": cr["cultivo_codigo"],
                "moneda": cr["moneda"],
                "precio_fijo_caja": cr["precio_fijo_caja"],
                "semanas_num": sorted(set(sem_nums)),
            }
        )

    resumen_campo = await _consultar_reales_campo_empaque(db, date(2026, 10, 1), date(2027, 9, 30))

    return {
        "ciclo_clave": ciclo_clave,
        "curvas": list(agrupadas.values()),
        "ventanas_precio_fijo": ventanas,
        "resumen_reales_campo": resumen_campo["resumen_por_curva"],
        "historico_2022_2026": HISTORICO_PLANTA_GLOBAL_2022_2026,
    }


async def _consultar_reales_campo_empaque(
    db: AsyncSession,
    fecha_inicio: date,
    fecha_fin: date,
) -> Dict[str, Any]:
    """
    Agrupa producción real por semana ISO desde:
      - campo_capturas_cosecha (FRAMB -> FRAMB_CL / FRAMB_PRIMO con cajas + clams_sueltos; FRESA -> cajas+clams; ARAND -> cubetas ref)
      - empaque_cajas_pesaje (ARAND -> cajas cerradas/completas con peso neto real sin tara hacia 2.140 kg/caja)
    """
    campo_rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    c.codigo AS cultivo_codigo,
                    EXTRACT(WEEK FROM cc.fecha)::int AS semana_num,
                    SUM(
                        cc.cajas_exportacion + cc.cajas_nacional
                        + CASE
                            WHEN cc.unidad_campo = 'CAJA' AND cc.clams_sueltos > 0
                            THEN (cc.clams_sueltos::numeric / GREATEST(cc.clams_por_caja, 1))
                            ELSE 0
                          END
                    )::float AS cajas_campo,
                    SUM(cc.clams_sueltos)::int AS clams_totales,
                    SUM(cc.cubetas_cantidad)::float AS cubetas_totales
                FROM campo_capturas_cosecha cc
                JOIN cultivos c ON c.id = cc.cultivo_id
                WHERE cc.fecha BETWEEN :fi AND :ff
                GROUP BY c.codigo, EXTRACT(WEEK FROM cc.fecha)::int
                """
            ),
            {"fi": fecha_inicio, "ff": fecha_fin},
        )
    ]

    empaque_rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    cultivo_codigo,
                    EXTRACT(WEEK FROM fecha)::int AS semana_num,
                    COUNT(*)::int AS cajas_empacadas,
                    COALESCE(SUM(peso_neto_acumulado_kg), 0)::float AS kg_netos_reales
                FROM empaque_cajas_pesaje
                WHERE fecha BETWEEN :fi AND :ff
                  AND estatus IN ('COMPLETA_OK', 'CERRADA')
                GROUP BY cultivo_codigo, EXTRACT(WEEK FROM fecha)::int
                """
            ),
            {"fi": fecha_inicio, "ff": fecha_fin},
        )
    ]

    por_curva_semana: Dict[tuple, Dict[str, Any]] = {}
    resumen_por_curva: Dict[str, Dict[str, Any]] = {}

    def _add(curva_cod: str, sem: int, cajas: float, kg: Optional[float], cubetas: float = 0.0, fuente: str = "CAMPO"):
        key = (curva_cod, sem)
        slot = por_curva_semana.setdefault(
            key, {"curva_codigo": curva_cod, "semana_num": sem, "cajas_reales": 0.0, "kg_reales": None, "cubetas": 0.0, "fuentes": []}
        )
        slot["cajas_reales"] = round(slot["cajas_reales"] + cajas, 2)
        if kg is not None:
            slot["kg_reales"] = round((slot["kg_reales"] or 0.0) + kg, 2)
        slot["cubetas"] = round(slot["cubetas"] + cubetas, 2)
        if fuente not in slot["fuentes"]:
            slot["fuentes"].append(fuente)

        rc = resumen_por_curva.setdefault(
            curva_cod, {"curva_codigo": curva_cod, "cajas_detectadas": 0.0, "kg_detectados": 0.0, "cubetas_campo": 0.0, "semanas_con_datos": 0}
        )
        rc["cajas_detectadas"] = round(rc["cajas_detectadas"] + cajas, 2)
        rc["kg_detectados"] = round(rc["kg_detectados"] + (kg or 0.0), 2)
        rc["cubetas_campo"] = round(rc["cubetas_campo"] + cubetas, 2)

    for r in campo_rows:
        cod = r["cultivo_codigo"]
        sem = int(r["semana_num"])
        cajas = float(r["cajas_campo"] or 0.0)
        cubetas = float(r["cubetas_totales"] or 0.0)
        if cod == "FRAMB":
            curva_cod = "FRAMB_PRIMO" if 23 <= sem <= 44 else "FRAMB_CL"
            if cajas > 0:
                _add(curva_cod, sem, cajas, None, 0.0, "CAMPO_COSECHA")
        elif cod == "FRESA":
            if cajas > 0:
                _add("FRESA", sem, cajas, None, 0.0, "CAMPO_COSECHA")
        elif cod == "ARAND":
            if cajas > 0 or cubetas > 0:
                _add("ARAND", sem, cajas, None, cubetas, "CAMPO_CUBETAS")

    for r in empaque_rows:
        cod = r["cultivo_codigo"]
        sem = int(r["semana_num"])
        cajas = float(r["cajas_empacadas"] or 0)
        kg = float(r["kg_netos_reales"] or 0.0)
        if cod == "ARAND" and cajas > 0:
            _add("ARAND", sem, cajas, kg, 0.0, "EMPAQUE_PESAJE_2140")

    for curva_cod, rc in resumen_por_curva.items():
        rc["semanas_con_datos"] = sum(
            1 for (cc, _), v in por_curva_semana.items() if cc == curva_cod and (v["cajas_reales"] > 0 or v["cubetas"] > 0)
        )

    return {
        "por_curva_semana": por_curva_semana,
        "resumen_por_curva": list(resumen_por_curva.values()),
    }


class SincronizarRealesCampoIn(BaseModel):
    ciclo_clave: str = Field("2026-2027", min_length=4, max_length=30)
    fecha_inicio: date = Field(default_factory=lambda: date(2026, 10, 1))
    fecha_fin: date = Field(default_factory=lambda: date(2027, 9, 30))


@router.post("/curvas/sincronizar-reales-campo")
async def sincronizar_reales_desde_campo_y_empaque(
    data: SincronizarRealesCampoIn,
    actor: AuthenticatedActor = Depends(require_permission("agronomia.escribir", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    """
    Sincroniza automáticamente cajas_reales y kg_reales en prod_curvas_ciclo_semanal
    a partir de las capturas reales de campo (Frambuesa/Fresa) y pesaje de clams en empaque (Arándano 2.140 kg).
    """
    datos = await _consultar_reales_campo_empaque(db, data.fecha_inicio, data.fecha_fin)
    actualizadas: List[Dict[str, Any]] = []
    fuera_de_curva: List[Dict[str, Any]] = []

    for (_, _), item in datos["por_curva_semana"].items():
        if item["cajas_reales"] <= 0:
            continue
        cur = (
            await db.execute(
                text(
                    """
                    SELECT id, kg_por_caja::float, cajas_proyectadas::float
                    FROM prod_curvas_ciclo_semanal
                    WHERE ciclo_clave = :cic AND cultivo_codigo = :cult AND semana_num = :sem
                    """
                ),
                {"cic": data.ciclo_clave, "cult": item["curva_codigo"], "sem": item["semana_num"]},
            )
        ).mappings().first()
        if not cur:
            fuera_de_curva.append(item)
            continue

        kg_real = (
            item["kg_reales"]
            if item["kg_reales"] is not None
            else round(item["cajas_reales"] * float(cur["kg_por_caja"]), 2)
        )
        await db.execute(
            text(
                """
                UPDATE prod_curvas_ciclo_semanal
                   SET cajas_reales = :cr,
                       kg_reales = :kr,
                       observaciones = :obs,
                       actualizado_en = NOW()
                 WHERE id = :id
                """
            ),
            {
                "id": cur["id"],
                "cr": round(item["cajas_reales"], 2),
                "kr": round(kg_real, 2),
                "obs": f"Sincronizado desde {', '.join(item['fuentes'])}",
            },
        )
        actualizadas.append(
            {
                "curva_codigo": item["curva_codigo"],
                "semana_num": item["semana_num"],
                "cajas_reales": round(item["cajas_reales"], 2),
                "kg_reales": round(kg_real, 2),
                "fuentes": item["fuentes"],
            }
        )

    await registrar_auditoria(
        db, actor, modulo="agronomia_sanidad", accion="SINCRONIZAR_REALES_CAMPO_CURVAS",
        tipo_entidad="prod_curvas_ciclo_semanal", id_entidad=data.ciclo_clave,
        datos_despues={"semanas_actualizadas": len(actualizadas)},
    )
    await db.commit()
    return {
        "ciclo_clave": data.ciclo_clave,
        "semanas_actualizadas": len(actualizadas),
        "actualizadas": actualizadas,
        "fuera_de_curva": fuera_de_curva,
        "resumen_por_curva": datos["resumen_por_curva"],
    }


class ActualizarVentanaPrecioFijoIn(BaseModel):
    codigo_contrato: str = Field("MPL-FRAMB-2026-2027", min_length=3, max_length=60)
    precio_fijo_caja: float = Field(19.0, gt=0)
    semanas_num: List[int] = Field(..., min_length=1)


@router.patch("/curvas/ventana-precio-fijo")
async def actualizar_ventana_precio_fijo_contrato(
    data: ActualizarVentanaPrecioFijoIn,
    actor: AuthenticatedActor = Depends(require_permission("agronomia.escribir", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    import json

    sems_clean = sorted({int(s) for s in data.semanas_num if 1 <= int(s) <= 53})
    if not sems_clean:
        raise HTTPException(status_code=400, detail="Indica al menos una semana válida (1–53).")
    sems_json = json.dumps([f"S{s:02d}" for s in sems_clean])

    row = (
        await db.execute(
            text(
                """
                UPDATE contratos_comerciales_config
                   SET precio_fijo_caja = :precio,
                       semanas_contrato_precio_fijo = CAST(:sems AS jsonb)
                 WHERE codigo_contrato = :cod AND activo = TRUE
                RETURNING id::text, codigo_contrato, comprador_nombre AS comercializador_nombre,
                          moneda, precio_fijo_caja::float, semanas_contrato_precio_fijo
                """
            ),
            {"precio": data.precio_fijo_caja, "sems": sems_json, "cod": data.codigo_contrato.strip()},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Contrato activo '{data.codigo_contrato}' no encontrado.")
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="agronomia_sanidad", accion="ACTUALIZAR_VENTANA_PRECIO_FIJO",
        tipo_entidad="contratos_comerciales_config", id_entidad=updated["id"],
        datos_despues={"precio_fijo_caja": data.precio_fijo_caja, "semanas": sems_clean},
    )
    await db.commit()
    return {**updated, "semanas_num": sems_clean}


@router.put("/curvas/guardar")
async def guardar_curva_oficial(
    data: GuardarCurvaCicloIn,
    actor: AuthenticatedActor = Depends(require_permission("agronomia.escribir", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    if not data.semanas:
        raise HTTPException(status_code=400, detail="Envía al menos una semana para guardar la curva.")

    # Preservar reales capturados si no se envían en el payload
    existing = {
        r.semana_num: (float(r.cajas_reales), float(r.kg_reales))
        for r in await db.execute(
            text(
                """
                SELECT semana_num, cajas_reales, kg_reales
                FROM prod_curvas_ciclo_semanal
                WHERE ciclo_clave = :cic AND cultivo_codigo = :cult
                """
            ),
            {"cic": data.ciclo_clave, "cult": data.cultivo_codigo},
        )
    }

    await db.execute(
        text("DELETE FROM prod_curvas_ciclo_semanal WHERE ciclo_clave = :cic AND cultivo_codigo = :cult"),
        {"cic": data.ciclo_clave, "cult": data.cultivo_codigo},
    )

    total_cajas = 0.0
    for s in data.semanas:
        prev_c, prev_k = existing.get(s.semana_num, (0.0, 0.0))
        c_real = s.cajas_reales if s.cajas_reales is not None else prev_c
        k_real = s.kg_reales if s.kg_reales is not None else (
            round(c_real * data.kg_por_caja, 2) if s.cajas_reales is not None else prev_k
        )
        total_cajas += s.cajas_proyectadas
        await db.execute(
            text(
                """
                INSERT INTO prod_curvas_ciclo_semanal (
                    ciclo_clave, cultivo_codigo, etiqueta_curva, semana_num, orden_semana,
                    plantas_base, kg_por_planta, kg_por_caja, merma_pct, desfase_semanas,
                    cajas_proyectadas, kg_proyectados, cajas_reales, kg_reales, actualizado_en
                ) VALUES (
                    :cic, :cult, :etiq, :sem, :ord,
                    :pl, :kgp, :kgc, :mer, :desf,
                    :cp, :kp, :cr, :kr, NOW()
                )
                """
            ),
            {
                "cic": data.ciclo_clave,
                "cult": data.cultivo_codigo,
                "etiq": data.etiqueta_curva.strip(),
                "sem": s.semana_num,
                "ord": s.orden_semana,
                "pl": data.plantas_base,
                "kgp": data.kg_por_planta,
                "kgc": data.kg_por_caja,
                "mer": data.merma_pct,
                "desf": data.desfase_semanas,
                "cp": round(s.cajas_proyectadas, 2),
                "kp": round(s.kg_proyectados, 2),
                "cr": round(c_real, 2),
                "kr": round(k_real, 2),
            },
        )

    await registrar_auditoria(
        db, actor, modulo="agronomia_sanidad", accion="GUARDAR_CURVA_PRODUCCION",
        tipo_entidad="prod_curvas_ciclo_semanal", id_entidad=f"{data.ciclo_clave}:{data.cultivo_codigo}",
        datos_despues={"semanas": len(data.semanas), "total_cajas_proyectadas": round(total_cajas, 2)},
    )
    await db.commit()
    return {
        "ciclo_clave": data.ciclo_clave,
        "cultivo_codigo": data.cultivo_codigo,
        "semanas_guardadas": len(data.semanas),
        "total_cajas_proyectadas": round(total_cajas, 2),
    }


@router.patch("/curvas/real")
async def registrar_cosecha_real_semana_curva(
    data: RegistrarRealSemanaIn,
    actor: AuthenticatedActor = Depends(require_permission("agronomia.escribir", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    cur = (
        await db.execute(
            text(
                """
                SELECT id, kg_por_caja::float, cajas_proyectadas::float
                FROM prod_curvas_ciclo_semanal
                WHERE ciclo_clave = :cic AND cultivo_codigo = :cult AND semana_num = :sem
                """
            ),
            {"cic": data.ciclo_clave, "cult": data.cultivo_codigo, "sem": data.semana_num},
        )
    ).mappings().first()
    if not cur:
        raise HTTPException(status_code=404, detail="Semana no encontrada en la curva de este cultivo/ciclo.")

    kg_real = data.kg_reales if data.kg_reales is not None else round(data.cajas_reales * float(cur["kg_por_caja"]), 2)
    row = (
        await db.execute(
            text(
                """
                UPDATE prod_curvas_ciclo_semanal
                   SET cajas_reales = :cr,
                       kg_reales = :kr,
                       observaciones = COALESCE(:obs, observaciones),
                       actualizado_en = NOW()
                 WHERE id = :id
                RETURNING id, semana_num, cajas_proyectadas::float, cajas_reales::float, kg_reales::float
                """
            ),
            {"id": cur["id"], "cr": round(data.cajas_reales, 2), "kr": round(kg_real, 2), "obs": data.observaciones},
        )
    ).mappings().first()
    updated = dict(row)
    proy = float(updated["cajas_proyectadas"])
    updated["desviacion_cajas"] = round(float(updated["cajas_reales"]) - proy, 2)
    updated["cumplimiento_pct"] = round((float(updated["cajas_reales"]) / proy) * 100.0, 1) if proy > 0 else 0.0
    await registrar_auditoria(
        db, actor, modulo="agronomia_sanidad", accion="REGISTRAR_REAL_CURVA_SEMANA",
        tipo_entidad="prod_curvas_ciclo_semanal", id_entidad=str(cur["id"]),
        datos_despues=updated,
    )
    await db.commit()
    return updated
