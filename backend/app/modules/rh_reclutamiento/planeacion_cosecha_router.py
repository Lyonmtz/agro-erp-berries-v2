from datetime import date
import io
import math
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from openpyxl import load_workbook
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.database import get_db
from app.core.security import AuthenticatedActor, require_permission

router = APIRouter(prefix="/api/v1/rh/planeacion-cosecha", tags=["RH Planeacion Cosecha Cultivos"])

CULTIVOS_VALIDOS = ("FRAMB", "ARAND", "FRESA")
VILLAS_CAPACIDAD_MAX = 160


def _orden_semana(sem: int) -> int:
    return sem if sem >= 26 else sem + 53


def _es_semana_pico(sem: int, inicio: int, fin: int) -> bool:
    o_s = _orden_semana(sem)
    o_i = _orden_semana(inicio)
    o_f = _orden_semana(fin)
    return o_i <= o_s <= o_f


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
    cultivo_clave: str = Field(..., pattern="^(FRAMB|ARAND|FRESA)$")
    semana_objetivo: int = Field(..., ge=1, le=53)
    empresa_clave: str = Field("NFA", pattern="^(NFA|BIO)$")
    circuito_pago: str = Field("IMSS_MERQRY", pattern="^(IMSS_MERQRY|ESPECIAL_CONTABILIDAD)$")


async def _construir_tablero(db: AsyncSession, ciclo_clave: str) -> Dict[str, Any]:
    cfg_rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    id::text, ciclo_clave, cultivo_clave, cultivo_nombre,
                    cajas_sem_cosechador_arranque::float, cajas_sem_cosechador_pico::float,
                    semana_inicio_pico, semana_fin_pico, cajas_sem_pesador::float,
                    cosechadores_por_supervisora, supervisoras_minimo,
                    staff_base, encargada_mano_obra, aux_mano_obra_umbral_personas,
                    semanas_anticipacion_contratacion, pct_foraneo_objetivo::float,
                    notas_puestos_json, actualizado_en::text
                FROM planeacion_cosecha_config
                WHERE ciclo_clave = :ciclo
                ORDER BY CASE cultivo_clave WHEN 'FRAMB' THEN 1 WHEN 'ARAND' THEN 2 ELSE 3 END
                """
            ),
            {"ciclo": ciclo_clave},
        )
    ]
    configs_by_crop = {c["cultivo_clave"]: c for c in cfg_rows}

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

    # Personal activo actual en RH (para comparar deficit/superavit)
    activos_row = (
        await db.execute(
            text("SELECT COUNT(*) AS cnt FROM relaciones_laborales WHERE estatus = 'ACTIVO'")
        )
    ).mappings().first()
    personal_activo_actual = int(activos_row["cnt"]) if activos_row else 0

    # Inventario actual de empaques por cultivo (desde kardex 0037)
    empaque_stock: Dict[str, int] = {"FRAMB": 0, "ARAND": 0, "FRESA": 0}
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
                if m["cultivo_codigo"] in empaque_stock:
                    empaque_stock[m["cultivo_codigo"]] = max(0, int(m["stock"]))
    except Exception:
        pass

    por_cultivo: Dict[str, Any] = {}
    consolidado_map: Dict[int, Dict[str, Any]] = {}

    for ck in CULTIVOS_VALIDOS:
        cfg = configs_by_crop.get(ck)
        if not cfg:
            continue

        crop_cells = [r for r in curva_rows if r["cultivo_clave"] == ck]
        modulos_set = sorted({r["modulo_etiqueta"] for r in crop_cells})
        semanas_set = sorted({int(r["semana_num"]) for r in crop_cells}, key=_orden_semana)

        # Matriz por modulo
        matriz_modulos: Dict[str, Dict[int, float]] = {m: {} for m in modulos_set}
        cajas_por_sem: Dict[int, float] = {s: 0.0 for s in semanas_set}
        for cell in crop_cells:
            s = int(cell["semana_num"])
            val = float(cell["cajas_proyectadas"])
            matriz_modulos[cell["modulo_etiqueta"]][s] = val
            cajas_por_sem[s] = round(cajas_por_sem.get(s, 0.0) + val, 2)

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

            # Acumular consolidado del rancho
            if s not in consolidado_map:
                consolidado_map[s] = {
                    "semana_num": s,
                    "orden_semana": _orden_semana(s),
                    "cajas_framb": 0.0,
                    "cajas_arand": 0.0,
                    "cajas_fresa": 0.0,
                    "cajas_total": 0.0,
                    "personal_framb": 0,
                    "personal_arand": 0,
                    "personal_fresa": 0,
                    "personal_total": 0,
                    "foraneos_total": 0,
                    "locales_total": 0,
                }
            cm = consolidado_map[s]
            cm[f"cajas_{ck.lower()}"] = round(cm[f"cajas_{ck.lower()}"] + cajas, 2)
            cm["cajas_total"] = round(cm["cajas_total"] + cajas, 2)
            cm[f"personal_{ck.lower()}"] += total_per
            cm["personal_total"] += total_per
            cm["foraneos_total"] += foraneos
            cm["locales_total"] += locales

        cajas_totales = round(sum(x["cajas"] for x in semanas_calc), 2)
        stock_emp = empaque_stock.get(ck, 0)
        por_cultivo[ck] = {
            "config": cfg,
            "modulos": [
                {
                    "modulo_etiqueta": m,
                    "cajas_por_semana": matriz_modulos[m],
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

    consolidado = sorted(consolidado_map.values(), key=lambda x: x["orden_semana"])
    pico_rancho_personal = 0
    pico_rancho_semana: Optional[int] = None
    pico_rancho_cajas = 0.0
    semanas_villas_excedidas = 0

    for row in consolidado:
        foraneos = row["foraneos_total"]
        row["villas_capacidad"] = VILLAS_CAPACIDAD_MAX
        if foraneos > VILLAS_CAPACIDAD_MAX:
            row["villas_estado"] = "EXCEDIDO"
            semanas_villas_excedidas += 1
        elif foraneos >= int(VILLAS_CAPACIDAD_MAX * 0.85):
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

    # Alertas de saltos fuertes de contratacion (considerando anticipacion)
    alertas_contratacion: List[Dict[str, Any]] = []
    for ck in CULTIVOS_VALIDOS:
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
        "resumen_rancho": {
            "personal_activo_actual": personal_activo_actual,
            "pico_rancho_personal": pico_rancho_personal,
            "pico_rancho_semana": pico_rancho_semana,
            "pico_rancho_cajas": pico_rancho_cajas,
            "villas_capacidad_max": VILLAS_CAPACIDAD_MAX,
            "semanas_villas_excedidas": semanas_villas_excedidas,
        },
        "por_cultivo": por_cultivo,
        "consolidado": consolidado,
        "alertas_contratacion": alertas_contratacion[:12],
    }


@router.get("/tablero")
async def obtener_tablero_planeacion(
    ciclo_clave: str = Query("2026-2027"),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    return await _construir_tablero(db, ciclo_clave)


@router.put("/config/{cultivo_clave}")
async def actualizar_config_cultivo(
    cultivo_clave: str,
    data: ActualizarConfigCultivoIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    ck = cultivo_clave.strip().upper()
    if ck not in CULTIVOS_VALIDOS:
        raise HTTPException(status_code=400, detail="Cultivo inválido. Usa FRAMB, ARAND o FRESA.")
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
    ck = cultivo_clave.strip().upper()
    if ck not in CULTIVOS_VALIDOS:
        raise HTTPException(status_code=400, detail="Cultivo inválido.")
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
    ck = cultivo_clave.strip().upper()
    if ck not in CULTIVOS_VALIDOS or not (1 <= semana_num <= 53):
        raise HTTPException(status_code=400, detail="Cultivo o semana inválidos.")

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
    reemplazar: bool = Query(True),
    archivo: UploadFile = File(...),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    ck = cultivo_clave.strip().upper()
    if ck not in CULTIVOS_VALIDOS:
        raise HTTPException(status_code=400, detail="Cultivo inválido.")
    raw = await archivo.read()
    if not raw or len(raw) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Archivo Excel vacío o demasiado grande (>10MB).")

    try:
        wb = load_workbook(io.BytesIO(raw), data_only=True)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"No se pudo leer el Excel (.xlsx): {exc}")

    # Buscar la hoja que tenga encabezado con numeros de semana (1..53) y columna Modulo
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

    if reemplazar:
        await db.execute(
            text("DELETE FROM planeacion_cosecha_curva_modulos WHERE ciclo_clave = :ciclo AND cultivo_clave = :ck"),
            {"ciclo": ciclo_clave, "ck": ck},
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
        mod_counter[mod_str] = mod_counter.get(mod_str, 0) + 1
        etiqueta = mod_str if mod_counter[mod_str] == 1 else f"{mod_str} (Bloque {mod_counter[mod_str]})"
        if not etiqueta.lower().startswith("mód") and not etiqueta.lower().startswith("mod"):
            etiqueta = f"Módulo {etiqueta}"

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

    await registrar_auditoria(
        db, actor, modulo="rh_planeacion_cosecha", accion="IMPORTAR_CURVA_EXCEL",
        tipo_entidad="planeacion_cosecha_curva_modulos", id_entidad=f"{ciclo_clave}:{ck}",
        datos_despues={"hoja": chosen_sheet.title, "celdas_importadas": registros},
    )
    await db.commit()
    return {"ok": True, "cultivo_clave": ck, "hoja": chosen_sheet.title, "celdas_importadas": registros}


@router.post("/generar-requisiciones", status_code=status.HTTP_201_CREATED)
async def generar_requisiciones_desde_planeacion(
    data: GenerarRequisicionesDesdePlanIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    tablero = await _construir_tablero(db, data.ciclo_clave)
    cinfo = tablero["por_cultivo"].get(data.cultivo_clave)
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
            f"Generada desde Planeación {data.ciclo_clave} ({cultivo_nom}) para Semana {data.semana_objetivo} "
            f"({sem_row['cajas']:,.0f} cajas). Anticipación recomendada: {ant} semana(s) antes."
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
        tipo_entidad="rh_requisiciones_personal", id_entidad=f"{data.ciclo_clave}:{data.cultivo_clave}:S{data.semana_objetivo}",
        datos_despues={"creadas": creadas},
    )
    await db.commit()
    return {"ok": True, "creadas": creadas, "total": len(creadas)}
