"""
Router FastAPI Fase 10:
  - Centro Ejecutivo de Alertas Criticas Unificadas (/api/v1/ejecutivo/alertas)
    agregando en tiempo real: bloqueos PHI, alertas Priva CE/pH, plagas criticas,
    discrepancias de liquidacion, stock minimo en almacen, transporte 3.5t no apto
    y solicitudes nuevas de RH.
  - Reporte Ejecutivo Diario descargable en PDF (/api/v1/ejecutivo/reporte-diario-pdf)
    + texto compacto listo para compartir por WhatsApp desde el celular.
"""

from datetime import date
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, Response
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import AuthenticatedActor, get_current_user
from app.modules.rh_reclutamiento.doc_engine import build_pdf_bytes

router = APIRouter(
    prefix="/api/v1/ejecutivo",
    tags=["Centro Ejecutivo de Alertas y Reporte Diario (Fase 10)"],
)


async def _collect_executive_alerts(db: AsyncSession) -> Dict[str, Any]:
    alertas: List[Dict[str, Any]] = []

    # 1. Lotes bloqueados por intervalo de seguridad (PHI) o cuarentena
    lotes_phi = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id, codigo_lote, nombre_sector, estatus_fitosanitario
                FROM lotes_produccion
                WHERE activo = TRUE AND estatus_fitosanitario <> 'LIBRE_CORTE'
                ORDER BY id
                """
            )
        )
    ]
    for l in lotes_phi:
        alertas.append({
            "severidad": "CRITICA",
            "categoria": "BLOQUEO_PHI",
            "departamento_destino": "produccion",
            "titulo": f"Bloqueo Fitosanitario en {l['nombre_sector']} ({l['codigo_lote']})",
            "detalle": f"Estatus actual: {l['estatus_fitosanitario']}. Corte bloqueado hasta liberación.",
            "fecha": date.today().isoformat(),
        })

    # 2. Alertas de Fertirrigacion Priva (ultimos 7 dias)
    fert_rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT modulo_codigo, fecha_lectura::text, diagnostico_automatico
                FROM bitacora_fertirrigacion
                WHERE (alerta_ph = TRUE OR alerta_ce_drenaje = TRUE)
                  AND fecha_lectura >= CURRENT_DATE - INTERVAL '7 days'
                ORDER BY creado_en DESC
                LIMIT 10
                """
            )
        )
    ]
    for f in fert_rows:
        alertas.append({
            "severidad": "ALTA",
            "categoria": "FERTIRRIGACION_PRIVA",
            "departamento_destino": "produccion",
            "titulo": f"Alerta Priva CE/pH en {f['modulo_codigo']}",
            "detalle": f["diagnostico_automatico"],
            "fecha": f["fecha_lectura"],
        })

    # 3. Plagas con umbral superado (ultimos 7 dias)
    plaga_rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT modulo_codigo, fecha_monitoreo::text, plaga_o_enfermedad, severidad, incidencia_pct::float
                FROM monitoreo_plagas_sanidad
                WHERE umbral_superado = TRUE
                  AND fecha_monitoreo >= CURRENT_DATE - INTERVAL '7 days'
                ORDER BY creado_en DESC
                LIMIT 10
                """
            )
        )
    ]
    for p in plaga_rows:
        alertas.append({
            "severidad": "CRITICA" if p["severidad"] == "CRITICA" else "ALTA",
            "categoria": "PLAGA_CRITICA",
            "departamento_destino": "produccion",
            "titulo": f"Plaga {p['plaga_o_enfermedad']} ({p['severidad']}) en {p['modulo_codigo']}",
            "detalle": f"Incidencia reportada: {p['incidencia_pct']}%.",
            "fecha": p["fecha_monitoreo"],
        })

    # 4. Liquidaciones con discrepancia de cajas
    liq_rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT l.folio_liquidacion, cc.comprador_nombre, l.diferencia_cajas, l.creado_en::date::text AS fecha
                FROM liquidaciones_comerciales l
                JOIN contratos_comerciales_config cc ON cc.id = l.contrato_id
                WHERE l.estatus = 'CON_DISCREPANCIA'
                ORDER BY l.creado_en DESC
                LIMIT 10
                """
            )
        )
    ]
    for lq in liq_rows:
        alertas.append({
            "severidad": "ALTA",
            "categoria": "LIQUIDACION_DISCREPANCIA",
            "departamento_destino": "direccion",
            "titulo": f"Discrepancia en Liquidación {lq['folio_liquidacion']} ({lq['comprador_nombre']})",
            "detalle": f"Diferencia de {lq['diferencia_cajas']} cajas contra embarque.",
            "fecha": lq["fecha"],
        })

    # 5. Insumos de almacen por debajo del stock minimo
    stock_rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT codigo_insumo, nombre, stock_actual::float, stock_minimo::float, unidad_medida
                FROM almacen_insumos_stock
                WHERE activo = TRUE AND stock_actual <= stock_minimo
                ORDER BY nombre
                LIMIT 10
                """
            )
        )
    ]
    for s in stock_rows:
        alertas.append({
            "severidad": "MEDIA",
            "categoria": "STOCK_MINIMO_ALMACEN",
            "departamento_destino": "config",
            "titulo": f"Stock bajo en Almacén: {s['nombre']}",
            "detalle": f"Disponible: {s['stock_actual']} {s['unidad_medida']} (mínimo: {s['stock_minimo']}).",
            "fecha": date.today().isoformat(),
        })

    # 6. Unidades de transporte 3.5t marcadas como NO APTO (ultimos 7 dias)
    trans_rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT placas_unidad, chofer_nombre, fecha_viaje::text
                FROM transporte_bitacora_previaje
                WHERE apto_para_salir = FALSE
                  AND fecha_viaje >= CURRENT_DATE - INTERVAL '7 days'
                ORDER BY creado_en DESC
                LIMIT 5
                """
            )
        )
    ]
    for tr in trans_rows:
        alertas.append({
            "severidad": "CRITICA",
            "categoria": "TRANSPORTE_NO_APTO",
            "departamento_destino": "config",
            "titulo": f"Unidad 3.5t NO APTA: {tr['placas_unidad']}",
            "detalle": f"Chofer: {tr['chofer_nombre']}. Revisar licencia, mecánica o inocuidad antes de salir.",
            "fecha": tr["fecha_viaje"],
        })

    # 7. Nuevas solicitudes QR de Recursos Humanos pendientes de revisar
    rh_nuevos = int(
        (await db.execute(text("SELECT COUNT(*) FROM solicitudes_empleo WHERE estado = 'NUEVO'"))).scalar() or 0
    )
    if rh_nuevos > 0:
        alertas.append({
            "severidad": "INFO",
            "categoria": "RH_NUEVOS_CANDIDATOS",
            "departamento_destino": "rh",
            "titulo": f"{rh_nuevos} solicitud(es) nuevas de empleo en RH",
            "detalle": "Prospectos recibidos desde portal QR pendientes de evaluación P1–A3.",
            "fecha": date.today().isoformat(),
        })

    # KPIs rapidos para resumen WhatsApp y PDF
    tot_plantas = int(
        (await db.execute(text("SELECT COALESCE(SUM(plantas_totales), 0) FROM config_modulos_cultivo WHERE activo = TRUE"))).scalar() or 0
    )
    tot_embarques = int(
        (await db.execute(text("SELECT COUNT(*) FROM embarques_logistica"))).scalar() or 0
    )
    saldo_adeudo = float(
        (await db.execute(text("SELECT COALESCE(SUM(saldo_pendiente), 0) FROM contratos_adeudos_diferidos WHERE estatus = 'ACTIVO'"))).scalar() or 0.0
    )

    criticas = sum(1 for a in alertas if a["severidad"] == "CRITICA")
    altas = sum(1 for a in alertas if a["severidad"] == "ALTA")

    wa_lines = [
        f"*RESUMEN EJECUTIVO NFA & BIO ({date.today().isoformat()})*",
        f"- Poblacion activa: {tot_plantas:,} plantas",
        f"- Embarques registrados: {tot_embarques}",
        f"- Adeudo diferido aislado: ${saldo_adeudo:,.2f} USD",
        f"- Alertas criticas: {criticas} | Altas: {altas} | Total: {len(alertas)}",
    ]
    for a in alertas[:5]:
        wa_lines.append(f"  * [{a['severidad']}] {a['titulo']}")

    return {
        "fecha_corte": date.today().isoformat(),
        "total_criticas": criticas,
        "total_altas": altas,
        "total_alertas": len(alertas),
        "kpis": {
            "total_plantas_activas": tot_plantas,
            "total_embarques": tot_embarques,
            "saldo_adeudo_diferido_usd": saldo_adeudo,
            "solicitudes_rh_nuevas": rh_nuevos,
        },
        "alertas": alertas,
        "resumen_whatsapp_texto": "\n".join(wa_lines),
    }


@router.get("/alertas")
async def obtener_alertas_ejecutivas(
    actor: AuthenticatedActor = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await _collect_executive_alerts(db)


@router.get("/reporte-diario-pdf")
async def descargar_reporte_diario_direccion_pdf(
    actor: AuthenticatedActor = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    data = await _collect_executive_alerts(db)
    k = data["kpis"]
    lines = [
        f"REPORTE EJECUTIVO DIARIO - NFA & BIO BERRIES ({data['fecha_corte']})",
        f"Generado para: {actor.nombre_completo} ({actor.username})",
        "",
        "1. INDICADORES CLAVE DE OPERACION Y FINANZAS:",
        f"   - Poblacion activa en invernaderos: {k['total_plantas_activas']:,} plantas",
        f"   - Embarques / Packing Lists registrados: {k['total_embarques']}",
        f"   - Saldo adeudo diferido aislado (Mastronardi): ${k['saldo_adeudo_diferido_usd']:,.2f} USD",
        f"   - Solicitudes RH nuevas por atender: {k['solicitudes_rh_nuevas']}",
        "",
        f"2. CENTRO DE ALERTAS CRITICAS (Criticas: {data['total_criticas']} | Altas: {data['total_altas']} | Total: {data['total_alertas']}):",
    ]
    if not data["alertas"]:
        lines.append("   - Sin alertas criticas ni desviaciones activas al corte.")
    else:
        for a in data["alertas"]:
            lines.append(f"   [{a['severidad']}] {a['titulo']} ({a['fecha']}) -> {a['detalle']}")

    pdf_bytes = build_pdf_bytes(f"Reporte Ejecutivo {data['fecha_corte']}", "\n".join(lines))
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="Reporte_Ejecutivo_NFA_BIO_{data["fecha_corte"]}.pdf"'
        },
    )
