"""
Importador idempotente y motor analítico del archivo Excel de Cosecha Frambuesa Ciclo 2025-2026:
  1. Hoja 'RANKING ' (S22-S37): 96 cosechadores/apoyo con cajas semana a semana.
  2. Hojas diarias 'SEM 35', 'SEM 36', 'SEM 37': extrae asistencia diaria Lunes-Domingo,
     DOMINGOS TRABAJADOS, cajas en domingo, promedio diario y cumplimiento de meta (14 cajas/día).
  3. Cruce contra personas activas REALES (es_sintetico = FALSE):
     - Quien ya está ACTIVO en la base REAL queda marcado como ACTIVO_EN_PLANTILLA (YA_ACTIVO).
     - TODO cosechador que NO está en la base REAL se considera PROSPECTO en solicitudes_empleo,
       calculando qué datos y documentos tiene/le faltan, su Score de Recontratación (0-100) y
       la recomendación para RH (LLAMAR_YA_TOP, LLAMAR_CONFIABLE, EVALUAR_POCA_ESTANCIA,
       NO_RECOMENDABLE_ABANDONO).
  4. Hojas 'RESULTADOS CAÑA LARGA' (S04-S19) y 'RESULTADOS PRIMO CAÑA' (S22-S37):
     resumen histórico semanal en prod_historico_cosecha_semanal_2026.

Uso:
  python -m scripts.importar_cosecha_historica_2026 --excel /tmp/cosecha_2025_2026.xlsx
"""

from __future__ import annotations

import argparse
import asyncio
import json
import re
import unicodedata
from typing import Any, Dict, List, Optional, Tuple

import openpyxl
from sqlalchemy import text

from app.core.database import AsyncSessionLocal

CURP_REGEX = re.compile(r"^[A-Z]{4}\d{6}[HM][A-Z]{5}[0-9A-Z]\d$")


def normalize_text(value: Any) -> str:
    if value is None:
        return ""
    raw = unicodedata.normalize("NFKD", str(value)).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"\s+", " ", raw.upper().strip())


def parse_float(value: Any) -> float:
    if value is None or value == "":
        return 0.0
    try:
        return round(float(value), 2)
    except (ValueError, TypeError):
        return 0.0


def parse_daily_sheets(wb) -> Dict[str, Dict[str, Any]]:
    """Extrae desempeño diario L-D y domingos trabajados de SEM 35, SEM 36, SEM 37."""
    daily_by_name: Dict[str, Dict[str, Any]] = {}

    for sheet_name in ("SEM 35", "SEM 36", "SEM 37"):
        if sheet_name not in wb.sheetnames:
            continue
        ws = wb[sheet_name]
        # Buscar fila de encabezados con NOMBRES y DOMINGO
        hdr_row = None
        col_map: Dict[str, int] = {}
        for r in range(1, min(ws.max_row + 1, 15)):
            row_vals = [normalize_text(ws.cell(r, c).value) for c in range(1, min(ws.max_column + 1, 20))]
            if "NOMBRES" in row_vals or "NOMBRE" in row_vals:
                hdr_row = r
                for idx, val in enumerate(row_vals, start=1):
                    if val in ("NOMBRES", "NOMBRE"):
                        col_map["NOMBRE"] = idx
                    elif val == "LUNES":
                        col_map["LUN"] = idx
                    elif val == "MARTES":
                        col_map["MAR"] = idx
                    elif val == "MIERCOLES":
                        col_map["MIE"] = idx
                    elif val == "JUEVES":
                        col_map["JUE"] = idx
                    elif val == "VIERNES":
                        col_map["VIE"] = idx
                    elif val == "SABADO":
                        col_map["SAB"] = idx
                    elif val == "DOMINGO":
                        col_map["DOM"] = idx
                break
        if not hdr_row or "NOMBRE" not in col_map:
            continue

        day_keys = [k for k in ("LUN", "MAR", "MIE", "JUE", "VIE", "SAB", "DOM") if k in col_map]
        for r in range(hdr_row + 1, ws.max_row + 1):
            raw_name = ws.cell(r, col_map["NOMBRE"]).value
            if not raw_name or not str(raw_name).strip():
                continue
            n_key = normalize_text(raw_name)
            if n_key in ("TOTAL", "TOTALES", "NOMBRES", "NOMBRE"):
                continue

            entry = daily_by_name.setdefault(
                n_key,
                {
                    "domingos_trabajados": 0,
                    "cajas_en_domingos": 0.0,
                    "dias_trabajados": 0,
                    "descansos_faltas": 0,
                    "cajas_dias_muestra": 0.0,
                    "semanas": {},
                },
            )
            if sheet_name in entry["semanas"]:
                continue
            sem_dict: Dict[str, Any] = {}
            for dk in day_keys:
                v = ws.cell(r, col_map[dk]).value
                if isinstance(v, (int, float)) and v > 0:
                    val_f = round(float(v), 2)
                    sem_dict[dk] = val_f
                    entry["dias_trabajados"] += 1
                    entry["cajas_dias_muestra"] += val_f
                    if dk == "DOM":
                        entry["domingos_trabajados"] += 1
                        entry["cajas_en_domingos"] += val_f
                elif isinstance(v, str) and v.strip():
                    txt = normalize_text(v)
                    if any(w in txt for w in ("DESCANSO", "FALTA", "PERMISO", "INCAP", "BAJA")):
                        sem_dict[dk] = txt
                        entry["descansos_faltas"] += 1
            if sem_dict:
                entry["semanas"][sheet_name] = sem_dict

    return daily_by_name


def parse_ranking_sheet(ws, daily_by_name: Dict[str, Dict[str, Any]]) -> List[Dict[str, Any]]:
    headers = [ws.cell(1, c).value for c in range(1, ws.max_column + 1)]
    week_cols: List[Tuple[int, str]] = []
    for idx, h in enumerate(headers, start=1):
        h_norm = normalize_text(h)
        m = re.match(r"SEMANA\s*(\d+)", h_norm)
        if m:
            week_cols.append((idx, f"S{int(m.group(1)):02d}"))

    records: List[Dict[str, Any]] = []
    for r in range(2, ws.max_row + 1):
        nombre_raw = ws.cell(r, 5).value
        if not nombre_raw or not str(nombre_raw).strip():
            continue
        nombre_clean = re.sub(r"\s+", " ", str(nombre_raw).strip())
        nombre_norm = normalize_text(nombre_clean)

        id_val = ws.cell(r, 2).value
        if isinstance(id_val, (int, float)):
            merqry_id = str(int(id_val))
        elif id_val and str(id_val).strip():
            merqry_id = str(id_val).strip()
        else:
            merqry_id = None

        curp_raw = normalize_text(ws.cell(r, 3).value)
        curp_valid: Optional[str] = None
        curp_obs: Optional[str] = None
        if not curp_raw:
            curp_obs = "SIN_CURP"
        elif CURP_REGEX.match(curp_raw):
            curp_valid = curp_raw
        else:
            curp_obs = curp_raw[:120]

        puesto_raw = re.sub(r"\s+", " ", str(ws.cell(r, 4).value or "COSECHADOR").strip())
        es_abandono = "ABANDONO" in puesto_raw.upper()

        cajas_sem: Dict[str, float] = {}
        semanas_activas = 0
        primera_sem: Optional[str] = None
        ultima_sem: Optional[str] = None
        mejor_sem: Optional[str] = None
        max_sem = 0.0
        suma_semanas = 0.0
        for col_idx, sem_key in week_cols:
            val = parse_float(ws.cell(r, col_idx).value)
            cajas_sem[sem_key] = val
            suma_semanas += val
            if val > 0:
                semanas_activas += 1
                if primera_sem is None:
                    primera_sem = sem_key
                ultima_sem = sem_key
                if val > max_sem:
                    max_sem = val
                    mejor_sem = sem_key

        total_col = parse_float(ws.cell(r, 22).value) if ws.max_column >= 22 else 0.0
        total_cajas = total_col if total_col > 0 else round(suma_semanas, 2)
        promedio = round(total_cajas / semanas_activas, 2) if semanas_activas > 0 else 0.0

        daily = daily_by_name.get(nombre_norm, {})
        domingos_trab = int(daily.get("domingos_trabajados", 0))
        cajas_dom = round(float(daily.get("cajas_en_domingos", 0.0)), 2)
        dias_muestra = int(daily.get("dias_trabajados", 0))
        desc_muestra = int(daily.get("descansos_faltas", 0))
        prom_dia = (
            round(float(daily.get("cajas_dias_muestra", 0.0)) / dias_muestra, 2)
            if dias_muestra > 0
            else round(promedio / 6.0, 2)
        )
        cumple_meta_14 = prom_dia >= 14.0

        # Score compuesto de recontratación (0-100)
        if es_abandono:
            score = 0
        else:
            pts_prod = min(40, int((promedio / 160.0) * 40))
            pts_estancia = min(25, int((semanas_activas / 12.0) * 25))
            pts_dom = 20 if domingos_trab >= 2 else (12 if domingos_trab == 1 else 0)
            pts_meta = 15 if cumple_meta_14 else int((prom_dia / 14.0) * 10)
            score = max(0, min(100, pts_prod + pts_estancia + pts_dom + pts_meta))

        records.append(
            {
                "merqry_id": merqry_id,
                "curp": curp_valid,
                "curp_observacion": curp_obs,
                "puesto_historico": puesto_raw,
                "es_abandono": es_abandono,
                "nombre_completo": nombre_clean,
                "nombre_normalizado": nombre_norm,
                "cajas_por_semana_json": cajas_sem,
                "total_cajas": total_cajas,
                "semanas_activas": semanas_activas,
                "primera_semana": primera_sem,
                "ultima_semana": ultima_sem,
                "promedio_semanal": promedio,
                "mejor_semana": mejor_sem,
                "max_cajas_semana": max_sem,
                "domingos_trabajados": domingos_trab,
                "cajas_en_domingos": cajas_dom,
                "dias_trabajados_muestra": dias_muestra,
                "descansos_faltas_muestra": desc_muestra,
                "promedio_cajas_dia": prom_dia,
                "cumple_meta_14_dia": cumple_meta_14,
                "score_recontratacion": score,
                "detalle_diario_json": daily.get("semanas", {}),
            }
        )

    records.sort(key=lambda x: (-x["total_cajas"], x["nombre_normalizado"]))
    for pos, rec in enumerate(records, start=1):
        rec["ranking_posicion"] = pos
    return records


def parse_resultados_sheet(ws, etapa: str) -> List[Dict[str, Any]]:
    results: List[Dict[str, Any]] = []
    for c in range(2, ws.max_column + 1):
        hdr = normalize_text(ws.cell(2, c).value)
        m = re.match(r"SEMANA\s*(\d+)", hdr)
        if not m:
            continue
        sem = int(m.group(1))
        nac6 = parse_float(ws.cell(3, c).value)
        exp6 = parse_float(ws.cell(4, c).value)
        exp12 = parse_float(ws.cell(5, c).value)
        tot = parse_float(ws.cell(6, c).value)
        proy = parse_float(ws.cell(7, c).value)
        if tot == 0 and proy == 0 and nac6 == 0 and exp6 == 0 and exp12 == 0:
            continue
        results.append(
            {
                "etapa": etapa,
                "semana_iso": sem,
                "cajas_nacional_6oz": nac6,
                "cajas_exportacion_6oz": exp6,
                "cajas_exportacion_12oz": exp12,
                "total_cajas_real": tot,
                "cajas_proyectadas": proy,
            }
        )
    return results


async def run_import(excel_path: str, dry_run: bool = False) -> Dict[str, Any]:
    wb = openpyxl.load_workbook(excel_path, data_only=True)
    ranking_sheet_name = next((s for s in wb.sheetnames if s.strip().upper() == "RANKING"), None)
    if not ranking_sheet_name:
        raise ValueError(f"No se encontró la hoja RANKING en {excel_path}. Hojas: {wb.sheetnames}")

    daily_by_name = parse_daily_sheets(wb)
    ranking_rows = parse_ranking_sheet(wb[ranking_sheet_name], daily_by_name)
    weekly_rows: List[Dict[str, Any]] = []
    if "RESULTADOS CAÑA LARGA" in wb.sheetnames:
        weekly_rows.extend(parse_resultados_sheet(wb["RESULTADOS CAÑA LARGA"], "CANA_LARGA"))
    if "RESULTADOS PRIMO CAÑA" in wb.sheetnames:
        weekly_rows.extend(parse_resultados_sheet(wb["RESULTADOS PRIMO CAÑA"], "PRIMO_CANA"))

    async with AsyncSessionLocal() as db:
        puesto_cosechador_id = (
            await db.execute(
                text(
                    "SELECT id FROM puestos_perfiles WHERE codigo = 'COS-CORTADOR' OR area_funcional = 'COSECHA' ORDER BY id LIMIT 1"
                )
            )
        ).scalar_one()

        personas = (
            await db.execute(
                text(
                    """
                    SELECT p.id, p.curp, p.nombre, p.apellido_paterno, p.apellido_materno,
                           p.telefono, p.rfc, p.nss,
                           rl.numero_empleado, rl.merqry_employee_id, rl.circuito_pago, p.activo
                    FROM personas p
                    LEFT JOIN relaciones_laborales rl ON rl.persona_id = p.id AND rl.estatus = 'ACTIVO'
                    WHERE p.es_sintetico = FALSE AND p.activo = TRUE
                    """
                )
            )
        ).fetchall()

        solicitudes = (
            await db.execute(
                text(
                    """
                    SELECT s.id, s.folio, s.curp, s.nombre_completo, s.estado, s.telefono,
                           s.observaciones, s.alerta_reingreso,
                           COALESCE((
                               SELECT COUNT(*) FROM expedientes_documentos ed
                               WHERE ed.solicitud_id = s.id AND ed.estatus IN ('RECIBIDO', 'VALIDADO')
                           ), 0) AS docs_cargados
                    FROM solicitudes_empleo s
                    """
                )
            )
        ).fetchall()

        p_by_curp = {normalize_text(p.curp): p for p in personas if p.curp}
        p_by_emp = {}
        for p in personas:
            if p.merqry_employee_id:
                p_by_emp[str(p.merqry_employee_id).strip()] = p
            if p.numero_empleado:
                raw_num = str(p.numero_empleado).strip()
                p_by_emp[raw_num] = p
                if "-" in raw_num:
                    p_by_emp[raw_num.split("-")[-1]] = p
        p_by_name: Dict[str, Any] = {}
        for p in personas:
            p_by_name[normalize_text(f"{p.apellido_paterno or ''} {p.apellido_materno or ''} {p.nombre or ''}")] = p
            p_by_name[normalize_text(f"{p.nombre or ''} {p.apellido_paterno or ''} {p.apellido_materno or ''}")] = p

        s_by_curp = {normalize_text(s.curp): s for s in solicitudes if s.curp}
        s_by_name = {normalize_text(s.nombre_completo): s for s in solicitudes if s.nombre_completo}

        summary = {
            "total_ranking": len(ranking_rows),
            "activos_en_plantilla": 0,
            "prospectos_por_reclutar": 0,
            "llamar_ya_top": 0,
            "llamar_confiable": 0,
            "evaluar_poca_estancia": 0,
            "alertas_abandono": 0,
            "trabajaron_domingos": sum(1 for r in ranking_rows if r["domingos_trabajados"] > 0),
            "semanas_historicas_cargadas": len(weekly_rows),
            "dry_run": dry_run,
        }

        for idx, rec in enumerate(ranking_rows, start=1):
            norm_name = rec["nombre_normalizado"]
            curp_val = rec["curp"]
            mid = rec["merqry_id"]
            es_abandono = rec["es_abandono"]
            total_cajas = rec["total_cajas"]
            score = rec["score_recontratacion"]

            p_match = (
                (curp_val and p_by_curp.get(curp_val))
                or (mid and p_by_emp.get(mid))
                or p_by_name.get(norm_name)
            )
            s_match = (curp_val and s_by_curp.get(curp_val)) or s_by_name.get(norm_name)

            persona_id = p_match.id if p_match else None
            solicitud_id = s_match.id if s_match else None
            docs_cargados = int(s_match.docs_cargados) if s_match else 0

            datos_faltantes: List[str] = []
            if not (curp_val or (p_match and p_match.curp) or (s_match and s_match.curp)):
                datos_faltantes.append("CURP")

            if es_abandono:
                prioridad = "NO_RECOMENDABLE"
                recomendacion = "NO_RECOMENDABLE_ABANDONO"
                summary["alertas_abandono"] += 1
            elif persona_id:
                prioridad = "YA_ACTIVO"
                recomendacion = "YA_ACTIVO"
            else:
                summary["prospectos_por_reclutar"] += 1
                if score >= 70 or total_cajas >= 1000:
                    prioridad = "ALTA_ESTRELLA"
                    recomendacion = "LLAMAR_YA_TOP"
                    summary["llamar_ya_top"] += 1
                elif score >= 45 or (rec["semanas_activas"] >= 5 and rec["cumple_meta_14_dia"]):
                    prioridad = "MEDIA"
                    recomendacion = "LLAMAR_CONFIABLE"
                    summary["llamar_confiable"] += 1
                else:
                    prioridad = "BAJA"
                    recomendacion = "EVALUAR_POCA_ESTANCIA"
                    summary["evaluar_poca_estancia"] += 1

            dom_txt = f"Domingos: {rec['domingos_trabajados']} ({rec['cajas_en_domingos']:,.0f} cjs)" if rec["domingos_trabajados"] > 0 else "Sin domingos en muestra S35-36"
            resumen_tag = (
                f"[COSECHA 2026 FRAMBUESA] Total: {total_cajas:,.1f} cjs en {rec['semanas_activas']} sem "
                f"({rec['primera_semana'] or '-'}-{rec['ultima_semana'] or '-'}, prom {rec['promedio_semanal']:,.1f}/sem, "
                f"~{rec['promedio_cajas_dia']:,.1f}/día). {dom_txt}. Score RH: {score}/100 ({recomendacion})."
            )

            alerta_txt = (
                f"ALERTA ABANDONO COSECHA 2026 ({total_cajas:,.1f} cajas) — Validar con Gerencia/RH."
                if es_abandono
                else f"EX-COSECHADOR 2026 ({total_cajas:,.1f} cjs, Score {score}/100) — {recomendacion}."
            )

            if persona_id:
                estatus_cruce = "ALERTA_ABANDONO" if es_abandono else "ACTIVO_EN_PLANTILLA"
                summary["activos_en_plantilla"] += 1
                if not p_match.telefono:
                    datos_faltantes.append("TELEFONO")
            elif solicitud_id:
                estatus_cruce = "ALERTA_ABANDONO" if es_abandono else "PROSPECTO_EXISTENTE"
                tel = (s_match.telefono or "").strip()
                if not tel or tel.upper() in ("PENDIENTE", "N/A", "0"):
                    datos_faltantes.append("TELEFONO")
                if docs_cargados == 0:
                    datos_faltantes.append("EXPEDIENTE_DOCS")
                if not dry_run:
                    await db.execute(
                        text(
                            """
                            UPDATE solicitudes_empleo
                            SET es_reingreso = TRUE,
                                alerta_reingreso = :alerta,
                                observaciones = :obs,
                                curp = COALESCE(curp, :curp),
                                actualizado_en = now()
                            WHERE id = :sid
                            """
                        ),
                        {"alerta": alerta_txt, "obs": resumen_tag, "curp": curp_val, "sid": solicitud_id},
                    )
            else:
                estatus_cruce = "ALERTA_ABANDONO" if es_abandono else "PROSPECTO_NUEVO_CREADO"
                datos_faltantes.extend(["TELEFONO", "EXPEDIENTE_DOCS"])
                empresa_pref = "BIO" if "BIO" in rec["puesto_historico"].upper() else "NFA"
                folio_nuevo = f"SOL-C26-{idx:03d}"
                estado_nuevo = "DESCARTADO" if es_abandono else "NUEVO"
                if not dry_run:
                    inserted = await db.execute(
                        text(
                            """
                            INSERT INTO solicitudes_empleo (
                                folio, empresa_preferida, nombre_completo, telefono,
                                curp, experiencia_berries, area_interes, puesto_id,
                                canal_origen, esquema_pago_propuesto, estado,
                                observaciones, es_reingreso, alerta_reingreso, periodo_clave
                            )
                            VALUES (
                                :folio, :empresa, :nombre, 'PENDIENTE',
                                :curp, :exp, 'COSECHA', :puesto_id,
                                'COSECHA_2026_HIST', 'DESTAJO', :estado,
                                :obs, TRUE, :alerta, '2026-2027'
                            )
                            ON CONFLICT (folio) DO UPDATE SET
                                curp = COALESCE(solicitudes_empleo.curp, EXCLUDED.curp),
                                observaciones = EXCLUDED.observaciones,
                                alerta_reingreso = EXCLUDED.alerta_reingreso,
                                actualizado_en = now()
                            RETURNING id
                            """
                        ),
                        {
                            "folio": folio_nuevo,
                            "empresa": empresa_pref,
                            "nombre": rec["nombre_completo"],
                            "curp": curp_val,
                            "exp": f"Cosecha Frambuesa 2026: {total_cajas:,.1f} cajas ({rec['semanas_activas']} sem)",
                            "puesto_id": puesto_cosechador_id,
                            "estado": estado_nuevo,
                            "obs": resumen_tag,
                            "alerta": alerta_txt,
                        },
                    )
                    solicitud_id = inserted.scalar_one()

            if not dry_run:
                await db.execute(
                    text(
                        """
                        INSERT INTO rh_historial_cosechadores_2026 (
                            ciclo, cultivo, etapa, ranking_posicion, merqry_id,
                            curp, curp_observacion, puesto_historico, es_abandono,
                            nombre_completo, nombre_normalizado, cajas_por_semana_json,
                            total_cajas, semanas_activas, primera_semana, ultima_semana,
                            promedio_semanal, mejor_semana, max_cajas_semana,
                            domingos_trabajados, cajas_en_domingos, dias_trabajados_muestra,
                            descansos_faltas_muestra, promedio_cajas_dia, cumple_meta_14_dia,
                            score_recontratacion, recomendacion_rh, detalle_diario_json,
                            documentos_cargados, persona_id, solicitud_id,
                            estatus_cruce, datos_faltantes_json, prioridad_reclutamiento,
                            notas_rh, actualizado_en
                        )
                        VALUES (
                            '2025-2026', 'FRAMBUESA', 'PRIMOCANA_S22_S37', :rank, :mid,
                            :curp, :curp_obs, :puesto, :es_ab,
                            :nombre, :norm_name, CAST(:cajas_json AS jsonb),
                            :total, :semanas, :p_sem, :u_sem,
                            :prom, :mejor_sem, :max_sem,
                            :dom_trab, :cajas_dom, :dias_m,
                            :desc_m, :prom_dia, :meta14,
                            :score, :recom, CAST(:diario_json AS jsonb),
                            :docs_cnt, :persona_id, :solicitud_id,
                            :estatus, CAST(:faltantes_json AS jsonb), :prioridad,
                            :notas, now()
                        )
                        ON CONFLICT (ciclo, cultivo, nombre_normalizado) DO UPDATE SET
                            ranking_posicion = EXCLUDED.ranking_posicion,
                            merqry_id = COALESCE(EXCLUDED.merqry_id, rh_historial_cosechadores_2026.merqry_id),
                            curp = COALESCE(EXCLUDED.curp, rh_historial_cosechadores_2026.curp),
                            curp_observacion = EXCLUDED.curp_observacion,
                            puesto_historico = EXCLUDED.puesto_historico,
                            es_abandono = EXCLUDED.es_abandono,
                            cajas_por_semana_json = EXCLUDED.cajas_por_semana_json,
                            total_cajas = EXCLUDED.total_cajas,
                            semanas_activas = EXCLUDED.semanas_activas,
                            primera_semana = EXCLUDED.primera_semana,
                            ultima_semana = EXCLUDED.ultima_semana,
                            promedio_semanal = EXCLUDED.promedio_semanal,
                            mejor_semana = EXCLUDED.mejor_semana,
                            max_cajas_semana = EXCLUDED.max_cajas_semana,
                            domingos_trabajados = EXCLUDED.domingos_trabajados,
                            cajas_en_domingos = EXCLUDED.cajas_en_domingos,
                            dias_trabajados_muestra = EXCLUDED.dias_trabajados_muestra,
                            descansos_faltas_muestra = EXCLUDED.descansos_faltas_muestra,
                            promedio_cajas_dia = EXCLUDED.promedio_cajas_dia,
                            cumple_meta_14_dia = EXCLUDED.cumple_meta_14_dia,
                            score_recontratacion = EXCLUDED.score_recontratacion,
                            recomendacion_rh = EXCLUDED.recomendacion_rh,
                            detalle_diario_json = EXCLUDED.detalle_diario_json,
                            documentos_cargados = EXCLUDED.documentos_cargados,
                            persona_id = EXCLUDED.persona_id,
                            solicitud_id = COALESCE(EXCLUDED.solicitud_id, rh_historial_cosechadores_2026.solicitud_id),
                            estatus_cruce = EXCLUDED.estatus_cruce,
                            datos_faltantes_json = EXCLUDED.datos_faltantes_json,
                            prioridad_reclutamiento = EXCLUDED.prioridad_reclutamiento,
                            notas_rh = EXCLUDED.notas_rh,
                            actualizado_en = now()
                        """
                    ),
                    {
                        "rank": rec["ranking_posicion"],
                        "mid": mid,
                        "curp": curp_val,
                        "curp_obs": rec["curp_observacion"],
                        "puesto": rec["puesto_historico"],
                        "es_ab": es_abandono,
                        "nombre": rec["nombre_completo"],
                        "norm_name": norm_name,
                        "cajas_json": json.dumps(rec["cajas_por_semana_json"]),
                        "total": total_cajas,
                        "semanas": rec["semanas_activas"],
                        "p_sem": rec["primera_semana"],
                        "u_sem": rec["ultima_semana"],
                        "prom": rec["promedio_semanal"],
                        "mejor_sem": rec["mejor_semana"],
                        "max_sem": rec["max_cajas_semana"],
                        "dom_trab": rec["domingos_trabajados"],
                        "cajas_dom": rec["cajas_en_domingos"],
                        "dias_m": rec["dias_trabajados_muestra"],
                        "desc_m": rec["descansos_faltas_muestra"],
                        "prom_dia": rec["promedio_cajas_dia"],
                        "meta14": rec["cumple_meta_14_dia"],
                        "score": score,
                        "recom": recomendacion,
                        "diario_json": json.dumps(rec["detalle_diario_json"]),
                        "docs_cnt": docs_cargados,
                        "persona_id": persona_id,
                        "solicitud_id": solicitud_id,
                        "estatus": estatus_cruce,
                        "faltantes_json": json.dumps(datos_faltantes),
                        "prioridad": prioridad,
                        "notas": resumen_tag,
                    },
                )

        if not dry_run:
            for wk in weekly_rows:
                await db.execute(
                    text(
                        """
                        INSERT INTO prod_historico_cosecha_semanal_2026 (
                            ciclo, cultivo, etapa, semana_iso,
                            cajas_nacional_6oz, cajas_exportacion_6oz, cajas_exportacion_12oz,
                            total_cajas_real, cajas_proyectadas, meta_cajas_jornada_8h
                        )
                        VALUES (
                            '2025-2026', 'FRAMBUESA', :etapa, :sem,
                            :nac6, :exp6, :exp12,
                            :tot, :proy, 14.00
                        )
                        ON CONFLICT (ciclo, cultivo, etapa, semana_iso) DO UPDATE SET
                            cajas_nacional_6oz = EXCLUDED.cajas_nacional_6oz,
                            cajas_exportacion_6oz = EXCLUDED.cajas_exportacion_6oz,
                            cajas_exportacion_12oz = EXCLUDED.cajas_exportacion_12oz,
                            total_cajas_real = EXCLUDED.total_cajas_real,
                            cajas_proyectadas = EXCLUDED.cajas_proyectadas
                        """
                    ),
                    {
                        "etapa": wk["etapa"],
                        "sem": wk["semana_iso"],
                        "nac6": wk["cajas_nacional_6oz"],
                        "exp6": wk["cajas_exportacion_6oz"],
                        "exp12": wk["cajas_exportacion_12oz"],
                        "tot": wk["total_cajas_real"],
                        "proy": wk["cajas_proyectadas"],
                    },
                )
            await db.commit()

    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Importa Ranking Cosechadores 2026 y analítica diaria/domingos.")
    parser.add_argument("--excel", required=True)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    result = asyncio.run(run_import(args.excel, dry_run=args.dry_run))
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
