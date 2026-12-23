"""Seed idempotente del paquete contexto_cosecha_2027 en entorno de laboratorio.

Carga sin romper catálogos existentes ni duplicar registros:
  1. 03_PARAMETROS_NEGOCIO_2027.json -> parametros_temporada
  2. Inventario inicial de 160 camas -> villas_camas (76 ESTANDAR + 84 PENDIENTE)
  3. datos_seed/catalogo_cosechadores_2025_2026.csv -> hist_cosechadores_25_26 (146) + cruce personas
  4. datos_seed/registro_semanal_2025_2026.csv -> hist_cosecha_semanal_25_26 (720)
  5. datos_seed/registro_diario_2025_2026.csv -> hist_cosecha_diaria_25_26 (4,495)
  6. datos_seed/proyeccion_2026_2027_semanal.csv -> prod_proyeccion_cosecha_2026_2027 (29)
  7. datos_seed/auditoria_anomalias_2025_2026.csv -> hist_auditoria_anomalias_25_26 (12)

Uso:
  python scripts/seed_contexto_cosecha_2027.py /tmp/contexto_cosecha_2027
"""

import asyncio
import csv
import json
import os
from pathlib import Path
import sys
import unicodedata

import asyncpg


def _norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", (s or "").strip().upper())
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    return " ".join(s.split())


def _f(v: str, default: float = 0.0) -> float:
    try:
        return float(v) if v not in (None, "", "N/A") else default
    except ValueError:
        return default


def _i(v: str, default: int = 0) -> int:
    try:
        return int(float(v)) if v not in (None, "", "N/A") else default
    except ValueError:
        return default


async def seed_all(base_dir: Path) -> None:
    pg_url = os.environ["DATABASE_URL"].replace("+asyncpg", "")
    conn = await asyncpg.connect(pg_url)
    try:
        # 1. Parámetros 2027 desde JSON (cero hardcoding)
        params_path = base_dir / "03_PARAMETROS_NEGOCIO_2027.json"
        params_json = json.loads(params_path.read_text(encoding="utf-8"))
        marco = params_json["marco_legal_mexico_2027"]
        framb = params_json["esquema_compensacion_recomendado"]["frambuesa"]
        arand = params_json["esquema_compensacion_recomendado"]["arandano"]
        villas = params_json["villas_y_comedor"]
        precios = params_json["precios_venta_y_unitarios_referencia"]
        anti = params_json["reglas_antifraude_y_alertas"]

        await conn.execute(
            """
            INSERT INTO parametros_temporada (
                temporada, salario_minimo_jornalero_dia, piso_semanal_7_dias,
                carga_social_pct, esquema_frambuesa, tarifa_frambuesa_base,
                umbral_cajas_bono, tarifa_frambuesa_bono, factor_kg_caja_arandano,
                capacidad_camas_villas, costo_fijo_villas_mensual, costo_comida_semanal,
                umbral_merma_candado_pct, alerta_cajas_dia_amarilla, alerta_cajas_dia_roja,
                precio_venta_bruto_frambuesa_mxn, comision_comercializadora_pct,
                punto_equilibrio_villas, rendimiento_minimo_villa_dia,
                parametros_json, activo, actualizado_en
            )
            VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
                $13, $14, $15, $16, $17, $18, $19, $20::jsonb, TRUE, NOW()
            )
            ON CONFLICT (temporada) DO UPDATE SET
                salario_minimo_jornalero_dia = EXCLUDED.salario_minimo_jornalero_dia,
                piso_semanal_7_dias = EXCLUDED.piso_semanal_7_dias,
                carga_social_pct = EXCLUDED.carga_social_pct,
                esquema_frambuesa = EXCLUDED.esquema_frambuesa,
                tarifa_frambuesa_base = EXCLUDED.tarifa_frambuesa_base,
                umbral_cajas_bono = EXCLUDED.umbral_cajas_bono,
                tarifa_frambuesa_bono = EXCLUDED.tarifa_frambuesa_bono,
                factor_kg_caja_arandano = EXCLUDED.factor_kg_caja_arandano,
                capacidad_camas_villas = EXCLUDED.capacidad_camas_villas,
                costo_fijo_villas_mensual = EXCLUDED.costo_fijo_villas_mensual,
                costo_comida_semanal = EXCLUDED.costo_comida_semanal,
                umbral_merma_candado_pct = EXCLUDED.umbral_merma_candado_pct,
                alerta_cajas_dia_amarilla = EXCLUDED.alerta_cajas_dia_amarilla,
                alerta_cajas_dia_roja = EXCLUDED.alerta_cajas_dia_roja,
                precio_venta_bruto_frambuesa_mxn = EXCLUDED.precio_venta_bruto_frambuesa_mxn,
                comision_comercializadora_pct = EXCLUDED.comision_comercializadora_pct,
                punto_equilibrio_villas = EXCLUDED.punto_equilibrio_villas,
                rendimiento_minimo_villa_dia = EXCLUDED.rendimiento_minimo_villa_dia,
                parametros_json = EXCLUDED.parametros_json,
                activo = TRUE,
                actualizado_en = NOW()
            """,
            params_json["meta"]["temporada"],
            float(marco["salario_minimo_profesional_jornalero_dia"]),
            float(marco["piso_semanal_jornalero_7_dias"]),
            round(float(marco["carga_social_estimada_pct"]) / 100.0, 4),
            "RETROACTIVO",
            float(framb["tarifa_base_mxn_caja"]),
            int(framb["umbral_cajas_semanales_bono"]),
            float(framb["tarifa_retroactiva_mxn_caja"]),
            float(arand["factor_conversion_kg_por_caja"]),
            int(villas["capacidad_maxima_camas"]),
            float(villas["costos_fijos_mensuales_cuantificados_mxn"]["total_cuantificado_mes"]),
            float(villas["comida_semanal_por_foraneo_mxn"]),
            3.00,
            int(anti["alerta_cajas_diarias_amarilla"]),
            int(anti["alerta_cajas_diarias_roja"]),
            float(precios["frambuesa_precio_bruto_mxn"]),
            float(precios["comision_comercializadora_estimada_pct"]),
            int(villas["punto_equilibrio_ocupacion_vs_cuartos_1500_mes"]),
            float(villas["rendimiento_minimo_diario_para_conservar_villa_cajas"]),
            json.dumps(params_json, ensure_ascii=False),
        )
        print("[OK] parametros_temporada -> 2026-2027 sincronizado")

        # 2. Sembrar 160 camas en villas_camas (76 ESTANDAR + 84 PENDIENTE)
        colchones_inv = int(villas["colchones_actuales_inventario"])
        cap_camas = int(villas["capacidad_maxima_camas"])
        for num in range(1, cap_camas + 1):
            cuarto = f"VILLA-{((num - 1) // 8) + 1:02d}"
            tipo_col = "ESTANDAR" if num <= colchones_inv else "PENDIENTE"
            await conn.execute(
                """
                INSERT INTO villas_camas (numero_cama, villa_cuarto, tipo_colchon, disponible)
                VALUES ($1, $2, $3, TRUE)
                ON CONFLICT (numero_cama) DO NOTHING
                """,
                num,
                cuarto,
                tipo_col,
            )
        print(f"[OK] villas_camas -> {cap_camas} camas aseguradas ({colchones_inv} con colchón / {cap_camas - colchones_inv} pendientes)")

        seed_dir = base_dir / "datos_seed"

        # Mapa de personas reales existentes por nombre normalizado (para cruce sin duplicados)
        personas_rows = await conn.fetch(
            """
            SELECT id, nombre, apellido_paterno, apellido_materno
            FROM personas
            WHERE COALESCE(es_sintetico, FALSE) = FALSE
            """
        )
        personas_by_norm = {}
        for pr in personas_rows:
            n1 = _norm(f"{pr['nombre']} {pr['apellido_paterno']} {pr['apellido_materno'] or ''}")
            n2 = _norm(f"{pr['apellido_paterno']} {pr['apellido_materno'] or ''} {pr['nombre']}")
            personas_by_norm[n1] = pr["id"]
            personas_by_norm[n2] = pr["id"]

        # 3. catalogo_cosechadores_2025_2026.csv (146)
        cat_path = seed_dir / "catalogo_cosechadores_2025_2026.csv"
        cat_cnt = 0
        matched_cnt = 0
        with cat_path.open("r", encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                norm_name = _norm(row["nombre_completo"])
                pid = personas_by_norm.get(norm_name)
                if pid:
                    matched_cnt += 1
                await conn.execute(
                    """
                    INSERT INTO hist_cosechadores_25_26 (
                        id_cosechador_hist, nombre_completo, nombre_normalizado, persona_id,
                        tipo_historico, semanas_totales, primera_semana, ultima_semana,
                        cajas_totales, salario_total_mxn, promedio_semanal_general,
                        semanas_pico_s9_s15, promedio_semanal_pico, salario_promedio_pico_mxn,
                        segmento_recontratacion, alerta_auditoria, actualizado_en
                    )
                    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,NOW())
                    ON CONFLICT (id_cosechador_hist) DO UPDATE SET
                        nombre_completo = EXCLUDED.nombre_completo,
                        nombre_normalizado = EXCLUDED.nombre_normalizado,
                        persona_id = COALESCE(hist_cosechadores_25_26.persona_id, EXCLUDED.persona_id),
                        tipo_historico = EXCLUDED.tipo_historico,
                        semanas_totales = EXCLUDED.semanas_totales,
                        primera_semana = EXCLUDED.primera_semana,
                        ultima_semana = EXCLUDED.ultima_semana,
                        cajas_totales = EXCLUDED.cajas_totales,
                        salario_total_mxn = EXCLUDED.salario_total_mxn,
                        promedio_semanal_general = EXCLUDED.promedio_semanal_general,
                        semanas_pico_s9_s15 = EXCLUDED.semanas_pico_s9_s15,
                        promedio_semanal_pico = EXCLUDED.promedio_semanal_pico,
                        salario_promedio_pico_mxn = EXCLUDED.salario_promedio_pico_mxn,
                        segmento_recontratacion = EXCLUDED.segmento_recontratacion,
                        alerta_auditoria = EXCLUDED.alerta_auditoria,
                        actualizado_en = NOW()
                    """,
                    row["id_cosechador_hist"].strip(),
                    row["nombre_completo"].strip(),
                    norm_name,
                    pid,
                    row["tipo_historico"].strip(),
                    _i(row["semanas_totales"]),
                    _i(row["primera_semana"]),
                    _i(row["ultima_semana"]),
                    _f(row["cajas_totales"]),
                    _f(row["salario_total_mxn"]),
                    _f(row["promedio_semanal_general"]),
                    _i(row["semanas_pico_s9_s15"]),
                    _f(row["promedio_semanal_pico"]),
                    _f(row["salario_promedio_pico_mxn"]),
                    row["segmento_recontratacion"].strip(),
                    (row.get("alerta_auditoria") or "").strip() or None,
                )
                if pid:
                    await conn.execute(
                        """
                        UPDATE personas
                        SET segmento_historico = $2,
                            alerta_auditoria = COALESCE($3, alerta_auditoria)
                        WHERE id = $1
                        """,
                        pid,
                        row["segmento_recontratacion"].strip(),
                        (row.get("alerta_auditoria") or "").strip() or None,
                    )
                cat_cnt += 1
        print(f"[OK] hist_cosechadores_25_26 -> {cat_cnt} cosechadores ({matched_cnt} vinculados a personas reales)")

        # 4. registro_semanal_2025_2026.csv (720)
        sem_path = seed_dir / "registro_semanal_2025_2026.csv"
        sem_cnt = 0
        with sem_path.open("r", encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                await conn.execute(
                    """
                    INSERT INTO hist_cosecha_semanal_25_26 (
                        id_cosechador_hist, temporada, cultivo, semana,
                        nombre_completo, cajas_acumuladas, salario_pagado_mxn, tipo_historico
                    )
                    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
                    ON CONFLICT (temporada, cultivo, semana, id_cosechador_hist) DO UPDATE SET
                        cajas_acumuladas = EXCLUDED.cajas_acumuladas,
                        salario_pagado_mxn = EXCLUDED.salario_pagado_mxn,
                        tipo_historico = EXCLUDED.tipo_historico
                    """,
                    row["id_cosechador_hist"].strip(),
                    row["temporada"].strip(),
                    row["cultivo"].strip(),
                    _i(row["semana"]),
                    row["nombre_completo"].strip(),
                    _f(row["cajas_acumuladas"]),
                    _f(row["salario_pagado_mxn"]),
                    row["tipo_historico"].strip(),
                )
                sem_cnt += 1
        print(f"[OK] hist_cosecha_semanal_25_26 -> {sem_cnt} registros")

        # 5. registro_diario_2025_2026.csv (4,495)
        dia_path = seed_dir / "registro_diario_2025_2026.csv"
        dia_rows = []
        with dia_path.open("r", encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                dia_rows.append(
                    (
                        row["temporada"].strip(),
                        _i(row["semana"]),
                        row["dia_semana"].strip().upper(),
                        row["id_cosechador_hist"].strip(),
                        row["nombre_completo"].strip(),
                        (row.get("status_semana") or "").strip() or None,
                        row["estatus_dia"].strip().upper(),
                        _f(row["cajas_dia"]),
                        bool(_i(row.get("alerta_outlier_45_cajas", "0"))),
                    )
                )
        await conn.executemany(
            """
            INSERT INTO hist_cosecha_diaria_25_26 (
                temporada, semana, dia_semana, id_cosechador_hist,
                nombre_completo, status_semana, estatus_dia, cajas_dia, alerta_outlier_45_cajas
            )
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
            ON CONFLICT (temporada, semana, dia_semana, id_cosechador_hist) DO UPDATE SET
                status_semana = EXCLUDED.status_semana,
                estatus_dia = EXCLUDED.estatus_dia,
                cajas_dia = EXCLUDED.cajas_dia,
                alerta_outlier_45_cajas = EXCLUDED.alerta_outlier_45_cajas
            """,
            dia_rows,
        )
        print(f"[OK] hist_cosecha_diaria_25_26 -> {len(dia_rows)} registros diarios")

        # 6. proyeccion_2026_2027_semanal.csv (29)
        proy_path = seed_dir / "proyeccion_2026_2027_semanal.csv"
        proy_cnt = 0
        with proy_path.open("r", encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                await conn.execute(
                    """
                    INSERT INTO prod_proyeccion_cosecha_2026_2027 (
                        temporada, anio_ref, semana_iso,
                        cajas_frambuesa, cajas_arandano, kilos_arandano_est, cajas_fresa, cajas_totales,
                        cos_frambuesa, pes_frambuesa, sup_frambuesa, enc_frambuesa, aux_frambuesa,
                        cos_arandano_exacto, cos_arandano_entero, pes_arandano, cos_fresa,
                        plantilla_total_visible, deficit_camas_villas
                    )
                    VALUES ('2026-2027',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
                    ON CONFLICT (temporada, anio_ref, semana_iso) DO UPDATE SET
                        cajas_frambuesa = EXCLUDED.cajas_frambuesa,
                        cajas_arandano = EXCLUDED.cajas_arandano,
                        kilos_arandano_est = EXCLUDED.kilos_arandano_est,
                        cajas_fresa = EXCLUDED.cajas_fresa,
                        cajas_totales = EXCLUDED.cajas_totales,
                        cos_frambuesa = EXCLUDED.cos_frambuesa,
                        pes_frambuesa = EXCLUDED.pes_frambuesa,
                        sup_frambuesa = EXCLUDED.sup_frambuesa,
                        enc_frambuesa = EXCLUDED.enc_frambuesa,
                        aux_frambuesa = EXCLUDED.aux_frambuesa,
                        cos_arandano_exacto = EXCLUDED.cos_arandano_exacto,
                        cos_arandano_entero = EXCLUDED.cos_arandano_entero,
                        pes_arandano = EXCLUDED.pes_arandano,
                        cos_fresa = EXCLUDED.cos_fresa,
                        plantilla_total_visible = EXCLUDED.plantilla_total_visible,
                        deficit_camas_villas = EXCLUDED.deficit_camas_villas
                    """,
                    _i(row["anio_ref"]),
                    _i(row["semana"]),
                    _i(row["cajas_frambuesa"]),
                    _i(row["cajas_arandano"]),
                    _f(row["kilos_arandano_est_216"]),
                    _i(row["cajas_fresa"]),
                    _i(row["cajas_totales"]),
                    _i(row["cos_frambuesa"]),
                    _i(row["pes_frambuesa"]),
                    _i(row["sup_frambuesa"]),
                    _i(row["enc_frambuesa"]),
                    _i(row["aux_frambuesa"]),
                    _f(row["cos_arandano_exacto"]),
                    _i(row["cos_arandano_entero"]),
                    _i(row["pes_arandano"]),
                    _i(row["cos_fresa"]),
                    _i(row["plantilla_total_visible"]),
                    _i(row["deficit_camas_villas_vs_160_solo_cos_fra"]),
                )
                proy_cnt += 1
        print(f"[OK] prod_proyeccion_cosecha_2026_2027 -> {proy_cnt} semanas")

        # 7. auditoria_anomalias_2025_2026.csv (12)
        aud_path = seed_dir / "auditoria_anomalias_2025_2026.csv"
        aud_cnt = 0
        with aud_path.open("r", encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                await conn.execute(
                    """
                    INSERT INTO hist_auditoria_anomalias_25_26 (
                        temporada, semana, cosechadores_hoja1, cajas_cosechadores_hoja1,
                        cajas_apoyo_registradas, total_cajas_hoja, cajas_reportadas,
                        diferencia_reportadas_vs_cosech, trabajadores_7_dias_sin_descanso,
                        pct_sin_descanso_semanal, jornadas_outlier_45_mas_cajas
                    )
                    VALUES ('2025-2026',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
                    ON CONFLICT (temporada, semana) DO UPDATE SET
                        cosechadores_hoja1 = EXCLUDED.cosechadores_hoja1,
                        cajas_cosechadores_hoja1 = EXCLUDED.cajas_cosechadores_hoja1,
                        cajas_apoyo_registradas = EXCLUDED.cajas_apoyo_registradas,
                        total_cajas_hoja = EXCLUDED.total_cajas_hoja,
                        cajas_reportadas = EXCLUDED.cajas_reportadas,
                        diferencia_reportadas_vs_cosech = EXCLUDED.diferencia_reportadas_vs_cosech,
                        trabajadores_7_dias_sin_descanso = EXCLUDED.trabajadores_7_dias_sin_descanso,
                        pct_sin_descanso_semanal = EXCLUDED.pct_sin_descanso_semanal,
                        jornadas_outlier_45_mas_cajas = EXCLUDED.jornadas_outlier_45_mas_cajas
                    """,
                    _i(row["semana"]),
                    _i(row["cosechadores_hoja1"]),
                    _f(row["cajas_cosechadores_hoja1"]),
                    _f(row["cajas_apoyo_registradas"]),
                    _f(row["total_cajas_hoja"]),
                    _f(row["cajas_reportadas"]),
                    _f(row["diferencia_reportadas_vs_cosech"]),
                    _i(row["trabajadores_7_dias_sin_descanso"]),
                    _f(row["pct_sin_descanso_semanal"]),
                    _i(row["jornadas_outlier_45_mas_cajas"]),
                )
                aud_cnt += 1
        print(f"[OK] hist_auditoria_anomalias_25_26 -> {aud_cnt} semanas")
    finally:
        await conn.close()


if __name__ == "__main__":
    base = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/contexto_cosecha_2027")
    asyncio.run(seed_all(base))
