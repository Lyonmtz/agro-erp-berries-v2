"""Suite de pruebas automatizadas — Cosecha 2026-2027, Antifraude, Prenómina 2027 y Villas.

Valida el motor estadístico contra el histórico real registro_diario_2025_2026.csv
(30 jornadas >=45 cajas, correlación espejo r >= 0.95 y 325 semanas-persona de 7 días sin descanso),
más las reglas de prenómina 2027 (piso CONASAMI $393.56/día = $2,754.92/sem y candado calidad 3%),
conciliación SOBRANTE_MODULO y economía de 160 camas de Villas.
"""

import csv
from pathlib import Path
import pytest

from app.modules.cosecha_2027.service import (
    ParametrosTemporada2027,
    analizar_antifraude_diario,
    calcular_prenomina_semanal_2027,
    evaluar_bandera_cama_villa,
    evaluar_conciliacion_modulo,
    evaluar_economia_villas,
)

CANDIDATE_CSV_PATHS = [
    Path("/tmp/contexto_cosecha_2027/datos_seed/registro_diario_2025_2026.csv"),
    Path(__file__).resolve().parents[2] / "docs/contexto_cosecha_2027/datos_seed/registro_diario_2025_2026.csv",
]


def _cargar_diario_real():
    csv_path = next((p for p in CANDIDATE_CSV_PATHS if p.exists()), None)
    if csv_path is None:
        pytest.skip("registro_diario_2025_2026.csv no presente en este entorno")
    rows = []
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            rows.append(
                {
                    "id_trabajador": r["id_cosechador_hist"].strip(),
                    "nombre": r["nombre_completo"].strip(),
                    "semana": int(r["semana"]),
                    "dia_clave": f"S{r['semana']}-{r['dia_semana'].strip().upper()}",
                    "estatus_dia": r["estatus_dia"].strip().upper(),
                    "cajas_dia": float(r["cajas_dia"] or 0.0),
                }
            )
    return rows


def test_motor_antifraude_historico_real_2025_2026():
    rows = _cargar_diario_real()
    assert len(rows) == 4495

    reporte = analizar_antifraude_diario(rows)

    # 1. Exactamente 30 jornadas rojas (>=45 cajas) y 79 amarillas (40-44 cajas)
    assert reporte["total_outliers_rojos_45_mas"] == 30
    assert reporte["total_outliers_amarillos_40_44"] == 79

    # 2. Exactamente 325 semanas-persona de 7 días sin descanso (LFT)
    assert reporte["total_semanas_persona_7_dias"] == 325

    # 3. Correlación espejo detectada con Pearson r >= 0.95 (referencia forense r ≈ 0.9869)
    assert reporte["total_pares_espejo"] >= 1
    top_par = reporte["pares_espejo"][0]
    assert top_par["pearson_r"] >= 0.98
    assert "COS-002" in {top_par["trabajador_a_id"], top_par["trabajador_b_id"]}


def test_prenomina_2027_piso_legal_esquemas_y_candado_calidad():
    params = ParametrosTemporada2027()

    # Caso A: 80 cajas en 6 días -> destajo $2,240 < piso $2,754.92 => subsidio $514.92
    r_piso = calcular_prenomina_semanal_2027(cajas_semana=80, dias_asistidos=6, params=params)
    assert r_piso["pago_destajo_mxn"] == 2240.00
    assert r_piso["piso_legal_proporcional_mxn"] == 2754.92
    assert r_piso["subsidio_piso_mxn"] == 514.92
    assert r_piso["salario_bruto_mxn"] == 2754.92
    assert r_piso["provision_carga_social_mxn"] == 1059.82

    # Caso B: 120 cajas con merma 2.5% (<= 3%) -> Retroactivo $30/caja = $3,600
    r_retro = calcular_prenomina_semanal_2027(
        cajas_semana=120,
        dias_asistidos=6,
        pct_rechazo_calidad=2.5,
        params=params,
        semana_iso=10,
        bono_permanencia_semanal_mxn=300.0,
    )
    assert r_retro["candado_calidad_aplicado"] is False
    assert r_retro["pago_destajo_mxn"] == 3600.00
    assert r_retro["subsidio_piso_mxn"] == 0.00
    assert r_retro["bono_permanencia_devengado_mxn"] == 300.00

    # Caso C: 120 cajas con merma 3.5% (> 3%) -> Candado calidad: pierde $30 y bono, queda a $28 = $3,360
    r_candado = calcular_prenomina_semanal_2027(
        cajas_semana=120,
        dias_asistidos=6,
        pct_rechazo_calidad=3.5,
        params=params,
        semana_iso=10,
        bono_permanencia_semanal_mxn=300.0,
    )
    assert r_candado["candado_calidad_aplicado"] is True
    assert r_candado["pago_destajo_mxn"] == 3360.00
    assert r_candado["bono_permanencia_devengado_mxn"] == 0.00

    # Caso D: Piso proporcional 3 días asistidos -> (3/6) * 2754.92 = $1,377.46
    r_prop = calcular_prenomina_semanal_2027(cajas_semana=20, dias_asistidos=3, params=params)
    assert r_prop["piso_legal_proporcional_mxn"] == 1377.46
    assert r_prop["salario_bruto_mxn"] == 1377.46

    # Caso E: Esquema ESCALONADO (119 * $28 + 1 * $30 = $3,362)
    r_esc = calcular_prenomina_semanal_2027(
        cajas_semana=120, dias_asistidos=6, params=params, esquema_override="ESCALONADO"
    )
    assert r_esc["pago_destajo_mxn"] == 3362.00

    # Caso F: 7 días sin descanso -> bandera tuvo_descanso = False
    r_7d = calcular_prenomina_semanal_2027(cajas_semana=130, dias_asistidos=7, params=params)
    assert r_7d["tuvo_descanso"] is False


def test_conciliacion_sobrante_modulo_y_economia_villas():
    # Conciliación OK
    ok = evaluar_conciliacion_modulo(500, 12, 513)
    assert ok["estatus_auditoria"] == "OK"

    # Descuadre > 2 cajas
    desc = evaluar_conciliacion_modulo(500, 10, 515)
    assert desc["estatus_auditoria"] == "ALERTA_DESCUADRE"
    assert desc["diferencia_no_explicada"] == 5.0

    # Cero sobrante en módulo con > 400 cajas
    cero = evaluar_conciliacion_modulo(520, 0, 520)
    assert cero["estatus_auditoria"] == "REVISAR_CERO_SOBRANTE"

    # Villas: 3 ocupantes -> $10,193.25/mes/ocupante y bajo punto de equilibrio
    v3 = evaluar_economia_villas(3)
    assert v3["capacidad_camas_villas"] == 160
    assert v3["camas_disponibles"] == 157
    assert v3["costo_fijo_mensual_por_ocupante"] == 10193.25
    assert v3["alerta_equilibrio"] == "BAJO_PUNTO_EQUILIBRIO_SUBSIDIO_ALTO"

    # Villas: 21 ocupantes -> OPERACION_RENTABLE
    v21 = evaluar_economia_villas(21)
    assert v21["alerta_equilibrio"] == "OPERACION_RENTABLE"

    # Bandera REVISAR_CAMA_VILLA (>2 semanas y <15 cajas/día)
    assert evaluar_bandera_cama_villa(semanas_estancia=3.0, promedio_cajas_dia=13.5) is True
    assert evaluar_bandera_cama_villa(semanas_estancia=1.5, promedio_cajas_dia=12.0) is False
    assert evaluar_bandera_cama_villa(semanas_estancia=3.0, promedio_cajas_dia=16.0) is False
