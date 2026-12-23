"""Motor puro de negocio Cosecha 2026-2027:
- Prenómina 2027 parametrizable (RETROACTIVO / ESCALONADO / PLANO), piso legal CONASAMI
  proporcional ($393.56/día = $2,754.92/sem), candado de calidad >3%, carga social 38.47%.
- Motor antifraude estadístico (outliers >=40 y >=45, correlación espejo Pearson r >= 0.95,
  semanas de 7 días sin descanso, conciliación de SOBRANTE_MODULO).
- Economía y eficiencia de Villas (160 camas, punto de equilibrio 21 ocupantes, <15 cajas/día).
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP
import math
from typing import Any, Dict, Iterable, List, Optional, Tuple


def _r2(val: float | Decimal) -> float:
    return float(Decimal(str(val)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


@dataclass(frozen=True)
class ParametrosTemporada2027:
    temporada: str = "2026-2027"
    salario_minimo_jornalero_dia: float = 393.56
    piso_semanal_7_dias: float = 2754.92
    carga_social_pct: float = 0.3847
    esquema_frambuesa: str = "RETROACTIVO"  # RETROACTIVO | ESCALONADO | PLANO
    tarifa_frambuesa_base: float = 28.00
    umbral_cajas_bono: int = 120
    tarifa_frambuesa_bono: float = 30.00
    factor_kg_caja_arandano: float = 2.160
    capacidad_camas_villas: int = 160
    costo_fijo_villas_mensual: float = 30579.76
    costo_comida_semanal: float = 600.00
    umbral_merma_candado_pct: float = 3.00
    alerta_cajas_dia_amarilla: int = 40
    alerta_cajas_dia_roja: int = 45
    punto_equilibrio_villas: int = 21
    rendimiento_minimo_villa_dia: float = 15.00


def calcular_prenomina_semanal_2027(
    cajas_semana: float,
    dias_asistidos: int,
    pct_rechazo_calidad: float = 0.0,
    params: Optional[ParametrosTemporada2027] = None,
    esquema_override: Optional[str] = None,
    semana_iso: Optional[int] = None,
    faltas_injustificadas: int = 0,
    bono_permanencia_semanal_mxn: float = 0.0,
) -> Dict[str, Any]:
    """Calcula la prenómina semanal 2027 sin ningún valor quemado en código."""
    p = params or ParametrosTemporada2027()
    esquema = (esquema_override or p.esquema_frambuesa).upper()
    cajas = max(0.0, float(cajas_semana))
    dias = max(0, int(dias_asistidos))
    rechazo = max(0.0, float(pct_rechazo_calidad))

    candado_calidad = rechazo > p.umbral_merma_candado_pct

    if esquema == "PLANO":
        tarifa_efectiva = p.tarifa_frambuesa_base if candado_calidad else p.tarifa_frambuesa_bono
        pago_destajo = cajas * tarifa_efectiva
    elif esquema == "ESCALONADO":
        if candado_calidad or cajas < p.umbral_cajas_bono:
            pago_destajo = cajas * p.tarifa_frambuesa_base
        else:
            base_cajas = min(cajas, float(p.umbral_cajas_bono - 1))
            extra_cajas = max(0.0, cajas - base_cajas)
            pago_destajo = base_cajas * p.tarifa_frambuesa_base + extra_cajas * p.tarifa_frambuesa_bono
    else:  # RETROACTIVO (recomendado)
        if not candado_calidad and cajas >= p.umbral_cajas_bono:
            pago_destajo = cajas * p.tarifa_frambuesa_bono
        else:
            pago_destajo = cajas * p.tarifa_frambuesa_base

    # Piso legal proporcional CONASAMI 2027: (dias_asistidos / 6.0) * 2754.92 topado a 2754.92
    factor_dias = min(1.0, dias / 6.0) if dias > 0 else 0.0
    piso_proporcional = factor_dias * p.piso_semanal_7_dias

    salario_bruto = max(pago_destajo, piso_proporcional)
    subsidio_piso = max(0.0, piso_proporcional - pago_destajo)
    provision_carga_social = salario_bruto * p.carga_social_pct

    # Bono de permanencia: solo semanas S8..S15, sin faltas injustificadas y sin candado de calidad
    bono_devengado = 0.0
    if (
        semana_iso is not None
        and 8 <= semana_iso <= 15
        and faltas_injustificadas == 0
        and not candado_calidad
        and dias >= 5
    ):
        bono_devengado = float(bono_permanencia_semanal_mxn)

    return {
        "esquema_aplicado": esquema,
        "cajas_totales": _r2(cajas),
        "dias_asistidos": dias,
        "tuvo_descanso": dias < 7,
        "pct_rechazo_calidad": _r2(rechazo),
        "candado_calidad_aplicado": candado_calidad,
        "pago_destajo_mxn": _r2(pago_destajo),
        "piso_legal_proporcional_mxn": _r2(piso_proporcional),
        "subsidio_piso_mxn": _r2(subsidio_piso),
        "salario_bruto_mxn": _r2(salario_bruto),
        "provision_carga_social_mxn": _r2(provision_carga_social),
        "bono_permanencia_devengado_mxn": _r2(bono_devengado),
    }


def _pearson_r(xs: List[float], ys: List[float]) -> Optional[float]:
    n = len(xs)
    if n < 2:
        return None
    mean_x = sum(xs) / n
    mean_y = sum(ys) / n
    num = sum((x - mean_x) * (y - mean_y) for x, y in zip(xs, ys))
    den_x = math.sqrt(sum((x - mean_x) ** 2 for x in xs))
    den_y = math.sqrt(sum((y - mean_y) ** 2 for y in ys))
    if den_x == 0 or den_y == 0:
        return None
    return num / (den_x * den_y)


def analizar_antifraude_diario(
    registros: Iterable[Dict[str, Any]],
    umbral_amarillo: int = 40,
    umbral_rojo: int = 45,
    correlacion_umbral: float = 0.95,
    min_dias_comunes: int = 7,
    min_promedio_espejo: float = 30.0,
) -> Dict[str, Any]:
    """Ejecuta el motor antifraude estadístico sobre registros diarios.

    Cada registro debe incluir:
      - id_trabajador (str)
      - nombre (str)
      - semana (int)
      - dia_clave (str, ej. 'S9-LUNES' o fecha ISO)
      - estatus_dia (str, ej. 'ASISTIO')
      - cajas_dia (float)
    """
    outliers_rojos: List[Dict[str, Any]] = []
    outliers_amarillos: List[Dict[str, Any]] = []
    dias_por_trabajador_semana: Dict[Tuple[str, int], set] = defaultdict(set)
    nombres_por_id: Dict[str, str] = {}
    series_por_trabajador: Dict[str, Dict[str, float]] = defaultdict(dict)
    resumen_semanal: Dict[int, Dict[str, Any]] = defaultdict(
        lambda: {"trabajadores_asistieron": set(), "trabajadores_7_dias": set(), "outliers_45": 0, "outliers_40_44": 0}
    )

    for r in registros:
        tid = str(r["id_trabajador"])
        nombre = str(r.get("nombre") or tid)
        semana = int(r["semana"])
        dia_clave = str(r["dia_clave"])
        estatus = str(r.get("estatus_dia") or "ASISTIO").upper()
        cajas = float(r.get("cajas_dia") or 0.0)
        nombres_por_id[tid] = nombre

        if estatus == "ASISTIO":
            dias_por_trabajador_semana[(tid, semana)].add(dia_clave)
            resumen_semanal[semana]["trabajadores_asistieron"].add(tid)
            if cajas > 0:
                series_por_trabajador[tid][dia_clave] = cajas

        if cajas >= umbral_rojo:
            outliers_rojos.append(
                {
                    "id_trabajador": tid,
                    "nombre": nombre,
                    "semana": semana,
                    "dia_clave": dia_clave,
                    "cajas_dia": _r2(cajas),
                    "nivel": "ROJA_OUTLIER_45_MAS",
                }
            )
            resumen_semanal[semana]["outliers_45"] += 1
        elif cajas >= umbral_amarillo:
            outliers_amarillos.append(
                {
                    "id_trabajador": tid,
                    "nombre": nombre,
                    "semana": semana,
                    "dia_clave": dia_clave,
                    "cajas_dia": _r2(cajas),
                    "nivel": "AMARILLA_OUTLIER_40_44",
                }
            )
            resumen_semanal[semana]["outliers_40_44"] += 1

    # 1. Semanas de 7 días sin descanso (LFT)
    alertas_7_dias: List[Dict[str, Any]] = []
    for (tid, semana), dias_set in sorted(dias_por_trabajador_semana.items(), key=lambda x: (x[0][1], x[0][0])):
        if len(dias_set) >= 7:
            resumen_semanal[semana]["trabajadores_7_dias"].add(tid)
            alertas_7_dias.append(
                {
                    "id_trabajador": tid,
                    "nombre": nombres_por_id.get(tid, tid),
                    "semana": semana,
                    "dias_consecutivos": len(dias_set),
                }
            )

    # 2. Correlación espejo (Pearson r >= correlacion_umbral y promedio > min_promedio_espejo)
    tids = sorted(series_por_trabajador.keys())
    pares_espejo: List[Dict[str, Any]] = []
    for i in range(len(tids)):
        t1 = tids[i]
        s1 = series_por_trabajador[t1]
        if len(s1) < min_dias_comunes:
            continue
        for j in range(i + 1, len(tids)):
            t2 = tids[j]
            s2 = series_por_trabajador[t2]
            comunes = sorted(set(s1.keys()) & set(s2.keys()))
            if len(comunes) < min_dias_comunes:
                continue
            xs = [s1[d] for d in comunes]
            ys = [s2[d] for d in comunes]
            avg_x = sum(xs) / len(xs)
            avg_y = sum(ys) / len(ys)
            if avg_x <= min_promedio_espejo or avg_y <= min_promedio_espejo:
                continue
            r_val = _pearson_r(xs, ys)
            if r_val is not None and r_val >= correlacion_umbral:
                diff_media = sum(abs(x - y) for x, y in zip(xs, ys)) / len(comunes)
                pares_espejo.append(
                    {
                        "trabajador_a_id": t1,
                        "trabajador_a_nombre": nombres_por_id.get(t1, t1),
                        "trabajador_b_id": t2,
                        "trabajador_b_nombre": nombres_por_id.get(t2, t2),
                        "dias_comunes": len(comunes),
                        "pearson_r": round(r_val, 4),
                        "promedio_a": _r2(avg_x),
                        "promedio_b": _r2(avg_y),
                        "diferencia_media_cajas": _r2(diff_media),
                    }
                )
    pares_espejo.sort(key=lambda x: (-x["pearson_r"], -x["dias_comunes"]))

    # 3. Resumen por semana
    semanas_resumen: List[Dict[str, Any]] = []
    for sem in sorted(resumen_semanal.keys()):
        data = resumen_semanal[sem]
        total_act = len(data["trabajadores_asistieron"])
        cnt_7d = len(data["trabajadores_7_dias"])
        semanas_resumen.append(
            {
                "semana": sem,
                "trabajadores_activos": total_act,
                "trabajadores_7_dias_sin_descanso": cnt_7d,
                "pct_sin_descanso": round((cnt_7d / total_act) * 100.0, 1) if total_act > 0 else 0.0,
                "jornadas_outlier_45_mas": data["outliers_45"],
                "jornadas_outlier_40_44": data["outliers_40_44"],
            }
        )

    return {
        "total_outliers_rojos_45_mas": len(outliers_rojos),
        "total_outliers_amarillos_40_44": len(outliers_amarillos),
        "total_semanas_persona_7_dias": len(alertas_7_dias),
        "total_pares_espejo": len(pares_espejo),
        "outliers_rojos": outliers_rojos,
        "outliers_amarillos": outliers_amarillos,
        "pares_espejo": pares_espejo,
        "alertas_7_dias": alertas_7_dias,
        "resumen_semanal": semanas_resumen,
    }


def evaluar_conciliacion_modulo(
    cajas_pagadas_cosechadores: float,
    cajas_sobrante_sistema: float,
    cajas_embarcadas_fisicas: Optional[float],
    tolerancia_cajas: float = 2.0,
    umbral_volumen_cero_sobrante: float = 400.0,
) -> Dict[str, Any]:
    total_registrado = float(cajas_pagadas_cosechadores) + float(cajas_sobrante_sistema)
    if cajas_embarcadas_fisicas is None:
        return {
            "diferencia_no_explicada": None,
            "estatus_auditoria": "FALTA_CIERRE_EMBARQUE",
        }
    delta = float(cajas_embarcadas_fisicas) - total_registrado
    if abs(delta) > tolerancia_cajas:
        estatus = "ALERTA_DESCUADRE"
    elif float(cajas_sobrante_sistema) == 0.0 and total_registrado > umbral_volumen_cero_sobrante:
        estatus = "REVISAR_CERO_SOBRANTE"
    else:
        estatus = "OK"
    return {
        "diferencia_no_explicada": _r2(delta),
        "estatus_auditoria": estatus,
    }


def evaluar_economia_villas(
    ocupantes_activos: int,
    params: Optional[ParametrosTemporada2027] = None,
) -> Dict[str, Any]:
    p = params or ParametrosTemporada2027()
    occ = max(0, int(ocupantes_activos))
    camas_disp = max(0, p.capacidad_camas_villas - occ)
    costo_mes_occ = _r2(p.costo_fijo_villas_mensual / occ) if occ > 0 else None
    costo_sem_mas_comida = (
        _r2((p.costo_fijo_villas_mensual / 4.3333) / occ + p.costo_comida_semanal) if occ > 0 else None
    )
    alerta = (
        "BAJO_PUNTO_EQUILIBRIO_SUBSIDIO_ALTO"
        if occ < p.punto_equilibrio_villas
        else "OPERACION_RENTABLE"
    )
    return {
        "ocupantes_activos": occ,
        "capacidad_camas_villas": p.capacidad_camas_villas,
        "camas_disponibles": camas_disp,
        "costo_fijo_villas_mensual": _r2(p.costo_fijo_villas_mensual),
        "costo_fijo_mensual_por_ocupante": costo_mes_occ,
        "costo_semanal_villa_mas_comida": costo_sem_mas_comida,
        "punto_equilibrio_villas": p.punto_equilibrio_villas,
        "alerta_equilibrio": alerta,
    }


def evaluar_bandera_cama_villa(
    semanas_estancia: float,
    promedio_cajas_dia: float,
    rendimiento_minimo_dia: float = 15.0,
) -> bool:
    """Dispara bandera REVISAR_CAMA_VILLA tras Semana 2 si promedia < 15 cajas/día."""
    return float(semanas_estancia) > 2.0 and float(promedio_cajas_dia) < float(rendimiento_minimo_dia)
