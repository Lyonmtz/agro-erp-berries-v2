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
from app.core.security import AuthenticatedActor, get_current_user, require_permission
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


# =====================================================================
# FASE 17: PESAJE INDIVIDUAL DE CLAMS EN EMPAQUE (SIN TARA -> 2.140 KG NETOS / 12x6oz)
# =====================================================================


class CrearCajaPesajeIn(BaseModel):
    fecha: date = Field(default_factory=date.today)
    cultivo_codigo: str = Field(default="ARAND", pattern="^(ARAND|FRAMB|FRESA)$")
    lote_id: Optional[int] = None
    lado_modulo: Optional[str] = Field(default=None, pattern="^(NORTE|SUR|COMPLETO)$")
    presentacion_etiqueta: str = Field(default="12x6oz", min_length=2, max_length=40)
    clams_esperados: int = Field(default=12, ge=1, le=36)
    peso_meta_neto_kg: float = Field(default=2.140, gt=0.1, le=20.0)
    tolerancia_min_kg: float = Field(default=2.110, gt=0.1, le=20.0)
    tolerancia_max_kg: float = Field(default=2.220, gt=0.1, le=20.0)
    pesador_persona_id: Optional[str] = None
    observaciones: Optional[str] = None


class RegistrarClamPesoIn(BaseModel):
    numero_clam: Optional[int] = Field(default=None, ge=1, le=36)
    peso_neto_g: float = Field(..., gt=10.0, le=2000.0, description="Peso neto de fruta en gramos (sin tara)")


class CerrarCajaPesajeIn(BaseModel):
    nip_confirmado: bool = False
    observaciones: Optional[str] = None


async def _recalcular_caja_pesaje(db: AsyncSession, caja_id: str) -> Dict[str, Any]:
    caja = (
        await db.execute(
            text(
                """
                SELECT id::text, folio_caja, fecha::text, cultivo_codigo, lote_id, lado_modulo,
                       presentacion_etiqueta, clams_esperados,
                       peso_meta_neto_kg::float, tolerancia_min_kg::float, tolerancia_max_kg::float,
                       sin_tara, estatus, pesador_persona_id::text, nip_confirmado, observaciones,
                       creado_en::text, cerrada_en::text
                FROM empaque_cajas_pesaje
                WHERE id = CAST(:cid AS uuid)
                """
            ),
            {"cid": caja_id},
        )
    ).mappings().first()
    if not caja:
        raise HTTPException(status_code=404, detail="Caja de pesaje no encontrada.")

    clams = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id::text, numero_clam, peso_neto_g::float, peso_meta_clam_g::float,
                       estatus_clam, capturado_en::text
                FROM empaque_clams_pesaje
                WHERE caja_id = CAST(:cid AS uuid)
                ORDER BY numero_clam
                """
            ),
            {"cid": caja_id},
        )
    ]

    total_g = sum(Decimal(str(c["peso_neto_g"])) for c in clams)
    peso_kg = (total_g / Decimal("1000")).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
    meta_g = Decimal(str(caja["peso_meta_neto_kg"])) * Decimal("1000")
    var_g = (total_g - meta_g).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
    n_clams = len(clams)

    nuevo_estatus = caja["estatus"]
    if nuevo_estatus != "CERRADA":
        if n_clams < int(caja["clams_esperados"]):
            nuevo_estatus = "EN_PESAJE"
        else:
            if float(peso_kg) < float(caja["tolerancia_min_kg"]):
                nuevo_estatus = "BAJO_PESO"
            elif float(peso_kg) > float(caja["tolerancia_max_kg"]):
                nuevo_estatus = "SOBREPESO"
            else:
                nuevo_estatus = "COMPLETA_OK"

    await db.execute(
        text(
            """
            UPDATE empaque_cajas_pesaje
            SET clams_pesados = :n,
                peso_neto_acumulado_kg = :kg,
                variacion_vs_meta_g = :vg,
                estatus = :est
            WHERE id = CAST(:cid AS uuid)
            """
        ),
        {"n": n_clams, "kg": peso_kg, "vg": var_g, "est": nuevo_estatus, "cid": caja_id},
    )

    out = dict(caja)
    out["clams_pesados"] = n_clams
    out["peso_neto_acumulado_kg"] = float(peso_kg)
    out["variacion_vs_meta_g"] = float(var_g)
    out["estatus"] = nuevo_estatus
    out["peso_meta_clam_g"] = round((float(caja["peso_meta_neto_kg"]) * 1000.0) / int(caja["clams_esperados"]), 2)
    out["promedio_clam_g"] = round(float(total_g) / n_clams, 2) if n_clams > 0 else 0.0
    out["clams"] = clams
    return out


@router.get("/pesaje-clams")
async def listar_cajas_pesaje_clams(
    fecha: date = Query(default_factory=date.today),
    cultivo_codigo: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("empaque_embarques.leer", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["cp.fecha = :f"]
    params: Dict[str, Any] = {"f": fecha}
    if cultivo_codigo:
        clauses.append("cp.cultivo_codigo = :cult")
        params["cult"] = cultivo_codigo.strip().upper()

    cajas = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT
                    cp.id::text, cp.folio_caja, cp.fecha::text, cp.cultivo_codigo,
                    cp.lote_id, l.codigo_lote, cp.lado_modulo,
                    cp.presentacion_etiqueta, cp.clams_esperados,
                    cp.peso_meta_neto_kg::float, cp.tolerancia_min_kg::float, cp.tolerancia_max_kg::float,
                    cp.sin_tara, cp.clams_pesados,
                    cp.peso_neto_acumulado_kg::float, cp.variacion_vs_meta_g::float,
                    cp.estatus, cp.pesador_persona_id::text,
                    CONCAT_WS(' ', p.nombre, p.apellido_paterno) AS pesador_nombre,
                    cp.nip_confirmado, cp.observaciones, cp.creado_en::text, cp.cerrada_en::text
                FROM empaque_cajas_pesaje cp
                LEFT JOIN lotes_produccion l ON l.id = cp.lote_id
                LEFT JOIN personas p ON p.id = cp.pesador_persona_id
                WHERE {' AND '.join(clauses)}
                ORDER BY cp.creado_en DESC
                LIMIT 100
                """
            ),
            params,
        )
    ]

    if cajas:
        ids = [c["id"] for c in cajas]
        clams_rows = [
            dict(r._mapping)
            for r in await db.execute(
                text(
                    """
                    SELECT caja_id::text, id::text, numero_clam,
                           peso_neto_g::float, peso_meta_clam_g::float, estatus_clam, capturado_en::text
                    FROM empaque_clams_pesaje
                    WHERE caja_id = ANY(CAST(:ids AS uuid[]))
                    ORDER BY numero_clam
                    """
                ),
                {"ids": ids},
            )
        ]
        by_caja: Dict[str, List[Dict[str, Any]]] = {}
        for cr in clams_rows:
            by_caja.setdefault(cr["caja_id"], []).append(cr)
        for c in cajas:
            c_clams = by_caja.get(c["id"], [])
            c["clams"] = c_clams
            c["peso_meta_clam_g"] = round((c["peso_meta_neto_kg"] * 1000.0) / c["clams_esperados"], 2)
            c["promedio_clam_g"] = (
                round(sum(x["peso_neto_g"] for x in c_clams) / len(c_clams), 2) if c_clams else 0.0
            )

    kpis = {
        "total_cajas": len(cajas),
        "cajas_cerradas": sum(1 for c in cajas if c["estatus"] == "CERRADA"),
        "cajas_ok": sum(
            1
            for c in cajas
            if c["estatus"] in ("COMPLETA_OK", "CERRADA")
            and c["peso_neto_acumulado_kg"] >= c["tolerancia_min_kg"]
            and c["peso_neto_acumulado_kg"] <= c["tolerancia_max_kg"]
        ),
        "cajas_bajo_peso": sum(1 for c in cajas if c["estatus"] == "BAJO_PESO"),
        "cajas_sobrepeso": sum(1 for c in cajas if c["estatus"] == "SOBREPESO"),
        "kg_netos_empacados": round(sum(c["peso_neto_acumulado_kg"] for c in cajas), 3),
    }
    return {"fecha": fecha.isoformat(), "kpis": kpis, "items": cajas}


@router.post("/pesaje-clams/cajas", status_code=status.HTTP_201_CREATED)
async def crear_caja_pesaje_clams(
    data: CrearCajaPesajeIn,
    actor: AuthenticatedActor = Depends(require_permission("empaque_embarques.escribir", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    seq_val = (await db.execute(text("SELECT nextval('seq_empaque_caja_pesaje')"))).scalar()
    folio = f"PES-{data.cultivo_codigo}-{data.fecha.strftime('%m%d')}-{int(seq_val):04d}"
    pesador_id = _uuid(data.pesador_persona_id, "pesador_persona_id") if data.pesador_persona_id else None

    row = (
        await db.execute(
            text(
                """
                INSERT INTO empaque_cajas_pesaje (
                    folio_caja, fecha, cultivo_codigo, lote_id, lado_modulo,
                    presentacion_etiqueta, clams_esperados,
                    peso_meta_neto_kg, tolerancia_min_kg, tolerancia_max_kg,
                    sin_tara, pesador_persona_id, observaciones, creado_por_usuario_id
                ) VALUES (
                    :folio, :f, :cult, :lid, :lado,
                    :pres, :clams, :meta, :tmin, :tmax,
                    TRUE, CAST(:pesador AS uuid), :obs, CAST(:uid AS uuid)
                )
                RETURNING id::text
                """
            ),
            {
                "folio": folio,
                "f": data.fecha,
                "cult": data.cultivo_codigo,
                "lid": data.lote_id,
                "lado": data.lado_modulo,
                "pres": data.presentacion_etiqueta.strip(),
                "clams": data.clams_esperados,
                "meta": data.peso_meta_neto_kg,
                "tmin": data.tolerancia_min_kg,
                "tmax": data.tolerancia_max_kg,
                "pesador": pesador_id,
                "obs": data.observaciones,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    res = await _recalcular_caja_pesaje(db, row["id"])
    await db.commit()
    return res


@router.post("/pesaje-clams/cajas/{caja_id}/clams", status_code=status.HTTP_201_CREATED)
async def registrar_clam_pesaje(
    caja_id: str,
    data: RegistrarClamPesoIn,
    actor: AuthenticatedActor = Depends(require_permission("empaque_embarques.escribir", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    cid = _uuid(caja_id, "caja_id")
    caja = (
        await db.execute(
            text(
                """
                SELECT id::text, clams_esperados, peso_meta_neto_kg::float, estatus
                FROM empaque_cajas_pesaje
                WHERE id = CAST(:cid AS uuid)
                """
            ),
            {"cid": cid},
        )
    ).mappings().first()
    if not caja:
        raise HTTPException(status_code=404, detail="Caja de pesaje no encontrada.")
    if caja["estatus"] == "CERRADA":
        raise HTTPException(status_code=409, detail="La caja ya está cerrada; no se pueden agregar o modificar clams.")

    clams_existentes = [
        int(r[0])
        for r in await db.execute(
            text("SELECT numero_clam FROM empaque_clams_pesaje WHERE caja_id = CAST(:cid AS uuid) ORDER BY numero_clam"),
            {"cid": cid},
        )
    ]

    if data.numero_clam is not None:
        num = data.numero_clam
    else:
        ocupados = set(clams_existentes)
        libres = [n for n in range(1, int(caja["clams_esperados"]) + 1) if n not in ocupados]
        if not libres:
            raise HTTPException(
                status_code=409,
                detail=f"La caja ya tiene sus {caja['clams_esperados']} clams pesados. Elimine/repese uno específico o cierre la caja.",
            )
        num = libres[0]

    if num > int(caja["clams_esperados"]):
        raise HTTPException(
            status_code=422,
            detail=f"numero_clam ({num}) excede clams_esperados ({caja['clams_esperados']}).",
        )

    meta_clam_g = round((float(caja["peso_meta_neto_kg"]) * 1000.0) / int(caja["clams_esperados"]), 2)
    if data.peso_neto_g < meta_clam_g - 3.0:
        est_clam = "BAJO"
    elif data.peso_neto_g > meta_clam_g + 8.0:
        est_clam = "ALTO"
    else:
        est_clam = "OK"

    await db.execute(
        text(
            """
            INSERT INTO empaque_clams_pesaje (caja_id, numero_clam, peso_neto_g, peso_meta_clam_g, estatus_clam)
            VALUES (CAST(:cid AS uuid), :num, :pg, :mg, :est)
            ON CONFLICT (caja_id, numero_clam) DO UPDATE SET
                peso_neto_g = EXCLUDED.peso_neto_g,
                peso_meta_clam_g = EXCLUDED.peso_meta_clam_g,
                estatus_clam = EXCLUDED.estatus_clam,
                capturado_en = NOW()
            """
        ),
        {"cid": cid, "num": num, "pg": data.peso_neto_g, "mg": meta_clam_g, "est": est_clam},
    )
    res = await _recalcular_caja_pesaje(db, cid)
    await db.commit()
    return res


@router.delete("/pesaje-clams/cajas/{caja_id}/clams/{numero_clam}")
async def eliminar_clam_pesaje(
    caja_id: str,
    numero_clam: int,
    actor: AuthenticatedActor = Depends(require_permission("empaque_embarques.escribir", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    cid = _uuid(caja_id, "caja_id")
    caja = (
        await db.execute(
            text("SELECT estatus FROM empaque_cajas_pesaje WHERE id = CAST(:cid AS uuid)"),
            {"cid": cid},
        )
    ).mappings().first()
    if not caja:
        raise HTTPException(status_code=404, detail="Caja de pesaje no encontrada.")
    if caja["estatus"] == "CERRADA":
        raise HTTPException(status_code=409, detail="La caja ya está cerrada.")

    await db.execute(
        text("DELETE FROM empaque_clams_pesaje WHERE caja_id = CAST(:cid AS uuid) AND numero_clam = :num"),
        {"cid": cid, "num": numero_clam},
    )
    res = await _recalcular_caja_pesaje(db, cid)
    await db.commit()
    return res


@router.post("/pesaje-clams/cajas/{caja_id}/cerrar")
async def cerrar_caja_pesaje(
    caja_id: str,
    data: CerrarCajaPesajeIn,
    actor: AuthenticatedActor = Depends(require_permission("empaque_embarques.escribir", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    cid = _uuid(caja_id, "caja_id")
    estado = await _recalcular_caja_pesaje(db, cid)
    if estado["estatus"] == "CERRADA":
        return estado
    if estado["clams_pesados"] < estado["clams_esperados"]:
        raise HTTPException(
            status_code=409,
            detail=f"Faltan clams por pesar ({estado['clams_pesados']}/{estado['clams_esperados']}) antes de cerrar la caja.",
        )

    await db.execute(
        text(
            """
            UPDATE empaque_cajas_pesaje
            SET estatus = 'CERRADA',
                nip_confirmado = :nip,
                observaciones = COALESCE(:obs, observaciones),
                cerrada_en = NOW()
            WHERE id = CAST(:cid AS uuid)
            """
        ),
        {"cid": cid, "nip": data.nip_confirmado, "obs": data.observaciones},
    )
    res = await _recalcular_caja_pesaje(db, cid)
    await db.commit()
    return res


# ============================================================================
# ENTREGAS A CAMIONETA -> RECEPCION CAMARA FRIA -> INVENTARIO VIVO -> SALIDAS
# ============================================================================


class CrearEntregaCamionetaIn(BaseModel):
    fecha: date = Field(default_factory=date.today)
    lote_id: Optional[int] = None
    lote_codigo: Optional[str] = Field(None, max_length=40)
    cultivo_codigo: str = Field(..., pattern="^(FRAMB|FRESA|ARAND)$")
    camioneta: str = Field(..., min_length=2, max_length=80)
    chofer_nombre: str = Field(..., min_length=2, max_length=120)
    entregado_por_nombre: Optional[str] = Field(None, max_length=120)
    cajas_exp_enviadas: float = Field(0, ge=0)
    cajas_nac_enviadas: float = Field(0, ge=0)
    cajas_merma_enviadas: float = Field(0, ge=0)
    cubetas_enviadas: float = Field(0, ge=0)
    observaciones_entrega: Optional[str] = None


class RecibirCamionetaFrioIn(BaseModel):
    cajas_exp_recibidas: float = Field(0, ge=0)
    cajas_nac_recibidas: float = Field(0, ge=0)
    cajas_merma_recibidas: float = Field(0, ge=0)
    cubetas_recibidas: float = Field(0, ge=0)
    temp_llegada_c: Optional[float] = Field(None, ge=-5, le=40)
    recibido_por_nombre: Optional[str] = Field(None, max_length=120)
    observaciones_recepcion: Optional[str] = None


class RegistrarSalidaCamaraFriaIn(BaseModel):
    fecha: date = Field(default_factory=date.today)
    tipo_movimiento: str = Field(
        "SALIDA_EMBARQUE",
        pattern="^(SALIDA_EMBARQUE|SALIDA_VENTA_LOCAL|MERMA_CAMARA|AJUSTE_INVENTARIO)$",
    )
    cultivo_codigo: str = Field(..., pattern="^(FRAMB|FRESA|ARAND)$")
    calidad: str = Field("EXPORTACION", pattern="^(EXPORTACION|NACIONAL|MERMA|CUBETAS)$")
    cantidad: float = Field(..., gt=0)
    destino_o_cliente: str = Field(..., min_length=2, max_length=140)
    chofer_o_unidad: Optional[str] = Field(None, max_length=140)
    referencia_folio: Optional[str] = Field(None, max_length=60)
    empaque_id: Optional[str] = None
    observaciones: Optional[str] = None


@router.post("/camara-fria/entregas", status_code=status.HTTP_201_CREATED)
async def crear_entrega_camioneta(
    data: CrearEntregaCamionetaIn,
    actor: AuthenticatedActor = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Campo entrega cajas/cubetas a camioneta rumbo a Cámara Fría (queda EN_TRANSITO)."""
    total_enviado = (
        data.cajas_exp_enviadas
        + data.cajas_nac_enviadas
        + data.cajas_merma_enviadas
        + data.cubetas_enviadas
    )
    if total_enviado <= 0:
        raise HTTPException(
            status_code=422,
            detail="Captura al menos 1 caja o cubeta para entregar a la camioneta.",
        )

    lote_cod = data.lote_codigo
    emp_id = None
    if data.lote_id is not None:
        lote_row = (
            await db.execute(
                text(
                    "SELECT codigo_lote, empresa_id FROM lotes_produccion WHERE id = :lid"
                ),
                {"lid": data.lote_id},
            )
        ).mappings().first()
        if lote_row:
            lote_cod = lote_cod or lote_row["codigo_lote"]
            emp_id = lote_row["empresa_id"]

    seq_val = (await db.execute(text("SELECT nextval('seq_viaje_camioneta_folio')"))).scalar()
    folio = f"VIAJE-{data.fecha.strftime('%Y%m%d')}-{int(seq_val):04d}"
    entregado_por = (data.entregado_por_nombre or actor.nombre_completo or actor.username).strip()

    row = (
        await db.execute(
            text(
                """
                INSERT INTO entregas_fruta_camioneta (
                    folio_viaje, fecha, empresa_id, lote_id, lote_codigo, cultivo_codigo,
                    camioneta, chofer_nombre, entregado_por_nombre, entregado_por_usuario_id,
                    cajas_exp_enviadas, cajas_nac_enviadas, cajas_merma_enviadas, cubetas_enviadas,
                    estatus, observaciones_entrega
                ) VALUES (
                    :folio, :fecha, :emp_id, :lid, :lcod, :cult,
                    :cam, :chof, :ent_nom, CAST(:uid AS UUID),
                    :cexp, :cnac, :cmer, :cub,
                    'EN_TRANSITO', :obs
                )
                RETURNING
                    id::text, folio_viaje, fecha::text, lote_id, lote_codigo, cultivo_codigo,
                    camioneta, chofer_nombre, entregado_por_nombre, entregado_en::text,
                    cajas_exp_enviadas::float, cajas_nac_enviadas::float,
                    cajas_merma_enviadas::float, cubetas_enviadas::float,
                    estatus, observaciones_entrega
                """
            ),
            {
                "folio": folio,
                "fecha": data.fecha,
                "emp_id": emp_id,
                "lid": data.lote_id,
                "lcod": lote_cod,
                "cult": data.cultivo_codigo,
                "cam": data.camioneta.strip(),
                "chof": data.chofer_nombre.strip(),
                "ent_nom": entregado_por,
                "uid": actor.usuario_id,
                "cexp": data.cajas_exp_enviadas,
                "cnac": data.cajas_nac_enviadas,
                "cmer": data.cajas_merma_enviadas,
                "cub": data.cubetas_enviadas,
                "obs": data.observaciones_entrega,
            },
        )
    ).mappings().first()
    created = dict(row)

    await registrar_auditoria(
        db,
        actor,
        modulo="empaque_embarques",
        accion="ENTREGAR_FRUTA_CAMIONETA",
        tipo_entidad="entregas_fruta_camioneta",
        id_entidad=created["id"],
        empresa_id=emp_id,
        datos_despues=created,
    )
    await db.commit()
    return created


@router.get("/camara-fria/entregas")
async def listar_entregas_camioneta(
    estatus: Optional[str] = Query(None),
    cultivo_codigo: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=300),
    actor: AuthenticatedActor = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["1=1"]
    params: Dict[str, Any] = {"lim": limit}
    if estatus and estatus != "TODOS":
        clauses.append("estatus = :est")
        params["est"] = estatus.strip().upper()
    if cultivo_codigo and cultivo_codigo != "TODOS":
        clauses.append("cultivo_codigo = :cult")
        params["cult"] = cultivo_codigo.strip().upper()

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT
                    id::text, folio_viaje, fecha::text, lote_id, lote_codigo, cultivo_codigo,
                    camioneta, chofer_nombre, entregado_por_nombre, entregado_en::text,
                    cajas_exp_enviadas::float, cajas_nac_enviadas::float,
                    cajas_merma_enviadas::float, cubetas_enviadas::float,
                    estatus, recibido_por_nombre, recibido_en::text,
                    cajas_exp_recibidas::float, cajas_nac_recibidas::float,
                    cajas_merma_recibidas::float, cubetas_recibidas::float,
                    temp_llegada_c::float, observaciones_entrega, observaciones_recepcion
                FROM entregas_fruta_camioneta
                WHERE {' AND '.join(clauses)}
                ORDER BY (estatus = 'EN_TRANSITO') DESC, entregado_en DESC
                LIMIT :lim
                """
            ),
            params,
        )
    ]

    resumen = (
        await db.execute(
            text(
                """
                SELECT
                    COUNT(*) FILTER (WHERE estatus = 'EN_TRANSITO') AS en_transito,
                    COUNT(*) FILTER (WHERE estatus IN ('RECIBIDO', 'RECIBIDO_CON_DIFERENCIA') AND fecha = CURRENT_DATE) AS recibidos_hoy,
                    COUNT(*) FILTER (WHERE estatus = 'RECIBIDO_CON_DIFERENCIA' AND fecha = CURRENT_DATE) AS con_diferencia_hoy
                FROM entregas_fruta_camioneta
                """
            )
        )
    ).mappings().first()

    return {"resumen": dict(resumen) if resumen else {}, "count": len(rows), "items": rows}


@router.post("/camara-fria/entregas/{entrega_id}/recibir")
async def recibir_camioneta_en_camara_fria(
    entrega_id: str,
    data: RecibirCamionetaFrioIn,
    actor: AuthenticatedActor = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Cámara Fría recibe el viaje, detecta diferencias y suma automáticamente al almacén frío."""
    eid = _uuid(entrega_id, "entrega_id")
    ent = (
        await db.execute(
            text("SELECT * FROM entregas_fruta_camioneta WHERE id = CAST(:eid AS UUID) FOR UPDATE"),
            {"eid": eid},
        )
    ).mappings().first()
    if not ent:
        raise HTTPException(status_code=404, detail="Entrega de camioneta no encontrada.")
    if ent["estatus"] != "EN_TRANSITO":
        raise HTTPException(
            status_code=409,
            detail=f"Esta entrega ya fue procesada (estatus: {ent['estatus']}).",
        )

    diff_exp = abs(float(ent["cajas_exp_enviadas"]) - data.cajas_exp_recibidas)
    diff_nac = abs(float(ent["cajas_nac_enviadas"]) - data.cajas_nac_recibidas)
    diff_mer = abs(float(ent["cajas_merma_enviadas"]) - data.cajas_merma_recibidas)
    diff_cub = abs(float(ent["cubetas_enviadas"]) - data.cubetas_recibidas)
    hay_diferencia = (diff_exp + diff_nac + diff_mer + diff_cub) > 0.001
    nuevo_estatus = "RECIBIDO_CON_DIFERENCIA" if hay_diferencia else "RECIBIDO"
    recibido_por = (data.recibido_por_nombre or actor.nombre_completo or actor.username).strip()

    updated = (
        await db.execute(
            text(
                """
                UPDATE entregas_fruta_camioneta
                   SET estatus = :est,
                       recibido_por_nombre = :rec_nom,
                       recibido_por_usuario_id = CAST(:uid AS UUID),
                       recibido_en = NOW(),
                       cajas_exp_recibidas = :cexp,
                       cajas_nac_recibidas = :cnac,
                       cajas_merma_recibidas = :cmer,
                       cubetas_recibidas = :cub,
                       temp_llegada_c = :temp,
                       observaciones_recepcion = :obs
                 WHERE id = CAST(:eid AS UUID)
                RETURNING
                    id::text, folio_viaje, fecha::text, cultivo_codigo, camioneta, chofer_nombre,
                    estatus, recibido_por_nombre, recibido_en::text,
                    cajas_exp_enviadas::float, cajas_exp_recibidas::float,
                    cajas_nac_enviadas::float, cajas_nac_recibidas::float,
                    cajas_merma_enviadas::float, cajas_merma_recibidas::float,
                    cubetas_enviadas::float, cubetas_recibidas::float,
                    temp_llegada_c::float
                """
            ),
            {
                "eid": eid,
                "est": nuevo_estatus,
                "rec_nom": recibido_por,
                "uid": actor.usuario_id,
                "cexp": data.cajas_exp_recibidas,
                "cnac": data.cajas_nac_recibidas,
                "cmer": data.cajas_merma_recibidas,
                "cub": data.cubetas_recibidas,
                "temp": data.temp_llegada_c,
                "obs": data.observaciones_recepcion,
            },
        )
    ).mappings().first()

    # Sumar automáticamente al inventario vivo de Cámara Fría por calidad
    entradas = [
        ("EXPORTACION", data.cajas_exp_recibidas),
        ("NACIONAL", data.cajas_nac_recibidas),
        ("MERMA", data.cajas_merma_recibidas),
        ("CUBETAS", data.cubetas_recibidas),
    ]
    for calidad, cant in entradas:
        if cant > 0:
            await db.execute(
                text(
                    """
                    INSERT INTO camara_fria_movimientos (
                        fecha, tipo_movimiento, cultivo_codigo, calidad, cantidad,
                        referencia_folio, entrega_id, destino_o_cliente, chofer_o_unidad,
                        registrado_por_usuario_id, registrado_por_nombre, observaciones
                    ) VALUES (
                        CURRENT_DATE, 'ENTRADA_CAMIONETA', :cult, :cal, :cant,
                        :folio, CAST(:eid AS UUID), 'CÁMARA FRÍA', :chof,
                        CAST(:uid AS UUID), :rec_nom, :obs
                    )
                    """
                ),
                {
                    "cult": ent["cultivo_codigo"],
                    "cal": calidad,
                    "cant": cant,
                    "folio": ent["folio_viaje"],
                    "eid": eid,
                    "chof": f"{ent['camioneta']} ({ent['chofer_nombre']})",
                    "uid": actor.usuario_id,
                    "rec_nom": recibido_por,
                    "obs": data.observaciones_recepcion,
                },
            )

    out = dict(updated)
    await registrar_auditoria(
        db,
        actor,
        modulo="empaque_embarques",
        accion="RECIBIR_CAMIONETA_CAMARA_FRIA",
        tipo_entidad="entregas_fruta_camioneta",
        id_entidad=eid,
        datos_despues=out,
    )
    await db.commit()
    return out


@router.get("/camara-fria/inventario")
async def obtener_inventario_camara_fria(
    actor: AuthenticatedActor = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Existencia exacta acumulada en Cámara Fría por cultivo y calidad + últimos movimientos."""
    saldos = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    cultivo_codigo,
                    calidad,
                    COALESCE(SUM(CASE WHEN cantidad > 0 THEN cantidad ELSE 0 END), 0)::float AS entradas_total,
                    COALESCE(SUM(CASE WHEN cantidad < 0 THEN ABS(cantidad) ELSE 0 END), 0)::float AS salidas_total,
                    COALESCE(SUM(cantidad), 0)::float AS existencia_actual,
                    COALESCE(SUM(CASE WHEN cantidad > 0 AND fecha = CURRENT_DATE THEN cantidad ELSE 0 END), 0)::float AS entradas_hoy,
                    COALESCE(SUM(CASE WHEN cantidad < 0 AND fecha = CURRENT_DATE THEN ABS(cantidad) ELSE 0 END), 0)::float AS salidas_hoy
                FROM camara_fria_movimientos
                GROUP BY cultivo_codigo, calidad
                ORDER BY cultivo_codigo, calidad
                """
            )
        )
    ]

    movimientos = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    id::text, fecha::text, tipo_movimiento, cultivo_codigo, calidad,
                    cantidad::float, referencia_folio, destino_o_cliente, chofer_o_unidad,
                    registrado_por_nombre, observaciones, creado_en::text
                FROM camara_fria_movimientos
                ORDER BY creado_en DESC
                LIMIT 80
                """
            )
        )
    ]

    total_en_camara_cajas = sum(
        s["existencia_actual"] for s in saldos if s["calidad"] != "CUBETAS"
    )
    total_en_camara_cubetas = sum(
        s["existencia_actual"] for s in saldos if s["calidad"] == "CUBETAS"
    )
    total_salidas_hoy_cajas = sum(
        s["salidas_hoy"] for s in saldos if s["calidad"] != "CUBETAS"
    )
    total_entradas_hoy_cajas = sum(
        s["entradas_hoy"] for s in saldos if s["calidad"] != "CUBETAS"
    )

    return {
        "resumen": {
            "total_en_camara_cajas": round(total_en_camara_cajas, 2),
            "total_en_camara_cubetas": round(total_en_camara_cubetas, 2),
            "entradas_hoy_cajas": round(total_entradas_hoy_cajas, 2),
            "salidas_hoy_cajas": round(total_salidas_hoy_cajas, 2),
        },
        "saldos": saldos,
        "movimientos": movimientos,
    }


@router.post("/camara-fria/salidas", status_code=status.HTTP_201_CREATED)
async def registrar_salida_camara_fria(
    data: RegistrarSalidaCamaraFriaIn,
    actor: AuthenticatedActor = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Descuenta exactamente las cajas/cubetas que salen de Cámara Fría hacia embarque o venta."""
    saldo_actual = float(
        (
            await db.execute(
                text(
                    """
                    SELECT COALESCE(SUM(cantidad), 0)::float
                    FROM camara_fria_movimientos
                    WHERE cultivo_codigo = :cult AND calidad = :cal
                    """
                ),
                {"cult": data.cultivo_codigo, "cal": data.calidad},
            )
        ).scalar()
        or 0.0
    )

    if data.tipo_movimiento != "AJUSTE_INVENTARIO" and data.cantidad > saldo_actual + 0.001:
        raise HTTPException(
            status_code=422,
            detail=(
                f"No hay suficientes existencias en Cámara Fría para {data.cultivo_codigo} ({data.calidad}). "
                f"Disponible: {saldo_actual:g}, intentas sacar: {data.cantidad:g}."
            ),
        )

    cantidad_signed = -abs(data.cantidad)
    folio_ref = data.referencia_folio or f"SAL-{data.fecha.strftime('%Y%m%d')}-{uuid.uuid4().hex[:4].upper()}"
    reg_por = (actor.nombre_completo or actor.username).strip()
    emp_uuid = _uuid(data.empaque_id, "empaque_id") if data.empaque_id else None

    row = (
        await db.execute(
            text(
                """
                INSERT INTO camara_fria_movimientos (
                    fecha, tipo_movimiento, cultivo_codigo, calidad, cantidad,
                    referencia_folio, destino_o_cliente, chofer_o_unidad, empaque_id,
                    registrado_por_usuario_id, registrado_por_nombre, observaciones
                ) VALUES (
                    :fecha, :tipo, :cult, :cal, :cant,
                    :folio, :dest, :chof, CAST(:emp_id AS UUID),
                    CAST(:uid AS UUID), :rnom, :obs
                )
                RETURNING
                    id::text, fecha::text, tipo_movimiento, cultivo_codigo, calidad,
                    cantidad::float, referencia_folio, destino_o_cliente, chofer_o_unidad,
                    registrado_por_nombre, creado_en::text
                """
            ),
            {
                "fecha": data.fecha,
                "tipo": data.tipo_movimiento,
                "cult": data.cultivo_codigo,
                "cal": data.calidad,
                "cant": cantidad_signed,
                "folio": folio_ref,
                "dest": data.destino_o_cliente.strip(),
                "chof": data.chofer_o_unidad.strip() if data.chofer_o_unidad else None,
                "emp_id": emp_uuid,
                "uid": actor.usuario_id,
                "rnom": reg_por,
                "obs": data.observaciones,
            },
        )
    ).mappings().first()
    created = dict(row)
    nuevo_saldo = round(saldo_actual + cantidad_signed, 2)

    # Si se eligió un empaque/comercializadora, descontar automáticamente cartón y clamshells usados
    empaque_descontado = None
    if emp_uuid and data.calidad != "CUBETAS":
        emp_cfg = (
            await db.execute(
                text(
                    "SELECT id::text, nombre_empaque, clams_por_caja FROM empaques_catalogo_comercializadoras WHERE id = CAST(:eid AS UUID)"
                ),
                {"eid": emp_uuid},
            )
        ).mappings().first()
        if emp_cfg:
            cajas_usadas = int(round(data.cantidad))
            clams_usados = cajas_usadas * int(emp_cfg["clams_por_caja"] or 12)
            await db.execute(
                text(
                    """
                    INSERT INTO empaques_movimientos_bodega (
                        empaque_id, fecha, tipo_movimiento, cajas_carton, clamshells, tarimas,
                        referencia_folio, registrado_por_usuario_id, registrado_por_nombre, observaciones
                    ) VALUES (
                        CAST(:eid AS UUID), :fecha, 'USO_EMPAQUE', :cajas, :clams, 0,
                        :folio, CAST(:uid AS UUID), :rnom, :obs
                    )
                    """
                ),
                {
                    "eid": emp_uuid,
                    "fecha": data.fecha,
                    "cajas": -cajas_usadas,
                    "clams": -clams_usados,
                    "folio": folio_ref,
                    "uid": actor.usuario_id,
                    "rnom": reg_por,
                    "obs": f"Descuento automático por salida Cámara Fría ({data.destino_o_cliente.strip()})",
                },
            )
            empaque_descontado = {
                "nombre_empaque": emp_cfg["nombre_empaque"],
                "cajas_descontadas": cajas_usadas,
                "clamshells_descontados": clams_usados,
            }

    await registrar_auditoria(
        db,
        actor,
        modulo="empaque_embarques",
        accion="SALIDA_CAMARA_FRIA",
        tipo_entidad="camara_fria_movimientos",
        id_entidad=created["id"],
        datos_despues={**created, "nuevo_saldo": nuevo_saldo, "empaque_descontado": empaque_descontado},
    )
    await db.commit()
    return {
        **created,
        "saldo_anterior": saldo_actual,
        "nuevo_saldo": nuevo_saldo,
        "empaque_descontado": empaque_descontado,
    }


# ============================================================================
# EMPAQUES MULTI-COMERCIALIZADORA (COMPRA PROPIA VS CONSIGNACION) Y PLANEACION
# ============================================================================


class CrearEmpaqueCatalogoIn(BaseModel):
    codigo: str = Field(..., min_length=3, max_length=40)
    comercializadora: str = Field(..., min_length=2, max_length=120)
    cultivo_codigo: str = Field(..., pattern="^(FRAMB|FRESA|ARAND)$")
    modalidad: str = Field(..., pattern="^(COMPRA_PROPIA|CONSIGNACION)$")
    tipo_destino: str = Field("EXPORTACION", pattern="^(EXPORTACION|NACIONAL)$")
    nombre_empaque: str = Field(..., min_length=3, max_length=140)
    clams_por_caja: int = Field(12, ge=1, le=48)
    cajas_por_tarima: int = Field(240, ge=1, le=500)
    costo_unitario_caja_mxn: float = Field(0.0, ge=0)
    stock_minimo_cajas: int = Field(500, ge=0)


class MovimientoEmpaqueBodegaIn(BaseModel):
    empaque_id: str
    fecha: date = Field(default_factory=date.today)
    tipo_movimiento: str = Field(
        ...,
        pattern="^(COMPRA_INGRESO|CONSIGNACION_RECIBIDA|USO_EMPAQUE|MERMA_DANO|DEVOLUCION_CONSIGNACION|AJUSTE)$",
    )
    cajas_carton: int = Field(..., description="Cantidad positiva (el sistema aplica el signo segun tipo)")
    clamshells: Optional[int] = Field(None, description="Si se omite, se calcula automaticamente como cajas * clams_por_caja")
    tarimas: int = Field(0, ge=0)
    referencia_folio: Optional[str] = Field(None, max_length=60)
    observaciones: Optional[str] = None


class ProyeccionEmpaqueItemIn(BaseModel):
    empaque_id: str
    cajas_proyectadas: int = Field(..., ge=0)


class PlanearComprasEmpaqueIn(BaseModel):
    horizonte_label: str = Field("Próxima Semana", max_length=80)
    items: List[ProyeccionEmpaqueItemIn] = Field(..., min_length=1)


@router.get("/materiales/catalogo")
async def listar_empaques_comercializadoras(
    actor: AuthenticatedActor = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    c.id::text, c.codigo, c.comercializadora, c.cultivo_codigo,
                    c.modalidad, c.tipo_destino, c.nombre_empaque,
                    c.clams_por_caja, c.cajas_por_tarima,
                    c.costo_unitario_caja_mxn::float AS costo_unitario_caja_mxn,
                    c.stock_minimo_cajas, c.activo,
                    COALESCE(SUM(m.cajas_carton), 0)::int AS stock_carton,
                    COALESCE(SUM(m.clamshells), 0)::int AS stock_clamshells,
                    COALESCE(SUM(m.tarimas), 0)::int AS stock_tarimas,
                    COALESCE(SUM(CASE WHEN m.cajas_carton > 0 THEN m.cajas_carton ELSE 0 END), 0)::int AS total_recibido_cajas,
                    COALESCE(SUM(CASE WHEN m.cajas_carton < 0 THEN ABS(m.cajas_carton) ELSE 0 END), 0)::int AS total_usado_cajas
                FROM empaques_catalogo_comercializadoras c
                LEFT JOIN empaques_movimientos_bodega m ON m.empaque_id = c.id
                WHERE c.activo = TRUE
                GROUP BY c.id
                ORDER BY c.modalidad ASC, c.tipo_destino ASC, c.cultivo_codigo ASC, c.comercializadora ASC
                """
            )
        )
    ]
    for r in rows:
        r["bajo_minimo"] = r["stock_carton"] < r["stock_minimo_cajas"]

    compra_propia = [r for r in rows if r["modalidad"] == "COMPRA_PROPIA"]
    consignacion = [r for r in rows if r["modalidad"] == "CONSIGNACION"]
    return {
        "resumen": {
            "total_empaques": len(rows),
            "compra_propia_count": len(compra_propia),
            "consignacion_count": len(consignacion),
            "stock_carton_compra_propia": sum(r["stock_carton"] for r in compra_propia),
            "stock_carton_consignacion": sum(r["stock_carton"] for r in consignacion),
            "alertas_bajo_minimo": sum(1 for r in rows if r["bajo_minimo"]),
        },
        "items": rows,
    }


@router.post("/materiales/catalogo", status_code=status.HTTP_201_CREATED)
async def crear_empaque_comercializadora(
    data: CrearEmpaqueCatalogoIn,
    actor: AuthenticatedActor = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    cod = data.codigo.strip().upper()
    dup = (
        await db.execute(
            text("SELECT id::text FROM empaques_catalogo_comercializadoras WHERE codigo = :cod"),
            {"cod": cod},
        )
    ).first()
    if dup:
        raise HTTPException(status_code=409, detail=f"Ya existe un empaque con clave '{cod}'.")

    costo = 0.0 if data.modalidad == "CONSIGNACION" else data.costo_unitario_caja_mxn
    row = (
        await db.execute(
            text(
                """
                INSERT INTO empaques_catalogo_comercializadoras (
                    codigo, comercializadora, cultivo_codigo, modalidad, tipo_destino,
                    nombre_empaque, clams_por_caja, cajas_por_tarima,
                    costo_unitario_caja_mxn, stock_minimo_cajas, activo
                ) VALUES (
                    :cod, :com, :cult, :mod, :dest,
                    :nom, :clams, :tar, :costo, :smin, TRUE
                )
                RETURNING
                    id::text, codigo, comercializadora, cultivo_codigo, modalidad, tipo_destino,
                    nombre_empaque, clams_por_caja, cajas_por_tarima,
                    costo_unitario_caja_mxn::float, stock_minimo_cajas
                """
            ),
            {
                "cod": cod,
                "com": data.comercializadora.strip(),
                "cult": data.cultivo_codigo,
                "mod": data.modalidad,
                "dest": data.tipo_destino,
                "nom": data.nombre_empaque.strip(),
                "clams": data.clams_por_caja,
                "tar": data.cajas_por_tarima,
                "costo": costo,
                "smin": data.stock_minimo_cajas,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db,
        actor,
        modulo="empaque_embarques",
        accion="CREAR_EMPAQUE_COMERCIALIZADORA",
        tipo_entidad="empaques_catalogo_comercializadoras",
        id_entidad=created["id"],
        datos_despues=created,
    )
    await db.commit()
    return created


@router.post("/materiales/movimientos", status_code=status.HTTP_201_CREATED)
async def registrar_movimiento_empaque(
    data: MovimientoEmpaqueBodegaIn,
    actor: AuthenticatedActor = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    eid = _uuid(data.empaque_id, "empaque_id")
    emp = (
        await db.execute(
            text(
                "SELECT id::text, modalidad, nombre_empaque, clams_por_caja FROM empaques_catalogo_comercializadoras WHERE id = CAST(:eid AS UUID)"
            ),
            {"eid": eid},
        )
    ).mappings().first()
    if not emp:
        raise HTTPException(status_code=404, detail="Empaque no encontrado.")

    es_salida = data.tipo_movimiento in ("USO_EMPAQUE", "MERMA_DANO", "DEVOLUCION_CONSIGNACION")
    cajas_abs = abs(data.cajas_carton)
    clams_abs = (
        abs(data.clamshells)
        if data.clamshells is not None
        else cajas_abs * int(emp["clams_por_caja"] or 12)
    )
    tar_abs = abs(data.tarimas)

    if data.tipo_movimiento == "AJUSTE":
        cajas_signed = data.cajas_carton
        clams_signed = (
            data.clamshells
            if data.clamshells is not None
            else data.cajas_carton * int(emp["clams_por_caja"] or 12)
        )
        tar_signed = data.tarimas
    elif es_salida:
        cajas_signed = -cajas_abs
        clams_signed = -clams_abs
        tar_signed = -tar_abs
    else:
        cajas_signed = cajas_abs
        clams_signed = clams_abs
        tar_signed = tar_abs

    reg_por = (actor.nombre_completo or actor.username).strip()
    row = (
        await db.execute(
            text(
                """
                INSERT INTO empaques_movimientos_bodega (
                    empaque_id, fecha, tipo_movimiento, cajas_carton, clamshells, tarimas,
                    referencia_folio, registrado_por_usuario_id, registrado_por_nombre, observaciones
                ) VALUES (
                    CAST(:eid AS UUID), :fecha, :tipo, :cajas, :clams, :tar,
                    :folio, CAST(:uid AS UUID), :rnom, :obs
                )
                RETURNING
                    id::text, empaque_id::text, fecha::text, tipo_movimiento,
                    cajas_carton, clamshells, tarimas, referencia_folio,
                    registrado_por_nombre, creado_en::text
                """
            ),
            {
                "eid": eid,
                "fecha": data.fecha,
                "tipo": data.tipo_movimiento,
                "cajas": cajas_signed,
                "clams": clams_signed,
                "tar": tar_signed,
                "folio": data.referencia_folio,
                "uid": actor.usuario_id,
                "rnom": reg_por,
                "obs": data.observaciones,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db,
        actor,
        modulo="empaque_embarques",
        accion="MOVIMIENTO_BODEGA_EMPAQUE",
        tipo_entidad="empaques_movimientos_bodega",
        id_entidad=created["id"],
        datos_despues=created,
    )
    await db.commit()
    return created


@router.get("/materiales/movimientos")
async def listar_movimientos_empaque(
    limit: int = Query(80, ge=1, le=200),
    actor: AuthenticatedActor = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    m.id::text, m.fecha::text, m.tipo_movimiento,
                    m.cajas_carton, m.clamshells, m.tarimas,
                    m.referencia_folio, m.registrado_por_nombre, m.observaciones, m.creado_en::text,
                    c.codigo AS empaque_codigo, c.comercializadora, c.nombre_empaque,
                    c.cultivo_codigo, c.modalidad
                FROM empaques_movimientos_bodega m
                JOIN empaques_catalogo_comercializadoras c ON c.id = m.empaque_id
                ORDER BY m.creado_en DESC
                LIMIT :lim
                """
            ),
            {"lim": limit},
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("/materiales/planear-compras")
async def planear_compras_y_consignacion_empaque(
    data: PlanearComprasEmpaqueIn,
    actor: AuthenticatedActor = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Separa exactamente qué empaques hay que COMPRAR (Nacional, Mastronardi) vs PEDIR A CONSIGNACIÓN (Hortifrut, Crystal Farms)."""
    cat_res = await listar_empaques_comercializadoras(actor=actor, db=db)
    by_id = {r["id"]: r for r in cat_res["items"]}

    compras_propias: List[Dict[str, Any]] = []
    reposiciones_consignacion: List[Dict[str, Any]] = []
    costo_total_compras = 0.0

    for item in data.items:
        if item.cajas_proyectadas <= 0:
            continue
        cfg = by_id.get(item.empaque_id)
        if not cfg:
            continue
        stock_actual = int(cfg["stock_carton"])
        faltante_cajas = max(0, item.cajas_proyectadas - stock_actual)
        faltante_clams = faltante_cajas * int(cfg["clams_por_caja"] or 12)
        cajas_tar = max(1, int(cfg["cajas_por_tarima"] or 240))
        tarimas_req = (faltante_cajas + cajas_tar - 1) // cajas_tar if faltante_cajas > 0 else 0
        costo_est = round(faltante_cajas * float(cfg["costo_unitario_caja_mxn"] or 0.0), 2)

        row_plan = {
            "empaque_id": cfg["id"],
            "codigo": cfg["codigo"],
            "comercializadora": cfg["comercializadora"],
            "cultivo_codigo": cfg["cultivo_codigo"],
            "tipo_destino": cfg["tipo_destino"],
            "nombre_empaque": cfg["nombre_empaque"],
            "modalidad": cfg["modalidad"],
            "cajas_proyectadas": item.cajas_proyectadas,
            "stock_actual_cajas": stock_actual,
            "faltante_cajas_pedir": faltante_cajas,
            "faltante_clamshells_pedir": faltante_clams,
            "tarimas_estimadas": tarimas_req,
            "costo_unitario_mxn": cfg["costo_unitario_caja_mxn"],
            "costo_estimado_mxn": costo_est,
        }
        if cfg["modalidad"] == "COMPRA_PROPIA":
            costo_total_compras += costo_est
            compras_propias.append(row_plan)
        else:
            reposiciones_consignacion.append(row_plan)

    return {
        "horizonte": data.horizonte_label,
        "costo_total_compras_propias_mxn": round(costo_total_compras, 2),
        "compras_propias": compras_propias,
        "reposiciones_consignacion": reposiciones_consignacion,
    }
