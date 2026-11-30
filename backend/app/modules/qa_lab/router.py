"""
Router QA Lab (Laboratorio -> Producción):
  - Checklist persistente por área/fase con % de avance manual y automático
  - Clasificación de personas REAL vs SINTÉTICO (para no recapturar altas reales y excluir sintéticos de Producción)
  - Eliminación segura solo de personas SINTÉTICAS (409 si intentan borrar una persona REAL)
"""

from typing import Any, Dict, List, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.database import get_db
from app.core.security import AuthenticatedActor, require_permission

router = APIRouter(prefix="/api/v1/qa-lab", tags=["QA Lab & Control de Pruebas"])


class UpdateQaItemIn(BaseModel):
    prueba_manual_ok: Optional[bool] = None
    notas: Optional[str] = None


class CreateQaItemIn(BaseModel):
    area_codigo: str = Field(..., min_length=2, max_length=30)
    titulo: str = Field(..., min_length=3, max_length=160)
    criterio_prueba: str = Field(..., min_length=3, max_length=500)


class ClasificacionPersonaIn(BaseModel):
    es_sintetico: bool


def _uuid(raw: str, label: str) -> str:
    try:
        return str(uuid.UUID(raw))
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=404, detail=f"{label} inválido.") from exc


@router.get("/checklist")
async def obtener_checklist_qa(
    actor: AuthenticatedActor = Depends(require_permission("campo.cosecha.registrar", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id, codigo, area_orden, area_codigo, area_nombre, orden,
                       titulo, criterio_prueba, prueba_auto_ok, prueba_manual_ok,
                       notas, validado_por, validado_en::text AS validado_en
                FROM qa_lab_checklist_items
                ORDER BY area_orden, orden, id
                """
            )
        )
    ]

    areas_map: Dict[str, Dict[str, Any]] = {}
    for r in rows:
        ac = r["area_codigo"]
        grp = areas_map.setdefault(
            ac,
            {
                "area_orden": r["area_orden"],
                "area_codigo": ac,
                "area_nombre": r["area_nombre"],
                "total": 0,
                "auto_ok": 0,
                "manual_ok": 0,
                "porcentaje_manual": 0.0,
                "items": [],
            },
        )
        grp["total"] += 1
        if r["prueba_auto_ok"]:
            grp["auto_ok"] += 1
        if r["prueba_manual_ok"]:
            grp["manual_ok"] += 1
        grp["items"].append(r)

    areas = sorted(areas_map.values(), key=lambda x: x["area_orden"])
    for a in areas:
        a["porcentaje_manual"] = round((a["manual_ok"] / a["total"]) * 100.0, 1) if a["total"] > 0 else 0.0

    total = len(rows)
    manual_ok = sum(1 for r in rows if r["prueba_manual_ok"])
    auto_ok = sum(1 for r in rows if r["prueba_auto_ok"])
    pct_global = round((manual_ok / total) * 100.0, 1) if total > 0 else 0.0

    return {
        "total_pasos": total,
        "manual_completados": manual_ok,
        "auto_completados": auto_ok,
        "porcentaje_global": pct_global,
        "areas": areas,
    }


@router.patch("/checklist/{codigo}")
async def actualizar_item_qa(
    codigo: str,
    data: UpdateQaItemIn,
    actor: AuthenticatedActor = Depends(require_permission("campo.cosecha.registrar", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    cur = (
        await db.execute(
            text("SELECT id, prueba_manual_ok, notas FROM qa_lab_checklist_items WHERE codigo = :cod"),
            {"cod": codigo.strip()},
        )
    ).mappings().first()
    if not cur:
        raise HTTPException(status_code=404, detail="Paso QA no encontrado.")

    new_manual = cur["prueba_manual_ok"] if data.prueba_manual_ok is None else data.prueba_manual_ok
    new_notas = cur["notas"] if data.notas is None else data.notas

    row = (
        await db.execute(
            text(
                """
                UPDATE qa_lab_checklist_items
                   SET prueba_manual_ok = :mok,
                       notas = :notas,
                       validado_por = CASE WHEN :mok THEN :usr ELSE NULL END,
                       validado_en = CASE WHEN :mok THEN NOW() ELSE NULL END
                 WHERE codigo = :cod
                RETURNING id, codigo, area_codigo, titulo, prueba_auto_ok, prueba_manual_ok,
                          notas, validado_por, validado_en::text AS validado_en
                """
            ),
            {"mok": new_manual, "notas": new_notas, "usr": actor.username, "cod": codigo.strip()},
        )
    ).mappings().first()
    await db.commit()
    return dict(row)


@router.post("/checklist", status_code=status.HTTP_201_CREATED)
async def agregar_item_qa(
    data: CreateQaItemIn,
    actor: AuthenticatedActor = Depends(require_permission("campo.cosecha.registrar", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    ref = (
        await db.execute(
            text(
                """
                SELECT area_orden, area_nombre, COALESCE(MAX(orden), 0)::int AS max_ord
                FROM qa_lab_checklist_items
                WHERE area_codigo = :ac
                GROUP BY area_orden, area_nombre
                """
            ),
            {"ac": data.area_codigo.strip().upper()},
        )
    ).mappings().first()
    area_orden = ref["area_orden"] if ref else 8
    area_nombre = ref["area_nombre"] if ref else f"8. {data.area_codigo.strip().upper()}"
    next_ord = (ref["max_ord"] + 1) if ref else 1
    cod = f"CUSTOM_{uuid.uuid4().hex[:8].upper()}"

    row = (
        await db.execute(
            text(
                """
                INSERT INTO qa_lab_checklist_items (
                    codigo, area_orden, area_codigo, area_nombre, orden,
                    titulo, criterio_prueba, prueba_auto_ok, prueba_manual_ok
                ) VALUES (:cod, :ao, :ac, :an, :ord, :tit, :crit, FALSE, FALSE)
                RETURNING id, codigo, area_codigo, area_nombre, titulo, criterio_prueba,
                          prueba_auto_ok, prueba_manual_ok
                """
            ),
            {
                "cod": cod,
                "ao": area_orden,
                "ac": data.area_codigo.strip().upper(),
                "an": area_nombre,
                "ord": next_ord,
                "tit": data.titulo.strip(),
                "crit": data.criterio_prueba.strip(),
            },
        )
    ).mappings().first()
    await db.commit()
    return dict(row)


@router.get("/personas-clasificacion")
async def listar_personas_real_vs_sintetico(
    actor: AuthenticatedActor = Depends(require_permission("campo.cosecha.registrar", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    p.id::text AS persona_id,
                    CONCAT_WS(' ', p.nombre, p.apellido_paterno, p.apellido_materno) AS nombre_completo,
                    p.curp,
                    p.es_sintetico,
                    p.activo,
                    rl.numero_empleado,
                    rl.circuito_pago,
                    e.clave AS empresa_clave,
                    EXISTS(SELECT 1 FROM nips_personal np WHERE np.persona_id = p.id) AS tiene_nip
                FROM personas p
                LEFT JOIN relaciones_laborales rl ON rl.persona_id = p.id AND rl.estatus = 'ACTIVO'
                LEFT JOIN empresas e ON e.id = rl.empresa_id
                WHERE p.activo = TRUE
                ORDER BY p.es_sintetico ASC, rl.numero_empleado NULLS LAST, nombre_completo
                LIMIT 200
                """
            )
        )
    ]
    reales = sum(1 for r in rows if not r["es_sintetico"])
    sinteticos = sum(1 for r in rows if r["es_sintetico"])
    return {
        "total": len(rows),
        "reales": reales,
        "sinteticos": sinteticos,
        "items": rows,
    }


@router.patch("/personas/{persona_id}/clasificacion")
async def cambiar_clasificacion_persona(
    persona_id: str,
    data: ClasificacionPersonaIn,
    actor: AuthenticatedActor = Depends(require_permission("campo.cosecha.registrar", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    pid = _uuid(persona_id, "persona_id")
    row = (
        await db.execute(
            text(
                """
                UPDATE personas
                   SET es_sintetico = :sint
                 WHERE id = CAST(:pid AS uuid)
                RETURNING id::text AS persona_id, es_sintetico
                """
            ),
            {"sint": data.es_sintetico, "pid": pid},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Persona no encontrada.")
    await db.commit()
    return dict(row)


@router.delete("/personas/{persona_id}")
async def eliminar_persona_sintetica(
    persona_id: str,
    actor: AuthenticatedActor = Depends(require_permission("campo.cosecha.registrar", min_level=1)),
    db: AsyncSession = Depends(get_db),
):
    """
    Elimina manualmente una persona marcada como SINTÉTICA (ensayo).
    Bloquea con 409 si es una persona REAL (es_sintetico = FALSE) para proteger el catálogo real.
    """
    pid = _uuid(persona_id, "persona_id")
    per = (
        await db.execute(
            text("SELECT id::text, nombre, apellido_paterno, es_sintetico FROM personas WHERE id = CAST(:pid AS uuid)"),
            {"pid": pid},
        )
    ).mappings().first()
    if not per:
        raise HTTPException(status_code=404, detail="Persona no encontrada.")
    if not per["es_sintetico"]:
        raise HTTPException(
            status_code=409,
            detail="PROTECCION_DATO_REAL: No se puede eliminar una persona marcada como REAL. Cámbiala primero a SINTÉTICO si realmente es de ensayo.",
        )

    # Limpieza ordenada de registros de ensayo vinculados a esa persona sintética
    for stmt in (
        "DELETE FROM cult_pausas_log WHERE persona_id = CAST(:pid AS uuid)",
        "DELETE FROM cult_asignacion_integrantes WHERE persona_id = CAST(:pid AS uuid)",
        "DELETE FROM campo_capturas_cosecha WHERE persona_id = CAST(:pid AS uuid)",
        "DELETE FROM nips_personal WHERE persona_id = CAST(:pid AS uuid)",
        "DELETE FROM relaciones_laborales WHERE persona_id = CAST(:pid AS uuid)",
        "DELETE FROM personas WHERE id = CAST(:pid AS uuid)",
    ):
        await db.execute(text(stmt), {"pid": pid})

    await registrar_auditoria(
        db,
        actor,
        modulo="qa_lab",
        accion="ELIMINAR_PERSONA_SINTETICA",
        tipo_entidad="personas",
        id_entidad=pid,
        datos_despues={"nombre": f"{per['nombre']} {per['apellido_paterno']}"},
    )
    await db.commit()
    return {"eliminado": True, "persona_id": pid}
