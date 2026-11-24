"""
Router FastAPI — Exámenes Psicométricos Libres y Baterías Configurables por Puesto:
  - GET  /api/v1/rh/psicometria/catalogo
  - GET  /api/v1/rh/psicometria/config-puestos
  - PUT  /api/v1/rh/psicometria/config-puestos/{puesto_id}
  - GET  /api/v1/rh/psicometria/candidato/{solicitud_id}
  - POST /api/v1/rh/psicometria/aplicar
"""

import json
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.database import get_db
from app.core.security import AuthenticatedActor, require_permission
from app.modules.rh_psicometria.catalogo_libre import (
    CATALOGO_EXAMENES_LIBRES,
    PUESTOS_ADICIONALES_SEED,
    sugerir_examenes_para_puesto,
)

router = APIRouter(
    prefix="/api/v1/rh/psicometria",
    tags=["RH Exámenes Psicométricos Libres y Baterías por Puesto"],
)


def _uuid(raw: str, label: str) -> str:
    try:
        return str(uuid.UUID(raw))
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=404, detail=f"{label} inválido.") from exc


class PuestoExamenConfigItem(BaseModel):
    examen_codigo: str = Field(..., min_length=3, max_length=40)
    obligatorio: bool = True
    puntaje_minimo_override: Optional[float] = Field(None, ge=0, le=100)


class GuardarConfigPuestoIn(BaseModel):
    examenes: List[PuestoExamenConfigItem] = Field(default_factory=list)


class RespuestaPsicoIn(BaseModel):
    reactivo_id: int
    opcion_index: int = Field(..., ge=0, le=10)


class AplicarExamenPsicoIn(BaseModel):
    solicitud_id: str
    examen_codigo: str = Field(..., min_length=3, max_length=40)
    respuestas: List[RespuestaPsicoIn] = Field(..., min_length=1)


class RecomendarPerfilIn(BaseModel):
    nombre: str = Field(..., min_length=2, max_length=160)
    area_funcional: str = Field(..., min_length=2, max_length=40)
    responsabilidades: str = ""
    requisitos: str = ""


async def _ensure_seeded(db: AsyncSession) -> None:
    """Asegura de forma idempotente que los 6 exámenes libres y la matriz por puesto existan."""
    # 1. Upsert de los 6 exámenes libres
    for ex in CATALOGO_EXAMENES_LIBRES:
        await db.execute(
            text(
                """
                INSERT INTO rh_examenes_psicometricos (
                    codigo, nombre, categoria, licencia_nota, descripcion,
                    duracion_minutos, puntaje_minimo_aprobatorio, reactivos_json, activo
                ) VALUES (
                    :cod, :nom, :cat, :lic, :desc, :dur, :minp, CAST(:react AS JSONB), TRUE
                )
                ON CONFLICT (codigo) DO UPDATE SET
                    nombre = EXCLUDED.nombre,
                    categoria = EXCLUDED.categoria,
                    licencia_nota = EXCLUDED.licencia_nota,
                    descripcion = EXCLUDED.descripcion,
                    duracion_minutos = EXCLUDED.duracion_minutos,
                    reactivos_json = EXCLUDED.reactivos_json,
                    activo = TRUE
                """
            ),
            {
                "cod": ex["codigo"],
                "nom": ex["nombre"],
                "cat": ex["categoria"],
                "lic": ex["licencia_nota"],
                "desc": ex["descripcion"],
                "dur": ex["duracion_minutos"],
                "minp": ex["puntaje_minimo_aprobatorio"],
                "react": json.dumps(ex["reactivos"], ensure_ascii=False),
            },
        )

    # 2. Sembrar puestos adicionales (Auxiliar Contable, Empaque Operativo/Admin Logística y Chofer Local)
    for pa in PUESTOS_ADICIONALES_SEED:
        await db.execute(
            text(
                """
                INSERT INTO puestos_perfiles (
                    codigo, nombre, area_funcional, empresa_aplicable, esquema_pago_base,
                    responsabilidades, requisitos, vacante_publica_activa, activo
                ) VALUES (
                    :cod, :nom, :area, :emp, :esq, :resp, :req, TRUE, TRUE
                )
                ON CONFLICT (codigo) DO NOTHING
                """
            ),
            {
                "cod": pa["codigo"],
                "nom": pa["nombre"],
                "area": pa["area_funcional"],
                "emp": pa["empresa_aplicable"],
                "esq": pa["esquema_pago_base"],
                "resp": pa["responsabilidades"],
                "req": pa["requisitos"],
            },
        )

    # 3. Mapa codigo -> examen_id
    ex_map = {
        r["codigo"]: r["id"]
        for r in (
            await db.execute(text("SELECT id, codigo FROM rh_examenes_psicometricos WHERE activo = TRUE"))
        ).mappings()
    }

    # 4. Sembrar asignación default para puestos que aún no tienen ninguna configuración
    puestos_sin_config = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT pp.id, pp.nombre, pp.area_funcional, pp.responsabilidades, pp.requisitos
                FROM puestos_perfiles pp
                WHERE pp.activo = TRUE
                  AND NOT EXISTS (
                      SELECT 1 FROM rh_puesto_baterias_config c WHERE c.puesto_id = pp.id
                  )
                """
            )
        )
    ]
    for p in puestos_sin_config:
        sugeridos = sugerir_examenes_para_puesto(
            p["nombre"],
            p["area_funcional"],
            p.get("responsabilidades") or "",
            p.get("requisitos") or "",
        )
        for item in sugeridos:
            eid = ex_map.get(item["codigo"])
            if not eid:
                continue
            await db.execute(
                text(
                    """
                    INSERT INTO rh_puesto_baterias_config (puesto_id, examen_id, obligatorio, activo)
                    VALUES (:pid, :eid, :ob, TRUE)
                    ON CONFLICT (puesto_id, examen_id) DO NOTHING
                    """
                ),
                {"pid": p["id"], "eid": eid, "ob": item["obligatorio"]},
            )
    await db.commit()


def _generar_interpretacion(
    examen_nombre: str,
    porcentaje: float,
    minimo: float,
    dimensiones: Dict[str, float],
) -> tuple[str, str]:
    if porcentaje >= minimo:
        resultado = "APTO"
        nivel = "favorable y alineado al estándar del puesto"
    elif porcentaje >= max(minimo - 12.0, 50.0):
        resultado = "APTO_CON_OBSERVACIONES"
        nivel = "aceptable con áreas a reforzar durante la inducción"
    else:
        resultado = "NO_APTO"
        nivel = "por debajo del estándar mínimo requerido para el puesto"

    fortalezas = [k for k, v in dimensiones.items() if v >= 80.0]
    alertas = [k for k, v in dimensiones.items() if v < 65.0]
    partes = [f"Resultado en {examen_nombre}: {porcentaje:.1f}% ({resultado}) — perfil {nivel}."]
    if fortalezas:
        partes.append(f"Fortalezas: {', '.join(fortalezas)}.")
    if alertas:
        partes.append(f"Áreas a vigilar/reforzar: {', '.join(alertas)}.")
    return resultado, " ".join(partes)


@router.get("/catalogo")
async def listar_catalogo_psicometricos(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_seeded(db)
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id, codigo, nombre, categoria, licencia_nota, descripcion,
                       duracion_minutos, puntaje_minimo_aprobatorio::float,
                       reactivos_json, activo
                FROM rh_examenes_psicometricos
                WHERE activo = TRUE
                ORDER BY id
                """
            )
        )
    ]
    return {"count": len(rows), "examenes": rows}


@router.post("/recomendar-perfil")
async def recomendar_examenes_para_perfil(
    data: RecomendarPerfilIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_seeded(db)
    sugeridos = sugerir_examenes_para_puesto(
        data.nombre, data.area_funcional, data.responsabilidades, data.requisitos
    )
    catalogo = {
        r["codigo"]: dict(r._mapping)
        for r in await db.execute(
            text(
                "SELECT id, codigo, nombre, categoria, duracion_minutos, puntaje_minimo_aprobatorio::float "
                "FROM rh_examenes_psicometricos WHERE activo = TRUE"
            )
        )
    }
    recomendados = []
    for s in sugeridos:
        meta = catalogo.get(s["codigo"], {})
        recomendados.append(
            {
                "codigo": s["codigo"],
                "nombre": meta.get("nombre", s["codigo"]),
                "categoria": meta.get("categoria", ""),
                "duracion_minutos": meta.get("duracion_minutos", 10),
                "puntaje_minimo": meta.get("puntaje_minimo_aprobatorio", 70.0),
                "obligatorio": s["obligatorio"],
                "justificacion": s["justificacion"],
            }
        )
    return {
        "total_recomendados": len(recomendados),
        "recomendados": recomendados,
    }


@router.get("/config-puestos")
async def listar_config_baterias_por_puesto(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_seeded(db)
    puestos = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id, codigo, nombre, area_funcional, empresa_aplicable, esquema_pago_base
                FROM puestos_perfiles
                WHERE activo = TRUE
                ORDER BY area_funcional, nombre
                """
            )
        )
    ]
    configs = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT c.puesto_id, c.examen_id, e.codigo AS examen_codigo, e.nombre AS examen_nombre,
                       e.categoria, c.obligatorio,
                       COALESCE(c.puntaje_minimo_override, e.puntaje_minimo_aprobatorio)::float AS puntaje_minimo
                FROM rh_puesto_baterias_config c
                JOIN rh_examenes_psicometricos e ON e.id = c.examen_id
                WHERE c.activo = TRUE AND e.activo = TRUE
                ORDER BY e.id
                """
            )
        )
    ]
    by_puesto: Dict[int, List[Dict[str, Any]]] = {}
    for c in configs:
        by_puesto.setdefault(c["puesto_id"], []).append(c)

    for p in puestos:
        p["examenes_psicometricos"] = by_puesto.get(p["id"], [])

    examenes = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id, codigo, nombre, categoria, duracion_minutos,
                       puntaje_minimo_aprobatorio::float
                FROM rh_examenes_psicometricos
                WHERE activo = TRUE
                ORDER BY id
                """
            )
        )
    ]
    return {"puestos": puestos, "examenes_catalogo": examenes}


@router.put("/config-puestos/{puesto_id}")
async def actualizar_config_bateria_puesto(
    puesto_id: int,
    data: GuardarConfigPuestoIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_seeded(db)
    puesto = (
        await db.execute(
            text("SELECT id, nombre FROM puestos_perfiles WHERE id = :pid AND activo = TRUE"),
            {"pid": puesto_id},
        )
    ).mappings().first()
    if not puesto:
        raise HTTPException(status_code=404, detail="Puesto no encontrado.")

    ex_map = {
        r["codigo"]: r["id"]
        for r in (
            await db.execute(text("SELECT id, codigo FROM rh_examenes_psicometricos WHERE activo = TRUE"))
        ).mappings()
    }

    await db.execute(
        text("DELETE FROM rh_puesto_baterias_config WHERE puesto_id = :pid"),
        {"pid": puesto_id},
    )

    asignados = []
    for item in data.examenes:
        cod = item.examen_codigo.strip().upper()
        eid = ex_map.get(cod)
        if not eid:
            raise HTTPException(status_code=422, detail=f"Examen psicométrico '{cod}' no existe.")
        await db.execute(
            text(
                """
                INSERT INTO rh_puesto_baterias_config (
                    puesto_id, examen_id, obligatorio, puntaje_minimo_override, activo
                ) VALUES (:pid, :eid, :ob, :minov, TRUE)
                ON CONFLICT (puesto_id, examen_id) DO UPDATE SET
                    obligatorio = EXCLUDED.obligatorio,
                    puntaje_minimo_override = EXCLUDED.puntaje_minimo_override,
                    activo = TRUE,
                    actualizado_en = NOW()
                """
            ),
            {
                "pid": puesto_id,
                "eid": eid,
                "ob": item.obligatorio,
                "minov": item.puntaje_minimo_override,
            },
        )
        asignados.append(cod)

    await registrar_auditoria(
        db,
        actor,
        modulo="rh_psicometria",
        accion="ACTUALIZAR_BATERIA_PSICOMETRICA_PUESTO",
        tipo_entidad="puestos_perfiles",
        id_entidad=str(puesto_id),
        datos_despues={"puesto": puesto["nombre"], "examenes": asignados},
    )
    await db.commit()
    return {"ok": True, "puesto_id": puesto_id, "examenes_asignados": asignados}


@router.get("/candidato/{solicitud_id}")
async def obtener_psicometricos_candidato(
    solicitud_id: str,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_seeded(db)
    sid = _uuid(solicitud_id, "solicitud_id")
    sol = (
        await db.execute(
            text(
                """
                SELECT s.id::text AS solicitud_id, s.folio, s.nombre_completo,
                       s.area_interes, s.puesto_id, pp.nombre AS puesto_nombre,
                       s.relacion_laboral_id::text
                FROM solicitudes_empleo s
                LEFT JOIN puestos_perfiles pp ON pp.id = s.puesto_id
                WHERE s.id = CAST(:sid AS UUID)
                """
            ),
            {"sid": sid},
        )
    ).mappings().first()
    if not sol:
        raise HTTPException(status_code=404, detail="Candidato / solicitud no encontrado.")

    # Exámenes configurados para el puesto del candidato
    asignados = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT e.id AS examen_id, e.codigo, e.nombre, e.categoria,
                       e.descripcion, e.duracion_minutos,
                       COALESCE(c.puntaje_minimo_override, e.puntaje_minimo_aprobatorio)::float AS puntaje_minimo,
                       c.obligatorio, e.reactivos_json
                FROM rh_puesto_baterias_config c
                JOIN rh_examenes_psicometricos e ON e.id = c.examen_id
                WHERE c.puesto_id = :pid AND c.activo = TRUE AND e.activo = TRUE
                ORDER BY e.id
                """
            ),
            {"pid": sol["puesto_id"]},
        )
    ]

    # Aplicaciones ya realizadas por el candidato (última por examen)
    aplicaciones = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT a.id::text, a.examen_id, e.codigo AS examen_codigo, e.nombre AS examen_nombre,
                       a.respuestas_json, a.puntaje_total::float, a.puntaje_maximo::float,
                       a.porcentaje::float, a.dimensiones_json, a.resultado,
                       a.interpretacion_automatica, a.aplicado_en::text
                FROM rh_aplicaciones_psicometricas a
                JOIN rh_examenes_psicometricos e ON e.id = a.examen_id
                WHERE a.solicitud_id = CAST(:sid AS UUID)
                ORDER BY a.aplicado_en DESC
                """
            ),
            {"sid": sid},
        )
    ]

    latest_by_exam: Dict[int, Dict[str, Any]] = {}
    for ap in aplicaciones:
        if ap["examen_id"] not in latest_by_exam:
            latest_by_exam[ap["examen_id"]] = ap

    items = []
    for ex in asignados:
        ap = latest_by_exam.get(ex["examen_id"])
        items.append(
            {
                **ex,
                "estatus": ap["resultado"] if ap else "PENDIENTE",
                "ultima_aplicacion": ap,
            }
        )

    total_ob = sum(1 for x in items if x["obligatorio"])
    aprob_ob = sum(
        1 for x in items if x["obligatorio"] and x["estatus"] in {"APTO", "APTO_CON_OBSERVACIONES"}
    )

    return {
        "candidato": dict(sol),
        "resumen": {
            "total_asignados": len(items),
            "obligatorios": total_ob,
            "obligatorios_aprobados": aprob_ob,
            "bateria_psicometrica_completa": total_ob > 0 and aprob_ob == total_ob,
        },
        "examenes_puesto": items,
        "historial_aplicaciones": aplicaciones,
    }


@router.post("/aplicar", status_code=status.HTTP_201_CREATED)
async def aplicar_examen_psicometrico(
    data: AplicarExamenPsicoIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_seeded(db)
    sid = _uuid(data.solicitud_id, "solicitud_id")
    sol = (
        await db.execute(
            text(
                "SELECT id::text, puesto_id, relacion_laboral_id::text, nombre_completo "
                "FROM solicitudes_empleo WHERE id = CAST(:sid AS UUID)"
            ),
            {"sid": sid},
        )
    ).mappings().first()
    if not sol:
        raise HTTPException(status_code=404, detail="Solicitud / candidato no encontrado.")

    ex = (
        await db.execute(
            text(
                """
                SELECT e.id, e.codigo, e.nombre, e.reactivos_json,
                       COALESCE(c.puntaje_minimo_override, e.puntaje_minimo_aprobatorio)::float AS puntaje_minimo
                FROM rh_examenes_psicometricos e
                LEFT JOIN rh_puesto_baterias_config c
                  ON c.examen_id = e.id AND c.puesto_id = :pid AND c.activo = TRUE
                WHERE e.codigo = :cod AND e.activo = TRUE
                """
            ),
            {"pid": sol["puesto_id"], "cod": data.examen_codigo.strip().upper()},
        )
    ).mappings().first()
    if not ex:
        raise HTTPException(status_code=404, detail="Examen psicométrico no encontrado.")

    reactivos: List[Dict[str, Any]] = ex["reactivos_json"] or []
    resp_map = {r.reactivo_id: r.opcion_index for r in data.respuestas}
    if len(resp_map) < len(reactivos):
        raise HTTPException(
            status_code=422,
            detail=f"Debes contestar los {len(reactivos)} reactivos del examen (contestaste {len(resp_map)}).",
        )

    puntaje_total = 0.0
    puntaje_maximo = 0.0
    dim_sum: Dict[str, float] = {}
    dim_max: Dict[str, float] = {}
    detalle_respuestas: List[Dict[str, Any]] = []

    for r in reactivos:
        rid = int(r["id"])
        opciones = r.get("opciones", [])
        idx = resp_map.get(rid)
        if idx is None or idx < 0 or idx >= len(opciones):
            raise HTTPException(status_code=422, detail=f"Opción inválida para reactivo #{rid}.")
        opt = opciones[idx]
        pts = float(opt.get("puntos", 0))
        max_pts = max((float(o.get("puntos", 0)) for o in opciones), default=10.0)
        dim = str(r.get("dimension") or "General")

        puntaje_total += pts
        puntaje_maximo += max_pts
        dim_sum[dim] = dim_sum.get(dim, 0.0) + pts
        dim_max[dim] = dim_max.get(dim, 0.0) + max_pts
        detalle_respuestas.append(
            {
                "reactivo_id": rid,
                "dimension": dim,
                "pregunta": r.get("pregunta"),
                "respuesta_elegida": opt.get("texto"),
                "puntos_obtenidos": pts,
                "puntos_maximos": max_pts,
            }
        )

    porcentaje = round((puntaje_total / puntaje_maximo) * 100.0, 2) if puntaje_maximo > 0 else 0.0
    dimensiones_pct = {
        d: round((dim_sum[d] / dim_max[d]) * 100.0, 1) if dim_max[d] > 0 else 0.0
        for d in dim_sum
    }
    resultado, interpretacion = _generar_interpretacion(
        ex["nombre"], porcentaje, float(ex["puntaje_minimo"]), dimensiones_pct
    )

    row = (
        await db.execute(
            text(
                """
                INSERT INTO rh_aplicaciones_psicometricas (
                    solicitud_id, relacion_laboral_id, examen_id,
                    respuestas_json, puntaje_total, puntaje_maximo, porcentaje,
                    dimensiones_json, resultado, interpretacion_automatica,
                    aplicado_por_usuario_id
                ) VALUES (
                    CAST(:sid AS UUID), CAST(:rid AS UUID), :eid,
                    CAST(:resp AS JSONB), :ptot, :pmax, :pct,
                    CAST(:dims AS JSONB), :res, :interp, CAST(:uid AS UUID)
                )
                RETURNING id::text, puntaje_total::float, puntaje_maximo::float,
                          porcentaje::float, resultado, interpretacion_automatica,
                          dimensiones_json, aplicado_en::text
                """
            ),
            {
                "sid": sid,
                "rid": sol["relacion_laboral_id"],
                "eid": ex["id"],
                "resp": json.dumps(detalle_respuestas, ensure_ascii=False),
                "ptot": puntaje_total,
                "pmax": puntaje_maximo,
                "pct": porcentaje,
                "dims": json.dumps(dimensiones_pct, ensure_ascii=False),
                "res": resultado,
                "interp": interpretacion,
                "uid": actor.usuario_id,
            },
        )
    ).mappings().first()

    created = {
        **dict(row),
        "examen_codigo": ex["codigo"],
        "examen_nombre": ex["nombre"],
        "respuestas_json": detalle_respuestas,
    }
    await registrar_auditoria(
        db,
        actor,
        modulo="rh_psicometria",
        accion="APLICAR_EXAMEN_PSICOMETRICO",
        tipo_entidad="rh_aplicaciones_psicometricas",
        id_entidad=created["id"],
        datos_despues={
            "candidato": sol["nombre_completo"],
            "examen": ex["codigo"],
            "porcentaje": porcentaje,
            "resultado": resultado,
        },
    )
    await db.commit()
    return created
