"""
Router FastAPI Fase 8:
  - Liquidaciones semanales reales multi-comercializador (Mastronardi, Hortifrut, Nacional)
  - Cruce automatico contra embarques_logistica (detecta diferencia de cajas -> CON_DISCREPANCIA)
  - Calculo automatico de fecha esperada de deposito (Hortifrut: martes semana 4 tras S1)
  - Registro de pago / deposito y exportacion CSV para Contabilidad y Direccion
"""

import csv
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
import io
from typing import Any, Dict, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.database import get_db
from app.core.security import AuthenticatedActor, require_permission

router = APIRouter(
    prefix="/api/v1/liquidaciones",
    tags=["Liquidaciones Reales Multi-Comercializador (Fase 8)"],
)


class CrearLiquidacionIn(BaseModel):
    contrato_id: str
    embarque_id: Optional[str] = None
    temporada: str = Field("2026-2027", max_length=30)
    semana_numero: int = Field(..., ge=1, le=53)
    fecha_inicio_semana: date
    fecha_fin_semana: date
    cajas_embarcadas: Optional[int] = Field(None, ge=0)
    cajas_liquidadas: int = Field(..., ge=0)
    precio_unitario_liquidado: float = Field(..., ge=0)
    retencion_planta_nueva: Optional[float] = Field(None, ge=0)
    deduccion_preenfrio: Optional[float] = Field(None, ge=0)
    retencion_material_consignado: Optional[float] = Field(None, ge=0)
    otras_deducciones: float = Field(0.0, ge=0)
    observaciones: Optional[str] = None


class MarcarPagadaIn(BaseModel):
    referencia_deposito: str = Field(..., min_length=3, max_length=100)
    observaciones: Optional[str] = None


def _uuid(raw: str, label: str) -> str:
    try:
        return str(uuid.UUID(raw))
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=404, detail=f"{label} inválido.") from exc


def _calcular_fecha_deposito_esperada(fecha_fin_semana: date, offset_semanas: int) -> date:
    """Calcula el martes correspondiente al offset de semanas (ej. Hortifrut S4 = +17 dias tras sabado S1)."""
    base = fecha_fin_semana + timedelta(days=max(offset_semanas, 1) * 7)
    # Ajustar al martes de esa semana (weekday 1 = martes)
    delta = (1 - base.weekday()) % 7
    return base + timedelta(days=delta)


@router.get("")
async def listar_liquidaciones(
    empresa_clave: Optional[str] = Query(None),
    estatus: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("liquidaciones.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["1=1"]
    params: Dict[str, Any] = {}
    if empresa_clave:
        clauses.append("e.clave = :emp")
        params["emp"] = empresa_clave.strip().upper()
    if estatus:
        clauses.append("l.estatus = :est")
        params["est"] = estatus.strip().upper()

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT
                    l.id::text, l.folio_liquidacion, e.clave AS empresa_clave,
                    cc.comprador_nombre, cc.codigo_contrato,
                    em.folio_embarque,
                    l.temporada, l.semana_numero,
                    l.fecha_inicio_semana::text, l.fecha_fin_semana::text,
                    l.fecha_deposito_esperada::text,
                    l.cajas_embarcadas, l.cajas_liquidadas, l.diferencia_cajas,
                    l.precio_unitario_liquidado::float, l.moneda,
                    l.ingreso_bruto::float, l.retencion_planta_nueva::float,
                    l.deduccion_preenfrio::float, l.retencion_material_consignado::float,
                    l.otras_deducciones::float, l.monto_neto_deposito::float,
                    l.estatus, l.referencia_deposito, l.observaciones, l.creado_en::text
                FROM liquidaciones_comerciales l
                JOIN empresas e ON e.id = l.empresa_id
                JOIN contratos_comerciales_config cc ON cc.id = l.contrato_id
                LEFT JOIN embarques_logistica em ON em.id = l.embarque_id
                WHERE {' AND '.join(clauses)}
                ORDER BY l.creado_en DESC
                LIMIT 100
                """
            ),
            params,
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("", status_code=status.HTTP_201_CREATED)
async def crear_liquidacion_comercial(
    data: CrearLiquidacionIn,
    actor: AuthenticatedActor = Depends(require_permission("liquidaciones.escribir", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    cid = _uuid(data.contrato_id, "contrato_id")
    contrato = (
        await db.execute(
            text(
                """
                SELECT id, empresa_id, moneda, comprador_nombre,
                       semanas_gracia_planta_nueva, deduccion_planta_por_caja,
                       preenfrio_facturado_aparte, tarifa_preenfrio_por_caja,
                       material_en_consignacion, retencion_material_por_caja,
                       semana_deposito_offset
                FROM contratos_comerciales_config
                WHERE id = CAST(:cid AS UUID)
                """
            ),
            {"cid": cid},
        )
    ).mappings().first()
    if not contrato:
        raise HTTPException(status_code=404, detail="Contrato comercial no encontrado.")

    eid = None
    cajas_emb = data.cajas_embarcadas if data.cajas_embarcadas is not None else data.cajas_liquidadas
    if data.embarque_id:
        eid = _uuid(data.embarque_id, "embarque_id")
        emb = (
            await db.execute(
                text("SELECT id, total_cajas FROM embarques_logistica WHERE id = CAST(:eid AS UUID)"),
                {"eid": eid},
            )
        ).mappings().first()
        if not emb:
            raise HTTPException(status_code=404, detail="Embarque referenciado no encontrado.")
        cajas_emb = int(emb["total_cajas"])

    dif_cajas = int(data.cajas_liquidadas) - int(cajas_emb)
    cajas_dec = Decimal(str(data.cajas_liquidadas))
    precio_dec = Decimal(str(data.precio_unitario_liquidado))
    ingreso_bruto = (cajas_dec * precio_dec).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    if data.retencion_planta_nueva is not None:
        ret_planta = Decimal(str(data.retencion_planta_nueva)).quantize(Decimal("0.01"))
    else:
        en_gracia = data.semana_numero <= int(contrato["semanas_gracia_planta_nueva"] or 0)
        ret_planta = (
            Decimal("0.00")
            if en_gracia
            else (cajas_dec * Decimal(str(contrato["deduccion_planta_por_caja"] or 0))).quantize(Decimal("0.01"))
        )

    ded_preenfrio = (
        Decimal(str(data.deduccion_preenfrio)).quantize(Decimal("0.01"))
        if data.deduccion_preenfrio is not None
        else Decimal("0.00")
    )
    ret_mat = (
        Decimal(str(data.retencion_material_consignado)).quantize(Decimal("0.01"))
        if data.retencion_material_consignado is not None
        else Decimal("0.00")
    )
    otras_ded = Decimal(str(data.otras_deducciones)).quantize(Decimal("0.01"))

    monto_neto = (ingreso_bruto - ret_planta - ded_preenfrio - ret_mat - otras_ded).quantize(Decimal("0.01"))
    estatus_calc = "CON_DISCREPANCIA" if dif_cajas != 0 else "CONCILIADA"

    offset = int(contrato["semana_deposito_offset"] or 2)
    fecha_dep_esp = _calcular_fecha_deposito_esperada(data.fecha_fin_semana, offset)

    seq_val = (await db.execute(text("SELECT nextval('seq_liquidacion_comercial_folio')"))).scalar()
    folio = f"LIQ-{date.today().year}-{int(seq_val):04d}"

    row = (
        await db.execute(
            text(
                """
                INSERT INTO liquidaciones_comerciales (
                    folio_liquidacion, empresa_id, contrato_id, embarque_id,
                    temporada, semana_numero, fecha_inicio_semana, fecha_fin_semana,
                    fecha_deposito_esperada, cajas_embarcadas, cajas_liquidadas, diferencia_cajas,
                    precio_unitario_liquidado, moneda, ingreso_bruto, retencion_planta_nueva,
                    deduccion_preenfrio, retencion_material_consignado, otras_deducciones,
                    monto_neto_deposito, estatus, observaciones, creado_por_usuario_id
                ) VALUES (
                    :folio, :emp, CAST(:cid AS UUID), CAST(:eid AS UUID),
                    :temp, :sem, :fini, :ffin,
                    :fdep, :cemb, :cliq, :dif,
                    :prec, :mon, :bruto, :rpl,
                    :dpre, :rmat, :otras,
                    :neto, :est, :obs, CAST(:uid AS UUID)
                )
                RETURNING
                    id::text, folio_liquidacion, semana_numero, fecha_deposito_esperada::text,
                    cajas_embarcadas, cajas_liquidadas, diferencia_cajas, moneda,
                    ingreso_bruto::float, retencion_planta_nueva::float,
                    deduccion_preenfrio::float, retencion_material_consignado::float,
                    monto_neto_deposito::float, estatus
                """
            ),
            {
                "folio": folio,
                "emp": contrato["empresa_id"],
                "cid": cid,
                "eid": eid,
                "temp": data.temporada,
                "sem": data.semana_numero,
                "fini": data.fecha_inicio_semana,
                "ffin": data.fecha_fin_semana,
                "fdep": fecha_dep_esp,
                "cemb": cajas_emb,
                "cliq": data.cajas_liquidadas,
                "dif": dif_cajas,
                "prec": precio_dec,
                "mon": contrato["moneda"],
                "bruto": ingreso_bruto,
                "rpl": ret_planta,
                "dpre": ded_preenfrio,
                "rmat": ret_mat,
                "otras": otras_ded,
                "neto": monto_neto,
                "est": estatus_calc,
                "obs": data.observaciones,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = dict(row)

    if eid and estatus_calc == "CONCILIADA":
        await db.execute(
            text("UPDATE embarques_logistica SET estatus = 'LIQUIDADO' WHERE id = CAST(:eid AS UUID)"),
            {"eid": eid},
        )

    await registrar_auditoria(
        db, actor, modulo="liquidaciones_comerciales", accion="CREAR_LIQUIDACION_COMERCIAL",
        tipo_entidad="liquidaciones_comerciales", id_entidad=created["id"],
        empresa_id=contrato["empresa_id"], datos_despues=created,
    )
    await db.commit()
    return created


@router.patch("/{liquidacion_id}/marcar-pagada")
async def marcar_liquidacion_pagada(
    liquidacion_id: str,
    data: MarcarPagadaIn,
    actor: AuthenticatedActor = Depends(require_permission("liquidaciones.escribir", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    lid = _uuid(liquidacion_id, "liquidacion_id")
    row = (
        await db.execute(
            text(
                """
                UPDATE liquidaciones_comerciales
                   SET estatus = 'PAGADA',
                       referencia_deposito = :ref,
                       observaciones = COALESCE(:obs, observaciones),
                       actualizado_en = NOW()
                 WHERE id = CAST(:lid AS UUID)
                RETURNING id::text, folio_liquidacion, estatus, referencia_deposito, monto_neto_deposito::float, empresa_id
                """
            ),
            {"lid": lid, "ref": data.referencia_deposito.strip(), "obs": data.observaciones},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Liquidación no encontrada.")
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="liquidaciones_comerciales", accion="MARCAR_LIQUIDACION_PAGADA",
        tipo_entidad="liquidaciones_comerciales", id_entidad=lid,
        empresa_id=updated["empresa_id"], datos_despues=updated,
    )
    await db.commit()
    return updated


@router.get("/exportar-csv")
async def exportar_liquidaciones_csv(
    actor: AuthenticatedActor = Depends(require_permission("liquidaciones.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    l.folio_liquidacion, e.clave AS empresa, cc.comprador_nombre,
                    l.temporada, l.semana_numero, l.fecha_deposito_esperada::text,
                    l.cajas_embarcadas, l.cajas_liquidadas, l.diferencia_cajas,
                    l.precio_unitario_liquidado::float, l.moneda,
                    l.ingreso_bruto::float, l.retencion_planta_nueva::float,
                    l.deduccion_preenfrio::float, l.retencion_material_consignado::float,
                    l.monto_neto_deposito::float, l.estatus, COALESCE(l.referencia_deposito, '') AS referencia_deposito
                FROM liquidaciones_comerciales l
                JOIN empresas e ON e.id = l.empresa_id
                JOIN contratos_comerciales_config cc ON cc.id = l.contrato_id
                ORDER BY l.creado_en DESC
                """
            )
        )
    ]
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "Folio", "Empresa", "Comercializador", "Temporada", "Semana", "Deposito Esperado",
        "Cajas Embarcadas", "Cajas Liquidadas", "Diferencia", "Precio Unit.", "Moneda",
        "Ingreso Bruto", "Ret. Planta", "Preenfrio", "Ret. Material", "Neto Deposito", "Estatus", "Referencia",
    ])
    for r in rows:
        writer.writerow([
            r["folio_liquidacion"], r["empresa"], r["comprador_nombre"], r["temporada"],
            r["semana_numero"], r["fecha_deposito_esperada"], r["cajas_embarcadas"],
            r["cajas_liquidadas"], r["diferencia_cajas"], r["precio_unitario_liquidado"],
            r["moneda"], r["ingreso_bruto"], r["retencion_planta_nueva"],
            r["deduccion_preenfrio"], r["retencion_material_consignado"],
            r["monto_neto_deposito"], r["estatus"], r["referencia_deposito"],
        ])
    return Response(
        content=buf.getvalue().encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="Liquidaciones_NFA_BIO.csv"'},
    )
