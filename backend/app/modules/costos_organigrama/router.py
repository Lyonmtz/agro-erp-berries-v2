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

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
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
