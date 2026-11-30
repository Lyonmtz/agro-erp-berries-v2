"""
Router FastAPI Fase 14 — RH Integral (12 Puntos del Usuario):
  - Ficha 360° completa (emergencia, salud/alergias, multicultivo/comidas, exámenes, entrevistas, capacitaciones, docs, historial)
  - Carga y descarga real de archivos digitales en /app/uploads/expedientes/
  - Paquetes de entrevista por puesto + registro de respuestas + VoBo Dirección
  - Registro de capacitaciones por persona
  - Salario mínimo CONASAMI configurable por año (general y jornalero agrícola)
  - Proyector / Negociador de Finiquito (Percepciones - Deducciones = Neto + escenarios 15/30/45/90 días + PDF)
  - Plantilla Autorizada por Departamento con Presupuesto Semanal y Mensual (cruce con Curvas MO)
"""

import csv
from datetime import date, datetime
from decimal import Decimal
import io
import json
from pathlib import Path
import re
from typing import Any, Dict, List, Optional
import unicodedata
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile, status
import openpyxl
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.database import get_db
from app.core.doc_crypto import decrypt_doc_bytes, encrypt_doc_bytes
from app.core.security import AuthenticatedActor, require_permission
from app.modules.rh_reclutamiento.doc_engine import build_pdf_bytes

router = APIRouter(
    prefix="/api/v1/rh/integral",
    tags=["RH Integral 360°, Entrevistas, Capacitación y Presupuesto de Gente"],
)

UPLOAD_ROOT = Path("/app/uploads/expedientes")
ALLOWED_DOC_TYPES = {
    "INE", "CURP", "CSF_RFC", "NSS_IMSS", "COMPROBANTE_DOMICILIO",
    "ACTA_NACIMIENTO", "CERTIFICADO_MEDICO", "CONTRATO_FIRMADO",
    "INDUCCION_PRIMUSGFS", "BENEFICIARIOS_ART501",
}


def _uuid(raw: str, label: str) -> str:
    try:
        return str(uuid.UUID(raw))
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=404, detail=f"{label} inválido o no encontrado.") from exc


def _dias_vacaciones_lft(anios: float) -> int:
    if anios <= 1:
        return 12
    if anios <= 2:
        return 14
    if anios <= 3:
        return 16
    if anios <= 4:
        return 18
    if anios <= 5:
        return 20
    return 22


class FichaEmergenciaOperacionIn(BaseModel):
    contacto_emergencia_nombre: Optional[str] = Field(None, max_length=140)
    contacto_emergencia_parentesco: Optional[str] = Field(None, max_length=60)
    contacto_emergencia_telefono: Optional[str] = Field(None, max_length=30)
    tipo_sangre: Optional[str] = Field(None, max_length=10)
    alergias: Optional[str] = None
    condiciones_medicas: Optional[str] = None
    multicultivo_habilitado: bool = True
    cultivos_autorizados: List[str] = Field(default_factory=lambda: ["FRAMB", "ARAND", "FRESA"])
    actividades_autorizadas: List[str] = Field(default_factory=lambda: ["CULTURALES", "COSECHA"])
    aplica_calculo_comidas_destajo: bool = True


class RegistrarCapacitacionIn(BaseModel):
    curso_nombre: str = Field(..., min_length=3, max_length=160)
    categoria: str = Field("INOCUIDAD_PRIMUSGFS", max_length=40)
    fecha_curso: date = Field(default_factory=date.today)
    fecha_vencimiento: Optional[date] = None
    estatus: str = Field("COMPLETADA", pattern="^(COMPLETADA|PENDIENTE|VENCIDA)$")
    calificacion: Optional[float] = Field(None, ge=0, le=100)
    instructor: Optional[str] = Field(None, max_length=120)
    constancia_folio: Optional[str] = Field(None, max_length=60)
    observaciones: Optional[str] = None


class RespuestaEntrevistaItem(BaseModel):
    pregunta: str
    respuesta: str


class RegistrarEntrevistaIn(BaseModel):
    solicitud_id: str
    paquete_id: Optional[int] = None
    entrevistador_nombre: str = Field(..., min_length=3, max_length=140)
    fecha_entrevista: date = Field(default_factory=date.today)
    respuestas: List[RespuestaEntrevistaItem] = Field(default_factory=list)
    fortalezas: Optional[str] = None
    areas_oportunidad: Optional[str] = None
    recomendacion: str = Field("RECOMENDADO", pattern="^(RECOMENDADO|RECOMENDADO_CON_RESERVAS|NO_RECOMENDADO)$")


class VoBoEntrevistaIn(BaseModel):
    vobo_estatus: str = Field(..., pattern="^(APROBADO|RECHAZADO)$")
    vobo_notas: Optional[str] = None


class ActualizarPreguntasPaqueteIn(BaseModel):
    preguntas: List[str] = Field(..., min_length=5, max_length=25)
    criterios_aprobacion: Optional[str] = None


MINIMO_PREGUNTAS_RECOMENDADO = 5

PREGUNTAS_COMPLEMENTO_POR_AREA: Dict[str, List[str]] = {
    "COSECHA": [
        "¿Qué experiencia tienes cosechando berries (frambuesa, arándano, fresa) u otros cultivos delicados?",
        "¿Cómo aseguras el trato cuidadoso de la fruta para evitar magulladuras y rechazo en empaque?",
        "¿Conoces las reglas básicas de higiene e inocuidad en campo (lavado de manos, cero joyería, corte de uñas)?",
        "¿Tienes disponibilidad para trabajar esquema multicultivo (ej. arándano en la mañana y frambuesa en la tarde) o cambiar entre culturales y cosecha?",
        "¿Cómo te adaptas al pago por destajo (por caja) manteniendo la calidad exigida?",
        "¿Qué haces si detectas fruta dañada, plaga o fruta en mal estado dentro del surco?",
        "¿Tienes disponibilidad de horario en picos de cosecha y fines de semana?",
        "¿Requieres transporte de personal o alojamiento en villas? ¿Desde qué comunidad te trasladas?",
        "¿Cómo manejas el trabajo bajo temperaturas altas dentro de macrotúneles?",
        "¿Has trabajado anteriormente en este rancho o con otra agrícola de berries? ¿Cuál fue el motivo de salida?",
    ],
    "PRODUCCION": [
        "¿Qué experiencia tienes en labores culturales (poda, tutoreo, deshoje, raleo, trasplante) en invernadero o macrotúnel?",
        "¿Conoces el manejo de sustratos (fibra de coco, macetas, bolis) y sistemas de riego por goteo?",
        "¿Cómo identificas visualmente signos tempranos de plagas, enfermedades o estrés hídrico en la planta?",
        "¿Qué protocolos de seguridad sigues cuando hay aplicaciones fitosanitarias o restricciones de reentrada (PHI)?",
        "¿Cómo organizas tu jornada para cumplir metas diarias de líneas/túneles sin sacrificar calidad?",
        "¿Tienes disposición para apoyar en cosecha durante semanas pico cuando la operación lo requiera?",
        "¿Qué experiencia tienes registrando bitácoras o reportando incidencias al supervisor?",
        "¿Cómo reaccionas ante correcciones técnicas de agronomía o cambios de instrucción en campo?",
        "¿Cuentas con disponibilidad de horario y traslado puntual al inicio del turno?",
        "¿Cuál consideras que ha sido tu mayor logro o aprendizaje en trabajos agrícolas anteriores?",
    ],
    "MANTENIMIENTO": [
        "¿Qué experiencia práctica tienes en mantenimiento eléctrico, bombas de riego, plomería o soldadura?",
        "¿Conoces y aplicas procedimientos de bloqueo y etiquetado (LOTO) antes de intervenir equipos?",
        "¿Cómo diagnosticas una falla en un cabezal de fertirrigación, bomba o tablero eléctrico?",
        "¿Qué experiencia tienes en mantenimiento preventivo vs. correctivo y uso de órdenes de trabajo?",
        "¿Has trabajado con estructuras de macrotúneles, plásticos, mallas o cuartos fríos?",
        "¿Cómo priorizas varias fallas urgentes cuando producción y empaque piden atención al mismo tiempo?",
        "¿Qué equipo de protección personal (EPP) consideras indispensable para trabajos eléctricos o en altura?",
        "¿Sabes llevar control de refacciones, herramienta a cargo y requisiciones de almacén?",
        "¿Tienes disponibilidad para guardias o atención de emergencias fuera de horario en temporada pico?",
        "¿Cuéntanos de una falla compleja que resolviste y cómo evitaste que volviera a ocurrir?",
    ],
    "ADMINISTRATIVO": [
        "¿Qué experiencia tienes en puestos administrativos, operativos o de liderazgo en agroindustria o empresas similares?",
        "¿Cómo manejas indicadores (KPIs), presupuestos y control de costos en tu área de responsabilidad?",
        "¿Qué herramientas digitales, ERP, Excel o reportes manejas y a qué nivel?",
        "¿Describe una situación difícil con personal a tu cargo o clientes internos y cómo la resolviste?",
        "¿Cómo aseguras el cumplimiento de normas legales, fiscales, laborales o de inocuidad (PrimusGFS/LFT)?",
        "¿Cómo organizas tus prioridades durante semanas de alta carga operativa (cierres de nómina, auditorías, picos de embarque)?",
        "¿Qué controles implementas para evitar errores, fugas de información o retrasos en entregas?",
        "¿Cómo te comunicas y coordinas con áreas operativas de campo, empaque y dirección?",
        "¿Qué esperas lograr en los primeros 90 días si te integras al equipo?",
        "¿Cuál fue tu motivo de salida en tus últimos dos empleos y qué referencias podemos validar?",
    ],
}

PREGUNTAS_GENERALES_DEFAULT: List[str] = [
    "¿Cuál es tu experiencia previa relacionada con este puesto?",
    "¿Qué conoces sobre las reglas de inocuidad, seguridad e higiene en el trabajo?",
    "¿Cuál es tu disponibilidad de horario, turnos y traslado al centro de trabajo?",
    "¿Cómo manejas el trabajo en equipo y el seguimiento de instrucciones de tu supervisor?",
    "¿Cómo reaccionas bajo presión en semanas de alta demanda operativa?",
    "¿Has tenido alguna situación de conflicto en un empleo anterior y cómo la resolviste?",
    "¿Qué te motiva a postularte a esta empresa y qué buscas en el puesto?",
    "¿Qué habilidades técnicas o prácticas consideras que son tu mayor fortaleza?",
    "¿Qué áreas de oportunidad reconoces que te gustaría mejorar o capacitar?",
    "¿Cuál fue el motivo de salida de tu empleo anterior y cuándo podrías iniciar?",
]


def _asegurar_minimo_10_preguntas(area_funcional: Optional[str], existentes: Any) -> List[str]:
    base = [str(x).strip() for x in (existentes or []) if str(x).strip()]
    if len(base) >= 10:
        return base
    area_key = (area_funcional or "").strip().upper()
    pool = PREGUNTAS_COMPLEMENTO_POR_AREA.get(area_key, PREGUNTAS_GENERALES_DEFAULT)
    existentes_lower = {q.lower() for q in base}
    for q in pool + PREGUNTAS_GENERALES_DEFAULT:
        if len(base) >= 10:
            break
        if q.lower() not in existentes_lower:
            base.append(q)
            existentes_lower.add(q.lower())
    return base


class SalarioMinimoIn(BaseModel):
    anio: int = Field(..., ge=2024, le=2035)
    zona: str = Field("RESTO_DEL_PAIS", max_length=40)
    salario_minimo_general: float = Field(..., gt=0)
    salario_minimo_jornalero_agricola: float = Field(..., gt=0)
    vigente_desde: date
    notas: Optional[str] = None


class FiniquitoProyectorIn(BaseModel):
    relacion_laboral_id: Optional[str] = None
    nombre_referencia: Optional[str] = Field("Simulación Presupuestal", max_length=140)
    fecha_ingreso: Optional[date] = None
    fecha_baja: date = Field(default_factory=date.today)
    salario_diario: float = Field(..., gt=0)
    dias_trabajados_pendientes: float = Field(0.0, ge=0, le=31)
    dias_compensacion_negociada: float = Field(0.0, ge=0, le=365)
    incluir_prima_antiguedad: bool = False
    bonos_o_vales_pendientes: float = Field(0.0, ge=0)
    deduccion_isr_mxn: float = Field(0.0, ge=0)
    deduccion_imss_mxn: float = Field(0.0, ge=0)
    deduccion_prestamos_adeudos_mxn: float = Field(0.0, ge=0)
    deduccion_otras_mxn: float = Field(0.0, ge=0)
    descargar_pdf: bool = False


class PlantillaAutorizadaIn(BaseModel):
    empresa_clave: str = Field("NFA", min_length=2, max_length=20)
    departamento: str = Field(..., min_length=2, max_length=60)
    puesto_nombre: str = Field(..., min_length=3, max_length=120)
    circuito_pago: str = Field("IMSS_MERQRY", pattern="^(IMSS_MERQRY|ESPECIAL_CONTABILIDAD)$")
    plazas_autorizadas: int = Field(..., ge=0, le=5000)
    salario_diario_base: float = Field(..., gt=0)
    factor_carga_social: float = Field(1.32, ge=1.0, le=2.5)
    notas: Optional[str] = None


# ============================================================================
# 1. FICHA 360° COMPLETA + EMERGENCIA / SALUD / MULTICULTIVO / COMIDAS
# ============================================================================


@router.get("/ficha-360/{relacion_id}")
async def obtener_ficha_360_persona(
    relacion_id: str,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rid = _uuid(relacion_id, "relacion_id")
    persona = (
        await db.execute(
            text(
                """
                SELECT
                    rl.id::text AS relacion_id, p.id::text AS persona_id,
                    rl.numero_empleado,
                    TRIM(p.nombre || ' ' || p.apellido_paterno || ' ' || COALESCE(p.apellido_materno, '')) AS nombre_completo,
                    p.curp, p.rfc, p.nss, p.clave_interna_qr,
                    p.contacto_emergencia_nombre, p.contacto_emergencia_parentesco, p.contacto_emergencia_telefono,
                    p.tipo_sangre, p.alergias, p.condiciones_medicas,
                    e.clave AS empresa_clave, e.razon_social,
                    rl.circuito_pago, pu.titulo AS puesto_titulo, tn.nombre_nivel,
                    tn.salario_minimo_diario::float, tn.salario_maximo_diario::float,
                    rl.fecha_ingreso::text, rl.fecha_baja::text, rl.estatus,
                    rl.multicultivo_habilitado, rl.cultivos_autorizados,
                    rl.actividades_autorizadas, rl.aplica_calculo_comidas_destajo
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
    if not persona:
        raise HTTPException(status_code=404, detail="Trabajador no encontrado.")

    docs = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id::text, tipo_documento, estatus, observaciones,
                       nombre_archivo, mime_type, tamano_bytes, subido_en::text
                FROM expedientes_trabajadores_docs
                WHERE relacion_laboral_id = CAST(:rid AS UUID)
                ORDER BY tipo_documento
                """
            ),
            {"rid": rid},
        )
    ]

    capacitaciones = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id::text, curso_nombre, categoria, fecha_curso::text, fecha_vencimiento::text,
                       estatus, calificacion::float, instructor, constancia_folio, observaciones
                FROM rh_capacitaciones_personal
                WHERE relacion_laboral_id = CAST(:rid AS UUID)
                ORDER BY fecha_curso DESC
                """
            ),
            {"rid": rid},
        )
    ]

    movimientos = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id::text, tipo_movimiento, fecha_efectiva::text, valor_anterior, valor_nuevo, motivo
                FROM personal_movimientos
                WHERE relacion_laboral_id = CAST(:rid AS UUID)
                ORDER BY fecha_efectiva DESC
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
                       motivo_detalle, testigos, estatus
                FROM personal_incidencias_actas
                WHERE relacion_laboral_id = CAST(:rid AS UUID)
                ORDER BY fecha_inicio DESC
                """
            ),
            {"rid": rid},
        )
    ]

    # Solicitudes, examenes y entrevistas vinculadas por relacion_laboral_id o CURP
    solicitudes = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT s.id::text AS solicitud_id, s.folio, s.area_interes, s.estado,
                       s.canal_origen, s.creado_en::text, pp.nombre AS puesto_postulado
                FROM solicitudes_empleo s
                LEFT JOIN puestos_perfiles pp ON pp.id = s.puesto_id
                WHERE s.relacion_laboral_id = CAST(:rid AS UUID) OR s.curp = :curp
                ORDER BY s.creado_en DESC
                """
            ),
            {"rid": rid, "curp": persona["curp"]},
        )
    ]

    sol_ids = [s["solicitud_id"] for s in solicitudes]
    examenes: List[Dict[str, Any]] = []
    entrevistas: List[Dict[str, Any]] = []
    psicometricos: List[Dict[str, Any]] = []
    if sol_ids:
        examenes = [
            dict(r._mapping)
            for r in await db.execute(
                text(
                    """
                    SELECT e.id::text, e.solicitud_id::text, b.codigo, b.nombre AS prueba_nombre,
                           b.area_funcional, b.ponderacion_maxima::float, b.puntaje_minimo_aprobatorio::float,
                           b.criterios_evaluacion, e.calificacion::float, e.resultado,
                           e.observaciones, e.respuestas_detalle_json, e.fecha_evaluacion::text
                    FROM evaluaciones_candidatos e
                    JOIN baterias_pruebas_area b ON b.id = e.prueba_id
                    WHERE e.solicitud_id::text = ANY(:sids)
                    ORDER BY b.orden
                    """
                ),
                {"sids": sol_ids},
            )
        ]
        entrevistas = [
            dict(r._mapping)
            for r in await db.execute(
                text(
                    """
                    SELECT en.id::text, en.solicitud_id::text, p.nombre_paquete,
                           en.entrevistador_nombre, en.fecha_entrevista::text,
                           en.respuestas_json, en.fortalezas, en.areas_oportunidad,
                           en.recomendacion, en.vobo_estatus, en.vobo_notas, en.vobo_en::text
                    FROM rh_entrevistas_candidatos en
                    LEFT JOIN rh_paquetes_entrevista_puesto p ON p.id = en.paquete_id
                    WHERE en.solicitud_id::text = ANY(:sids)
                    ORDER BY en.fecha_entrevista DESC
                    """
                ),
                {"sids": sol_ids},
            )
        ]
        psicometricos = [
            dict(r._mapping)
            for r in await db.execute(
                text(
                    """
                    SELECT a.id::text, e.codigo AS examen_codigo, e.nombre AS examen_nombre,
                           e.categoria, a.puntaje_total::float, a.puntaje_maximo::float,
                           a.porcentaje::float, a.dimensiones_json, a.resultado,
                           a.interpretacion_automatica, a.respuestas_json, a.aplicado_en::text
                    FROM rh_aplicaciones_psicometricas a
                    JOIN rh_examenes_psicometricos e ON e.id = a.examen_id
                    WHERE a.relacion_laboral_id = CAST(:rid AS UUID)
                       OR a.solicitud_id::text = ANY(:sids)
                    ORDER BY a.aplicado_en DESC
                    """
                ),
                {"rid": rid, "sids": sol_ids},
            )
        ]

    return {
        "persona": dict(persona),
        "documentos": docs,
        "capacitaciones": capacitaciones,
        "movimientos": movimientos,
        "incidencias_actas": incidencias,
        "solicitudes": solicitudes,
        "examenes_resultados": examenes,
        "entrevistas": entrevistas,
        "psicometricos": psicometricos,
    }


@router.put("/ficha-360/{relacion_id}/emergencia-operacion")
async def actualizar_emergencia_y_multicultivo(
    relacion_id: str,
    data: FichaEmergenciaOperacionIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rid = _uuid(relacion_id, "relacion_id")
    rel = (
        await db.execute(
            text("SELECT id, persona_id::text, empresa_id FROM relaciones_laborales WHERE id = CAST(:rid AS UUID)"),
            {"rid": rid},
        )
    ).mappings().first()
    if not rel:
        raise HTTPException(status_code=404, detail="Relación laboral no encontrada.")

    await db.execute(
        text(
            """
            UPDATE personas
               SET contacto_emergencia_nombre = :cnom,
                   contacto_emergencia_parentesco = :cpar,
                   contacto_emergencia_telefono = :ctel,
                   tipo_sangre = :tsang,
                   alergias = :alerg,
                   condiciones_medicas = :cmed,
                   actualizado_en = NOW()
             WHERE id = CAST(:pid AS UUID)
            """
        ),
        {
            "pid": rel["persona_id"],
            "cnom": data.contacto_emergencia_nombre,
            "cpar": data.contacto_emergencia_parentesco,
            "ctel": data.contacto_emergencia_telefono,
            "tsang": data.tipo_sangre,
            "alerg": data.alergias,
            "cmed": data.condiciones_medicas,
        },
    )

    await db.execute(
        text(
            """
            UPDATE relaciones_laborales
               SET multicultivo_habilitado = :mc,
                   cultivos_autorizados = CAST(:cult AS JSONB),
                   actividades_autorizadas = CAST(:act AS JSONB),
                   aplica_calculo_comidas_destajo = :com
             WHERE id = CAST(:rid AS UUID)
            """
        ),
        {
            "rid": rid,
            "mc": data.multicultivo_habilitado,
            "cult": json.dumps(data.cultivos_autorizados),
            "act": json.dumps(data.actividades_autorizadas),
            "com": data.aplica_calculo_comidas_destajo,
        },
    )

    await registrar_auditoria(
        db, actor, modulo="rh_integral", accion="ACTUALIZAR_FICHA_360_EMERGENCIA_MULTICULTIVO",
        tipo_entidad="relaciones_laborales", id_entidad=rid, empresa_id=rel["empresa_id"],
        datos_despues=data.model_dump(),
    )
    await db.commit()
    return {"ok": True, "relacion_id": rid}


# ============================================================================
# 2. SUBIDA Y DESCARGA REAL DE DOCUMENTOS DIGITALES DEL EXPEDIENTE
# ============================================================================


@router.post("/expediente/{relacion_id}/subir-archivo", status_code=status.HTTP_201_CREATED)
async def subir_documento_expediente_digital(
    relacion_id: str,
    tipo_documento: str = Form(...),
    observaciones: Optional[str] = Form(None),
    file: UploadFile = File(...),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rid = _uuid(relacion_id, "relacion_id")
    tdoc = tipo_documento.strip().upper()
    if tdoc not in ALLOWED_DOC_TYPES:
        raise HTTPException(status_code=422, detail=f"Tipo de documento '{tdoc}' no permitido.")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=422, detail="El archivo está vacío.")
    if len(content) > 15 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="El archivo supera el límite de 15 MB.")

    safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", file.filename or f"{tdoc}.bin")
    dest_dir = UPLOAD_ROOT / rid
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest_file = dest_dir / f"{tdoc}_{uuid.uuid4().hex[:8]}_{safe_name}"
    dest_file.write_bytes(encrypt_doc_bytes(content))

    row = (
        await db.execute(
            text(
                """
                INSERT INTO expedientes_trabajadores_docs (
                    relacion_laboral_id, tipo_documento, estatus, observaciones,
                    nombre_archivo, ruta_archivo, mime_type, tamano_bytes, subido_en,
                    actualizado_por_usuario_id, actualizado_en
                ) VALUES (
                    CAST(:rid AS UUID), :tdoc, 'VALIDADO', :obs,
                    :nom, :ruta, :mime, :sz, NOW(),
                    CAST(:uid AS UUID), NOW()
                )
                ON CONFLICT (relacion_laboral_id, tipo_documento) DO UPDATE SET
                    estatus = 'VALIDADO',
                    observaciones = COALESCE(EXCLUDED.observaciones, expedientes_trabajadores_docs.observaciones),
                    nombre_archivo = EXCLUDED.nombre_archivo,
                    ruta_archivo = EXCLUDED.ruta_archivo,
                    mime_type = EXCLUDED.mime_type,
                    tamano_bytes = EXCLUDED.tamano_bytes,
                    subido_en = NOW(),
                    actualizado_por_usuario_id = CAST(:uid AS UUID),
                    actualizado_en = NOW()
                RETURNING id::text, tipo_documento, estatus, nombre_archivo, mime_type, tamano_bytes, subido_en::text
                """
            ),
            {
                "rid": rid,
                "tdoc": tdoc,
                "obs": observaciones,
                "nom": safe_name,
                "ruta": str(dest_file),
                "mime": file.content_type or "application/octet-stream",
                "sz": len(content),
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_integral", accion="SUBIR_DOCUMENTO_EXPEDIENTE",
        tipo_entidad="expedientes_trabajadores_docs", id_entidad=created["id"], datos_despues=created,
    )
    await db.commit()
    return created


@router.get("/expediente/archivo/{doc_id}")
async def descargar_documento_expediente_digital(
    doc_id: str,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    did = _uuid(doc_id, "doc_id")
    row = (
        await db.execute(
            text("SELECT nombre_archivo, ruta_archivo, mime_type FROM expedientes_trabajadores_docs WHERE id = CAST(:did AS UUID)"),
            {"did": did},
        )
    ).mappings().first()
    if not row or not row["ruta_archivo"]:
        raise HTTPException(status_code=404, detail="No hay archivo digital cargado para este documento.")
    p = Path(row["ruta_archivo"])
    if not p.exists():
        raise HTTPException(status_code=404, detail="Archivo no localizado en almacenamiento.")
    return Response(
        content=decrypt_doc_bytes(p.read_bytes()),
        media_type=row["mime_type"] or "application/octet-stream",
        headers={"Content-Disposition": f'inline; filename="{row["nombre_archivo"] or p.name}"'},
    )


# ============================================================================
# 3. CAPACITACIONES POR PERSONA
# ============================================================================


class RegistrarCapacitacionGrupalIn(BaseModel):
    relaciones_laborales_ids: List[str] = Field(..., min_length=1)
    curso_nombre: str = Field(..., min_length=3, max_length=160)
    categoria: str = Field("INOCUIDAD_PRIMUSGFS", max_length=40)
    fecha_curso: date = Field(default_factory=date.today)
    fecha_vencimiento: Optional[date] = None
    estatus: str = Field("COMPLETADA", pattern="^(COMPLETADA|PENDIENTE|VENCIDA)$")
    calificacion: Optional[float] = Field(None, ge=0, le=100)
    instructor: Optional[str] = Field(None, max_length=120)
    constancia_folio: Optional[str] = Field(None, max_length=60)


@router.get("/capacitaciones")
async def listar_capacitaciones_empresa(
    categoria: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["1=1"]
    params: Dict[str, Any] = {}
    if categoria:
        clauses.append("c.categoria = :cat")
        params["cat"] = categoria.strip().upper()
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT c.id::text, c.relacion_laboral_id::text, rl.numero_empleado,
                       TRIM(p.nombre || ' ' || p.apellido_paterno) AS nombre_completo,
                       e.clave AS empresa_clave, rl.circuito_pago,
                       c.curso_nombre, c.categoria, c.fecha_curso::text,
                       c.fecha_vencimiento::text, c.estatus, c.calificacion::float,
                       c.instructor, c.constancia_folio
                FROM rh_capacitaciones_personal c
                JOIN relaciones_laborales rl ON rl.id = c.relacion_laboral_id
                JOIN personas p ON p.id = rl.persona_id
                JOIN empresas e ON e.id = rl.empresa_id
                WHERE {' AND '.join(clauses)}
                ORDER BY c.fecha_curso DESC, c.creado_en DESC
                LIMIT 200
                """
            ),
            params,
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("/capacitaciones/grupal", status_code=status.HTTP_201_CREATED)
async def registrar_capacitacion_grupal(
    data: RegistrarCapacitacionGrupalIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    creados = 0
    for raw_rid in data.relaciones_laborales_ids:
        rid = _uuid(raw_rid, "relacion_laboral_id")
        await db.execute(
            text(
                """
                INSERT INTO rh_capacitaciones_personal (
                    relacion_laboral_id, curso_nombre, categoria, fecha_curso, fecha_vencimiento,
                    estatus, calificacion, instructor, constancia_folio, registrado_por_usuario_id
                ) VALUES (
                    CAST(:rid AS UUID), :nom, :cat, :fcur, :fven,
                    :est, :cal, :inst, :fol, CAST(:uid AS UUID)
                )
                """
            ),
            {
                "rid": rid,
                "nom": data.curso_nombre.strip(),
                "cat": data.categoria.strip().upper(),
                "fcur": data.fecha_curso,
                "fven": data.fecha_vencimiento,
                "est": data.estatus,
                "cal": data.calificacion,
                "inst": data.instructor,
                "fol": data.constancia_folio,
                "uid": actor.usuario_id,
            },
        )
        creados += 1
    await registrar_auditoria(
        db, actor, modulo="rh_integral", accion="REGISTRAR_CAPACITACION_GRUPAL",
        tipo_entidad="rh_capacitaciones_personal", id_entidad=data.curso_nombre.strip()[:60],
        datos_despues={"curso": data.curso_nombre, "participantes": creados},
    )
    await db.commit()
    return {"curso_nombre": data.curso_nombre, "participantes_registrados": creados}


@router.post("/capacitaciones/{relacion_id}", status_code=status.HTTP_201_CREATED)
async def registrar_capacitacion_personal(
    relacion_id: str,
    data: RegistrarCapacitacionIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rid = _uuid(relacion_id, "relacion_id")
    row = (
        await db.execute(
            text(
                """
                INSERT INTO rh_capacitaciones_personal (
                    relacion_laboral_id, curso_nombre, categoria, fecha_curso, fecha_vencimiento,
                    estatus, calificacion, instructor, constancia_folio, observaciones, registrado_por_usuario_id
                ) VALUES (
                    CAST(:rid AS UUID), :nom, :cat, :fcur, :fven,
                    :est, :cal, :inst, :fol, :obs, CAST(:uid AS UUID)
                )
                RETURNING id::text, curso_nombre, categoria, fecha_curso::text, estatus, calificacion::float, constancia_folio
                """
            ),
            {
                "rid": rid,
                "nom": data.curso_nombre.strip(),
                "cat": data.categoria.strip().upper(),
                "fcur": data.fecha_curso,
                "fven": data.fecha_vencimiento,
                "est": data.estatus,
                "cal": data.calificacion,
                "inst": data.instructor,
                "fol": data.constancia_folio,
                "obs": data.observaciones,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_integral", accion="REGISTRAR_CAPACITACION_PERSONAL",
        tipo_entidad="rh_capacitaciones_personal", id_entidad=created["id"], datos_despues=created,
    )
    await db.commit()
    return created


# ============================================================================
# 4. PAQUETES DE ENTREVISTA POR PUESTO + ENTREVISTAS + VOBO
# ============================================================================


@router.get("/entrevistas/paquetes")
async def listar_paquetes_entrevista(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    paquetes = []
    for r in await db.execute(
        text(
            """
            SELECT id, codigo, area_funcional, nombre_paquete, requiere_vobo_direccion,
                   preguntas_json, criterios_aprobacion
            FROM rh_paquetes_entrevista_puesto
            WHERE activo = TRUE
            ORDER BY id
            """
        )
    ):
        item = dict(r._mapping)
        item["preguntas_json"] = _asegurar_minimo_10_preguntas(
            item.get("area_funcional"), item.get("preguntas_json")
        )
        item["minimo_preguntas_recomendado"] = MINIMO_PREGUNTAS_RECOMENDADO
        paquetes.append(item)

    entrevistas = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT en.id::text, en.solicitud_id::text, s.folio, s.nombre_completo, s.area_interes,
                       p.nombre_paquete, p.requiere_vobo_direccion,
                       en.entrevistador_nombre, en.fecha_entrevista::text,
                       en.respuestas_json, en.fortalezas, en.areas_oportunidad,
                       en.recomendacion, en.vobo_estatus, en.vobo_notas, en.vobo_en::text
                FROM rh_entrevistas_candidatos en
                JOIN solicitudes_empleo s ON s.id = en.solicitud_id
                LEFT JOIN rh_paquetes_entrevista_puesto p ON p.id = en.paquete_id
                ORDER BY en.creado_en DESC
                LIMIT 100
                """
            )
        )
    ]
    return {
        "minimo_preguntas_recomendado": MINIMO_PREGUNTAS_RECOMENDADO,
        "paquetes": paquetes,
        "entrevistas": entrevistas,
    }


@router.put("/entrevistas/paquetes/{paquete_id}/preguntas")
async def actualizar_preguntas_paquete(
    paquete_id: int,
    data: ActualizarPreguntasPaqueteIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    limpias = [p.strip() for p in data.preguntas if p.strip()]
    if len(limpias) < MINIMO_PREGUNTAS_RECOMENDADO:
        raise HTTPException(
            status_code=422,
            detail=f"El paquete de entrevista debe tener al menos {MINIMO_PREGUNTAS_RECOMENDADO} preguntas.",
        )
    row = (
        await db.execute(
            text(
                """
                UPDATE rh_paquetes_entrevista_puesto
                   SET preguntas_json = CAST(:pregs AS JSONB),
                       criterios_aprobacion = COALESCE(:crit, criterios_aprobacion)
                 WHERE id = :pid
                RETURNING id, codigo, area_funcional, nombre_paquete, requiere_vobo_direccion,
                          preguntas_json, criterios_aprobacion
                """
            ),
            {
                "pid": paquete_id,
                "pregs": json.dumps(limpias, ensure_ascii=False),
                "crit": data.criterios_aprobacion.strip() if data.criterios_aprobacion else None,
            },
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Paquete de entrevista no encontrado.")
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_integral", accion="ACTUALIZAR_PREGUNTAS_PAQUETE_ENTREVISTA",
        tipo_entidad="rh_paquetes_entrevista_puesto", id_entidad=str(paquete_id),
        datos_despues={"total_preguntas": len(limpias)},
    )
    await db.commit()
    return updated


@router.post("/entrevistas/registrar", status_code=status.HTTP_201_CREATED)
async def registrar_entrevista_candidato(
    data: RegistrarEntrevistaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    sid = _uuid(data.solicitud_id, "solicitud_id")
    contestadas = [
        r
        for r in data.respuestas
        if r.respuesta.strip() and r.respuesta.strip().lower() not in {"sin observaciones", "n/a", "na", "-"}
    ]
    if data.recomendacion == "RECOMENDADO" and len(contestadas) < MINIMO_PREGUNTAS_RECOMENDADO:
        raise HTTPException(
            status_code=422,
            detail=(
                f"Para emitir dictamen RECOMENDADO se requieren al menos {MINIMO_PREGUNTAS_RECOMENDADO} "
                f"preguntas contestadas (actualmente {len(contestadas)})."
            ),
        )
    row = (
        await db.execute(
            text(
                """
                INSERT INTO rh_entrevistas_candidatos (
                    solicitud_id, paquete_id, entrevistador_nombre, fecha_entrevista,
                    respuestas_json, fortalezas, areas_oportunidad, recomendacion, vobo_estatus
                ) VALUES (
                    CAST(:sid AS UUID), :pid, :ent, :fent,
                    CAST(:resp AS JSONB), :fort, :aopp, :rec, 'PENDIENTE'
                )
                RETURNING id::text, solicitud_id::text, entrevistador_nombre, recomendacion, vobo_estatus
                """
            ),
            {
                "sid": sid,
                "pid": data.paquete_id,
                "ent": data.entrevistador_nombre.strip(),
                "fent": data.fecha_entrevista,
                "resp": json.dumps([r.model_dump() for r in data.respuestas], ensure_ascii=False),
                "fort": data.fortalezas,
                "aopp": data.areas_oportunidad,
                "rec": data.recomendacion,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_integral", accion="REGISTRAR_ENTREVISTA_CANDIDATO",
        tipo_entidad="rh_entrevistas_candidatos", id_entidad=created["id"], datos_despues=created,
    )
    await db.commit()
    return created


@router.patch("/entrevistas/{entrevista_id}/vobo")
async def dar_vobo_entrevista(
    entrevista_id: str,
    data: VoBoEntrevistaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    eid = _uuid(entrevista_id, "entrevista_id")
    row = (
        await db.execute(
            text(
                """
                UPDATE rh_entrevistas_candidatos
                   SET vobo_estatus = :est,
                       vobo_notas = :not,
                       vobo_por_usuario_id = CAST(:uid AS UUID),
                       vobo_en = NOW()
                 WHERE id = CAST(:eid AS UUID)
                RETURNING id::text, vobo_estatus, vobo_notas, vobo_en::text
                """
            ),
            {"eid": eid, "est": data.vobo_estatus, "not": data.vobo_notas, "uid": actor.usuario_id},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Entrevista no encontrada.")
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_integral", accion="VOBO_ENTREVISTA_CANDIDATO",
        tipo_entidad="rh_entrevistas_candidatos", id_entidad=eid, datos_despues=updated,
    )
    await db.commit()
    return updated


# ============================================================================
# 5. SALARIOS MINIMOS CONASAMI CONFIGURABLES POR ANIO
# ============================================================================


@router.get("/salarios-minimos")
async def listar_salarios_minimos(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id, anio, zona, salario_minimo_general::float,
                       salario_minimo_jornalero_agricola::float,
                       vigente_desde::text, vigente_hasta::text, notas
                FROM cat_salarios_minimos_conasami
                WHERE activo = TRUE
                ORDER BY anio DESC, zona
                """
            )
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("/salarios-minimos", status_code=status.HTTP_201_CREATED)
async def guardar_salario_minimo(
    data: SalarioMinimoIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    row = (
        await db.execute(
            text(
                """
                INSERT INTO cat_salarios_minimos_conasami (
                    anio, zona, salario_minimo_general, salario_minimo_jornalero_agricola,
                    vigente_desde, notas, actualizado_en
                ) VALUES (
                    :anio, :zona, :smg, :smj, :vdesde, :not, NOW()
                )
                ON CONFLICT (anio, zona) DO UPDATE SET
                    salario_minimo_general = EXCLUDED.salario_minimo_general,
                    salario_minimo_jornalero_agricola = EXCLUDED.salario_minimo_jornalero_agricola,
                    vigente_desde = EXCLUDED.vigente_desde,
                    notas = EXCLUDED.notas,
                    actualizado_en = NOW()
                RETURNING id, anio, zona, salario_minimo_general::float,
                          salario_minimo_jornalero_agricola::float, vigente_desde::text
                """
            ),
            {
                "anio": data.anio,
                "zona": data.zona.strip().upper(),
                "smg": data.salario_minimo_general,
                "smj": data.salario_minimo_jornalero_agricola,
                "vdesde": data.vigente_desde,
                "not": data.notas,
            },
        )
    ).mappings().first()
    saved = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_integral", accion="GUARDAR_SALARIO_MINIMO_CONASAMI",
        tipo_entidad="cat_salarios_minimos_conasami", id_entidad=str(saved["id"]), datos_despues=saved,
    )
    await db.commit()
    return saved


# ============================================================================
# 6. PROYECTOR / NEGOCIADOR DE FINIQUITO (PERCEPCIONES - DEDUCCIONES + 15/30/45/90d)
# ============================================================================


@router.post("/finiquito-proyector")
async def proyectar_finiquito_negociacion(
    data: FiniquitoProyectorIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    nombre = data.nombre_referencia or "Simulación Presupuestal"
    num_emp = "PROYECCION"
    f_ing = data.fecha_ingreso or date(data.fecha_baja.year, 1, 1)

    if data.relacion_laboral_id:
        rid = _uuid(data.relacion_laboral_id, "relacion_laboral_id")
        rel = (
            await db.execute(
                text(
                    """
                    SELECT rl.numero_empleado, rl.fecha_ingreso,
                           TRIM(p.nombre || ' ' || p.apellido_paterno || ' ' || COALESCE(p.apellido_materno, '')) AS nombre_completo
                    FROM relaciones_laborales rl
                    JOIN personas p ON p.id = rl.persona_id
                    WHERE rl.id = CAST(:rid AS UUID)
                    """
                ),
                {"rid": rid},
            )
        ).mappings().first()
        if rel:
            nombre = rel["nombre_completo"]
            num_emp = rel["numero_empleado"]
            f_ing = data.fecha_ingreso or rel["fecha_ingreso"]

    dias_ant = max((data.fecha_baja - f_ing).days, 1)
    anios_ant = round(dias_ant / 365.0, 4)
    inicio_anio = date(data.fecha_baja.year, 1, 1)
    dias_anio = max((data.fecha_baja - max(f_ing, inicio_anio)).days + 1, 1)
    prop_anio = min(dias_anio / 365.0, 1.0)

    sd = Decimal(str(data.salario_diario))
    p_dias = (sd * Decimal(str(data.dias_trabajados_pendientes))).quantize(Decimal("0.01"))
    p_agui = (sd * Decimal("15") * Decimal(str(prop_anio))).quantize(Decimal("0.01"))
    dias_vac_anual = _dias_vacaciones_lft(anios_ant)
    p_vac = (sd * Decimal(str(dias_vac_anual)) * Decimal(str(prop_anio))).quantize(Decimal("0.01"))
    p_pvac = (p_vac * Decimal("0.25")).quantize(Decimal("0.01"))
    p_pant = (
        (sd * Decimal("12") * Decimal(str(anios_ant))).quantize(Decimal("0.01"))
        if data.incluir_prima_antiguedad
        else Decimal("0.00")
    )
    p_comp = (sd * Decimal(str(data.dias_compensacion_negociada))).quantize(Decimal("0.01"))
    p_bonos = Decimal(str(data.bonos_o_vales_pendientes)).quantize(Decimal("0.01"))

    total_percepciones = (p_dias + p_agui + p_vac + p_pvac + p_pant + p_comp + p_bonos).quantize(Decimal("0.01"))

    d_isr = Decimal(str(data.deduccion_isr_mxn)).quantize(Decimal("0.01"))
    d_imss = Decimal(str(data.deduccion_imss_mxn)).quantize(Decimal("0.01"))
    d_prest = Decimal(str(data.deduccion_prestamos_adeudos_mxn)).quantize(Decimal("0.01"))
    d_otras = Decimal(str(data.deduccion_otras_mxn)).quantize(Decimal("0.01"))
    total_deducciones = (d_isr + d_imss + d_prest + d_otras).quantize(Decimal("0.01"))

    neto_pagar = max(Decimal("0.00"), (total_percepciones - total_deducciones).quantize(Decimal("0.01")))

    # Escenarios automaticos de negociacion: 0, 15, 30, 45, 60 y 90 dias de compensacion
    base_sin_comp = total_percepciones - p_comp
    escenarios = []
    for d_neg in (0, 15, 30, 45, 60, 90):
        comp_esc = (sd * Decimal(str(d_neg))).quantize(Decimal("0.01"))
        neto_esc = max(Decimal("0.00"), (base_sin_comp + comp_esc - total_deducciones).quantize(Decimal("0.01")))
        escenarios.append(
            {
                "dias_compensacion": d_neg,
                "etiqueta": "Solo Finiquito Ley (0 d)" if d_neg == 0 else f"Negociación +{d_neg} días",
                "monto_compensacion_mxn": float(comp_esc),
                "neto_estimado_mxn": float(neto_esc),
            }
        )

    out = {
        "numero_empleado": num_emp,
        "nombre_completo": nombre,
        "fecha_ingreso": f_ing.isoformat(),
        "fecha_baja": data.fecha_baja.isoformat(),
        "dias_antiguedad": dias_ant,
        "salario_diario": float(sd),
        "percepciones": {
            "dias_trabajados_pendientes": float(p_dias),
            "aguinaldo_proporcional_15d": float(p_agui),
            "vacaciones_proporcionales": float(p_vac),
            "prima_vacacional_25_pct": float(p_pvac),
            "prima_antiguedad_12d_anio": float(p_pant),
            "compensacion_negociada": float(p_comp),
            "bonos_o_vales_pendientes": float(p_bonos),
            "total_percepciones_mxn": float(total_percepciones),
        },
        "deducciones": {
            "isr_retenido": float(d_isr),
            "cuota_imss": float(d_imss),
            "prestamos_o_adeudos": float(d_prest),
            "otras_deducciones": float(d_otras),
            "total_deducciones_mxn": float(total_deducciones),
        },
        "neto_a_pagar_mxn": float(neto_pagar),
        "escenarios_negociacion": escenarios,
    }

    if data.descargar_pdf:
        p_d = out["percepciones"]
        d_d = out["deducciones"]
        lines = [
            f"PROYECCION / RECIBO DE FINIQUITO Y NEGOCIACION — {num_emp}",
            f"Trabajador: {nombre} | Ingreso: {out['fecha_ingreso']} | Baja: {out['fecha_baja']} ({dias_ant} dias)",
            f"Salario Diario: ${float(sd):,.2f} MXN",
            "",
            "PERCEPCIONES (MXN):",
            f"  + Dias trabajados pendientes:      ${p_d['dias_trabajados_pendientes']:,.2f}",
            f"  + Aguinaldo proporcional (15 d):   ${p_d['aguinaldo_proporcional_15d']:,.2f}",
            f"  + Vacaciones proporcionales:       ${p_d['vacaciones_proporcionales']:,.2f}",
            f"  + Prima vacacional (25%):          ${p_d['prima_vacacional_25_pct']:,.2f}",
            f"  + Prima antiguedad:                ${p_d['prima_antiguedad_12d_anio']:,.2f}",
            f"  + Compensacion negociada ({data.dias_compensacion_negociada} d):  ${p_d['compensacion_negociada']:,.2f}",
            f"  + Bonos / vales pendientes:        ${p_d['bonos_o_vales_pendientes']:,.2f}",
            f"  TOTAL PERCEPCIONES:                ${p_d['total_percepciones_mxn']:,.2f}",
            "",
            "DEDUCCIONES (MXN):",
            f"  - ISR retenido:                    ${d_d['isr_retenido']:,.2f}",
            f"  - Cuota IMSS:                      ${d_d['cuota_imss']:,.2f}",
            f"  - Prestamos / adeudos:             ${d_d['prestamos_o_adeudos']:,.2f}",
            f"  - Otras deducciones:               ${d_d['otras_deducciones']:,.2f}",
            f"  TOTAL DEDUCCIONES:                 ${d_d['total_deducciones_mxn']:,.2f}",
            "",
            f"NETO A PAGAR ESTIMADO:               ${out['neto_a_pagar_mxn']:,.2f} MXN",
        ]
        pdf_bytes = build_pdf_bytes(f"Finiquito {num_emp}", "\n".join(lines))
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="Proyeccion_Finiquito_{num_emp}.pdf"'},
        )
    return out


class FiniquitoLoteIn(BaseModel):
    relaciones_laborales_ids: List[str] = Field(..., min_length=1)
    fecha_baja: date = Field(default_factory=date.today)
    salario_diario_default: float = Field(353.10, gt=0)
    dias_trabajados_pendientes: float = Field(0.0, ge=0, le=31)
    dias_compensacion_negociada: float = Field(0.0, ge=0, le=365)
    incluir_prima_antiguedad: bool = False
    deduccion_fija_por_persona_mxn: float = Field(0.0, ge=0)
    etiqueta_lote: str = Field("Cierre de Cosecha / Lote Bajas", max_length=120)
    descargar_pdf: bool = False


@router.post("/finiquito-proyector-lote")
async def proyectar_finiquitos_por_lote(
    data: FiniquitoLoteIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rids = [_uuid(x, "relacion_laboral_id") for x in data.relaciones_laborales_ids]
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT rl.id::text AS relacion_id, rl.numero_empleado, rl.fecha_ingreso,
                       rl.circuito_pago, e.clave AS empresa_clave, pu.titulo AS puesto,
                       tn.salario_minimo_diario::float AS sd_tabulador,
                       TRIM(p.nombre || ' ' || p.apellido_paterno || ' ' || COALESCE(p.apellido_materno, '')) AS nombre_completo
                FROM relaciones_laborales rl
                JOIN personas p ON p.id = rl.persona_id
                JOIN empresas e ON e.id = rl.empresa_id
                JOIN puestos pu ON pu.id = rl.puesto_nominal_id
                JOIN tabulador_niveles tn ON tn.id = pu.tabulador_id
                WHERE rl.id::text = ANY(:rids)
                ORDER BY rl.circuito_pago, rl.numero_empleado
                """
            ),
            {"rids": rids},
        )
    ]
    if not rows:
        raise HTTPException(status_code=404, detail="No se encontraron trabajadores seleccionados.")

    detalle = []
    tot_imss = Decimal("0.00")
    tot_esp = Decimal("0.00")
    tot_percep = Decimal("0.00")
    tot_deduc = Decimal("0.00")

    inicio_anio = date(data.fecha_baja.year, 1, 1)
    for r in rows:
        f_ing = r["fecha_ingreso"]
        dias_ant = max((data.fecha_baja - f_ing).days, 1)
        anios_ant = round(dias_ant / 365.0, 4)
        dias_anio = max((data.fecha_baja - max(f_ing, inicio_anio)).days + 1, 1)
        prop_anio = min(dias_anio / 365.0, 1.0)

        sd = Decimal(str(max(data.salario_diario_default, r["sd_tabulador"] or 0)))
        p_dias = (sd * Decimal(str(data.dias_trabajados_pendientes))).quantize(Decimal("0.01"))
        p_agui = (sd * Decimal("15") * Decimal(str(prop_anio))).quantize(Decimal("0.01"))
        p_vac = (sd * Decimal(str(_dias_vacaciones_lft(anios_ant))) * Decimal(str(prop_anio))).quantize(Decimal("0.01"))
        p_pvac = (p_vac * Decimal("0.25")).quantize(Decimal("0.01"))
        p_pant = (sd * Decimal("12") * Decimal(str(anios_ant))).quantize(Decimal("0.01")) if data.incluir_prima_antiguedad else Decimal("0.00")
        p_comp = (sd * Decimal(str(data.dias_compensacion_negociada))).quantize(Decimal("0.01"))

        percep = (p_dias + p_agui + p_vac + p_pvac + p_pant + p_comp).quantize(Decimal("0.01"))
        deduc = Decimal(str(data.deduccion_fija_por_persona_mxn)).quantize(Decimal("0.01"))
        neto = max(Decimal("0.00"), (percep - deduc).quantize(Decimal("0.01")))

        tot_percep += percep
        tot_deduc += deduc
        if r["circuito_pago"] == "ESPECIAL_CONTABILIDAD":
            tot_esp += neto
        else:
            tot_imss += neto

        detalle.append(
            {
                "relacion_id": r["relacion_id"],
                "numero_empleado": r["numero_empleado"],
                "nombre_completo": r["nombre_completo"],
                "empresa_clave": r["empresa_clave"],
                "circuito_pago": r["circuito_pago"],
                "puesto": r["puesto"],
                "fecha_ingreso": f_ing.isoformat(),
                "salario_diario": float(sd),
                "percepciones_mxn": float(percep),
                "deducciones_mxn": float(deduc),
                "neto_a_pagar_mxn": float(neto),
            }
        )

    gran_total = (tot_imss + tot_esp).quantize(Decimal("0.01"))
    out = {
        "etiqueta_lote": data.etiqueta_lote,
        "fecha_baja": data.fecha_baja.isoformat(),
        "total_personas": len(detalle),
        "dias_compensacion_negociada": data.dias_compensacion_negociada,
        "totales": {
            "total_percepciones_mxn": float(tot_percep),
            "total_deducciones_mxn": float(tot_deduc),
            "subtotal_imss_merqry_mxn": float(tot_imss),
            "subtotal_especial_efectivo_mxn": float(tot_esp),
            "gran_total_presupuesto_mxn": float(gran_total),
        },
        "detalle": detalle,
    }

    if data.descargar_pdf:
        lines = [
            f"SOLICITUD PRESUPUESTAL DE FINIQUITOS POR LOTE — {data.etiqueta_lote}",
            f"Fecha Baja Proyectada: {out['fecha_baja']} | Personas: {out['total_personas']} | Compensacion: {data.dias_compensacion_negociada} dias",
            "",
            "DESGLOSE POR TRABAJADOR:",
        ]
        for d in detalle:
            lines.append(
                f"  - {d['numero_empleado']} | {d['nombre_completo']} ({d['empresa_clave']}/{d['circuito_pago']}) | "
                f"Percep: ${d['percepciones_mxn']:,.2f} | Deduc: ${d['deducciones_mxn']:,.2f} | NETO: ${d['neto_a_pagar_mxn']:,.2f}"
            )
        lines += [
            "",
            f"Subtotal Circuito IMSS / Merqry:        ${float(tot_imss):,.2f} MXN",
            f"Subtotal Circuito Especial / Efectivo:  ${float(tot_esp):,.2f} MXN",
            f"GRAN TOTAL PRESUPUESTO A SOLICITAR:     ${float(gran_total):,.2f} MXN",
        ]
        pdf_bytes = build_pdf_bytes("Presupuesto Finiquitos Lote", "\n".join(lines))
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": 'attachment; filename="Presupuesto_Finiquitos_Lote.pdf"'},
        )
    return out


# ============================================================================
# 7. PLANTILLA AUTORIZADA POR DEPARTAMENTO Y PRESUPUESTO SEMANAL / MENSUAL
# ============================================================================


@router.get("/plantilla-autorizada")
async def listar_plantilla_autorizada(
    empresa_clave: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["activo = TRUE"]
    params: Dict[str, Any] = {}
    if empresa_clave and empresa_clave != "AMBAS":
        clauses.append("empresa_clave = :emp")
        params["emp"] = empresa_clave.strip().upper()

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT id, empresa_clave, departamento, puesto_nombre, circuito_pago,
                       plazas_autorizadas, salario_diario_base::float, factor_carga_social::float, notas,
                       ROUND((plazas_autorizadas * salario_diario_base * 7 * factor_carga_social)::numeric, 2)::float AS costo_semanal_mxn,
                       ROUND((plazas_autorizadas * salario_diario_base * 30.4 * factor_carga_social)::numeric, 2)::float AS costo_mensual_mxn
                FROM rh_plantilla_autorizada_depto
                WHERE {' AND '.join(clauses)}
                ORDER BY empresa_clave, departamento, id
                """
            ),
            params,
        )
    ]

    total_plazas = sum(r["plazas_autorizadas"] for r in rows)
    total_semanal = round(sum(r["costo_semanal_mxn"] for r in rows), 2)
    total_mensual = round(sum(r["costo_mensual_mxn"] for r in rows), 2)

    por_depto: Dict[str, Dict[str, Any]] = {}
    for r in rows:
        d = r["departamento"]
        if d not in por_depto:
            por_depto[d] = {"departamento": d, "plazas": 0, "costo_semanal_mxn": 0.0, "costo_mensual_mxn": 0.0}
        por_depto[d]["plazas"] += r["plazas_autorizadas"]
        por_depto[d]["costo_semanal_mxn"] = round(por_depto[d]["costo_semanal_mxn"] + r["costo_semanal_mxn"], 2)
        por_depto[d]["costo_mensual_mxn"] = round(por_depto[d]["costo_mensual_mxn"] + r["costo_mensual_mxn"], 2)

    return {
        "resumen": {
            "total_plazas_autorizadas": total_plazas,
            "costo_semanal_total_mxn": total_semanal,
            "costo_mensual_total_mxn": total_mensual,
        },
        "por_departamento": list(por_depto.values()),
        "items": rows,
    }


@router.post("/plantilla-autorizada", status_code=status.HTTP_201_CREATED)
async def guardar_plaza_autorizada(
    data: PlantillaAutorizadaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    row = (
        await db.execute(
            text(
                """
                INSERT INTO rh_plantilla_autorizada_depto (
                    empresa_clave, departamento, puesto_nombre, circuito_pago,
                    plazas_autorizadas, salario_diario_base, factor_carga_social, notas, actualizado_en
                ) VALUES (
                    :emp, :dep, :pto, :circ, :plz, :sd, :fcs, :not, NOW()
                )
                ON CONFLICT (empresa_clave, departamento, puesto_nombre) DO UPDATE SET
                    circuito_pago = EXCLUDED.circuito_pago,
                    plazas_autorizadas = EXCLUDED.plazas_autorizadas,
                    salario_diario_base = EXCLUDED.salario_diario_base,
                    factor_carga_social = EXCLUDED.factor_carga_social,
                    notas = EXCLUDED.notas,
                    actualizado_en = NOW()
                RETURNING id, empresa_clave, departamento, puesto_nombre, plazas_autorizadas,
                          salario_diario_base::float, factor_carga_social::float
                """
            ),
            {
                "emp": data.empresa_clave.strip().upper(),
                "dep": data.departamento.strip().upper(),
                "pto": data.puesto_nombre.strip(),
                "circ": data.circuito_pago,
                "plz": data.plazas_autorizadas,
                "sd": data.salario_diario_base,
                "fcs": data.factor_carga_social,
                "not": data.notas,
            },
        )
    ).mappings().first()
    saved = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_integral", accion="GUARDAR_PLANTILLA_AUTORIZADA",
        tipo_entidad="rh_plantilla_autorizada_depto", id_entidad=str(saved["id"]), datos_despues=saved,
    )
    await db.commit()
    return saved


# ============================================================================
# 8. IMPORTADORES MASIVOS EXCEL/CSV:
#    A) PERSONAL IMSS DESDE MERQRY (conciliado por CURP)
#    B) HISTÓRICOS POR FUERA / EFECTIVO -> PROSPECTOS LISTOS PARA CONFIRMAR
# ============================================================================


def _norm_header(raw: Any) -> str:
    txt = str(raw or "").strip()
    txt = unicodedata.normalize("NFKD", txt).encode("ascii", "ignore").decode("ascii")
    txt = re.sub(r"[^A-Za-z0-9]+", "_", txt).strip("_").upper()
    return txt


def _leer_tabla_excel_o_csv(filename: str, raw: bytes) -> List[Dict[str, str]]:
    if not raw:
        raise HTTPException(status_code=422, detail="El archivo está vacío.")
    fn = (filename or "").lower()
    rows_out: List[Dict[str, str]] = []
    if fn.endswith(".xlsx") or fn.endswith(".xlsm"):
        wb = openpyxl.load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
        ws = wb.active
        it = ws.iter_rows(values_only=True)
        headers_raw = next(it, None)
        if not headers_raw:
            return []
        headers = [_norm_header(h) for h in headers_raw]
        for r in it:
            if not any(v is not None and str(v).strip() for v in r):
                continue
            item: Dict[str, str] = {}
            for idx, h in enumerate(headers):
                if not h:
                    continue
                val = r[idx] if idx < len(r) else ""
                if isinstance(val, (datetime, date)):
                    item[h] = val.strftime("%Y-%m-%d")
                else:
                    item[h] = str(val).strip() if val is not None else ""
            rows_out.append(item)
        wb.close()
    else:
        text_data = raw.decode("utf-8-sig", errors="replace")
        reader = csv.DictReader(io.StringIO(text_data))
        for r in reader:
            norm = {_norm_header(k): (v or "").strip() for k, v in r.items() if k}
            if any(norm.values()):
                rows_out.append(norm)
    return rows_out


def _pick(row: Dict[str, str], *keys: str) -> str:
    for k in keys:
        if row.get(k):
            return row[k].strip()
    return ""


def _split_nombre(full: str) -> tuple[str, str, str]:
    parts = [p for p in full.strip().split() if p]
    if len(parts) == 0:
        return ("SIN NOMBRE", "N/D", "")
    if len(parts) == 1:
        return (parts[0], "N/D", "")
    if len(parts) == 2:
        return (parts[0], parts[1], "")
    return (" ".join(parts[:-2]), parts[-2], parts[-1])


def _parse_date_safe(raw: str) -> date:
    s = (raw or "").strip()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(s[:10], fmt).date()
        except ValueError:
            continue
    return date.today()


@router.post("/importar/merqry-personal", status_code=status.HTTP_201_CREATED)
async def importar_personal_merqry_rh(
    file: UploadFile = File(...),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    """
    Importa personal IMSS desde Excel (.xlsx) o CSV exportado de Merqry RH.
    Concilia estrictamente por CURP (actualiza sin duplicar; circuito IMSS_MERQRY).
    """
    rows = _leer_tabla_excel_o_csv(file.filename or "merqry.csv", await file.read())
    if not rows:
        raise HTTPException(status_code=422, detail="No se encontraron filas válidas en el archivo.")

    emp_map = {
        r["clave"]: r["id"]
        for r in (await db.execute(text("SELECT id, clave FROM empresas"))).mappings()
    }
    default_emp_id = emp_map.get("NFA") or next(iter(emp_map.values()))
    default_puesto_id = (await db.execute(text("SELECT id FROM puestos ORDER BY id LIMIT 1"))).scalar()
    default_unidad_id = (await db.execute(text("SELECT id FROM unidades_operativas ORDER BY id LIMIT 1"))).scalar()

    nuevos = 0
    actualizados = 0
    errores: List[Dict[str, Any]] = []

    for idx, r in enumerate(rows, start=2):
        curp = re.sub(r"\s+", "", _pick(r, "CURP")).upper()
        if len(curp) != 18:
            errores.append({"fila": idx, "motivo": f"CURP inválida o faltante ('{curp}')."})
            continue

        nom = _pick(r, "NOMBRE", "NOMBRES")
        ap_pat = _pick(r, "APELLIDO_PATERNO", "PATERNO", "AP_PATERNO")
        ap_mat = _pick(r, "APELLIDO_MATERNO", "MATERNO", "AP_MATERNO")
        if not nom or not ap_pat:
            full = _pick(r, "NOMBRE_COMPLETO", "EMPLEADO", "TRABAJADOR")
            if full:
                nom, ap_pat, ap_mat = _split_nombre(full)
            else:
                errores.append({"fila": idx, "motivo": "Falta nombre del empleado."})
                continue

        num_emp = _pick(r, "NUMERO_EMPLEADO", "NO_EMP", "NO_EMPLEADO", "CLAVE", "ID_MERQRY") or f"MQ-{curp[:6]}-{idx}"
        rfc = _pick(r, "RFC") or None
        nss = _pick(r, "NSS", "IMSS", "NUMERO_IMSS") or None
        tel_em = _pick(r, "TELEFONO_EMERGENCIA", "TEL_EMERGENCIA") or None
        nom_em = _pick(r, "CONTACTO_EMERGENCIA", "EMERGENCIA_NOMBRE") or None
        emp_clave = _pick(r, "EMPRESA", "EMPRESA_CLAVE").upper()
        emp_id = emp_map.get(emp_clave, default_emp_id)
        f_ing = _parse_date_safe(_pick(r, "FECHA_INGRESO", "INGRESO", "FECHA_ALTA"))
        estatus_raw = _pick(r, "ESTATUS", "STATUS").upper()
        estatus = estatus_raw if estatus_raw in {"ACTIVO", "BAJA", "INCAPACIDAD", "SUSPENDIDO"} else "ACTIVO"

        existing_p = (
            await db.execute(
                text("SELECT id::text FROM personas WHERE UPPER(curp) = :curp"),
                {"curp": curp},
            )
        ).mappings().first()

        if existing_p:
            pid = existing_p["id"]
            await db.execute(
                text(
                    """
                    UPDATE personas
                       SET rfc = COALESCE(:rfc, rfc),
                           nss = COALESCE(:nss, nss),
                           contacto_emergencia_nombre = COALESCE(:nem, contacto_emergencia_nombre),
                           contacto_emergencia_telefono = COALESCE(:tem, contacto_emergencia_telefono),
                           actualizado_en = NOW()
                     WHERE id = CAST(:pid AS UUID)
                    """
                ),
                {"pid": pid, "rfc": rfc, "nss": nss, "nem": nom_em, "tem": tel_em},
            )
            has_rel = (
                await db.execute(
                    text("SELECT id::text FROM relaciones_laborales WHERE persona_id = CAST(:pid AS UUID) LIMIT 1"),
                    {"pid": pid},
                )
            ).mappings().first()
            if has_rel:
                actualizados += 1
                continue
        else:
            prow = (
                await db.execute(
                    text(
                        """
                        INSERT INTO personas (
                            curp, rfc, nss, nombre, apellido_paterno, apellido_materno,
                            clave_interna_qr, contacto_emergencia_nombre, contacto_emergencia_telefono
                        ) VALUES (
                            :curp, :rfc, :nss, :nom, :app, :apm,
                            :qr, :nem, :tem
                        )
                        RETURNING id::text
                        """
                    ),
                    {
                        "curp": curp,
                        "rfc": rfc,
                        "nss": nss,
                        "nom": nom[:80],
                        "app": ap_pat[:80],
                        "apm": ap_mat[:80] or None,
                        "qr": f"QR-{num_emp[:20]}",
                        "nem": nom_em,
                        "tem": tel_em,
                    },
                )
            ).mappings().first()
            pid = prow["id"]

        await db.execute(
            text(
                """
                INSERT INTO relaciones_laborales (
                    persona_id, empresa_id, numero_empleado, circuito_pago,
                    puesto_nominal_id, unidad_operativa_id, fecha_ingreso, estatus
                ) VALUES (
                    CAST(:pid AS UUID), :emp, :nemp, 'IMSS_MERQRY',
                    :pto, :uni, :fing, :est
                )
                ON CONFLICT (empresa_id, numero_empleado) DO NOTHING
                """
            ),
            {
                "pid": pid,
                "emp": emp_id,
                "nemp": num_emp[:30],
                "pto": default_puesto_id,
                "uni": default_unidad_id,
                "fing": f_ing,
                "est": estatus,
            },
        )
        nuevos += 1

    await registrar_auditoria(
        db, actor, modulo="rh_integral", accion="IMPORTAR_MERQRY_PERSONAL_IMSS",
        tipo_entidad="relaciones_laborales", id_entidad=(file.filename or "merqry")[:60],
        datos_despues={"nuevos": nuevos, "actualizados": actualizados, "errores": len(errores)},
    )
    await db.commit()
    return {
        "archivo": file.filename,
        "procesados": len(rows),
        "nuevos": nuevos,
        "actualizados": actualizados,
        "errores_count": len(errores),
        "errores": errores[:30],
    }


@router.post("/importar/prospectos-efectivo", status_code=status.HTTP_201_CREATED)
async def importar_prospectos_efectivo_temporada(
    file: UploadFile = File(...),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    """
    Importa Excel (.xlsx) o CSV de personal histórico que trabajó en efectivo/por fuera.
    Los registra como PROSPECTOS DE REINGRESO (solicitudes_empleo estado=DOCUMENTACION,
    es_reingreso=TRUE, esquema=ESPECIAL_EFECTIVO) con expediente listo para subir documentos
    y solo confirmar su regreso al arrancar temporada.
    """
    rows = _leer_tabla_excel_o_csv(file.filename or "efectivo.xlsx", await file.read())
    if not rows:
        raise HTTPException(status_code=422, detail="No se encontraron filas válidas en el archivo.")

    puestos_db = [
        dict(r._mapping)
        for r in await db.execute(
            text("SELECT id, nombre, area_funcional FROM puestos_perfiles WHERE activo = TRUE ORDER BY id")
        )
    ]
    default_puesto = next((p for p in puestos_db if p["area_funcional"] == "COSECHA"), puestos_db[0])

    nuevos = 0
    actualizados = 0
    errores: List[Dict[str, Any]] = []
    periodo = f"TEMP-{date.today().year}"

    for idx, r in enumerate(rows, start=2):
        curp = re.sub(r"\s+", "", _pick(r, "CURP")).upper()
        if len(curp) != 18:
            errores.append({"fila": idx, "motivo": f"CURP inválida o faltante ('{curp}')."})
            continue

        nombre_comp = _pick(r, "NOMBRE_COMPLETO", "TRABAJADOR", "NOMBRES", "NOMBRE")
        ap_pat = _pick(r, "APELLIDO_PATERNO", "APELLIDOPATERNO", "PATERNO")
        ap_mat = _pick(r, "APELLIDO_MATERNO", "APELLIDOMATERNO", "MATERNO")
        if ap_pat and ap_pat.upper() not in nombre_comp.upper():
            nombre_comp = f"{nombre_comp} {ap_pat} {ap_mat}".strip()
        if len(nombre_comp) < 3:
            errores.append({"fila": idx, "motivo": "Falta nombre completo."})
            continue

        tel = _pick(r, "TELEFONO", "TELEFONO_WHATSAPP", "CELULAR", "WHATSAPP") or "0000000000"
        loc = _pick(r, "LOCALIDAD", "COMUNIDAD", "MUNICIPIO", "DOMICILIO") or None
        esc = _pick(r, "ESCOLARIDAD") or None
        depto_txt = _pick(r, "DEPARTAMENTO")
        est_prev = _pick(r, "PERSONALESTATUS", "ESTATUS")
        exp_raw = _pick(r, "EXPERIENCIA", "EXPERIENCIA_BERRIES", "CULTIVO", "NOTAS")
        exp = exp_raw or (f"{depto_txt} ({est_prev})".strip(" ()") if (depto_txt or est_prev) else "Trabajó temporada anterior")
        emp_raw = _pick(r, "EMPRESA", "EMPRESA_PREFERIDA").upper()
        if emp_raw in {"1", "BIO", "BIO-ORGANICOS"}:
            emp_pref = "BIO"
        elif emp_raw in {"2", "NFA", "NATURAL", "NATURAL FRUITS"}:
            emp_pref = "NFA"
        elif emp_raw in {"NFA", "BIO", "AMBAS"}:
            emp_pref = emp_raw
        else:
            emp_pref = "AMBAS"

        puesto_txt = _pick(r, "PUESTO", "AREA", "AREA_INTERES").lower()
        puesto_match = next(
            (p for p in puestos_db if puesto_txt and (puesto_txt in p["nombre"].lower() or puesto_txt in p["area_funcional"].lower())),
            default_puesto,
        )

        transp = _pick(r, "TRANSPORTE", "REQUIERE_TRANSPORTE").upper() in {"SI", "SÍ", "TRUE", "1", "X"}
        villas = _pick(r, "VILLAS", "REQUIERE_VILLAS").upper() in {"SI", "SÍ", "TRUE", "1", "X"}

        existente = (
            await db.execute(
                text(
                    """
                    SELECT id::text FROM solicitudes_empleo
                    WHERE UPPER(curp) = :curp AND estado NOT IN ('CONTRATADO', 'DESCARTADO')
                    ORDER BY creado_en DESC LIMIT 1
                    """
                ),
                {"curp": curp},
            )
        ).mappings().first()

        if existente:
            await db.execute(
                text(
                    """
                    UPDATE solicitudes_empleo
                       SET nombre_completo = :nom,
                           telefono = COALESCE(NULLIF(:tel, '0000000000'), telefono),
                           localidad = COALESCE(:loc, localidad),
                           escolaridad = COALESCE(:esc, escolaridad),
                           experiencia_berries = COALESCE(:exp, experiencia_berries),
                           requiere_transporte = :tr,
                           requiere_villas = :vi,
                           es_reingreso = TRUE,
                           alerta_reingreso = 'Histórico temporada anterior (efectivo) — expediente listo para confirmar regreso.',
                           actualizado_en = NOW()
                     WHERE id = CAST(:sid AS UUID)
                    """
                ),
                {
                    "sid": existente["id"],
                    "nom": nombre_comp[:180],
                    "tel": tel[:30],
                    "loc": loc,
                    "esc": esc,
                    "exp": exp,
                    "tr": transp,
                    "vi": villas,
                },
            )
            actualizados += 1
        else:
            folio = f"HIST-{date.today().year}-{idx:04d}-{curp[:4]}"
            srow = (
                await db.execute(
                    text(
                        """
                        INSERT INTO solicitudes_empleo (
                            folio, empresa_preferida, nombre_completo, telefono, curp,
                            localidad, escolaridad, requiere_transporte, requiere_villas,
                            experiencia_berries, area_interes, puesto_id, canal_origen,
                            esquema_pago_propuesto, estado, es_reingreso, alerta_reingreso,
                            periodo_clave
                        ) VALUES (
                            :fol, :emp, :nom, :tel, :curp,
                            :loc, :esc, :tr, :vi,
                            :exp, :area, :pid, 'IMPORTACION_HISTORICO_EFECTIVO',
                            'ESPECIAL_EFECTIVO', 'DOCUMENTACION', TRUE,
                            'Histórico temporada anterior (efectivo) — expediente listo para confirmar regreso.',
                            :per
                        )
                        RETURNING id::text
                        """
                    ),
                    {
                        "fol": folio[:40],
                        "emp": emp_pref,
                        "nom": nombre_comp[:180],
                        "tel": tel[:30],
                        "curp": curp,
                        "loc": loc,
                        "esc": esc,
                        "tr": transp,
                        "vi": villas,
                        "exp": exp,
                        "area": puesto_match["area_funcional"],
                        "pid": puesto_match["id"],
                        "per": periodo,
                    },
                )
            ).mappings().first()
            sid = srow["id"]
            # Inicializar checklist de documentos para que puedan subir archivos antes de que lleguen
            for tdoc in ("INE", "CURP", "ACTA_NACIMIENTO", "COMPROBANTE_DOMICILIO", "CERTIFICADO_MEDICO"):
                await db.execute(
                    text(
                        """
                        INSERT INTO expedientes_documentos (
                            solicitud_id, tipo_documento, estatus, obligatorio_segun_esquema
                        ) VALUES (CAST(:sid AS UUID), :tdoc, 'PENDIENTE', TRUE)
                        ON CONFLICT (solicitud_id, tipo_documento) DO NOTHING
                        """
                    ),
                    {"sid": sid, "tdoc": tdoc},
                )
            nuevos += 1

    await registrar_auditoria(
        db, actor, modulo="rh_integral", accion="IMPORTAR_PROSPECTOS_HISTORICO_EFECTIVO",
        tipo_entidad="solicitudes_empleo", id_entidad=(file.filename or "efectivo")[:60],
        datos_despues={"prospectos_nuevos": nuevos, "actualizados": actualizados, "errores": len(errores)},
    )
    await db.commit()
    return {
        "archivo": file.filename,
        "procesados": len(rows),
        "prospectos_nuevos": nuevos,
        "actualizados": actualizados,
        "errores_count": len(errores),
        "errores": errores[:30],
    }


class ProspectoDecisionIn(BaseModel):
    estado: str = Field(..., pattern="^(DOCUMENTACION|PRUEBAS_APROBADAS|DESCARTADO)$")
    notas: Optional[str] = None


@router.get("/prospectos-reingreso")
async def listar_prospectos_reingreso(
    q: Optional[str] = Query(None),
    solo_con_telefono: bool = Query(False),
    estado: Optional[str] = Query(None),
    limit: int = Query(200, ge=10, le=1000),
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["(s.canal_origen = 'IMPORTACION_HISTORICO_EFECTIVO' OR s.es_reingreso = TRUE)"]
    params: Dict[str, Any] = {"lim": limit}
    if q and q.strip():
        clauses.append("(UPPER(s.nombre_completo) LIKE :q OR UPPER(COALESCE(s.curp,'')) LIKE :q OR COALESCE(s.telefono,'') LIKE :q)")
        params["q"] = f"%{q.strip().upper()}%"
    if solo_con_telefono:
        clauses.append("s.telefono IS NOT NULL AND s.telefono <> '' AND s.telefono <> '0000000000'")
    if estado and estado.strip():
        clauses.append("s.estado = :est")
        params["est"] = estado.strip().upper()

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT s.id::text, s.folio, s.nombre_completo, s.curp, s.telefono,
                       s.empresa_preferida, s.area_interes, s.localidad,
                       s.experiencia_berries, s.estado, s.alerta_reingreso,
                       p.nombre AS puesto_nombre
                FROM solicitudes_empleo s
                LEFT JOIN puestos_perfiles p ON p.id = s.puesto_id
                WHERE {' AND '.join(clauses)}
                ORDER BY (s.estado = 'PRUEBAS_APROBADAS') DESC,
                         (s.telefono IS NOT NULL AND s.telefono <> '0000000000') DESC,
                         s.nombre_completo
                LIMIT :lim
                """
            ),
            params,
        )
    ]
    counts = (
        await db.execute(
            text(
                """
                SELECT
                    COUNT(*) AS total,
                    COUNT(*) FILTER (WHERE telefono IS NOT NULL AND telefono <> '' AND telefono <> '0000000000') AS con_telefono,
                    COUNT(*) FILTER (WHERE estado = 'PRUEBAS_APROBADAS') AS seleccionados,
                    COUNT(*) FILTER (WHERE estado = 'DESCARTADO') AS descartados
                FROM solicitudes_empleo
                WHERE canal_origen = 'IMPORTACION_HISTORICO_EFECTIVO' OR es_reingreso = TRUE
                """
            )
        )
    ).mappings().first()
    return {"resumen": dict(counts) if counts else {}, "items": rows}


@router.patch("/prospectos-reingreso/{solicitud_id}")
async def decidir_prospecto_reingreso(
    solicitud_id: str,
    data: ProspectoDecisionIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    sid = _uuid(solicitud_id, "solicitud_id")
    row = (
        await db.execute(
            text(
                """
                UPDATE solicitudes_empleo
                   SET estado = :est,
                       alerta_reingreso = COALESCE(:not, alerta_reingreso),
                       actualizado_en = NOW()
                 WHERE id = CAST(:sid AS UUID)
                RETURNING id::text, nombre_completo, estado
                """
            ),
            {"sid": sid, "est": data.estado, "not": data.notas},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Prospecto no encontrado.")
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_integral", accion="DECIDIR_PROSPECTO_REINGRESO",
        tipo_entidad="solicitudes_empleo", id_entidad=sid, datos_despues=updated,
    )
    await db.commit()
    return updated
