from datetime import date
import io
import json
import math
import os
import re
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from openpyxl import load_workbook
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.database import get_db
from app.core.security import AuthenticatedActor, require_permission

router = APIRouter(prefix="/api/v1/rh/planeacion-cosecha", tags=["RH Planeacion Cosecha Cultivos"])

ESTRUCTURAS_VALIDAS = ("INVERNADERO", "MACROTUNEL", "MALLA_SOMBRA", "CAMPO_ABIERTO")


def _orden_semana(sem: int) -> int:
    return sem if sem >= 26 else sem + 53


def _es_semana_pico(sem: int, inicio: int, fin: int) -> bool:
    o_s = _orden_semana(sem)
    o_i = _orden_semana(inicio)
    o_f = _orden_semana(fin)
    return o_i <= o_s <= o_f


def _normalizar_clave_cultivo(raw: str) -> str:
    clean = re.sub(r"[^A-Z0-9_]", "", raw.strip().upper().replace(" ", "_"))
    if not clean or len(clean) < 2 or len(clean) > 16:
        raise HTTPException(
            status_code=400,
            detail="Clave de cultivo inválida (usa 2–16 letras/números, ej. TOMATE, ZARZA, FRAMB).",
        )
    return clean


class CrearCultivoIn(BaseModel):
    ciclo_clave: str = "2026-2027"
    cultivo_clave: str = Field(..., min_length=2, max_length=16)
    cultivo_nombre: str = Field(..., min_length=2, max_length=40)
    color_hex: str = Field("#059669", max_length=16)
    unidad_cosecha: str = Field("Cajas", max_length=24)
    cajas_sem_cosechador_arranque: float = Field(100.0, gt=0, le=5000)
    cajas_sem_cosechador_pico: float = Field(140.0, gt=0, le=5000)
    semana_inicio_pico: int = Field(9, ge=1, le=53)
    semana_fin_pico: int = Field(18, ge=1, le=53)
    cajas_sem_pesador: float = Field(750.0, gt=0, le=20000)
    cosechadores_por_supervisora: int = Field(20, ge=1, le=200)
    supervisoras_minimo: int = Field(1, ge=0, le=50)
    staff_base: int = Field(0, ge=0, le=200)
    encargada_mano_obra: int = Field(0, ge=0, le=10)
    aux_mano_obra_umbral_personas: int = Field(30, ge=0, le=500)
    semanas_anticipacion_contratacion: int = Field(2, ge=0, le=8)
    pct_foraneo_objetivo: float = Field(40.0, ge=0, le=100)


class ActualizarRanchoConfigIn(BaseModel):
    rancho_clave: str = "RANCHO_PRINCIPAL"
    ciclo_clave: str = "2026-2027"
    rancho_nombre: str = Field(..., min_length=2, max_length=100)
    villas_capacidad_max: int = Field(..., ge=0, le=5000)
    notas: Optional[str] = None


class GuardarPoligonoIn(BaseModel):
    poligono_json: List[List[float]] = Field(..., min_length=3, max_length=30)


class GuardarBloquePlanogramaIn(BaseModel):
    rancho_clave: str = "RANCHO_PRINCIPAL"
    ciclo_clave: str = "2026-2027"
    modulo_etiqueta: str = Field(..., min_length=1, max_length=50)
    tipo_estructura: str = Field("INVERNADERO", pattern="^(INVERNADERO|MACROTUNEL|MALLA_SOMBRA|CAMPO_ABIERTO)$")
    cultivo_clave: str = Field(..., min_length=2, max_length=16)
    variedad: Optional[str] = Field(None, max_length=60)
    superficie_ha: float = Field(1.0, gt=0, le=500)
    plantas_totales: int = Field(0, ge=0, le=5000000)
    tuneles: int = Field(0, ge=0, le=500)
    estatus: str = Field("ACTIVO", pattern="^(ACTIVO|PREPARACION|DESCANSO)$")
    notas: Optional[str] = None


class ActualizarConfigCultivoIn(BaseModel):
    ciclo_clave: str = "2026-2027"
    cajas_sem_cosechador_arranque: float = Field(..., gt=0, le=5000)
    cajas_sem_cosechador_pico: float = Field(..., gt=0, le=5000)
    semana_inicio_pico: int = Field(..., ge=1, le=53)
    semana_fin_pico: int = Field(..., ge=1, le=53)
    cajas_sem_pesador: float = Field(..., gt=0, le=20000)
    cosechadores_por_supervisora: int = Field(..., ge=1, le=200)
    supervisoras_minimo: int = Field(1, ge=0, le=50)
    staff_base: int = Field(0, ge=0, le=200)
    encargada_mano_obra: int = Field(0, ge=0, le=10)
    aux_mano_obra_umbral_personas: int = Field(30, ge=0, le=500)
    semanas_anticipacion_contratacion: int = Field(2, ge=0, le=8)
    pct_foraneo_objetivo: float = Field(50.0, ge=0, le=100)


class GuardarCeldaCurvaIn(BaseModel):
    ciclo_clave: str = "2026-2027"
    modulo_etiqueta: str = Field(..., min_length=1, max_length=50)
    semana_num: int = Field(..., ge=1, le=53)
    cajas_proyectadas: float = Field(..., ge=0, le=500000)


class GuardarOverrideSemanaIn(BaseModel):
    ciclo_clave: str = "2026-2027"
    cosechadores_override: Optional[int] = Field(None, ge=0, le=1000)
    pesadores_override: Optional[int] = Field(None, ge=0, le=200)
    supervisoras_override: Optional[int] = Field(None, ge=0, le=100)
    staff_override: Optional[int] = Field(None, ge=0, le=200)
    encargada_override: Optional[int] = Field(None, ge=0, le=10)
    aux_override: Optional[int] = Field(None, ge=0, le=20)
    nota: Optional[str] = None


class GenerarRequisicionesDesdePlanIn(BaseModel):
    ciclo_clave: str = "2026-2027"
    cultivo_clave: str = Field(..., min_length=2, max_length=16)
    semana_objetivo: int = Field(..., ge=1, le=53)
    empresa_clave: str = Field("NFA", pattern="^(NFA|BIO)$")
    circuito_pago: str = Field("IMSS_MERQRY", pattern="^(IMSS_MERQRY|ESPECIAL_CONTABILIDAD)$")


async def _construir_tablero(
    db: AsyncSession,
    ciclo_clave: str,
    rancho_clave: str = "RANCHO_PRINCIPAL",
) -> Dict[str, Any]:
    # Config del rancho / ciclo (tope Villas configurable + imagen del plano)
    rancho_row = (
        await db.execute(
            text(
                """
                SELECT
                    rancho_clave, rancho_nombre, ciclo_clave, villas_capacidad_max,
                    COALESCE(plano_imagen_url, '/planos/plano-rancho-principal.png') AS plano_imagen_url,
                    notas
                FROM planograma_ranchos_ciclos
                WHERE rancho_clave = :rc AND ciclo_clave = :ciclo
                """
            ),
            {"rc": rancho_clave, "ciclo": ciclo_clave},
        )
    ).mappings().first()
    rancho_info = (
        dict(rancho_row)
        if rancho_row
        else {
            "rancho_clave": rancho_clave,
            "rancho_nombre": "Rancho Principal (Tuxcueca)",
            "ciclo_clave": ciclo_clave,
            "villas_capacidad_max": 160,
            "plano_imagen_url": "/planos/plano-rancho-principal.png",
            "notas": None,
        }
    )
    villas_max = int(rancho_info["villas_capacidad_max"])

    # Cultivos dinamicos activos del ciclo
    cfg_rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    id::text, ciclo_clave, cultivo_clave, cultivo_nombre,
                    COALESCE(color_hex, '#059669') AS color_hex,
                    COALESCE(unidad_cosecha, 'Cajas') AS unidad_cosecha,
                    cajas_sem_cosechador_arranque::float, cajas_sem_cosechador_pico::float,
                    semana_inicio_pico, semana_fin_pico, cajas_sem_pesador::float,
                    cosechadores_por_supervisora, supervisoras_minimo,
                    staff_base, encargada_mano_obra, aux_mano_obra_umbral_personas,
                    semanas_anticipacion_contratacion, pct_foraneo_objetivo::float,
                    notas_puestos_json, actualizado_en::text
                FROM planeacion_cosecha_config
                WHERE ciclo_clave = :ciclo AND COALESCE(activo, true) = true
                ORDER BY CASE cultivo_clave WHEN 'FRAMB' THEN 1 WHEN 'ARAND' THEN 2 WHEN 'FRESA' THEN 3 ELSE 10 END, cultivo_nombre
                """
            ),
            {"ciclo": ciclo_clave},
        )
    ]
    configs_by_crop = {c["cultivo_clave"]: c for c in cfg_rows}
    cultivos_orden = [c["cultivo_clave"] for c in cfg_rows]

    # Bloques del Planograma
    bloques_rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    id::text, rancho_clave, ciclo_clave, modulo_etiqueta,
                    tipo_estructura, cultivo_clave, variedad,
                    superficie_ha::float, COALESCE(plantas_totales, 0)::int AS plantas_totales,
                    COALESCE(tuneles, 0)::int AS tuneles,
                    poligono_json,
                    estatus, orden_visual, notas
                FROM planograma_bloques_rancho
                WHERE rancho_clave = :rc AND ciclo_clave = :ciclo
                ORDER BY orden_visual, modulo_etiqueta
                """
            ),
            {"rc": rancho_clave, "ciclo": ciclo_clave},
        )
    ]

    curva_rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT cultivo_clave, modulo_etiqueta, semana_num, orden_semana, cajas_proyectadas::float
                FROM planeacion_cosecha_curva_modulos
                WHERE ciclo_clave = :ciclo
                ORDER BY cultivo_clave, modulo_etiqueta, orden_semana
                """
            ),
            {"ciclo": ciclo_clave},
        )
    ]

    ov_rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    cultivo_clave, semana_num,
                    cosechadores_override, pesadores_override, supervisoras_override,
                    staff_override, encargada_override, aux_override, nota
                FROM planeacion_cosecha_overrides
                WHERE ciclo_clave = :ciclo
                """
            ),
            {"ciclo": ciclo_clave},
        )
    ]
    ov_map = {(o["cultivo_clave"], int(o["semana_num"])): o for o in ov_rows}

    activos_row = (
        await db.execute(
            text("SELECT COUNT(*) AS cnt FROM relaciones_laborales WHERE estatus = 'ACTIVO'")
        )
    ).mappings().first()
    personal_activo_actual = int(activos_row["cnt"]) if activos_row else 0

    # Inventario actual de empaques por cultivo (desde kardex 0037)
    empaque_stock: Dict[str, int] = {ck: 0 for ck in cultivos_orden}
    try:
        async with db.begin_nested():
            emp_rows = await db.execute(
                text(
                    """
                    SELECT
                        c.cultivo_codigo,
                        COALESCE(SUM(
                            CASE
                                WHEN m.tipo_movimiento IN ('COMPRA_INGRESO', 'CONSIGNACION_RECIBIDA', 'AJUSTE') THEN m.cajas_carton
                                WHEN m.tipo_movimiento IN ('USO_EMPAQUE', 'MERMA_DANO', 'DEVOLUCION_CONSIGNACION') THEN -m.cajas_carton
                                ELSE 0
                            END
                        ), 0)::int AS stock
                    FROM empaques_catalogo_comercializadoras c
                    LEFT JOIN empaques_movimientos_bodega m ON m.empaque_id = c.id
                    WHERE c.activo = true
                    GROUP BY c.cultivo_codigo
                    """
                )
            )
            for r in emp_rows:
                m = r._mapping
                empaque_stock[m["cultivo_codigo"]] = max(0, int(m["stock"]))
    except Exception:
        pass

    por_cultivo: Dict[str, Any] = {}
    consolidado_map: Dict[int, Dict[str, Any]] = {}
    totales_por_bloque: Dict[tuple, Dict[str, Any]] = {}

    for ck in cultivos_orden:
        cfg = configs_by_crop[ck]
        crop_cells = [r for r in curva_rows if r["cultivo_clave"] == ck]
        # Incluir tanto modulos con curva como modulos creados en el planograma para este cultivo
        mods_from_curva = {r["modulo_etiqueta"] for r in crop_cells}
        mods_from_plan = {b["modulo_etiqueta"] for b in bloques_rows if b["cultivo_clave"] == ck}
        modulos_set = sorted(mods_from_curva | mods_from_plan)
        semanas_set = sorted({int(r["semana_num"]) for r in crop_cells}, key=_orden_semana)

        matriz_modulos: Dict[str, Dict[int, float]] = {m: {} for m in modulos_set}
        cajas_por_sem: Dict[int, float] = {s: 0.0 for s in semanas_set}
        for cell in crop_cells:
            s = int(cell["semana_num"])
            val = float(cell["cajas_proyectadas"])
            matriz_modulos[cell["modulo_etiqueta"]][s] = val
            cajas_por_sem[s] = round(cajas_por_sem.get(s, 0.0) + val, 2)

        for m in modulos_set:
            serie_m = [
                {"semana_num": s, "cajas": round(float(matriz_modulos[m].get(s, 0.0)), 2)}
                for s in semanas_set
                if matriz_modulos[m].get(s, 0.0) > 0
            ]
            pico_item = max(serie_m, key=lambda x: x["cajas"]) if serie_m else None
            totales_por_bloque[(ck, m)] = {
                "total_cajas": round(sum(matriz_modulos[m].values()), 2),
                "semanas_activas": len(serie_m),
                "pico_cajas_bloque": pico_item["cajas"] if pico_item else 0.0,
                "pico_semana_bloque": pico_item["semana_num"] if pico_item else None,
                "mini_curva": serie_m,
            }

        semanas_calc: List[Dict[str, Any]] = []
        pico_cajas = 0.0
        pico_semana: Optional[int] = None
        pico_personal = 0
        pico_cosechadores = 0

        for s in semanas_set:
            cajas = round(cajas_por_sem.get(s, 0.0), 2)
            es_pico = _es_semana_pico(s, int(cfg["semana_inicio_pico"]), int(cfg["semana_fin_pico"]))
            prod_cos = float(cfg["cajas_sem_cosechador_pico"] if es_pico else cfg["cajas_sem_cosechador_arranque"])
            cos_auto = math.ceil(cajas / prod_cos) if cajas > 0 and prod_cos > 0 else 0
            pes_auto = math.ceil(cajas / float(cfg["cajas_sem_pesador"])) if cajas > 0 else 0
            sup_auto = (
                max(int(cfg["supervisoras_minimo"]), math.ceil(cos_auto / max(1, int(cfg["cosechadores_por_supervisora"]))))
                if cajas > 0
                else 0
            )
            staff_auto = int(cfg["staff_base"]) if cajas > 0 else 0
            enc_auto = int(cfg["encargada_mano_obra"]) if cajas > 0 else 0
            sub_base = cos_auto + pes_auto + sup_auto + staff_auto + enc_auto
            umbral_aux = int(cfg["aux_mano_obra_umbral_personas"])
            aux_auto = 1 if (umbral_aux > 0 and sub_base >= umbral_aux) else 0

            ov = ov_map.get((ck, s))
            cos = ov["cosechadores_override"] if (ov and ov["cosechadores_override"] is not None) else cos_auto
            pes = ov["pesadores_override"] if (ov and ov["pesadores_override"] is not None) else pes_auto
            sup = ov["supervisoras_override"] if (ov and ov["supervisoras_override"] is not None) else sup_auto
            staff = ov["staff_override"] if (ov and ov["staff_override"] is not None) else staff_auto
            enc = ov["encargada_override"] if (ov and ov["encargada_override"] is not None) else enc_auto
            aux = ov["aux_override"] if (ov and ov["aux_override"] is not None) else aux_auto

            total_per = int(cos + pes + sup + staff + enc + aux)
            foraneos = math.ceil(total_per * (float(cfg["pct_foraneo_objetivo"]) / 100.0))
            locales = max(0, total_per - foraneos)

            if cajas > pico_cajas:
                pico_cajas = cajas
                pico_semana = s
            if total_per > pico_personal:
                pico_personal = total_per
            if cos > pico_cosechadores:
                pico_cosechadores = int(cos)

            semanas_calc.append(
                {
                    "semana_num": s,
                    "orden_semana": _orden_semana(s),
                    "es_pico": es_pico,
                    "cajas": cajas,
                    "cosechadores": int(cos),
                    "pesadores": int(pes),
                    "supervisoras": int(sup),
                    "staff": int(staff),
                    "encargada": int(enc),
                    "aux": int(aux),
                    "total_personal": total_per,
                    "foraneos_estimados": foraneos,
                    "locales_estimados": locales,
                    "tiene_override": bool(ov),
                    "nota_override": ov["nota"] if ov else None,
                }
            )

            if s not in consolidado_map:
                consolidado_map[s] = {
                    "semana_num": s,
                    "orden_semana": _orden_semana(s),
                    "cajas_por_cultivo": {},
                    "personal_por_cultivo": {},
                    "cajas_total": 0.0,
                    "personal_total": 0,
                    "foraneos_total": 0,
                    "locales_total": 0,
                }
            cm = consolidado_map[s]
            cm["cajas_por_cultivo"][ck] = round(cm["cajas_por_cultivo"].get(ck, 0.0) + cajas, 2)
            cm["personal_por_cultivo"][ck] = cm["personal_por_cultivo"].get(ck, 0) + total_per
            cm["cajas_total"] = round(cm["cajas_total"] + cajas, 2)
            cm["personal_total"] += total_per
            cm["foraneos_total"] += foraneos
            cm["locales_total"] += locales

        cajas_totales = round(sum(x["cajas"] for x in semanas_calc), 2)
        stock_emp = empaque_stock.get(ck, 0)
        por_cultivo[ck] = {
            "config": cfg,
            "semanas_ordenadas": semanas_set,
            "modulos": [
                {
                    "modulo_etiqueta": m,
                    "cajas_por_semana": {str(k): v for k, v in matriz_modulos[m].items()},
                    "total_cajas": round(sum(matriz_modulos[m].values()), 2),
                }
                for m in modulos_set
            ],
            "semanas": semanas_calc,
            "totales": {
                "cajas_totales": cajas_totales,
                "pico_cajas": pico_cajas,
                "pico_semana": pico_semana,
                "pico_personal": pico_personal,
                "pico_cosechadores": pico_cosechadores,
                "stock_empaque_cajas": stock_emp,
                "cobertura_pico_semanas": round(stock_emp / pico_cajas, 2) if pico_cajas > 0 else 0.0,
            },
        }

    # Enriquecer bloques del Planograma con info del cultivo, plantas, rendimiento y mini-curva visual
    planograma_bloques = []
    total_plantas_rancho = 0
    total_hectareas_rancho = 0.0
    for b in bloques_rows:
        ck = b["cultivo_clave"]
        cfg_b = configs_by_crop.get(ck)
        stats = totales_por_bloque.get(
            (ck, b["modulo_etiqueta"]),
            {"total_cajas": 0.0, "semanas_activas": 0, "pico_cajas_bloque": 0.0, "pico_semana_bloque": None, "mini_curva": []},
        )
        plt = int(b.get("plantas_totales") or 0)
        ha = float(b.get("superficie_ha") or 0.0)
        total_plantas_rancho += plt
        total_hectareas_rancho += ha
        cajas_planta = round(stats["total_cajas"] / plt, 3) if plt > 0 else 0.0
        densidad_ha = round(plt / ha, 0) if ha > 0 and plt > 0 else 0
        planograma_bloques.append(
            {
                **b,
                "cultivo_nombre": cfg_b["cultivo_nombre"] if cfg_b else ck,
                "color_hex": cfg_b["color_hex"] if cfg_b else "#475569",
                "unidad_cosecha": cfg_b["unidad_cosecha"] if cfg_b else "Cajas",
                "total_cajas": stats["total_cajas"],
                "semanas_activas": stats["semanas_activas"],
                "pico_cajas_bloque": stats["pico_cajas_bloque"],
                "pico_semana_bloque": stats["pico_semana_bloque"],
                "mini_curva": stats["mini_curva"],
                "cajas_por_planta": cajas_planta,
                "densidad_plantas_ha": int(densidad_ha),
            }
        )

    consolidado = sorted(consolidado_map.values(), key=lambda x: x["orden_semana"])
    pico_rancho_personal = 0
    pico_rancho_semana: Optional[int] = None
    pico_rancho_cajas = 0.0
    semanas_villas_excedidas = 0

    for row in consolidado:
        foraneos = row["foraneos_total"]
        row["villas_capacidad"] = villas_max
        if villas_max > 0 and foraneos > villas_max:
            row["villas_estado"] = "EXCEDIDO"
            semanas_villas_excedidas += 1
        elif villas_max > 0 and foraneos >= int(villas_max * 0.85):
            row["villas_estado"] = "ALERTA"
        else:
            row["villas_estado"] = "OK"
        row["personal_activo_actual"] = personal_activo_actual
        row["deficit_superavit"] = personal_activo_actual - row["personal_total"]
        if row["personal_total"] > pico_rancho_personal:
            pico_rancho_personal = row["personal_total"]
            pico_rancho_semana = row["semana_num"]
        if row["cajas_total"] > pico_rancho_cajas:
            pico_rancho_cajas = row["cajas_total"]

    alertas_contratacion: List[Dict[str, Any]] = []
    for ck in cultivos_orden:
        cinfo = por_cultivo.get(ck)
        if not cinfo:
            continue
        sems = cinfo["semanas"]
        ant = int(cinfo["config"]["semanas_anticipacion_contratacion"])
        for i in range(1, len(sems)):
            prev_p = sems[i - 1]["total_personal"]
            curr_p = sems[i]["total_personal"]
            delta = curr_p - prev_p
            if delta >= 15:
                sem_obj = sems[i]["semana_num"]
                sem_contratar = sem_obj - ant if sem_obj > ant else 53 - (ant - sem_obj)
                alertas_contratacion.append(
                    {
                        "cultivo_clave": ck,
                        "cultivo_nombre": cinfo["config"]["cultivo_nombre"],
                        "semana_objetivo": sem_obj,
                        "semana_iniciar_contratacion": sem_contratar,
                        "personas_adicionales": delta,
                        "total_semana_objetivo": curr_p,
                        "mensaje": (
                            f"{cinfo['config']['cultivo_nombre']}: contratar +{delta} personas desde Semana {sem_contratar} "
                            f"para cubrir el salto de Semana {sem_obj} ({curr_p} personas totales)."
                        ),
                    }
                )

    return {
        "ciclo_clave": ciclo_clave,
        "rancho": rancho_info,
        "cultivos": [
            {
                "cultivo_clave": c["cultivo_clave"],
                "cultivo_nombre": c["cultivo_nombre"],
                "color_hex": c["color_hex"],
                "unidad_cosecha": c["unidad_cosecha"],
            }
            for c in cfg_rows
        ],
        "planograma": planograma_bloques,
        "resumen_rancho": {
            "personal_activo_actual": personal_activo_actual,
            "pico_rancho_personal": pico_rancho_personal,
            "pico_rancho_semana": pico_rancho_semana,
            "pico_rancho_cajas": pico_rancho_cajas,
            "villas_capacidad_max": villas_max,
            "semanas_villas_excedidas": semanas_villas_excedidas,
            "total_plantas_rancho": total_plantas_rancho,
            "total_hectareas_rancho": round(total_hectareas_rancho, 2),
        },
        "por_cultivo": por_cultivo,
        "consolidado": consolidado,
        "alertas_contratacion": alertas_contratacion[:12],
    }


@router.get("/tablero")
async def obtener_tablero_planeacion(
    ciclo_clave: str = Query("2026-2027"),
    rancho_clave: str = Query("RANCHO_PRINCIPAL"),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    return await _construir_tablero(db, ciclo_clave, rancho_clave)


@router.post("/cultivos", status_code=status.HTTP_201_CREATED)
async def crear_cultivo_planeacion(
    data: CrearCultivoIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    ck = _normalizar_clave_cultivo(data.cultivo_clave)
    notas_default = json.dumps(
        {
            "Cosechadores": {
                "momento": f"{data.semanas_anticipacion_contratacion} semana(s) antes del primer corte.",
                "caracteristicas": f"Experiencia en cosecha agrícola (preferente {data.cultivo_nombre.strip()}).",
                "local": True,
                "foraneo": True,
            },
            "Pesadores": {
                "momento": "1 semana antes del primer corte para capacitar en báscula y registro.",
                "caracteristicas": "Precisión en registro de cajas/unidades y control de tara.",
                "local": True,
                "foraneo": True,
            },
            "Supervisoras": {
                "momento": f"{data.semanas_anticipacion_contratacion} semana(s) antes del primer corte.",
                "caracteristicas": "Manejo de cuadrillas, calidad y limpieza de merma en módulo.",
                "local": True,
                "foraneo": True,
            },
        },
        ensure_ascii=False,
    )
    row = (
        await db.execute(
            text(
                """
                INSERT INTO planeacion_cosecha_config (
                    ciclo_clave, cultivo_clave, cultivo_nombre, color_hex, unidad_cosecha, activo,
                    cajas_sem_cosechador_arranque, cajas_sem_cosechador_pico,
                    semana_inicio_pico, semana_fin_pico, cajas_sem_pesador,
                    cosechadores_por_supervisora, supervisoras_minimo,
                    staff_base, encargada_mano_obra, aux_mano_obra_umbral_personas,
                    semanas_anticipacion_contratacion, pct_foraneo_objetivo, notas_puestos_json
                ) VALUES (
                    :ciclo, :ck, :cn, :col, :uni, true,
                    :ca, :cp, :sip, :sfp, :cpes,
                    :cps, :smin, :staff, :enc, :auxu,
                    :ant, :pfor, CAST(:notas AS JSONB)
                )
                ON CONFLICT (ciclo_clave, cultivo_clave) DO UPDATE SET
                    cultivo_nombre = EXCLUDED.cultivo_nombre,
                    color_hex = EXCLUDED.color_hex,
                    unidad_cosecha = EXCLUDED.unidad_cosecha,
                    activo = true,
                    actualizado_en = NOW()
                RETURNING id::text, cultivo_clave, cultivo_nombre, color_hex, unidad_cosecha
                """
            ),
            {
                "ciclo": data.ciclo_clave,
                "ck": ck,
                "cn": data.cultivo_nombre.strip(),
                "col": data.color_hex.strip(),
                "uni": data.unidad_cosecha.strip(),
                "ca": data.cajas_sem_cosechador_arranque,
                "cp": data.cajas_sem_cosechador_pico,
                "sip": data.semana_inicio_pico,
                "sfp": data.semana_fin_pico,
                "cpes": data.cajas_sem_pesador,
                "cps": data.cosechadores_por_supervisora,
                "smin": data.supervisoras_minimo,
                "staff": data.staff_base,
                "enc": data.encargada_mano_obra,
                "auxu": data.aux_mano_obra_umbral_personas,
                "ant": data.semanas_anticipacion_contratacion,
                "pfor": data.pct_foraneo_objetivo,
                "notas": notas_default,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_planeacion_cosecha", accion="CREAR_CULTIVO_PLANOGRAMA",
        tipo_entidad="planeacion_cosecha_config", id_entidad=created["id"], datos_despues=created,
    )
    await db.commit()
    return created


@router.put("/rancho-config")
async def actualizar_rancho_config(
    data: ActualizarRanchoConfigIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    row = (
        await db.execute(
            text(
                """
                INSERT INTO planograma_ranchos_ciclos (
                    rancho_clave, rancho_nombre, ciclo_clave, villas_capacidad_max, notas
                ) VALUES (:rc, :rn, :ciclo, :vmax, :notas)
                ON CONFLICT (rancho_clave, ciclo_clave) DO UPDATE SET
                    rancho_nombre = EXCLUDED.rancho_nombre,
                    villas_capacidad_max = EXCLUDED.villas_capacidad_max,
                    notas = EXCLUDED.notas,
                    actualizado_en = NOW()
                RETURNING rancho_clave, rancho_nombre, ciclo_clave, villas_capacidad_max
                """
            ),
            {
                "rc": data.rancho_clave,
                "rn": data.rancho_nombre.strip(),
                "ciclo": data.ciclo_clave,
                "vmax": data.villas_capacidad_max,
                "notas": data.notas,
            },
        )
    ).mappings().first()
    await db.commit()
    return dict(row)


@router.post("/planograma/bloque", status_code=status.HTTP_201_CREATED)
async def guardar_bloque_planograma(
    data: GuardarBloquePlanogramaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    ck = _normalizar_clave_cultivo(data.cultivo_clave)
    row = (
        await db.execute(
            text(
                """
                INSERT INTO planograma_bloques_rancho (
                    rancho_clave, ciclo_clave, modulo_etiqueta, tipo_estructura,
                    cultivo_clave, variedad, superficie_ha, plantas_totales, tuneles, estatus, notas
                ) VALUES (:rc, :ciclo, :mod, :est, :ck, :var, :ha, :plt, :tun, :st, :notas)
                ON CONFLICT (rancho_clave, ciclo_clave, modulo_etiqueta, cultivo_clave) DO UPDATE SET
                    tipo_estructura = EXCLUDED.tipo_estructura,
                    variedad = EXCLUDED.variedad,
                    superficie_ha = EXCLUDED.superficie_ha,
                    plantas_totales = EXCLUDED.plantas_totales,
                    tuneles = EXCLUDED.tuneles,
                    estatus = EXCLUDED.estatus,
                    notas = EXCLUDED.notas,
                    actualizado_en = NOW()
                RETURNING id::text, modulo_etiqueta, tipo_estructura, cultivo_clave, variedad,
                          superficie_ha::float, plantas_totales, tuneles, estatus
                """
            ),
            {
                "rc": data.rancho_clave,
                "ciclo": data.ciclo_clave,
                "mod": data.modulo_etiqueta.strip(),
                "est": data.tipo_estructura,
                "ck": ck,
                "var": data.variedad.strip() if data.variedad else None,
                "ha": data.superficie_ha,
                "plt": data.plantas_totales,
                "tun": data.tuneles,
                "st": data.estatus,
                "notas": data.notas,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_planeacion_cosecha", accion="GUARDAR_BLOQUE_PLANOGRAMA",
        tipo_entidad="planograma_bloques_rancho", id_entidad=created["id"], datos_despues=created,
    )
    await db.commit()
    return created


@router.put("/planograma/bloque/{bloque_id}/poligono")
async def guardar_poligono_bloque(
    bloque_id: str,
    data: GuardarPoligonoIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    pts = [[round(max(0.0, min(100.0, float(p[0]))), 2), round(max(0.0, min(100.0, float(p[1]))), 2)] for p in data.poligono_json if len(p) >= 2]
    if len(pts) < 3:
        raise HTTPException(status_code=400, detail="Un polígono requiere al menos 3 puntos.")
    row = (
        await db.execute(
            text(
                """
                UPDATE planograma_bloques_rancho
                   SET poligono_json = CAST(:poly AS JSONB),
                       actualizado_en = NOW()
                 WHERE id = CAST(:bid AS UUID)
                RETURNING id::text, modulo_etiqueta, cultivo_clave, poligono_json
                """
            ),
            {"bid": bloque_id, "poly": json.dumps(pts)},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Bloque del planograma no encontrado.")
    await db.commit()
    return dict(row)


@router.post("/rancho-plano")
async def subir_imagen_plano_rancho(
    rancho_clave: str = Query("RANCHO_PRINCIPAL"),
    ciclo_clave: str = Query("2026-2027"),
    archivo: UploadFile = File(...),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    raw = await archivo.read()
    if not raw or len(raw) > 15 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Imagen vacía o mayor a 15MB.")
    ext = ".png"
    fname_orig = (archivo.filename or "").lower()
    if fname_orig.endswith(".jpg") or fname_orig.endswith(".jpeg"):
        ext = ".jpg"
    elif fname_orig.endswith(".webp"):
        ext = ".webp"
    os.makedirs("/app/uploads/planos", exist_ok=True)
    safe_name = f"{re.sub(r'[^A-Za-z0-9_-]', '', rancho_clave)}_{uuid.uuid4().hex[:8]}{ext}"
    full_path = os.path.join("/app/uploads/planos", safe_name)
    with open(full_path, "wb") as fh:
        fh.write(raw)
    url = f"/api/v1/rh/planeacion-cosecha/rancho-plano/{safe_name}"
    await db.execute(
        text(
            """
            UPDATE planograma_ranchos_ciclos
               SET plano_imagen_url = :url, actualizado_en = NOW()
             WHERE rancho_clave = :rc AND ciclo_clave = :ciclo
            """
        ),
        {"url": url, "rc": rancho_clave, "ciclo": ciclo_clave},
    )
    await db.commit()
    return {"ok": True, "plano_imagen_url": url}


@router.get("/rancho-plano/{filename}")
async def obtener_imagen_plano_rancho(filename: str):
    safe = os.path.basename(filename)
    full_path = os.path.join("/app/uploads/planos", safe)
    if not os.path.isfile(full_path):
        raise HTTPException(status_code=404, detail="Imagen de plano no encontrada.")
    return FileResponse(full_path)


@router.put("/config/{cultivo_clave}")
async def actualizar_config_cultivo(
    cultivo_clave: str,
    data: ActualizarConfigCultivoIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    ck = _normalizar_clave_cultivo(cultivo_clave)
    row = (
        await db.execute(
            text(
                """
                UPDATE planeacion_cosecha_config
                   SET cajas_sem_cosechador_arranque = :ca,
                       cajas_sem_cosechador_pico = :cp,
                       semana_inicio_pico = :sip,
                       semana_fin_pico = :sfp,
                       cajas_sem_pesador = :cpes,
                       cosechadores_por_supervisora = :cps,
                       supervisoras_minimo = :smin,
                       staff_base = :staff,
                       encargada_mano_obra = :enc,
                       aux_mano_obra_umbral_personas = :auxu,
                       semanas_anticipacion_contratacion = :ant,
                       pct_foraneo_objetivo = :pfor,
                       actualizado_en = NOW()
                 WHERE ciclo_clave = :ciclo AND cultivo_clave = :ck
                RETURNING id::text, cultivo_clave, cultivo_nombre
                """
            ),
            {
                "ciclo": data.ciclo_clave,
                "ck": ck,
                "ca": data.cajas_sem_cosechador_arranque,
                "cp": data.cajas_sem_cosechador_pico,
                "sip": data.semana_inicio_pico,
                "sfp": data.semana_fin_pico,
                "cpes": data.cajas_sem_pesador,
                "cps": data.cosechadores_por_supervisora,
                "smin": data.supervisoras_minimo,
                "staff": data.staff_base,
                "enc": data.encargada_mano_obra,
                "auxu": data.aux_mano_obra_umbral_personas,
                "ant": data.semanas_anticipacion_contratacion,
                "pfor": data.pct_foraneo_objetivo,
            },
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Configuración de cultivo no encontrada.")
    await registrar_auditoria(
        db, actor, modulo="rh_planeacion_cosecha", accion="ACTUALIZAR_CONFIG_CULTIVO",
        tipo_entidad="planeacion_cosecha_config", id_entidad=row["id"], datos_despues=data.model_dump(),
    )
    await db.commit()
    return {"ok": True, "cultivo": dict(row)}


@router.post("/curva/{cultivo_clave}/celda")
async def guardar_celda_curva(
    cultivo_clave: str,
    data: GuardarCeldaCurvaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    ck = _normalizar_clave_cultivo(cultivo_clave)
    mod = data.modulo_etiqueta.strip()
    if data.cajas_proyectadas <= 0:
        await db.execute(
            text(
                """
                DELETE FROM planeacion_cosecha_curva_modulos
                WHERE ciclo_clave = :ciclo AND cultivo_clave = :ck
                  AND modulo_etiqueta = :mod AND semana_num = :sem
                """
            ),
            {"ciclo": data.ciclo_clave, "ck": ck, "mod": mod, "sem": data.semana_num},
        )
    else:
        await db.execute(
            text(
                """
                INSERT INTO planeacion_cosecha_curva_modulos (
                    ciclo_clave, cultivo_clave, modulo_etiqueta, semana_num, orden_semana, cajas_proyectadas
                ) VALUES (:ciclo, :ck, :mod, :sem, :ord, :cajas)
                ON CONFLICT (ciclo_clave, cultivo_clave, modulo_etiqueta, semana_num)
                DO UPDATE SET cajas_proyectadas = EXCLUDED.cajas_proyectadas
                """
            ),
            {
                "ciclo": data.ciclo_clave,
                "ck": ck,
                "mod": mod,
                "sem": data.semana_num,
                "ord": _orden_semana(data.semana_num),
                "cajas": data.cajas_proyectadas,
            },
        )
        # Asegurar que el modulo exista tambien en el Planograma Visual
        await db.execute(
            text(
                """
                INSERT INTO planograma_bloques_rancho (
                    rancho_clave, ciclo_clave, modulo_etiqueta, tipo_estructura, cultivo_clave, estatus
                ) VALUES ('RANCHO_PRINCIPAL', :ciclo, :mod, 'INVERNADERO', :ck, 'ACTIVO')
                ON CONFLICT (rancho_clave, ciclo_clave, modulo_etiqueta, cultivo_clave) DO NOTHING
                """
            ),
            {"ciclo": data.ciclo_clave, "mod": mod, "ck": ck},
        )
    await db.commit()
    return {"ok": True, "cultivo_clave": ck, "modulo_etiqueta": mod, "semana_num": data.semana_num}


@router.put("/override/{cultivo_clave}/{semana_num}")
async def guardar_override_semana(
    cultivo_clave: str,
    semana_num: int,
    data: GuardarOverrideSemanaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    ck = _normalizar_clave_cultivo(cultivo_clave)
    if not (1 <= semana_num <= 53):
        raise HTTPException(status_code=400, detail="Semana inválida (1–53).")

    all_none = all(
        v is None
        for v in (
            data.cosechadores_override,
            data.pesadores_override,
            data.supervisoras_override,
            data.staff_override,
            data.encargada_override,
            data.aux_override,
        )
    )
    if all_none:
        await db.execute(
            text(
                """
                DELETE FROM planeacion_cosecha_overrides
                WHERE ciclo_clave = :ciclo AND cultivo_clave = :ck AND semana_num = :sem
                """
            ),
            {"ciclo": data.ciclo_clave, "ck": ck, "sem": semana_num},
        )
    else:
        await db.execute(
            text(
                """
                INSERT INTO planeacion_cosecha_overrides (
                    ciclo_clave, cultivo_clave, semana_num,
                    cosechadores_override, pesadores_override, supervisoras_override,
                    staff_override, encargada_override, aux_override, nota
                ) VALUES (:ciclo, :ck, :sem, :cos, :pes, :sup, :stf, :enc, :aux, :nota)
                ON CONFLICT (ciclo_clave, cultivo_clave, semana_num)
                DO UPDATE SET
                    cosechadores_override = EXCLUDED.cosechadores_override,
                    pesadores_override = EXCLUDED.pesadores_override,
                    supervisoras_override = EXCLUDED.supervisoras_override,
                    staff_override = EXCLUDED.staff_override,
                    encargada_override = EXCLUDED.encargada_override,
                    aux_override = EXCLUDED.aux_override,
                    nota = EXCLUDED.nota
                """
            ),
            {
                "ciclo": data.ciclo_clave,
                "ck": ck,
                "sem": semana_num,
                "cos": data.cosechadores_override,
                "pes": data.pesadores_override,
                "sup": data.supervisoras_override,
                "stf": data.staff_override,
                "enc": data.encargada_override,
                "aux": data.aux_override,
                "nota": data.nota,
            },
        )
    await db.commit()
    return {"ok": True, "cultivo_clave": ck, "semana_num": semana_num}


@router.post("/curva/{cultivo_clave}/importar-excel")
async def importar_curva_excel(
    cultivo_clave: str,
    ciclo_clave: str = Query("2026-2027"),
    modo: str = Query("TODOS"),
    modulo_destino: Optional[str] = Query(None),
    archivo: UploadFile = File(...),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    ck = _normalizar_clave_cultivo(cultivo_clave)
    modo_norm = modo.strip().upper()
    if modo_norm not in ("TODOS", "MODULO"):
        raise HTTPException(status_code=400, detail="Modo inválido. Usa TODOS o MODULO.")
    if modo_norm == "MODULO" and (not modulo_destino or not modulo_destino.strip()):
        raise HTTPException(status_code=400, detail="Indica el nombre del módulo a importar.")

    raw = await archivo.read()
    if not raw or len(raw) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Archivo Excel vacío o demasiado grande (>10MB).")

    try:
        wb = load_workbook(io.BytesIO(raw), data_only=True)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"No se pudo leer el Excel (.xlsx): {exc}")

    chosen_sheet = None
    header_row_idx = None
    week_cols: Dict[int, int] = {}
    mod_col_idx = 0

    for ws in wb.worksheets:
        for r_idx, row in enumerate(ws.iter_rows(min_row=1, max_row=15, values_only=True), start=1):
            found_weeks: Dict[int, int] = {}
            found_mod_col = None
            for c_idx, val in enumerate(row):
                if isinstance(val, str) and "mod" in val.strip().lower():
                    found_mod_col = c_idx
                elif isinstance(val, (int, float)) and not isinstance(val, bool):
                    iv = int(val)
                    if 1 <= iv <= 53 and float(iv) == float(val):
                        found_weeks[c_idx] = iv
            if len(found_weeks) >= 4:
                chosen_sheet = ws
                header_row_idx = r_idx
                week_cols = found_weeks
                mod_col_idx = found_mod_col if found_mod_col is not None else max(0, min(found_weeks.keys()) - 1)
                break
        if chosen_sheet is not None:
            break

    if chosen_sheet is None or header_row_idx is None:
        raise HTTPException(
            status_code=422,
            detail="No se encontró una fila con números de semana (1–53) y columna de Módulo en el Excel.",
        )

    if modo_norm == "TODOS":
        await db.execute(
            text("DELETE FROM planeacion_cosecha_curva_modulos WHERE ciclo_clave = :ciclo AND cultivo_clave = :ck"),
            {"ciclo": ciclo_clave, "ck": ck},
        )
    else:
        await db.execute(
            text(
                """
                DELETE FROM planeacion_cosecha_curva_modulos
                WHERE ciclo_clave = :ciclo AND cultivo_clave = :ck AND modulo_etiqueta = :mod
                """
            ),
            {"ciclo": ciclo_clave, "ck": ck, "mod": modulo_destino.strip()},
        )

    registros = 0
    mod_counter: Dict[str, int] = {}
    for row in chosen_sheet.iter_rows(min_row=header_row_idx + 1, max_row=header_row_idx + 100, values_only=True):
        raw_mod = row[mod_col_idx] if mod_col_idx < len(row) else None
        if raw_mod is None or str(raw_mod).strip() == "":
            continue
        mod_str = str(raw_mod).strip()
        low = mod_str.lower()
        if any(k in low for k in ("total", "cosechador", "pesador", "supervisor", "staff")):
            break

        if modo_norm == "MODULO":
            etiqueta = modulo_destino.strip()
        else:
            mod_counter[mod_str] = mod_counter.get(mod_str, 0) + 1
            etiqueta = mod_str if mod_counter[mod_str] == 1 else f"{mod_str} (Bloque {mod_counter[mod_str]})"
            if not etiqueta.lower().startswith("mód") and not etiqueta.lower().startswith("mod") and not etiqueta.lower().startswith("macro"):
                etiqueta = f"Módulo {etiqueta}"

        inserted_any = False
        for c_idx, sem in week_cols.items():
            if c_idx >= len(row):
                continue
            val = row[c_idx]
            if isinstance(val, (int, float)) and not isinstance(val, bool) and float(val) > 0:
                await db.execute(
                    text(
                        """
                        INSERT INTO planeacion_cosecha_curva_modulos (
                            ciclo_clave, cultivo_clave, modulo_etiqueta, semana_num, orden_semana, cajas_proyectadas
                        ) VALUES (:ciclo, :ck, :mod, :sem, :ord, :cajas)
                        ON CONFLICT (ciclo_clave, cultivo_clave, modulo_etiqueta, semana_num)
                        DO UPDATE SET cajas_proyectadas = EXCLUDED.cajas_proyectadas
                        """
                    ),
                    {
                        "ciclo": ciclo_clave,
                        "ck": ck,
                        "mod": etiqueta[:50],
                        "sem": sem,
                        "ord": _orden_semana(sem),
                        "cajas": round(float(val), 2),
                    },
                )
                registros += 1
                inserted_any = True

        if inserted_any:
            await db.execute(
                text(
                    """
                    INSERT INTO planograma_bloques_rancho (
                        rancho_clave, ciclo_clave, modulo_etiqueta, tipo_estructura, cultivo_clave, estatus
                    ) VALUES ('RANCHO_PRINCIPAL', :ciclo, :mod, 'INVERNADERO', :ck, 'ACTIVO')
                    ON CONFLICT (rancho_clave, ciclo_clave, modulo_etiqueta, cultivo_clave) DO NOTHING
                    """
                ),
                {"ciclo": ciclo_clave, "mod": etiqueta[:50], "ck": ck},
            )
            if modo_norm == "MODULO":
                break

    await registrar_auditoria(
        db, actor, modulo="rh_planeacion_cosecha", accion="IMPORTAR_CURVA_EXCEL",
        tipo_entidad="planeacion_cosecha_curva_modulos", id_entidad=f"{ciclo_clave}:{ck}:{modo_norm}",
        datos_despues={"hoja": chosen_sheet.title, "modo": modo_norm, "celdas_importadas": registros},
    )
    await db.commit()
    return {"ok": True, "cultivo_clave": ck, "modo": modo_norm, "hoja": chosen_sheet.title, "celdas_importadas": registros}


@router.post("/generar-requisiciones", status_code=status.HTTP_201_CREATED)
async def generar_requisiciones_desde_planeacion(
    data: GenerarRequisicionesDesdePlanIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    ck = _normalizar_clave_cultivo(data.cultivo_clave)
    tablero = await _construir_tablero(db, data.ciclo_clave)
    cinfo = tablero["por_cultivo"].get(ck)
    if not cinfo:
        raise HTTPException(status_code=404, detail="Cultivo no encontrado en planeación.")
    sem_row = next((s for s in cinfo["semanas"] if s["semana_num"] == data.semana_objetivo), None)
    if not sem_row:
        raise HTTPException(status_code=404, detail=f"No hay proyección para Semana {data.semana_objetivo}.")

    cultivo_nom = cinfo["config"]["cultivo_nombre"]
    ant = int(cinfo["config"]["semanas_anticipacion_contratacion"])
    sol_nom = (actor.nombre_completo or actor.username).strip()

    puestos_a_pedir = [
        (f"Cosechador {cultivo_nom}", sem_row["cosechadores"], "DESTAJO"),
        (f"Pesador {cultivo_nom}", sem_row["pesadores"], "JORNAL"),
        (f"Supervisora de Cosecha {cultivo_nom}", sem_row["supervisoras"], "SUELDO_FIJO"),
    ]
    creadas = []
    for puesto_nom, cant, esq_default in puestos_a_pedir:
        if cant <= 0:
            continue
        folio = f"REQ-{date.today().strftime('%Y%m%d')}-{uuid.uuid4().hex[:4].upper()}"
        esq = "ESPECIAL_EFECTIVO" if data.circuito_pago == "ESPECIAL_CONTABILIDAD" else esq_default
        just = (
            f"Generada desde Planograma {data.ciclo_clave} ({cultivo_nom}) para Semana {data.semana_objetivo} "
            f"({sem_row['cajas']:,.0f} {cinfo['config']['unidad_cosecha']}). Anticipación recomendada: {ant} semana(s) antes."
        )
        row = (
            await db.execute(
                text(
                    """
                    INSERT INTO rh_requisiciones_personal (
                        folio, empresa_clave, area_funcional, puesto_nombre, cantidad_vacantes,
                        circuito_pago, esquema_pago, justificacion, solicitante_nombre, estatus
                    ) VALUES (
                        :folio, :emp, 'COSECHA', :puesto, :cant,
                        :circ, :esq, :just, :sol, 'PENDIENTE_AUTORIZACION'
                    )
                    RETURNING id::text, folio, puesto_nombre, cantidad_vacantes, circuito_pago, estatus
                    """
                ),
                {
                    "folio": folio,
                    "emp": data.empresa_clave,
                    "puesto": puesto_nom,
                    "cant": int(cant),
                    "circ": data.circuito_pago,
                    "esq": esq,
                    "just": just,
                    "sol": sol_nom,
                },
            )
        ).mappings().first()
        creadas.append(dict(row))

    await registrar_auditoria(
        db, actor, modulo="rh_planeacion_cosecha", accion="GENERAR_REQUISICIONES_F01",
        tipo_entidad="rh_requisiciones_personal", id_entidad=f"{data.ciclo_clave}:{ck}:S{data.semana_objetivo}",
        datos_despues={"creadas": creadas},
    )
    await db.commit()
    return {"ok": True, "creadas": creadas, "total": len(creadas)}
