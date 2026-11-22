"""
Router FastAPI Fase 6:
  - Armado de tarimas CHEP con etiqueta 2 lineas desde fecha de cosecha y calculo de sobrepeso (+3%)
  - Embarques y Packing List / Manifiesto descargable (PDF / CSV) con bloqueo duro >3 dias folio
  - Descuento automatico en kardex_material_consignado y calculo de preenfrio/retencion desde contrato
"""

import csv
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
import hashlib
import io
from typing import Any, Dict, List, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.database import get_db
from app.core.security import AuthenticatedActor, require_permission
from app.modules.rh_reclutamiento.doc_engine import build_pdf_bytes

router = APIRouter(
    prefix="/api/v1/empaque",
    tags=["Empaque, Cuarto Frío, Embarques y Material Consignado (Fase 6)"],
)


class CrearTarimaIn(BaseModel):
    contrato_id: str
    presentacion_id: str
    lote_id: Optional[int] = None
    fecha_cosecha: date
    cajas_totales: int = Field(..., gt=0)
    sector_codigo: str = Field("01", min_length=2, max_length=2)
    productor_codigo: str = Field("1042", min_length=4, max_length=4)
    huerto_codigo: str = Field("1", min_length=1, max_length=1)
    variedad_codigo: str = Field("DJB", min_length=3, max_length=3)
    temp_preenfrio_c: Optional[float] = Field(None, ge=-5, le=35)
    observaciones: Optional[str] = None


class CrearEmbarqueIn(BaseModel):
    contrato_id: str
    tarima_ids: List[str] = Field(..., min_length=1)
    fecha_embarque: date = Field(default_factory=date.today)
    fecha_recepcion_cooler: date
    chofer_nombre: str = Field(..., min_length=3, max_length=120)
    placas_unidad: str = Field(..., min_length=3, max_length=30)
    unidad_capacidad_ton: float = Field(3.5, gt=0)
    destino_cooler: Optional[str] = None
    observaciones: Optional[str] = None


class MovimientoKardexIn(BaseModel):
    contrato_id: str
    tipo_movimiento: str = Field(
        ...,
        pattern="^(ENTRADA_PROVEEDOR|SALIDA_EMBARQUE|MERMA_DANO|AJUSTE_CONCILIACION)$",
    )
    material_tipo: str = Field(..., pattern="^(TARIMA_CHEP|CARTON|CLAMSHELL)$")
    cantidad: int = Field(..., description="Positivo para entradas, negativo para salidas/mermas")
    referencia_folio: Optional[str] = Field(None, max_length=60)
    observaciones: Optional[str] = None


def _uuid(raw: str, label: str) -> str:
    try:
        return str(uuid.UUID(raw))
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=404, detail=f"{label} inválido.") from exc


@router.get("/tarimas")
async def listar_tarimas(
    estatus: Optional[str] = Query(None),
    empresa_clave: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("empaque_embarques.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["1=1"]
    params: Dict[str, Any] = {}
    if estatus:
        clauses.append("t.estatus = :est")
        params["est"] = estatus.strip().upper()
    if empresa_clave:
        clauses.append("e.clave = :emp")
        params["emp"] = empresa_clave.strip().upper()

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT
                    t.id::text, t.folio_tarima, e.clave AS empresa_clave, c.codigo AS cultivo_codigo,
                    t.contrato_id::text, cc.comprador_nombre, cc.codigo_contrato,
                    t.presentacion_id::text, p.nombre_presentacion,
                    t.fecha_cosecha::text, t.fecha_empaque::text,
                    t.cajas_totales, t.peso_neto_kg::float, t.peso_bruto_con_sobrepeso_kg::float,
                    t.etiqueta_linea_1, t.etiqueta_linea_2, t.temp_preenfrio_c::float,
                    t.estatus, t.observaciones, t.creado_en::text
                FROM tarimas_empaque t
                JOIN empresas e ON e.id = t.empresa_id
                JOIN cultivos c ON c.id = t.cultivo_id
                JOIN contratos_comerciales_config cc ON cc.id = t.contrato_id
                JOIN presentaciones_empaque_config p ON p.id = t.presentacion_id
                WHERE {' AND '.join(clauses)}
                ORDER BY t.creado_en DESC
                LIMIT 100
                """
            ),
            params,
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("/tarimas", status_code=status.HTTP_201_CREATED)
async def crear_tarima_empaque(
    data: CrearTarimaIn,
    actor: AuthenticatedActor = Depends(require_permission("empaque_embarques.escribir", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    cid = _uuid(data.contrato_id, "contrato_id")
    pid = _uuid(data.presentacion_id, "presentacion_id")

    contrato = (
        await db.execute(
            text("SELECT id, empresa_id, cultivo_id, cajas_por_tarima_estandar FROM contratos_comerciales_config WHERE id = CAST(:cid AS UUID)"),
            {"cid": cid},
        )
    ).mappings().first()
    if not contrato:
        raise HTTPException(status_code=404, detail="Contrato comercial no encontrado.")

    pres = (
        await db.execute(
            text(
                """
                SELECT id, nombre_presentacion, kg_netos_por_caja,
                       sobrepeso_deshidratacion_pct, estiba_max_cajas_tarima
                FROM presentaciones_empaque_config
                WHERE id = CAST(:pid AS UUID)
                """
            ),
            {"pid": pid},
        )
    ).mappings().first()
    if not pres:
        raise HTTPException(status_code=404, detail="Presentación de empaque no encontrada.")

    max_estiba = pres["estiba_max_cajas_tarima"] or contrato["cajas_por_tarima_estandar"] or 240
    if data.cajas_totales > int(max_estiba):
        raise HTTPException(
            status_code=422,
            detail=f"La tarima excede la estiba máxima configurada ({max_estiba} cajas) para {pres['nombre_presentacion']}.",
        )

    cajas_dec = Decimal(str(data.cajas_totales))
    kg_neto = (cajas_dec * Decimal(str(pres["kg_netos_por_caja"]))).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
    sobrepeso_factor = Decimal("1") + (Decimal(str(pres["sobrepeso_deshidratacion_pct"])) / Decimal("100"))
    kg_bruto = (kg_neto * sobrepeso_factor).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)

    # Etiqueta 2 lineas estrictamente basada en fecha_cosecha: MMDDAA+SS / PPPP+H+VVV
    mmddaa = data.fecha_cosecha.strftime("%m%d%y")
    linea_1 = f"{mmddaa}{data.sector_codigo.strip().upper()}"
    linea_2 = f"{data.productor_codigo.strip().upper()}{data.huerto_codigo.strip().upper()}{data.variedad_codigo.strip().upper()}"

    seq_val = (await db.execute(text("SELECT nextval('seq_tarima_empaque_folio')"))).scalar()
    folio = f"TAR-{date.today().year}-{int(seq_val):04d}"
    estatus_ini = "EN_PREENFRIO" if data.temp_preenfrio_c is not None else "ARMADA"

    row = (
        await db.execute(
            text(
                """
                INSERT INTO tarimas_empaque (
                    folio_tarima, empresa_id, cultivo_id, contrato_id, presentacion_id, lote_id,
                    fecha_cosecha, cajas_totales, peso_neto_kg, peso_bruto_con_sobrepeso_kg,
                    etiqueta_linea_1, etiqueta_linea_2, temp_preenfrio_c, estatus, observaciones, creado_por_usuario_id
                ) VALUES (
                    :folio, :emp, :cult, CAST(:cid AS UUID), CAST(:pid AS UUID), :lid,
                    :fcos, :cajas, :kgn, :kgb,
                    :l1, :l2, :temp, :est, :obs, CAST(:uid AS UUID)
                )
                RETURNING
                    id::text, folio_tarima, fecha_cosecha::text, cajas_totales,
                    peso_neto_kg::float, peso_bruto_con_sobrepeso_kg::float,
                    etiqueta_linea_1, etiqueta_linea_2, estatus
                """
            ),
            {
                "folio": folio,
                "emp": contrato["empresa_id"],
                "cult": contrato["cultivo_id"],
                "cid": cid,
                "pid": pid,
                "lid": data.lote_id,
                "fcos": data.fecha_cosecha,
                "cajas": data.cajas_totales,
                "kgn": kg_neto,
                "kgb": kg_bruto,
                "l1": linea_1,
                "l2": linea_2,
                "temp": data.temp_preenfrio_c,
                "est": estatus_ini,
                "obs": data.observaciones,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = dict(row)

    await registrar_auditoria(
        db, actor, modulo="empaque_embarques", accion="ARMAR_TARIMA_EMPAQUE",
        tipo_entidad="tarimas_empaque", id_entidad=created["id"],
        empresa_id=contrato["empresa_id"], datos_despues=created,
    )
    await db.commit()
    return created


@router.get("/embarques")
async def listar_embarques(
    empresa_clave: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("empaque_embarques.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["1=1"]
    params: Dict[str, Any] = {}
    if empresa_clave:
        clauses.append("e.clave = :emp")
        params["emp"] = empresa_clave.strip().upper()

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT
                    em.id::text, em.folio_embarque, e.clave AS empresa_clave,
                    cc.comprador_nombre, cc.codigo_contrato,
                    em.fecha_embarque::text, em.fecha_recepcion_cooler::text,
                    em.chofer_nombre, em.placas_unidad, em.unidad_capacidad_ton::float,
                    em.destino_cooler, em.total_tarimas, em.total_cajas,
                    em.peso_neto_total_kg::float,
                    em.monto_preenfrio_separado::float, em.moneda_preenfrio,
                    em.retencion_material_consignado::float, em.moneda_retencion,
                    em.estatus, em.sha256_manifiesto, em.creado_en::text
                FROM embarques_logistica em
                JOIN empresas e ON e.id = em.empresa_id
                JOIN contratos_comerciales_config cc ON cc.id = em.contrato_id
                WHERE {' AND '.join(clauses)}
                ORDER BY em.creado_en DESC
                LIMIT 100
                """
            ),
            params,
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("/embarques", status_code=status.HTTP_201_CREATED)
async def crear_embarque_logistica(
    data: CrearEmbarqueIn,
    actor: AuthenticatedActor = Depends(require_permission("empaque_embarques.escribir", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    cid = _uuid(data.contrato_id, "contrato_id")
    contrato = (
        await db.execute(
            text(
                """
                SELECT id, empresa_id, comprador_nombre, punto_entrega,
                       max_dias_folio_cosecha_a_cooler, accion_exceso_dias_folio,
                       preenfrio_facturado_aparte, tarifa_preenfrio_por_caja, moneda_preenfrio,
                       material_en_consignacion, retencion_material_por_caja, moneda_retencion_material
                FROM contratos_comerciales_config
                WHERE id = CAST(:cid AS UUID)
                """
            ),
            {"cid": cid},
        )
    ).mappings().first()
    if not contrato:
        raise HTTPException(status_code=404, detail="Contrato comercial no encontrado.")

    tarimas_loaded: List[Dict[str, Any]] = []
    max_dias = int(contrato["max_dias_folio_cosecha_a_cooler"] or 3)
    for raw_tid in data.tarima_ids:
        tid = _uuid(raw_tid, "tarima_id")
        tar = (
            await db.execute(
                text(
                    """
                    SELECT id::text, folio_tarima, fecha_cosecha, cajas_totales, peso_neto_kg, estatus
                    FROM tarimas_empaque
                    WHERE id = CAST(:tid AS UUID) FOR UPDATE
                    """
                ),
                {"tid": tid},
            )
        ).mappings().first()
        if not tar:
            raise HTTPException(status_code=404, detail=f"Tarima {raw_tid} no encontrada.")
        if tar["estatus"] == "EMBARCADA":
            raise HTTPException(status_code=409, detail=f"La tarima {tar['folio_tarima']} ya fue embarcada.")

        dias_folio = (data.fecha_recepcion_cooler - tar["fecha_cosecha"]).days
        if dias_folio < 0:
            raise HTTPException(
                status_code=422,
                detail=f"Fecha de recepción cooler anterior a fecha de cosecha en tarima {tar['folio_tarima']}.",
            )
        if dias_folio > max_dias and contrato["accion_exceso_dias_folio"] == "BLOQUEAR":
            raise HTTPException(
                status_code=422,
                detail={
                    "code": "EXCESO_DIAS_FOLIO",
                    "message": f"Bloqueado: tarima {tar['folio_tarima']} tiene {dias_folio} días de cosecha a cooler (máximo permitido: {max_dias} días).",
                    "tarima_folio": tar["folio_tarima"],
                    "dias_folio": dias_folio,
                    "max_dias_permitidos": max_dias,
                },
            )
        tarimas_loaded.append({**dict(tar), "dias_folio": dias_folio})

    total_tarimas = len(tarimas_loaded)
    total_cajas = sum(int(t["cajas_totales"]) for t in tarimas_loaded)
    peso_neto_total = sum((Decimal(str(t["peso_neto_kg"])) for t in tarimas_loaded), Decimal("0.000"))

    monto_preenfrio = (
        (Decimal(str(total_cajas)) * Decimal(str(contrato["tarifa_preenfrio_por_caja"]))).quantize(Decimal("0.01"))
        if contrato["preenfrio_facturado_aparte"]
        else Decimal("0.00")
    )
    retencion_mat = (
        (Decimal(str(total_cajas)) * Decimal(str(contrato["retencion_material_por_caja"]))).quantize(Decimal("0.01"))
        if contrato["material_en_consignacion"]
        else Decimal("0.00")
    )

    seq_val = (await db.execute(text("SELECT nextval('seq_embarque_logistica_folio')"))).scalar()
    folio_emb = f"EMB-{date.today().year}-{int(seq_val):04d}"
    destino = (data.destino_cooler or contrato["punto_entrega"] or "Cooler Destino").strip()

    manifest_sig = f"{folio_emb}|{cid}|{data.fecha_embarque}|{total_tarimas}|{total_cajas}|{peso_neto_total}"
    sha_manifest = hashlib.sha256(manifest_sig.encode("utf-8")).hexdigest()

    emb = (
        await db.execute(
            text(
                """
                INSERT INTO embarques_logistica (
                    folio_embarque, empresa_id, contrato_id, fecha_embarque, fecha_recepcion_cooler,
                    chofer_nombre, placas_unidad, unidad_capacidad_ton, destino_cooler,
                    total_tarimas, total_cajas, peso_neto_total_kg,
                    monto_preenfrio_separado, moneda_preenfrio,
                    retencion_material_consignado, moneda_retencion,
                    estatus, sha256_manifiesto, observaciones, creado_por_usuario_id
                ) VALUES (
                    :folio, :emp, CAST(:cid AS UUID), :femb, :fcool,
                    :chof, :plac, :ton, :dest,
                    :ttar, :tcaj, :kgn,
                    :pre, :mpre, :ret, :mret,
                    'EN_TRANSITO', :sha, :obs, CAST(:uid AS UUID)
                )
                RETURNING
                    id::text, folio_embarque, fecha_embarque::text, fecha_recepcion_cooler::text,
                    destino_cooler, total_tarimas, total_cajas, peso_neto_total_kg::float,
                    monto_preenfrio_separado::float, moneda_preenfrio,
                    retencion_material_consignado::float, moneda_retencion,
                    estatus, sha256_manifiesto
                """
            ),
            {
                "folio": folio_emb,
                "emp": contrato["empresa_id"],
                "cid": cid,
                "femb": data.fecha_embarque,
                "fcool": data.fecha_recepcion_cooler,
                "chof": data.chofer_nombre.strip(),
                "plac": data.placas_unidad.strip().upper(),
                "ton": data.unidad_capacidad_ton,
                "dest": destino,
                "ttar": total_tarimas,
                "tcaj": total_cajas,
                "kgn": peso_neto_total,
                "pre": monto_preenfrio,
                "mpre": contrato["moneda_preenfrio"] or "MXN",
                "ret": retencion_mat,
                "mret": contrato["moneda_retencion_material"] or "MXN",
                "sha": sha_manifest,
                "obs": data.observaciones,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = dict(emb)

    for t in tarimas_loaded:
        await db.execute(
            text(
                """
                INSERT INTO embarques_tarimas (embarque_id, tarima_id, dias_folio_calculados)
                VALUES (CAST(:eid AS UUID), CAST(:tid AS UUID), :dias)
                """
            ),
            {"eid": created["id"], "tid": t["id"], "dias": t["dias_folio"]},
        )
        await db.execute(
            text("UPDATE tarimas_empaque SET estatus = 'EMBARCADA' WHERE id = CAST(:tid AS UUID)"),
            {"tid": t["id"]},
        )

    # Descuento automatico en kardex si el contrato usa material consignado
    if contrato["material_en_consignacion"]:
        for mat_tipo, qty in [("TARIMA_CHEP", -total_tarimas), ("CARTON", -total_cajas)]:
            await db.execute(
                text(
                    """
                    INSERT INTO kardex_material_consignado (
                        empresa_id, contrato_id, fecha_movimiento, tipo_movimiento,
                        material_tipo, cantidad, referencia_folio, observaciones, creado_por_usuario_id
                    ) VALUES (
                        :emp, CAST(:cid AS UUID), :femb, 'SALIDA_EMBARQUE',
                        :mat, :qty, :ref, 'Salida automática por embarque', CAST(:uid AS UUID)
                    )
                    """
                ),
                {
                    "emp": contrato["empresa_id"],
                    "cid": cid,
                    "femb": data.fecha_embarque,
                    "mat": mat_tipo,
                    "qty": qty,
                    "ref": folio_emb,
                    "uid": actor.usuario_id,
                },
            )

    await registrar_auditoria(
        db, actor, modulo="empaque_embarques", accion="CREAR_EMBARQUE_MANIFIESTO",
        tipo_entidad="embarques_logistica", id_entidad=created["id"],
        empresa_id=contrato["empresa_id"], datos_despues=created,
    )
    await db.commit()
    return created


@router.get("/embarques/{embarque_id}/manifiesto")
async def descargar_manifiesto_packing_list(
    embarque_id: str,
    formato: str = Query("PDF", pattern="^(PDF|CSV)$"),
    actor: AuthenticatedActor = Depends(require_permission("empaque_embarques.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    eid = _uuid(embarque_id, "embarque_id")
    emb = (
        await db.execute(
            text(
                """
                SELECT em.*, e.razon_social, cc.comprador_nombre, cc.codigo_contrato
                FROM embarques_logistica em
                JOIN empresas e ON e.id = em.empresa_id
                JOIN contratos_comerciales_config cc ON cc.id = em.contrato_id
                WHERE em.id = CAST(:eid AS UUID)
                """
            ),
            {"eid": eid},
        )
    ).mappings().first()
    if not emb:
        raise HTTPException(status_code=404, detail="Embarque no encontrado.")

    tarimas = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT t.folio_tarima, p.nombre_presentacion, t.fecha_cosecha::text,
                       t.cajas_totales, t.peso_neto_kg::float, t.peso_bruto_con_sobrepeso_kg::float,
                       t.etiqueta_linea_1, t.etiqueta_linea_2, et.dias_folio_calculados
                FROM embarques_tarimas et
                JOIN tarimas_empaque t ON t.id = et.tarima_id
                JOIN presentaciones_empaque_config p ON p.id = t.presentacion_id
                WHERE et.embarque_id = CAST(:eid AS UUID)
                ORDER BY t.folio_tarima
                """
            ),
            {"eid": eid},
        )
    ]

    if formato == "CSV":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow([
            "Folio Embarque", "Folio Tarima", "Presentacion", "Fecha Cosecha",
            "Dias Folio", "Cajas", "Peso Neto kg", "Peso Bruto +3% kg", "Etiqueta L1", "Etiqueta L2",
        ])
        for t in tarimas:
            writer.writerow([
                emb["folio_embarque"], t["folio_tarima"], t["nombre_presentacion"], t["fecha_cosecha"],
                t["dias_folio_calculados"], t["cajas_totales"], t["peso_neto_kg"],
                t["peso_bruto_con_sobrepeso_kg"], t["etiqueta_linea_1"], t["etiqueta_linea_2"],
            ])
        return Response(
            content=buf.getvalue().encode("utf-8"),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="PackingList_{emb["folio_embarque"]}.csv"'},
        )

    lines = [
        f"MANIFIESTO DE EMBARQUE / PACKING LIST - {emb['folio_embarque']}",
        f"Empresa: {emb['razon_social']}",
        f"Comercializador: {emb['comprador_nombre']} ({emb['codigo_contrato']})",
        f"Destino Cooler: {emb['destino_cooler']}",
        f"Fecha Embarque: {emb['fecha_embarque']} | Recepcion Cooler: {emb['fecha_recepcion_cooler']}",
        f"Chofer: {emb['chofer_nombre']} | Placas: {emb['placas_unidad']} ({emb['unidad_capacidad_ton']} ton)",
        f"Totales: {emb['total_tarimas']} tarimas | {emb['total_cajas']} cajas | {emb['peso_neto_total_kg']} kg netos",
        f"Preenfrio separado: ${emb['monto_preenfrio_separado']} {emb['moneda_preenfrio']} | Retencion material: ${emb['retencion_material_consignado']} {emb['moneda_retencion']}",
        f"SHA-256 Manifiesto: {emb['sha256_manifiesto']}",
        "",
        "DETALLE DE TARIMAS:",
    ]
    for t in tarimas:
        lines.append(
            f"- {t['folio_tarima']} | {t['nombre_presentacion']} | Cosecha: {t['fecha_cosecha']} "
            f"({t['dias_folio_calculados']} d) | {t['cajas_totales']} cajas | {t['peso_neto_kg']} kg | "
            f"Etq: {t['etiqueta_linea_1']} / {t['etiqueta_linea_2']}"
        )
    pdf_bytes = build_pdf_bytes(f"Packing List {emb['folio_embarque']}", "\n".join(lines))
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="PackingList_{emb["folio_embarque"]}.pdf"'},
    )


@router.get("/kardex-consignado")
async def consultar_kardex_consignado(
    contrato_id: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("empaque_embarques.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["1=1"]
    params: Dict[str, Any] = {}
    if contrato_id:
        clauses.append("k.contrato_id = CAST(:cid AS UUID)")
        params["cid"] = _uuid(contrato_id, "contrato_id")

    saldos = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT cc.codigo_contrato, cc.comprador_nombre, k.material_tipo,
                       SUM(k.cantidad)::int AS saldo_actual
                FROM kardex_material_consignado k
                JOIN contratos_comerciales_config cc ON cc.id = k.contrato_id
                WHERE {' AND '.join(clauses)}
                GROUP BY cc.codigo_contrato, cc.comprador_nombre, k.material_tipo
                ORDER BY cc.codigo_contrato, k.material_tipo
                """
            ),
            params,
        )
    ]
    movs = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT k.id::text, cc.codigo_contrato, k.fecha_movimiento::text,
                       k.tipo_movimiento, k.material_tipo, k.cantidad, k.referencia_folio, k.observaciones
                FROM kardex_material_consignado k
                JOIN contratos_comerciales_config cc ON cc.id = k.contrato_id
                WHERE {' AND '.join(clauses)}
                ORDER BY k.creado_en DESC
                LIMIT 50
                """
            ),
            params,
        )
    ]
    return {"saldos": saldos, "movimientos": movs}


@router.post("/kardex-consignado", status_code=status.HTTP_201_CREATED)
async def registrar_movimiento_kardex(
    data: MovimientoKardexIn,
    actor: AuthenticatedActor = Depends(require_permission("empaque_embarques.escribir", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    if data.cantidad == 0:
        raise HTTPException(status_code=422, detail="La cantidad no puede ser cero.")
    cid = _uuid(data.contrato_id, "contrato_id")
    con = (
        await db.execute(
            text("SELECT id, empresa_id FROM contratos_comerciales_config WHERE id = CAST(:cid AS UUID)"),
            {"cid": cid},
        )
    ).mappings().first()
    if not con:
        raise HTTPException(status_code=404, detail="Contrato no encontrado.")

    row = (
        await db.execute(
            text(
                """
                INSERT INTO kardex_material_consignado (
                    empresa_id, contrato_id, tipo_movimiento, material_tipo,
                    cantidad, referencia_folio, observaciones, creado_por_usuario_id
                ) VALUES (
                    :emp, CAST(:cid AS UUID), :tmov, :mat,
                    :qty, :ref, :obs, CAST(:uid AS UUID)
                )
                RETURNING id::text, fecha_movimiento::text, tipo_movimiento, material_tipo, cantidad, referencia_folio
                """
            ),
            {
                "emp": con["empresa_id"],
                "cid": cid,
                "tmov": data.tipo_movimiento,
                "mat": data.material_tipo,
                "qty": data.cantidad,
                "ref": data.referencia_folio,
                "obs": data.observaciones,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="empaque_embarques", accion="REGISTRAR_KARDEX_CONSIGNADO",
        tipo_entidad="kardex_material_consignado", id_entidad=created["id"],
        empresa_id=con["empresa_id"], datos_despues=created,
    )
    await db.commit()
    return created
