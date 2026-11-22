"""
Calculadores puros para densidades por modulo/ciclo, liquidaciones comerciales,
trazabilidad de etiqueta 2 lineas y control de dias folio / vida de anaquel.
Cero valores hardcodeados: toda formula opera exclusivamente sobre los parametros
cargados desde base de datos o enviados en la solicitud.
"""

from datetime import date, timedelta
from decimal import Decimal, ROUND_CEILING, ROUND_FLOOR, ROUND_HALF_UP
import re
from typing import Any, Dict, List, Optional


_DIA_OFFSET_DESDE_DOMINGO = {
    "DOMINGO": 0,
    "LUNES": 1,
    "MARTES": 2,
    "MIERCOLES": 3,
    "JUEVES": 4,
    "VIERNES": 5,
    "SABADO": 6,
}


def calcular_densidad_modulo(params: Dict[str, Any]) -> Dict[str, Any]:
    """
    Recalcula dinamicamente tramos_por_tunel, macetas_por_tramo, macetas_por_tunel,
    macetas_totales y plantas_totales segun el criterio parametrizado del modulo.
    """
    criterio = (params.get("criterio_calculo_densidad") or "DIRECTO").strip().upper()
    tuneles: Optional[int] = params.get("tuneles")
    lineas: Optional[int] = params.get("lineas_por_tunel")
    lados: Optional[int] = params.get("lados_por_linea")
    tramos: Optional[int] = params.get("tramos_por_tunel")
    largo_tramo_m = params.get("largo_tramo_m")
    espaciamiento_m = params.get("espaciamiento_m")
    macetas_por_tramo: Optional[int] = params.get("macetas_por_tramo")
    macetas_por_tunel: Optional[int] = params.get("macetas_por_tunel")
    macetas_totales: Optional[int] = params.get("macetas_totales")
    plantas_por_maceta = params.get("plantas_por_maceta")
    plantas_totales: Optional[int] = params.get("plantas_totales")
    slabs_totales: Optional[int] = params.get("slabs_totales")
    plantas_slab_min = params.get("plantas_por_slab_min")
    plantas_slab_max = params.get("plantas_por_slab_max")
    plantas_slab_obj = params.get("plantas_por_slab_objetivo")

    if criterio in {"FLOOR_55CM", "FLOOR_BASE_327", "GEOMETRIA_TRAMO"}:
        if tramos is None and lineas is not None and lados is not None:
            tramos = int(lineas) * int(lados)
        if tramos is None or tuneles is None:
            raise ValueError(
                "Para criterio geometrico/tramo se requieren tuneles y (tramos_por_tunel o lineas_por_tunel * lados_por_linea)."
            )

        if macetas_por_tramo is None:
            if largo_tramo_m is None or espaciamiento_m is None:
                raise ValueError(
                    "Se requiere macetas_por_tramo o bien largo_tramo_m y espaciamiento_m > 0."
                )
            largo_d = Decimal(str(largo_tramo_m))
            esp_d = Decimal(str(espaciamiento_m))
            if esp_d <= Decimal("0"):
                raise ValueError("espaciamiento_m debe ser mayor a 0.")
            macetas_por_tramo = int((largo_d / esp_d).to_integral_value(rounding=ROUND_FLOOR))

        macetas_por_tunel = int(tramos) * int(macetas_por_tramo)
        macetas_totales = int(tuneles) * int(macetas_por_tunel)

        if plantas_por_maceta is None:
            raise ValueError("plantas_por_maceta es obligatorio para calcular plantas_totales.")
        plantas_totales = int(
            (Decimal(macetas_totales) * Decimal(str(plantas_por_maceta))).to_integral_value(
                rounding=ROUND_HALF_UP
            )
        )

    elif criterio == "DIRECTO_MACETA_35L":
        if macetas_totales is not None and plantas_por_maceta is not None:
            plantas_totales = int(
                (Decimal(macetas_totales) * Decimal(str(plantas_por_maceta))).to_integral_value(
                    rounding=ROUND_HALF_UP
                )
            )
        elif plantas_totales is not None and macetas_totales is None:
            macetas_totales = int(plantas_totales)
            plantas_por_maceta = Decimal("1.00")
        if plantas_totales is None:
            raise ValueError("Para DIRECTO_MACETA_35L indique macetas_totales o plantas_totales.")

    elif criterio == "RANGO_PLANTAS_SLAB":
        if plantas_slab_min is not None and plantas_slab_max is not None:
            min_d = Decimal(str(plantas_slab_min))
            max_d = Decimal(str(plantas_slab_max))
            if max_d < min_d:
                raise ValueError("plantas_por_slab_max debe ser >= plantas_por_slab_min.")
            if plantas_slab_obj is not None:
                obj_d = Decimal(str(plantas_slab_obj))
                if obj_d < min_d or obj_d > max_d:
                    raise ValueError(
                        f"plantas_por_slab_objetivo ({obj_d}) debe estar entre [{min_d}, {max_d}]."
                    )
        if slabs_totales is not None and plantas_slab_obj is not None:
            plantas_totales = int(
                (Decimal(slabs_totales) * Decimal(str(plantas_slab_obj))).to_integral_value(
                    rounding=ROUND_HALF_UP
                )
            )
        elif plantas_totales is None:
            plantas_totales = 0
    else:
        if plantas_totales is None:
            if macetas_totales is not None and plantas_por_maceta is not None:
                plantas_totales = int(
                    (Decimal(macetas_totales) * Decimal(str(plantas_por_maceta))).to_integral_value(
                        rounding=ROUND_HALF_UP
                    )
                )
            else:
                plantas_totales = 0

    return {
        "tuneles": tuneles,
        "lineas_por_tunel": lineas,
        "lados_por_linea": lados,
        "tramos_por_tunel": tramos,
        "largo_tramo_m": largo_tramo_m,
        "espaciamiento_m": espaciamiento_m,
        "criterio_calculo_densidad": criterio,
        "macetas_por_tramo": macetas_por_tramo,
        "macetas_por_tunel": macetas_por_tunel,
        "macetas_totales": macetas_totales,
        "plantas_por_maceta": plantas_por_maceta,
        "plantas_totales": int(plantas_totales),
        "slabs_totales": slabs_totales,
        "plantas_por_slab_min": plantas_slab_min,
        "plantas_por_slab_max": plantas_slab_max,
        "plantas_por_slab_objetivo": plantas_slab_obj,
    }


def simular_liquidacion_semanal(
    *,
    cajas_vendidas: Decimal,
    semana_cosecha: int,
    precio_fijo_caja: Decimal,
    semanas_gracia_planta_nueva: int,
    deduccion_planta_por_caja: Decimal,
    cajas_por_tarima_estandar: int,
    adeudo_historico_saldo_actual: Decimal,
) -> Dict[str, Any]:
    """
    Liquidacion semanal por caja (Mastronardi u otros) manteniendo el adeudo
    historico diferido 100% aislado de la retencion semanal de planta nueva.
    """
    ingreso_bruto = (cajas_vendidas * precio_fijo_caja).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    en_gracia = semana_cosecha <= semanas_gracia_planta_nueva
    retencion_planta = (
        Decimal("0.00")
        if en_gracia
        else (cajas_vendidas * deduccion_planta_por_caja).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
    )
    descuento_adeudo_historico_semanal = Decimal("0.00")
    neto_a_liquidar = (ingreso_bruto - retencion_planta).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    tarimas_eq = (
        (cajas_vendidas / Decimal(cajas_por_tarima_estandar)).quantize(
            Decimal("0.0001"), rounding=ROUND_HALF_UP
        )
        if cajas_por_tarima_estandar > 0
        else Decimal("0.0000")
    )

    return {
        "semana_cosecha": semana_cosecha,
        "cajas_vendidas": float(cajas_vendidas),
        "tarimas_equivalentes": float(tarimas_eq),
        "cajas_por_tarima_estandar": cajas_por_tarima_estandar,
        "precio_fijo_caja": float(precio_fijo_caja),
        "en_periodo_gracia": en_gracia,
        "semanas_gracia_planta_nueva": semanas_gracia_planta_nueva,
        "ingreso_bruto": float(ingreso_bruto),
        "retencion_planta_nueva": float(retencion_planta),
        "descuento_adeudo_historico_semanal": float(descuento_adeudo_historico_semanal),
        "adeudo_historico_saldo_intacto": float(adeudo_historico_saldo_actual),
        "neto_a_liquidar": float(neto_a_liquidar),
    }


def simular_empaque_y_liquidacion_presentacion(
    *,
    cajas_entregadas: int,
    kg_netos_por_caja: Decimal,
    sobrepeso_deshidratacion_pct: Decimal,
    precio_por_kg: Decimal,
    moneda_fruta: str,
    estiba_max_cajas_tarima: Optional[int],
    tope_operativo_cajas_min: Optional[int],
    tope_operativo_cajas_max: Optional[int],
    preenfrio_facturado_aparte: bool,
    tarifa_preenfrio_por_caja: Decimal,
    moneda_preenfrio: str,
    material_en_consignacion: bool,
    retencion_material_por_caja: Decimal,
    moneda_retencion_material: str,
) -> Dict[str, Any]:
    """
    Calcula peso neto liquidable vs peso de empaque con sobrepeso de deshidratacion
    (ej. +3.0% Hortifrut), servicio de preenfrio facturado aparte (sin alterar
    precio/kg de fruta), retencion de material consignado ($1.00 MXN/caja) y
    validacion de estiba / tope operativo de transporte.
    """
    cajas_d = Decimal(cajas_entregadas)
    kg_netos_totales = (cajas_d * kg_netos_por_caja).quantize(
        Decimal("0.0001"), rounding=ROUND_HALF_UP
    )
    factor_sobrepeso = Decimal("1") + (sobrepeso_deshidratacion_pct / Decimal("100"))
    kg_empaque_con_sobrepeso = (kg_netos_totales * factor_sobrepeso).quantize(
        Decimal("0.0001"), rounding=ROUND_HALF_UP
    )
    kg_sobrepeso_deshidratacion = (kg_empaque_con_sobrepeso - kg_netos_totales).quantize(
        Decimal("0.0001"), rounding=ROUND_HALF_UP
    )

    # Liquidacion estrictamente sobre peso neto sin merma, sin restar preenfrio al precio/kg
    ingreso_fruta_peso_neto = (kg_netos_totales * precio_por_kg).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    cargo_preenfrio_aparte = (
        (cajas_d * tarifa_preenfrio_por_caja).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if preenfrio_facturado_aparte
        else Decimal("0.00")
    )
    retencion_material_total = (
        (cajas_d * retencion_material_por_caja).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if material_en_consignacion
        else Decimal("0.00")
    )

    tarimas_necesarias = (
        int((cajas_d / Decimal(estiba_max_cajas_tarima)).to_integral_value(rounding=ROUND_CEILING))
        if estiba_max_cajas_tarima
        else None
    )
    excede_estiba_una_tarima = (
        bool(estiba_max_cajas_tarima and cajas_entregadas > estiba_max_cajas_tarima)
    )
    excede_tope_transporte = (
        bool(tope_operativo_cajas_max and cajas_entregadas > tope_operativo_cajas_max)
    )

    return {
        "cajas_entregadas": cajas_entregadas,
        "kg_netos_por_caja": float(kg_netos_por_caja),
        "sobrepeso_deshidratacion_pct": float(sobrepeso_deshidratacion_pct),
        "kg_netos_liquidables": float(kg_netos_totales),
        "kg_empaque_con_sobrepeso": float(kg_empaque_con_sobrepeso),
        "kg_sobrepeso_empaque": float(kg_sobrepeso_deshidratacion),
        "precio_por_kg_inalterado": float(precio_por_kg),
        "moneda_fruta": moneda_fruta,
        "ingreso_fruta_sobre_peso_neto": float(ingreso_fruta_peso_neto),
        "preenfrio_facturado_aparte": preenfrio_facturado_aparte,
        "cargo_preenfrio_separado": float(cargo_preenfrio_aparte),
        "moneda_preenfrio": moneda_preenfrio,
        "material_en_consignacion": material_en_consignacion,
        "retencion_material_consignado": float(retencion_material_total),
        "moneda_retencion_material": moneda_retencion_material,
        "estiba_max_cajas_tarima": estiba_max_cajas_tarima,
        "tarimas_requeridas": tarimas_necesarias,
        "excede_estiba_una_tarima": excede_estiba_una_tarima,
        "tope_operativo_cajas_min": tope_operativo_cajas_min,
        "tope_operativo_cajas_max": tope_operativo_cajas_max,
        "excede_tope_operativo_transporte": excede_tope_transporte,
    }


def evaluar_etiqueta_y_dias_folio(
    *,
    fecha_cosecha: date,
    fecha_recepcion_cooler: date,
    fecha_embarque: Optional[date],
    sector_codigo: str,
    productor_codigo: str,
    huerto_codigo: str,
    variedad_codigo: str,
    vida_anaquel_dias: int,
    dias_transito_destino: int,
    max_dias_folio_cosecha_a_cooler: int,
    accion_exceso_dias_folio: str,
    semana_facturacion_offset: int,
    semana_deposito_offset: int,
    dia_deposito: str,
    frecuencia_embarque_sugerida: List[str],
) -> Dict[str, Any]:
    """
    Genera etiqueta obligatoria de 2 lineas basada ESTRICTAMENTE en fecha_cosecha
    (nunca fecha_embarque):
      Linea 1 = MMDDAA + SS (sector 2 digitos)
      Linea 2 = PPPP (productor 4 digitos) + H (huerto 1 digito) + VVV (variedad 3 digitos)
    Evalua dias folio (fecha_recepcion_cooler - fecha_cosecha) y calcula ciclo
    de liquidacion semanal domingo-sabado (S1 entrega, S2 cont., S3 factura, martes S4 deposito).
    """
    ss = sector_codigo.strip()
    pppp = productor_codigo.strip()
    h = huerto_codigo.strip()
    vvv = variedad_codigo.strip()

    if not re.fullmatch(r"\d{2}", ss):
        raise ValueError("sector_codigo (SS) debe tener exactamente 2 dígitos numéricos.")
    if not re.fullmatch(r"\d{4}", pppp):
        raise ValueError("productor_codigo (PPPP) debe tener exactamente 4 dígitos numéricos.")
    if not re.fullmatch(r"\d{1}", h):
        raise ValueError("huerto_codigo (H) debe tener exactamente 1 dígito numérico.")
    if not re.fullmatch(r"\d{3}", vvv):
        raise ValueError("variedad_codigo (VVV) debe tener exactamente 3 dígitos numéricos.")

    dias_folio = (fecha_recepcion_cooler - fecha_cosecha).days
    if dias_folio < 0:
        raise ValueError("fecha_recepcion_cooler no puede ser anterior a fecha_cosecha.")

    # Etiqueta basada ESTRICTAMENTE en fecha_cosecha (MMDDAA + SS), jamas fecha_embarque
    mmddaa = fecha_cosecha.strftime("%m%d%y")
    linea_1 = f"{mmddaa}{ss}"
    linea_2 = f"{pppp}{h}{vvv}"

    excede_folio = dias_folio > max_dias_folio_cosecha_a_cooler
    if not excede_folio:
        estatus_folio = "APROBADO"
    else:
        estatus_folio = "BLOQUEADO" if accion_exceso_dias_folio.upper() == "BLOQUEAR" else "ALERTA"

    vida_anaquel_restante = max(0, vida_anaquel_dias - dias_folio)
    dias_venta_estimados = max(0, vida_anaquel_restante - dias_transito_destino)

    # Ciclo semanal Domingo -> Sabado anclado en fecha_recepcion_cooler
    # En Python: Monday=0 .. Saturday=5, Sunday=6 -> dias desde domingo = (weekday + 1) % 7
    offset_desde_domingo = (fecha_recepcion_cooler.weekday() + 1) % 7
    s1_inicio = fecha_recepcion_cooler - timedelta(days=offset_desde_domingo)
    s1_fin = s1_inicio + timedelta(days=6)
    s2_inicio = s1_inicio + timedelta(days=7)
    s2_fin = s2_inicio + timedelta(days=6)
    s3_inicio = s1_inicio + timedelta(days=7 * semana_facturacion_offset)
    s3_fin = s3_inicio + timedelta(days=6)
    s4_inicio = s1_inicio + timedelta(days=7 * semana_deposito_offset)
    dia_offset = _DIA_OFFSET_DESDE_DOMINGO.get(dia_deposito.strip().upper(), 2)
    fecha_deposito = s4_inicio + timedelta(days=dia_offset)

    return {
        "etiqueta_2_lineas": {
            "linea_1": linea_1,
            "linea_2": linea_2,
            "base_fecha_utilizada": "FECHA_COSECHA",
            "fecha_cosecha": fecha_cosecha.isoformat(),
            "fecha_embarque_ignorada_en_etiqueta": fecha_embarque.isoformat() if fecha_embarque else None,
        },
        "control_dias_folio": {
            "dias_folio": dias_folio,
            "max_dias_permitidos": max_dias_folio_cosecha_a_cooler,
            "excede_limite": excede_folio,
            "estatus": estatus_folio,
            "accion_configurada": accion_exceso_dias_folio.upper(),
            "vida_anaquel_total_dias": vida_anaquel_dias,
            "vida_anaquel_restante_dias": vida_anaquel_restante,
            "dias_transito_destino": dias_transito_destino,
            "dias_venta_disponibles_estimados": dias_venta_estimados,
            "frecuencia_embarque_sugerida": frecuencia_embarque_sugerida,
        },
        "ciclo_liquidacion_semanal": {
            "base_ciclo": "DOMINGO_A_SABADO_POR_RECEPCION_COOLER",
            "fecha_recepcion_cooler": fecha_recepcion_cooler.isoformat(),
            "semana_1_entrega": {"inicio": s1_inicio.isoformat(), "fin": s1_fin.isoformat()},
            "semana_2_continuacion": {"inicio": s2_inicio.isoformat(), "fin": s2_fin.isoformat()},
            "semana_3_facturacion": {"inicio": s3_inicio.isoformat(), "fin": s3_fin.isoformat()},
            "semana_4_deposito": {
                "dia_deposito": dia_deposito.upper(),
                "fecha_deposito": fecha_deposito.isoformat(),
            },
        },
    }
