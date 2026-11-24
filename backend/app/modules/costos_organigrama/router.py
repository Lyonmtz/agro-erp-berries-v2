"""
Router FastAPI — Organigrama con Costos en Vivo + Estado de Costos 17 Capítulos y Sensibilidad:
  - GET  /api/v1/costos-org/organigrama
  - POST /api/v1/costos-org/organigrama/nodo
  - PUT  /api/v1/costos-org/organigrama/nodo/{nodo_id}
  - GET  /api/v1/costos-org/ciclos
  - GET  /api/v1/costos-org/ciclos/{ciclo_id}
  - PUT  /api/v1/costos-org/ciclos/{ciclo_id}/cabecera
  - PUT  /api/v1/costos-org/ciclos/{ciclo_id}/capitulos/{cap_id}
  - POST /api/v1/costos-org/ciclos/{ciclo_id}/simular-sensibilidad
"""

import csv
from datetime import date, datetime
import io
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.database import get_db
from app.core.security import AuthenticatedActor, require_permission
from app.modules.costos_organigrama.seeds import CICLOS_SEED, ORG_NODOS_SEED

router = APIRouter(
    prefix="/api/v1/costos-org",
    tags=["Organigrama con Costos y Estado de Costos 17 Capítulos"],
)


class OrganigramaNodoIn(BaseModel):
    codigo: str = Field(..., min_length=2, max_length=40)
    empresa_clave: str = Field("NFA", min_length=2, max_length=20)
    departamento: str = Field(..., min_length=2, max_length=60)
    puesto_nombre: str = Field(..., min_length=3, max_length=140)
    nivel_jerarquico: int = Field(3, ge=1, le=5)
    parent_id: Optional[int] = None
    circuito_pago: str = Field("IMSS_MERQRY", pattern="^(IMSS_MERQRY|ESPECIAL_CONTABILIDAD)$")
    plazas_autorizadas: int = Field(1, ge=0, le=5000)
    plazas_ocupadas: int = Field(0, ge=0, le=5000)
    salario_diario_base: float = Field(..., gt=0)
    factor_carga_social: Optional[float] = Field(None, ge=1.0, le=2.5)
    capitulo_costo_nomina: str = Field(
        "LABORES_CULTURALES",
        pattern="^(LABORES_CULTURALES|MO_COSECHA|PERSONAL_ADMIN)$",
    )
    notas: Optional[str] = None


class CicloCabeceraUpdateIn(BaseModel):
    plantas_totales: Optional[int] = Field(None, ge=0)
    cajas_exportacion: Optional[float] = Field(None, ge=0)
    cajas_nacional: Optional[float] = Field(None, ge=0)
    ingresos_exportacion_mxn: Optional[float] = Field(None, ge=0)
    ingresos_nacional_neto_mxn: Optional[float] = Field(None, ge=0)
    tipo_cambio_usd: Optional[float] = Field(None, gt=0)
    apoyo_bio_pct: Optional[float] = Field(None, ge=0, le=50)
    notas: Optional[str] = None


class CapituloUpdateIn(BaseModel):
    monto_merqry_mxn: float = Field(..., ge=0)
    monto_erp_efectivo_mxn: float = Field(..., ge=0)
    monto_ajuste_manual_mxn: float = Field(0.0)
    cuentas_merqry: Optional[str] = None
    estatus_mapeo_merqry: Optional[str] = Field(
        None, pattern="^(MAPEADO|POR_CONFIRMAR_REPORTE|SOLO_ERP)$"
    )
    reporte_merqry_requerido: Optional[str] = None
    observaciones: Optional[str] = None


class SimularSensibilidadIn(BaseModel):
    tipo_cambio_usd: float = Field(18.0, gt=0)
    precio_1_usd: float = Field(19.0, gt=0)
    precio_2_usd: float = Field(20.5, gt=0)
    apoyo_bio_pct: float = Field(13.0, ge=0, le=40)
    escenarios_cajas: List[Dict[str, Any]] = Field(
        default_factory=lambda: [
            {"nombre": "Escenario 1 (LC 1.2 + PC 0.60)", "factor_volumen": 1.256},
            {"nombre": "Escenario 2 (LC 1.3 + PC 0.65)", "factor_volumen": 1.361},
            {"nombre": "Escenario 3 (LC 1.4 + PC 0.70)", "factor_volumen": 1.465},
        ]
    )


async def _ensure_seeded(db: AsyncSession) -> None:
    """Siembra idempotente del Organigrama con Costos y los 3 Ciclos de 17 capítulos."""
    # 1. Organigrama
    cnt_org = (await db.execute(text("SELECT COUNT(*) FROM rh_organigrama_nodos"))).scalar() or 0
    if cnt_org == 0:
        code_to_id: Dict[str, int] = {}
        for n in ORG_NODOS_SEED:
            pid = code_to_id.get(n["parent_codigo"]) if n["parent_codigo"] else None
            row = (
                await db.execute(
                    text(
                        """
                        INSERT INTO rh_organigrama_nodos (
                            codigo, empresa_clave, departamento, puesto_nombre, nivel_jerarquico,
                            parent_id, circuito_pago, plazas_autorizadas, plazas_ocupadas,
                            salario_diario_base, factor_carga_social, capitulo_costo_nomina, notas
                        ) VALUES (
                            :cod, :emp, :dep, :pue, :niv,
                            :pid, :cir, :paut, :poc,
                            :sal, :fac, :cap, :not
                        )
                        ON CONFLICT (codigo) DO UPDATE SET puesto_nombre = EXCLUDED.puesto_nombre
                        RETURNING id
                        """
                    ),
                    {
                        "cod": n["codigo"],
                        "emp": n["empresa_clave"],
                        "dep": n["departamento"],
                        "pue": n["puesto_nombre"],
                        "niv": n["nivel_jerarquico"],
                        "pid": pid,
                        "cir": n["circuito_pago"],
                        "paut": n["plazas_autorizadas"],
                        "poc": n["plazas_ocupadas"],
                        "sal": n["salario_diario_base"],
                        "fac": n["factor_carga_social"],
                        "cap": n["capitulo_costo_nomina"],
                        "not": n["notas"],
                    },
                )
            ).mappings().first()
            if row:
                code_to_id[n["codigo"]] = row["id"]

    # 2. Ciclos y 17 capítulos
    cnt_cic = (await db.execute(text("SELECT COUNT(*) FROM fin_costos_ciclo_cabecera"))).scalar() or 0
    if cnt_cic == 0:
        for c in CICLOS_SEED:
            crow = (
                await db.execute(
                    text(
                        """
                        INSERT INTO fin_costos_ciclo_cabecera (
                            codigo_ciclo, cultivo_codigo, empresa_clave, nombre_ciclo,
                            fecha_inicio, fecha_fin, plantas_totales,
                            cajas_exportacion, cajas_nacional,
                            ingresos_exportacion_mxn, ingresos_nacional_neto_mxn,
                            tipo_cambio_usd, notas
                        ) VALUES (
                            :cod, :cul, :emp, :nom,
                            :fini, :ffin, :pl,
                            :cexp, :cnac,
                            :iexp, :inac,
                            :tc, :not
                        )
                        ON CONFLICT (codigo_ciclo) DO UPDATE SET nombre_ciclo = EXCLUDED.nombre_ciclo
                        RETURNING id
                        """
                    ),
                    {
                        "cod": c["codigo_ciclo"],
                        "cul": c["cultivo_codigo"],
                        "emp": c["empresa_clave"],
                        "nom": c["nombre_ciclo"],
                        "fini": c["fecha_inicio"],
                        "ffin": c["fecha_fin"],
                        "pl": c["plantas_totales"],
                        "cexp": c["cajas_exportacion"],
                        "cnac": c["cajas_nacional"],
                        "iexp": c["ingresos_exportacion_mxn"],
                        "inac": c["ingresos_nacional_neto_mxn"],
                        "tc": c["tipo_cambio_usd"],
                        "not": c["notas"],
                    },
                )
            ).mappings().first()
            cid = crow["id"]
            for cap in c["capitulos"]:
                await db.execute(
                    text(
                        """
                        INSERT INTO fin_costos_ciclo_capitulos (
                            ciclo_id, orden, codigo_capitulo, nombre_capitulo, fuente_datos,
                            cuentas_merqry, monto_merqry_mxn, monto_erp_efectivo_mxn,
                            monto_ajuste_manual_mxn, estatus_mapeo_merqry,
                            reporte_merqry_requerido, observaciones
                        ) VALUES (
                            :cid, :ord, :cod, :nom, :fue,
                            :cta, :mmer, :merp,
                            :maju, :est,
                            :rep, :obs
                        )
                        ON CONFLICT (ciclo_id, codigo_capitulo) DO NOTHING
                        """
                    ),
                    {
                        "cid": cid,
                        "ord": cap["orden"],
                        "cod": cap["codigo_capitulo"],
                        "nom": cap["nombre_capitulo"],
                        "fue": cap["fuente_datos"],
                        "cta": cap["cuentas_merqry"],
                        "mmer": cap["monto_merqry_mxn"],
                        "merp": cap["monto_erp_efectivo_mxn"],
                        "maju": cap["monto_ajuste_manual_mxn"],
                        "est": cap["estatus_mapeo_merqry"],
                        "rep": cap["reporte_merqry_requerido"],
                        "obs": cap["observaciones"],
                    },
                )
    await db.commit()


# ============================================================================
# 1. ORGANIGRAMA CON COSTOS EN VIVO
# ============================================================================


@router.get("/organigrama")
async def obtener_organigrama_con_costos(
    empresa_clave: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_seeded(db)
    clauses = ["activo = TRUE"]
    params: Dict[str, Any] = {}
    if empresa_clave:
        clauses.append("empresa_clave = :emp")
        params["emp"] = empresa_clave.strip().upper()

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT id, codigo, empresa_clave, departamento, puesto_nombre, nivel_jerarquico,
                       parent_id, circuito_pago, plazas_autorizadas, plazas_ocupadas,
                       salario_diario_base::float, factor_carga_social::float,
                       capitulo_costo_nomina, notas
                FROM rh_organigrama_nodos
                WHERE {' AND '.join(clauses)}
                ORDER BY nivel_jerarquico, departamento, id
                """
            ),
            params,
        )
    ]

    # Calcular costo directo por nodo (semanal = 7d, mensual = 30.4d, anual = 365d)
    nodes_by_id: Dict[int, Dict[str, Any]] = {}
    children_map: Dict[int, List[int]] = {}
    for r in rows:
        diario_total = r["plazas_autorizadas"] * r["salario_diario_base"] * r["factor_carga_social"]
        r["costo_semanal_directo_mxn"] = round(diario_total * 7.0, 2)
        r["costo_mensual_directo_mxn"] = round(diario_total * 30.4, 2)
        r["costo_anual_directo_mxn"] = round(diario_total * 365.0, 2)
        nodes_by_id[r["id"]] = r
        if r["parent_id"] is not None:
            children_map.setdefault(r["parent_id"], []).append(r["id"])

    # Roll-up recursivo de costo acumulado de toda la rama (sub-árbol)
    memo: Dict[int, Dict[str, float]] = {}

    def calc_rollup(nid: int) -> Dict[str, float]:
        if nid in memo:
            return memo[nid]
        node = nodes_by_id[nid]
        pl_aut = float(node["plazas_autorizadas"])
        pl_oc = float(node["plazas_ocupadas"])
        sem = float(node["costo_semanal_directo_mxn"])
        men = float(node["costo_mensual_directo_mxn"])
        anu = float(node["costo_anual_directo_mxn"])
        for cid in children_map.get(nid, []):
            sub = calc_rollup(cid)
            pl_aut += sub["plazas_rama"]
            pl_oc += sub["ocupadas_rama"]
            sem += sub["semanal_rama"]
            men += sub["mensual_rama"]
            anu += sub["anual_rama"]
        res = {
            "plazas_rama": int(pl_aut),
            "ocupadas_rama": int(pl_oc),
            "semanal_rama": round(sem, 2),
            "mensual_rama": round(men, 2),
            "anual_rama": round(anu, 2),
        }
        memo[nid] = res
        return res

    tot_imss_sem = 0.0
    tot_efec_sem = 0.0
    por_capitulo: Dict[str, Dict[str, Any]] = {}

    for r in rows:
        roll = calc_rollup(r["id"])
        r["plazas_acumuladas_rama"] = roll["plazas_rama"]
        r["ocupadas_acumuladas_rama"] = roll["ocupadas_rama"]
        r["costo_semanal_rama_mxn"] = roll["semanal_rama"]
        r["costo_mensual_rama_mxn"] = roll["mensual_rama"]
        r["costo_anual_rama_mxn"] = roll["anual_rama"]

        if r["circuito_pago"] == "IMSS_MERQRY":
            tot_imss_sem += r["costo_semanal_directo_mxn"]
        else:
            tot_efec_sem += r["costo_semanal_directo_mxn"]

        cap = r["capitulo_costo_nomina"]
        if cap not in por_capitulo:
            por_capitulo[cap] = {
                "capitulo": cap,
                "plazas_autorizadas": 0,
                "costo_semanal_mxn": 0.0,
                "costo_mensual_mxn": 0.0,
            }
        por_capitulo[cap]["plazas_autorizadas"] += r["plazas_autorizadas"]
        por_capitulo[cap]["costo_semanal_mxn"] = round(
            por_capitulo[cap]["costo_semanal_mxn"] + r["costo_semanal_directo_mxn"], 2
        )
        por_capitulo[cap]["costo_mensual_mxn"] = round(
            por_capitulo[cap]["costo_mensual_mxn"] + r["costo_mensual_directo_mxn"], 2
        )

    tot_sem = round(tot_imss_sem + tot_efec_sem, 2)
    return {
        "resumen": {
            "total_nodos": len(rows),
            "total_plazas_autorizadas": sum(r["plazas_autorizadas"] for r in rows),
            "total_plazas_ocupadas": sum(r["plazas_ocupadas"] for r in rows),
            "costo_semanal_imss_mxn": round(tot_imss_sem, 2),
            "costo_semanal_efectivo_mxn": round(tot_efec_sem, 2),
            "costo_semanal_total_mxn": tot_sem,
            "costo_mensual_total_mxn": round(sum(r["costo_mensual_directo_mxn"] for r in rows), 2),
            "costo_anual_total_mxn": round(sum(r["costo_anual_directo_mxn"] for r in rows), 2),
        },
        "por_capitulo_nomina": list(por_capitulo.values()),
        "nodos": rows,
    }


@router.post("/organigrama/nodo", status_code=status.HTTP_201_CREATED)
async def crear_nodo_organigrama(
    data: OrganigramaNodoIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_seeded(db)
    factor = (
        data.factor_carga_social
        if data.factor_carga_social is not None
        else (1.31 if data.circuito_pago == "IMSS_MERQRY" else 1.07)
    )
    row = (
        await db.execute(
            text(
                """
                INSERT INTO rh_organigrama_nodos (
                    codigo, empresa_clave, departamento, puesto_nombre, nivel_jerarquico,
                    parent_id, circuito_pago, plazas_autorizadas, plazas_ocupadas,
                    salario_diario_base, factor_carga_social, capitulo_costo_nomina, notas
                ) VALUES (
                    :cod, :emp, :dep, :pue, :niv,
                    :pid, :cir, :paut, :poc,
                    :sal, :fac, :cap, :not
                )
                RETURNING id, codigo, puesto_nombre, plazas_autorizadas, salario_diario_base::float, factor_carga_social::float
                """
            ),
            {
                "cod": data.codigo.strip().upper(),
                "emp": data.empresa_clave.strip().upper(),
                "dep": data.departamento.strip().upper(),
                "pue": data.puesto_nombre.strip(),
                "niv": data.nivel_jerarquico,
                "pid": data.parent_id,
                "cir": data.circuito_pago,
                "paut": data.plazas_autorizadas,
                "poc": data.plazas_ocupadas,
                "sal": data.salario_diario_base,
                "fac": factor,
                "cap": data.capitulo_costo_nomina,
                "not": data.notas,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="costos_organigrama", accion="CREAR_NODO_ORGANIGRAMA",
        tipo_entidad="rh_organigrama_nodos", id_entidad=str(created["id"]), datos_despues=created,
    )
    await db.commit()
    return created


@router.put("/organigrama/nodo/{nodo_id}")
async def actualizar_nodo_organigrama(
    nodo_id: int,
    data: OrganigramaNodoIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_seeded(db)
    factor = (
        data.factor_carga_social
        if data.factor_carga_social is not None
        else (1.31 if data.circuito_pago == "IMSS_MERQRY" else 1.07)
    )
    row = (
        await db.execute(
            text(
                """
                UPDATE rh_organigrama_nodos
                   SET departamento = :dep,
                       puesto_nombre = :pue,
                       nivel_jerarquico = :niv,
                       parent_id = :pid,
                       circuito_pago = :cir,
                       plazas_autorizadas = :paut,
                       plazas_ocupadas = :poc,
                       salario_diario_base = :sal,
                       factor_carga_social = :fac,
                       capitulo_costo_nomina = :cap,
                       notas = :not,
                       actualizado_en = NOW()
                 WHERE id = :nid
                RETURNING id, codigo, puesto_nombre, plazas_autorizadas, salario_diario_base::float, factor_carga_social::float
                """
            ),
            {
                "nid": nodo_id,
                "dep": data.departamento.strip().upper(),
                "pue": data.puesto_nombre.strip(),
                "niv": data.nivel_jerarquico,
                "pid": data.parent_id,
                "cir": data.circuito_pago,
                "paut": data.plazas_autorizadas,
                "poc": data.plazas_ocupadas,
                "sal": data.salario_diario_base,
                "fac": factor,
                "cap": data.capitulo_costo_nomina,
                "not": data.notas,
            },
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Nodo de organigrama no encontrado.")
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="costos_organigrama", accion="ACTUALIZAR_NODO_ORGANIGRAMA",
        tipo_entidad="rh_organigrama_nodos", id_entidad=str(nodo_id), datos_despues=updated,
    )
    await db.commit()
    return updated


# ============================================================================
# 2. ESTADO DE COSTOS 17 CAPÍTULOS, UTILIDAD REAL, SENSIBILIDAD Y MAPEO MERQRY
# ============================================================================


def _calcular_sensibilidad(
    cajas_totales: float,
    costo_total_mxn: float,
    nomina_total_mxn: float,
    tc: float,
    precio_1_usd: float,
    precio_2_usd: float,
    apoyo_bio_pct: float,
    escenarios_in: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    base_cajas = cajas_totales if cajas_totales > 0 else 100000.0
    base_costo = costo_total_mxn if costo_total_mxn > 0 else 1.0
    out = []
    for esc in escenarios_in:
        f_vol = float(esc.get("factor_volumen", 1.0))
        cajas_e = round(base_cajas * f_vol, 2)
        # Costo escala 45% variable (cosecha, empaque, cámara fría, fletes) + 55% fijo/semifijo
        costo_e = round(base_costo * (0.55 + 0.45 * f_vol), 2)
        costo_usd_caja = round((costo_e / tc) / cajas_e, 2) if cajas_e > 0 else 0.0
        ing_p1_mxn = round(cajas_e * precio_1_usd * tc, 2)
        ing_p2_mxn = round(cajas_e * precio_2_usd * tc, 2)
        util_p1 = round(ing_p1_mxn - costo_e, 2)
        margen_p1 = round((util_p1 / ing_p1_mxn) * 100.0, 2) if ing_p1_mxn > 0 else 0.0
        margen_p2 = round(((ing_p2_mxn - costo_e) / ing_p2_mxn) * 100.0, 2) if ing_p2_mxn > 0 else 0.0

        # Precio USD/caja para lograr 15%, 20% y 25% de margen sobre ventas: Costo_USD / (1 - margen)
        p_15 = round(costo_usd_caja / 0.85, 2)
        p_20 = round(costo_usd_caja / 0.80, 2)
        p_25 = round(costo_usd_caja / 0.75, 2)

        # Sensibilidad si Apoyo BIO = apoyo_bio_pct% de la nómina proyectada
        bio_delta = round((nomina_total_mxn * (0.55 + 0.45 * f_vol)) * (apoyo_bio_pct / 100.0) * 0.25, 2)
        costo_con_bio = round(costo_e + bio_delta, 2)
        p_20_bio = round(((costo_con_bio / tc) / cajas_e) / 0.80, 2) if cajas_e > 0 else 0.0

        out.append(
            {
                "nombre": esc.get("nombre", f"Escenario {f_vol}x"),
                "cajas_proyectadas": cajas_e,
                "costo_total_mxn": costo_e,
                "costo_usd_caja": costo_usd_caja,
                "utilidad_precio_1_mxn": util_p1,
                "margen_precio_1_pct": margen_p1,
                "margen_precio_2_pct": margen_p2,
                "precio_objetivo_15_usd": p_15,
                "precio_objetivo_20_usd": p_20,
                "precio_objetivo_25_usd": p_25,
                "precio_objetivo_20_con_bio_usd": p_20_bio,
            }
        )
    return out


@router.get("/ciclos")
async def listar_ciclos_costos(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_seeded(db)
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    c.id, c.codigo_ciclo, c.cultivo_codigo, c.empresa_clave, c.nombre_ciclo,
                    c.fecha_inicio::text, c.fecha_fin::text, c.plantas_totales,
                    c.cajas_exportacion::float, c.cajas_nacional::float,
                    c.ingresos_exportacion_mxn::float, c.ingresos_nacional_neto_mxn::float,
                    c.tipo_cambio_usd::float,
                    COALESCE(SUM(k.monto_merqry_mxn + k.monto_erp_efectivo_mxn + k.monto_ajuste_manual_mxn), 0)::float AS costo_total_mxn,
                    COUNT(k.id) FILTER (WHERE k.estatus_mapeo_merqry = 'MAPEADO') AS capitulos_mapeados,
                    COUNT(k.id) FILTER (WHERE k.estatus_mapeo_merqry = 'POR_CONFIRMAR_REPORTE') AS capitulos_por_confirmar,
                    COUNT(k.id) FILTER (WHERE k.estatus_mapeo_merqry = 'SOLO_ERP') AS capitulos_solo_erp
                FROM fin_costos_ciclo_cabecera c
                LEFT JOIN fin_costos_ciclo_capitulos k ON k.ciclo_id = c.id
                GROUP BY c.id
                ORDER BY c.id
                """
            )
        )
    ]
    for r in rows:
        ing_tot = round(r["ingresos_exportacion_mxn"] + r["ingresos_nacional_neto_mxn"], 2)
        cajas_tot = round(r["cajas_exportacion"] + r["cajas_nacional"], 2)
        util = round(ing_tot - r["costo_total_mxn"], 2)
        r["cajas_totales"] = cajas_tot
        r["ingresos_totales_mxn"] = ing_tot
        r["utilidad_neta_mxn"] = util
        r["margen_pct"] = round((util / ing_tot) * 100.0, 2) if ing_tot > 0 else 0.0
        r["costo_por_caja_mxn"] = round(r["costo_total_mxn"] / cajas_tot, 2) if cajas_tot > 0 else 0.0
    return {"count": len(rows), "ciclos": rows}


@router.get("/ciclos/{ciclo_id}")
async def obtener_detalle_ciclo_17_capitulos(
    ciclo_id: int,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_seeded(db)
    cab = (
        await db.execute(
            text(
                """
                SELECT id, codigo_ciclo, cultivo_codigo, empresa_clave, nombre_ciclo,
                       fecha_inicio::text, fecha_fin::text, plantas_totales,
                       cajas_exportacion::float, cajas_nacional::float,
                       ingresos_exportacion_mxn::float, ingresos_nacional_neto_mxn::float,
                       tipo_cambio_usd::float, factor_imss::float, factor_efectivo::float,
                       apoyo_bio_pct::float, tarifa_comida_mxn::float, tarifa_lunch_mxn::float,
                       tarifa_camara_fria_usd::float, costo_agua_litro_mxn::float, notas
                FROM fin_costos_ciclo_cabecera
                WHERE id = :cid
                """
            ),
            {"cid": ciclo_id},
        )
    ).mappings().first()
    if not cab:
        raise HTTPException(status_code=404, detail="Ciclo de costos no encontrado.")
    cab_d = dict(cab)

    caps = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id, orden, codigo_capitulo, nombre_capitulo, fuente_datos,
                       cuentas_merqry, monto_merqry_mxn::float, monto_erp_efectivo_mxn::float,
                       monto_ajuste_manual_mxn::float, estatus_mapeo_merqry,
                       reporte_merqry_requerido, observaciones
                FROM fin_costos_ciclo_capitulos
                WHERE ciclo_id = :cid
                ORDER BY orden
                """
            ),
            {"cid": ciclo_id},
        )
    ]

    cajas_tot = round(cab_d["cajas_exportacion"] + cab_d["cajas_nacional"], 2)
    ing_tot = round(cab_d["ingresos_exportacion_mxn"] + cab_d["ingresos_nacional_neto_mxn"], 2)
    costo_tot = 0.0
    tot_merqry = 0.0
    tot_erp_efec = 0.0
    nomina_tot = 0.0

    for k in caps:
        k_tot = round(k["monto_merqry_mxn"] + k["monto_erp_efectivo_mxn"] + k["monto_ajuste_manual_mxn"], 2)
        k["costo_total_mxn"] = k_tot
        costo_tot += k_tot
        tot_merqry += k["monto_merqry_mxn"]
        tot_erp_efec += k["monto_erp_efectivo_mxn"]
        if k["codigo_capitulo"] in {"MO_COSECHA", "LABORES_CULTURALES", "PERSONAL_ADMIN"}:
            nomina_tot += k_tot

    costo_tot = round(costo_tot, 2)
    for k in caps:
        k["costo_por_caja_mxn"] = round(k["costo_total_mxn"] / cajas_tot, 2) if cajas_tot > 0 else 0.0
        k["participacion_pct"] = round((k["costo_total_mxn"] / costo_tot) * 100.0, 2) if costo_tot > 0 else 0.0

    util = round(ing_tot - costo_tot, 2)
    tc = cab_d["tipo_cambio_usd"] or 18.0
    sensibilidad = _calcular_sensibilidad(
        cajas_totales=cajas_tot,
        costo_total_mxn=costo_tot,
        nomina_total_mxn=nomina_tot,
        tc=tc,
        precio_1_usd=19.0,
        precio_2_usd=20.5,
        apoyo_bio_pct=cab_d["apoyo_bio_pct"],
        escenarios_in=[
            {"nombre": "Escenario 1 (LC 1.2 + PC 0.60)", "factor_volumen": 1.256},
            {"nombre": "Escenario 2 (LC 1.3 + PC 0.65)", "factor_volumen": 1.361},
            {"nombre": "Escenario 3 (LC 1.4 + PC 0.70)", "factor_volumen": 1.465},
        ],
    )

    checklist_merqry = [
        {
            "orden": k["orden"],
            "capitulo": k["nombre_capitulo"],
            "estatus": k["estatus_mapeo_merqry"],
            "cuentas_merqry": k["cuentas_merqry"],
            "reporte_requerido": k["reporte_merqry_requerido"],
        }
        for k in caps
        if k["estatus_mapeo_merqry"] == "POR_CONFIRMAR_REPORTE"
    ]

    return {
        "cabecera": cab_d,
        "resumen": {
            "cajas_totales": cajas_tot,
            "ingresos_totales_mxn": ing_tot,
            "precio_promedio_caja_mxn": round(ing_tot / cajas_tot, 2) if cajas_tot > 0 else 0.0,
            "costo_total_mxn": costo_tot,
            "costo_merqry_mxn": round(tot_merqry, 2),
            "costo_erp_efectivo_mxn": round(tot_erp_efec, 2),
            "costo_por_caja_mxn": round(costo_tot / cajas_tot, 2) if cajas_tot > 0 else 0.0,
            "costo_por_caja_usd": round((costo_tot / tc) / cajas_tot, 2) if cajas_tot > 0 else 0.0,
            "utilidad_neta_mxn": util,
            "utilidad_por_caja_mxn": round(util / cajas_tot, 2) if cajas_tot > 0 else 0.0,
            "margen_utilidad_pct": round((util / ing_tot) * 100.0, 2) if ing_tot > 0 else 0.0,
        },
        "capitulos": caps,
        "sensibilidad": sensibilidad,
        "checklist_merqry_pendiente": checklist_merqry,
    }


@router.put("/ciclos/{ciclo_id}/cabecera")
async def actualizar_cabecera_ciclo(
    ciclo_id: int,
    data: CicloCabeceraUpdateIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_seeded(db)
    row = (
        await db.execute(
            text(
                """
                UPDATE fin_costos_ciclo_cabecera
                   SET plantas_totales = COALESCE(:pl, plantas_totales),
                       cajas_exportacion = COALESCE(:cexp, cajas_exportacion),
                       cajas_nacional = COALESCE(:cnac, cajas_nacional),
                       ingresos_exportacion_mxn = COALESCE(:iexp, ingresos_exportacion_mxn),
                       ingresos_nacional_neto_mxn = COALESCE(:inac, ingresos_nacional_neto_mxn),
                       tipo_cambio_usd = COALESCE(:tc, tipo_cambio_usd),
                       apoyo_bio_pct = COALESCE(:bio, apoyo_bio_pct),
                       notas = COALESCE(:not, notas),
                       actualizado_en = NOW()
                 WHERE id = :cid
                RETURNING id, codigo_ciclo, cajas_exportacion::float, cajas_nacional::float,
                          ingresos_exportacion_mxn::float, ingresos_nacional_neto_mxn::float
                """
            ),
            {
                "cid": ciclo_id,
                "pl": data.plantas_totales,
                "cexp": data.cajas_exportacion,
                "cnac": data.cajas_nacional,
                "iexp": data.ingresos_exportacion_mxn,
                "inac": data.ingresos_nacional_neto_mxn,
                "tc": data.tipo_cambio_usd,
                "bio": data.apoyo_bio_pct,
                "not": data.notas,
            },
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Ciclo no encontrado.")
    await registrar_auditoria(
        db, actor, modulo="costos_organigrama", accion="ACTUALIZAR_CABECERA_COSTOS_CICLO",
        tipo_entidad="fin_costos_ciclo_cabecera", id_entidad=str(ciclo_id), datos_despues=dict(row),
    )
    await db.commit()
    return dict(row)


@router.put("/ciclos/{ciclo_id}/capitulos/{cap_id}")
async def actualizar_capitulo_costo(
    ciclo_id: int,
    cap_id: int,
    data: CapituloUpdateIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_seeded(db)
    row = (
        await db.execute(
            text(
                """
                UPDATE fin_costos_ciclo_capitulos
                   SET monto_merqry_mxn = :mmer,
                       monto_erp_efectivo_mxn = :merp,
                       monto_ajuste_manual_mxn = :maju,
                       cuentas_merqry = COALESCE(:cta, cuentas_merqry),
                       estatus_mapeo_merqry = COALESCE(:est, estatus_mapeo_merqry),
                       reporte_merqry_requerido = COALESCE(:rep, reporte_merqry_requerido),
                       observaciones = COALESCE(:obs, observaciones),
                       actualizado_en = NOW()
                 WHERE id = :kid AND ciclo_id = :cid
                RETURNING id, codigo_capitulo, nombre_capitulo,
                          monto_merqry_mxn::float, monto_erp_efectivo_mxn::float,
                          monto_ajuste_manual_mxn::float, estatus_mapeo_merqry
                """
            ),
            {
                "kid": cap_id,
                "cid": ciclo_id,
                "mmer": data.monto_merqry_mxn,
                "merp": data.monto_erp_efectivo_mxn,
                "maju": data.monto_ajuste_manual_mxn,
                "cta": data.cuentas_merqry,
                "est": data.estatus_mapeo_merqry,
                "rep": data.reporte_merqry_requerido,
                "obs": data.observaciones,
            },
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Capítulo de costo no encontrado.")
    await registrar_auditoria(
        db, actor, modulo="costos_organigrama", accion="ACTUALIZAR_CAPITULO_COSTO",
        tipo_entidad="fin_costos_ciclo_capitulos", id_entidad=str(cap_id), datos_despues=dict(row),
    )
    await db.commit()
    return dict(row)


@router.post("/ciclos/{ciclo_id}/simular-sensibilidad")
async def simular_sensibilidad_ciclo(
    ciclo_id: int,
    data: SimularSensibilidadIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    det = await obtener_detalle_ciclo_17_capitulos(ciclo_id, actor=actor, db=db)
    nom_tot = sum(
        k["costo_total_mxn"]
        for k in det["capitulos"]
        if k["codigo_capitulo"] in {"MO_COSECHA", "LABORES_CULTURALES", "PERSONAL_ADMIN"}
    )
    esc = _calcular_sensibilidad(
        cajas_totales=det["resumen"]["cajas_totales"],
        costo_total_mxn=det["resumen"]["costo_total_mxn"],
        nomina_total_mxn=nom_tot,
        tc=data.tipo_cambio_usd,
        precio_1_usd=data.precio_1_usd,
        precio_2_usd=data.precio_2_usd,
        apoyo_bio_pct=data.apoyo_bio_pct,
        escenarios_in=data.escenarios_cajas,
    )
    return {
        "ciclo_id": ciclo_id,
        "tipo_cambio_usd": data.tipo_cambio_usd,
        "precio_1_usd": data.precio_1_usd,
        "precio_2_usd": data.precio_2_usd,
        "apoyo_bio_pct": data.apoyo_bio_pct,
        "escenarios": esc,
    }


# ============================================================================
# 3. CONTROL SEMANAL EN TIEMPO REAL, IMPORTADOR CSV MERQRY Y FACTURACIÓN CAJAS
# ============================================================================


class MovimientoSemanalIn(BaseModel):
    anio: int = Field(default_factory=lambda: date.today().year, ge=2020, le=2040)
    semana_num: int = Field(default_factory=lambda: date.today().isocalendar()[1], ge=1, le=53)
    codigo_capitulo: str = Field(..., min_length=3, max_length=40)
    fuente: str = Field("CAPTURA_MANUAL", pattern="^(MERQRY_IMPORT|ERP_EFECTIVO|CAMPO_ERP|CAPTURA_MANUAL)$")
    modulo_clave: Optional[str] = Field(None, max_length=40)
    concepto: str = Field(..., min_length=3, max_length=200)
    cuenta_merqry: Optional[str] = Field(None, max_length=60)
    referencia_poliza: Optional[str] = Field(None, max_length=80)
    cantidad: float = Field(1.0, gt=0)
    unidad: str = Field("PZA", max_length=30)
    precio_unitario_mxn: Optional[float] = Field(None, ge=0)
    monto_mxn: Optional[float] = Field(None, ge=0)
    observaciones: Optional[str] = None


class FacturaCajaIn(BaseModel):
    anio: int = Field(default_factory=lambda: date.today().year, ge=2020, le=2040)
    semana_num: int = Field(default_factory=lambda: date.today().isocalendar()[1], ge=1, le=53)
    canal: str = Field("EXPORTACION", pattern="^(EXPORTACION|NACIONAL)$")
    cliente: str = Field(..., min_length=2, max_length=140)
    folio_factura: str = Field(..., min_length=2, max_length=60)
    fecha_emision: date = Field(default_factory=date.today)
    cajas_facturadas: float = Field(..., gt=0)
    precio_unitario_origen: float = Field(..., gt=0)
    moneda: str = Field("USD", pattern="^(USD|MXN)$")
    tipo_cambio: float = Field(18.0, gt=0)
    comision_pct: float = Field(0.0, ge=0, le=50)
    cuenta_merqry: Optional[str] = Field(None, max_length=60)
    presentacion_empaque: str = Field("EXP_12OZ", max_length=30)
    generar_costos_empaque_auto: bool = True
    incluir_camara_fria_auto: bool = False
    observaciones: Optional[str] = None


class RecetaEmpaqueUpdateIn(BaseModel):
    nombre: str = Field(..., min_length=3, max_length=140)
    cajas_por_pallet: int = Field(240, ge=1, le=2000)
    clams_por_caja: int = Field(12, ge=1, le=100)
    costo_caja_mxn: float = Field(..., gt=0)
    desglose_notas: Optional[str] = None


class RegistrarPagoFacturaIn(BaseModel):
    monto_abono_mxn: float = Field(..., gt=0)
    fecha_pago: date = Field(default_factory=date.today)
    referencia_pago: Optional[str] = Field(None, max_length=100)


def _parse_fecha_flexible(raw: str) -> date:
    s = (raw or "").strip()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(s[:10], fmt).date()
        except ValueError:
            continue
    return date.today()


def _clasificar_cuenta_merqry(cuenta: str, desc: str) -> str:
    c = (cuenta or "").strip()
    d = (desc or "").upper()
    if c.startswith("400-"):
        return "INGRESO_EXPORTACION"
    if c == "490-002-004" or "DIFERENCIA DE PRECIO" in d:
        return "DESC_DIF_PRECIO"
    if c == "490-002-006" or "CLIENTE POR FLETE" in d or "TRASPORTACION" in d:
        return "GASTOS_FLETE_CLIENTE"
    if c == "490-002-007" or "CONSOLIDACION" in d:
        return "GASTOS_CONSOLIDACION"
    if "PLANTA" in d:
        return "PLANTA"
    if "MACETA" in d or "BOLI" in d:
        return "MACETAS"
    if "COCO" in d or "SUSTRATO" in d:
        return "SUSTRATO"
    if "EMPAQUE" in d or "CLAM" in d or "TARIMA" in d or "CAJA" in d:
        return "EMPAQUE"
    if "AGROQUIM" in d or "PLAGA" in d or "FUNGIC" in d:
        return "AGROQUIMICOS"
    if "FERTILIZ" in d or "NUTRITIV" in d:
        return "FERTILIZANTES"
    if "COLMENA" in d or "POLINIZ" in d:
        return "POLINIZACION"
    if "NOMINA" in d and "ADM" in d:
        return "PERSONAL_ADMIN"
    if "NOMINA" in d:
        return "LABORES_CULTURALES"
    if "COMIDA" in d or "ALIMENT" in d:
        return "ALIMENTACION"
    if "FRIA" in d or "PREENFRIO" in d:
        return "CAMARA_FRIA"
    return "GASTOS_INDIRECTOS"


@router.get("/ciclos/{ciclo_id}/semanal")
async def obtener_control_semanal_ciclo(
    ciclo_id: int,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_seeded(db)
    movs = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id::text, anio, semana_num, codigo_capitulo, fuente, modulo_clave,
                       concepto, cuenta_merqry, referencia_poliza,
                       cantidad::float, unidad, precio_unitario_mxn::float,
                       monto_mxn::float, observaciones, creado_en::text
                FROM fin_costos_movimientos_semanales
                WHERE ciclo_id = :cid
                ORDER BY anio DESC, semana_num DESC, creado_en DESC
                LIMIT 300
                """
            ),
            {"cid": ciclo_id},
        )
    ]

    facturas = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id::text, anio, semana_num, canal, cliente, folio_factura,
                       fecha_emision::text, cajas_facturadas::float,
                       precio_unitario_origen::float, moneda, tipo_cambio::float,
                       importe_bruto_mxn::float, comision_descuento_mxn::float,
                       importe_neto_mxn::float, monto_pagado_mxn::float,
                       (importe_neto_mxn - monto_pagado_mxn)::float AS saldo_por_cobrar_mxn,
                       fecha_ultimo_pago::text, estatus_pago, referencia_pago,
                       presentacion_empaque, costo_empaque_generado_mxn::float,
                       cuenta_merqry, observaciones
                FROM fin_facturacion_cajas_cobranza
                WHERE ciclo_id = :cid
                ORDER BY fecha_emision DESC, creado_en DESC
                LIMIT 300
                """
            ),
            {"cid": ciclo_id},
        )
    ]

    # Construir serie semana a semana (ingresos facturados, cobrado, costos reales, utilidad semanal y YTD)
    semanas_map: Dict[tuple[int, int], Dict[str, Any]] = {}
    for m in movs:
        key = (m["anio"], m["semana_num"])
        slot = semanas_map.setdefault(
            key,
            {
                "anio": m["anio"],
                "semana_num": m["semana_num"],
                "cajas_facturadas": 0.0,
                "ingresos_facturados_mxn": 0.0,
                "cobrado_mxn": 0.0,
                "costos_merqry_mxn": 0.0,
                "costos_efectivo_erp_mxn": 0.0,
                "costos_totales_mxn": 0.0,
            },
        )
        if m["fuente"] == "MERQRY_IMPORT":
            slot["costos_merqry_mxn"] = round(slot["costos_merqry_mxn"] + m["monto_mxn"], 2)
        else:
            slot["costos_efectivo_erp_mxn"] = round(slot["costos_efectivo_erp_mxn"] + m["monto_mxn"], 2)
        slot["costos_totales_mxn"] = round(slot["costos_totales_mxn"] + m["monto_mxn"], 2)

    for f in facturas:
        key = (f["anio"], f["semana_num"])
        slot = semanas_map.setdefault(
            key,
            {
                "anio": f["anio"],
                "semana_num": f["semana_num"],
                "cajas_facturadas": 0.0,
                "ingresos_facturados_mxn": 0.0,
                "cobrado_mxn": 0.0,
                "costos_merqry_mxn": 0.0,
                "costos_efectivo_erp_mxn": 0.0,
                "costos_totales_mxn": 0.0,
            },
        )
        slot["cajas_facturadas"] = round(slot["cajas_facturadas"] + f["cajas_facturadas"], 2)
        slot["ingresos_facturados_mxn"] = round(slot["ingresos_facturados_mxn"] + f["importe_neto_mxn"], 2)
        slot["cobrado_mxn"] = round(slot["cobrado_mxn"] + f["monto_pagado_mxn"], 2)

    serie_semanal = []
    acum_ing = 0.0
    acum_cost = 0.0
    acum_cajas = 0.0
    for key in sorted(semanas_map.keys()):
        s = semanas_map[key]
        util_sem = round(s["ingresos_facturados_mxn"] - s["costos_totales_mxn"], 2)
        acum_ing = round(acum_ing + s["ingresos_facturados_mxn"], 2)
        acum_cost = round(acum_cost + s["costos_totales_mxn"], 2)
        acum_cajas = round(acum_cajas + s["cajas_facturadas"], 2)
        util_ytd = round(acum_ing - acum_cost, 2)
        serie_semanal.append(
            {
                **s,
                "utilidad_semanal_mxn": util_sem,
                "cajas_acumuladas_ytd": acum_cajas,
                "ingresos_acumulados_ytd_mxn": acum_ing,
                "costos_acumulados_ytd_mxn": acum_cost,
                "utilidad_acumulada_ytd_mxn": util_ytd,
                "margen_ytd_pct": round((util_ytd / acum_ing) * 100.0, 2) if acum_ing > 0 else 0.0,
            }
        )

    tot_fact = round(sum(f["importe_neto_mxn"] for f in facturas), 2)
    tot_cob = round(sum(f["monto_pagado_mxn"] for f in facturas), 2)
    tot_cajas_f = round(sum(f["cajas_facturadas"] for f in facturas), 2)
    return {
        "resumen_cobranza": {
            "total_facturas": len(facturas),
            "cajas_facturadas_total": tot_cajas_f,
            "total_facturado_mxn": tot_fact,
            "total_cobrado_mxn": tot_cob,
            "saldo_por_cobrar_mxn": round(tot_fact - tot_cob, 2),
        },
        "serie_semanal": serie_semanal,
        "movimientos": movs,
        "facturas": facturas,
    }


@router.post("/ciclos/{ciclo_id}/movimiento-semanal", status_code=status.HTTP_201_CREATED)
async def registrar_movimiento_semanal(
    ciclo_id: int,
    data: MovimientoSemanalIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_seeded(db)
    cod_cap = data.codigo_capitulo.strip().upper()
    cap = (
        await db.execute(
            text(
                "SELECT id FROM fin_costos_ciclo_capitulos "
                "WHERE ciclo_id = :cid AND codigo_capitulo = :cod"
            ),
            {"cid": ciclo_id, "cod": cod_cap},
        )
    ).mappings().first()
    if not cap:
        raise HTTPException(status_code=404, detail=f"Capítulo '{cod_cap}' no existe en este ciclo.")

    if data.monto_mxn is not None and data.monto_mxn > 0:
        monto = round(float(data.monto_mxn), 2)
        p_unit = round(monto / data.cantidad, 4) if data.cantidad > 0 else monto
    elif data.precio_unitario_mxn is not None:
        p_unit = float(data.precio_unitario_mxn)
        monto = round(data.cantidad * p_unit, 2)
    else:
        raise HTTPException(status_code=422, detail="Captura monto_mxn o precio_unitario_mxn.")

    row = (
        await db.execute(
            text(
                """
                INSERT INTO fin_costos_movimientos_semanales (
                    ciclo_id, anio, semana_num, codigo_capitulo, fuente, modulo_clave,
                    concepto, cuenta_merqry, referencia_poliza, cantidad, unidad,
                    precio_unitario_mxn, monto_mxn, observaciones, registrado_por_usuario_id
                ) VALUES (
                    :cid, :anio, :sem, :cod, :fue, :mod,
                    :con, :cta, :ref, :cant, :uni,
                    :pu, :mto, :obs, CAST(:uid AS UUID)
                )
                RETURNING id::text, anio, semana_num, codigo_capitulo, fuente, concepto, monto_mxn::float
                """
            ),
            {
                "cid": ciclo_id,
                "anio": data.anio,
                "sem": data.semana_num,
                "cod": cod_cap,
                "fue": data.fuente,
                "mod": data.modulo_clave,
                "con": data.concepto.strip(),
                "cta": data.cuenta_merqry,
                "ref": data.referencia_poliza,
                "cant": data.cantidad,
                "uni": data.unidad,
                "pu": p_unit,
                "mto": monto,
                "obs": data.observaciones,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()

    # Acumular automáticamente en el capítulo del ciclo en tiempo real
    col = (
        "monto_merqry_mxn"
        if data.fuente == "MERQRY_IMPORT"
        else ("monto_erp_efectivo_mxn" if data.fuente in {"ERP_EFECTIVO", "CAMPO_ERP"} else "monto_ajuste_manual_mxn")
    )
    await db.execute(
        text(
            f"""
            UPDATE fin_costos_ciclo_capitulos
               SET {col} = {col} + :mto,
                   actualizado_en = NOW()
             WHERE id = :kid
            """
        ),
        {"mto": monto, "kid": cap["id"]},
    )

    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="costos_organigrama", accion="REGISTRAR_COSTO_SEMANAL",
        tipo_entidad="fin_costos_movimientos_semanales", id_entidad=created["id"], datos_despues=created,
    )
    await db.commit()
    return created


@router.post("/ciclos/{ciclo_id}/importar-merqry-csv", status_code=status.HTTP_201_CREATED)
async def importar_reporte_merqry_csv(
    ciclo_id: int,
    file: UploadFile = File(...),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    """
    Importador de reportes CSV exportados de Merqry (columnas CUENTA, FECHAEMISION,
    REFERENCIA, OBSERVACIONES, CARGO, ABONO, DESCRIPCION).
    Clasifica automáticamente por cuenta/descripción y actualiza la semana ISO y el acumulado real.
    """
    await _ensure_seeded(db)
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=422, detail="El archivo CSV está vacío.")
    text_data = raw.decode("utf-8-sig", errors="replace")
    reader = csv.DictReader(io.StringIO(text_data))

    caps_map = {
        r["codigo_capitulo"]: r["id"]
        for r in (
            await db.execute(
                text("SELECT id, codigo_capitulo FROM fin_costos_ciclo_capitulos WHERE ciclo_id = :cid"),
                {"cid": ciclo_id},
            )
        ).mappings()
    }

    movs_creados = 0
    facturas_creadas = 0
    total_costos_mxn = 0.0
    total_ingresos_mxn = 0.0

    for row in reader:
        norm = {(k or "").strip().upper(): (v or "").strip() for k, v in row.items()}
        cuenta = norm.get("CUENTA", "")
        desc = norm.get("DESCRIPCION", "") or norm.get("CONCEPTO", "")
        obs = norm.get("OBSERVACIONES", "")
        ref = norm.get("REFERENCIA", "") or norm.get("MOV", "")
        fecha_raw = norm.get("FECHAEMISION", "") or norm.get("FECHA", "")
        cargo = float((norm.get("CARGO", "0") or "0").replace(",", "").replace("$", "") or 0)
        abono = float((norm.get("ABONO", "0") or "0").replace(",", "").replace("$", "") or 0)

        if cargo <= 0 and abono <= 0:
            continue

        f_em = _parse_fecha_flexible(fecha_raw)
        iso_y, iso_w, _ = f_em.isocalendar()
        destino = _clasificar_cuenta_merqry(cuenta, f"{desc} {obs}")

        if destino == "INGRESO_EXPORTACION" and abono > 0:
            folio = ref or f"MQ-{iso_y}S{iso_w}-{facturas_creadas + 1}"
            cajas_est = float(norm.get("CAJAS", "0") or 0) or round(abono / 342.0, 2)
            await db.execute(
                text(
                    """
                    INSERT INTO fin_facturacion_cajas_cobranza (
                        ciclo_id, anio, semana_num, canal, cliente, folio_factura, fecha_emision,
                        cajas_facturadas, precio_unitario_origen, moneda, tipo_cambio,
                        importe_bruto_mxn, comision_descuento_mxn, importe_neto_mxn,
                        cuenta_merqry, observaciones, registrado_por_usuario_id
                    ) VALUES (
                        :cid, :anio, :sem, 'EXPORTACION', :cli, :fol, :fem,
                        :caj, :pu, 'MXN', 1.0,
                        :mto, 0, :mto,
                        :cta, :obs, CAST(:uid AS UUID)
                    )
                    ON CONFLICT (ciclo_id, folio_factura) DO NOTHING
                    """
                ),
                {
                    "cid": ciclo_id,
                    "anio": iso_y,
                    "sem": iso_w,
                    "cli": norm.get("EMPRESANOMBRE") or "Cliente Exportación Merqry",
                    "fol": folio[:60],
                    "fem": f_em,
                    "caj": cajas_est,
                    "pu": round(abono / cajas_est, 4) if cajas_est > 0 else abono,
                    "mto": round(abono, 2),
                    "cta": cuenta[:60] or None,
                    "obs": obs or desc,
                    "uid": actor.usuario_id,
                },
            )
            await db.execute(
                text(
                    """
                    UPDATE fin_costos_ciclo_cabecera
                       SET cajas_exportacion = cajas_exportacion + :caj,
                           ingresos_exportacion_mxn = ingresos_exportacion_mxn + :mto,
                           actualizado_en = NOW()
                     WHERE id = :cid
                    """
                ),
                {"cid": ciclo_id, "caj": cajas_est, "mto": round(abono, 2)},
            )
            facturas_creadas += 1
            total_ingresos_mxn = round(total_ingresos_mxn + abono, 2)
        elif cargo > 0 and destino in caps_map:
            await db.execute(
                text(
                    """
                    INSERT INTO fin_costos_movimientos_semanales (
                        ciclo_id, anio, semana_num, codigo_capitulo, fuente,
                        concepto, cuenta_merqry, referencia_poliza,
                        cantidad, unidad, precio_unitario_mxn, monto_mxn,
                        observaciones, registrado_por_usuario_id
                    ) VALUES (
                        :cid, :anio, :sem, :cod, 'MERQRY_IMPORT',
                        :con, :cta, :ref,
                        1, 'POLIZA', :mto, :mto,
                        :obs, CAST(:uid AS UUID)
                    )
                    """
                ),
                {
                    "cid": ciclo_id,
                    "anio": iso_y,
                    "sem": iso_w,
                    "cod": destino,
                    "con": (desc or obs or f"Póliza Merqry {ref}")[:200],
                    "cta": cuenta[:60] or None,
                    "ref": ref[:80] or None,
                    "mto": round(cargo, 2),
                    "obs": obs or None,
                    "uid": actor.usuario_id,
                },
            )
            await db.execute(
                text(
                    """
                    UPDATE fin_costos_ciclo_capitulos
                       SET monto_merqry_mxn = monto_merqry_mxn + :mto,
                           actualizado_en = NOW()
                     WHERE id = :kid
                    """
                ),
                {"mto": round(cargo, 2), "kid": caps_map[destino]},
            )
            movs_creados += 1
            total_costos_mxn = round(total_costos_mxn + cargo, 2)

    await registrar_auditoria(
        db, actor, modulo="costos_organigrama", accion="IMPORTAR_MERQRY_CSV",
        tipo_entidad="fin_costos_ciclo_cabecera", id_entidad=str(ciclo_id),
        datos_despues={
            "archivo": file.filename,
            "movimientos_costos": movs_creados,
            "facturas_ingresos": facturas_creadas,
            "total_costos_mxn": total_costos_mxn,
            "total_ingresos_mxn": total_ingresos_mxn,
        },
    )
    await db.commit()
    return {
        "archivo": file.filename,
        "movimientos_costos_importados": movs_creados,
        "facturas_ingresos_importadas": facturas_creadas,
        "total_costos_mxn": total_costos_mxn,
        "total_ingresos_mxn": total_ingresos_mxn,
    }


@router.get("/recetas-empaque")
async def listar_recetas_empaque(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id, codigo, nombre, canal, cajas_por_pallet, clams_por_caja,
                       costo_caja_mxn::float, desglose_notas, activo
                FROM fin_recetas_empaque_presentacion
                WHERE activo = TRUE
                ORDER BY canal, codigo
                """
            )
        )
    ]
    return {"recetas": rows}


@router.put("/recetas-empaque/{codigo}")
async def actualizar_receta_empaque(
    codigo: str,
    data: RecetaEmpaqueUpdateIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    cod = codigo.strip().upper()
    row = (
        await db.execute(
            text(
                """
                UPDATE fin_recetas_empaque_presentacion
                   SET nombre = :nom,
                       cajas_por_pallet = :cpp,
                       clams_por_caja = :cpc,
                       costo_caja_mxn = :ccm,
                       desglose_notas = :not,
                       actualizado_en = NOW()
                 WHERE codigo = :cod
                RETURNING id, codigo, nombre, canal, cajas_por_pallet, clams_por_caja,
                          costo_caja_mxn::float, desglose_notas, activo
                """
            ),
            {
                "cod": cod,
                "nom": data.nombre.strip(),
                "cpp": data.cajas_por_pallet,
                "cpc": data.clams_por_caja,
                "ccm": data.costo_caja_mxn,
                "not": data.desglose_notas,
            },
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Receta de empaque {cod} no encontrada.")
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="costos_organigrama", accion="ACTUALIZAR_RECETA_EMPAQUE",
        tipo_entidad="fin_recetas_empaque_presentacion", id_entidad=cod, datos_despues=updated,
    )
    await db.commit()
    return updated


@router.post("/ciclos/{ciclo_id}/facturas-cajas", status_code=status.HTTP_201_CREATED)
async def registrar_factura_cajas(
    ciclo_id: int,
    data: FacturaCajaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_seeded(db)
    tc = data.tipo_cambio if data.moneda == "USD" else 1.0
    bruto_mxn = round(data.cajas_facturadas * data.precio_unitario_origen * tc, 2)
    comision_mxn = round(bruto_mxn * (data.comision_pct / 100.0), 2)
    neto_mxn = round(bruto_mxn - comision_mxn, 2)

    pres_cod = (data.presentacion_empaque or ("EXP_12OZ" if data.canal == "EXPORTACION" else "NAC_6OZ")).strip().upper()
    receta = (
        await db.execute(
            text(
                """
                SELECT codigo, nombre, costo_caja_mxn::float
                FROM fin_recetas_empaque_presentacion
                WHERE codigo = :cod AND activo = TRUE
                """
            ),
            {"cod": pres_cod},
        )
    ).mappings().first()

    costo_empaque_mxn = 0.0
    costo_camara_fria_mxn = 0.0
    if data.generar_costos_empaque_auto and receta:
        costo_empaque_mxn = round(data.cajas_facturadas * float(receta["costo_caja_mxn"]), 2)

    row = (
        await db.execute(
            text(
                """
                INSERT INTO fin_facturacion_cajas_cobranza (
                    ciclo_id, anio, semana_num, canal, cliente, folio_factura, fecha_emision,
                    cajas_facturadas, precio_unitario_origen, moneda, tipo_cambio,
                    importe_bruto_mxn, comision_descuento_mxn, importe_neto_mxn,
                    presentacion_empaque, costo_empaque_generado_mxn,
                    cuenta_merqry, observaciones, registrado_por_usuario_id
                ) VALUES (
                    :cid, :anio, :sem, :can, :cli, :fol, :fem,
                    :caj, :pu, :mon, :tc,
                    :bru, :com, :net,
                    :pres, :cemp,
                    :cta, :obs, CAST(:uid AS UUID)
                )
                RETURNING id::text, folio_factura, canal, cliente, cajas_facturadas::float,
                          importe_neto_mxn::float, estatus_pago,
                          presentacion_empaque, costo_empaque_generado_mxn::float
                """
            ),
            {
                "cid": ciclo_id,
                "anio": data.anio,
                "sem": data.semana_num,
                "can": data.canal,
                "cli": data.cliente.strip(),
                "fol": data.folio_factura.strip().upper(),
                "fem": data.fecha_emision,
                "caj": data.cajas_facturadas,
                "pu": data.precio_unitario_origen,
                "mon": data.moneda,
                "tc": tc,
                "bru": bruto_mxn,
                "com": comision_mxn,
                "net": neto_mxn,
                "pres": pres_cod,
                "cemp": costo_empaque_mxn,
                "cta": data.cuenta_merqry,
                "obs": data.observaciones,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()

    if data.canal == "EXPORTACION":
        await db.execute(
            text(
                """
                UPDATE fin_costos_ciclo_cabecera
                   SET cajas_exportacion = cajas_exportacion + :caj,
                       ingresos_exportacion_mxn = ingresos_exportacion_mxn + :net,
                       actualizado_en = NOW()
                  WHERE id = :cid
                """
            ),
            {"cid": ciclo_id, "caj": data.cajas_facturadas, "net": neto_mxn},
        )
    else:
        await db.execute(
            text(
                """
                UPDATE fin_costos_ciclo_cabecera
                   SET cajas_nacional = cajas_nacional + :caj,
                       ingresos_nacional_neto_mxn = ingresos_nacional_neto_mxn + :net,
                       actualizado_en = NOW()
                  WHERE id = :cid
                """
            ),
            {"cid": ciclo_id, "caj": data.cajas_facturadas, "net": neto_mxn},
        )

    # Auto-generar costo semanal de Empaque (Cap. 4) ligado al envío/factura
    if costo_empaque_mxn > 0 and receta:
        await db.execute(
            text(
                """
                INSERT INTO fin_costos_movimientos_semanales (
                    ciclo_id, anio, semana_num, codigo_capitulo, fuente,
                    concepto, referencia_poliza,
                    cantidad, unidad, precio_unitario_mxn, monto_mxn,
                    observaciones, registrado_por_usuario_id
                ) VALUES (
                    :cid, :anio, :sem, 'EMPAQUE', 'CAMPO_ERP',
                    :con, :ref,
                    :caj, 'CAJA', :pu, :mto,
                    :obs, CAST(:uid AS UUID)
                )
                """
            ),
            {
                "cid": ciclo_id,
                "anio": data.anio,
                "sem": data.semana_num,
                "con": f"Material de empaque automático ({pres_cod}) - Factura {data.folio_factura.strip().upper()}"[:200],
                "ref": data.folio_factura.strip().upper()[:80],
                "caj": data.cajas_facturadas,
                "pu": float(receta["costo_caja_mxn"]),
                "mto": costo_empaque_mxn,
                "obs": f"Generado desde logística/facturación ({data.cliente.strip()})",
                "uid": actor.usuario_id,
            },
        )
        await db.execute(
            text(
                """
                UPDATE fin_costos_ciclo_capitulos
                   SET monto_erp_efectivo_mxn = monto_erp_efectivo_mxn + :mto,
                       actualizado_en = NOW()
                 WHERE ciclo_id = :cid AND codigo_capitulo = 'EMPAQUE'
                """
            ),
            {"cid": ciclo_id, "mto": costo_empaque_mxn},
        )

    # Opcional: Auto-generar Cámara Fría ($0.77 USD/caja × TC) para Exportación
    if data.incluir_camara_fria_auto and data.canal == "EXPORTACION":
        tc_cf = data.tipo_cambio if data.moneda == "USD" else 18.0
        pu_cf_mxn = round(0.77 * tc_cf, 4)
        costo_camara_fria_mxn = round(data.cajas_facturadas * pu_cf_mxn, 2)
        await db.execute(
            text(
                """
                INSERT INTO fin_costos_movimientos_semanales (
                    ciclo_id, anio, semana_num, codigo_capitulo, fuente,
                    concepto, referencia_poliza,
                    cantidad, unidad, precio_unitario_mxn, monto_mxn,
                    observaciones, registrado_por_usuario_id
                ) VALUES (
                    :cid, :anio, :sem, 'CAMARA_FRIA', 'CAMPO_ERP',
                    :con, :ref,
                    :caj, 'CAJA', :pu, :mto,
                    :obs, CAST(:uid AS UUID)
                )
                """
            ),
            {
                "cid": ciclo_id,
                "anio": data.anio,
                "sem": data.semana_num,
                "con": f"Cámara fría automática ($0.77 USD×{tc_cf}) - Factura {data.folio_factura.strip().upper()}"[:200],
                "ref": data.folio_factura.strip().upper()[:80],
                "caj": data.cajas_facturadas,
                "pu": pu_cf_mxn,
                "mto": costo_camara_fria_mxn,
                "obs": f"Generado desde envío exportación ({data.cliente.strip()})",
                "uid": actor.usuario_id,
            },
        )
        await db.execute(
            text(
                """
                UPDATE fin_costos_ciclo_capitulos
                   SET monto_erp_efectivo_mxn = monto_erp_efectivo_mxn + :mto,
                       actualizado_en = NOW()
                 WHERE ciclo_id = :cid AND codigo_capitulo = 'CAMARA_FRIA'
                """
            ),
            {"cid": ciclo_id, "mto": costo_camara_fria_mxn},
        )

    created = dict(row)
    created["costo_camara_fria_generado_mxn"] = costo_camara_fria_mxn
    await registrar_auditoria(
        db, actor, modulo="costos_organigrama", accion="REGISTRAR_FACTURA_CAJAS",
        tipo_entidad="fin_facturacion_cajas_cobranza", id_entidad=created["id"], datos_despues=created,
    )
    await db.commit()
    return created


@router.patch("/ciclos/{ciclo_id}/facturas-cajas/{factura_id}/pago")
async def registrar_pago_factura_cajas(
    ciclo_id: int,
    factura_id: str,
    data: RegistrarPagoFacturaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    try:
        fid = str(uuid.UUID(factura_id))
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="factura_id inválido.") from exc

    cur = (
        await db.execute(
            text(
                """
                SELECT id::text, folio_factura, importe_neto_mxn::float, monto_pagado_mxn::float
                FROM fin_facturacion_cajas_cobranza
                WHERE id = CAST(:fid AS UUID) AND ciclo_id = :cid
                """
            ),
            {"fid": fid, "cid": ciclo_id},
        )
    ).mappings().first()
    if not cur:
        raise HTTPException(status_code=404, detail="Factura no encontrada.")

    nuevo_pagado = round(cur["monto_pagado_mxn"] + data.monto_abono_mxn, 2)
    estatus = "PAGADA" if nuevo_pagado >= cur["importe_neto_mxn"] - 0.05 else "PARCIAL"

    row = (
        await db.execute(
            text(
                """
                UPDATE fin_facturacion_cajas_cobranza
                   SET monto_pagado_mxn = :pag,
                       fecha_ultimo_pago = :fp,
                       estatus_pago = :est,
                       referencia_pago = COALESCE(:ref, referencia_pago)
                 WHERE id = CAST(:fid AS UUID)
                RETURNING id::text, folio_factura, importe_neto_mxn::float,
                          monto_pagado_mxn::float,
                          (importe_neto_mxn - monto_pagado_mxn)::float AS saldo_por_cobrar_mxn,
                          estatus_pago
                """
            ),
            {
                "fid": fid,
                "pag": nuevo_pagado,
                "fp": data.fecha_pago,
                "est": estatus,
                "ref": data.referencia_pago,
            },
        )
    ).mappings().first()
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="costos_organigrama", accion="REGISTRAR_PAGO_FACTURA_CAJAS",
        tipo_entidad="fin_facturacion_cajas_cobranza", id_entidad=fid, datos_despues=updated,
    )
    await db.commit()
    return updated
