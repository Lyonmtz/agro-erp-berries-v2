"""
Router FastAPI Fase 12 — Ciclo de Vida Completo de Administración de Personal:
  1. Contratación directa / Alta de personal con validación CURP + QR + circuito aislado
  2. Checklist de Inducción y Onboarding (8 etapas)
  3. Movimientos de personal (cambios de puesto, promociones, transferencias, renovaciones)
  4. Incidencias, Vacaciones LFT, Incapacidades IMSS, Permisos, Faltas y Actas Administrativas (+ PDF)
  5. Proceso Formal de Baja (Offboarding), Checklist de No Adeudo, Ejecución de Baja y Constancia PDF
  6. Resumen Kardex 360° por trabajador
"""

from datetime import date
import re
from typing import Any, Dict, List, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.database import get_db
from app.core.security import AuthenticatedActor, require_permission
from app.modules.rh_reclutamiento.doc_engine import build_pdf_bytes

router = APIRouter(
    prefix="/api/v1/rh/ciclo-vida",
    tags=["RH Administración de Personal — Ciclo de Vida Completo"],
)

CURP_REGEX = re.compile(r"^[A-Z]{4}\d{6}[HM][A-Z]{5}[0-9A-Z]\d$")

ONBOARDING_ETAPAS = [
    ("CONTRATO_FIRMADO", "Firma de Contrato Individual de Trabajo"),
    ("ALTA_IMSS_O_CIRCUITO", "Alta IMSS (IDSE/Merqry) o Asignación Circuito Especial"),
    ("ENTREGA_EPP_Y_GAFETE_QR", "Entrega de EPP, Tijeras y Gafete QR de Asistencia"),
    ("INDUCCION_PRIMUSGFS", "Inducción Inocuidad PrimusGFS y Seguridad e Higiene"),
    ("REGLAMENTO_INTERIOR", "Entrega y Firma de Reglamento Interior de Trabajo"),
    ("CUENTA_BANCARIA_O_PAGO", "Registro de Cuenta Bancaria / Esquema de Pago"),
    ("ASIGNACION_MODULO_CUADRILLA", "Asignación a Módulo, Invernadero o Cuadrilla"),
    ("BENEFICIARIOS_ART501", "Designación de Beneficiarios (Art. 501 LFT)"),
]

EXPEDIENTE_DOCS = [
    "INE", "CURP", "CSF_RFC", "NSS_IMSS", "COMPROBANTE_DOMICILIO",
    "ACTA_NACIMIENTO", "CERTIFICADO_MEDICO", "CONTRATO_FIRMADO",
    "INDUCCION_PRIMUSGFS", "BENEFICIARIOS_ART501",
]


def _uuid(raw: str, label: str) -> str:
    try:
        return str(uuid.UUID(raw))
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=404, detail=f"{label} inválido o no encontrado.") from exc


class AltaDirectaPersonalIn(BaseModel):
    empresa_clave: str = Field("NFA", min_length=2, max_length=20)
    circuito_pago: str = Field("IMSS_MERQRY", pattern="^(IMSS_MERQRY|ESPECIAL_CONTABILIDAD)$")
    numero_empleado: str = Field(..., min_length=3, max_length=30)
    curp: str = Field(..., min_length=18, max_length=18)
    rfc: Optional[str] = Field(None, max_length=13)
    nss: Optional[str] = Field(None, max_length=15)
    nombre: str = Field(..., min_length=2, max_length=80)
    apellido_paterno: str = Field(..., min_length=2, max_length=80)
    apellido_materno: Optional[str] = Field(None, max_length=80)
    puesto_nominal_id: Optional[int] = None
    fecha_ingreso: date = Field(default_factory=date.today)
    modulo_asignado: Optional[str] = Field("Módulo 1.1", max_length=100)


class OnboardingUpdateIn(BaseModel):
    etapa_codigo: str = Field(
        ...,
        pattern="^(CONTRATO_FIRMADO|ALTA_IMSS_O_CIRCUITO|ENTREGA_EPP_Y_GAFETE_QR|INDUCCION_PRIMUSGFS|REGLAMENTO_INTERIOR|CUENTA_BANCARIA_O_PAGO|ASIGNACION_MODULO_CUADRILLA|BENEFICIARIOS_ART501)$",
    )
    completado: bool
    observaciones: Optional[str] = None


class MovimientoPersonalIn(BaseModel):
    tipo_movimiento: str = Field(
        ...,
        pattern="^(ALTA_INICIAL|CAMBIO_PUESTO|PROMOCION|TRANSFERENCIA_MODULO|CAMBIO_CIRCUITO|RENOVACION_CONTRATO|REINGRESO_TEMPORADA)$",
    )
    fecha_efectiva: date = Field(default_factory=date.today)
    valor_anterior: Optional[str] = Field(None, max_length=180)
    valor_nuevo: str = Field(..., min_length=2, max_length=180)
    puesto_nuevo_id: Optional[int] = None
    motivo: str = Field(..., min_length=4)


class IncidenciaActaIn(BaseModel):
    tipo_evento: str = Field(
        ...,
        pattern="^(VACACIONES|INCAPACIDAD_IMSS|PERMISO_CON_GOCE|PERMISO_SIN_GOCE|FALTA_INJUSTIFICADA|AMONESTACION_VERBAL|ACTA_ADMINISTRATIVA|SUSPENSION_DISCIPLINARIA)$",
    )
    fecha_inicio: date = Field(default_factory=date.today)
    fecha_fin: Optional[date] = None
    dias_afectados: float = Field(1.0, gt=0, le=365)
    folio_referencia: Optional[str] = Field(None, max_length=60)
    articulo_lft_o_reglamento: Optional[str] = Field(None, max_length=120)
    motivo_detalle: str = Field(..., min_length=5)
    testigos: Optional[str] = None
    actualizar_estatus_trabajador: bool = False


class ProcesoBajaIn(BaseModel):
    causa_baja: str = Field(
        ...,
        pattern="^(RENUNCIA_VOLUNTARIA|TERMINO_TEMPORADA|DESPIDO_JUSTIFICADO|DESPIDO_INJUSTIFICADO|ABANDONO_EMPLEO|MUTUO_ACUERDO)$",
    )
    fecha_baja_efectiva: date = Field(default_factory=date.today)
    entrega_herramienta_epp: bool = False
    entrega_gafete_qr: bool = False
    no_adeudo_almacen_villas: bool = False
    baja_imss_o_cierre_circuito: bool = False
    entrevista_salida_realizada: bool = False
    firma_carta_renuncia_o_convenio: bool = False
    monto_finiquito_mxn: Optional[float] = Field(None, ge=0)
    motivo_salida_entrevista: Optional[str] = None
    observaciones: Optional[str] = None


async def _ensure_onboarding_rows(db: AsyncSession, rid: str) -> None:
    for code, _ in ONBOARDING_ETAPAS:
        await db.execute(
            text(
                """
                INSERT INTO personal_onboarding_checklist (relacion_laboral_id, etapa_codigo, completado)
                VALUES (CAST(:rid AS UUID), :cod, FALSE)
                ON CONFLICT (relacion_laboral_id, etapa_codigo) DO NOTHING
                """
            ),
            {"rid": rid, "cod": code},
        )


@router.get("/puestos-catalogo")
async def listar_puestos_nominales(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT p.id, ('PTO-' || p.id::text) AS codigo, p.titulo, tn.nombre_nivel, tn.tipo_pago_default,
                       tn.salario_minimo_diario::float, tn.salario_maximo_diario::float
                FROM puestos p
                JOIN tabulador_niveles tn ON tn.id = p.tabulador_id
                ORDER BY tn.nivel_numero, p.titulo
                """
            )
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("/alta-directa", status_code=status.HTTP_201_CREATED)
async def registrar_alta_directa_personal(
    data: AltaDirectaPersonalIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    curp_norm = data.curp.strip().upper()
    if not CURP_REGEX.match(curp_norm):
        raise HTTPException(
            status_code=422,
            detail="La CURP debe tener formato oficial mexicano de 18 caracteres (AAAAYYMMDDH/MEEEEE##).",
        )

    emp = (
        await db.execute(
            text(
                """
                SELECT e.id AS empresa_id, s.id AS sucursal_id
                FROM empresas e
                JOIN sucursales s ON s.empresa_id = e.id AND s.es_matriz = TRUE
                WHERE e.clave = :cl
                """
            ),
            {"cl": data.empresa_clave},
        )
    ).mappings().first()
    if not emp:
        raise HTTPException(status_code=404, detail=f"Empresa '{data.empresa_clave}' no encontrada.")

    uo_row = (
        await db.execute(
            text("SELECT id FROM unidades_operativas WHERE empresa_id = :eid ORDER BY id LIMIT 1"),
            {"eid": emp["empresa_id"]},
        )
    ).first()

    puesto_id = data.puesto_nominal_id
    if puesto_id is None:
        puesto_id = (await db.execute(text("SELECT id FROM puestos ORDER BY id LIMIT 1"))).scalar()

    num_emp = data.numero_empleado.strip().upper()
    qr_clave = f"QR-{num_emp}"

    persona_id = (
        await db.execute(
            text(
                """
                INSERT INTO personas (
                    curp, rfc, nss, nombre, apellido_paterno, apellido_materno, clave_interna_qr, activo
                ) VALUES (
                    :curp, :rfc, :nss, :nom, :apat, :amat, :qr, TRUE
                )
                ON CONFLICT (curp) DO UPDATE SET
                    nombre = EXCLUDED.nombre,
                    apellido_paterno = EXCLUDED.apellido_paterno,
                    apellido_materno = COALESCE(EXCLUDED.apellido_materno, personas.apellido_materno),
                    rfc = COALESCE(EXCLUDED.rfc, personas.rfc),
                    nss = COALESCE(EXCLUDED.nss, personas.nss),
                    actualizado_en = NOW()
                RETURNING id::text
                """
            ),
            {
                "curp": curp_norm,
                "rfc": data.rfc.strip().upper() if data.rfc else None,
                "nss": data.nss.strip() if data.nss else None,
                "nom": data.nombre.strip(),
                "apat": data.apellido_paterno.strip(),
                "amat": data.apellido_materno.strip() if data.apellido_materno else None,
                "qr": qr_clave,
            },
        )
    ).scalar()

    dup_num = (
        await db.execute(
            text("SELECT id FROM relaciones_laborales WHERE numero_empleado = :num"),
            {"num": num_emp},
        )
    ).first()
    if dup_num:
        raise HTTPException(status_code=409, detail=f"El número de empleado '{num_emp}' ya existe.")

    rel_id = (
        await db.execute(
            text(
                """
                INSERT INTO relaciones_laborales (
                    persona_id, empresa_id, sucursal_id, unidad_operativa_id,
                    numero_empleado, circuito_pago, puesto_nominal_id, fecha_ingreso, estatus
                ) VALUES (
                    CAST(:pid AS UUID), :eid, :sid, :uoid,
                    :num, :circ, :pnom, :fing, 'ACTIVO'
                )
                RETURNING id::text
                """
            ),
            {
                "pid": persona_id,
                "eid": emp["empresa_id"],
                "sid": emp["sucursal_id"],
                "uoid": uo_row.id if uo_row else None,
                "num": num_emp,
                "circ": data.circuito_pago,
                "pnom": puesto_id,
                "fing": data.fecha_ingreso,
            },
        )
    ).scalar()

    # Inicializar onboarding + expediente + movimiento ALTA_INICIAL
    await _ensure_onboarding_rows(db, rel_id)
    for doc_tipo in EXPEDIENTE_DOCS:
        await db.execute(
            text(
                """
                INSERT INTO expedientes_trabajadores_docs (relacion_laboral_id, tipo_documento, estatus)
                VALUES (CAST(:rid AS UUID), :tdoc, 'PENDIENTE')
                ON CONFLICT (relacion_laboral_id, tipo_documento) DO NOTHING
                """
            ),
            {"rid": rel_id, "tdoc": doc_tipo},
        )

    await db.execute(
        text(
            """
            INSERT INTO personal_movimientos (
                relacion_laboral_id, tipo_movimiento, fecha_efectiva, valor_anterior, valor_nuevo,
                puesto_nuevo_id, motivo, registrado_por_usuario_id
            ) VALUES (
                CAST(:rid AS UUID), 'ALTA_INICIAL', :fing, 'INGRESO', :vnuevo,
                :pnom, :mot, CAST(:uid AS UUID)
            )
            """
        ),
        {
            "rid": rel_id,
            "fing": data.fecha_ingreso,
            "vnuevo": f"{data.empresa_clave} / {data.circuito_pago} / {data.modulo_asignado or 'General'}",
            "pnom": puesto_id,
            "mot": "Contratación directa e inicio de procedimiento de inducción.",
            "uid": actor.usuario_id,
        },
    )

    out = {
        "relacion_laboral_id": rel_id,
        "persona_id": persona_id,
        "numero_empleado": num_emp,
        "curp": curp_norm,
        "circuito_pago": data.circuito_pago,
        "clave_interna_qr": qr_clave,
        "estatus": "ACTIVO",
    }
    await registrar_auditoria(
        db, actor, modulo="rh_ciclo_vida", accion="ALTA_DIRECTA_PERSONAL",
        tipo_entidad="relaciones_laborales", id_entidad=rel_id,
        empresa_id=emp["empresa_id"], datos_despues=out,
    )
    await db.commit()
    return out


@router.get("/{relacion_id}/resumen")
async def obtener_kardex_ciclo_vida(
    relacion_id: str,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rid = _uuid(relacion_id, "relacion_id")
    trab = (
        await db.execute(
            text(
                """
                SELECT
                    rl.id::text AS relacion_id,
                    rl.numero_empleado,
                    TRIM(p.nombre || ' ' || p.apellido_paterno || ' ' || COALESCE(p.apellido_materno, '')) AS nombre_completo,
                    p.curp, p.rfc, p.nss, p.clave_interna_qr,
                    e.clave AS empresa_clave, e.razon_social,
                    rl.circuito_pago, pu.id AS puesto_id, pu.titulo AS puesto_titulo,
                    tn.nombre_nivel AS nivel_tabulador,
                    tn.salario_minimo_diario::float, tn.salario_maximo_diario::float,
                    rl.fecha_ingreso::text, rl.fecha_baja::text, rl.estatus,
                    GREATEST((COALESCE(rl.fecha_baja, CURRENT_DATE) - rl.fecha_ingreso), 0) AS dias_antiguedad
                FROM relaciones_laborales rl
                JOIN personas p ON p.id = rl.persona_id
                JOIN empresas e ON e.id = rl.empresa_id
                JOIN puestos pu ON pu.id = rl.puesto_nominal_id
                JOIN tabulador_niveles tn ON tn.id = pu.tabulador_id
                WHERE rl.id = CAST(:rid AS UUID)
                """
            ),
            {"rid": rid},
        )
    ).mappings().first()
    if not trab:
        raise HTTPException(status_code=404, detail="Relación laboral no encontrada.")

    await _ensure_onboarding_rows(db, rid)
    await db.commit()

    onboarding_rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id::text, etapa_codigo, completado, fecha_completado::text, observaciones
                FROM personal_onboarding_checklist
                WHERE relacion_laboral_id = CAST(:rid AS UUID)
                ORDER BY etapa_codigo
                """
            ),
            {"rid": rid},
        )
    ]
    labels = dict(ONBOARDING_ETAPAS)
    for row in onboarding_rows:
        row["etapa_nombre"] = labels.get(row["etapa_codigo"], row["etapa_codigo"])
    onb_done = sum(1 for r in onboarding_rows if r["completado"])
    onb_pct = round((onb_done / len(onboarding_rows)) * 100.0, 1) if onboarding_rows else 0.0

    movimientos = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id::text, tipo_movimiento, fecha_efectiva::text, valor_anterior,
                       valor_nuevo, puesto_nuevo_id, motivo, creado_en::text
                FROM personal_movimientos
                WHERE relacion_laboral_id = CAST(:rid AS UUID)
                ORDER BY fecha_efectiva DESC, creado_en DESC
                LIMIT 50
                """
            ),
            {"rid": rid},
        )
    ]

    incidencias = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id::text, tipo_evento, fecha_inicio::text, fecha_fin::text,
                       dias_afectados::float, folio_referencia, articulo_lft_o_reglamento,
                       motivo_detalle, testigos, estatus, creado_en::text
                FROM personal_incidencias_actas
                WHERE relacion_laboral_id = CAST(:rid AS UUID)
                ORDER BY fecha_inicio DESC, creado_en DESC
                LIMIT 50
                """
            ),
            {"rid": rid},
        )
    ]

    proceso_baja = (
        await db.execute(
            text(
                """
                SELECT id::text, causa_baja, fecha_baja_efectiva::text, estatus_proceso,
                       entrega_herramienta_epp, entrega_gafete_qr, no_adeudo_almacen_villas,
                       baja_imss_o_cierre_circuito, entrevista_salida_realizada,
                       firma_carta_renuncia_o_convenio, monto_finiquito_mxn::float,
                       motivo_salida_entrevista, observaciones, cerrado_en::text
                FROM personal_procesos_baja
                WHERE relacion_laboral_id = CAST(:rid AS UUID)
                """
            ),
            {"rid": rid},
        )
    ).mappings().first()

    dias_vac_tomados = sum(
        i["dias_afectados"] for i in incidencias if i["tipo_evento"] == "VACACIONES" and i["estatus"] != "CANCELADA"
    )
    anios = max(float(trab["dias_antiguedad"]) / 365.0, 0.01)
    derecho_vac = 12 if anios <= 1 else (14 if anios <= 2 else (16 if anios <= 3 else (18 if anios <= 4 else 20)))

    return {
        "trabajador": dict(trab),
        "onboarding": {
            "avance_pct": onb_pct,
            "completadas": onb_done,
            "total": len(onboarding_rows),
            "etapas": onboarding_rows,
        },
        "vacaciones_resumen": {
            "derecho_anual_lft": derecho_vac,
            "dias_tomados": round(dias_vac_tomados, 2),
            "saldo_estimado": round(max(derecho_vac - dias_vac_tomados, 0.0), 2),
        },
        "movimientos": movimientos,
        "incidencias_actas": incidencias,
        "proceso_baja": dict(proceso_baja) if proceso_baja else None,
    }


@router.put("/{relacion_id}/onboarding")
async def actualizar_etapa_onboarding(
    relacion_id: str,
    data: OnboardingUpdateIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rid = _uuid(relacion_id, "relacion_id")
    row = (
        await db.execute(
            text(
                """
                INSERT INTO personal_onboarding_checklist (
                    relacion_laboral_id, etapa_codigo, completado, fecha_completado,
                    observaciones, actualizado_por_usuario_id, actualizado_en
                ) VALUES (
                    CAST(:rid AS UUID), :cod, :comp,
                    CASE WHEN :comp THEN NOW() ELSE NULL END,
                    :obs, CAST(:uid AS UUID), NOW()
                )
                ON CONFLICT (relacion_laboral_id, etapa_codigo) DO UPDATE SET
                    completado = EXCLUDED.completado,
                    fecha_completado = CASE WHEN EXCLUDED.completado THEN NOW() ELSE NULL END,
                    observaciones = COALESCE(EXCLUDED.observaciones, personal_onboarding_checklist.observaciones),
                    actualizado_por_usuario_id = CAST(:uid AS UUID),
                    actualizado_en = NOW()
                RETURNING id::text, etapa_codigo, completado, fecha_completado::text, observaciones
                """
            ),
            {
                "rid": rid,
                "cod": data.etapa_codigo,
                "comp": data.completado,
                "obs": data.observaciones,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_ciclo_vida", accion="ACTUALIZAR_ONBOARDING_PERSONAL",
        tipo_entidad="personal_onboarding_checklist", id_entidad=updated["id"], datos_despues=updated,
    )
    await db.commit()
    return updated


@router.post("/{relacion_id}/movimientos", status_code=status.HTTP_201_CREATED)
async def registrar_movimiento_personal(
    relacion_id: str,
    data: MovimientoPersonalIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    rid = _uuid(relacion_id, "relacion_id")
    rel = (
        await db.execute(
            text("SELECT id, empresa_id, puesto_nominal_id FROM relaciones_laborales WHERE id = CAST(:rid AS UUID)"),
            {"rid": rid},
        )
    ).mappings().first()
    if not rel:
        raise HTTPException(status_code=404, detail="Relación laboral no encontrada.")

    if data.puesto_nuevo_id:
        await db.execute(
            text("UPDATE relaciones_laborales SET puesto_nominal_id = :pnid WHERE id = CAST(:rid AS UUID)"),
            {"pnid": data.puesto_nuevo_id, "rid": rid},
        )

    row = (
        await db.execute(
            text(
                """
                INSERT INTO personal_movimientos (
                    relacion_laboral_id, tipo_movimiento, fecha_efectiva, valor_anterior,
                    valor_nuevo, puesto_nuevo_id, motivo, registrado_por_usuario_id
                ) VALUES (
                    CAST(:rid AS UUID), :tipo, :fef, :vant, :vnvo, :pnid, :mot, CAST(:uid AS UUID)
                )
                RETURNING id::text, tipo_movimiento, fecha_efectiva::text, valor_anterior,
                          valor_nuevo, puesto_nuevo_id, motivo
                """
            ),
            {
                "rid": rid,
                "tipo": data.tipo_movimiento,
                "fef": data.fecha_efectiva,
                "vant": data.valor_anterior,
                "vnvo": data.valor_nuevo.strip(),
                "pnid": data.puesto_nuevo_id,
                "mot": data.motivo.strip(),
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_ciclo_vida", accion="REGISTRAR_MOVIMIENTO_PERSONAL",
        tipo_entidad="personal_movimientos", id_entidad=created["id"],
        empresa_id=rel["empresa_id"], datos_despues=created,
    )
    await db.commit()
    return created


@router.post("/{relacion_id}/incidencias", status_code=status.HTTP_201_CREATED)
async def registrar_incidencia_o_acta(
    relacion_id: str,
    data: IncidenciaActaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rid = _uuid(relacion_id, "relacion_id")
    rel = (
        await db.execute(
            text("SELECT id, empresa_id FROM relaciones_laborales WHERE id = CAST(:rid AS UUID)"),
            {"rid": rid},
        )
    ).mappings().first()
    if not rel:
        raise HTTPException(status_code=404, detail="Relación laboral no encontrada.")

    row = (
        await db.execute(
            text(
                """
                INSERT INTO personal_incidencias_actas (
                    relacion_laboral_id, tipo_evento, fecha_inicio, fecha_fin, dias_afectados,
                    folio_referencia, articulo_lft_o_reglamento, motivo_detalle, testigos,
                    estatus, registrado_por_usuario_id
                ) VALUES (
                    CAST(:rid AS UUID), :tipo, :fini, :ffin, :dias,
                    :folio, :art, :mot, :test, 'APLICADA', CAST(:uid AS UUID)
                )
                RETURNING id::text, tipo_evento, fecha_inicio::text, fecha_fin::text,
                          dias_afectados::float, folio_referencia, articulo_lft_o_reglamento,
                          motivo_detalle, testigos, estatus
                """
            ),
            {
                "rid": rid,
                "tipo": data.tipo_evento,
                "fini": data.fecha_inicio,
                "ffin": data.fecha_fin,
                "dias": data.dias_afectados,
                "folio": data.folio_referencia,
                "art": data.articulo_lft_o_reglamento,
                "mot": data.motivo_detalle.strip(),
                "test": data.testigos,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()

    if data.actualizar_estatus_trabajador:
        if data.tipo_evento == "INCAPACIDAD_IMSS":
            await db.execute(
                text("UPDATE relaciones_laborales SET estatus = 'INCAPACIDAD' WHERE id = CAST(:rid AS UUID)"),
                {"rid": rid},
            )
        elif data.tipo_evento == "SUSPENSION_DISCIPLINARIA":
            await db.execute(
                text("UPDATE relaciones_laborales SET estatus = 'SUSPENDIDO' WHERE id = CAST(:rid AS UUID)"),
                {"rid": rid},
            )

    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_ciclo_vida", accion=f"REGISTRAR_{data.tipo_evento}",
        tipo_entidad="personal_incidencias_actas", id_entidad=created["id"],
        empresa_id=rel["empresa_id"], datos_despues=created,
    )
    await db.commit()
    return created


@router.get("/incidencias/{incidencia_id}/pdf")
async def descargar_pdf_incidencia_acta(
    incidencia_id: str,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    iid = _uuid(incidencia_id, "incidencia_id")
    row = (
        await db.execute(
            text(
                """
                SELECT i.*, rl.numero_empleado, e.razon_social,
                       TRIM(p.nombre || ' ' || p.apellido_paterno || ' ' || COALESCE(p.apellido_materno, '')) AS nombre_completo,
                       p.curp, pu.titulo AS puesto
                FROM personal_incidencias_actas i
                JOIN relaciones_laborales rl ON rl.id = i.relacion_laboral_id
                JOIN personas p ON p.id = rl.persona_id
                JOIN empresas e ON e.id = rl.empresa_id
                JOIN puestos pu ON pu.id = rl.puesto_nominal_id
                WHERE i.id = CAST(:iid AS UUID)
                """
            ),
            {"iid": iid},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Incidencia o acta no encontrada.")

    titulo = "ACTA ADMINISTRATIVA LABORAL" if row["tipo_evento"] in ("ACTA_ADMINISTRATIVA", "SUSPENSION_DISCIPLINARIA") else f"CONSTANCIA DE {row['tipo_evento']}"
    lines = [
        f"{titulo} — {row['razon_social']}",
        f"No. Empleado: {row['numero_empleado']} | Trabajador: {row['nombre_completo']}",
        f"CURP: {row['curp']} | Puesto: {row['puesto']}",
        f"Fecha Inicio: {row['fecha_inicio']} | Fecha Fin: {row['fecha_fin'] or row['fecha_inicio']} | Días: {row['dias_afectados']}",
        f"Folio / Referencia: {row['folio_referencia'] or 'N/A'}",
        f"Fundamento LFT / Reglamento: {row['articulo_lft_o_reglamento'] or 'Reglamento Interior de Trabajo'}",
        "",
        "DESCRIPCIÓN DE HECHOS / MOTIVO:",
        row["motivo_detalle"],
        "",
        f"Testigos: {row['testigos'] or 'No especificados'}",
        "",
        "Firmas: _______________________   _______________________   _______________________",
        "              Trabajador                    Recursos Humanos                 Testigo",
    ]
    pdf_bytes = build_pdf_bytes(titulo, "\n".join(lines))
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{row["tipo_evento"]}_{row["numero_empleado"]}.pdf"'},
    )


@router.post("/{relacion_id}/baja")
async def guardar_proceso_baja(
    relacion_id: str,
    data: ProcesoBajaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    rid = _uuid(relacion_id, "relacion_id")
    rel = (
        await db.execute(
            text("SELECT id, empresa_id FROM relaciones_laborales WHERE id = CAST(:rid AS UUID)"),
            {"rid": rid},
        )
    ).mappings().first()
    if not rel:
        raise HTTPException(status_code=404, detail="Relación laboral no encontrada.")

    todos_ok = all([
        data.entrega_herramienta_epp,
        data.entrega_gafete_qr,
        data.no_adeudo_almacen_villas,
        data.baja_imss_o_cierre_circuito,
        data.entrevista_salida_realizada,
        data.firma_carta_renuncia_o_convenio,
    ])
    est_proc = "LIBERADA" if todos_ok else "EN_PROCESO"

    row = (
        await db.execute(
            text(
                """
                INSERT INTO personal_procesos_baja (
                    relacion_laboral_id, causa_baja, fecha_baja_efectiva, estatus_proceso,
                    entrega_herramienta_epp, entrega_gafete_qr, no_adeudo_almacen_villas,
                    baja_imss_o_cierre_circuito, entrevista_salida_realizada,
                    firma_carta_renuncia_o_convenio, monto_finiquito_mxn,
                    motivo_salida_entrevista, observaciones, actualizado_en
                ) VALUES (
                    CAST(:rid AS UUID), :causa, :fbaja, :estp,
                    :epp, :qr, :noad, :imss, :entr, :firma, :monto, :msal, :obs, NOW()
                )
                ON CONFLICT (relacion_laboral_id) DO UPDATE SET
                    causa_baja = EXCLUDED.causa_baja,
                    fecha_baja_efectiva = EXCLUDED.fecha_baja_efectiva,
                    estatus_proceso = CASE
                        WHEN personal_procesos_baja.estatus_proceso = 'CERRADA' THEN 'CERRADA'
                        ELSE EXCLUDED.estatus_proceso
                    END,
                    entrega_herramienta_epp = EXCLUDED.entrega_herramienta_epp,
                    entrega_gafete_qr = EXCLUDED.entrega_gafete_qr,
                    no_adeudo_almacen_villas = EXCLUDED.no_adeudo_almacen_villas,
                    baja_imss_o_cierre_circuito = EXCLUDED.baja_imss_o_cierre_circuito,
                    entrevista_salida_realizada = EXCLUDED.entrevista_salida_realizada,
                    firma_carta_renuncia_o_convenio = EXCLUDED.firma_carta_renuncia_o_convenio,
                    monto_finiquito_mxn = COALESCE(EXCLUDED.monto_finiquito_mxn, personal_procesos_baja.monto_finiquito_mxn),
                    motivo_salida_entrevista = COALESCE(EXCLUDED.motivo_salida_entrevista, personal_procesos_baja.motivo_salida_entrevista),
                    observaciones = COALESCE(EXCLUDED.observaciones, personal_procesos_baja.observaciones),
                    actualizado_en = NOW()
                RETURNING id::text, causa_baja, fecha_baja_efectiva::text, estatus_proceso,
                          entrega_herramienta_epp, entrega_gafete_qr, no_adeudo_almacen_villas,
                          baja_imss_o_cierre_circuito, entrevista_salida_realizada,
                          firma_carta_renuncia_o_convenio, monto_finiquito_mxn::float
                """
            ),
            {
                "rid": rid,
                "causa": data.causa_baja,
                "fbaja": data.fecha_baja_efectiva,
                "estp": est_proc,
                "epp": data.entrega_herramienta_epp,
                "qr": data.entrega_gafete_qr,
                "noad": data.no_adeudo_almacen_villas,
                "imss": data.baja_imss_o_cierre_circuito,
                "entr": data.entrevista_salida_realizada,
                "firma": data.firma_carta_renuncia_o_convenio,
                "monto": data.monto_finiquito_mxn,
                "msal": data.motivo_salida_entrevista,
                "obs": data.observaciones,
            },
        )
    ).mappings().first()
    saved = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_ciclo_vida", accion="GUARDAR_PROCESO_BAJA",
        tipo_entidad="personal_procesos_baja", id_entidad=saved["id"],
        empresa_id=rel["empresa_id"], datos_despues=saved,
    )
    await db.commit()
    return saved


@router.post("/{relacion_id}/baja/ejecutar")
async def ejecutar_baja_formal(
    relacion_id: str,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    rid = _uuid(relacion_id, "relacion_id")
    proc = (
        await db.execute(
            text("SELECT * FROM personal_procesos_baja WHERE relacion_laboral_id = CAST(:rid AS UUID)"),
            {"rid": rid},
        )
    ).mappings().first()
    if not proc:
        raise HTTPException(
            status_code=422,
            detail="Primero guarda el procedimiento de baja y liberación antes de ejecutar la baja definitiva.",
        )

    rel = (
        await db.execute(
            text(
                """
                UPDATE relaciones_laborales
                   SET estatus = 'BAJA',
                       fecha_baja = :fbaja
                 WHERE id = CAST(:rid AS UUID)
                RETURNING id::text AS relacion_id, numero_empleado, estatus, fecha_baja::text, empresa_id
                """
            ),
            {"rid": rid, "fbaja": proc["fecha_baja_efectiva"]},
        )
    ).mappings().first()
    if not rel:
        raise HTTPException(status_code=404, detail="Relación laboral no encontrada.")

    await db.execute(
        text(
            """
            UPDATE personal_procesos_baja
               SET estatus_proceso = 'CERRADA',
                   ejecutado_por_usuario_id = CAST(:uid AS UUID),
                   cerrado_en = NOW(),
                   actualizado_en = NOW()
             WHERE relacion_laboral_id = CAST(:rid AS UUID)
            """
        ),
        {"rid": rid, "uid": actor.usuario_id},
    )

    out = {
        "relacion_laboral_id": rid,
        "numero_empleado": rel["numero_empleado"],
        "estatus": "BAJA",
        "fecha_baja": rel["fecha_baja"],
        "causa_baja": proc["causa_baja"],
        "estatus_proceso": "CERRADA",
    }
    await registrar_auditoria(
        db, actor, modulo="rh_ciclo_vida", accion="EJECUTAR_BAJA_FORMAL",
        tipo_entidad="relaciones_laborales", id_entidad=rid,
        empresa_id=rel["empresa_id"], datos_despues=out,
    )
    await db.commit()
    return out


@router.get("/{relacion_id}/baja/constancia-pdf")
async def descargar_constancia_baja_no_adeudo(
    relacion_id: str,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rid = _uuid(relacion_id, "relacion_id")
    row = (
        await db.execute(
            text(
                """
                SELECT b.*, rl.numero_empleado, rl.fecha_ingreso::text, rl.circuito_pago,
                       e.razon_social, pu.titulo AS puesto,
                       TRIM(p.nombre || ' ' || p.apellido_paterno || ' ' || COALESCE(p.apellido_materno, '')) AS nombre_completo,
                       p.curp
                FROM personal_procesos_baja b
                JOIN relaciones_laborales rl ON rl.id = b.relacion_laboral_id
                JOIN personas p ON p.id = rl.persona_id
                JOIN empresas e ON e.id = rl.empresa_id
                JOIN puestos pu ON pu.id = rl.puesto_nominal_id
                WHERE b.relacion_laboral_id = CAST(:rid AS UUID)
                """
            ),
            {"rid": rid},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="No existe proceso de baja registrado para este trabajador.")

    chk = lambda v: "[X] LIBERADO" if v else "[ ] PENDIENTE"
    lines = [
        f"CARTA DE NO ADEUDO Y CONSTANCIA DE BAJA — {row['razon_social']}",
        f"No. Empleado: {row['numero_empleado']} | Trabajador: {row['nombre_completo']}",
        f"CURP: {row['curp']} | Puesto: {row['puesto']} | Circuito: {row['circuito_pago']}",
        f"Fecha Ingreso: {row['fecha_ingreso']} | Fecha Baja Efectiva: {row['fecha_baja_efectiva']}",
        f"Causa de Baja: {row['causa_baja']} | Estatus Proceso: {row['estatus_proceso']}",
        "",
        "CHECKLIST DE LIBERACION Y NO ADEUDO:",
        f"  {chk(row['entrega_herramienta_epp'])} Entrega de Herramienta, Tijeras y EPP",
        f"  {chk(row['entrega_gafete_qr'])} Entrega de Gafete QR de Asistencia",
        f"  {chk(row['no_adeudo_almacen_villas'])} Liberacion de Almacen, Comedor y Villas",
        f"  {chk(row['baja_imss_o_cierre_circuito'])} Baja IMSS (IDSE/Merqry) o Cierre Circuito Especial",
        f"  {chk(row['entrevista_salida_realizada'])} Entrevista de Salida Realizada",
        f"  {chk(row['firma_carta_renuncia_o_convenio'])} Firma de Carta Renuncia / Convenio de Terminacion",
        "",
        f"Monto Finiquito LFT Vinculado: ${float(row['monto_finiquito_mxn'] or 0):,.2f} MXN",
        f"Motivo Entrevista Salida: {row['motivo_salida_entrevista'] or 'N/A'}",
        f"Observaciones: {row['observaciones'] or 'Sin adeudos pendientes'}",
        "",
        "Firmas: _______________________   _______________________   _______________________",
        "              Trabajador                    Recursos Humanos           Almacen / Operaciones",
    ]
    pdf_bytes = build_pdf_bytes(f"Constancia Baja {row['numero_empleado']}", "\n".join(lines))
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="Constancia_Baja_NoAdeudo_{row["numero_empleado"]}.pdf"'},
    )
