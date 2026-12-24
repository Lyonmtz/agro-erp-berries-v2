"""
Router FastAPI Fase 5:
  - Endpoints publicos sin JWT (/api/v1/public/rh/*) con rate-limit y sanitizacion de ?origen=
  - Endpoints protegidos con JWT (/api/v1/rh/*) para puestos, baterias P1-A3,
    pipeline de solicitudes, metricas por canal, expedientes digitales,
    motor de plantillas legales editables/versionadas, generacion DOCX/PDF y contratacion.
"""

from datetime import date
from decimal import Decimal
import json
import mimetypes
from pathlib import Path
import re
from typing import Any, Dict, List, Optional
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, Response, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.database import get_db
from app.core.doc_crypto import decrypt_doc_bytes, encrypt_doc_bytes
from app.core.security import AuthenticatedActor, require_permission
from app.modules.rh_reclutamiento.doc_engine import (
    SUPPORTED_MARKERS,
    build_docx_bytes,
    build_pdf_bytes,
    check_public_rate_limit,
    compute_snapshot_sha256,
    extract_markers,
    render_template_text,
    sanitize_canal_origen,
)

public_router = APIRouter(
    prefix="/api/v1/public/rh",
    tags=["Reclutamiento Público QR (Fase 5)"],
)

rh_router = APIRouter(
    prefix="/api/v1/rh",
    tags=["RH, Baterías P1–A3 y Plantillas Documentales (Fase 5)"],
)

AREAS_PATTERN = "^(PRODUCCION|COSECHA|MANTENIMIENTO|ADMINISTRATIVO)$"
ESQUEMAS_PATTERN = "^(JORNAL|DESTAJO|SUELDO_FIJO|ESPECIAL_EFECTIVO)$"
ESTADOS_SOLICITUD_PATTERN = "^(NUEVO|EN_SELECCION|PRUEBAS_APROBADAS|DOCUMENTACION|CONTRATADO|DESCARTADO)$"
CURP_REGEX = re.compile(r"^[A-Z]{4}\d{6}[HM][A-Z]{5}[0-9A-Z]\d$")

DEFAULT_CHECKLIST_DOCS = [
    ("INE", True),
    ("CURP", True),
    ("CSF_RFC", True),
    ("NSS_IMSS", True),
    ("COMPROBANTE_DOMICILIO", True),
    ("ACTA_NACIMIENTO", True),
    ("CERTIFICADO_MEDICO", True),
    ("LICENCIA_CONDUCIR", False),
]


# ============================================================================
# SCHEMAS Pydantic
# ============================================================================


class PublicSolicitudIn(BaseModel):
    nombre: Optional[str] = Field(None, min_length=2, max_length=80)
    apellido_paterno: Optional[str] = Field(None, min_length=2, max_length=60)
    apellido_materno: Optional[str] = Field(None, max_length=60)
    nombre_completo: Optional[str] = Field(None, min_length=3, max_length=180)
    telefono: Optional[str] = Field(None, min_length=7, max_length=30)
    telefono_whatsapp: Optional[str] = Field(None, min_length=7, max_length=30)
    email: Optional[str] = Field(None, max_length=120)
    curp: str = Field(..., min_length=18, max_length=18, description="CURP mexicana obligatoria de 18 caracteres")
    rfc: Optional[str] = Field(None, max_length=13)
    nss: Optional[str] = Field(None, max_length=15)
    domicilio: Optional[str] = None
    municipio: Optional[str] = Field(None, max_length=100)
    localidad: Optional[str] = Field(None, max_length=120)
    edad: Optional[int] = Field(None, ge=16, le=85)
    escolaridad: Optional[str] = Field(None, max_length=40)
    requiere_transporte: bool = False
    requiere_villas: bool = False
    experiencia_berries: Optional[str] = None
    disponibilidad: Optional[str] = Field(None, max_length=80)
    perfil_evaluacion_json: Dict[str, Any] = Field(default_factory=dict)
    empresa_preferida: str = Field("AMBAS", pattern="^(NFA|BIO|AMBAS)$")
    area_interes: str = Field(..., pattern=AREAS_PATTERN)
    puesto_id: int
    canal_origen: Optional[str] = Field(None, max_length=80)
    observaciones: Optional[str] = None


class BateriaPruebaIn(BaseModel):
    codigo: str = Field(..., min_length=2, max_length=10)
    area_funcional: str = Field(..., pattern=AREAS_PATTERN)
    nombre: str = Field(..., min_length=3, max_length=140)
    ponderacion_maxima: float = Field(..., gt=0, le=100)
    puntaje_minimo_aprobatorio: float = Field(..., ge=0, le=100)
    obligatorio: bool = True
    puntaje_global_minimo_area: float = Field(80.0, gt=0, le=100)
    criterios_evaluacion: str = Field(..., min_length=5)
    orden: int = Field(1, ge=1, le=20)


class PuestoPerfilIn(BaseModel):
    codigo: str = Field(..., min_length=3, max_length=40)
    nombre: str = Field(..., min_length=3, max_length=140)
    area_funcional: str = Field(..., pattern=AREAS_PATTERN)
    empresa_aplicable: str = Field("AMBAS", pattern="^(NFA|BIO|AMBAS)$")
    esquema_pago_base: str = Field("JORNAL", pattern=ESQUEMAS_PATTERN)
    responsabilidades: str = Field(..., min_length=5)
    requisitos: str = Field(..., min_length=5)
    vacante_publica_activa: bool = True


class EvaluacionItemIn(BaseModel):
    prueba_codigo: str = Field(..., min_length=2, max_length=10)
    calificacion: float = Field(..., ge=0, le=100)
    observaciones: Optional[str] = None


class RegistrarEvaluacionesIn(BaseModel):
    evaluaciones: List[EvaluacionItemIn] = Field(..., min_length=1)


class ActualizarEstadoSolicitudIn(BaseModel):
    nuevo_estado: str = Field(..., pattern=ESTADOS_SOLICITUD_PATTERN)
    observaciones: Optional[str] = None


class ActualizarDocumentoExpedienteIn(BaseModel):
    tipo_documento: str = Field(
        ...,
        pattern="^(INE|CURP|CSF_RFC|NSS_IMSS|COMPROBANTE_DOMICILIO|ACTA_NACIMIENTO|CERTIFICADO_MEDICO|LICENCIA_CONDUCIR)$",
    )
    estatus: str = Field(..., pattern="^(PENDIENTE|RECIBIDO|VALIDADO|NO_APLICA)$")
    ruta_archivo: Optional[str] = None
    observaciones: Optional[str] = None
    obligatorio_segun_esquema: Optional[bool] = None


class CrearPlantillaIn(BaseModel):
    codigo_plantilla: str = Field(..., min_length=3, max_length=40)
    nombre: str = Field(..., min_length=3, max_length=160)
    categoria: str = Field(
        ...,
        pattern="^(CONTRATO|ADENDUM|CARTA_COMPROMISO|RESPONSIVA|CONVENIO|PRIVACIDAD|CONDICIONES|ADMINISTRACION|ACTA_ADMINISTRATIVA|BAJA_FINIQUITO|REQUISICION)$",
    )
    empresa_aplicable: str = Field("AMBAS", pattern="^(NFA|BIO|AMBAS)$")
    esquema_aplicable: str = Field("TODOS", max_length=80)
    contenido_texto: str = Field(..., min_length=10)
    archivo_docx_base_ruta: Optional[str] = None
    vigente_desde: date = Field(default_factory=date.today)
    motivo_cambio: str = Field(..., min_length=4)


class NuevaVersionPlantillaIn(BaseModel):
    nombre: Optional[str] = Field(None, min_length=3, max_length=160)
    contenido_texto: str = Field(..., min_length=10)
    empresa_aplicable: Optional[str] = Field(None, pattern="^(NFA|BIO|AMBAS)$")
    esquema_aplicable: Optional[str] = Field(None, max_length=80)
    archivo_docx_base_ruta: Optional[str] = None
    vigente_desde: date = Field(default_factory=date.today)
    motivo_cambio: str = Field(..., min_length=4)


class VistaPreviaPlantillaIn(BaseModel):
    variables: Dict[str, Any] = Field(default_factory=dict)


class GenerarDocumentosIn(BaseModel):
    codigos_plantilla: List[str] = Field(..., min_length=1)
    empresa_clave: str = Field("NFA", pattern="^(NFA|BIO)$")
    modulo_asignado: str = Field("Módulo 1.1", max_length=80)
    esquema_pago: str = Field("JORNAL", pattern=ESQUEMAS_PATTERN)
    salario_o_tarifa: str = Field("$330.00 MXN diarios", max_length=100)
    fecha_inicio: date = Field(default_factory=date.today)
    fecha_fin: Optional[date] = None
    equipo_entregado: Optional[str] = "Botas de hule, guantes, gafete QR, mandil inocuidad"
    formato_descarga: str = Field("DOCX", pattern="^(DOCX|PDF|TXT)$")


class ContratarCandidatoIn(BaseModel):
    empresa_clave: str = Field("NFA", pattern="^(NFA|BIO)$")
    unidad_operativa_clave: Optional[str] = None
    numero_empleado: str = Field(..., min_length=3, max_length=30)
    esquema_pago: str = Field("JORNAL", pattern=ESQUEMAS_PATTERN)
    fecha_ingreso: date = Field(default_factory=date.today)
    curp: Optional[str] = Field(None, min_length=18, max_length=18)
    reingreso_express: bool = False


def _uuid(raw: str, label: str) -> str:
    try:
        return str(uuid.UUID(raw))
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=404, detail=f"{label} inválido o no encontrado.") from exc


async def _evaluar_cumplimiento_bateria(db: AsyncSession, solicitud_id: str, area_interes: str) -> Dict[str, Any]:
    pruebas = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    b.id AS prueba_id, b.codigo, b.nombre,
                    b.ponderacion_maxima::float AS ponderacion_maxima,
                    b.puntaje_minimo_aprobatorio::float AS puntaje_minimo_aprobatorio,
                    b.obligatorio,
                    b.puntaje_global_minimo_area::float AS puntaje_global_minimo_area,
                    b.criterios_evaluacion,
                    e.calificacion::float AS calificacion,
                    COALESCE(e.resultado, 'PENDIENTE') AS resultado,
                    e.observaciones, e.fecha_evaluacion::text
                FROM baterias_pruebas_area b
                LEFT JOIN evaluaciones_candidatos e
                  ON e.prueba_id = b.id AND e.solicitud_id = CAST(:sid AS UUID)
                WHERE b.area_funcional = :area AND b.activo = TRUE
                ORDER BY b.orden
                """
            ),
            {"sid": solicitud_id, "area": area_interes},
        )
    ]

    min_global = pruebas[0]["puntaje_global_minimo_area"] if pruebas else 80.0
    puntaje_total = sum((p["calificacion"] or 0.0) for p in pruebas)
    obligatorias_faltantes = [
        p["codigo"] for p in pruebas if p["obligatorio"] and p["resultado"] != "APTO"
    ]
    aprobado = (len(obligatorias_faltantes) == 0) and (puntaje_total >= min_global)

    return {
        "area_funcional": area_interes,
        "puntaje_total": round(puntaje_total, 2),
        "puntaje_global_minimo_area": min_global,
        "obligatorias_faltantes_o_reprobadas": obligatorias_faltantes,
        "bateria_aprobada": aprobado,
        "pruebas": pruebas,
    }


# ============================================================================
# 1. ENDPOINTS PUBLICOS (SIN JWT, CON RATE-LIMIT Y SANITIZACION ?origen=)
# ============================================================================


@public_router.get("/vacantes")
async def listar_vacantes_publicas(
    request: Request,
    area_funcional: Optional[str] = Query(None),
    empresa_aplicable: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    client_ip = request.client.host if request.client else "unknown"
    if not check_public_rate_limit(f"vacantes:{client_ip}", max_requests=60, window_seconds=60):
        raise HTTPException(status_code=429, detail="Demasiadas solicitudes; intente en un minuto.")

    clauses = ["activo = TRUE", "vacante_publica_activa = TRUE"]
    params: Dict[str, Any] = {}
    if area_funcional:
        clauses.append("area_funcional = :area")
        params["area"] = area_funcional.strip().upper()
    if empresa_aplicable:
        clauses.append("(empresa_aplicable = :emp OR empresa_aplicable = 'AMBAS')")
        params["emp"] = empresa_aplicable.strip().upper()

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT id, codigo, nombre, area_funcional, empresa_aplicable,
                       esquema_pago_base, responsabilidades, requisitos
                FROM puestos_perfiles
                WHERE {' AND '.join(clauses)}
                ORDER BY area_funcional, id
                """
            ),
            params,
        )
    ]
    return {"count": len(rows), "vacantes": rows}


@public_router.post("/solicitud-empleo", status_code=status.HTTP_201_CREATED)
async def crear_solicitud_empleo_publica(
    request: Request,
    data: PublicSolicitudIn,
    origen: Optional[str] = Query(None, description="Canal QR (?origen=LONA_ACTOPAN, FACEBOOK_ADS, etc.)"),
    db: AsyncSession = Depends(get_db),
):
    client_ip = request.client.host if request.client else "unknown"
    if not check_public_rate_limit(f"postular:{client_ip}", max_requests=25, window_seconds=60):
        raise HTTPException(status_code=429, detail="Límite de envíos alcanzado; intente más tarde.")

    puesto = (
        await db.execute(
            text(
                "SELECT id, codigo, nombre, area_funcional, esquema_pago_base "
                "FROM puestos_perfiles WHERE id = :pid AND activo = TRUE"
            ),
            {"pid": data.puesto_id},
        )
    ).mappings().first()
    if not puesto:
        raise HTTPException(status_code=404, detail="Puesto vacante no encontrado o inactivo.")

    tel_final = (data.telefono_whatsapp or data.telefono or "").strip()
    if len(tel_final) < 7:
        raise HTTPException(status_code=422, detail="Debe proporcionar telefono o telefono_whatsapp (mínimo 7 dígitos).")
    loc_final = (data.localidad or data.municipio or "").strip() or None

    curp_norm = re.sub(r"\s+", "", data.curp or "").upper()
    if not CURP_REGEX.match(curp_norm):
        raise HTTPException(
            status_code=422,
            detail="CURP inválida. Debe tener exactamente 18 caracteres con formato oficial mexicano (ej. PELJ950510HHGRZN01).",
        )

    canal = sanitize_canal_origen(data.canal_origen or origen)

    # Normalizar nombre y apellidos separados (evita apellidos invertidos o incompletos)
    def _norm_txt(val: Optional[str]) -> str:
        return " ".join((val or "").strip().split()).upper()

    if data.nombre and data.apellido_paterno:
        nom_s = _norm_txt(data.nombre)
        ap_pat_s = _norm_txt(data.apellido_paterno)
        ap_mat_s = _norm_txt(data.apellido_materno)
        nombre_final = " ".join(p for p in [nom_s, ap_pat_s, ap_mat_s] if p)
        data.perfil_evaluacion_json = {
            **(data.perfil_evaluacion_json or {}),
            "nombre": nom_s,
            "apellido_paterno": ap_pat_s,
            "apellido_materno": ap_mat_s or None,
        }
    elif data.nombre_completo:
        nombre_final = " ".join(data.nombre_completo.strip().split())
    else:
        raise HTTPException(
            status_code=422,
            detail="Debes proporcionar Nombre(s) y Apellido paterno (o nombre_completo).",
        )
    data.nombre_completo = nombre_final

    # 1) Si ya tiene una solicitud ABIERTA en el periodo actual -> actualizar datos sin duplicar
    activa = (
        await db.execute(
            text(
                """
                SELECT id::text, folio, estado, es_reingreso, alerta_reingreso
                FROM solicitudes_empleo
                WHERE UPPER(curp) = :curp
                  AND estado IN ('NUEVO', 'EN_SELECCION', 'PRUEBAS_APROBADAS', 'DOCUMENTACION')
                ORDER BY creado_en DESC
                LIMIT 1
                """
            ),
            {"curp": curp_norm},
        )
    ).mappings().first()

    if activa:
        updated_row = (
            await db.execute(
                text(
                    """
                    UPDATE solicitudes_empleo
                       SET empresa_preferida = :emp,
                           nombre_completo = :nom,
                           telefono = :tel,
                           telefono_whatsapp = :tel,
                           email = COALESCE(:email, email),
                           rfc = COALESCE(:rfc, rfc),
                           nss = COALESCE(:nss, nss),
                           domicilio = COALESCE(:dom, domicilio),
                           municipio = COALESCE(:mun, municipio),
                           localidad = COALESCE(:loc, localidad),
                           edad = COALESCE(:edad, edad),
                           escolaridad = COALESCE(:esc, escolaridad),
                           requiere_transporte = :rtrans,
                           requiere_villas = :rvil,
                           experiencia_berries = COALESCE(:exp, experiencia_berries),
                           disponibilidad = COALESCE(:disp, disponibilidad),
                           perfil_evaluacion_json = CASE
                               WHEN CAST(:pjson AS JSONB) = '{}'::jsonb THEN perfil_evaluacion_json
                               ELSE perfil_evaluacion_json || CAST(:pjson AS JSONB)
                           END,
                           area_interes = :area,
                           puesto_id = :pid,
                           esquema_pago_propuesto = :esq,
                           observaciones = COALESCE(:obs, observaciones),
                           actualizado_en = NOW()
                     WHERE id = CAST(:sid AS UUID)
                    RETURNING
                        id::text, folio, empresa_preferida, nombre_completo, telefono, telefono_whatsapp,
                        curp, localidad, edad, escolaridad, requiere_transporte, requiere_villas,
                        experiencia_berries, disponibilidad, perfil_evaluacion_json,
                        area_interes, puesto_id, canal_origen, esquema_pago_propuesto,
                        estado, es_reingreso, alerta_reingreso, periodo_clave, creado_en::text
                    """
                ),
                {
                    "sid": activa["id"],
                    "emp": data.empresa_preferida,
                    "nom": data.nombre_completo.strip(),
                    "tel": tel_final,
                    "email": data.email.strip() if data.email else None,
                    "rfc": data.rfc.strip().upper() if data.rfc else None,
                    "nss": data.nss.strip() if data.nss else None,
                    "dom": data.domicilio.strip() if data.domicilio else None,
                    "mun": data.municipio.strip() if data.municipio else loc_final,
                    "loc": loc_final,
                    "edad": data.edad,
                    "esc": data.escolaridad,
                    "rtrans": data.requiere_transporte,
                    "rvil": data.requiere_villas,
                    "exp": data.experiencia_berries.strip() if data.experiencia_berries else None,
                    "disp": data.disponibilidad.strip() if data.disponibilidad else None,
                    "pjson": json.dumps(data.perfil_evaluacion_json, ensure_ascii=False),
                    "area": puesto["area_funcional"],
                    "pid": puesto["id"],
                    "esq": puesto["esquema_pago_base"],
                    "obs": data.observaciones,
                },
            )
        ).mappings().first()
        await db.commit()
        upd = dict(updated_row)
        return {
            **upd,
            "puesto_nombre": puesto["nombre"],
            "accion_curp": "ACTUALIZADA_SOLICITUD_ACTIVA",
            "mensaje": (
                f"Ya contabas con una solicitud activa ({upd['folio']}). "
                "Actualizamos tus datos de contacto y puesto sin duplicar tu registro."
            ),
        }

    # 2) Si NO tiene solicitud abierta, verificar historial previo (otro periodo o ex-colaborador)
    prev_sol = (
        await db.execute(
            text(
                """
                SELECT id::text, folio, estado, periodo_clave, creado_en::date::text AS fecha
                FROM solicitudes_empleo
                WHERE UPPER(curp) = :curp
                ORDER BY creado_en DESC
                LIMIT 1
                """
            ),
            {"curp": curp_norm},
        )
    ).mappings().first()

    prev_persona = (
        await db.execute(
            text(
                """
                SELECT p.id::text, COUNT(rl.id) AS total_relaciones
                FROM personas p
                LEFT JOIN relaciones_laborales rl ON rl.persona_id = p.id
                WHERE UPPER(p.curp) = :curp
                GROUP BY p.id
                LIMIT 1
                """
            ),
            {"curp": curp_norm},
        )
    ).mappings().first()

    es_reingreso = bool(prev_sol or prev_persona)
    alerta_reingreso = None
    solicitud_anterior_id = prev_sol["id"] if prev_sol else None
    if es_reingreso:
        partes_hist = []
        if prev_sol:
            partes_hist.append(
                f"solicitud previa {prev_sol['folio']} ({prev_sol['estado']}, periodo {prev_sol['periodo_clave']})"
            )
        if prev_persona:
            partes_hist.append(f"{prev_persona['total_relaciones']} relación(es) laboral(es) previa(s) en expediente")
        alerta_reingreso = (
            "REINGRESO DE OTRO PERIODO: " + " y ".join(partes_hist) + ". RH debe evaluar aceptación para el nuevo ciclo."
        )

    seq_val = (await db.execute(text("SELECT nextval('seq_solicitud_empleo_folio')"))).scalar()
    folio = f"SOL-{date.today().year}-{int(seq_val):04d}"

    row = (
        await db.execute(
            text(
                """
                INSERT INTO solicitudes_empleo (
                    folio, empresa_preferida, nombre_completo, telefono, telefono_whatsapp, email,
                    curp, rfc, nss, domicilio, municipio, localidad, edad,
                    escolaridad, requiere_transporte, requiere_villas,
                    experiencia_berries, disponibilidad, perfil_evaluacion_json,
                    area_interes, puesto_id, canal_origen, esquema_pago_propuesto,
                    estado, es_reingreso, alerta_reingreso, solicitud_anterior_id, observaciones
                ) VALUES (
                    :folio, :emp, :nom, :tel, :tel, :email,
                    :curp, :rfc, :nss, :dom, :mun, :loc, :edad,
                    :esc, :rtrans, :rvil,
                    :exp, :disp, CAST(:pjson AS JSONB),
                    :area, :pid, :canal, :esq,
                    'NUEVO', :reing, :alreing, CAST(:prev_id AS UUID), :obs
                )
                RETURNING
                    id::text, folio, empresa_preferida, nombre_completo, telefono, telefono_whatsapp,
                    curp, localidad, edad, escolaridad, requiere_transporte, requiere_villas,
                    experiencia_berries, disponibilidad, perfil_evaluacion_json,
                    area_interes, puesto_id, canal_origen, esquema_pago_propuesto,
                    estado, es_reingreso, alerta_reingreso, periodo_clave,
                    solicitud_anterior_id::text, creado_en::text
                """
            ),
            {
                "folio": folio,
                "emp": data.empresa_preferida,
                "nom": data.nombre_completo.strip(),
                "tel": tel_final,
                "email": data.email.strip() if data.email else None,
                "curp": curp_norm,
                "rfc": data.rfc.strip().upper() if data.rfc else None,
                "nss": data.nss.strip() if data.nss else None,
                "dom": data.domicilio.strip() if data.domicilio else None,
                "mun": data.municipio.strip() if data.municipio else loc_final,
                "loc": loc_final,
                "edad": data.edad,
                "esc": data.escolaridad,
                "rtrans": data.requiere_transporte,
                "rvil": data.requiere_villas,
                "exp": data.experiencia_berries.strip() if data.experiencia_berries else None,
                "disp": data.disponibilidad.strip() if data.disponibilidad else None,
                "pjson": json.dumps(data.perfil_evaluacion_json, ensure_ascii=False),
                "area": puesto["area_funcional"],
                "pid": puesto["id"],
                "canal": canal,
                "esq": puesto["esquema_pago_base"],
                "reing": es_reingreso,
                "alreing": alerta_reingreso,
                "prev_id": solicitud_anterior_id,
                "obs": data.observaciones,
            },
        )
    ).mappings().first()
    created = dict(row)

    # Inicializar checklist digital de 8 documentos segun puesto/esquema
    es_chofer = puesto["codigo"] == "MANT-CHOFER"
    es_especial = puesto["esquema_pago_base"] == "ESPECIAL_EFECTIVO"
    for tipo_doc, default_oblig in DEFAULT_CHECKLIST_DOCS:
        oblig = True if (tipo_doc == "LICENCIA_CONDUCIR" and es_chofer) else default_oblig
        if es_especial and tipo_doc in ("CSF_RFC", "NSS_IMSS"):
            oblig = False
        estatus_ini = "NO_APLICA" if (tipo_doc == "LICENCIA_CONDUCIR" and not es_chofer) else "PENDIENTE"
        await db.execute(
            text(
                """
                INSERT INTO expedientes_documentos (
                    solicitud_id, tipo_documento, estatus, obligatorio_segun_esquema
                ) VALUES (CAST(:sid AS UUID), :tdoc, :est, :oblig)
                ON CONFLICT (solicitud_id, tipo_documento) DO NOTHING
                """
            ),
            {"sid": created["id"], "tdoc": tipo_doc, "est": estatus_ini, "oblig": oblig},
        )

    await db.commit()
    accion_curp = "NUEVO_PERIODO_REINGRESO" if es_reingreso else "NUEVA_SOLICITUD"
    msg_out = (
        f"Registro de reingreso creado para nuevo periodo con folio {folio}. RH evaluará tu aceptación."
        if es_reingreso
        else f"Solicitud registrada exitosamente con folio {folio}. Conserva este folio para seguimiento."
    )
    return {
        **created,
        "puesto_nombre": puesto["nombre"],
        "accion_curp": accion_curp,
        "mensaje": msg_out,
    }


@public_router.get("/solicitud-empleo/{folio}")
async def consultar_solicitud_publica_por_folio(
    folio: str,
    db: AsyncSession = Depends(get_db),
):
    row = (
        await db.execute(
            text(
                """
                SELECT s.folio, s.area_interes, p.nombre AS puesto_nombre,
                       s.canal_origen, s.estado, s.creado_en::text
                FROM solicitudes_empleo s
                JOIN puestos_perfiles p ON p.id = s.puesto_id
                WHERE UPPER(s.folio) = UPPER(:folio)
                """
            ),
            {"folio": folio.strip()},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Folio '{folio}' no encontrado.")
    return dict(row)


# ============================================================================
# 2. ENDPOINTS PROTEGIDOS RH (/api/v1/rh/*)
# ============================================================================


@rh_router.get("/puestos")
async def listar_puestos_rh(
    area_funcional: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["activo = TRUE"]
    params: Dict[str, Any] = {}
    if area_funcional:
        clauses.append("area_funcional = :area")
        params["area"] = area_funcional.strip().upper()
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT id, codigo, nombre, area_funcional, empresa_aplicable,
                       esquema_pago_base, responsabilidades, requisitos, vacante_publica_activa
                FROM puestos_perfiles
                WHERE {' AND '.join(clauses)}
                ORDER BY area_funcional, id
                """
            ),
            params,
        )
    ]
    return {"count": len(rows), "items": rows}


@rh_router.post("/puestos", status_code=status.HTTP_201_CREATED)
async def crear_puesto_rh(
    data: PuestoPerfilIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    row = (
        await db.execute(
            text(
                """
                INSERT INTO puestos_perfiles (
                    codigo, nombre, area_funcional, empresa_aplicable, esquema_pago_base,
                    responsabilidades, requisitos, vacante_publica_activa
                ) VALUES (:cod, :nom, :area, :emp, :esq, :resp, :req, :pub)
                RETURNING id, codigo, nombre, area_funcional, empresa_aplicable, esquema_pago_base, vacante_publica_activa
                """
            ),
            {
                "cod": data.codigo.strip().upper(),
                "nom": data.nombre.strip(),
                "area": data.area_funcional,
                "emp": data.empresa_aplicable,
                "esq": data.esquema_pago_base,
                "resp": data.responsabilidades.strip(),
                "req": data.requisitos.strip(),
                "pub": data.vacante_publica_activa,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="CREAR_PUESTO_PERFIL",
        tipo_entidad="puestos_perfiles", id_entidad=str(created["id"]), datos_despues=created,
    )
    await db.commit()
    return created


@rh_router.put("/puestos/{puesto_id}")
async def actualizar_puesto_rh(
    puesto_id: int,
    data: PuestoPerfilIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    row = (
        await db.execute(
            text(
                """
                UPDATE puestos_perfiles
                   SET nombre = :nom,
                       area_funcional = :area,
                       empresa_aplicable = :emp,
                       esquema_pago_base = :esq,
                       responsabilidades = :resp,
                       requisitos = :req,
                       vacante_publica_activa = :pub,
                       actualizado_en = NOW()
                 WHERE id = :pid
                RETURNING id, codigo, nombre, area_funcional, empresa_aplicable, esquema_pago_base, vacante_publica_activa
                """
            ),
            {
                "pid": puesto_id,
                "nom": data.nombre.strip(),
                "area": data.area_funcional,
                "emp": data.empresa_aplicable,
                "esq": data.esquema_pago_base,
                "resp": data.responsabilidades.strip(),
                "req": data.requisitos.strip(),
                "pub": data.vacante_publica_activa,
            },
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Puesto no encontrado.")
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="ACTUALIZAR_PUESTO_PERFIL",
        tipo_entidad="puestos_perfiles", id_entidad=str(puesto_id), datos_despues=updated,
    )
    await db.commit()
    return updated


@rh_router.get("/baterias")
async def listar_baterias_pruebas(
    area_funcional: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["activo = TRUE"]
    params: Dict[str, Any] = {}
    if area_funcional:
        clauses.append("area_funcional = :area")
        params["area"] = area_funcional.strip().upper()
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT id, codigo, area_funcional, nombre,
                       ponderacion_maxima::float AS ponderacion_maxima,
                       puntaje_minimo_aprobatorio::float AS puntaje_minimo_aprobatorio,
                       obligatorio,
                       puntaje_global_minimo_area::float AS puntaje_global_minimo_area,
                       criterios_evaluacion, orden
                FROM baterias_pruebas_area
                WHERE {' AND '.join(clauses)}
                ORDER BY area_funcional, orden
                """
            ),
            params,
        )
    ]
    return {"count": len(rows), "items": rows}


@rh_router.post("/baterias", status_code=status.HTTP_201_CREATED)
async def crear_bateria_prueba(
    data: BateriaPruebaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    if data.puntaje_minimo_aprobatorio > data.ponderacion_maxima:
        raise HTTPException(status_code=422, detail="puntaje_minimo_aprobatorio no puede superar ponderacion_maxima.")
    row = (
        await db.execute(
            text(
                """
                INSERT INTO baterias_pruebas_area (
                    codigo, area_funcional, nombre, ponderacion_maxima, puntaje_minimo_aprobatorio,
                    obligatorio, puntaje_global_minimo_area, criterios_evaluacion, orden, activo
                ) VALUES (:cod, :area, :nom, :pmax, :pmin, :obl, :gmin, :crit, :ord, TRUE)
                RETURNING id, codigo, area_funcional, nombre, ponderacion_maxima::float,
                          puntaje_minimo_aprobatorio::float, obligatorio, puntaje_global_minimo_area::float
                """
            ),
            {
                "cod": data.codigo.strip().upper(),
                "area": data.area_funcional,
                "nom": data.nombre.strip(),
                "pmax": data.ponderacion_maxima,
                "pmin": data.puntaje_minimo_aprobatorio,
                "obl": data.obligatorio,
                "gmin": data.puntaje_global_minimo_area,
                "crit": data.criterios_evaluacion.strip(),
                "ord": data.orden,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="CREAR_BATERIA_PRUEBA",
        tipo_entidad="baterias_pruebas_area", id_entidad=str(created["id"]), datos_despues=created,
    )
    await db.commit()
    return created


@rh_router.put("/baterias/{prueba_id}")
async def actualizar_bateria_prueba(
    prueba_id: int,
    data: BateriaPruebaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    if data.puntaje_minimo_aprobatorio > data.ponderacion_maxima:
        raise HTTPException(status_code=422, detail="puntaje_minimo_aprobatorio no puede superar ponderacion_maxima.")
    row = (
        await db.execute(
            text(
                """
                UPDATE baterias_pruebas_area
                   SET area_funcional = :area,
                       nombre = :nom,
                       ponderacion_maxima = :pmax,
                       puntaje_minimo_aprobatorio = :pmin,
                       obligatorio = :obl,
                       puntaje_global_minimo_area = :gmin,
                       criterios_evaluacion = :crit,
                       orden = :ord
                 WHERE id = :pid
                RETURNING id, codigo, area_funcional, nombre, ponderacion_maxima::float,
                          puntaje_minimo_aprobatorio::float, obligatorio, puntaje_global_minimo_area::float
                """
            ),
            {
                "pid": prueba_id,
                "area": data.area_funcional,
                "nom": data.nombre.strip(),
                "pmax": data.ponderacion_maxima,
                "pmin": data.puntaje_minimo_aprobatorio,
                "obl": data.obligatorio,
                "gmin": data.puntaje_global_minimo_area,
                "crit": data.criterios_evaluacion.strip(),
                "ord": data.orden,
            },
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Prueba no encontrada.")
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="ACTUALIZAR_BATERIA_PRUEBA",
        tipo_entidad="baterias_pruebas_area", id_entidad=str(prueba_id), datos_despues=updated,
    )
    await db.commit()
    return updated


@rh_router.get("/metricas-canales")
async def metricas_reclutamiento_por_canal(
    tipo_candidato: Optional[str] = Query(None, pattern="^(TODOS|REINGRESO|NUEVO)$"),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    where_tipo = "1=1"
    if tipo_candidato == "REINGRESO":
        where_tipo = "es_reingreso = TRUE"
    elif tipo_candidato == "NUEVO":
        where_tipo = "es_reingreso = FALSE"

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT
                    canal_origen,
                    COUNT(*) AS total_solicitudes,
                    COUNT(*) FILTER (WHERE estado = 'NUEVO') AS nuevos,
                    COUNT(*) FILTER (WHERE estado = 'EN_SELECCION') AS en_seleccion,
                    COUNT(*) FILTER (WHERE estado IN ('PRUEBAS_APROBADAS', 'DOCUMENTACION')) AS aprobados_proceso,
                    COUNT(*) FILTER (WHERE estado = 'CONTRATADO') AS contratados,
                    COUNT(*) FILTER (WHERE estado = 'DESCARTADO') AS descartados
                FROM solicitudes_empleo
                WHERE {where_tipo}
                GROUP BY canal_origen
                ORDER BY total_solicitudes DESC, canal_origen
                """
            )
        )
    ]
    for r in rows:
        tot = r["total_solicitudes"] or 1
        r["tasa_contratacion_pct"] = round((r["contratados"] / tot) * 100.0, 2)

    est_rows = await db.execute(
        text(
            f"""
            SELECT estado, COUNT(*) AS cnt
            FROM solicitudes_empleo
            WHERE {where_tipo}
            GROUP BY estado
            """
        )
    )
    resumen_estados: Dict[str, int] = {
        "NUEVO": 0,
        "EN_SELECCION": 0,
        "PRUEBAS_APROBADAS": 0,
        "DOCUMENTACION": 0,
        "CONTRATADO": 0,
        "DESCARTADO": 0,
    }
    for er in est_rows:
        resumen_estados[er.estado] = int(er.cnt)

    totales_tipo = (
        await db.execute(
            text(
                """
                SELECT
                    COUNT(*) FILTER (WHERE es_reingreso = TRUE) AS total_reingresos,
                    COUNT(*) FILTER (WHERE es_reingreso = FALSE) AS total_nuevos
                FROM solicitudes_empleo
                """
            )
        )
    ).mappings().first()

    total_solicitudes = sum(resumen_estados.values())
    total_qr_web = sum(
        int(r["total_solicitudes"])
        for r in rows
        if r["canal_origen"] not in ("IMPORTACION_HISTORICO_EFECTIVO", "COSECHA_2026_HIST")
    )
    return {
        "total_solicitudes": total_solicitudes,
        "total_qr_web": total_qr_web,
        "total_reingresos": int(totales_tipo["total_reingresos"] or 0) if totales_tipo else 0,
        "total_nuevos": int(totales_tipo["total_nuevos"] or 0) if totales_tipo else 0,
        "resumen_estados": resumen_estados,
        "canales": rows,
    }


@rh_router.get("/solicitudes")
async def listar_solicitudes_rh(
    area: Optional[str] = Query(None),
    puesto_id: Optional[int] = Query(None),
    canal_origen: Optional[str] = Query(None),
    estado: Optional[str] = Query(None),
    tipo_candidato: Optional[str] = Query(None, pattern="^(TODOS|REINGRESO|NUEVO)$"),
    q: Optional[str] = Query(None),
    solo_qr_web: bool = Query(False),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["1=1"]
    params: Dict[str, Any] = {"lim": limit, "off": offset}
    if tipo_candidato == "REINGRESO":
        clauses.append("s.es_reingreso = TRUE")
    elif tipo_candidato == "NUEVO":
        clauses.append("s.es_reingreso = FALSE")
    if area:
        clauses.append("s.area_interes = :area")
        params["area"] = area.strip().upper()
    if puesto_id is not None:
        clauses.append("s.puesto_id = :pid")
        params["pid"] = puesto_id
    if canal_origen:
        clauses.append("s.canal_origen = :canal")
        params["canal"] = sanitize_canal_origen(canal_origen)
    if solo_qr_web:
        clauses.append("s.canal_origen NOT IN ('IMPORTACION_HISTORICO_EFECTIVO', 'COSECHA_2026_HIST')")
    if estado:
        clauses.append("s.estado = :est")
        params["est"] = estado.strip().upper()
    if q:
        clauses.append(
            "(s.nombre_completo ILIKE :q OR s.folio ILIKE :q OR s.telefono ILIKE :q OR COALESCE(s.curp, '') ILIKE :q)"
        )
        params["q"] = f"%{q.strip()}%"

    where_sql = " AND ".join(clauses)
    total = int(
        (
            await db.execute(
                text(f"SELECT COUNT(*) FROM solicitudes_empleo s WHERE {where_sql}"),
                {k: v for k, v in params.items() if k not in ("lim", "off")},
            )
        ).scalar()
        or 0
    )

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT
                    s.id::text, s.folio, s.empresa_preferida, s.nombre_completo,
                    s.telefono, s.telefono_whatsapp, s.email, s.curp, s.rfc, s.nss, s.domicilio, s.municipio,
                    s.localidad, s.edad, s.escolaridad, s.requiere_transporte, s.requiere_villas,
                    s.experiencia_berries, s.disponibilidad, s.perfil_evaluacion_json,
                    s.area_interes, s.puesto_id, p.codigo AS puesto_codigo, p.nombre AS puesto_nombre,
                    s.canal_origen, s.esquema_pago_propuesto, s.estado, s.es_reingreso,
                    s.alerta_reingreso, s.periodo_clave, s.solicitud_anterior_id::text, s.observaciones,
                    s.persona_id::text, s.relacion_laboral_id::text, s.creado_en::text
                FROM solicitudes_empleo s
                JOIN puestos_perfiles p ON p.id = s.puesto_id
                WHERE {where_sql}
                ORDER BY s.creado_en DESC
                LIMIT :lim OFFSET :off
                """
            ),
            params,
        )
    ]
    return {"total": total, "count": len(rows), "limit": limit, "offset": offset, "items": rows}


@rh_router.get("/solicitudes/{solicitud_id}")
async def detalle_solicitud_rh(
    solicitud_id: str,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    sid = _uuid(solicitud_id, "solicitud_id")
    sol = (
        await db.execute(
            text(
                """
                SELECT
                    s.id::text, s.folio, s.empresa_preferida, s.nombre_completo,
                    s.telefono, s.telefono_whatsapp, s.email, s.curp, s.rfc, s.nss, s.domicilio, s.municipio,
                    s.localidad, s.edad, s.escolaridad, s.requiere_transporte, s.requiere_villas,
                    s.experiencia_berries, s.disponibilidad, s.perfil_evaluacion_json,
                    s.area_interes, s.puesto_id, p.codigo AS puesto_codigo, p.nombre AS puesto_nombre,
                    s.canal_origen, s.esquema_pago_propuesto, s.estado, s.es_reingreso,
                    s.alerta_reingreso, s.periodo_clave, s.solicitud_anterior_id::text, s.observaciones,
                    s.persona_id::text, s.relacion_laboral_id::text, s.creado_en::text
                FROM solicitudes_empleo s
                JOIN puestos_perfiles p ON p.id = s.puesto_id
                WHERE s.id = CAST(:sid AS UUID)
                """
            ),
            {"sid": sid},
        )
    ).mappings().first()
    if not sol:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada.")

    bateria = await _evaluar_cumplimiento_bateria(db, sid, sol["area_interes"])
    docs_exp = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id::text, tipo_documento, estatus, obligatorio_segun_esquema,
                       ruta_archivo, observaciones, actualizado_en::text
                FROM expedientes_documentos
                WHERE solicitud_id = CAST(:sid AS UUID)
                ORDER BY tipo_documento
                """
            ),
            {"sid": sid},
        )
    ]
    emitidos = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id::text, plantilla_id::text, codigo_plantilla, version_plantilla,
                       titulo_documento, contenido_renderizado, formato_descarga,
                       sha256_snapshot, COALESCE(estatus_firma, 'GENERADO') AS estatus_firma,
                       fecha_firma::text, observaciones_seguimiento, emitido_en::text
                FROM documentos_emitidos_rh
                WHERE solicitud_id = CAST(:sid AS UUID)
                ORDER BY emitido_en DESC
                """
            ),
            {"sid": sid},
        )
    ]
    return {
        "solicitud": dict(sol),
        "bateria_evaluacion": bateria,
        "expediente_documentos": docs_exp,
        "documentos_emitidos": emitidos,
    }


@rh_router.post("/candidatos/{solicitud_id}/evaluaciones")
async def registrar_evaluaciones_candidato(
    solicitud_id: str,
    data: RegistrarEvaluacionesIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    sid = _uuid(solicitud_id, "solicitud_id")
    sol = (
        await db.execute(
            text("SELECT id::text, area_interes, estado FROM solicitudes_empleo WHERE id = CAST(:sid AS UUID)"),
            {"sid": sid},
        )
    ).mappings().first()
    if not sol:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada.")

    for ev in data.evaluaciones:
        prueba = (
            await db.execute(
                text(
                    """
                    SELECT id, codigo, area_funcional, ponderacion_maxima, puntaje_minimo_aprobatorio
                    FROM baterias_pruebas_area
                    WHERE codigo = :cod AND activo = TRUE
                    """
                ),
                {"cod": ev.prueba_codigo.strip().upper()},
            )
        ).mappings().first()
        if not prueba:
            raise HTTPException(status_code=404, detail=f"Prueba '{ev.prueba_codigo}' no encontrada.")
        if prueba["area_funcional"] != sol["area_interes"]:
            raise HTTPException(
                status_code=422,
                detail=f"La prueba {prueba['codigo']} pertenece a {prueba['area_funcional']}, no a {sol['area_interes']}.",
            )
        if Decimal(str(ev.calificacion)) > Decimal(str(prueba["ponderacion_maxima"])):
            raise HTTPException(
                status_code=422,
                detail=f"Calificación ({ev.calificacion}) excede ponderación máxima ({prueba['ponderacion_maxima']}) de {prueba['codigo']}.",
            )

        resultado = "APTO" if Decimal(str(ev.calificacion)) >= Decimal(str(prueba["puntaje_minimo_aprobatorio"])) else "NO_APTO"
        await db.execute(
            text(
                """
                INSERT INTO evaluaciones_candidatos (
                    solicitud_id, prueba_id, evaluador_id, calificacion, resultado, observaciones, fecha_evaluacion
                ) VALUES (
                    CAST(:sid AS UUID), :pid, CAST(:uid AS UUID), :cal, :res, :obs, NOW()
                )
                ON CONFLICT (solicitud_id, prueba_id) DO UPDATE SET
                    evaluador_id = EXCLUDED.evaluador_id,
                    calificacion = EXCLUDED.calificacion,
                    resultado = EXCLUDED.resultado,
                    observaciones = EXCLUDED.observaciones,
                    fecha_evaluacion = NOW()
                """
            ),
            {
                "sid": sid,
                "pid": prueba["id"],
                "uid": actor.usuario_id,
                "cal": ev.calificacion,
                "res": resultado,
                "obs": ev.observaciones,
            },
        )

    resumen = await _evaluar_cumplimiento_bateria(db, sid, sol["area_interes"])
    if sol["estado"] == "NUEVO":
        await db.execute(
            text("UPDATE solicitudes_empleo SET estado = 'EN_SELECCION', actualizado_en = NOW() WHERE id = CAST(:sid AS UUID)"),
            {"sid": sid},
        )

    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="EVALUAR_BATERIA_CANDIDATO",
        tipo_entidad="solicitudes_empleo", id_entidad=sid, datos_despues=resumen,
    )
    await db.commit()
    return resumen


@rh_router.patch("/candidatos/{solicitud_id}/estado")
async def actualizar_estado_solicitud(
    solicitud_id: str,
    data: ActualizarEstadoSolicitudIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    sid = _uuid(solicitud_id, "solicitud_id")
    sol = (
        await db.execute(
            text("SELECT id::text, area_interes, estado FROM solicitudes_empleo WHERE id = CAST(:sid AS UUID)"),
            {"sid": sid},
        )
    ).mappings().first()
    if not sol:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada.")

    # Bloqueo duro si intenta avanzar a PRUEBAS_APROBADAS / DOCUMENTACION / CONTRATADO sin aprobar pruebas obligatorias
    if data.nuevo_estado in {"PRUEBAS_APROBADAS", "DOCUMENTACION", "CONTRATADO"}:
        resumen = await _evaluar_cumplimiento_bateria(db, sid, sol["area_interes"])
        if not resumen["bateria_aprobada"]:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={
                    "code": "PRUEBAS_OBLIGATORIAS_PENDIENTES",
                    "message": "Bloqueado: el candidato no ha aprobado todas las pruebas obligatorias o el puntaje global mínimo del área.",
                    "obligatorias_faltantes": resumen["obligatorias_faltantes_o_reprobadas"],
                    "puntaje_total": resumen["puntaje_total"],
                    "puntaje_global_minimo_area": resumen["puntaje_global_minimo_area"],
                },
            )

    await db.execute(
        text(
            """
            UPDATE solicitudes_empleo
               SET estado = :est,
                   observaciones = COALESCE(:obs, observaciones),
                   actualizado_en = NOW()
             WHERE id = CAST(:sid AS UUID)
            """
        ),
        {"sid": sid, "est": data.nuevo_estado, "obs": data.observaciones},
    )
    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="CAMBIAR_ESTADO_SOLICITUD",
        tipo_entidad="solicitudes_empleo", id_entidad=sid,
        datos_antes={"estado": sol["estado"]}, datos_despues={"estado": data.nuevo_estado},
    )
    await db.commit()
    return {"id": sid, "estado_anterior": sol["estado"], "estado": data.nuevo_estado}


@rh_router.put("/candidatos/{solicitud_id}/documentos")
async def actualizar_documento_expediente(
    solicitud_id: str,
    data: ActualizarDocumentoExpedienteIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    sid = _uuid(solicitud_id, "solicitud_id")
    row = (
        await db.execute(
            text(
                """
                INSERT INTO expedientes_documentos (
                    solicitud_id, tipo_documento, estatus, obligatorio_segun_esquema,
                    ruta_archivo, observaciones, validado_por_usuario_id, actualizado_en
                ) VALUES (
                    CAST(:sid AS UUID), :tdoc, :est, COALESCE(:oblig, TRUE),
                    :ruta, :obs, CAST(:uid AS UUID), NOW()
                )
                ON CONFLICT (solicitud_id, tipo_documento) DO UPDATE SET
                    estatus = EXCLUDED.estatus,
                    obligatorio_segun_esquema = COALESCE(:oblig, expedientes_documentos.obligatorio_segun_esquema),
                    ruta_archivo = COALESCE(EXCLUDED.ruta_archivo, expedientes_documentos.ruta_archivo),
                    observaciones = COALESCE(EXCLUDED.observaciones, expedientes_documentos.observaciones),
                    validado_por_usuario_id = CAST(:uid AS UUID),
                    actualizado_en = NOW()
                RETURNING id::text, tipo_documento, estatus, obligatorio_segun_esquema, ruta_archivo, observaciones
                """
            ),
            {
                "sid": sid,
                "tdoc": data.tipo_documento,
                "est": data.estatus,
                "oblig": data.obligatorio_segun_esquema,
                "ruta": data.ruta_archivo,
                "obs": data.observaciones,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="ACTUALIZAR_EXPEDIENTE_DOC",
        tipo_entidad="expedientes_documentos", id_entidad=updated["id"], datos_despues=updated,
    )
    await db.commit()
    return updated


CANDIDATO_UPLOAD_ROOT = Path("/app/uploads/reclutamiento")
CANDIDATO_DOC_TYPES = {
    "INE", "CURP", "CSF_RFC", "NSS_IMSS", "COMPROBANTE_DOMICILIO",
    "ACTA_NACIMIENTO", "CERTIFICADO_MEDICO", "LICENCIA_CONDUCIR",
}


@rh_router.post("/candidatos/{solicitud_id}/documentos/subir", status_code=status.HTTP_201_CREATED)
async def subir_documento_expediente_candidato(
    solicitud_id: str,
    tipo_documento: str = Form(...),
    observaciones: Optional[str] = Form(None),
    file: UploadFile = File(...),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    """Sube un PDF o imagen al expediente del candidato, cifrado AES/Fernet en disco."""
    sid = _uuid(solicitud_id, "solicitud_id")
    tdoc = tipo_documento.strip().upper()
    if tdoc not in CANDIDATO_DOC_TYPES:
        raise HTTPException(status_code=422, detail=f"Tipo de documento '{tdoc}' no permitido.")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=422, detail="El archivo está vacío.")
    if len(content) > 15 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="El archivo supera el límite de 15 MB.")

    safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", file.filename or f"{tdoc}.pdf")
    dest_dir = CANDIDATO_UPLOAD_ROOT / sid
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest_file = dest_dir / f"{tdoc}_{uuid.uuid4().hex[:8]}_{safe_name}"
    dest_file.write_bytes(encrypt_doc_bytes(content))

    row = (
        await db.execute(
            text(
                """
                INSERT INTO expedientes_documentos (
                    solicitud_id, tipo_documento, estatus, obligatorio_segun_esquema,
                    ruta_archivo, observaciones, validado_por_usuario_id, actualizado_en
                ) VALUES (
                    CAST(:sid AS UUID), :tdoc, 'VALIDADO', TRUE,
                    :ruta, :obs, CAST(:uid AS UUID), NOW()
                )
                ON CONFLICT (solicitud_id, tipo_documento) DO UPDATE SET
                    estatus = 'VALIDADO',
                    ruta_archivo = EXCLUDED.ruta_archivo,
                    observaciones = COALESCE(EXCLUDED.observaciones, expedientes_documentos.observaciones),
                    validado_por_usuario_id = CAST(:uid AS UUID),
                    actualizado_en = NOW()
                RETURNING id::text, tipo_documento, estatus, obligatorio_segun_esquema, ruta_archivo, observaciones
                """
            ),
            {
                "sid": sid,
                "tdoc": tdoc,
                "ruta": str(dest_file),
                "obs": observaciones,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    updated = dict(row)
    await registrar_auditoria(
        db,
        actor,
        modulo="rh_reclutamiento",
        accion="SUBIR_ARCHIVO_EXPEDIENTE_CANDIDATO",
        tipo_entidad="expedientes_documentos",
        id_entidad=updated["id"],
        datos_despues={"tipo_documento": tdoc, "archivo": safe_name, "bytes": len(content)},
    )
    await db.commit()
    return updated


@rh_router.get("/candidatos/{solicitud_id}/documentos/{doc_id}/descargar")
async def descargar_documento_expediente_candidato(
    solicitud_id: str,
    doc_id: str,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    sid = _uuid(solicitud_id, "solicitud_id")
    did = _uuid(doc_id, "doc_id")
    doc = (
        await db.execute(
            text(
                """
                SELECT tipo_documento, ruta_archivo
                FROM expedientes_documentos
                WHERE id = CAST(:did AS UUID) AND solicitud_id = CAST(:sid AS UUID)
                """
            ),
            {"did": did, "sid": sid},
        )
    ).mappings().first()
    if not doc or not doc["ruta_archivo"]:
        raise HTTPException(status_code=404, detail="Archivo no encontrado en el expediente del candidato.")

    fpath = Path(doc["ruta_archivo"])
    if not fpath.exists():
        raise HTTPException(status_code=404, detail="El archivo físico no existe en almacenamiento.")

    plain_bytes = decrypt_doc_bytes(fpath.read_bytes())
    mime, _ = mimetypes.guess_type(fpath.name)
    return Response(
        content=plain_bytes,
        media_type=mime or "application/octet-stream",
        headers={"Content-Disposition": f'inline; filename="{fpath.name}"'},
    )


# ============================================================================
# 3. MOTOR DE PLANTILLAS DOCUMENTALES EDITABLES Y VERSIONADAS
# ============================================================================


@rh_router.get("/plantillas")
async def listar_plantillas_rh(
    solo_activos: bool = Query(True),
    categoria: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["1=1"]
    params: Dict[str, Any] = {}
    if solo_activos:
        clauses.append("activo = TRUE")
    if categoria:
        clauses.append("categoria = :cat")
        params["cat"] = categoria.strip().upper()

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT id::text, codigo_plantilla, nombre, categoria, empresa_aplicable,
                       esquema_aplicable, contenido_texto, marcadores_usados,
                       archivo_docx_base_ruta, version_num,
                       vigente_desde::text, vigente_hasta::text, activo,
                       motivo_cambio, fuente_documento, creado_en::text
                FROM plantillas_documentos_rh
                WHERE {' AND '.join(clauses)}
                ORDER BY codigo_plantilla, version_num DESC
                """
            ),
            params,
        )
    ]
    return {"count": len(rows), "marcadores_soportados": SUPPORTED_MARKERS, "items": rows}


@rh_router.get("/plantillas/{codigo_plantilla}/historial")
async def historial_plantilla_rh(
    codigo_plantilla: str,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id::text, codigo_plantilla, nombre, categoria, version_num,
                       vigente_desde::text, vigente_hasta::text, activo,
                       motivo_cambio, fuente_documento, contenido_texto, creado_en::text
                FROM plantillas_documentos_rh
                WHERE codigo_plantilla = :cod
                ORDER BY version_num DESC
                """
            ),
            {"cod": codigo_plantilla.strip().upper()},
        )
    ]
    if not rows:
        raise HTTPException(status_code=404, detail=f"Plantilla '{codigo_plantilla}' no encontrada.")
    return {"codigo_plantilla": codigo_plantilla.strip().upper(), "versiones": len(rows), "historial": rows}


@rh_router.post("/plantillas", status_code=status.HTTP_201_CREATED)
async def crear_plantilla_rh(
    data: CrearPlantillaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.plantillas.editar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    cod = data.codigo_plantilla.strip().upper()
    dup = (
        await db.execute(
            text("SELECT id::text FROM plantillas_documentos_rh WHERE codigo_plantilla = :cod AND activo = TRUE"),
            {"cod": cod},
        )
    ).first()
    if dup:
        raise HTTPException(status_code=409, detail="Ya existe una versión activa; usa PUT /plantillas/{id}/nueva-version.")

    markers = extract_markers(data.contenido_texto)
    row = (
        await db.execute(
            text(
                """
                INSERT INTO plantillas_documentos_rh (
                    codigo_plantilla, nombre, categoria, empresa_aplicable, esquema_aplicable,
                    contenido_texto, marcadores_usados, archivo_docx_base_ruta,
                    version_num, vigente_desde, activo, motivo_cambio, fuente_documento, creado_por_usuario_id
                ) VALUES (
                    :cod, :nom, :cat, :emp, :esq,
                    :body, CAST(:vars AS JSONB), :docx,
                    1, :vdesde, TRUE, :motivo, 'Creada desde UI/API RH', CAST(:uid AS UUID)
                )
                RETURNING id::text, codigo_plantilla, nombre, categoria, version_num,
                          vigente_desde::text, activo, marcadores_usados, motivo_cambio
                """
            ),
            {
                "cod": cod,
                "nom": data.nombre.strip(),
                "cat": data.categoria,
                "emp": data.empresa_aplicable,
                "esq": data.esquema_aplicable,
                "body": data.contenido_texto,
                "vars": json.dumps(markers),
                "docx": data.archivo_docx_base_ruta,
                "vdesde": data.vigente_desde,
                "motivo": data.motivo_cambio.strip(),
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="CREAR_PLANTILLA_RH",
        tipo_entidad="plantillas_documentos_rh", id_entidad=created["id"], datos_despues=created,
    )
    await db.commit()
    return created


@rh_router.put("/plantillas/{plantilla_id}/nueva-version")
async def versionar_plantilla_rh(
    plantilla_id: str,
    data: NuevaVersionPlantillaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.plantillas.editar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    """
    Cierra la version actual (activo=FALSE, vigente_hasta) y crea version_num + 1
    conservando intactos todos los documentos previamente emitidos.
    """
    pid = _uuid(plantilla_id, "plantilla_id")
    prev = (
        await db.execute(
            text("SELECT * FROM plantillas_documentos_rh WHERE id = CAST(:pid AS UUID) FOR UPDATE"),
            {"pid": pid},
        )
    ).mappings().first()
    if not prev:
        raise HTTPException(status_code=404, detail="Plantilla no encontrada.")
    if not prev["activo"]:
        raise HTTPException(status_code=409, detail="Solo se puede versionar una plantilla activa.")

    cierre = max(data.vigente_desde, prev["vigente_desde"])
    await db.execute(
        text("UPDATE plantillas_documentos_rh SET activo = FALSE, vigente_hasta = :vh WHERE id = CAST(:pid AS UUID)"),
        {"pid": pid, "vh": cierre},
    )

    markers = extract_markers(data.contenido_texto)
    new_row = (
        await db.execute(
            text(
                """
                INSERT INTO plantillas_documentos_rh (
                    codigo_plantilla, nombre, categoria, empresa_aplicable, esquema_aplicable,
                    contenido_texto, marcadores_usados, archivo_docx_base_ruta,
                    version_num, vigente_desde, activo, motivo_cambio, fuente_documento, creado_por_usuario_id
                ) VALUES (
                    :cod, :nom, :cat, :emp, :esq,
                    :body, CAST(:vars AS JSONB), :docx,
                    :vnum, :vdesde, TRUE, :motivo, :fuente, CAST(:uid AS UUID)
                )
                RETURNING id::text, codigo_plantilla, nombre, categoria, empresa_aplicable,
                          esquema_aplicable, contenido_texto, marcadores_usados,
                          version_num, vigente_desde::text, vigente_hasta::text, activo, motivo_cambio
                """
            ),
            {
                "cod": prev["codigo_plantilla"],
                "nom": data.nombre.strip() if data.nombre else prev["nombre"],
                "cat": prev["categoria"],
                "emp": data.empresa_aplicable or prev["empresa_aplicable"],
                "esq": data.esquema_aplicable or prev["esquema_aplicable"],
                "body": data.contenido_texto,
                "vars": json.dumps(markers),
                "docx": data.archivo_docx_base_ruta if data.archivo_docx_base_ruta is not None else prev["archivo_docx_base_ruta"],
                "vnum": int(prev["version_num"]) + 1,
                "vdesde": cierre,
                "motivo": data.motivo_cambio.strip(),
                "fuente": prev["fuente_documento"],
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = dict(new_row)

    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="VERSIONAR_PLANTILLA_RH",
        tipo_entidad="plantillas_documentos_rh", id_entidad=created["id"],
        datos_antes={"id": str(prev["id"]), "version_num": prev["version_num"]},
        datos_despues={"id": created["id"], "version_num": created["version_num"], "motivo_cambio": created["motivo_cambio"]},
    )
    await db.commit()
    return {"version_anterior_cerrada_id": pid, "nueva_version": created}


@rh_router.post("/plantillas/{plantilla_id}/vista-previa")
async def vista_previa_plantilla_rh(
    plantilla_id: str,
    data: VistaPreviaPlantillaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    pid = _uuid(plantilla_id, "plantilla_id")
    pl = (
        await db.execute(
            text("SELECT codigo_plantilla, nombre, version_num, contenido_texto FROM plantillas_documentos_rh WHERE id = CAST(:pid AS UUID)"),
            {"pid": pid},
        )
    ).mappings().first()
    if not pl:
        raise HTTPException(status_code=404, detail="Plantilla no encontrada.")

    sample = {
        "empresa_razon_social": "Natural Fruits of America, S.P.R. de R.L. de C.V.",
        "empresa_rfc": "NFA1702024H2",
        "nombre_completo": "Juan Pérez López",
        "curp": "PELJ950510HHGRZN01",
        "rfc": "PELJ950510AA1",
        "nss": "11950512345",
        "domicilio": "Actopan, Hidalgo, C.P. 42500",
        "puesto": "Cosechador(a) / Cortador(a)",
        "area": "COSECHA",
        "modulo_asignado": "Módulo 1.1",
        "esquema_pago": "DESTAJO",
        "salario_o_tarifa": "$28.00 MXN/caja (mínimo semanal $2,350.00)",
        "fecha_inicio": date.today().isoformat(),
        "fecha_fin": "Fin de temporada 2026-2027",
        "equipo_entregado": "Botas, guantes, mandil inocuidad, gafete QR",
        "folio_solicitud": "SOL-2026-DEMO",
        **data.variables,
    }
    rendered = render_template_text(pl["contenido_texto"], sample)
    return {
        "codigo_plantilla": pl["codigo_plantilla"],
        "version_num": pl["version_num"],
        "nombre": pl["nombre"],
        "contenido_renderizado": rendered,
    }


@rh_router.post("/candidatos/{solicitud_id}/generar-documentos", status_code=status.HTTP_201_CREATED)
async def generar_paquete_documental_candidato(
    solicitud_id: str,
    data: GenerarDocumentosIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    sid = _uuid(solicitud_id, "solicitud_id")
    sol = (
        await db.execute(
            text(
                """
                SELECT s.*, p.nombre AS puesto_nombre
                FROM solicitudes_empleo s
                JOIN puestos_perfiles p ON p.id = s.puesto_id
                WHERE s.id = CAST(:sid AS UUID)
                """
            ),
            {"sid": sid},
        )
    ).mappings().first()
    if not sol:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada.")

    emp = (
        await db.execute(
            text("SELECT id, clave, razon_social FROM empresas WHERE clave = :cl"),
            {"cl": data.empresa_clave},
        )
    ).mappings().first()
    empresa_rfc = "NFA1702024H2" if data.empresa_clave == "NFA" else "BSA150508DY2"

    contexto = {
        "empresa_razon_social": emp["razon_social"] if emp else data.empresa_clave,
        "empresa_rfc": empresa_rfc,
        "nombre_completo": sol["nombre_completo"],
        "curp": sol["curp"] or "PENDIENTE",
        "rfc": sol["rfc"] or "PENDIENTE",
        "nss": sol["nss"] or ("NO APLICA" if data.esquema_pago == "ESPECIAL_EFECTIVO" else "PENDIENTE"),
        "domicilio": sol["domicilio"] or sol["municipio"] or "Actopan, Hidalgo",
        "puesto": sol["puesto_nombre"],
        "area": sol["area_interes"],
        "modulo_asignado": data.modulo_asignado,
        "esquema_pago": data.esquema_pago,
        "salario_o_tarifa": data.salario_o_tarifa,
        "fecha_inicio": data.fecha_inicio.isoformat(),
        "fecha_fin": data.fecha_fin.isoformat() if data.fecha_fin else "Indeterminado / Fin de ciclo",
        "equipo_entregado": data.equipo_entregado or "EPP básico de campo",
        "folio_solicitud": sol["folio"],
    }

    emitidos: List[Dict[str, Any]] = []
    for raw_cod in data.codigos_plantilla:
        cod = raw_cod.strip().upper()
        pl = (
            await db.execute(
                text("SELECT * FROM plantillas_documentos_rh WHERE codigo_plantilla = :cod AND activo = TRUE"),
                {"cod": cod},
            )
        ).mappings().first()
        if not pl:
            raise HTTPException(status_code=404, detail=f"Plantilla activa '{cod}' no encontrada.")

        rendered = render_template_text(pl["contenido_texto"], contexto)
        sha = compute_snapshot_sha256(rendered)
        em = (
            await db.execute(
                text(
                    """
                    INSERT INTO documentos_emitidos_rh (
                        solicitud_id, plantilla_id, codigo_plantilla, version_plantilla,
                        titulo_documento, contenido_renderizado, variables_snapshot,
                        formato_descarga, sha256_snapshot, emitido_por_usuario_id
                    ) VALUES (
                        CAST(:sid AS UUID), CAST(:pid AS UUID), :cod, :vnum,
                        :tit, :body, CAST(:vars AS JSONB),
                        :fmt, :sha, CAST(:uid AS UUID)
                    )
                    RETURNING
                        id::text, solicitud_id::text, plantilla_id::text, codigo_plantilla,
                        version_plantilla, titulo_documento, contenido_renderizado,
                        formato_descarga, sha256_snapshot, emitido_en::text
                    """
                ),
                {
                    "sid": sid,
                    "pid": str(pl["id"]),
                    "cod": cod,
                    "vnum": pl["version_num"],
                    "tit": pl["nombre"],
                    "body": rendered,
                    "vars": json.dumps(contexto, ensure_ascii=False),
                    "fmt": data.formato_descarga,
                    "sha": sha,
                    "uid": actor.usuario_id,
                },
            )
        ).mappings().first()
        em_dict = dict(em)
        em_dict["download_url"] = f"/api/v1/rh/documentos-emitidos/{em_dict['id']}/descargar?formato={data.formato_descarga}"
        emitidos.append(em_dict)

    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="GENERAR_PAQUETE_DOCUMENTAL",
        tipo_entidad="solicitudes_empleo", id_entidad=sid,
        empresa_id=emp["id"] if emp else None,
        datos_despues={"codigos": [e["codigo_plantilla"] for e in emitidos], "versiones": [e["version_plantilla"] for e in emitidos]},
    )
    await db.commit()
    return {"solicitud_id": sid, "folio": sol["folio"], "documentos_emitidos": emitidos}


@rh_router.get("/documentos-emitidos/{doc_id}/descargar")
async def descargar_documento_emitido(
    doc_id: str,
    formato: str = Query("DOCX", pattern="^(DOCX|PDF|TXT)$"),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    did = _uuid(doc_id, "doc_id")
    doc = (
        await db.execute(
            text(
                """
                SELECT codigo_plantilla, version_plantilla, titulo_documento, contenido_renderizado
                FROM documentos_emitidos_rh
                WHERE id = CAST(:did AS UUID)
                """
            ),
            {"did": did},
        )
    ).mappings().first()
    if not doc:
        raise HTTPException(status_code=404, detail="Documento emitido no encontrado.")

    base_name = f"{doc['codigo_plantilla']}_v{doc['version_plantilla']}"
    if formato == "DOCX":
        payload = build_docx_bytes(doc["titulo_documento"], doc["contenido_renderizado"])
        return Response(
            content=payload,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Content-Disposition": f'attachment; filename="{base_name}.docx"'},
        )
    if formato == "PDF":
        payload = build_pdf_bytes(doc["titulo_documento"], doc["contenido_renderizado"])
        return Response(
            content=payload,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{base_name}.pdf"'},
        )
    return Response(
        content=doc["contenido_renderizado"].encode("utf-8"),
        media_type="text/plain; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{base_name}.txt"'},
    )


@rh_router.post("/candidatos/{solicitud_id}/contratar", status_code=status.HTTP_201_CREATED)
async def contratar_candidato_a_empleado_activo(
    solicitud_id: str,
    data: ContratarCandidatoIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    """
    Convierte candidato aprobado en persona + relacion_laboral ACTIVA lista para
    asistencia y nomina, respetando separacion estricta IMSS_MERQRY vs ESPECIAL_CONTABILIDAD.
    """
    sid = _uuid(solicitud_id, "solicitud_id")
    sol = (
        await db.execute(
            text("SELECT * FROM solicitudes_empleo WHERE id = CAST(:sid AS UUID) FOR UPDATE"),
            {"sid": sid},
        )
    ).mappings().first()
    if not sol:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada.")
    if sol["estado"] == "CONTRATADO":
        raise HTTPException(status_code=409, detail="El candidato ya fue contratado previamente.")

    resumen = await _evaluar_cumplimiento_bateria(db, sid, sol["area_interes"])
    es_reingreso_limpio = bool(sol["es_reingreso"]) and sol["estado"] != "DESCARTADO"
    if not resumen["bateria_aprobada"] and not (data.reingreso_express and es_reingreso_limpio):
        raise HTTPException(
            status_code=422,
            detail={
                "code": "PRUEBAS_OBLIGATORIAS_PENDIENTES",
                "message": "No se puede contratar sin aprobar todas las pruebas obligatorias y el puntaje global mínimo.",
                "obligatorias_faltantes": resumen["obligatorias_faltantes_o_reprobadas"],
            },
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
            text(
                """
                SELECT id FROM unidades_operativas
                WHERE empresa_id = :eid AND (CAST(:uclave AS VARCHAR) IS NULL OR clave = CAST(:uclave AS VARCHAR))
                ORDER BY id LIMIT 1
                """
            ),
            {"eid": emp["empresa_id"], "uclave": data.unidad_operativa_clave},
        )
    ).first()
    puesto_nom_id = (
        await db.execute(text("SELECT id FROM puestos ORDER BY id LIMIT 1"))
    ).scalar()

    # Usar nombre y apellidos separados si existen en perfil_evaluacion_json (sin adivinar con split)
    perfil_raw = sol.get("perfil_evaluacion_json")
    perfil_dict = json.loads(perfil_raw) if isinstance(perfil_raw, str) else (perfil_raw or {})
    if perfil_dict.get("nombre") and perfil_dict.get("apellido_paterno"):
        nombre_p = str(perfil_dict["nombre"]).strip().upper()
        ap_pat = str(perfil_dict["apellido_paterno"]).strip().upper()
        ap_mat = str(perfil_dict.get("apellido_materno") or "").strip().upper() or None
    else:
        parts = sol["nombre_completo"].strip().split()
        nombre_p = parts[0]
        ap_pat = parts[1] if len(parts) > 1 else "SIN_APELLIDO"
        ap_mat = " ".join(parts[2:]) if len(parts) > 2 else None
    curp_final = (data.curp or sol["curp"] or f"F5{uuid.uuid4().hex[:16].upper()}").strip().upper()[:18]
    qr_clave = f"QR-{data.numero_empleado.strip().upper()}"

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
                    actualizado_en = NOW()
                RETURNING id::text
                """
            ),
            {
                "curp": curp_final,
                "rfc": sol["rfc"],
                "nss": sol["nss"],
                "nom": nombre_p,
                "apat": ap_pat,
                "amat": ap_mat,
                "qr": qr_clave,
            },
        )
    ).scalar()

    circuito = "ESPECIAL_CONTABILIDAD" if data.esquema_pago == "ESPECIAL_EFECTIVO" else "IMSS_MERQRY"

    rel_id = (
        await db.execute(
            text(
                """
                INSERT INTO relaciones_laborales (
                    persona_id, empresa_id, sucursal_id, unidad_operativa_id,
                    numero_empleado, circuito_pago, puesto_nominal_id, fecha_ingreso, estatus
                ) VALUES (
                    CAST(:pid AS UUID), :eid, :sid_suc, :uoid,
                    :num, :circ, :pnom, :fing, 'ACTIVO'
                )
                RETURNING id::text
                """
            ),
            {
                "pid": persona_id,
                "eid": emp["empresa_id"],
                "sid_suc": emp["sucursal_id"],
                "uoid": uo_row.id if uo_row else None,
                "num": data.numero_empleado.strip().upper(),
                "circ": circuito,
                "pnom": puesto_nom_id,
                "fing": data.fecha_ingreso,
            },
        )
    ).scalar()

    await db.execute(
        text(
            """
            UPDATE solicitudes_empleo
               SET estado = 'CONTRATADO',
                   persona_id = CAST(:pid AS UUID),
                   relacion_laboral_id = CAST(:rid AS UUID),
                   actualizado_en = NOW()
             WHERE id = CAST(:sid AS UUID)
            """
        ),
        {"sid": sid, "pid": persona_id, "rid": rel_id},
    )

    # Transferir archivos subidos del expediente de reclutamiento al expediente del trabajador activo
    try:
        docs_subidos = (
            await db.execute(
                text(
                    """
                    SELECT tipo_documento, estatus, ruta_archivo, observaciones
                    FROM expedientes_documentos
                    WHERE solicitud_id = CAST(:sid AS UUID) AND ruta_archivo IS NOT NULL
                    """
                ),
                {"sid": sid},
            )
        ).mappings().all()
        for d in docs_subidos:
            fpath = Path(d["ruta_archivo"])
            fname = fpath.name
            mime, _ = mimetypes.guess_type(fname)
            sz = fpath.stat().st_size if fpath.exists() else None
            await db.execute(
                text(
                    """
                    INSERT INTO expedientes_trabajadores_docs (
                        relacion_laboral_id, tipo_documento, estatus, observaciones,
                        nombre_archivo, ruta_archivo, mime_type, tamano_bytes, subido_en,
                        actualizado_por_usuario_id, actualizado_en
                    ) VALUES (
                        CAST(:rid AS UUID), :tdoc, :est, :obs,
                        :nom, :ruta, :mime, :sz, NOW(),
                        CAST(:uid AS UUID), NOW()
                    )
                    ON CONFLICT (relacion_laboral_id, tipo_documento) DO UPDATE SET
                        estatus = EXCLUDED.estatus,
                        nombre_archivo = EXCLUDED.nombre_archivo,
                        ruta_archivo = EXCLUDED.ruta_archivo,
                        mime_type = EXCLUDED.mime_type,
                        tamano_bytes = EXCLUDED.tamano_bytes,
                        actualizado_en = NOW()
                    """
                ),
                {
                    "rid": rel_id,
                    "tdoc": d["tipo_documento"],
                    "est": d["estatus"],
                    "obs": d["observaciones"],
                    "nom": fname,
                    "ruta": d["ruta_archivo"],
                    "mime": mime or "application/octet-stream",
                    "sz": sz,
                    "uid": actor.usuario_id,
                },
            )
    except Exception:
        # No bloquear contratacion si la tabla de docs de trabajador no existe en un entorno parcial
        pass

    out = {
        "solicitud_id": sid,
        "folio": sol["folio"],
        "estado": "CONTRATADO",
        "persona_id": persona_id,
        "relacion_laboral_id": rel_id,
        "numero_empleado": data.numero_empleado.strip().upper(),
        "circuito_pago": circuito,
        "clave_interna_qr": qr_clave,
    }
    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="CONTRATAR_CANDIDATO",
        tipo_entidad="relaciones_laborales", id_entidad=rel_id,
        empresa_id=emp["empresa_id"], datos_despues=out,
    )
    await db.commit()
    return out


# ============================================================================
# 4. ADMINISTRACION DE PERSONAL: PLANTILLA DE TRABAJADORES Y TABULADOR SUELDOS
# ============================================================================


class ActualizarEstatusPersonalIn(BaseModel):
    estatus: str = Field(..., pattern="^(PREALTA|ACTIVO|INCAPACIDAD|SUSPENDIDO|BAJA|REINGRESO_PENDIENTE)$")


class ActualizarTabuladorNivelIn(BaseModel):
    nombre_nivel: str = Field(..., min_length=3, max_length=80)
    tipo_pago_default: str = Field(..., pattern="^(JORNAL|DESTAJO|MIXTO|FIJO_MENSUAL)$")
    salario_minimo_diario: float = Field(..., gt=0)
    salario_maximo_diario: float = Field(..., gt=0)
    aplica_bono_productividad: bool = False
    descripcion_reglas: Optional[str] = None


@rh_router.get("/personal/plantilla")
async def listar_plantilla_personal(
    empresa_clave: Optional[str] = Query(None),
    circuito_pago: Optional[str] = Query(None),
    estatus: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["1=1"]
    params: Dict[str, Any] = {}
    if empresa_clave:
        clauses.append("e.clave = :emp")
        params["emp"] = empresa_clave.strip().upper()
    if circuito_pago:
        clauses.append("rl.circuito_pago = :circ")
        params["circ"] = circuito_pago.strip().upper()
    if estatus:
        clauses.append("rl.estatus = :est")
        params["est"] = estatus.strip().upper()
    if q:
        clauses.append(
            "(p.nombre ILIKE :q OR p.apellido_paterno ILIKE :q OR p.curp ILIKE :q OR rl.numero_empleado ILIKE :q)"
        )
        params["q"] = f"%{q.strip()}%"

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT
                    rl.id::text AS relacion_id,
                    p.id::text AS persona_id,
                    rl.numero_empleado,
                    TRIM(p.nombre || ' ' || p.apellido_paterno || ' ' || COALESCE(p.apellido_materno, '')) AS nombre_completo,
                    p.curp,
                    e.clave AS empresa_clave,
                    rl.circuito_pago,
                    pu.titulo AS puesto_titulo,
                    tn.nombre_nivel AS nivel_tabulador,
                    rl.fecha_ingreso::text,
                    rl.fecha_baja::text,
                    rl.estatus,
                    p.clave_interna_qr
                FROM relaciones_laborales rl
                JOIN personas p ON p.id = rl.persona_id
                JOIN empresas e ON e.id = rl.empresa_id
                JOIN puestos pu ON pu.id = rl.puesto_nominal_id
                JOIN tabulador_niveles tn ON tn.id = pu.tabulador_id
                WHERE {' AND '.join(clauses)}
                ORDER BY rl.estatus = 'ACTIVO' DESC, rl.fecha_ingreso DESC, rl.numero_empleado
                LIMIT 1000
                """
            ),
            params,
        )
    ]

    tot = (
        await db.execute(
            text(
                """
                SELECT
                    COUNT(*) FILTER (WHERE estatus = 'ACTIVO') AS total_activos,
                    COUNT(*) FILTER (WHERE estatus = 'ACTIVO' AND circuito_pago = 'IMSS_MERQRY') AS activos_imss_merqry,
                    COUNT(*) FILTER (WHERE estatus = 'ACTIVO' AND circuito_pago = 'ESPECIAL_CONTABILIDAD') AS activos_especial_contabilidad,
                    COUNT(*) FILTER (WHERE estatus = 'BAJA') AS bajas_total
                FROM relaciones_laborales
                """
            )
        )
    ).mappings().first()

    return {"resumen": dict(tot) if tot else {}, "count": len(rows), "items": rows}


@rh_router.patch("/personal/plantilla/{relacion_id}/estatus")
async def actualizar_estatus_trabajador(
    relacion_id: str,
    data: ActualizarEstatusPersonalIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    rid = _uuid(relacion_id, "relacion_id")
    row = (
        await db.execute(
            text(
                """
                UPDATE relaciones_laborales
                   SET estatus = CAST(:est AS VARCHAR),
                       fecha_baja = CASE WHEN CAST(:est AS VARCHAR) = 'BAJA' THEN CURRENT_DATE ELSE NULL END
                 WHERE id = CAST(:rid AS UUID)
                RETURNING id::text AS relacion_id, numero_empleado, estatus, fecha_baja::text, empresa_id
                """
            ),
            {"rid": rid, "est": data.estatus},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Relación laboral no encontrada.")
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="CAMBIAR_ESTATUS_TRABAJADOR",
        tipo_entidad="relaciones_laborales", id_entidad=rid,
        empresa_id=updated["empresa_id"], datos_despues=updated,
    )
    await db.commit()
    return updated


@rh_router.get("/personal/tabulador")
async def listar_tabulador_sueldos(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id, nivel_numero, nombre_nivel, tipo_pago_default,
                       salario_minimo_diario::float, salario_maximo_diario::float,
                       aplica_bono_productividad, descripcion_reglas
                FROM tabulador_niveles
                ORDER BY nivel_numero
                """
            )
        )
    ]
    return {"count": len(rows), "items": rows}


@rh_router.put("/personal/tabulador/{nivel_id}")
async def actualizar_nivel_tabulador(
    nivel_id: int,
    data: ActualizarTabuladorNivelIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    if data.salario_maximo_diario < data.salario_minimo_diario:
        raise HTTPException(status_code=422, detail="El salario máximo diario no puede ser menor al mínimo.")
    row = (
        await db.execute(
            text(
                """
                UPDATE tabulador_niveles
                   SET nombre_nivel = :nom,
                       tipo_pago_default = :tipo,
                       salario_minimo_diario = :smin,
                       salario_maximo_diario = :smax,
                       aplica_bono_productividad = :bono,
                       descripcion_reglas = COALESCE(:desc, descripcion_reglas)
                 WHERE id = :nid
                RETURNING id, nivel_numero, nombre_nivel, tipo_pago_default,
                          salario_minimo_diario::float, salario_maximo_diario::float,
                          aplica_bono_productividad, descripcion_reglas
                """
            ),
            {
                "nid": nivel_id,
                "nom": data.nombre_nivel.strip(),
                "tipo": data.tipo_pago_default,
                "smin": data.salario_minimo_diario,
                "smax": data.salario_maximo_diario,
                "bono": data.aplica_bono_productividad,
                "desc": data.descripcion_reglas,
            },
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Nivel del tabulador no encontrado.")
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="ACTUALIZAR_TABULADOR_SUELDOS",
        tipo_entidad="tabulador_niveles", id_entidad=str(nivel_id), datos_despues=updated,
    )
    await db.commit()
    return updated


# ============================================================================
# 5. POLITICAS DE AUMENTO, CALCULO DE INCREMENTOS, FINIQUITO LFT Y EXPEDIENTES
# ============================================================================


EXPEDIENTE_ACTIVO_DOCS = [
    "INE", "CURP", "CSF_RFC", "NSS_IMSS", "COMPROBANTE_DOMICILIO",
    "ACTA_NACIMIENTO", "CERTIFICADO_MEDICO", "CONTRATO_FIRMADO",
    "INDUCCION_PRIMUSGFS", "BENEFICIARIOS_ART501",
]


class PoliticaAumentoUpdateIn(BaseModel):
    nombre: str = Field(..., min_length=3, max_length=140)
    porcentaje_min_pct: float = Field(..., ge=0, le=100)
    porcentaje_max_pct: float = Field(..., ge=0, le=100)
    antiguedad_minima_meses: int = Field(0, ge=0)
    requiere_aprobacion_direccion: bool = True
    criterios: str = Field(..., min_length=5)


class RegistrarIncrementoIn(BaseModel):
    relacion_laboral_id: str
    politica_id: int
    salario_diario_anterior: float = Field(..., gt=0)
    porcentaje_aplicado: float = Field(..., gt=0, le=100)
    fecha_efectiva: date = Field(default_factory=date.today)
    motivo: str = Field(..., min_length=4)


class CalcularFiniquitoLftIn(BaseModel):
    relacion_laboral_id: str
    salario_diario: float = Field(..., gt=0)
    fecha_baja: date = Field(default_factory=date.today)
    dias_trabajados_pendientes: float = Field(0.0, ge=0, le=31)
    causa_baja: str = Field(
        "RENUNCIA_VOLUNTARIA",
        pattern="^(RENUNCIA_VOLUNTARIA|TERMINO_TEMPORADA|DESPIDO_JUSTIFICADO|DESPIDO_INJUSTIFICADO)$",
    )
    descargar_pdf: bool = False


class ActualizarExpedienteTrabajadorIn(BaseModel):
    tipo_documento: str = Field(
        ...,
        pattern="^(INE|CURP|CSF_RFC|NSS_IMSS|COMPROBANTE_DOMICILIO|ACTA_NACIMIENTO|CERTIFICADO_MEDICO|CONTRATO_FIRMADO|INDUCCION_PRIMUSGFS|BENEFICIARIOS_ART501)$",
    )
    estatus: str = Field(..., pattern="^(PENDIENTE|RECIBIDO|VALIDADO|NO_APLICA)$")
    observaciones: Optional[str] = None


def _dias_vacaciones_lft_dignas(anios_antiguedad: float) -> int:
    """Tabla LFT Mexico Vacaciones Dignas (Art. 76 vigente)."""
    if anios_antiguedad <= 1:
        return 12
    if anios_antiguedad <= 2:
        return 14
    if anios_antiguedad <= 3:
        return 16
    if anios_antiguedad <= 4:
        return 18
    if anios_antiguedad <= 5:
        return 20
    return 22


@rh_router.get("/personal/politicas-aumento")
async def listar_politicas_aumento(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id, codigo_politica, nombre, empresa_aplicable, tipo_incremento,
                       porcentaje_min_pct::float, porcentaje_max_pct::float,
                       antiguedad_minima_meses, requiere_aprobacion_direccion, criterios, activo
                FROM politicas_aumento_salarial
                WHERE activo = TRUE
                ORDER BY id
                """
            )
        )
    ]
    return {"count": len(rows), "items": rows}


@rh_router.put("/personal/politicas-aumento/{politica_id}")
async def actualizar_politica_aumento(
    politica_id: int,
    data: PoliticaAumentoUpdateIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    if data.porcentaje_max_pct < data.porcentaje_min_pct:
        raise HTTPException(status_code=422, detail="El porcentaje máximo no puede ser menor al mínimo.")
    row = (
        await db.execute(
            text(
                """
                UPDATE politicas_aumento_salarial
                   SET nombre = :nom,
                       porcentaje_min_pct = :pmin,
                       porcentaje_max_pct = :pmax,
                       antiguedad_minima_meses = :ant,
                       requiere_aprobacion_direccion = :req,
                       criterios = :crit,
                       actualizado_en = NOW()
                 WHERE id = :pid
                RETURNING id, codigo_politica, nombre, porcentaje_min_pct::float, porcentaje_max_pct::float,
                          antiguedad_minima_meses, requiere_aprobacion_direccion, criterios
                """
            ),
            {
                "pid": politica_id,
                "nom": data.nombre.strip(),
                "pmin": data.porcentaje_min_pct,
                "pmax": data.porcentaje_max_pct,
                "ant": data.antiguedad_minima_meses,
                "req": data.requiere_aprobacion_direccion,
                "crit": data.criterios.strip(),
            },
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Política de aumento no encontrada.")
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="ACTUALIZAR_POLITICA_AUMENTO",
        tipo_entidad="politicas_aumento_salarial", id_entidad=str(politica_id), datos_despues=updated,
    )
    await db.commit()
    return updated


@rh_router.get("/personal/incrementos")
async def listar_incrementos_salariales(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    h.id::text, h.relacion_laboral_id::text, rl.numero_empleado,
                    TRIM(p.nombre || ' ' || p.apellido_paterno) AS nombre_completo,
                    pol.codigo_politica, pol.nombre AS politica_nombre,
                    h.salario_diario_anterior::float, h.porcentaje_aplicado::float,
                    h.salario_diario_nuevo::float, h.diferencia_diaria::float,
                    h.impacto_mensual_estimado::float, h.fecha_efectiva::text,
                    h.motivo, h.estatus
                FROM historial_incrementos_salariales h
                JOIN relaciones_laborales rl ON rl.id = h.relacion_laboral_id
                JOIN personas p ON p.id = rl.persona_id
                JOIN politicas_aumento_salarial pol ON pol.id = h.politica_id
                ORDER BY h.creado_en DESC
                LIMIT 100
                """
            )
        )
    ]
    return {"count": len(rows), "items": rows}


@rh_router.post("/personal/incrementos", status_code=status.HTTP_201_CREATED)
async def calcular_y_registrar_incremento(
    data: RegistrarIncrementoIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    rid = _uuid(data.relacion_laboral_id, "relacion_laboral_id")
    rel = (
        await db.execute(
            text("SELECT id, empresa_id, numero_empleado FROM relaciones_laborales WHERE id = CAST(:rid AS UUID)"),
            {"rid": rid},
        )
    ).mappings().first()
    if not rel:
        raise HTTPException(status_code=404, detail="Relación laboral no encontrada.")

    pol = (
        await db.execute(
            text("SELECT * FROM politicas_aumento_salarial WHERE id = :pid AND activo = TRUE"),
            {"pid": data.politica_id},
        )
    ).mappings().first()
    if not pol:
        raise HTTPException(status_code=404, detail="Política de aumento no encontrada.")

    sal_ant = Decimal(str(data.salario_diario_anterior)).quantize(Decimal("0.01"))
    pct = Decimal(str(data.porcentaje_aplicado)).quantize(Decimal("0.01"))
    sal_nvo = (sal_ant * (Decimal("1") + pct / Decimal("100"))).quantize(Decimal("0.01"))
    dif_diaria = (sal_nvo - sal_ant).quantize(Decimal("0.01"))
    impacto_mensual = (dif_diaria * Decimal("30.4")).quantize(Decimal("0.01"))

    fuera_rango = (pct < Decimal(str(pol["porcentaje_min_pct"]))) or (pct > Decimal(str(pol["porcentaje_max_pct"])))
    estatus_calc = "PROPUESTO" if (pol["requiere_aprobacion_direccion"] or fuera_rango) else "APROBADO"

    row = (
        await db.execute(
            text(
                """
                INSERT INTO historial_incrementos_salariales (
                    relacion_laboral_id, politica_id, salario_diario_anterior, porcentaje_aplicado,
                    salario_diario_nuevo, diferencia_diaria, impacto_mensual_estimado,
                    fecha_efectiva, motivo, estatus, registrado_por_usuario_id
                ) VALUES (
                    CAST(:rid AS UUID), :pid, :sant, :pct,
                    :snvo, :dif, :imp, :fef, :mot, :est, CAST(:uid AS UUID)
                )
                RETURNING
                    id::text, salario_diario_anterior::float, porcentaje_aplicado::float,
                    salario_diario_nuevo::float, diferencia_diaria::float,
                    impacto_mensual_estimado::float, fecha_efectiva::text, estatus
                """
            ),
            {
                "rid": rid,
                "pid": data.politica_id,
                "sant": sal_ant,
                "pct": pct,
                "snvo": sal_nvo,
                "dif": dif_diaria,
                "imp": impacto_mensual,
                "fef": data.fecha_efectiva,
                "mot": data.motivo.strip(),
                "est": estatus_calc,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = dict(row)
    created["fuera_de_rango_politica"] = fuera_rango
    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="REGISTRAR_INCREMENTO_SALARIAL",
        tipo_entidad="historial_incrementos_salariales", id_entidad=created["id"],
        empresa_id=rel["empresa_id"], datos_despues=created,
    )
    await db.commit()
    return created


@rh_router.post("/personal/finiquitos/calcular")
async def calcular_finiquito_lft(
    data: CalcularFiniquitoLftIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rid = _uuid(data.relacion_laboral_id, "relacion_laboral_id")
    rel = (
        await db.execute(
            text(
                """
                SELECT rl.numero_empleado, rl.fecha_ingreso, e.razon_social,
                       TRIM(p.nombre || ' ' || p.apellido_paterno || ' ' || COALESCE(p.apellido_materno, '')) AS nombre_completo,
                       p.curp, pu.titulo AS puesto
                FROM relaciones_laborales rl
                JOIN personas p ON p.id = rl.persona_id
                JOIN empresas e ON e.id = rl.empresa_id
                JOIN puestos pu ON pu.id = rl.puesto_nominal_id
                WHERE rl.id = CAST(:rid AS UUID)
                """
            ),
            {"rid": rid},
        )
    ).mappings().first()
    if not rel:
        raise HTTPException(status_code=404, detail="Relación laboral no encontrada.")

    dias_antiguedad = max((data.fecha_baja - rel["fecha_ingreso"]).days, 1)
    anios_antiguedad = round(dias_antiguedad / 365.0, 4)

    inicio_anio = date(data.fecha_baja.year, 1, 1)
    dias_anio_actual = max((data.fecha_baja - max(rel["fecha_ingreso"], inicio_anio)).days + 1, 1)
    proporcion_anio = min(dias_anio_actual / 365.0, 1.0)

    sd = Decimal(str(data.salario_diario))
    pago_dias_pendientes = (sd * Decimal(str(data.dias_trabajados_pendientes))).quantize(Decimal("0.01"))
    aguinaldo_prop = (sd * Decimal("15") * Decimal(str(proporcion_anio))).quantize(Decimal("0.01"))

    dias_vac_anual = _dias_vacaciones_lft_dignas(anios_antiguedad)
    vacaciones_prop = (sd * Decimal(str(dias_vac_anual)) * Decimal(str(proporcion_anio))).quantize(Decimal("0.01"))
    prima_vacacional = (vacaciones_prop * Decimal("0.25")).quantize(Decimal("0.01"))

    indemnizacion_90d = Decimal("0.00")
    prima_antiguedad = Decimal("0.00")
    if data.causa_baja == "DESPIDO_INJUSTIFICADO":
        indemnizacion_90d = (sd * Decimal("90")).quantize(Decimal("0.01"))
        prima_antiguedad = (sd * Decimal("12") * Decimal(str(anios_antiguedad))).quantize(Decimal("0.01"))

    total_neto = (
        pago_dias_pendientes + aguinaldo_prop + vacaciones_prop + prima_vacacional + indemnizacion_90d + prima_antiguedad
    ).quantize(Decimal("0.01"))

    result = {
        "relacion_laboral_id": rid,
        "numero_empleado": rel["numero_empleado"],
        "nombre_completo": rel["nombre_completo"],
        "curp": rel["curp"],
        "empresa": rel["razon_social"],
        "puesto": rel["puesto"],
        "fecha_ingreso": rel["fecha_ingreso"].isoformat(),
        "fecha_baja": data.fecha_baja.isoformat(),
        "dias_antiguedad": dias_antiguedad,
        "causa_baja": data.causa_baja,
        "salario_diario": float(sd),
        "desglose": {
            "dias_trabajados_pendientes": float(pago_dias_pendientes),
            "aguinaldo_proporcional_15d": float(aguinaldo_prop),
            "vacaciones_proporcionales_lft": float(vacaciones_prop),
            "prima_vacacional_25_pct": float(prima_vacacional),
            "indemnizacion_90_dias": float(indemnizacion_90d),
            "prima_antiguedad_12d_anio": float(prima_antiguedad),
        },
        "total_finiquito_mxn": float(total_neto),
    }

    if data.descargar_pdf:
        d = result["desglose"]
        lines = [
            f"CALCULO DE FINIQUITO / LIQUIDACION LFT MEXICO - {rel['numero_empleado']}",
            f"Empresa: {rel['razon_social']}",
            f"Trabajador: {rel['nombre_completo']} | CURP: {rel['curp']}",
            f"Puesto: {rel['puesto']} | Causa: {data.causa_baja}",
            f"Fecha Ingreso: {result['fecha_ingreso']} | Fecha Baja: {result['fecha_baja']} ({dias_antiguedad} dias)",
            f"Salario Diario Base: ${float(sd):,.2f} MXN",
            "",
            "DESGLOSE DE CONCEPTOS (MXN):",
            f"  - Dias trabajados pendientes:       ${d['dias_trabajados_pendientes']:,.2f}",
            f"  - Aguinaldo proporcional (15 d):    ${d['aguinaldo_proporcional_15d']:,.2f}",
            f"  - Vacaciones dignas ({dias_vac_anual} d/anio):    ${d['vacaciones_proporcionales_lft']:,.2f}",
            f"  - Prima vacacional (25%):           ${d['prima_vacacional_25_pct']:,.2f}",
            f"  - Indemnizacion 90 dias:            ${d['indemnizacion_90_dias']:,.2f}",
            f"  - Prima de antiguedad (12 d/anio):  ${d['prima_antiguedad_12d_anio']:,.2f}",
            "",
            f"TOTAL NETO ESTIMADO A PAGAR:          ${result['total_finiquito_mxn']:,.2f} MXN",
        ]
        pdf_bytes = build_pdf_bytes(f"Finiquito LFT {rel['numero_empleado']}", "\n".join(lines))
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="Finiquito_LFT_{rel["numero_empleado"]}.pdf"'},
        )

    return result


@rh_router.get("/personal/plantilla/{relacion_id}/expediente")
async def obtener_expediente_trabajador(
    relacion_id: str,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rid = _uuid(relacion_id, "relacion_id")
    for doc_tipo in EXPEDIENTE_ACTIVO_DOCS:
        await db.execute(
            text(
                """
                INSERT INTO expedientes_trabajadores_docs (relacion_laboral_id, tipo_documento, estatus)
                VALUES (CAST(:rid AS UUID), :tdoc, 'PENDIENTE')
                ON CONFLICT (relacion_laboral_id, tipo_documento) DO NOTHING
                """
            ),
            {"rid": rid, "tdoc": doc_tipo},
        )
    await db.commit()

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id::text, tipo_documento, estatus, observaciones, actualizado_en::text
                FROM expedientes_trabajadores_docs
                WHERE relacion_laboral_id = CAST(:rid AS UUID)
                ORDER BY tipo_documento
                """
            ),
            {"rid": rid},
        )
    ]
    validados = sum(1 for r in rows if r["estatus"] in ("VALIDADO", "NO_APLICA"))
    pct = round((validados / len(rows)) * 100.0, 1) if rows else 0.0
    return {"relacion_laboral_id": rid, "cumplimiento_pct": pct, "documentos": rows}


@rh_router.put("/personal/plantilla/{relacion_id}/expediente")
async def actualizar_documento_expediente_trabajador(
    relacion_id: str,
    data: ActualizarExpedienteTrabajadorIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rid = _uuid(relacion_id, "relacion_id")
    row = (
        await db.execute(
            text(
                """
                INSERT INTO expedientes_trabajadores_docs (
                    relacion_laboral_id, tipo_documento, estatus, observaciones, actualizado_por_usuario_id, actualizado_en
                ) VALUES (
                    CAST(:rid AS UUID), :tdoc, :est, :obs, CAST(:uid AS UUID), NOW()
                )
                ON CONFLICT (relacion_laboral_id, tipo_documento) DO UPDATE SET
                    estatus = EXCLUDED.estatus,
                    observaciones = COALESCE(EXCLUDED.observaciones, expedientes_trabajadores_docs.observaciones),
                    actualizado_por_usuario_id = CAST(:uid AS UUID),
                    actualizado_en = NOW()
                RETURNING id::text, tipo_documento, estatus, observaciones
                """
            ),
            {"rid": rid, "tdoc": data.tipo_documento, "est": data.estatus, "obs": data.observaciones, "uid": actor.usuario_id},
        )
    ).mappings().first()
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="ACTUALIZAR_EXPEDIENTE_TRABAJADOR",
        tipo_entidad="expedientes_trabajadores_docs", id_entidad=updated["id"], datos_despues=updated,
    )
    await db.commit()
    return updated


class CompletarDatosCosechador2026In(BaseModel):
    telefono: Optional[str] = Field(None, max_length=30)
    curp: Optional[str] = Field(None, max_length=24)
    notas_rh: Optional[str] = None


@rh_router.get("/ranking-cosechadores-2026")
async def listar_ranking_cosechadores_2026(
    filtro: str = Query(
        "TODOS",
        pattern="^(TODOS|POR_RECLUTAR|ACTIVOS|CON_ABANDONO|FALTAN_DATOS|DOMINGOS)$",
    ),
    q: Optional[str] = Query(None, max_length=120),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    h.id::text,
                    h.ciclo,
                    h.cultivo,
                    h.etapa,
                    h.ranking_posicion,
                    h.merqry_id,
                    COALESCE(h.curp, s.curp, p.curp) AS curp,
                    h.curp_observacion,
                    h.puesto_historico,
                    h.es_abandono,
                    h.nombre_completo,
                    h.cajas_por_semana_json,
                    h.total_cajas::float AS total_cajas,
                    h.semanas_activas,
                    h.primera_semana,
                    h.ultima_semana,
                    h.promedio_semanal::float AS promedio_semanal,
                    h.mejor_semana,
                    h.max_cajas_semana::float AS max_cajas_semana,
                    h.domingos_trabajados,
                    h.cajas_en_domingos::float AS cajas_en_domingos,
                    h.dias_trabajados_muestra,
                    h.descansos_faltas_muestra,
                    h.promedio_cajas_dia::float AS promedio_cajas_dia,
                    h.cumple_meta_14_dia,
                    h.score_recontratacion,
                    h.recomendacion_rh,
                    h.documentos_cargados,
                    h.persona_id::text AS persona_id,
                    h.solicitud_id::text AS solicitud_id,
                    s.folio AS solicitud_folio,
                    s.estado AS solicitud_estado,
                    COALESCE(p.telefono, s.telefono, '') AS telefono,
                    h.estatus_cruce,
                    h.datos_faltantes_json,
                    h.prioridad_reclutamiento,
                    h.notas_rh
                FROM rh_historial_cosechadores_2026 h
                LEFT JOIN solicitudes_empleo s ON s.id = h.solicitud_id
                LEFT JOIN personas p ON p.id = h.persona_id
                ORDER BY
                    CASE WHEN h.es_abandono THEN 2 WHEN h.persona_id IS NOT NULL THEN 1 ELSE 0 END ASC,
                    h.score_recontratacion DESC,
                    h.total_cajas DESC
                """
            )
        )
    ]

    historico_semanal = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    etapa,
                    semana_iso,
                    cajas_nacional_6oz::float AS cajas_nacional_6oz,
                    cajas_exportacion_6oz::float AS cajas_exportacion_6oz,
                    cajas_exportacion_12oz::float AS cajas_exportacion_12oz,
                    total_cajas_real::float AS total_cajas_real,
                    cajas_proyectadas::float AS cajas_proyectadas,
                    meta_cajas_jornada_8h::float AS meta_cajas_jornada_8h
                FROM prod_historico_cosecha_semanal_2026
                ORDER BY etapa ASC, semana_iso ASC
                """
            )
        )
    ]

    resumen = {
        "total_cosechadores": len(rows),
        "activos_en_plantilla": sum(1 for r in rows if r["persona_id"] and not r["es_abandono"]),
        "por_reclutar_estrellas": sum(
            1 for r in rows if not r["persona_id"] and not r["es_abandono"] and r["recomendacion_rh"] == "LLAMAR_YA_TOP"
        ),
        "por_reclutar_total": sum(1 for r in rows if not r["persona_id"] and not r["es_abandono"]),
        "trabajaron_domingos": sum(1 for r in rows if (r["domingos_trabajados"] or 0) > 0),
        "alertas_abandono": sum(1 for r in rows if r["es_abandono"]),
        "faltan_datos": sum(1 for r in rows if len(r["datos_faltantes_json"] or []) > 0),
        "total_cajas_primocana": round(sum(float(r["total_cajas"] or 0) for r in rows), 2),
        "meta_tabulador_8h_cajas": 14.0,
    }

    filtered = rows
    if filtro == "POR_RECLUTAR":
        filtered = [r for r in filtered if not r["persona_id"] and not r["es_abandono"]]
    elif filtro == "ACTIVOS":
        filtered = [r for r in filtered if r["persona_id"]]
    elif filtro == "CON_ABANDONO":
        filtered = [r for r in filtered if r["es_abandono"]]
    elif filtro == "FALTAN_DATOS":
        filtered = [r for r in filtered if len(r["datos_faltantes_json"] or []) > 0]
    elif filtro == "DOMINGOS":
        filtered = [r for r in filtered if (r["domingos_trabajados"] or 0) > 0]

    if q and q.strip():
        needle = q.strip().upper()
        filtered = [
            r
            for r in filtered
            if needle in (r["nombre_completo"] or "").upper()
            or needle in (r["curp"] or "").upper()
            or needle in (r["merqry_id"] or "").upper()
            or needle in (r["puesto_historico"] or "").upper()
        ]

    return {
        "resumen": resumen,
        "semanas_clave": [f"S{s:02d}" for s in range(22, 38)],
        "historico_semanal": historico_semanal,
        "items": filtered,
    }


@rh_router.patch("/ranking-cosechadores-2026/{item_id}/completar-datos")
async def completar_datos_cosechador_2026(
    item_id: str,
    data: CompletarDatosCosechador2026In,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    iid = _uuid(item_id, "item_id")
    current = (
        await db.execute(
            text(
                """
                SELECT id::text, curp, curp_observacion, solicitud_id::text AS solicitud_id,
                       datos_faltantes_json, notas_rh
                FROM rh_historial_cosechadores_2026
                WHERE id = CAST(:iid AS UUID)
                """
            ),
            {"iid": iid},
        )
    ).mappings().first()
    if not current:
        raise HTTPException(status_code=404, detail="Registro de cosechador 2026 no encontrado.")

    curp_clean = data.curp.strip().upper() if data.curp and data.curp.strip() else current["curp"]
    if curp_clean and not CURP_REGEX.match(curp_clean):
        raise HTTPException(status_code=422, detail="La CURP debe tener 18 caracteres con formato oficial mexicano.")

    tel_clean = data.telefono.strip() if data.telefono and data.telefono.strip() else None
    faltantes = list(current["datos_faltantes_json"] or [])
    if curp_clean and "CURP" in faltantes:
        faltantes.remove("CURP")
    if tel_clean and tel_clean.upper() != "PENDIENTE" and "TELEFONO" in faltantes:
        faltantes.remove("TELEFONO")

    await db.execute(
        text(
            """
            UPDATE rh_historial_cosechadores_2026
            SET curp = :curp,
                curp_observacion = :curp_obs,
                datos_faltantes_json = CAST(:faltantes AS jsonb),
                notas_rh = COALESCE(:notas, notas_rh),
                actualizado_en = now()
            WHERE id = CAST(:iid AS UUID)
            """
        ),
        {
            "curp": curp_clean,
            "curp_obs": None if curp_clean else current.get("curp_observacion"),
            "faltantes": json.dumps(faltantes),
            "notas": data.notas_rh,
            "iid": iid,
        },
    )

    if current["solicitud_id"]:
        await db.execute(
            text(
                """
                UPDATE solicitudes_empleo
                SET telefono = COALESCE(:tel, telefono),
                    curp = COALESCE(:curp, curp),
                    observaciones = COALESCE(:notas, observaciones),
                    actualizado_en = now()
                WHERE id = CAST(:sid AS UUID)
                """
            ),
            {
                "tel": tel_clean,
                "curp": curp_clean,
                "notas": data.notas_rh,
                "sid": current["solicitud_id"],
            },
        )

    await registrar_auditoria(
        db,
        actor,
        modulo="rh_reclutamiento",
        accion="COMPLETAR_DATOS_COSECHADOR_2026",
        tipo_entidad="rh_historial_cosechadores_2026",
        id_entidad=iid,
        datos_despues={"curp": curp_clean, "telefono": tel_clean, "datos_faltantes": faltantes},
    )
    await db.commit()
    return {
        "id": iid,
        "curp": curp_clean,
        "telefono": tel_clean,
        "datos_faltantes_json": faltantes,
    }


class RegistrarGoceVacacionesIn(BaseModel):
    dias_tomados_imss: Optional[float] = Field(None, ge=0, le=60)
    dias_tomados_especial: Optional[float] = Field(None, ge=0, le=60)
    dias_pendientes_imss: Optional[float] = Field(None, ge=0, le=60)
    dias_pendientes_especial: Optional[float] = Field(None, ge=0, le=60)
    notas: Optional[str] = None


@rh_router.get("/vacaciones-saldos")
async def listar_saldos_vacaciones(
    filtro: str = Query("TODOS", pattern="^(TODOS|CON_ESPECIAL|CON_IMSS|PROPORCIONAL)$"),
    q: Optional[str] = Query(None, max_length=120),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    id::text,
                    persona_id::text AS persona_id,
                    empresa_clave,
                    merqry_id,
                    nombre_completo,
                    puesto,
                    area,
                    fecha_ingreso_especial::text,
                    fecha_baja_especial::text,
                    dias_pendientes_especial::float AS dias_pendientes_especial,
                    dias_tomados_especial::float AS dias_tomados_especial,
                    GREATEST(dias_pendientes_especial - dias_tomados_especial, 0)::float AS saldo_especial,
                    fecha_alta_imss::text,
                    dias_pendientes_imss::float AS dias_pendientes_imss,
                    dias_tomados_imss::float AS dias_tomados_imss,
                    GREATEST(dias_pendientes_imss - dias_tomados_imss, 0)::float AS saldo_imss,
                    es_proporcional_imss,
                    origen_carga,
                    notas
                FROM rh_saldos_vacaciones
                ORDER BY empresa_clave ASC, nombre_completo ASC
                """
            )
        )
    ]

    resumen = {
        "total_personas": len(rows),
        "saldo_total_imss": round(sum(float(r["saldo_imss"] or 0) for r in rows), 2),
        "saldo_total_especial": round(sum(float(r["saldo_especial"] or 0) for r in rows), 2),
        "con_saldo_especial": sum(1 for r in rows if float(r["saldo_especial"] or 0) > 0),
        "proporcionales_imss": sum(1 for r in rows if r["es_proporcional_imss"]),
    }

    filtered = rows
    if filtro == "CON_ESPECIAL":
        filtered = [r for r in filtered if float(r["saldo_especial"] or 0) > 0]
    elif filtro == "CON_IMSS":
        filtered = [r for r in filtered if float(r["saldo_imss"] or 0) > 0]
    elif filtro == "PROPORCIONAL":
        filtered = [r for r in filtered if r["es_proporcional_imss"]]

    if q and q.strip():
        needle = q.strip().upper()
        filtered = [
            r
            for r in filtered
            if needle in (r["nombre_completo"] or "").upper()
            or needle in (r["merqry_id"] or "").upper()
            or needle in (r["area"] or "").upper()
        ]

    return {"resumen": resumen, "items": filtered}


@rh_router.patch("/vacaciones-saldos/{saldo_id}/registrar-goce")
async def registrar_goce_vacaciones(
    saldo_id: str,
    data: RegistrarGoceVacacionesIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    sid = _uuid(saldo_id, "saldo_id")
    row = (
        await db.execute(
            text(
                """
                UPDATE rh_saldos_vacaciones
                SET dias_tomados_imss = COALESCE(:dti, dias_tomados_imss),
                    dias_tomados_especial = COALESCE(:dte, dias_tomados_especial),
                    dias_pendientes_imss = COALESCE(:dpi, dias_pendientes_imss),
                    dias_pendientes_especial = COALESCE(:dpe, dias_pendientes_especial),
                    notas = COALESCE(:notas, notas),
                    actualizado_en = now()
                WHERE id = CAST(:sid AS UUID)
                RETURNING id::text,
                          dias_pendientes_imss::float AS dias_pendientes_imss,
                          dias_tomados_imss::float AS dias_tomados_imss,
                          GREATEST(dias_pendientes_imss - dias_tomados_imss, 0)::float AS saldo_imss,
                          dias_pendientes_especial::float AS dias_pendientes_especial,
                          dias_tomados_especial::float AS dias_tomados_especial,
                          GREATEST(dias_pendientes_especial - dias_tomados_especial, 0)::float AS saldo_especial
                """
            ),
            {
                "dti": data.dias_tomados_imss,
                "dte": data.dias_tomados_especial,
                "dpi": data.dias_pendientes_imss,
                "dpe": data.dias_pendientes_especial,
                "notas": data.notas,
                "sid": sid,
            },
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Registro de saldo de vacaciones no encontrado.")
    updated = dict(row)
    await registrar_auditoria(
        db,
        actor,
        modulo="rh_reclutamiento",
        accion="ACTUALIZAR_SALDO_VACACIONES",
        tipo_entidad="rh_saldos_vacaciones",
        id_entidad=sid,
        datos_despues=updated,
    )
    await db.commit()
    return updated


@rh_router.get("/buzon/estado")
async def obtener_estado_buzon_web(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
):
    from app.modules.rh_reclutamiento.buzon_sync import get_buzon_sync_status

    return get_buzon_sync_status()


@rh_router.post("/buzon/sincronizar")
async def sincronizar_buzon_web_manual(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    from app.modules.rh_reclutamiento.buzon_sync import sincronizar_buzon_web

    res = await sincronizar_buzon_web(db)
    await registrar_auditoria(
        db,
        actor,
        modulo="rh_reclutamiento",
        accion="SINCRONIZAR_BUZON_WEB_24_7",
        tipo_entidad="buzon_web_reclutamiento",
        id_entidad="cpanel",
        datos_despues=res,
    )
    await db.commit()
    return res


# ============================================================================
# SEGUIMIENTO DE FIRMAS, REQUISICIONES (F01-F02) Y PRESTAMOS (F15)
# ============================================================================


class ActualizarSeguimientoFirmaIn(BaseModel):
    estatus_firma: str = Field(..., pattern="^(GENERADO|FIRMADO|DEVUELTO_CERRADO|OBSERVADO)$")
    fecha_firma: Optional[date] = None
    observaciones_seguimiento: Optional[str] = None


class CrearRequisicionIn(BaseModel):
    empresa_clave: str = Field("NFA", pattern="^(NFA|BIO)$")
    area_funcional: str = Field(..., pattern=AREAS_PATTERN)
    puesto_nombre: str = Field(..., min_length=2, max_length=140)
    cantidad_vacantes: int = Field(1, ge=1, le=500)
    circuito_pago: str = Field("IMSS_MERQRY", pattern="^(IMSS_MERQRY|ESPECIAL_CONTABILIDAD)$")
    esquema_pago: str = Field("DESTAJO", pattern=ESQUEMAS_PATTERN)
    justificacion: Optional[str] = None


class ActualizarEstatusRequisicionIn(BaseModel):
    estatus: str = Field(
        ...,
        pattern="^(PENDIENTE_AUTORIZACION|AUTORIZADA|EN_RECLUTAMIENTO|CUBIERTA|RECHAZADA)$",
    )


class CrearPrestamoIn(BaseModel):
    relacion_laboral_id: Optional[str] = None
    trabajador_nombre: str = Field(..., min_length=3, max_length=160)
    circuito_pago: str = Field("IMSS_MERQRY", pattern="^(IMSS_MERQRY|ESPECIAL_CONTABILIDAD)$")
    monto_solicitado_mxn: float = Field(..., gt=0, le=200000)
    plazo_semanas: int = Field(4, ge=1, le=52)
    motivo: Optional[str] = None


class AccionPrestamoIn(BaseModel):
    accion: str = Field(..., pattern="^(APROBAR|RECHAZAR|ABONAR|LIQUIDAR)$")
    monto_abono_mxn: Optional[float] = Field(None, gt=0)


@rh_router.get("/documentos-emitidos/seguimiento")
async def listar_seguimiento_firmas_rh(
    estatus_firma: Optional[str] = Query(None),
    limit: int = Query(120, ge=1, le=300),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["1=1"]
    params: Dict[str, Any] = {"lim": limit}
    if estatus_firma and estatus_firma != "TODOS":
        clauses.append("COALESCE(d.estatus_firma, 'GENERADO') = :ef")
        params["ef"] = estatus_firma.strip().upper()

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT
                    d.id::text, d.codigo_plantilla, d.version_plantilla, d.titulo_documento,
                    COALESCE(d.estatus_firma, 'GENERADO') AS estatus_firma,
                    d.fecha_firma::text, d.observaciones_seguimiento, d.emitido_en::text,
                    s.folio AS folio_solicitud, s.nombre_completo, s.area_interes
                FROM documentos_emitidos_rh d
                JOIN solicitudes_empleo s ON s.id = d.solicitud_id
                WHERE {' AND '.join(clauses)}
                ORDER BY (COALESCE(d.estatus_firma, 'GENERADO') = 'GENERADO') DESC, d.emitido_en DESC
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
                    COUNT(*) FILTER (WHERE COALESCE(estatus_firma, 'GENERADO') = 'GENERADO') AS pendientes_firma,
                    COUNT(*) FILTER (WHERE estatus_firma = 'FIRMADO') AS firmados,
                    COUNT(*) FILTER (WHERE estatus_firma = 'DEVUELTO_CERRADO') AS devueltos_cerrados,
                    COUNT(*) FILTER (WHERE estatus_firma = 'OBSERVADO') AS observados
                FROM documentos_emitidos_rh
                """
            )
        )
    ).mappings().first()
    return {"resumen": dict(resumen) if resumen else {}, "count": len(rows), "items": rows}


@rh_router.patch("/documentos-emitidos/{doc_id}/seguimiento")
async def actualizar_seguimiento_firma_doc(
    doc_id: str,
    data: ActualizarSeguimientoFirmaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    did = _uuid(doc_id, "doc_id")
    ffirma = data.fecha_firma or (date.today() if data.estatus_firma in ("FIRMADO", "DEVUELTO_CERRADO") else None)
    row = (
        await db.execute(
            text(
                """
                UPDATE documentos_emitidos_rh
                   SET estatus_firma = CAST(:ef AS VARCHAR),
                       fecha_firma = COALESCE(:ff, fecha_firma),
                       observaciones_seguimiento = COALESCE(:obs, observaciones_seguimiento)
                 WHERE id = CAST(:did AS UUID)
                RETURNING id::text, codigo_plantilla, estatus_firma, fecha_firma::text, observaciones_seguimiento
                """
            ),
            {"did": did, "ef": data.estatus_firma, "ff": ffirma, "obs": data.observaciones_seguimiento},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Documento emitido no encontrado.")
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="SEGUIMIENTO_FIRMA_DOC",
        tipo_entidad="documentos_emitidos_rh", id_entidad=did, datos_despues=updated,
    )
    await db.commit()
    return updated


@rh_router.get("/requisiciones")
async def listar_requisiciones_rh(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    id::text, folio, empresa_clave, area_funcional, puesto_nombre,
                    cantidad_vacantes, circuito_pago, esquema_pago, justificacion,
                    solicitante_nombre, estatus, autorizado_por_nombre,
                    autorizado_en::text, creado_en::text
                FROM rh_requisiciones_personal
                ORDER BY (estatus = 'PENDIENTE_AUTORIZACION') DESC, creado_en DESC
                LIMIT 120
                """
            )
        )
    ]
    return {"count": len(rows), "items": rows}


@rh_router.post("/requisiciones", status_code=status.HTTP_201_CREATED)
async def crear_requisicion_rh(
    data: CrearRequisicionIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    folio = f"REQ-{date.today().strftime('%Y%m%d')}-{uuid.uuid4().hex[:4].upper()}"
    sol_nom = (actor.nombre_completo or actor.username).strip()
    row = (
        await db.execute(
            text(
                """
                INSERT INTO rh_requisiciones_personal (
                    folio, empresa_clave, area_funcional, puesto_nombre, cantidad_vacantes,
                    circuito_pago, esquema_pago, justificacion, solicitante_nombre, estatus
                ) VALUES (
                    :folio, :emp, :area, :puesto, :cant,
                    :circ, :esq, :just, :sol, 'PENDIENTE_AUTORIZACION'
                )
                RETURNING id::text, folio, empresa_clave, area_funcional, puesto_nombre,
                          cantidad_vacantes, circuito_pago, esquema_pago, estatus, creado_en::text
                """
            ),
            {
                "folio": folio,
                "emp": data.empresa_clave,
                "area": data.area_funcional,
                "puesto": data.puesto_nombre.strip(),
                "cant": data.cantidad_vacantes,
                "circ": data.circuito_pago,
                "esq": data.esquema_pago,
                "just": data.justificacion,
                "sol": sol_nom,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="CREAR_REQUISICION_F01",
        tipo_entidad="rh_requisiciones_personal", id_entidad=created["id"], datos_despues=created,
    )
    await db.commit()
    return created


@rh_router.patch("/requisiciones/{req_id}/estatus")
async def actualizar_estatus_requisicion(
    req_id: str,
    data: ActualizarEstatusRequisicionIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rid = _uuid(req_id, "req_id")
    aut_nom = (actor.nombre_completo or actor.username).strip()
    row = (
        await db.execute(
            text(
                """
                UPDATE rh_requisiciones_personal
                   SET estatus = CAST(:est AS VARCHAR),
                       autorizado_por_nombre = CASE WHEN CAST(:est AS VARCHAR) IN ('AUTORIZADA', 'RECHAZADA') THEN :anom ELSE autorizado_por_nombre END,
                       autorizado_en = CASE WHEN CAST(:est AS VARCHAR) IN ('AUTORIZADA', 'RECHAZADA') THEN NOW() ELSE autorizado_en END
                 WHERE id = CAST(:rid AS UUID)
                RETURNING id::text, folio, estatus, autorizado_por_nombre, autorizado_en::text
                """
            ),
            {"rid": rid, "est": data.estatus, "anom": aut_nom},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Requisición no encontrada.")
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="ACTUALIZAR_REQUISICION_F02",
        tipo_entidad="rh_requisiciones_personal", id_entidad=rid, datos_despues=updated,
    )
    await db.commit()
    return updated


@rh_router.get("/prestamos")
async def listar_prestamos_rh(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    id::text, folio, relacion_laboral_id::text, trabajador_nombre,
                    circuito_pago, monto_solicitado_mxn::float, plazo_semanas,
                    descuento_semanal_mxn::float, saldo_pendiente_mxn::float,
                    motivo, estatus, autorizado_por_nombre, creado_en::text
                FROM rh_prestamos_personal
                ORDER BY (estatus IN ('SOLICITADO', 'APROBADO', 'ACTIVO_DESCONTANDO')) DESC, creado_en DESC
                LIMIT 150
                """
            )
        )
    ]
    saldo_total_activo = round(
        sum(r["saldo_pendiente_mxn"] for r in rows if r["estatus"] in ("APROBADO", "ACTIVO_DESCONTANDO")),
        2,
    )
    return {
        "resumen": {
            "total": len(rows),
            "pendientes_autorizar": sum(1 for r in rows if r["estatus"] == "SOLICITADO"),
            "activos_con_saldo": sum(1 for r in rows if r["estatus"] in ("APROBADO", "ACTIVO_DESCONTANDO")),
            "saldo_total_por_cobrar_mxn": saldo_total_activo,
        },
        "items": rows,
    }


@rh_router.post("/prestamos", status_code=status.HTTP_201_CREATED)
async def crear_prestamo_rh(
    data: CrearPrestamoIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    folio = f"PRE-{date.today().strftime('%Y%m%d')}-{uuid.uuid4().hex[:4].upper()}"
    rid = _uuid(data.relacion_laboral_id, "relacion_laboral_id") if data.relacion_laboral_id else None
    desc_sem = round(data.monto_solicitado_mxn / max(1, data.plazo_semanas), 2)
    row = (
        await db.execute(
            text(
                """
                INSERT INTO rh_prestamos_personal (
                    folio, relacion_laboral_id, trabajador_nombre, circuito_pago,
                    monto_solicitado_mxn, plazo_semanas, descuento_semanal_mxn,
                    saldo_pendiente_mxn, motivo, estatus
                ) VALUES (
                    :folio, CAST(:rid AS UUID), :nom, :circ,
                    :monto, :plazo, :dsem,
                    :monto, :mot, 'SOLICITADO'
                )
                RETURNING id::text, folio, trabajador_nombre, circuito_pago,
                          monto_solicitado_mxn::float, plazo_semanas, descuento_semanal_mxn::float,
                          saldo_pendiente_mxn::float, estatus, creado_en::text
                """
            ),
            {
                "folio": folio,
                "rid": rid,
                "nom": data.trabajador_nombre.strip().upper(),
                "circ": data.circuito_pago,
                "monto": data.monto_solicitado_mxn,
                "plazo": data.plazo_semanas,
                "dsem": desc_sem,
                "mot": data.motivo,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion="SOLICITAR_PRESTAMO_F15",
        tipo_entidad="rh_prestamos_personal", id_entidad=created["id"], datos_despues=created,
    )
    await db.commit()
    return created


@rh_router.patch("/prestamos/{prestamo_id}/accion")
async def ejecutar_accion_prestamo_rh(
    prestamo_id: str,
    data: AccionPrestamoIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    pid = _uuid(prestamo_id, "prestamo_id")
    cur = (
        await db.execute(
            text("SELECT * FROM rh_prestamos_personal WHERE id = CAST(:pid AS UUID) FOR UPDATE"),
            {"pid": pid},
        )
    ).mappings().first()
    if not cur:
        raise HTTPException(status_code=404, detail="Préstamo no encontrado.")

    saldo = float(cur["saldo_pendiente_mxn"])
    estatus_nuevo = cur["estatus"]
    aut_nom = (actor.nombre_completo or actor.username).strip()

    if data.accion == "APROBAR":
        estatus_nuevo = "ACTIVO_DESCONTANDO"
    elif data.accion == "RECHAZAR":
        estatus_nuevo = "RECHAZADO"
        saldo = 0.0
    elif data.accion == "ABONAR":
        abono = data.monto_abono_mxn or float(cur["descuento_semanal_mxn"])
        saldo = round(max(0.0, saldo - abono), 2)
        estatus_nuevo = "LIQUIDADO" if saldo <= 0.01 else "ACTIVO_DESCONTANDO"
    elif data.accion == "LIQUIDAR":
        saldo = 0.0
        estatus_nuevo = "LIQUIDADO"

    row = (
        await db.execute(
            text(
                """
                UPDATE rh_prestamos_personal
                   SET estatus = CAST(:est AS VARCHAR),
                       saldo_pendiente_mxn = :saldo,
                       autorizado_por_nombre = COALESCE(autorizado_por_nombre, :anom)
                 WHERE id = CAST(:pid AS UUID)
                RETURNING id::text, folio, estatus, saldo_pendiente_mxn::float, autorizado_por_nombre
                """
            ),
            {"pid": pid, "est": estatus_nuevo, "saldo": saldo, "anom": aut_nom},
        )
    ).mappings().first()
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_reclutamiento", accion=f"PRESTAMO_{data.accion}",
        tipo_entidad="rh_prestamos_personal", id_entidad=pid, datos_despues=updated,
    )
    await db.commit()
    return updated
