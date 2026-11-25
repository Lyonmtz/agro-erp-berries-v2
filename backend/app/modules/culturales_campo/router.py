"""
Router FastAPI — Labores Culturales Integrales (Grower -> Jefatura Ydania -> Supervisión Tablet):
  - Plan del Grower independiente de camiones (módulo, lado NORTE/SUR/COMPLETO, meta física, ritmo/h)
  - Reparto de Jefatura (Ydania) por lado/tramo, propuesta de 1 o 2 personas (pareja) con filtro de ocupación
  - Confirmación de equipo en Tablet (con firma NIP) e inicio de reloj solo en la fecha programada
  - Pausas individuales (COMIDA / BANO / OTRA_LABOR) y regreso con tiempo real
  - Captura de línea física (1 sola unidad para el módulo aunque sea pareja), atribuida solo a integrantes presentes
  - Retrabajo separado del avance original + bloqueo de línea duplicada
  - Cierre de turno con reprogramación automática del saldo pendiente
  - Tablero Cultural consolidado + reporte por trabajador para prenómina/costos
"""

from datetime import date, datetime, timezone
import json
from typing import Any, Dict, List, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.database import get_db
from app.core.security import AuthenticatedActor, require_permission

router = APIRouter(
    prefix="/api/v1/culturales-pro",
    tags=["Labores Culturales Pro (Grower · Jefatura · Parejas)"],
)


def _uuid(raw: str, label: str = "ID") -> str:
    try:
        return str(uuid.UUID(raw))
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=404, detail=f"{label} inválido.") from exc


# ============================================================================
# SCHEMAS
# ============================================================================


class EncargoGrowerIn(BaseModel):
    fecha_programada: date
    cultivo_codigo: str = Field("FRAMB", max_length=20)
    lote_id: Optional[int] = None
    modulo_codigo: str = Field(..., min_length=2, max_length=50)
    lado: str = Field("COMPLETO", pattern="^(NORTE|SUR|COMPLETO)$")
    labor_codigo: str = Field(..., min_length=2, max_length=40)
    labor_nombre: str = Field(..., min_length=2, max_length=120)
    unidad_medida: str = Field("LINEA", max_length=20)
    meta_unidades: float = Field(40.0, gt=0)
    ritmo_esperado_hora: Optional[float] = Field(None, gt=0)
    notas: Optional[str] = None


class RepartoTramoIn(BaseModel):
    lado: str = Field("NORTE", pattern="^(NORTE|SUR|COMPLETO)$")
    tramo_texto: Optional[str] = Field(None, max_length=80)
    meta_unidades: float = Field(..., gt=0)
    ritmo_esperado_hora: Optional[float] = Field(None, gt=0)
    supervisor_nombre: Optional[str] = Field(None, max_length=120)
    es_retrabajo: bool = False
    personas_ids: List[str] = Field(default_factory=list, max_length=2)
    notas: Optional[str] = None


class RepartirEncargoIn(BaseModel):
    tramos: List[RepartoTramoIn] = Field(..., min_length=1)


class ConfirmarEquipoIn(BaseModel):
    personas_ids: List[str] = Field(..., min_length=1, max_length=2)
    nip_confirmado: bool = True


class PausaIntegranteIn(BaseModel):
    persona_id: str
    accion: str = Field(..., pattern="^(INICIAR|REGRESAR)$")
    motivo: str = Field("BANO", pattern="^(COMIDA|BANO|OTRA_LABOR)$")
    notas: Optional[str] = None


class CapturarLineaIn(BaseModel):
    numero_linea: Optional[int] = Field(None, ge=1, le=500)
    unidades: float = Field(1.0, gt=0)
    es_retrabajo: bool = False
    notas: Optional[str] = None


class CerrarAsignacionIn(BaseModel):
    reprogramar_para_fecha: Optional[date] = None
    notas: Optional[str] = None


# ============================================================================
# HELPERS DE DISPONIBILIDAD Y CARGA DE INTEGRANTES
# ============================================================================


async def _verificar_ocupacion_personas(
    db: AsyncSession,
    fecha_jornada: date,
    persona_ids: List[str],
    excluir_asignacion_id: Optional[str] = None,
) -> None:
    if not persona_ids:
        return
    clean_ids = [_uuid(p, "persona_id") for p in persona_ids]
    if len(set(clean_ids)) != len(clean_ids):
        raise HTTPException(status_code=409, detail="No puedes asignar a la misma persona dos veces en la pareja.")

    for pid in clean_ids:
        q = """
            SELECT a.id::text, a.modulo_codigo, a.lado, a.labor_nombre, i.nombre_completo
            FROM cult_asignacion_integrantes i
            JOIN cult_asignaciones_equipo a ON a.id = i.asignacion_id
            WHERE i.persona_id = CAST(:pid AS uuid)
              AND a.fecha_jornada = :fec
              AND a.estatus IN ('PROPUESTO', 'POR_INICIAR', 'EN_CURSO')
        """
        params: Dict[str, Any] = {"pid": pid, "fec": fecha_jornada}
        if excluir_asignacion_id:
            q += " AND a.id <> CAST(:exid AS uuid)"
            params["exid"] = excluir_asignacion_id
        q += " LIMIT 1"
        conflict = (await db.execute(text(q), params)).mappings().first()
        if conflict:
            raise HTTPException(
                status_code=409,
                detail=(
                    f"OCUPACION_SIMULTANEA: {conflict['nombre_completo']} ya tiene labor abierta hoy "
                    f"({conflict['labor_nombre']} en {conflict['modulo_codigo']} {conflict['lado']})."
                ),
            )


async def _insertar_integrantes(
    db: AsyncSession,
    asignacion_id: str,
    persona_ids: List[str],
    nip_confirmado: bool = False,
) -> List[Dict[str, Any]]:
    inserted = []
    for raw_pid in persona_ids:
        pid = _uuid(raw_pid, "persona_id")
        per = (
            await db.execute(
                text(
                    """
                    SELECT p.id::text AS persona_id,
                           TRIM(p.nombre || ' ' || p.apellido_paterno || ' ' || COALESCE(p.apellido_materno, '')) AS nombre_completo,
                           rl.id::text AS relacion_laboral_id,
                           COALESCE(rl.numero_empleado, 'S/N') AS numero_empleado
                    FROM personas p
                    LEFT JOIN relaciones_laborales rl
                           ON rl.persona_id = p.id AND rl.estatus = 'ACTIVO'
                    WHERE p.id = CAST(:pid AS uuid)
                    ORDER BY rl.creado_en DESC NULLS LAST
                    LIMIT 1
                    """
                ),
                {"pid": pid},
            )
        ).mappings().first()
        if not per:
            raise HTTPException(status_code=404, detail=f"Persona {pid} no encontrada.")

        row = (
            await db.execute(
                text(
                    """
                    INSERT INTO cult_asignacion_integrantes (
                        asignacion_id, persona_id, relacion_laboral_id,
                        numero_empleado, nombre_completo, nip_confirmado
                    ) VALUES (
                        CAST(:aid AS uuid), CAST(:pid AS uuid), CAST(:rlid AS uuid),
                        :num, :nom, :nip
                    )
                    RETURNING id::text, persona_id::text, numero_empleado, nombre_completo,
                              en_pausa, pausa_motivo, minutos_pausa_total,
                              lineas_atribuidas::float, retrabajo_atribuido::float, nip_confirmado
                    """
                ),
                {
                    "aid": asignacion_id,
                    "pid": pid,
                    "rlid": per["relacion_laboral_id"],
                    "num": per["numero_empleado"],
                    "nom": per["nombre_completo"],
                    "nip": nip_confirmado,
                },
            )
        ).mappings().first()
        inserted.append(dict(row))
    return inserted


async def _cargar_asignaciones_con_integrantes(
    db: AsyncSession, where_sql: str, params: Dict[str, Any]
) -> List[Dict[str, Any]]:
    asigs = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT id::text, encargo_id::text, fecha_jornada::text, cultivo_codigo,
                       lote_id, modulo_codigo, lado, tramo_texto,
                       labor_codigo, labor_nombre, unidad_medida,
                       meta_unidades::float, ritmo_esperado_hora::float,
                       supervisor_nombre, es_retrabajo, estatus,
                       iniciado_en::text, cerrado_en::text,
                       lineas_originales_hechas::float, lineas_retrabajo_hechas::float,
                       notas
                FROM cult_asignaciones_equipo
                WHERE {where_sql}
                ORDER BY fecha_jornada DESC,
                         CASE estatus WHEN 'EN_CURSO' THEN 1 WHEN 'POR_INICIAR' THEN 2 WHEN 'PROPUESTO' THEN 3 ELSE 4 END,
                         creado_en DESC
                LIMIT 200
                """
            ),
            params,
        )
    ]
    if not asigs:
        return []
    ids = [a["id"] for a in asigs]
    integs_rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id::text, asignacion_id::text, persona_id::text, relacion_laboral_id::text,
                       numero_empleado, nombre_completo, en_pausa, pausa_motivo,
                       pausa_desde::text, minutos_pausa_total,
                       lineas_atribuidas::float, retrabajo_atribuido::float, nip_confirmado
                FROM cult_asignacion_integrantes
                WHERE asignacion_id = ANY(CAST(:ids AS uuid[]))
                ORDER BY creado_en
                """
            ),
            {"ids": ids},
        )
    ]
    by_asig: Dict[str, List[Dict[str, Any]]] = {}
    for ig in integs_rows:
        by_asig.setdefault(ig["asignacion_id"], []).append(ig)
    for a in asigs:
        a["integrantes"] = by_asig.get(a["id"], [])
        a["saldo_pendiente"] = round(max(0.0, a["meta_unidades"] - a["lineas_originales_hechas"]), 2)
        a["avance_pct"] = (
            round((a["lineas_originales_hechas"] / a["meta_unidades"]) * 100.0, 1)
            if a["meta_unidades"] > 0
            else 0.0
        )
    return asigs


# ============================================================================
# 1. PLAN DEL GROWER (ENCARGOS ANTICIPADOS SIN CAMIÓN)
# ============================================================================


@router.get("/encargos")
async def listar_encargos_grower(
    fecha: Optional[date] = Query(None),
    estatus: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("agronomia.leer", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["1=1"]
    params: Dict[str, Any] = {}
    if fecha:
        clauses.append("fecha_programada = :fec")
        params["fec"] = fecha
    if estatus:
        clauses.append("estatus = :est")
        params["est"] = estatus.strip().upper()
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT id::text, fecha_programada::text, cultivo_codigo, lote_id,
                       modulo_codigo, lado, labor_codigo, labor_nombre, unidad_medida,
                       meta_unidades::float, ritmo_esperado_hora::float, estatus,
                       encargo_origen_id::text, notas, creado_en::text
                FROM cult_encargos_grower
                WHERE {' AND '.join(clauses)}
                ORDER BY fecha_programada DESC, creado_en DESC
                LIMIT 150
                """
            ),
            params,
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("/encargos", status_code=status.HTTP_201_CREATED)
async def crear_encargo_grower(
    data: EncargoGrowerIn,
    actor: AuthenticatedActor = Depends(require_permission("agronomia.escribir", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    row = (
        await db.execute(
            text(
                """
                INSERT INTO cult_encargos_grower (
                    fecha_programada, cultivo_codigo, lote_id, modulo_codigo, lado,
                    labor_codigo, labor_nombre, unidad_medida, meta_unidades,
                    ritmo_esperado_hora, estatus, notas, creado_por_usuario_id
                ) VALUES (
                    :fec, :cul, :lid, :mod, :lado,
                    :lcod, :lnom, :uni, :meta,
                    :rit, 'PENDIENTE_REPARTO', :not, CAST(:uid AS uuid)
                )
                RETURNING id::text, fecha_programada::text, cultivo_codigo, modulo_codigo,
                          lado, labor_codigo, labor_nombre, unidad_medida,
                          meta_unidades::float, ritmo_esperado_hora::float, estatus
                """
            ),
            {
                "fec": data.fecha_programada,
                "cul": data.cultivo_codigo.strip().upper(),
                "lid": data.lote_id,
                "mod": data.modulo_codigo.strip().upper(),
                "lado": data.lado,
                "lcod": data.labor_codigo.strip().upper(),
                "lnom": data.labor_nombre.strip(),
                "uni": data.unidad_medida.strip().upper(),
                "meta": data.meta_unidades,
                "rit": data.ritmo_esperado_hora,
                "not": data.notas,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="culturales_campo", accion="CREAR_ENCARGO_GROWER",
        tipo_entidad="cult_encargos_grower", id_entidad=created["id"], datos_despues=created,
    )
    await db.commit()
    return created


# ============================================================================
# 2. DISPONIBILIDAD DE PERSONAL Y REPARTO DE JEFATURA (YDANIA)
# ============================================================================


@router.get("/disponibles")
async def listar_personal_disponible_cultural(
    fecha: date = Query(default_factory=date.today),
    q: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("agronomia.leer", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    params: Dict[str, Any] = {"fec": fecha}
    where_q = ""
    if q and q.strip():
        where_q = "AND (UPPER(p.nombre || ' ' || p.apellido_paterno) LIKE :q OR UPPER(rl.numero_empleado) LIKE :q)"
        params["q"] = f"%{q.strip().upper()}%"

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT DISTINCT ON (p.id)
                       p.id::text AS persona_id,
                       rl.id::text AS relacion_laboral_id,
                       rl.numero_empleado,
                       TRIM(p.nombre || ' ' || p.apellido_paterno || ' ' || COALESCE(p.apellido_materno, '')) AS nombre_completo,
                       rl.circuito_pago,
                       e.clave AS empresa_clave,
                       EXISTS (
                           SELECT 1
                           FROM cult_asignacion_integrantes ci
                           JOIN cult_asignaciones_equipo ca ON ca.id = ci.asignacion_id
                           WHERE ci.persona_id = p.id
                             AND ca.fecha_jornada = :fec
                             AND ca.estatus IN ('PROPUESTO', 'POR_INICIAR', 'EN_CURSO')
                       ) AS ocupado_hoy
                FROM relaciones_laborales rl
                JOIN personas p ON p.id = rl.persona_id
                JOIN empresas e ON e.id = rl.empresa_id
                WHERE rl.estatus = 'ACTIVO'
                  {where_q}
                ORDER BY p.id, rl.creado_en DESC
                LIMIT 200
                """
            ),
            params,
        )
    ]
    rows.sort(key=lambda x: (x["ocupado_hoy"], x["numero_empleado"]))
    return {"fecha": str(fecha), "total": len(rows), "items": rows}


@router.post("/encargos/{encargo_id}/repartir", status_code=status.HTTP_201_CREATED)
async def repartir_encargo_jefatura(
    encargo_id: str,
    data: RepartirEncargoIn,
    actor: AuthenticatedActor = Depends(require_permission("agronomia.escribir", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    eid = _uuid(encargo_id, "encargo_id")
    enc = (
        await db.execute(
            text("SELECT * FROM cult_encargos_grower WHERE id = CAST(:id AS uuid)"),
            {"id": eid},
        )
    ).mappings().first()
    if not enc:
        raise HTTPException(status_code=404, detail="Encargo del Grower no encontrado.")

    creadas = []
    # Validar que no repitan la misma persona entre tramos de este mismo reparto
    vistas_en_reparto: set[str] = set()
    for t in data.tramos:
        for pid in t.personas_ids:
            clean = _uuid(pid, "persona_id")
            if clean in vistas_en_reparto:
                raise HTTPException(status_code=409, detail="No puedes proponer a la misma persona en dos tramos el mismo día.")
            vistas_en_reparto.add(clean)
        await _verificar_ocupacion_personas(db, enc["fecha_programada"], t.personas_ids)

        estatus_ini = "POR_INICIAR" if t.personas_ids else "PROPUESTO"
        asig = (
            await db.execute(
                text(
                    """
                    INSERT INTO cult_asignaciones_equipo (
                        encargo_id, fecha_jornada, cultivo_codigo, lote_id, modulo_codigo,
                        lado, tramo_texto, labor_codigo, labor_nombre, unidad_medida,
                        meta_unidades, ritmo_esperado_hora, supervisor_nombre,
                        es_retrabajo, estatus, notas, creado_por_usuario_id
                    ) VALUES (
                        CAST(:eid AS uuid), :fec, :cul, :lid, :mod,
                        :lado, :tram, :lcod, :lnom, :uni,
                        :meta, :rit, :sup,
                        :ret, :est, :not, CAST(:uid AS uuid)
                    )
                    RETURNING id::text, fecha_jornada::text, modulo_codigo, lado, tramo_texto,
                              labor_nombre, meta_unidades::float, estatus
                    """
                ),
                {
                    "eid": eid,
                    "fec": enc["fecha_programada"],
                    "cul": enc["cultivo_codigo"],
                    "lid": enc["lote_id"],
                    "mod": enc["modulo_codigo"],
                    "lado": t.lado,
                    "tram": t.tramo_texto,
                    "lcod": enc["labor_codigo"],
                    "lnom": enc["labor_nombre"],
                    "uni": enc["unidad_medida"],
                    "meta": t.meta_unidades,
                    "rit": t.ritmo_esperado_hora or enc["ritmo_esperado_hora"],
                    "sup": t.supervisor_nombre,
                    "ret": t.es_retrabajo,
                    "est": estatus_ini,
                    "not": t.notas,
                    "uid": actor.usuario_id,
                },
            )
        ).mappings().first()
        asig_d = dict(asig)
        asig_d["integrantes"] = await _insertar_integrantes(db, asig_d["id"], t.personas_ids, nip_confirmado=False)
        creadas.append(asig_d)

    await db.execute(
        text("UPDATE cult_encargos_grower SET estatus = 'REPARTIDO', actualizado_en = NOW() WHERE id = CAST(:id AS uuid)"),
        {"id": eid},
    )
    await registrar_auditoria(
        db, actor, modulo="culturales_campo", accion="REPARTIR_ENCARGO_JEFATURA",
        tipo_entidad="cult_encargos_grower", id_entidad=eid,
        datos_despues={"asignaciones_creadas": len(creadas)},
    )
    await db.commit()
    return {"encargo_id": eid, "asignaciones": creadas}


# ============================================================================
# 3. EJECUCIÓN EN TABLET (CONFIRMAR PAREJA, INICIAR, PAUSAS, LÍNEAS, CIERRE)
# ============================================================================


@router.get("/asignaciones")
async def listar_asignaciones_culturales(
    fecha: Optional[date] = Query(None),
    estatus: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("agronomia.leer", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["1=1"]
    params: Dict[str, Any] = {}
    if fecha:
        clauses.append("fecha_jornada = :fec")
        params["fec"] = fecha
    if estatus:
        clauses.append("estatus = :est")
        params["est"] = estatus.strip().upper()
    items = await _cargar_asignaciones_con_integrantes(db, " AND ".join(clauses), params)
    return {"count": len(items), "items": items}


@router.post("/asignaciones/{asignacion_id}/confirmar-equipo")
async def confirmar_equipo_tablet(
    asignacion_id: str,
    data: ConfirmarEquipoIn,
    actor: AuthenticatedActor = Depends(require_permission("agronomia.escribir", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    aid = _uuid(asignacion_id, "asignacion_id")
    asig = (
        await db.execute(
            text("SELECT id::text, fecha_jornada, estatus FROM cult_asignaciones_equipo WHERE id = CAST(:id AS uuid)"),
            {"id": aid},
        )
    ).mappings().first()
    if not asig:
        raise HTTPException(status_code=404, detail="Asignación no encontrada.")
    if asig["estatus"] in ("EN_CURSO", "CERRADO"):
        raise HTTPException(status_code=409, detail=f"No se puede cambiar equipo en estado {asig['estatus']}.")

    await _verificar_ocupacion_personas(db, asig["fecha_jornada"], data.personas_ids, excluir_asignacion_id=aid)
    await db.execute(
        text("DELETE FROM cult_asignacion_integrantes WHERE asignacion_id = CAST(:aid AS uuid)"),
        {"aid": aid},
    )
    integrantes = await _insertar_integrantes(db, aid, data.personas_ids, nip_confirmado=data.nip_confirmado)
    await db.execute(
        text("UPDATE cult_asignaciones_equipo SET estatus = 'POR_INICIAR', actualizado_en = NOW() WHERE id = CAST(:aid AS uuid)"),
        {"aid": aid},
    )
    await db.commit()
    return {"asignacion_id": aid, "estatus": "POR_INICIAR", "integrantes": integrantes}


@router.post("/asignaciones/{asignacion_id}/iniciar")
async def iniciar_labor_tablet(
    asignacion_id: str,
    actor: AuthenticatedActor = Depends(require_permission("agronomia.escribir", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    aid = _uuid(asignacion_id, "asignacion_id")
    asig = (
        await db.execute(
            text("SELECT id::text, encargo_id::text, fecha_jornada, estatus FROM cult_asignaciones_equipo WHERE id = CAST(:id AS uuid)"),
            {"id": aid},
        )
    ).mappings().first()
    if not asig:
        raise HTTPException(status_code=404, detail="Asignación no encontrada.")
    if asig["estatus"] != "POR_INICIAR":
        raise HTTPException(status_code=409, detail=f"La asignación está en estado {asig['estatus']}; primero confirma el equipo.")

    hoy = date.today()
    if asig["fecha_jornada"] > hoy:
        raise HTTPException(
            status_code=409,
            detail=f"JORNADA_FUTURA: Esta labor está programada para {asig['fecha_jornada']} (fecha posterior a hoy {hoy}). Solo puede iniciarse en su fecha.",
        )

    integ_cnt = (
        await db.execute(
            text("SELECT COUNT(*) FROM cult_asignacion_integrantes WHERE asignacion_id = CAST(:aid AS uuid)"),
            {"aid": aid},
        )
    ).scalar()
    if not integ_cnt:
        raise HTTPException(status_code=409, detail="Confirma al menos 1 persona antes de iniciar la labor.")

    row = (
        await db.execute(
            text(
                """
                UPDATE cult_asignaciones_equipo
                   SET estatus = 'EN_CURSO',
                       iniciado_en = COALESCE(iniciado_en, NOW()),
                       actualizado_en = NOW()
                 WHERE id = CAST(:aid AS uuid)
                RETURNING id::text, estatus, iniciado_en::text
                """
            ),
            {"aid": aid},
        )
    ).mappings().first()
    if asig["encargo_id"]:
        await db.execute(
            text("UPDATE cult_encargos_grower SET estatus = 'EN_CURSO', actualizado_en = NOW() WHERE id = CAST(:eid AS uuid)"),
            {"eid": asig["encargo_id"]},
        )
    await db.commit()
    return dict(row)


@router.post("/asignaciones/{asignacion_id}/pausa")
async def registrar_pausa_integrante(
    asignacion_id: str,
    data: PausaIntegranteIn,
    actor: AuthenticatedActor = Depends(require_permission("agronomia.escribir", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    aid = _uuid(asignacion_id, "asignacion_id")
    pid = _uuid(data.persona_id, "persona_id")

    ig = (
        await db.execute(
            text(
                """
                SELECT i.id::text AS integrante_id, i.en_pausa, i.pausa_desde, i.minutos_pausa_total,
                       a.estatus
                FROM cult_asignacion_integrantes i
                JOIN cult_asignaciones_equipo a ON a.id = i.asignacion_id
                WHERE i.asignacion_id = CAST(:aid AS uuid) AND i.persona_id = CAST(:pid AS uuid)
                """
            ),
            {"aid": aid, "pid": pid},
        )
    ).mappings().first()
    if not ig:
        raise HTTPException(status_code=404, detail="Integrante no encontrado en esta asignación.")
    if ig["estatus"] != "EN_CURSO":
        raise HTTPException(status_code=409, detail="Solo puedes registrar pausas cuando la labor está EN_CURSO.")

    if data.accion == "INICIAR":
        if ig["en_pausa"]:
            raise HTTPException(status_code=409, detail="Este integrante ya tiene una pausa abierta.")
        await db.execute(
            text(
                """
                UPDATE cult_asignacion_integrantes
                   SET en_pausa = TRUE, pausa_motivo = :mot, pausa_desde = NOW()
                 WHERE id = CAST(:igid AS uuid)
                """
            ),
            {"igid": ig["integrante_id"], "mot": data.motivo},
        )
        await db.execute(
            text(
                """
                INSERT INTO cult_pausas_log (asignacion_id, integrante_id, persona_id, motivo, notas)
                VALUES (CAST(:aid AS uuid), CAST(:igid AS uuid), CAST(:pid AS uuid), :mot, :not)
                """
            ),
            {"aid": aid, "igid": ig["integrante_id"], "pid": pid, "mot": data.motivo, "not": data.notas},
        )
        await db.commit()
        return {"asignacion_id": aid, "persona_id": pid, "en_pausa": True, "motivo": data.motivo}

    # REGRESAR
    if not ig["en_pausa"]:
        raise HTTPException(status_code=409, detail="Este integrante no tiene ninguna pausa abierta.")
    pausa_desde = ig["pausa_desde"] or datetime.now(timezone.utc)
    now = datetime.now(timezone.utc)
    mins = max(1, int((now - pausa_desde).total_seconds() // 60))
    await db.execute(
        text(
            """
            UPDATE cult_asignacion_integrantes
               SET en_pausa = FALSE,
                   pausa_motivo = NULL,
                   pausa_desde = NULL,
                   minutos_pausa_total = minutos_pausa_total + :mins
             WHERE id = CAST(:igid AS uuid)
            """
        ),
        {"igid": ig["integrante_id"], "mins": mins},
    )
    await db.execute(
        text(
            """
            UPDATE cult_pausas_log
               SET fin_en = NOW(), minutos = :mins
             WHERE integrante_id = CAST(:igid AS uuid) AND fin_en IS NULL
            """
        ),
        {"igid": ig["integrante_id"], "mins": mins},
    )
    await db.commit()
    return {"asignacion_id": aid, "persona_id": pid, "en_pausa": False, "minutos_registrados": mins}


@router.post("/asignaciones/{asignacion_id}/capturar-linea", status_code=status.HTTP_201_CREATED)
async def capturar_linea_cultural(
    asignacion_id: str,
    data: CapturarLineaIn,
    actor: AuthenticatedActor = Depends(require_permission("agronomia.escribir", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    aid = _uuid(asignacion_id, "asignacion_id")
    asig = (
        await db.execute(
            text(
                """
                SELECT id::text, fecha_jornada, modulo_codigo, lado, labor_codigo,
                       es_retrabajo AS asig_retrabajo, estatus
                FROM cult_asignaciones_equipo
                WHERE id = CAST(:id AS uuid)
                FOR UPDATE
                """
            ),
            {"id": aid},
        )
    ).mappings().first()
    if not asig:
        raise HTTPException(status_code=404, detail="Asignación no encontrada.")
    if asig["estatus"] != "EN_CURSO":
        raise HTTPException(status_code=409, detail="La labor debe estar EN_CURSO para capturar avance.")

    es_ret = bool(data.es_retrabajo or asig["asig_retrabajo"])

    # Verificar que no se duplique número de línea original en el mismo módulo/lado/labor/fecha
    if data.numero_linea is not None and not es_ret:
        dup = (
            await db.execute(
                text(
                    """
                    SELECT c.id::text
                    FROM cult_capturas_lineas c
                    JOIN cult_asignaciones_equipo a ON a.id = c.asignacion_id
                    WHERE a.fecha_jornada = :fec
                      AND a.modulo_codigo = :mod
                      AND a.lado = :lado
                      AND a.labor_codigo = :lcod
                      AND c.numero_linea = :nlin
                      AND c.es_retrabajo = FALSE
                    LIMIT 1
                    """
                ),
                {
                    "fec": asig["fecha_jornada"],
                    "mod": asig["modulo_codigo"],
                    "lado": asig["lado"],
                    "lcod": asig["labor_codigo"],
                    "nlin": data.numero_linea,
                },
            )
        ).first()
        if dup:
            raise HTTPException(
                status_code=409,
                detail=f"LINEA_DUPLICADA: La línea #{data.numero_linea} ya fue registrada hoy en {asig['modulo_codigo']} {asig['lado']}. Márcala como Retrabajo si es rectificación.",
            )

    # Integrantes PRESENTES (no en pausa) -> SOLO a ellos se les atribuye la línea
    presentes = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id::text, persona_id::text, numero_empleado, nombre_completo
                FROM cult_asignacion_integrantes
                WHERE asignacion_id = CAST(:aid AS uuid) AND en_pausa = FALSE
                """
            ),
            {"aid": aid},
        )
    ]
    if not presentes:
        raise HTTPException(
            status_code=409,
            detail="TODOS_EN_PAUSA: Todos los integrantes están en pausa. Registra el regreso de al menos 1 persona antes de capturar.",
        )

    cap = (
        await db.execute(
            text(
                """
                INSERT INTO cult_capturas_lineas (
                    asignacion_id, numero_linea, unidades, es_retrabajo,
                    integrantes_presentes_json, notas, registrado_por_usuario_id
                ) VALUES (
                    CAST(:aid AS uuid), :nlin, :uni, :ret,
                    CAST(:pres AS jsonb), :not, CAST(:uid AS uuid)
                )
                RETURNING id::text, numero_linea, unidades::float, es_retrabajo, registrado_en::text
                """
            ),
            {
                "aid": aid,
                "nlin": data.numero_linea,
                "uni": data.unidades,
                "ret": es_ret,
                "pres": json.dumps([p["numero_empleado"] for p in presentes]),
                "not": data.notas,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()

    # 1 sola unidad física para el módulo (nunca doble conteo por pareja!)
    if es_ret:
        await db.execute(
            text(
                """
                UPDATE cult_asignaciones_equipo
                   SET lineas_retrabajo_hechas = lineas_retrabajo_hechas + :u,
                       actualizado_en = NOW()
                 WHERE id = CAST(:aid AS uuid)
                """
            ),
            {"aid": aid, "u": data.unidades},
        )
        for p in presentes:
            await db.execute(
                text(
                    """
                    UPDATE cult_asignacion_integrantes
                       SET retrabajo_atribuido = retrabajo_atribuido + :u
                     WHERE id = CAST(:igid AS uuid)
                    """
                ),
                {"igid": p["id"], "u": data.unidades},
            )
    else:
        await db.execute(
            text(
                """
                UPDATE cult_asignaciones_equipo
                   SET lineas_originales_hechas = lineas_originales_hechas + :u,
                       actualizado_en = NOW()
                 WHERE id = CAST(:aid AS uuid)
                """
            ),
            {"aid": aid, "u": data.unidades},
        )
        for p in presentes:
            await db.execute(
                text(
                    """
                    UPDATE cult_asignacion_integrantes
                       SET lineas_atribuidas = lineas_atribuidas + :u
                     WHERE id = CAST(:igid AS uuid)
                    """
                ),
                {"igid": p["id"], "u": data.unidades},
            )

    await db.commit()
    return {
        **dict(cap),
        "integrantes_atribuidos": [p["nombre_completo"] for p in presentes],
    }


@router.post("/asignaciones/{asignacion_id}/cerrar")
async def cerrar_asignacion_cultural(
    asignacion_id: str,
    data: CerrarAsignacionIn,
    actor: AuthenticatedActor = Depends(require_permission("agronomia.escribir", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    aid = _uuid(asignacion_id, "asignacion_id")
    asig = (
        await db.execute(
            text("SELECT * FROM cult_asignaciones_equipo WHERE id = CAST(:id AS uuid) FOR UPDATE"),
            {"id": aid},
        )
    ).mappings().first()
    if not asig:
        raise HTTPException(status_code=404, detail="Asignación no encontrada.")
    if asig["estatus"] == "CERRADO":
        raise HTTPException(status_code=409, detail="La asignación ya está cerrada.")

    pausas_abiertas = (
        await db.execute(
            text(
                "SELECT COUNT(*) FROM cult_asignacion_integrantes WHERE asignacion_id = CAST(:aid AS uuid) AND en_pausa = TRUE"
            ),
            {"aid": aid},
        )
    ).scalar()
    if pausas_abiertas and pausas_abiertas > 0:
        raise HTTPException(
            status_code=409,
            detail="PAUSA_ABIERTA: Registra primero el regreso de la pausa abierta antes de cerrar el turno.",
        )

    await db.execute(
        text(
            """
            UPDATE cult_asignaciones_equipo
               SET estatus = 'CERRADO',
                   cerrado_en = NOW(),
                   notas = COALESCE(:not, notas),
                   actualizado_en = NOW()
             WHERE id = CAST(:aid AS uuid)
            """
        ),
        {"aid": aid, "not": data.notas},
    )

    saldo = round(max(0.0, float(asig["meta_unidades"]) - float(asig["lineas_originales_hechas"])), 2)
    nuevo_encargo_id = None
    if data.reprogramar_para_fecha and saldo > 0:
        nuevo_encargo_id = (
            await db.execute(
                text(
                    """
                    INSERT INTO cult_encargos_grower (
                        fecha_programada, cultivo_codigo, lote_id, modulo_codigo, lado,
                        labor_codigo, labor_nombre, unidad_medida, meta_unidades,
                        ritmo_esperado_hora, estatus, encargo_origen_id, notas, creado_por_usuario_id
                    ) VALUES (
                        :fec, :cul, :lid, :mod, :lado,
                        :lcod, :lnom, :uni, :meta,
                        :rit, 'PENDIENTE_REPARTO', CAST(:orig AS uuid), :not, CAST(:uid AS uuid)
                    )
                    RETURNING id::text
                    """
                ),
                {
                    "fec": data.reprogramar_para_fecha,
                    "cul": asig["cultivo_codigo"],
                    "lid": asig["lote_id"],
                    "mod": asig["modulo_codigo"],
                    "lado": asig["lado"],
                    "lcod": asig["labor_codigo"],
                    "lnom": asig["labor_nombre"],
                    "uni": asig["unidad_medida"],
                    "meta": saldo,
                    "rit": asig["ritmo_esperado_hora"],
                    "orig": str(asig["encargo_id"]) if asig["encargo_id"] else None,
                    "not": f"Saldo pendiente reprogramado desde {asig['fecha_jornada']} ({saldo} {asig['unidad_medida']} restantes).",
                    "uid": actor.usuario_id,
                },
            )
        ).scalar()

    await registrar_auditoria(
        db, actor, modulo="culturales_campo", accion="CERRAR_ASIGNACION_CULTURAL",
        tipo_entidad="cult_asignaciones_equipo", id_entidad=aid,
        datos_despues={"saldo_pendiente": saldo, "nuevo_encargo_reprogramado_id": nuevo_encargo_id},
    )
    await db.commit()
    return {
        "asignacion_id": aid,
        "estatus": "CERRADO",
        "lineas_originales_hechas": float(asig["lineas_originales_hechas"]),
        "lineas_retrabajo_hechas": float(asig["lineas_retrabajo_hechas"]),
        "saldo_pendiente": saldo,
        "encargo_reprogramado_id": nuevo_encargo_id,
    }


# ============================================================================
# 4. TABLERO CULTURAL Y REPORTE POR PERSONA (SIN DOBLE CONTEO FÍSICO)
# ============================================================================


@router.get("/tablero")
async def tablero_cultural_oficina(
    fecha: date = Query(default_factory=date.today),
    actor: AuthenticatedActor = Depends(require_permission("agronomia.leer", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    asigs = await _cargar_asignaciones_con_integrantes(db, "fecha_jornada = :fec", {"fec": fecha})
    total_meta = round(sum(a["meta_unidades"] for a in asigs), 2)
    total_orig = round(sum(a["lineas_originales_hechas"] for a in asigs), 2)
    total_ret = round(sum(a["lineas_retrabajo_hechas"] for a in asigs), 2)

    por_persona: Dict[str, Dict[str, Any]] = {}
    for a in asigs:
        for ig in a["integrantes"]:
            pid = ig["persona_id"]
            slot = por_persona.setdefault(
                pid,
                {
                    "persona_id": pid,
                    "numero_empleado": ig["numero_empleado"],
                    "nombre_completo": ig["nombre_completo"],
                    "labores": [],
                    "lineas_originales": 0.0,
                    "lineas_retrabajo": 0.0,
                    "minutos_pausa": 0,
                    "en_pausa": False,
                },
            )
            slot["labores"].append(f"{a['labor_nombre']} ({a['modulo_codigo']} {a['lado']})")
            slot["lineas_originales"] = round(slot["lineas_originales"] + ig["lineas_atribuidas"], 2)
            slot["lineas_retrabajo"] = round(slot["lineas_retrabajo"] + ig["retrabajo_atribuido"], 2)
            slot["minutos_pausa"] += int(ig["minutos_pausa_total"] or 0)
            if ig["en_pausa"]:
                slot["en_pausa"] = True

    return {
        "fecha": str(fecha),
        "resumen": {
            "total_asignaciones": len(asigs),
            "en_curso": sum(1 for a in asigs if a["estatus"] == "EN_CURSO"),
            "cerradas": sum(1 for a in asigs if a["estatus"] == "CERRADO"),
            "meta_unidades_total": total_meta,
            "avance_fisico_original": total_orig,
            "retrabajo_total": total_ret,
            "avance_pct": round((total_orig / total_meta) * 100.0, 1) if total_meta > 0 else 0.0,
        },
        "asignaciones": asigs,
        "reporte_por_persona": sorted(por_persona.values(), key=lambda x: x["nombre_completo"]),
    }
