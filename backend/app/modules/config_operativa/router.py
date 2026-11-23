"""Router FastAPI para configuracion parametrizable por modulo, ciclo, presentaciones, trazabilidad y esquema multi-comercializador."""

from datetime import date
from decimal import Decimal, ROUND_HALF_UP
import json
from typing import Any, Dict, List, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.database import get_db
from app.core.security import AuthenticatedActor, assert_scope, require_permission
from app.modules.config_operativa.calculator import (
    calcular_densidad_modulo,
    evaluar_etiqueta_y_dias_folio,
    simular_empaque_y_liquidacion_presentacion,
    simular_liquidacion_semanal,
)

router = APIRouter(
    prefix="/api/v1/config-operativa",
    tags=["Configuración Operativa, Multi-Comercializador y Trazabilidad"],
)


# ============================================================================
# SCHEMAS Pydantic
# ============================================================================


class CrearConfigModuloIn(BaseModel):
    empresa_id: int
    cultivo_codigo: str = Field(..., min_length=2, max_length=20)
    lote_id: Optional[int] = None
    modulo_codigo: str = Field(..., min_length=2, max_length=40)
    modulo_nombre: str = Field(..., min_length=2, max_length=80)
    ciclo_clave: str = Field(..., min_length=4, max_length=30)
    variedad_nombre: str = Field(..., min_length=2, max_length=100)
    porcentaje_variedad: float = Field(100.0, gt=0, le=100)
    sistema_cultivo: str = Field(..., min_length=2, max_length=60)
    contenedor_especificacion: Optional[str] = Field(None, max_length=80)
    orden_entrada_cosecha: Optional[int] = Field(None, ge=1)
    tuneles: Optional[int] = Field(None, gt=0)
    lineas_por_tunel: Optional[int] = Field(None, gt=0)
    lados_por_linea: Optional[int] = Field(None, gt=0)
    tramos_por_tunel: Optional[int] = Field(None, gt=0)
    largo_tramo_m: Optional[float] = Field(None, gt=0)
    espaciamiento_m: Optional[float] = Field(None, gt=0)
    criterio_calculo_densidad: str = Field(
        "DIRECTO",
        pattern="^(FLOOR_55CM|FLOOR_BASE_327|GEOMETRIA_TRAMO|DIRECTO_MACETA_35L|RANGO_PLANTAS_SLAB|DIRECTO)$",
    )
    macetas_por_tramo: Optional[int] = Field(None, gt=0)
    macetas_totales: Optional[int] = Field(None, ge=0)
    plantas_por_maceta: Optional[float] = Field(None, gt=0)
    plantas_totales: Optional[int] = Field(None, ge=0)
    slabs_totales: Optional[int] = Field(None, ge=0)
    plantas_por_slab_min: Optional[float] = Field(None, gt=0)
    plantas_por_slab_max: Optional[float] = Field(None, gt=0)
    plantas_por_slab_objetivo: Optional[float] = Field(None, gt=0)
    merma_recepcion_min_pct: Optional[float] = Field(None, ge=0, le=100)
    merma_recepcion_max_pct: Optional[float] = Field(None, ge=0, le=100)
    merma_umbral_pct: float = Field(..., ge=0, le=100)
    merma_ajustable_por_embarque: bool = False
    cajas_por_tarima: int = Field(240, gt=0)
    tipo_tarima: str = Field("CHEP", min_length=2, max_length=30)
    vigente_desde: date = Field(default_factory=date.today)
    motivo_ajuste: str = Field(..., min_length=4)
    metadata_json: Dict[str, Any] = Field(default_factory=dict)


class AjustarDensidadModuloIn(BaseModel):
    orden_entrada_cosecha: Optional[int] = Field(None, ge=1)
    tuneles: Optional[int] = Field(None, gt=0)
    lineas_por_tunel: Optional[int] = Field(None, gt=0)
    lados_por_linea: Optional[int] = Field(None, gt=0)
    tramos_por_tunel: Optional[int] = Field(None, gt=0)
    largo_tramo_m: Optional[float] = Field(None, gt=0)
    espaciamiento_m: Optional[float] = Field(None, gt=0)
    criterio_calculo_densidad: Optional[str] = Field(
        None,
        pattern="^(FLOOR_55CM|FLOOR_BASE_327|GEOMETRIA_TRAMO|DIRECTO_MACETA_35L|RANGO_PLANTAS_SLAB|DIRECTO)$",
    )
    macetas_por_tramo: Optional[int] = Field(None, gt=0)
    recalcular_macetas_por_espaciamiento: bool = False
    macetas_totales: Optional[int] = Field(None, ge=0)
    plantas_por_maceta: Optional[float] = Field(None, gt=0)
    plantas_totales: Optional[int] = Field(None, ge=0)
    slabs_totales: Optional[int] = Field(None, ge=0)
    plantas_por_slab_min: Optional[float] = Field(None, gt=0)
    plantas_por_slab_max: Optional[float] = Field(None, gt=0)
    plantas_por_slab_objetivo: Optional[float] = Field(None, gt=0)
    merma_recepcion_min_pct: Optional[float] = Field(None, ge=0, le=100)
    merma_recepcion_max_pct: Optional[float] = Field(None, ge=0, le=100)
    merma_umbral_pct: Optional[float] = Field(None, ge=0, le=100)
    merma_ajustable_por_embarque: Optional[bool] = None
    cajas_por_tarima: Optional[int] = Field(None, gt=0)
    tipo_tarima: Optional[str] = Field(None, min_length=2, max_length=30)
    tipo_contenedor_id: Optional[int] = Field(None, gt=0)
    sustrato_id: Optional[int] = Field(None, gt=0)
    dimensiones_texto: Optional[str] = Field(None, max_length=60)
    superficie_m2: Optional[float] = Field(None, gt=0)
    lineas_totales: Optional[int] = Field(None, gt=0)
    largo_norte_m: Optional[float] = Field(None, gt=0)
    largo_sur_m: Optional[float] = Field(None, gt=0)
    vigente_desde: date = Field(default_factory=date.today)
    motivo_ajuste: str = Field(..., min_length=4)
    metadata_json: Optional[Dict[str, Any]] = None


class CrearContratoComercialIn(BaseModel):
    empresa_id: int
    cultivo_codigo: str = Field(..., min_length=2, max_length=20)
    codigo_contrato: str = Field(..., min_length=3, max_length=50)
    comprador_nombre: str = Field(..., min_length=3, max_length=120)
    canal_tipo: str = Field(
        "EXPORTACION_CONTRATO",
        pattern="^(EXPORTACION_CONTRATO|EXPORTACION_SIN_EXCLUSIVIDAD|COMERCIALIZADOR_ADICIONAL|VENTA_NACIONAL_DIRECTA)$",
    )
    exclusivo: bool = False
    participacion_objetivo_pct: Optional[float] = Field(None, gt=0, le=100)
    volumen_objetivo_cajas: Optional[int] = Field(None, gt=0)
    punto_entrega: Optional[str] = Field(None, max_length=180)
    temporada: str = Field(..., min_length=4, max_length=30)
    moneda: str = Field("USD", min_length=3, max_length=10)
    precio_fijo_caja: float = Field(0.0, ge=0)
    precio_referencia_kg: Optional[float] = Field(None, ge=0)
    semanas_contrato_precio_fijo: List[str] = Field(default_factory=list)
    cajas_por_tarima_estandar: int = Field(240, gt=0)
    tipo_tarima: str = Field("CHEP", min_length=2, max_length=30)
    semanas_gracia_planta_nueva: int = Field(0, ge=0)
    deduccion_planta_por_caja: float = Field(0.0, ge=0)
    preenfrio_facturado_aparte: bool = False
    tarifa_preenfrio_por_caja: float = Field(0.0, ge=0)
    moneda_preenfrio: str = Field("MXN", min_length=3, max_length=10)
    material_en_consignacion: bool = False
    retencion_material_por_caja: float = Field(0.0, ge=0)
    moneda_retencion_material: str = Field("MXN", min_length=3, max_length=10)
    conciliacion_material_cierre_temporada: bool = False
    requiere_etiqueta_2_lineas: bool = False
    vida_anaquel_dias: int = Field(15, gt=0)
    dias_transito_destino: int = Field(8, ge=0)
    max_dias_folio_cosecha_a_cooler: int = Field(3, ge=0)
    accion_exceso_dias_folio: str = Field("BLOQUEAR", pattern="^(ALERTA|BLOQUEAR)$")
    frecuencia_embarque_sugerida: List[str] = Field(default_factory=lambda: ["MARTES", "JUEVES", "SABADO"])
    vigente_desde: date
    vigente_hasta: Optional[date] = None
    motivo_cambio: str = Field(..., min_length=4)
    notas: Optional[str] = None
    adeudo_diferido_codigo: Optional[str] = Field(None, min_length=3, max_length=50)
    adeudo_diferido_monto: Optional[float] = Field(None, gt=0)
    adeudo_diferido_concepto: Optional[str] = Field(None, max_length=200)


class ActualizarContratoComercialIn(BaseModel):
    participacion_objetivo_pct: Optional[float] = Field(None, gt=0, le=100)
    volumen_objetivo_cajas: Optional[int] = Field(None, gt=0)
    punto_entrega: Optional[str] = Field(None, max_length=180)
    precio_fijo_caja: Optional[float] = Field(None, ge=0)
    precio_referencia_kg: Optional[float] = Field(None, ge=0)
    semanas_contrato_precio_fijo: Optional[List[str]] = None
    cajas_por_tarima_estandar: Optional[int] = Field(None, gt=0)
    semanas_gracia_planta_nueva: Optional[int] = Field(None, ge=0)
    deduccion_planta_por_caja: Optional[float] = Field(None, ge=0)
    preenfrio_facturado_aparte: Optional[bool] = None
    tarifa_preenfrio_por_caja: Optional[float] = Field(None, ge=0)
    material_en_consignacion: Optional[bool] = None
    retencion_material_por_caja: Optional[float] = Field(None, ge=0)
    max_dias_folio_cosecha_a_cooler: Optional[int] = Field(None, ge=0)
    accion_exceso_dias_folio: Optional[str] = Field(None, pattern="^(ALERTA|BLOQUEAR)$")
    vigente_desde: date = Field(default_factory=date.today)
    vigente_hasta: Optional[date] = None
    motivo_cambio: str = Field(..., min_length=4)
    notas: Optional[str] = None


class CrearPresentacionIn(BaseModel):
    empresa_id: int
    cultivo_codigo: str = Field(..., min_length=2, max_length=20)
    contrato_id: Optional[str] = None
    codigo_presentacion: str = Field(..., min_length=3, max_length=50)
    nombre_presentacion: str = Field(..., min_length=3, max_length=120)
    categoria_calibre: str = Field(
        "STANDARD",
        pattern="^(STANDARD|STANDARD_JAPON|JUMBO|NACIONAL|EXPORTACION_GENERAL)$",
    )
    calibre_min_mm: Optional[float] = Field(None, gt=0)
    calibre_max_mm: Optional[float] = Field(None, gt=0)
    formato_envase: str = Field(..., min_length=2, max_length=60)
    kg_netos_por_caja: float = Field(..., gt=0)
    sobrepeso_deshidratacion_pct: float = Field(0.0, ge=0, le=50)
    estiba_max_cajas_tarima: Optional[int] = Field(None, gt=0)
    tipo_tarima: str = Field("CHEP", min_length=2, max_length=30)
    etiqueta_marca_base: Optional[str] = Field(None, max_length=60)
    tope_operativo_transporte_ton: Optional[float] = Field(None, gt=0)
    tope_operativo_cajas_min: Optional[int] = Field(None, gt=0)
    tope_operativo_cajas_max: Optional[int] = Field(None, gt=0)
    vigente_desde: date = Field(default_factory=date.today)
    motivo_cambio: str = Field(..., min_length=4)
    notas: Optional[str] = None


class ActualizarPresentacionIn(BaseModel):
    kg_netos_por_caja: Optional[float] = Field(None, gt=0)
    sobrepeso_deshidratacion_pct: Optional[float] = Field(None, ge=0, le=50)
    estiba_max_cajas_tarima: Optional[int] = Field(None, gt=0)
    etiqueta_marca_base: Optional[str] = Field(None, max_length=60)
    tope_operativo_transporte_ton: Optional[float] = Field(None, gt=0)
    tope_operativo_cajas_min: Optional[int] = Field(None, gt=0)
    tope_operativo_cajas_max: Optional[int] = Field(None, gt=0)
    vigente_desde: date = Field(default_factory=date.today)
    motivo_cambio: str = Field(..., min_length=4)
    notas: Optional[str] = None


class SimularLiquidacionIn(BaseModel):
    cajas_vendidas: float = Field(..., gt=0)
    semana_cosecha: int = Field(..., ge=1, le=53)


class SimularEmpaquePresentacionIn(BaseModel):
    presentacion_id: str
    cajas_entregadas: int = Field(..., gt=0)
    precio_por_kg: Optional[float] = Field(None, ge=0)


class EvaluarEtiquetaFolioIn(BaseModel):
    contrato_id: str
    fecha_cosecha: date
    fecha_recepcion_cooler: date
    fecha_embarque: Optional[date] = None
    sector_codigo: str = Field(..., min_length=2, max_length=2, description="SS (2 dígitos)")
    productor_codigo: str = Field(..., min_length=4, max_length=4, description="PPPP (4 dígitos)")
    huerto_codigo: str = Field(..., min_length=1, max_length=1, description="H (1 dígito)")
    variedad_codigo: str = Field(..., min_length=3, max_length=3, description="VVV (3 dígitos)")


class RegistrarAmortizacionAdeudoIn(BaseModel):
    fecha_aplicacion: date = Field(default_factory=date.today)
    monto_amortizacion: float = Field(..., gt=0)
    referencia_pago: str = Field(..., min_length=3, max_length=100)
    origen_pago: str = Field(
        "ACUERDO_DIFERIDO",
        pattern="^(ACUERDO_DIFERIDO|TRANSFERENCIA_DIRECTA|NOTA_CREDITO_INDEPENDIENTE)$",
    )
    observaciones: Optional[str] = None


class ConciliarMaterialConsignadoIn(BaseModel):
    fecha_corte: date = Field(default_factory=date.today)
    cajas_liquidadas_temporada: int = Field(..., ge=0)
    tarimas_diferencia: int = 0
    carton_diferencia: int = 0
    clamshells_diferencia: int = 0
    valor_diferencias_reales: float = Field(..., ge=0)
    observaciones: Optional[str] = None


def _parse_uuid_or_404(raw: str, label: str) -> str:
    try:
        return str(uuid.UUID(raw))
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=404, detail=f"{label} invalido o no encontrado.") from exc


def _serialize_floats(row: Dict[str, Any], float_keys: tuple[str, ...]) -> Dict[str, Any]:
    out = dict(row)
    for k in float_keys:
        if out.get(k) is not None:
            out[k] = float(out[k])
    return out


_MODULO_FLOATS = (
    "porcentaje_variedad",
    "largo_tramo_m",
    "espaciamiento_m",
    "plantas_por_maceta",
    "plantas_por_slab_min",
    "plantas_por_slab_max",
    "plantas_por_slab_objetivo",
    "merma_recepcion_min_pct",
    "merma_recepcion_max_pct",
    "merma_umbral_pct",
)

_CONTRATO_FLOATS = (
    "participacion_objetivo_pct",
    "precio_fijo_caja",
    "precio_referencia_kg",
    "retencion_gracia_pct",
    "deduccion_planta_por_caja",
    "tarifa_preenfrio_por_caja",
    "retencion_material_por_caja",
)

_PRESENTACION_FLOATS = (
    "calibre_min_mm",
    "calibre_max_mm",
    "kg_netos_por_caja",
    "sobrepeso_deshidratacion_pct",
    "tope_operativo_transporte_ton",
)


# ============================================================================
# 1. MODULOS Y DENSIDADES VERSIONADAS
# ============================================================================


@router.get("/modulos")
async def listar_config_modulos(
    empresa_id: Optional[int] = Query(None),
    cultivo_codigo: Optional[str] = Query(None),
    modulo_codigo: Optional[str] = Query(None),
    ciclo_clave: Optional[str] = Query(None),
    solo_activos: bool = Query(True),
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    if empresa_id is not None:
        assert_scope(actor, "config_operativa.leer", empresa_id=empresa_id, min_level=2)

    clauses = ["1=1"]
    params: Dict[str, Any] = {}
    if empresa_id is not None:
        clauses.append("cm.empresa_id = :emp")
        params["emp"] = empresa_id
    if cultivo_codigo:
        clauses.append("c.codigo = :ccod")
        params["ccod"] = cultivo_codigo.strip().upper()
    if modulo_codigo:
        clauses.append("cm.modulo_codigo = :mcod")
        params["mcod"] = modulo_codigo.strip()
    if ciclo_clave:
        clauses.append("cm.ciclo_clave = :ciclo")
        params["ciclo"] = ciclo_clave.strip()
    if solo_activos:
        clauses.append("cm.activo = TRUE")

    rows = [
        _serialize_floats(dict(r._mapping), _MODULO_FLOATS)
        for r in await db.execute(
            text(
                f"""
                SELECT
                    cm.id::text, cm.empresa_id, e.clave AS empresa_clave,
                    cm.cultivo_id, c.codigo AS cultivo_codigo, c.nombre AS cultivo_nombre,
                    cm.lote_id, cm.modulo_codigo, cm.modulo_nombre, cm.ciclo_clave,
                    cm.variedad_nombre, cm.porcentaje_variedad, cm.sistema_cultivo,
                    cm.contenedor_especificacion, cm.orden_entrada_cosecha,
                    cm.tuneles, cm.lineas_por_tunel, cm.lados_por_linea,
                    cm.tramos_por_tunel, cm.largo_tramo_m, cm.espaciamiento_m,
                    cm.criterio_calculo_densidad, cm.macetas_por_tramo,
                    cm.macetas_por_tunel, cm.macetas_totales,
                    cm.plantas_por_maceta, cm.plantas_totales,
                    cm.slabs_totales, cm.plantas_por_slab_min,
                    cm.plantas_por_slab_max, cm.plantas_por_slab_objetivo,
                    cm.merma_recepcion_min_pct, cm.merma_recepcion_max_pct,
                    cm.merma_umbral_pct, cm.merma_ajustable_por_embarque,
                    cm.cajas_por_tarima, cm.tipo_tarima,
                    cm.tipo_contenedor_id, tc.nombre AS contenedor_nombre, tc.unidad_conteo,
                    tc.volumen_litros::float AS contenedor_volumen_litros,
                    cm.sustrato_id, cs.nombre AS sustrato_nombre,
                    cs.material_base AS sustrato_material, cs.condicion_uso AS sustrato_condicion,
                    cm.dimensiones_texto, cm.superficie_m2::float, cm.lineas_totales,
                    cm.largo_norte_m::float, cm.largo_sur_m::float,
                    cm.contenedores_linea_norte, cm.contenedores_linea_sur,
                    cm.version_num, cm.vigente_desde::text, cm.vigente_hasta::text,
                    cm.activo, cm.motivo_ajuste, cm.metadata_json, cm.creado_en::text
                FROM config_modulos_cultivo cm
                JOIN empresas e ON e.id = cm.empresa_id
                JOIN cultivos c ON c.id = cm.cultivo_id
                LEFT JOIN cat_tipos_contenedor tc ON tc.id = cm.tipo_contenedor_id
                LEFT JOIN cat_sustratos cs ON cs.id = cm.sustrato_id
                WHERE {' AND '.join(clauses)}
                ORDER BY e.clave, c.codigo, COALESCE(cm.orden_entrada_cosecha, 999), cm.modulo_codigo, cm.version_num DESC
                """
            ),
            params,
        )
    ]

    return {
        "count": len(rows),
        "resumen_totales": {
            "total_macetas": sum((r["macetas_totales"] or 0) for r in rows),
            "total_plantas": sum((r["plantas_totales"] or 0) for r in rows),
            "secuencia_entrada_cosecha": [r["modulo_codigo"] for r in rows if r.get("orden_entrada_cosecha") is not None],
        },
        "items": rows,
    }


@router.get("/modulos/{modulo_codigo}/historial")
async def historial_config_modulo(
    modulo_codigo: str,
    ciclo_clave: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    params: Dict[str, Any] = {"mcod": modulo_codigo.strip()}
    ciclo_sql = ""
    if ciclo_clave:
        ciclo_sql = "AND cm.ciclo_clave = :ciclo"
        params["ciclo"] = ciclo_clave.strip()

    rows = [
        _serialize_floats(dict(r._mapping), _MODULO_FLOATS)
        for r in await db.execute(
            text(
                f"""
                SELECT
                    cm.id::text, cm.empresa_id, e.clave AS empresa_clave,
                    cm.cultivo_id, c.codigo AS cultivo_codigo,
                    cm.modulo_codigo, cm.modulo_nombre, cm.ciclo_clave,
                    cm.variedad_nombre, cm.porcentaje_variedad, cm.sistema_cultivo,
                    cm.orden_entrada_cosecha,
                    cm.tuneles, cm.lineas_por_tunel, cm.lados_por_linea,
                    cm.tramos_por_tunel, cm.largo_tramo_m, cm.espaciamiento_m,
                    cm.criterio_calculo_densidad, cm.macetas_por_tramo,
                    cm.macetas_por_tunel, cm.macetas_totales,
                    cm.plantas_por_maceta, cm.plantas_totales,
                    cm.slabs_totales, cm.plantas_por_slab_min,
                    cm.plantas_por_slab_max, cm.plantas_por_slab_objetivo,
                    cm.merma_recepcion_min_pct, cm.merma_recepcion_max_pct,
                    cm.merma_umbral_pct, cm.cajas_por_tarima, cm.tipo_tarima,
                    cm.version_num, cm.vigente_desde::text, cm.vigente_hasta::text,
                    cm.activo, cm.motivo_ajuste, cm.creado_en::text
                FROM config_modulos_cultivo cm
                JOIN empresas e ON e.id = cm.empresa_id
                JOIN cultivos c ON c.id = cm.cultivo_id
                WHERE cm.modulo_codigo = :mcod {ciclo_sql}
                ORDER BY cm.ciclo_clave DESC, cm.version_num DESC
                """
            ),
            params,
        )
    ]
    if not rows:
        raise HTTPException(status_code=404, detail=f"Sin historial para módulo '{modulo_codigo}'.")
    assert_scope(actor, "config_operativa.leer", empresa_id=rows[0]["empresa_id"], min_level=2)
    return {"modulo_codigo": modulo_codigo, "versiones": len(rows), "historial": rows}


@router.post("/modulos", status_code=status.HTTP_201_CREATED)
async def crear_config_modulo(
    data: CrearConfigModuloIn,
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.escribir", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    assert_scope(actor, "config_operativa.escribir", empresa_id=data.empresa_id, min_level=3)

    cultivo = (
        await db.execute(
            text("SELECT id FROM cultivos WHERE codigo = :cod"),
            {"cod": data.cultivo_codigo.strip().upper()},
        )
    ).mappings().first()
    if not cultivo:
        raise HTTPException(status_code=404, detail=f"Cultivo '{data.cultivo_codigo}' no encontrado.")

    dup = (
        await db.execute(
            text(
                """
                SELECT id::text FROM config_modulos_cultivo
                WHERE empresa_id = :emp AND modulo_codigo = :mcod AND ciclo_clave = :ciclo AND activo = TRUE
                """
            ),
            {
                "emp": data.empresa_id,
                "mcod": data.modulo_codigo.strip(),
                "ciclo": data.ciclo_clave.strip(),
            },
        )
    ).first()
    if dup:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "CONFIG_MODULO_YA_ACTIVA",
                "message": "Ya existe una configuración activa para este módulo/ciclo; usa PUT /modulos/{id}/ajustar-densidad.",
                "active_config_id": dup.id,
            },
        )

    try:
        calc = calcular_densidad_modulo(data.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    row = (
        await db.execute(
            text(
                """
                INSERT INTO config_modulos_cultivo (
                    empresa_id, cultivo_id, lote_id, modulo_codigo, modulo_nombre, ciclo_clave,
                    variedad_nombre, porcentaje_variedad, sistema_cultivo, contenedor_especificacion,
                    orden_entrada_cosecha,
                    tuneles, lineas_por_tunel, lados_por_linea, tramos_por_tunel,
                    largo_tramo_m, espaciamiento_m, criterio_calculo_densidad,
                    macetas_por_tramo, macetas_por_tunel, macetas_totales,
                    plantas_por_maceta, plantas_totales,
                    slabs_totales, plantas_por_slab_min, plantas_por_slab_max, plantas_por_slab_objetivo,
                    merma_recepcion_min_pct, merma_recepcion_max_pct, merma_umbral_pct,
                    merma_ajustable_por_embarque, cajas_por_tarima, tipo_tarima,
                    version_num, vigente_desde, activo, motivo_ajuste, metadata_json, creado_por_usuario_id
                ) VALUES (
                    :emp, :cid, :lid, :mcod, :mnom, :ciclo,
                    :var, :pvar, :sist, :cont,
                    :ord,
                    :tun, :lin, :lad, :tram,
                    :largo, :esp, :crit,
                    :mpt, :mptun, :mtot,
                    :ppm, :ptot,
                    :slabs, :smin, :smax, :sobj,
                    :mmin, :mmax, :mumb,
                    :maj, :cpt, :ttar,
                    1, :vdesde, TRUE, :motivo, CAST(:meta AS JSONB), CAST(:uid AS UUID)
                )
                RETURNING
                    id::text, empresa_id, cultivo_id, modulo_codigo, modulo_nombre, ciclo_clave,
                    variedad_nombre, porcentaje_variedad, sistema_cultivo, orden_entrada_cosecha,
                    tuneles, lineas_por_tunel, lados_por_linea, tramos_por_tunel,
                    largo_tramo_m, espaciamiento_m, criterio_calculo_densidad,
                    macetas_por_tramo, macetas_por_tunel, macetas_totales,
                    plantas_por_maceta, plantas_totales,
                    slabs_totales, plantas_por_slab_min, plantas_por_slab_max, plantas_por_slab_objetivo,
                    merma_recepcion_min_pct, merma_recepcion_max_pct, merma_umbral_pct,
                    merma_ajustable_por_embarque, cajas_por_tarima, tipo_tarima,
                    version_num, vigente_desde::text, vigente_hasta::text, activo, motivo_ajuste
                """
            ),
            {
                "emp": data.empresa_id,
                "cid": cultivo["id"],
                "lid": data.lote_id,
                "mcod": data.modulo_codigo.strip(),
                "mnom": data.modulo_nombre.strip(),
                "ciclo": data.ciclo_clave.strip(),
                "var": data.variedad_nombre.strip(),
                "pvar": data.porcentaje_variedad,
                "sist": data.sistema_cultivo.strip(),
                "cont": data.contenedor_especificacion,
                "ord": data.orden_entrada_cosecha,
                "tun": calc["tuneles"],
                "lin": calc["lineas_por_tunel"],
                "lad": calc["lados_por_linea"],
                "tram": calc["tramos_por_tunel"],
                "largo": calc["largo_tramo_m"],
                "esp": calc["espaciamiento_m"],
                "crit": calc["criterio_calculo_densidad"],
                "mpt": calc["macetas_por_tramo"],
                "mptun": calc["macetas_por_tunel"],
                "mtot": calc["macetas_totales"],
                "ppm": calc["plantas_por_maceta"],
                "ptot": calc["plantas_totales"],
                "slabs": calc["slabs_totales"],
                "smin": calc["plantas_por_slab_min"],
                "smax": calc["plantas_por_slab_max"],
                "sobj": calc["plantas_por_slab_objetivo"],
                "mmin": data.merma_recepcion_min_pct,
                "mmax": data.merma_recepcion_max_pct,
                "mumb": data.merma_umbral_pct,
                "maj": data.merma_ajustable_por_embarque,
                "cpt": data.cajas_por_tarima,
                "ttar": data.tipo_tarima.strip(),
                "vdesde": data.vigente_desde,
                "motivo": data.motivo_ajuste.strip(),
                "meta": json.dumps(data.metadata_json, ensure_ascii=False),
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = _serialize_floats(dict(row), _MODULO_FLOATS)

    await registrar_auditoria(
        db,
        actor,
        modulo="config_operativa",
        accion="CREAR_CONFIG_MODULO",
        tipo_entidad="config_modulos_cultivo",
        id_entidad=created["id"],
        empresa_id=data.empresa_id,
        datos_despues=created,
    )
    await db.commit()
    return created


@router.put("/modulos/{config_id}/ajustar-densidad")
async def ajustar_densidad_modulo(
    config_id: str,
    data: AjustarDensidadModuloIn,
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.escribir", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    cid = _parse_uuid_or_404(config_id, "config_id")
    prev = (
        await db.execute(
            text("SELECT * FROM config_modulos_cultivo WHERE id = CAST(:cid AS UUID) FOR UPDATE"),
            {"cid": cid},
        )
    ).mappings().first()
    if not prev:
        raise HTTPException(status_code=404, detail="Configuración de módulo no encontrada.")
    if not prev["activo"]:
        raise HTTPException(status_code=409, detail="Solo se puede ajustar una versión activa.")

    assert_scope(actor, "config_operativa.escribir", empresa_id=prev["empresa_id"], min_level=3)

    merged = {
        "tuneles": data.tuneles if data.tuneles is not None else prev["tuneles"],
        "lineas_por_tunel": data.lineas_por_tunel if data.lineas_por_tunel is not None else prev["lineas_por_tunel"],
        "lados_por_linea": data.lados_por_linea if data.lados_por_linea is not None else prev["lados_por_linea"],
        "tramos_por_tunel": data.tramos_por_tunel if data.tramos_por_tunel is not None else prev["tramos_por_tunel"],
        "largo_tramo_m": data.largo_tramo_m if data.largo_tramo_m is not None else prev["largo_tramo_m"],
        "espaciamiento_m": data.espaciamiento_m if data.espaciamiento_m is not None else prev["espaciamiento_m"],
        "criterio_calculo_densidad": data.criterio_calculo_densidad or prev["criterio_calculo_densidad"],
        "macetas_por_tramo": (
            None
            if data.recalcular_macetas_por_espaciamiento and data.macetas_por_tramo is None
            else (data.macetas_por_tramo if data.macetas_por_tramo is not None else prev["macetas_por_tramo"])
        ),
        "macetas_totales": data.macetas_totales if data.macetas_totales is not None else prev["macetas_totales"],
        "plantas_por_maceta": data.plantas_por_maceta if data.plantas_por_maceta is not None else prev["plantas_por_maceta"],
        "plantas_totales": data.plantas_totales if data.plantas_totales is not None else prev["plantas_totales"],
        "slabs_totales": data.slabs_totales if data.slabs_totales is not None else prev["slabs_totales"],
        "plantas_por_slab_min": data.plantas_por_slab_min if data.plantas_por_slab_min is not None else prev["plantas_por_slab_min"],
        "plantas_por_slab_max": data.plantas_por_slab_max if data.plantas_por_slab_max is not None else prev["plantas_por_slab_max"],
        "plantas_por_slab_objetivo": data.plantas_por_slab_objetivo if data.plantas_por_slab_objetivo is not None else prev["plantas_por_slab_objetivo"],
    }

    try:
        calc = calcular_densidad_modulo(merged)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    cierre_fecha = max(data.vigente_desde, prev["vigente_desde"])
    next_version = int(prev["version_num"]) + 1

    await db.execute(
        text("UPDATE config_modulos_cultivo SET activo = FALSE, vigente_hasta = :vh WHERE id = CAST(:cid AS UUID)"),
        {"cid": cid, "vh": cierre_fecha},
    )

    new_row = (
        await db.execute(
            text(
                """
                INSERT INTO config_modulos_cultivo (
                    empresa_id, cultivo_id, lote_id, modulo_codigo, modulo_nombre, ciclo_clave,
                    variedad_nombre, porcentaje_variedad, sistema_cultivo, contenedor_especificacion,
                    orden_entrada_cosecha,
                    tuneles, lineas_por_tunel, lados_por_linea, tramos_por_tunel,
                    largo_tramo_m, espaciamiento_m, criterio_calculo_densidad,
                    macetas_por_tramo, macetas_por_tunel, macetas_totales,
                    plantas_por_maceta, plantas_totales,
                    slabs_totales, plantas_por_slab_min, plantas_por_slab_max, plantas_por_slab_objetivo,
                    merma_recepcion_min_pct, merma_recepcion_max_pct, merma_umbral_pct,
                    merma_ajustable_por_embarque, cajas_por_tarima, tipo_tarima,
                    tipo_contenedor_id, sustrato_id,
                    dimensiones_texto, superficie_m2, lineas_totales, largo_norte_m, largo_sur_m,
                    version_num, vigente_desde, activo, motivo_ajuste, metadata_json, creado_por_usuario_id
                ) VALUES (
                    :emp, :cid_cult, :lid, :mcod, :mnom, :ciclo,
                    :var, :pvar, :sist, :cont,
                    :ord,
                    :tun, :lin, :lad, :tram,
                    :largo, :esp, :crit,
                    :mpt, :mptun, :mtot,
                    :ppm, :ptot,
                    :slabs, :smin, :smax, :sobj,
                    :mmin, :mmax, :mumb,
                    :maj, :cpt, :ttar,
                    :tcid, :sid_sust,
                    :dimtxt, :supm2, :lintot, :lnorte, :lsur,
                    :vnum, :vdesde, TRUE, :motivo, CAST(:meta AS JSONB), CAST(:uid AS UUID)
                )
                RETURNING
                    id::text, empresa_id, cultivo_id, modulo_codigo, modulo_nombre, ciclo_clave,
                    variedad_nombre, porcentaje_variedad, sistema_cultivo, orden_entrada_cosecha,
                    tuneles, lineas_por_tunel, lados_por_linea, tramos_por_tunel,
                    largo_tramo_m, espaciamiento_m, criterio_calculo_densidad,
                    macetas_por_tramo, macetas_por_tunel, macetas_totales,
                    plantas_por_maceta, plantas_totales,
                    slabs_totales, plantas_por_slab_min, plantas_por_slab_max, plantas_por_slab_objetivo,
                    merma_recepcion_min_pct, merma_recepcion_max_pct, merma_umbral_pct,
                    merma_ajustable_por_embarque, cajas_por_tarima, tipo_tarima,
                    version_num, vigente_desde::text, vigente_hasta::text, activo, motivo_ajuste
                """
            ),
            {
                "emp": prev["empresa_id"],
                "cid_cult": prev["cultivo_id"],
                "lid": prev["lote_id"],
                "mcod": prev["modulo_codigo"],
                "mnom": prev["modulo_nombre"],
                "ciclo": prev["ciclo_clave"],
                "var": prev["variedad_nombre"],
                "pvar": prev["porcentaje_variedad"],
                "sist": prev["sistema_cultivo"],
                "cont": prev["contenedor_especificacion"],
                "ord": data.orden_entrada_cosecha if data.orden_entrada_cosecha is not None else prev["orden_entrada_cosecha"],
                "tun": calc["tuneles"],
                "lin": calc["lineas_por_tunel"],
                "lad": calc["lados_por_linea"],
                "tram": calc["tramos_por_tunel"],
                "largo": calc["largo_tramo_m"],
                "esp": calc["espaciamiento_m"],
                "crit": calc["criterio_calculo_densidad"],
                "mpt": calc["macetas_por_tramo"],
                "mptun": calc["macetas_por_tunel"],
                "mtot": calc["macetas_totales"],
                "ppm": calc["plantas_por_maceta"],
                "ptot": calc["plantas_totales"],
                "slabs": calc["slabs_totales"],
                "smin": calc["plantas_por_slab_min"],
                "smax": calc["plantas_por_slab_max"],
                "sobj": calc["plantas_por_slab_objetivo"],
                "mmin": data.merma_recepcion_min_pct if data.merma_recepcion_min_pct is not None else prev["merma_recepcion_min_pct"],
                "mmax": data.merma_recepcion_max_pct if data.merma_recepcion_max_pct is not None else prev["merma_recepcion_max_pct"],
                "mumb": data.merma_umbral_pct if data.merma_umbral_pct is not None else prev["merma_umbral_pct"],
                "maj": data.merma_ajustable_por_embarque if data.merma_ajustable_por_embarque is not None else prev["merma_ajustable_por_embarque"],
                "cpt": data.cajas_por_tarima if data.cajas_por_tarima is not None else prev["cajas_por_tarima"],
                "tcid": data.tipo_contenedor_id if data.tipo_contenedor_id is not None else prev.get("tipo_contenedor_id"),
                "sid_sust": data.sustrato_id if data.sustrato_id is not None else prev.get("sustrato_id"),
                "dimtxt": data.dimensiones_texto if data.dimensiones_texto is not None else prev.get("dimensiones_texto"),
                "supm2": data.superficie_m2 if data.superficie_m2 is not None else prev.get("superficie_m2"),
                "lintot": data.lineas_totales if data.lineas_totales is not None else prev.get("lineas_totales"),
                "lnorte": data.largo_norte_m if data.largo_norte_m is not None else prev.get("largo_norte_m"),
                "lsur": data.largo_sur_m if data.largo_sur_m is not None else prev.get("largo_sur_m"),
                "ttar": data.tipo_tarima if data.tipo_tarima is not None else prev["tipo_tarima"],
                "vnum": next_version,
                "vdesde": cierre_fecha,
                "motivo": data.motivo_ajuste.strip(),
                "meta": json.dumps(
                    data.metadata_json if data.metadata_json is not None else (prev["metadata_json"] or {}),
                    ensure_ascii=False,
                ),
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = _serialize_floats(dict(new_row), _MODULO_FLOATS)

    if prev["lote_id"] and calc["macetas_totales"] is not None:
        await db.execute(
            text("UPDATE lotes_produccion SET total_macetas = :mtot WHERE id = :lid"),
            {"mtot": calc["macetas_totales"], "lid": prev["lote_id"]},
        )

    await registrar_auditoria(
        db,
        actor,
        modulo="config_operativa",
        accion="AJUSTAR_DENSIDAD_MODULO",
        tipo_entidad="config_modulos_cultivo",
        id_entidad=created["id"],
        empresa_id=prev["empresa_id"],
        datos_antes={
            "id": str(prev["id"]),
            "version_num": prev["version_num"],
            "orden_entrada_cosecha": prev["orden_entrada_cosecha"],
            "macetas_por_tramo": prev["macetas_por_tramo"],
            "macetas_totales": prev["macetas_totales"],
            "plantas_totales": prev["plantas_totales"],
        },
        datos_despues=created,
    )
    await db.commit()
    return {"version_anterior_cerrada_id": cid, "nueva_version": created}


# ============================================================================
# 2. MULTI-COMERCIALIZADOR: CONTRATOS, PRESENTACIONES, TRAZABILIDAD Y ADEUDOS
# ============================================================================


@router.get("/contratos-comerciales")
async def listar_contratos_comerciales(
    empresa_id: Optional[int] = Query(None),
    cultivo_codigo: Optional[str] = Query(None),
    codigo_contrato: Optional[str] = Query(None),
    canal_tipo: Optional[str] = Query(None),
    solo_activos: bool = Query(True),
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    if empresa_id is not None:
        assert_scope(actor, "config_operativa.leer", empresa_id=empresa_id, min_level=2)

    clauses = ["1=1"]
    params: Dict[str, Any] = {}
    if empresa_id is not None:
        clauses.append("cc.empresa_id = :emp")
        params["emp"] = empresa_id
    if cultivo_codigo:
        clauses.append("c.codigo = :ccod")
        params["ccod"] = cultivo_codigo.strip().upper()
    if codigo_contrato:
        clauses.append("cc.codigo_contrato = :cod")
        params["cod"] = codigo_contrato.strip()
    if canal_tipo:
        clauses.append("cc.canal_tipo = :ctip")
        params["ctip"] = canal_tipo.strip().upper()
    if solo_activos:
        clauses.append("cc.activo = TRUE")

    contratos = [
        _serialize_floats(dict(r._mapping), _CONTRATO_FLOATS)
        for r in await db.execute(
            text(
                f"""
                SELECT
                    cc.id::text, cc.empresa_id, e.clave AS empresa_clave,
                    cc.cultivo_id, c.codigo AS cultivo_codigo,
                    cc.codigo_contrato, cc.comprador_nombre, cc.canal_tipo,
                    cc.exclusivo, cc.participacion_objetivo_pct, cc.volumen_objetivo_cajas,
                    cc.punto_entrega, cc.temporada, cc.adendum_num,
                    cc.moneda, cc.precio_fijo_caja, cc.precio_referencia_kg,
                    cc.semanas_contrato_precio_fijo,
                    cc.cajas_por_tarima_estandar, cc.tipo_tarima,
                    cc.semanas_gracia_planta_nueva, cc.retencion_gracia_pct,
                    cc.deduccion_planta_por_caja,
                    cc.preenfrio_facturado_aparte, cc.tarifa_preenfrio_por_caja, cc.moneda_preenfrio,
                    cc.material_en_consignacion, cc.retencion_material_por_caja,
                    cc.moneda_retencion_material, cc.conciliacion_material_cierre_temporada,
                    cc.ciclo_semana_inicio_dia, cc.ciclo_semana_fin_dia, cc.ciclo_base_fecha,
                    cc.semana_facturacion_offset, cc.semana_deposito_offset, cc.dia_deposito,
                    cc.requiere_etiqueta_2_lineas, cc.vida_anaquel_dias, cc.dias_transito_destino,
                    cc.dias_venta_anaquel_min, cc.dias_venta_anaquel_max,
                    cc.max_dias_folio_cosecha_a_cooler, cc.accion_exceso_dias_folio,
                    cc.frecuencia_embarque_sugerida,
                    cc.vigente_desde::text, cc.vigente_hasta::text,
                    cc.activo, cc.motivo_cambio, cc.notas, cc.creado_en::text
                FROM contratos_comerciales_config cc
                JOIN empresas e ON e.id = cc.empresa_id
                JOIN cultivos c ON c.id = cc.cultivo_id
                WHERE {' AND '.join(clauses)}
                ORDER BY cc.codigo_contrato, cc.adendum_num DESC
                """
            ),
            params,
        )
    ]

    ad_clauses = ["1=1"]
    ad_params: Dict[str, Any] = {}
    if empresa_id is not None:
        ad_clauses.append("ad.empresa_id = :emp")
        ad_params["emp"] = empresa_id

    adeudos = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT
                    ad.id::text, ad.empresa_id, ad.contrato_id::text,
                    ad.codigo_partida, ad.acreedor_nombre, ad.concepto, ad.moneda,
                    ad.monto_original::float AS monto_original,
                    ad.monto_amortizado::float AS monto_amortizado,
                    ad.saldo_pendiente::float AS saldo_pendiente,
                    ad.independiente_retencion_planta, ad.estatus,
                    ad.creado_en::text, ad.actualizado_en::text
                FROM contratos_adeudos_diferidos ad
                WHERE {' AND '.join(ad_clauses)}
                ORDER BY ad.creado_en DESC
                """
            ),
            ad_params,
        )
    ]

    return {"contratos": contratos, "adeudos_diferidos_separados": adeudos}


@router.post("/contratos-comerciales", status_code=status.HTTP_201_CREATED)
async def crear_contrato_comercial(
    data: CrearContratoComercialIn,
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.escribir", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    assert_scope(actor, "config_operativa.escribir", empresa_id=data.empresa_id, min_level=3)

    cultivo = (
        await db.execute(
            text("SELECT id FROM cultivos WHERE codigo = :cod"),
            {"cod": data.cultivo_codigo.strip().upper()},
        )
    ).mappings().first()
    if not cultivo:
        raise HTTPException(status_code=404, detail=f"Cultivo '{data.cultivo_codigo}' no encontrado.")

    prev = (
        await db.execute(
            text(
                """
                SELECT id::text, adendum_num, vigente_desde
                FROM contratos_comerciales_config
                WHERE empresa_id = :emp AND codigo_contrato = :cod AND activo = TRUE
                FOR UPDATE
                """
            ),
            {"emp": data.empresa_id, "cod": data.codigo_contrato.strip()},
        )
    ).mappings().first()

    adendum_num = 0
    if prev:
        adendum_num = int(prev["adendum_num"]) + 1
        cierre = max(data.vigente_desde, prev["vigente_desde"])
        await db.execute(
            text("UPDATE contratos_comerciales_config SET activo = FALSE, vigente_hasta = :vh WHERE id = CAST(:pid AS UUID)"),
            {"pid": prev["id"], "vh": cierre},
        )

    row = (
        await db.execute(
            text(
                """
                INSERT INTO contratos_comerciales_config (
                    empresa_id, cultivo_id, codigo_contrato, comprador_nombre, canal_tipo,
                    exclusivo, participacion_objetivo_pct, volumen_objetivo_cajas, punto_entrega,
                    temporada, adendum_num, moneda, precio_fijo_caja, precio_referencia_kg,
                    semanas_contrato_precio_fijo, cajas_por_tarima_estandar, tipo_tarima,
                    semanas_gracia_planta_nueva, retencion_gracia_pct, deduccion_planta_por_caja,
                    preenfrio_facturado_aparte, tarifa_preenfrio_por_caja, moneda_preenfrio,
                    material_en_consignacion, retencion_material_por_caja, moneda_retencion_material,
                    conciliacion_material_cierre_temporada,
                    requiere_etiqueta_2_lineas, vida_anaquel_dias, dias_transito_destino,
                    max_dias_folio_cosecha_a_cooler, accion_exceso_dias_folio, frecuencia_embarque_sugerida,
                    vigente_desde, vigente_hasta, activo, motivo_cambio, notas, creado_por_usuario_id
                ) VALUES (
                    :emp, :cid, :cod, :comp, :ctip,
                    :excl, :part, :vol, :pent,
                    :temp, :aden, :mon, :precio, :pkg,
                    CAST(:sems AS JSONB), :cpt, :ttar,
                    :sgracia, 0.00, :deduc,
                    :pre_ap, :pre_tar, :pre_mon,
                    :mat_con, :mat_ret, :mat_mon,
                    :mat_conc,
                    :etq2, :vida, :tran,
                    :maxf, :accf, CAST(:frec AS JSONB),
                    :vdesde, :vhasta, TRUE, :motivo, :notas, CAST(:uid AS UUID)
                )
                RETURNING
                    id::text, empresa_id, cultivo_id, codigo_contrato, comprador_nombre, canal_tipo,
                    exclusivo, participacion_objetivo_pct, volumen_objetivo_cajas, punto_entrega,
                    temporada, adendum_num, moneda, precio_fijo_caja, precio_referencia_kg,
                    cajas_por_tarima_estandar, tipo_tarima,
                    semanas_gracia_planta_nueva, retencion_gracia_pct, deduccion_planta_por_caja,
                    preenfrio_facturado_aparte, tarifa_preenfrio_por_caja, moneda_preenfrio,
                    material_en_consignacion, retencion_material_por_caja, moneda_retencion_material,
                    requiere_etiqueta_2_lineas, max_dias_folio_cosecha_a_cooler, accion_exceso_dias_folio,
                    vigente_desde::text, vigente_hasta::text, activo, motivo_cambio
                """
            ),
            {
                "emp": data.empresa_id,
                "cid": cultivo["id"],
                "cod": data.codigo_contrato.strip(),
                "comp": data.comprador_nombre.strip(),
                "ctip": data.canal_tipo,
                "excl": data.exclusivo,
                "part": data.participacion_objetivo_pct,
                "vol": data.volumen_objetivo_cajas,
                "pent": data.punto_entrega,
                "temp": data.temporada.strip(),
                "aden": adendum_num,
                "mon": data.moneda.strip().upper(),
                "precio": data.precio_fijo_caja,
                "pkg": data.precio_referencia_kg,
                "sems": json.dumps(data.semanas_contrato_precio_fijo),
                "cpt": data.cajas_por_tarima_estandar,
                "ttar": data.tipo_tarima.strip(),
                "sgracia": data.semanas_gracia_planta_nueva,
                "deduc": data.deduccion_planta_por_caja,
                "pre_ap": data.preenfrio_facturado_aparte,
                "pre_tar": data.tarifa_preenfrio_por_caja,
                "pre_mon": data.moneda_preenfrio.strip().upper(),
                "mat_con": data.material_en_consignacion,
                "mat_ret": data.retencion_material_por_caja,
                "mat_mon": data.moneda_retencion_material.strip().upper(),
                "mat_conc": data.conciliacion_material_cierre_temporada,
                "etq2": data.requiere_etiqueta_2_lineas,
                "vida": data.vida_anaquel_dias,
                "tran": data.dias_transito_destino,
                "maxf": data.max_dias_folio_cosecha_a_cooler,
                "accf": data.accion_exceso_dias_folio,
                "frec": json.dumps(data.frecuencia_embarque_sugerida),
                "vdesde": data.vigente_desde,
                "vhasta": data.vigente_hasta,
                "motivo": data.motivo_cambio.strip(),
                "notas": data.notas,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = _serialize_floats(dict(row), _CONTRATO_FLOATS)

    adeudo_created = None
    if data.adeudo_diferido_codigo and data.adeudo_diferido_monto:
        ad_row = (
            await db.execute(
                text(
                    """
                    INSERT INTO contratos_adeudos_diferidos (
                        empresa_id, contrato_id, codigo_partida, acreedor_nombre,
                        concepto, moneda, monto_original, monto_amortizado,
                        saldo_pendiente, independiente_retencion_planta, estatus, creado_por_usuario_id
                    ) VALUES (
                        :emp, CAST(:cid AS UUID), :codp, :acr,
                        :conc, :mon, :monto, 0.00,
                        :monto, TRUE, 'ACTIVO', CAST(:uid AS UUID)
                    )
                    RETURNING
                        id::text, codigo_partida, acreedor_nombre, concepto, moneda,
                        monto_original::float AS monto_original,
                        monto_amortizado::float AS monto_amortizado,
                        saldo_pendiente::float AS saldo_pendiente,
                        independiente_retencion_planta, estatus
                    """
                ),
                {
                    "emp": data.empresa_id,
                    "cid": created["id"],
                    "codp": data.adeudo_diferido_codigo.strip(),
                    "acr": data.comprador_nombre.strip(),
                    "conc": (data.adeudo_diferido_concepto or "Adeudo diferido separado de retención de planta").strip(),
                    "mon": data.moneda.strip().upper(),
                    "monto": data.adeudo_diferido_monto,
                    "uid": actor.usuario_id,
                },
            )
        ).mappings().first()
        adeudo_created = dict(ad_row)

    await registrar_auditoria(
        db,
        actor,
        modulo="config_operativa",
        accion="CREAR_CONTRATO_COMERCIAL",
        tipo_entidad="contratos_comerciales_config",
        id_entidad=created["id"],
        empresa_id=data.empresa_id,
        datos_despues={"contrato": created, "adeudo_diferido": adeudo_created},
    )
    await db.commit()
    return {"contrato": created, "adeudo_diferido": adeudo_created}


@router.patch("/contratos-comerciales/{contrato_id}")
async def actualizar_contrato_como_adendum(
    contrato_id: str,
    data: ActualizarContratoComercialIn,
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.escribir", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    cid = _parse_uuid_or_404(contrato_id, "contrato_id")
    prev = (
        await db.execute(
            text("SELECT * FROM contratos_comerciales_config WHERE id = CAST(:cid AS UUID) FOR UPDATE"),
            {"cid": cid},
        )
    ).mappings().first()
    if not prev:
        raise HTTPException(status_code=404, detail="Contrato comercial no encontrado.")
    if not prev["activo"]:
        raise HTTPException(status_code=409, detail="Este contrato/adéndum ya fue sustituido por uno más reciente.")

    assert_scope(actor, "config_operativa.escribir", empresa_id=prev["empresa_id"], min_level=3)

    cierre = max(data.vigente_desde, prev["vigente_desde"])
    await db.execute(
        text("UPDATE contratos_comerciales_config SET activo = FALSE, vigente_hasta = :vh WHERE id = CAST(:cid AS UUID)"),
        {"cid": cid, "vh": cierre},
    )

    new_row = (
        await db.execute(
            text(
                """
                INSERT INTO contratos_comerciales_config (
                    empresa_id, cultivo_id, codigo_contrato, comprador_nombre, canal_tipo,
                    exclusivo, participacion_objetivo_pct, volumen_objetivo_cajas, punto_entrega,
                    temporada, adendum_num, moneda, precio_fijo_caja, precio_referencia_kg,
                    semanas_contrato_precio_fijo, cajas_por_tarima_estandar, tipo_tarima,
                    semanas_gracia_planta_nueva, retencion_gracia_pct, deduccion_planta_por_caja,
                    preenfrio_facturado_aparte, tarifa_preenfrio_por_caja, moneda_preenfrio,
                    material_en_consignacion, retencion_material_por_caja, moneda_retencion_material,
                    conciliacion_material_cierre_temporada,
                    ciclo_semana_inicio_dia, ciclo_semana_fin_dia, ciclo_base_fecha,
                    semana_facturacion_offset, semana_deposito_offset, dia_deposito,
                    requiere_etiqueta_2_lineas, vida_anaquel_dias, dias_transito_destino,
                    dias_venta_anaquel_min, dias_venta_anaquel_max,
                    max_dias_folio_cosecha_a_cooler, accion_exceso_dias_folio, frecuencia_embarque_sugerida,
                    vigente_desde, vigente_hasta, activo, motivo_cambio, notas, creado_por_usuario_id
                ) VALUES (
                    :emp, :cult, :cod, :comp, :ctip,
                    :excl, :part, :vol, :pent,
                    :temp, :aden, :mon, :precio, :pkg,
                    CAST(:sems AS JSONB), :cpt, :ttar,
                    :sgracia, 0.00, :deduc,
                    :pre_ap, :pre_tar, :pre_mon,
                    :mat_con, :mat_ret, :mat_mon,
                    :mat_conc,
                    :csini, :csfin, :cbase,
                    :sfact, :sdep, :ddep,
                    :etq2, :vida, :tran,
                    :dvmin, :dvmax,
                    :maxf, :accf, CAST(:frec AS JSONB),
                    :vdesde, :vhasta, TRUE, :motivo, :notas, CAST(:uid AS UUID)
                )
                RETURNING
                    id::text, empresa_id, codigo_contrato, comprador_nombre, canal_tipo,
                    participacion_objetivo_pct, temporada, adendum_num, moneda,
                    precio_fijo_caja, precio_referencia_kg, cajas_por_tarima_estandar,
                    semanas_gracia_planta_nueva, deduccion_planta_por_caja,
                    preenfrio_facturado_aparte, tarifa_preenfrio_por_caja,
                    material_en_consignacion, retencion_material_por_caja,
                    max_dias_folio_cosecha_a_cooler, accion_exceso_dias_folio,
                    vigente_desde::text, vigente_hasta::text, activo, motivo_cambio
                """
            ),
            {
                "emp": prev["empresa_id"],
                "cult": prev["cultivo_id"],
                "cod": prev["codigo_contrato"],
                "comp": prev["comprador_nombre"],
                "ctip": prev["canal_tipo"],
                "excl": prev["exclusivo"],
                "part": data.participacion_objetivo_pct if data.participacion_objetivo_pct is not None else prev["participacion_objetivo_pct"],
                "vol": data.volumen_objetivo_cajas if data.volumen_objetivo_cajas is not None else prev["volumen_objetivo_cajas"],
                "pent": data.punto_entrega if data.punto_entrega is not None else prev["punto_entrega"],
                "temp": prev["temporada"],
                "aden": int(prev["adendum_num"]) + 1,
                "mon": prev["moneda"],
                "precio": data.precio_fijo_caja if data.precio_fijo_caja is not None else prev["precio_fijo_caja"],
                "pkg": data.precio_referencia_kg if data.precio_referencia_kg is not None else prev["precio_referencia_kg"],
                "sems": json.dumps(
                    data.semanas_contrato_precio_fijo
                    if data.semanas_contrato_precio_fijo is not None
                    else prev["semanas_contrato_precio_fijo"]
                ),
                "cpt": data.cajas_por_tarima_estandar if data.cajas_por_tarima_estandar is not None else prev["cajas_por_tarima_estandar"],
                "ttar": prev["tipo_tarima"],
                "sgracia": data.semanas_gracia_planta_nueva if data.semanas_gracia_planta_nueva is not None else prev["semanas_gracia_planta_nueva"],
                "deduc": data.deduccion_planta_por_caja if data.deduccion_planta_por_caja is not None else prev["deduccion_planta_por_caja"],
                "pre_ap": data.preenfrio_facturado_aparte if data.preenfrio_facturado_aparte is not None else prev["preenfrio_facturado_aparte"],
                "pre_tar": data.tarifa_preenfrio_por_caja if data.tarifa_preenfrio_por_caja is not None else prev["tarifa_preenfrio_por_caja"],
                "pre_mon": prev["moneda_preenfrio"],
                "mat_con": data.material_en_consignacion if data.material_en_consignacion is not None else prev["material_en_consignacion"],
                "mat_ret": data.retencion_material_por_caja if data.retencion_material_por_caja is not None else prev["retencion_material_por_caja"],
                "mat_mon": prev["moneda_retencion_material"],
                "mat_conc": prev["conciliacion_material_cierre_temporada"],
                "csini": prev["ciclo_semana_inicio_dia"],
                "csfin": prev["ciclo_semana_fin_dia"],
                "cbase": prev["ciclo_base_fecha"],
                "sfact": prev["semana_facturacion_offset"],
                "sdep": prev["semana_deposito_offset"],
                "ddep": prev["dia_deposito"],
                "etq2": prev["requiere_etiqueta_2_lineas"],
                "vida": prev["vida_anaquel_dias"],
                "tran": prev["dias_transito_destino"],
                "dvmin": prev["dias_venta_anaquel_min"],
                "dvmax": prev["dias_venta_anaquel_max"],
                "maxf": data.max_dias_folio_cosecha_a_cooler if data.max_dias_folio_cosecha_a_cooler is not None else prev["max_dias_folio_cosecha_a_cooler"],
                "accf": data.accion_exceso_dias_folio if data.accion_exceso_dias_folio is not None else prev["accion_exceso_dias_folio"],
                "frec": json.dumps(prev["frecuencia_embarque_sugerida"]),
                "vdesde": cierre,
                "vhasta": data.vigente_hasta,
                "motivo": data.motivo_cambio.strip(),
                "notas": data.notas if data.notas is not None else prev["notas"],
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = _serialize_floats(dict(new_row), _CONTRATO_FLOATS)

    await registrar_auditoria(
        db,
        actor,
        modulo="config_operativa",
        accion="ACTUALIZAR_CONTRATO_ADENDUM",
        tipo_entidad="contratos_comerciales_config",
        id_entidad=created["id"],
        empresa_id=prev["empresa_id"],
        datos_antes={"id": str(prev["id"]), "adendum_num": prev["adendum_num"]},
        datos_despues=created,
    )
    await db.commit()
    return {"contrato_anterior_cerrado_id": cid, "nuevo_adendum": created}


# ============================================================================
# 3. PRESENTACIONES DE EMPAQUE, FACTORES KG/CAJA Y ESTIBAS (VERSIONADAS)
# ============================================================================


@router.get("/presentaciones")
async def listar_presentaciones_empaque(
    empresa_id: Optional[int] = Query(None),
    cultivo_codigo: Optional[str] = Query(None),
    contrato_id: Optional[str] = Query(None),
    categoria_calibre: Optional[str] = Query(None),
    solo_activos: bool = Query(True),
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    if empresa_id is not None:
        assert_scope(actor, "config_operativa.leer", empresa_id=empresa_id, min_level=2)

    clauses = ["1=1"]
    params: Dict[str, Any] = {}
    if empresa_id is not None:
        clauses.append("p.empresa_id = :emp")
        params["emp"] = empresa_id
    if cultivo_codigo:
        clauses.append("c.codigo = :ccod")
        params["ccod"] = cultivo_codigo.strip().upper()
    if contrato_id:
        clauses.append("p.contrato_id = CAST(:cid AS UUID)")
        params["cid"] = _parse_uuid_or_404(contrato_id, "contrato_id")
    if categoria_calibre:
        clauses.append("p.categoria_calibre = :cat")
        params["cat"] = categoria_calibre.strip().upper()
    if solo_activos:
        clauses.append("p.activo = TRUE")

    rows = [
        _serialize_floats(dict(r._mapping), _PRESENTACION_FLOATS)
        for r in await db.execute(
            text(
                f"""
                SELECT
                    p.id::text, p.empresa_id, e.clave AS empresa_clave,
                    p.cultivo_id, c.codigo AS cultivo_codigo,
                    p.contrato_id::text, cc.codigo_contrato, cc.comprador_nombre,
                    p.codigo_presentacion, p.nombre_presentacion, p.categoria_calibre,
                    p.calibre_min_mm, p.calibre_max_mm, p.formato_envase,
                    p.kg_netos_por_caja, p.sobrepeso_deshidratacion_pct,
                    p.estiba_max_cajas_tarima, p.tipo_tarima, p.etiqueta_marca_base,
                    p.tope_operativo_transporte_ton, p.tope_operativo_cajas_min, p.tope_operativo_cajas_max,
                    p.version_num, p.vigente_desde::text, p.vigente_hasta::text,
                    p.activo, p.motivo_cambio, p.notas
                FROM presentaciones_empaque_config p
                JOIN empresas e ON e.id = p.empresa_id
                JOIN cultivos c ON c.id = p.cultivo_id
                LEFT JOIN contratos_comerciales_config cc ON cc.id = p.contrato_id
                WHERE {' AND '.join(clauses)}
                ORDER BY e.clave, c.codigo, p.codigo_presentacion, p.version_num DESC
                """
            ),
            params,
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("/presentaciones", status_code=status.HTTP_201_CREATED)
async def crear_presentacion_empaque(
    data: CrearPresentacionIn,
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.escribir", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    assert_scope(actor, "config_operativa.escribir", empresa_id=data.empresa_id, min_level=3)
    cultivo = (
        await db.execute(
            text("SELECT id FROM cultivos WHERE codigo = :cod"),
            {"cod": data.cultivo_codigo.strip().upper()},
        )
    ).mappings().first()
    if not cultivo:
        raise HTTPException(status_code=404, detail=f"Cultivo '{data.cultivo_codigo}' no encontrado.")

    cid = _parse_uuid_or_404(data.contrato_id, "contrato_id") if data.contrato_id else None

    row = (
        await db.execute(
            text(
                """
                INSERT INTO presentaciones_empaque_config (
                    empresa_id, cultivo_id, contrato_id, codigo_presentacion, nombre_presentacion,
                    categoria_calibre, calibre_min_mm, calibre_max_mm, formato_envase,
                    kg_netos_por_caja, sobrepeso_deshidratacion_pct, estiba_max_cajas_tarima, tipo_tarima,
                    etiqueta_marca_base, tope_operativo_transporte_ton, tope_operativo_cajas_min, tope_operativo_cajas_max,
                    version_num, vigente_desde, activo, motivo_cambio, notas, creado_por_usuario_id
                ) VALUES (
                    :emp, :cult, CAST(:cid AS UUID), :cod, :nom,
                    :cat, :cmin, :cmax, :fmt,
                    :kg, :sob, :est, :ttar,
                    :marca, :ton, :tmin, :tmax,
                    1, :vdesde, TRUE, :motivo, :notas, CAST(:uid AS UUID)
                )
                RETURNING
                    id::text, empresa_id, cultivo_id, contrato_id::text, codigo_presentacion,
                    nombre_presentacion, categoria_calibre, calibre_min_mm, calibre_max_mm,
                    formato_envase, kg_netos_por_caja, sobrepeso_deshidratacion_pct,
                    estiba_max_cajas_tarima, tipo_tarima, etiqueta_marca_base,
                    tope_operativo_transporte_ton, tope_operativo_cajas_min, tope_operativo_cajas_max,
                    version_num, vigente_desde::text, activo
                """
            ),
            {
                "emp": data.empresa_id,
                "cult": cultivo["id"],
                "cid": cid,
                "cod": data.codigo_presentacion.strip(),
                "nom": data.nombre_presentacion.strip(),
                "cat": data.categoria_calibre,
                "cmin": data.calibre_min_mm,
                "cmax": data.calibre_max_mm,
                "fmt": data.formato_envase.strip(),
                "kg": data.kg_netos_por_caja,
                "sob": data.sobrepeso_deshidratacion_pct,
                "est": data.estiba_max_cajas_tarima,
                "ttar": data.tipo_tarima.strip(),
                "marca": data.etiqueta_marca_base,
                "ton": data.tope_operativo_transporte_ton,
                "tmin": data.tope_operativo_cajas_min,
                "tmax": data.tope_operativo_cajas_max,
                "vdesde": data.vigente_desde,
                "motivo": data.motivo_cambio.strip(),
                "notas": data.notas,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = _serialize_floats(dict(row), _PRESENTACION_FLOATS)

    await registrar_auditoria(
        db,
        actor,
        modulo="config_operativa",
        accion="CREAR_PRESENTACION_EMPAQUE",
        tipo_entidad="presentaciones_empaque_config",
        id_entidad=created["id"],
        empresa_id=data.empresa_id,
        datos_despues=created,
    )
    await db.commit()
    return created


@router.put("/presentaciones/{presentacion_id}")
async def versionar_presentacion_empaque(
    presentacion_id: str,
    data: ActualizarPresentacionIn,
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.escribir", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    pid = _parse_uuid_or_404(presentacion_id, "presentacion_id")
    prev = (
        await db.execute(
            text("SELECT * FROM presentaciones_empaque_config WHERE id = CAST(:pid AS UUID) FOR UPDATE"),
            {"pid": pid},
        )
    ).mappings().first()
    if not prev:
        raise HTTPException(status_code=404, detail="Presentación de empaque no encontrada.")
    if not prev["activo"]:
        raise HTTPException(status_code=409, detail="Solo se puede versionar una presentación activa.")

    assert_scope(actor, "config_operativa.escribir", empresa_id=prev["empresa_id"], min_level=3)

    cierre = max(data.vigente_desde, prev["vigente_desde"])
    await db.execute(
        text("UPDATE presentaciones_empaque_config SET activo = FALSE, vigente_hasta = :vh WHERE id = CAST(:pid AS UUID)"),
        {"pid": pid, "vh": cierre},
    )

    new_row = (
        await db.execute(
            text(
                """
                INSERT INTO presentaciones_empaque_config (
                    empresa_id, cultivo_id, contrato_id, codigo_presentacion, nombre_presentacion,
                    categoria_calibre, calibre_min_mm, calibre_max_mm, formato_envase,
                    kg_netos_por_caja, sobrepeso_deshidratacion_pct, estiba_max_cajas_tarima, tipo_tarima,
                    etiqueta_marca_base, tope_operativo_transporte_ton, tope_operativo_cajas_min, tope_operativo_cajas_max,
                    version_num, vigente_desde, activo, motivo_cambio, notas, creado_por_usuario_id
                ) VALUES (
                    :emp, :cult, :cid, :cod, :nom,
                    :cat, :cmin, :cmax, :fmt,
                    :kg, :sob, :est, :ttar,
                    :marca, :ton, :tmin, :tmax,
                    :vnum, :vdesde, TRUE, :motivo, :notas, CAST(:uid AS UUID)
                )
                RETURNING
                    id::text, empresa_id, codigo_presentacion, nombre_presentacion,
                    kg_netos_por_caja, sobrepeso_deshidratacion_pct, estiba_max_cajas_tarima,
                    etiqueta_marca_base, tope_operativo_transporte_ton,
                    tope_operativo_cajas_min, tope_operativo_cajas_max,
                    version_num, vigente_desde::text, vigente_hasta::text, activo, motivo_cambio
                """
            ),
            {
                "emp": prev["empresa_id"],
                "cult": prev["cultivo_id"],
                "cid": prev["contrato_id"],
                "cod": prev["codigo_presentacion"],
                "nom": prev["nombre_presentacion"],
                "cat": prev["categoria_calibre"],
                "cmin": prev["calibre_min_mm"],
                "cmax": prev["calibre_max_mm"],
                "fmt": prev["formato_envase"],
                "kg": data.kg_netos_por_caja if data.kg_netos_por_caja is not None else prev["kg_netos_por_caja"],
                "sob": data.sobrepeso_deshidratacion_pct if data.sobrepeso_deshidratacion_pct is not None else prev["sobrepeso_deshidratacion_pct"],
                "est": data.estiba_max_cajas_tarima if data.estiba_max_cajas_tarima is not None else prev["estiba_max_cajas_tarima"],
                "ttar": prev["tipo_tarima"],
                "marca": data.etiqueta_marca_base if data.etiqueta_marca_base is not None else prev["etiqueta_marca_base"],
                "ton": data.tope_operativo_transporte_ton if data.tope_operativo_transporte_ton is not None else prev["tope_operativo_transporte_ton"],
                "tmin": data.tope_operativo_cajas_min if data.tope_operativo_cajas_min is not None else prev["tope_operativo_cajas_min"],
                "tmax": data.tope_operativo_cajas_max if data.tope_operativo_cajas_max is not None else prev["tope_operativo_cajas_max"],
                "vnum": int(prev["version_num"]) + 1,
                "vdesde": cierre,
                "motivo": data.motivo_cambio.strip(),
                "notas": data.notas if data.notas is not None else prev["notas"],
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = _serialize_floats(dict(new_row), _PRESENTACION_FLOATS)

    await registrar_auditoria(
        db,
        actor,
        modulo="config_operativa",
        accion="VERSIONAR_PRESENTACION_EMPAQUE",
        tipo_entidad="presentaciones_empaque_config",
        id_entidad=created["id"],
        empresa_id=prev["empresa_id"],
        datos_antes={"id": str(prev["id"]), "version_num": prev["version_num"], "kg_netos_por_caja": float(prev["kg_netos_por_caja"])},
        datos_despues=created,
    )
    await db.commit()
    return {"version_anterior_cerrada_id": pid, "nueva_version": created}


# ============================================================================
# 4. SIMULADORES, TRAZABILIDAD (ETIQUETA 2 LINEAS + DIAS FOLIO) Y CONCILIACIONES
# ============================================================================


@router.post("/contratos-comerciales/{contrato_id}/simular-liquidacion-semanal")
async def simular_liquidacion_contrato(
    contrato_id: str,
    data: SimularLiquidacionIn,
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    cid = _parse_uuid_or_404(contrato_id, "contrato_id")
    contrato = (
        await db.execute(
            text("SELECT * FROM contratos_comerciales_config WHERE id = CAST(:cid AS UUID)"),
            {"cid": cid},
        )
    ).mappings().first()
    if not contrato:
        raise HTTPException(status_code=404, detail="Contrato comercial no encontrado.")

    assert_scope(actor, "config_operativa.leer", empresa_id=contrato["empresa_id"], min_level=2)

    saldo_adeudo = (
        await db.execute(
            text(
                """
                SELECT COALESCE(SUM(saldo_pendiente), 0)
                FROM contratos_adeudos_diferidos
                WHERE empresa_id = :emp AND estatus = 'ACTIVO'
                """
            ),
            {"emp": contrato["empresa_id"]},
        )
    ).scalar()

    return simular_liquidacion_semanal(
        cajas_vendidas=Decimal(str(data.cajas_vendidas)),
        semana_cosecha=data.semana_cosecha,
        precio_fijo_caja=Decimal(str(contrato["precio_fijo_caja"])),
        semanas_gracia_planta_nueva=int(contrato["semanas_gracia_planta_nueva"]),
        deduccion_planta_por_caja=Decimal(str(contrato["deduccion_planta_por_caja"])),
        cajas_por_tarima_estandar=int(contrato["cajas_por_tarima_estandar"]),
        adeudo_historico_saldo_actual=Decimal(str(saldo_adeudo or 0)),
    )


@router.post("/contratos-comerciales/{contrato_id}/simular-empaque-liquidacion")
async def simular_empaque_y_liquidacion_contrato(
    contrato_id: str,
    data: SimularEmpaquePresentacionIn,
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    cid = _parse_uuid_or_404(contrato_id, "contrato_id")
    pid = _parse_uuid_or_404(data.presentacion_id, "presentacion_id")

    contrato = (
        await db.execute(
            text("SELECT * FROM contratos_comerciales_config WHERE id = CAST(:cid AS UUID)"),
            {"cid": cid},
        )
    ).mappings().first()
    if not contrato:
        raise HTTPException(status_code=404, detail="Contrato comercial no encontrado.")

    assert_scope(actor, "config_operativa.leer", empresa_id=contrato["empresa_id"], min_level=2)

    pres = (
        await db.execute(
            text("SELECT * FROM presentaciones_empaque_config WHERE id = CAST(:pid AS UUID)"),
            {"pid": pid},
        )
    ).mappings().first()
    if not pres:
        raise HTTPException(status_code=404, detail="Presentación de empaque no encontrada.")

    precio_kg = (
        Decimal(str(data.precio_por_kg))
        if data.precio_por_kg is not None
        else Decimal(str(contrato["precio_referencia_kg"] or 0))
    )

    return simular_empaque_y_liquidacion_presentacion(
        cajas_entregadas=data.cajas_entregadas,
        kg_netos_por_caja=Decimal(str(pres["kg_netos_por_caja"])),
        sobrepeso_deshidratacion_pct=Decimal(str(pres["sobrepeso_deshidratacion_pct"])),
        precio_por_kg=precio_kg,
        moneda_fruta=contrato["moneda"],
        estiba_max_cajas_tarima=pres["estiba_max_cajas_tarima"],
        tope_operativo_cajas_min=pres["tope_operativo_cajas_min"],
        tope_operativo_cajas_max=pres["tope_operativo_cajas_max"],
        preenfrio_facturado_aparte=bool(contrato["preenfrio_facturado_aparte"]),
        tarifa_preenfrio_por_caja=Decimal(str(contrato["tarifa_preenfrio_por_caja"])),
        moneda_preenfrio=contrato["moneda_preenfrio"],
        material_en_consignacion=bool(contrato["material_en_consignacion"]),
        retencion_material_por_caja=Decimal(str(contrato["retencion_material_por_caja"])),
        moneda_retencion_material=contrato["moneda_retencion_material"],
    )


@router.post("/trazabilidad/evaluar-etiqueta-folio")
async def evaluar_trazabilidad_etiqueta_y_dias_folio(
    data: EvaluarEtiquetaFolioIn,
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    cid = _parse_uuid_or_404(data.contrato_id, "contrato_id")
    contrato = (
        await db.execute(
            text("SELECT * FROM contratos_comerciales_config WHERE id = CAST(:cid AS UUID)"),
            {"cid": cid},
        )
    ).mappings().first()
    if not contrato:
        raise HTTPException(status_code=404, detail="Contrato comercial no encontrado.")

    assert_scope(actor, "config_operativa.leer", empresa_id=contrato["empresa_id"], min_level=2)

    try:
        res = evaluar_etiqueta_y_dias_folio(
            fecha_cosecha=data.fecha_cosecha,
            fecha_recepcion_cooler=data.fecha_recepcion_cooler,
            fecha_embarque=data.fecha_embarque,
            sector_codigo=data.sector_codigo,
            productor_codigo=data.productor_codigo,
            huerto_codigo=data.huerto_codigo,
            variedad_codigo=data.variedad_codigo,
            vida_anaquel_dias=int(contrato["vida_anaquel_dias"]),
            dias_transito_destino=int(contrato["dias_transito_destino"]),
            max_dias_folio_cosecha_a_cooler=int(contrato["max_dias_folio_cosecha_a_cooler"]),
            accion_exceso_dias_folio=contrato["accion_exceso_dias_folio"],
            semana_facturacion_offset=int(contrato["semana_facturacion_offset"]),
            semana_deposito_offset=int(contrato["semana_deposito_offset"]),
            dia_deposito=contrato["dia_deposito"],
            frecuencia_embarque_sugerida=list(contrato["frecuencia_embarque_sugerida"] or []),
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    return {
        "contrato_codigo": contrato["codigo_contrato"],
        "comprador_nombre": contrato["comprador_nombre"],
        "punto_entrega": contrato["punto_entrega"],
        **res,
    }


@router.post("/adeudos-diferidos/{adeudo_id}/amortizaciones", status_code=status.HTTP_201_CREATED)
async def registrar_amortizacion_adeudo_diferido(
    adeudo_id: str,
    data: RegistrarAmortizacionAdeudoIn,
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.escribir", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    aid = _parse_uuid_or_404(adeudo_id, "adeudo_id")
    adeudo = (
        await db.execute(
            text("SELECT * FROM contratos_adeudos_diferidos WHERE id = CAST(:aid AS UUID) FOR UPDATE"),
            {"aid": aid},
        )
    ).mappings().first()
    if not adeudo:
        raise HTTPException(status_code=404, detail="Partida de adeudo diferido no encontrada.")

    assert_scope(actor, "config_operativa.escribir", empresa_id=adeudo["empresa_id"], min_level=3)

    saldo_ant = Decimal(str(adeudo["saldo_pendiente"])).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    monto_am = Decimal(str(data.monto_amortizacion)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if monto_am > saldo_ant:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code": "AMORTIZACION_EXCEDE_SALDO",
                "message": f"La amortización ({monto_am}) excede el saldo pendiente ({saldo_ant}).",
            },
        )

    nuevo_amortizado = (Decimal(str(adeudo["monto_amortizado"])) + monto_am).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    saldo_nuevo = (saldo_ant - monto_am).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    nuevo_estatus = "LIQUIDADO" if saldo_nuevo == Decimal("0.00") else "ACTIVO"

    amort_row = (
        await db.execute(
            text(
                """
                INSERT INTO contratos_adeudos_amortizaciones (
                    adeudo_id, fecha_aplicacion, monto_amortizacion,
                    saldo_anterior, saldo_nuevo, referencia_pago,
                    origen_pago, observaciones, registrado_por_usuario_id
                ) VALUES (
                    CAST(:aid AS UUID), :fap, :mam,
                    :sant, :snue, :ref,
                    :orig, :obs, CAST(:uid AS UUID)
                )
                RETURNING
                    id::text, adeudo_id::text, fecha_aplicacion::text,
                    monto_amortizacion::float AS monto_amortizacion,
                    saldo_anterior::float AS saldo_anterior,
                    saldo_nuevo::float AS saldo_nuevo,
                    referencia_pago, origen_pago, observaciones, creado_en::text
                """
            ),
            {
                "aid": aid,
                "fap": data.fecha_aplicacion,
                "mam": monto_am,
                "sant": saldo_ant,
                "snue": saldo_nuevo,
                "ref": data.referencia_pago.strip(),
                "orig": data.origen_pago,
                "obs": data.observaciones,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()

    adeudo_upd = (
        await db.execute(
            text(
                """
                UPDATE contratos_adeudos_diferidos
                   SET monto_amortizado = :nam,
                       saldo_pendiente = :snue,
                       estatus = :est,
                       actualizado_en = NOW()
                 WHERE id = CAST(:aid AS UUID)
                RETURNING
                    id::text, codigo_partida, acreedor_nombre, moneda,
                    monto_original::float AS monto_original,
                    monto_amortizado::float AS monto_amortizado,
                    saldo_pendiente::float AS saldo_pendiente,
                    independiente_retencion_planta, estatus
                """
            ),
            {"aid": aid, "nam": nuevo_amortizado, "snue": saldo_nuevo, "est": nuevo_estatus},
        )
    ).mappings().first()

    out = {"amortizacion": dict(amort_row), "adeudo_actualizado": dict(adeudo_upd)}
    await registrar_auditoria(
        db,
        actor,
        modulo="config_operativa",
        accion="AMORTIZAR_ADEUDO_DIFERIDO",
        tipo_entidad="contratos_adeudos_diferidos",
        id_entidad=aid,
        empresa_id=adeudo["empresa_id"],
        datos_antes={"saldo_pendiente": float(saldo_ant), "estatus": adeudo["estatus"]},
        datos_despues=out["adeudo_actualizado"],
    )
    await db.commit()
    return out


@router.post("/contratos-comerciales/{contrato_id}/conciliar-material-consignado", status_code=status.HTTP_201_CREATED)
async def conciliar_material_consignado_cierre(
    contrato_id: str,
    data: ConciliarMaterialConsignadoIn,
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.escribir", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    """
    Conciliacion de cierre de temporada para material en consignacion (tarimas CHEP,
    carton, clamshells): compara retencion acumulada ($1.00 MXN/caja) contra
    diferencias/mermas reales de material para facturar unicamente diferencias reales.
    """
    cid = _parse_uuid_or_404(contrato_id, "contrato_id")
    contrato = (
        await db.execute(
            text("SELECT * FROM contratos_comerciales_config WHERE id = CAST(:cid AS UUID)"),
            {"cid": cid},
        )
    ).mappings().first()
    if not contrato:
        raise HTTPException(status_code=404, detail="Contrato comercial no encontrado.")

    assert_scope(actor, "config_operativa.escribir", empresa_id=contrato["empresa_id"], min_level=3)

    ret_por_caja = Decimal(str(contrato["retencion_material_por_caja"] or 0))
    ret_acum = (Decimal(data.cajas_liquidadas_temporada) * ret_por_caja).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    val_dif = Decimal(str(data.valor_diferencias_reales)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    saldo_neto = (ret_acum - val_dif).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    row = (
        await db.execute(
            text(
                """
                INSERT INTO contratos_material_consignado_conciliacion (
                    empresa_id, contrato_id, temporada, fecha_corte,
                    cajas_liquidadas_temporada, retencion_por_caja_aplicada,
                    retencion_acumulada_total, tarimas_diferencia,
                    carton_diferencia, clamshells_diferencia,
                    valor_diferencias_reales, saldo_neto_cierre, moneda,
                    observaciones, creado_por_usuario_id
                ) VALUES (
                    :emp, CAST(:cid AS UUID), :temp, :fcorte,
                    :cajas, :retc, :retac, :tdif, :cdif, :cldif,
                    :vdif, :sneto, :mon, :obs, CAST(:uid AS UUID)
                )
                RETURNING
                    id::text, empresa_id, contrato_id::text, temporada, fecha_corte::text,
                    cajas_liquidadas_temporada,
                    retencion_por_caja_aplicada::float AS retencion_por_caja_aplicada,
                    retencion_acumulada_total::float AS retencion_acumulada_total,
                    tarimas_diferencia, carton_diferencia, clamshells_diferencia,
                    valor_diferencias_reales::float AS valor_diferencias_reales,
                    saldo_neto_cierre::float AS saldo_neto_cierre, moneda, observaciones
                """
            ),
            {
                "emp": contrato["empresa_id"],
                "cid": cid,
                "temp": contrato["temporada"],
                "fcorte": data.fecha_corte,
                "cajas": data.cajas_liquidadas_temporada,
                "retc": ret_por_caja,
                "retac": ret_acum,
                "tdif": data.tarimas_diferencia,
                "cdif": data.carton_diferencia,
                "cldif": data.clamshells_diferencia,
                "vdif": val_dif,
                "sneto": saldo_neto,
                "mon": contrato["moneda_retencion_material"],
                "obs": data.observaciones,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = dict(row)

    await registrar_auditoria(
        db,
        actor,
        modulo="config_operativa",
        accion="CONCILIAR_MATERIAL_CONSIGNADO",
        tipo_entidad="contratos_material_consignado_conciliacion",
        id_entidad=created["id"],
        empresa_id=contrato["empresa_id"],
        datos_despues=created,
    )
    await db.commit()
    return created
