"""
Router FastAPI Fase 9:
  - Almacen agricola por lote y caducidad con alertas de stock minimo
  - Ordenes de trabajo de mantenimiento preventivo/correctivo con verificacion LOTO/EPP
  - Bitacora pre-viaje de unidades de transporte (3.5 ton) con validacion apto_para_salir
"""

from datetime import date
from decimal import Decimal
from typing import Any, Dict, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.database import get_db
from app.core.security import AuthenticatedActor, require_permission

router = APIRouter(
    prefix="/api/v1/operacion-soporte",
    tags=["Almacén Agrícola, Mantenimiento LOTO y Transporte 3.5t (Fase 9)"],
)


class CrearInsumoIn(BaseModel):
    empresa_clave: str = Field(..., pattern="^(NFA|BIO)$")
    codigo_insumo: str = Field(..., min_length=3, max_length=40)
    nombre: str = Field(..., min_length=3, max_length=140)
    categoria: str = Field(..., pattern="^(FERTILIZANTE|AGROQUIMICO|SUSTRATO|REFACCION|EMPAQUE)$")
    unidad_medida: str = Field("KG", max_length=20)
    stock_actual: float = Field(0.0, ge=0)
    stock_minimo: float = Field(0.0, ge=0)
    lote_proveedor: Optional[str] = None
    fecha_caducidad: Optional[date] = None
    autorizado_primusgfs: bool = True


class MovimientoAlmacenIn(BaseModel):
    insumo_id: str
    tipo_movimiento: str = Field(..., pattern="^(ENTRADA|SALIDA_CAMPO|AJUSTE_INVENTARIO)$")
    cantidad: float = Field(..., gt=0)
    modulo_destino: Optional[str] = None
    referencia: Optional[str] = None
    observaciones: Optional[str] = None


class CrearOrdenTrabajoIn(BaseModel):
    empresa_clave: str = Field(..., pattern="^(NFA|BIO)$")
    area_equipo: str = Field(
        ...,
        pattern="^(BOMBAS_RIEGO|INVERNADERO|CUARTO_FRIO|UNIDAD_TRANSPORTE|ELECTRICO_PRIVA)$",
    )
    modulo_o_ubicacion: str = Field(..., min_length=2, max_length=80)
    tipo_mantenimiento: str = Field("CORRECTIVO", pattern="^(PREVENTIVO|CORRECTIVO)$")
    prioridad: str = Field("MEDIA", pattern="^(BAJA|MEDIA|ALTA|CRITICA)$")
    descripcion_falla: str = Field(..., min_length=5)
    loto_aplicado: bool = False
    epp_verificado: bool = True


class CerrarOrdenTrabajoIn(BaseModel):
    loto_aplicado: bool = True
    epp_verificado: bool = True
    refacciones_usadas: Optional[str] = None


class BitacoraPreviajeIn(BaseModel):
    empresa_clave: str = Field(..., pattern="^(NFA|BIO)$")
    fecha_viaje: date = Field(default_factory=date.today)
    placas_unidad: str = Field(..., min_length=3, max_length=30)
    chofer_nombre: str = Field(..., min_length=3, max_length=120)
    licencia_vigente: bool
    luces_frenos_llantas_ok: bool
    limpieza_inocuidad_ok: bool
    temp_caja_fria_c: Optional[float] = Field(None, ge=-10, le=35)
    kilometraje_salida: int = Field(..., ge=0)
    destino: str = Field("Cooler Parque Industrial El Venado, Irapuato", max_length=160)
    observaciones: Optional[str] = None


def _uuid(raw: str, label: str) -> str:
    try:
        return str(uuid.UUID(raw))
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=404, detail=f"{label} inválido.") from exc


@router.get("/almacen/insumos")
async def listar_insumos_almacen(
    empresa_clave: Optional[str] = Query(None),
    categoria: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("almacen_mantenimiento.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["i.activo = TRUE"]
    params: Dict[str, Any] = {}
    if empresa_clave:
        clauses.append("e.clave = :emp")
        params["emp"] = empresa_clave.strip().upper()
    if categoria:
        clauses.append("i.categoria = :cat")
        params["cat"] = categoria.strip().upper()

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT
                    i.id::text, i.codigo_insumo, e.clave AS empresa_clave, i.nombre,
                    i.categoria, i.unidad_medida, i.stock_actual::float, i.stock_minimo::float,
                    (i.stock_actual <= i.stock_minimo) AS alerta_stock_bajo,
                    i.lote_proveedor, i.fecha_caducidad::text, i.autorizado_primusgfs
                FROM almacen_insumos_stock i
                JOIN empresas e ON e.id = i.empresa_id
                WHERE {' AND '.join(clauses)}
                ORDER BY (i.stock_actual <= i.stock_minimo) DESC, i.categoria, i.nombre
                """
            ),
            params,
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("/almacen/insumos", status_code=status.HTTP_201_CREATED)
async def crear_insumo_almacen(
    data: CrearInsumoIn,
    actor: AuthenticatedActor = Depends(require_permission("almacen_mantenimiento.escribir", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    emp_id = (await db.execute(text("SELECT id FROM empresas WHERE clave = :cl"), {"cl": data.empresa_clave})).scalar()
    if not emp_id:
        raise HTTPException(status_code=404, detail="Empresa no encontrada.")

    row = (
        await db.execute(
            text(
                """
                INSERT INTO almacen_insumos_stock (
                    codigo_insumo, empresa_id, nombre, categoria, unidad_medida,
                    stock_actual, stock_minimo, lote_proveedor, fecha_caducidad, autorizado_primusgfs
                ) VALUES (
                    :cod, :emp, :nom, :cat, :um, :st, :smin, :lote, :cad, :prim
                )
                RETURNING id::text, codigo_insumo, nombre, categoria, stock_actual::float, stock_minimo::float
                """
            ),
            {
                "cod": data.codigo_insumo.strip().upper(),
                "emp": emp_id,
                "nom": data.nombre.strip(),
                "cat": data.categoria,
                "um": data.unidad_medida.strip().upper(),
                "st": data.stock_actual,
                "smin": data.stock_minimo,
                "lote": data.lote_proveedor,
                "cad": data.fecha_caducidad,
                "prim": data.autorizado_primusgfs,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="almacen_mantenimiento", accion="CREAR_INSUMO_ALMACEN",
        tipo_entidad="almacen_insumos_stock", id_entidad=created["id"],
        empresa_id=emp_id, datos_despues=created,
    )
    await db.commit()
    return created


@router.post("/almacen/movimientos", status_code=status.HTTP_201_CREATED)
async def registrar_movimiento_almacen(
    data: MovimientoAlmacenIn,
    actor: AuthenticatedActor = Depends(require_permission("almacen_mantenimiento.escribir", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    iid = _uuid(data.insumo_id, "insumo_id")
    ins = (
        await db.execute(
            text("SELECT id, empresa_id, stock_actual, stock_minimo, nombre FROM almacen_insumos_stock WHERE id = CAST(:iid AS UUID) FOR UPDATE"),
            {"iid": iid},
        )
    ).mappings().first()
    if not ins:
        raise HTTPException(status_code=404, detail="Insumo no encontrado.")

    anterior = Decimal(str(ins["stock_actual"]))
    cant = Decimal(str(data.cantidad))
    if data.tipo_movimiento == "SALIDA_CAMPO":
        if cant > anterior:
            raise HTTPException(status_code=422, detail=f"Stock insuficiente ({anterior}) para salida de {cant}.")
        nuevo = anterior - cant
    elif data.tipo_movimiento == "ENTRADA":
        nuevo = anterior + cant
    else:
        nuevo = cant

    await db.execute(
        text("UPDATE almacen_insumos_stock SET stock_actual = :st, actualizado_en = NOW() WHERE id = CAST(:iid AS UUID)"),
        {"st": nuevo, "iid": iid},
    )
    mov = (
        await db.execute(
            text(
                """
                INSERT INTO almacen_movimientos (
                    insumo_id, tipo_movimiento, cantidad, stock_anterior, stock_nuevo,
                    modulo_destino, referencia, observaciones, registrado_por_usuario_id
                ) VALUES (
                    CAST(:iid AS UUID), :tmov, :cant, :ant, :nvo,
                    :mod, :ref, :obs, CAST(:uid AS UUID)
                )
                RETURNING id::text, tipo_movimiento, cantidad::float, stock_anterior::float, stock_nuevo::float
                """
            ),
            {
                "iid": iid,
                "tmov": data.tipo_movimiento,
                "cant": cant,
                "ant": anterior,
                "nvo": nuevo,
                "mod": data.modulo_destino,
                "ref": data.referencia,
                "obs": data.observaciones,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = dict(mov)
    created["alerta_stock_bajo"] = nuevo <= Decimal(str(ins["stock_minimo"]))

    await registrar_auditoria(
        db, actor, modulo="almacen_mantenimiento", accion="MOVIMIENTO_ALMACEN",
        tipo_entidad="almacen_movimientos", id_entidad=created["id"],
        empresa_id=ins["empresa_id"], datos_despues=created,
    )
    await db.commit()
    return created


@router.get("/mantenimiento/ordenes-trabajo")
async def listar_ordenes_trabajo(
    estatus: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("almacen_mantenimiento.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["1=1"]
    params: Dict[str, Any] = {}
    if estatus:
        clauses.append("ot.estatus = :est")
        params["est"] = estatus.strip().upper()

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT
                    ot.id::text, ot.folio_ot, e.clave AS empresa_clave,
                    ot.area_equipo, ot.modulo_o_ubicacion, ot.tipo_mantenimiento,
                    ot.prioridad, ot.descripcion_falla, ot.loto_aplicado, ot.epp_verificado,
                    ot.refacciones_usadas, ot.estatus, ot.creado_en::text, ot.fecha_cierre::text
                FROM mantenimiento_ordenes_trabajo ot
                JOIN empresas e ON e.id = ot.empresa_id
                WHERE {' AND '.join(clauses)}
                ORDER BY ot.creado_en DESC
                LIMIT 100
                """
            ),
            params,
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("/mantenimiento/ordenes-trabajo", status_code=status.HTTP_201_CREATED)
async def crear_orden_trabajo(
    data: CrearOrdenTrabajoIn,
    actor: AuthenticatedActor = Depends(require_permission("almacen_mantenimiento.escribir", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    emp_id = (await db.execute(text("SELECT id FROM empresas WHERE clave = :cl"), {"cl": data.empresa_clave})).scalar()
    if not emp_id:
        raise HTTPException(status_code=404, detail="Empresa no encontrada.")

    seq_val = (await db.execute(text("SELECT nextval('seq_orden_trabajo_mant_folio')"))).scalar()
    folio = f"OT-{date.today().year}-{int(seq_val):04d}"

    row = (
        await db.execute(
            text(
                """
                INSERT INTO mantenimiento_ordenes_trabajo (
                    folio_ot, empresa_id, area_equipo, modulo_o_ubicacion, tipo_mantenimiento,
                    prioridad, descripcion_falla, loto_aplicado, epp_verificado, estatus, creado_por_usuario_id
                ) VALUES (
                    :folio, :emp, :area, :ubic, :tipo, :prio, :desc, :loto, :epp, 'ABIERTA', CAST(:uid AS UUID)
                )
                RETURNING id::text, folio_ot, area_equipo, modulo_o_ubicacion, prioridad, loto_aplicado, epp_verificado, estatus
                """
            ),
            {
                "folio": folio,
                "emp": emp_id,
                "area": data.area_equipo,
                "ubic": data.modulo_o_ubicacion.strip(),
                "tipo": data.tipo_mantenimiento,
                "prio": data.prioridad,
                "desc": data.descripcion_falla.strip(),
                "loto": data.loto_aplicado,
                "epp": data.epp_verificado,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="almacen_mantenimiento", accion="CREAR_ORDEN_TRABAJO",
        tipo_entidad="mantenimiento_ordenes_trabajo", id_entidad=created["id"],
        empresa_id=emp_id, datos_despues=created,
    )
    await db.commit()
    return created


@router.patch("/mantenimiento/ordenes-trabajo/{ot_id}/cerrar")
async def cerrar_orden_trabajo(
    ot_id: str,
    data: CerrarOrdenTrabajoIn,
    actor: AuthenticatedActor = Depends(require_permission("almacen_mantenimiento.escribir", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    oid = _uuid(ot_id, "ot_id")
    row = (
        await db.execute(
            text(
                """
                UPDATE mantenimiento_ordenes_trabajo
                   SET estatus = 'CERRADA',
                       loto_aplicado = :loto,
                       epp_verificado = :epp,
                       refacciones_usadas = :ref,
                       fecha_cierre = NOW()
                 WHERE id = CAST(:oid AS UUID)
                RETURNING id::text, folio_ot, estatus, loto_aplicado, epp_verificado, refacciones_usadas, empresa_id
                """
            ),
            {"oid": oid, "loto": data.loto_aplicado, "epp": data.epp_verificado, "ref": data.refacciones_usadas},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Orden de trabajo no encontrada.")
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="almacen_mantenimiento", accion="CERRAR_ORDEN_TRABAJO",
        tipo_entidad="mantenimiento_ordenes_trabajo", id_entidad=oid,
        empresa_id=updated["empresa_id"], datos_despues=updated,
    )
    await db.commit()
    return updated


@router.get("/transporte/previaje")
async def listar_bitacora_previaje(
    actor: AuthenticatedActor = Depends(require_permission("almacen_mantenimiento.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    b.id::text, e.clave AS empresa_clave, b.fecha_viaje::text,
                    b.placas_unidad, b.chofer_nombre, b.licencia_vigente,
                    b.luces_frenos_llantas_ok, b.limpieza_inocuidad_ok,
                    b.temp_caja_fria_c::float, b.kilometraje_salida,
                    b.destino, b.apto_para_salir, b.observaciones
                FROM transporte_bitacora_previaje b
                JOIN empresas e ON e.id = b.empresa_id
                ORDER BY b.creado_en DESC
                LIMIT 50
                """
            )
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("/transporte/previaje", status_code=status.HTTP_201_CREATED)
async def registrar_previaje_transporte(
    data: BitacoraPreviajeIn,
    actor: AuthenticatedActor = Depends(require_permission("almacen_mantenimiento.escribir", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    emp_id = (await db.execute(text("SELECT id FROM empresas WHERE clave = :cl"), {"cl": data.empresa_clave})).scalar()
    if not emp_id:
        raise HTTPException(status_code=404, detail="Empresa no encontrada.")

    apto = bool(data.licencia_vigente and data.luces_frenos_llantas_ok and data.limpieza_inocuidad_ok)
    row = (
        await db.execute(
            text(
                """
                INSERT INTO transporte_bitacora_previaje (
                    empresa_id, fecha_viaje, placas_unidad, chofer_nombre,
                    licencia_vigente, luces_frenos_llantas_ok, limpieza_inocuidad_ok,
                    temp_caja_fria_c, kilometraje_salida, destino, apto_para_salir,
                    observaciones, registrado_por_usuario_id
                ) VALUES (
                    :emp, :fv, :plac, :chof, :lic, :mec, :inoc, :temp, :km, :dest, :apto, :obs, CAST(:uid AS UUID)
                )
                RETURNING id::text, placas_unidad, chofer_nombre, apto_para_salir, destino
                """
            ),
            {
                "emp": emp_id,
                "fv": data.fecha_viaje,
                "plac": data.placas_unidad.strip().upper(),
                "chof": data.chofer_nombre.strip(),
                "lic": data.licencia_vigente,
                "mec": data.luces_frenos_llantas_ok,
                "inoc": data.limpieza_inocuidad_ok,
                "temp": data.temp_caja_fria_c,
                "km": data.kilometraje_salida,
                "dest": data.destino.strip(),
                "apto": apto,
                "obs": data.observaciones,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="almacen_mantenimiento", accion="REGISTRAR_PREVIAJE_3_5T",
        tipo_entidad="transporte_bitacora_previaje", id_entidad=created["id"],
        empresa_id=emp_id, datos_despues=created,
    )
    await db.commit()
    return created
