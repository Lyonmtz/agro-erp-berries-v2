"""
Router FastAPI Fase 13 — RH Multi-Empresa y Tropicalización por Industria:
  - Catálogo de perfiles de industria (Agroindustria, Manufactura, Retail, Logística, Construcción, Tecnología)
  - Creación de perfiles de industria personalizados
  - Alta de cualquier nueva empresa con sucursal matriz + unidad operativa + perfil RH tropicalizado
  - Tropicalización / personalización por empresa (norma, unidad operativa, esquemas, inducción, expediente y baja)
"""

import json
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.database import get_db
from app.core.security import AuthenticatedActor, require_permission

router = APIRouter(
    prefix="/api/v1/rh/industrias",
    tags=["RH Multi-Empresa y Tropicalización por Industria"],
)


class CrearPerfilIndustriaIn(BaseModel):
    codigo: str = Field(..., min_length=3, max_length=40, pattern="^[A-Z0-9_]+$")
    nombre: str = Field(..., min_length=3, max_length=120)
    norma_certificacion_clave: str = Field(..., min_length=3, max_length=160)
    etiqueta_unidad_operativa: str = Field("Área / Unidad", min_length=2, max_length=80)
    esquemas_pago_habilitados: List[str] = Field(default_factory=lambda: ["FIJO_MENSUAL", "MIXTO"])
    etapas_induccion: List[str] = Field(default_factory=list)
    documentos_expediente: List[str] = Field(default_factory=list)
    checklist_baja: List[str] = Field(default_factory=list)
    descripcion: Optional[str] = None


class CrearEmpresaRhIn(BaseModel):
    clave: str = Field(..., min_length=2, max_length=20, pattern="^[A-Z0-9_-]+$")
    razon_social: str = Field(..., min_length=3, max_length=180)
    nombre_comercial: Optional[str] = Field(None, max_length=160)
    tipo_persona: str = Field("MORAL", pattern="^(MORAL|FISICA)$")
    rfc: Optional[str] = Field(None, max_length=13)
    industria_codigo: str = Field("AGROINDUSTRIA_BERRIES", min_length=3, max_length=40)
    pais_codigo: str = Field("MX", min_length=2, max_length=10)
    moneda_codigo: str = Field("MXN", min_length=3, max_length=10)


class TropicalizarEmpresaIn(BaseModel):
    industria_codigo: str = Field(..., min_length=3, max_length=40)
    pais_codigo: str = Field("MX", min_length=2, max_length=10)
    moneda_codigo: str = Field("MXN", min_length=3, max_length=10)
    norma_certificacion_personalizada: Optional[str] = Field(None, max_length=160)
    etiqueta_unidad_personalizada: Optional[str] = Field(None, max_length=80)
    etapas_induccion_override: Optional[List[str]] = None
    documentos_expediente_override: Optional[List[str]] = None
    checklist_baja_override: Optional[List[str]] = None
    esquemas_pago_override: Optional[List[str]] = None


@router.get("/perfiles")
async def listar_perfiles_industria(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id, codigo, nombre, norma_certificacion_clave, etiqueta_unidad_operativa,
                       esquemas_pago_habilitados, etapas_induccion_json, documentos_expediente_json,
                       checklist_baja_json, campos_solicitud_extra_json, descripcion
                FROM rh_perfiles_industria
                WHERE activo = TRUE
                ORDER BY id
                """
            )
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("/perfiles", status_code=status.HTTP_201_CREATED)
async def crear_perfil_industria(
    data: CrearPerfilIndustriaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    dup = (
        await db.execute(
            text("SELECT id FROM rh_perfiles_industria WHERE codigo = :cod"),
            {"cod": data.codigo.upper()},
        )
    ).first()
    if dup:
        raise HTTPException(status_code=409, detail=f"El perfil de industria '{data.codigo}' ya existe.")

    row = (
        await db.execute(
            text(
                """
                INSERT INTO rh_perfiles_industria (
                    codigo, nombre, norma_certificacion_clave, etiqueta_unidad_operativa,
                    esquemas_pago_habilitados, etapas_induccion_json, documentos_expediente_json,
                    checklist_baja_json, descripcion
                ) VALUES (
                    :cod, :nom, :norma, :etiq,
                    CAST(:esq AS JSONB), CAST(:etapas AS JSONB), CAST(:docs AS JSONB),
                    CAST(:baja AS JSONB), :desc
                )
                RETURNING id, codigo, nombre, norma_certificacion_clave, etiqueta_unidad_operativa
                """
            ),
            {
                "cod": data.codigo.upper(),
                "nom": data.nombre.strip(),
                "norma": data.norma_certificacion_clave.strip(),
                "etiq": data.etiqueta_unidad_operativa.strip(),
                "esq": json.dumps(data.esquemas_pago_habilitados),
                "etapas": json.dumps(data.etapas_induccion),
                "docs": json.dumps(data.documentos_expediente),
                "baja": json.dumps(data.checklist_baja),
                "desc": data.descripcion,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="rh_industrias", accion="CREAR_PERFIL_INDUSTRIA",
        tipo_entidad="rh_perfiles_industria", id_entidad=str(created["id"]), datos_despues=created,
    )
    await db.commit()
    return created


@router.get("/empresas")
async def listar_empresas_tropicalizadas(
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    e.id AS empresa_id,
                    e.clave AS empresa_clave,
                    e.razon_social,
                    e.nombre_comercial,
                    e.rfc,
                    e.activa,
                    COALESCE(c.industria_codigo, 'AGROINDUSTRIA_BERRIES') AS industria_codigo,
                    COALESCE(p.nombre, 'Agroindustria y Berries') AS industria_nombre,
                    COALESCE(c.pais_codigo, 'MX') AS pais_codigo,
                    COALESCE(c.moneda_codigo, 'MXN') AS moneda_codigo,
                    COALESCE(c.norma_certificacion_personalizada, p.norma_certificacion_clave) AS norma_efectiva,
                    COALESCE(c.etiqueta_unidad_personalizada, p.etiqueta_unidad_operativa) AS etiqueta_unidad_efectiva,
                    COALESCE(c.esquemas_pago_override, p.esquemas_pago_habilitados) AS esquemas_efectivos,
                    COALESCE(c.etapas_induccion_override, p.etapas_induccion_json) AS etapas_induccion_efectivas,
                    COALESCE(c.documentos_expediente_override, p.documentos_expediente_json) AS documentos_efectivos,
                    COALESCE(c.checklist_baja_override, p.checklist_baja_json) AS checklist_baja_efectivo
                FROM empresas e
                LEFT JOIN rh_config_empresa c ON c.empresa_id = e.id
                LEFT JOIN rh_perfiles_industria p ON p.codigo = COALESCE(c.industria_codigo, 'AGROINDUSTRIA_BERRIES')
                WHERE e.activa = TRUE
                ORDER BY e.id
                """
            )
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("/empresas", status_code=status.HTTP_201_CREATED)
async def crear_empresa_con_industria(
    data: CrearEmpresaRhIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    clave = data.clave.strip().upper()
    dup = (await db.execute(text("SELECT id FROM empresas WHERE clave = :cl"), {"cl": clave})).first()
    if dup:
        raise HTTPException(status_code=409, detail=f"La empresa con clave '{clave}' ya existe.")

    ind = (
        await db.execute(
            text("SELECT codigo, etiqueta_unidad_operativa FROM rh_perfiles_industria WHERE codigo = :ic AND activo = TRUE"),
            {"ic": data.industria_codigo.upper()},
        )
    ).mappings().first()
    if not ind:
        raise HTTPException(status_code=404, detail=f"Industria '{data.industria_codigo}' no encontrada.")

    emp_row = (
        await db.execute(
            text(
                """
                INSERT INTO empresas (clave, razon_social, nombre_comercial, tipo_persona, rfc, activa)
                VALUES (:cl, :rs, :nc, :tp, :rfc, TRUE)
                RETURNING id, clave, razon_social
                """
            ),
            {
                "cl": clave,
                "rs": data.razon_social.strip(),
                "nc": (data.nombre_comercial or data.razon_social).strip(),
                "tp": data.tipo_persona,
                "rfc": data.rfc.strip().upper() if data.rfc else None,
            },
        )
    ).mappings().first()
    eid = emp_row["id"]

    # Crear sucursal matriz y unidad operativa inicial para que RH opere de inmediato
    suc_id = (
        await db.execute(
            text(
                """
                INSERT INTO sucursales (empresa_id, clave, nombre, naturaleza_sucursal, es_matriz, activa)
                VALUES (:eid, :scl, :snom, 'OPERATIVA', TRUE, TRUE)
                RETURNING id
                """
            ),
            {"eid": eid, "scl": f"{clave}-MATRIZ", "snom": f"Matriz {data.razon_social.strip()[:100]}"},
        )
    ).scalar()

    await db.execute(
        text(
            """
            INSERT INTO unidades_operativas (empresa_id, sucursal_id, clave, nombre, tipo_unidad)
            VALUES (:eid, :sid, :ucl, :unom, 'BLOQUE_MODULOS')
            """
        ),
        {
            "eid": eid,
            "sid": suc_id,
            "ucl": f"{clave}-UO-01",
            "unom": f"{ind['etiqueta_unidad_operativa']} Principal",
        },
    )

    await db.execute(
        text(
            """
            INSERT INTO rh_config_empresa (
                empresa_id, industria_codigo, pais_codigo, moneda_codigo, actualizado_por_usuario_id
            ) VALUES (
                :eid, :ind, :pais, :mon, CAST(:uid AS UUID)
            )
            """
        ),
        {
            "eid": eid,
            "ind": ind["codigo"],
            "pais": data.pais_codigo.upper(),
            "mon": data.moneda_codigo.upper(),
            "uid": actor.usuario_id,
        },
    )

    created = {
        "empresa_id": eid,
        "empresa_clave": clave,
        "razon_social": emp_row["razon_social"],
        "industria_codigo": ind["codigo"],
        "pais_codigo": data.pais_codigo.upper(),
        "moneda_codigo": data.moneda_codigo.upper(),
    }
    await registrar_auditoria(
        db, actor, modulo="rh_industrias", accion="CREAR_EMPRESA_TROPICALIZADA",
        tipo_entidad="empresas", id_entidad=str(eid), empresa_id=eid, datos_despues=created,
    )
    await db.commit()
    return created


@router.put("/empresas/{empresa_clave}/tropicalizar")
async def tropicalizar_empresa_rh(
    empresa_clave: str,
    data: TropicalizarEmpresaIn,
    actor: AuthenticatedActor = Depends(require_permission("rh.fase5.gestionar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    emp = (
        await db.execute(
            text("SELECT id, clave, razon_social FROM empresas WHERE clave = :cl AND activa = TRUE"),
            {"cl": empresa_clave.strip().upper()},
        )
    ).mappings().first()
    if not emp:
        raise HTTPException(status_code=404, detail=f"Empresa '{empresa_clave}' no encontrada.")

    ind = (
        await db.execute(
            text("SELECT codigo FROM rh_perfiles_industria WHERE codigo = :ic AND activo = TRUE"),
            {"ic": data.industria_codigo.upper()},
        )
    ).first()
    if not ind:
        raise HTTPException(status_code=404, detail=f"Industria '{data.industria_codigo}' no encontrada.")

    await db.execute(
        text(
            """
            INSERT INTO rh_config_empresa (
                empresa_id, industria_codigo, pais_codigo, moneda_codigo,
                norma_certificacion_personalizada, etiqueta_unidad_personalizada,
                etapas_induccion_override, documentos_expediente_override,
                checklist_baja_override, esquemas_pago_override,
                actualizado_por_usuario_id, actualizado_en
            ) VALUES (
                :eid, :ind, :pais, :mon, :norma, :etiq,
                CAST(:etapas AS JSONB), CAST(:docs AS JSONB),
                CAST(:baja AS JSONB), CAST(:esq AS JSONB),
                CAST(:uid AS UUID), NOW()
            )
            ON CONFLICT (empresa_id) DO UPDATE SET
                industria_codigo = EXCLUDED.industria_codigo,
                pais_codigo = EXCLUDED.pais_codigo,
                moneda_codigo = EXCLUDED.moneda_codigo,
                norma_certificacion_personalizada = EXCLUDED.norma_certificacion_personalizada,
                etiqueta_unidad_personalizada = EXCLUDED.etiqueta_unidad_personalizada,
                etapas_induccion_override = EXCLUDED.etapas_induccion_override,
                documentos_expediente_override = EXCLUDED.documentos_expediente_override,
                checklist_baja_override = EXCLUDED.checklist_baja_override,
                esquemas_pago_override = EXCLUDED.esquemas_pago_override,
                actualizado_por_usuario_id = CAST(:uid AS UUID),
                actualizado_en = NOW()
            """
        ),
        {
            "eid": emp["id"],
            "ind": data.industria_codigo.upper(),
            "pais": data.pais_codigo.upper(),
            "mon": data.moneda_codigo.upper(),
            "norma": data.norma_certificacion_personalizada,
            "etiq": data.etiqueta_unidad_personalizada,
            "etapas": json.dumps(data.etapas_induccion_override) if data.etapas_induccion_override is not None else None,
            "docs": json.dumps(data.documentos_expediente_override) if data.documentos_expediente_override is not None else None,
            "baja": json.dumps(data.checklist_baja_override) if data.checklist_baja_override is not None else None,
            "esq": json.dumps(data.esquemas_pago_override) if data.esquemas_pago_override is not None else None,
            "uid": actor.usuario_id,
        },
    )

    out = {
        "empresa_clave": emp["clave"],
        "industria_codigo": data.industria_codigo.upper(),
        "pais_codigo": data.pais_codigo.upper(),
        "moneda_codigo": data.moneda_codigo.upper(),
        "norma_certificacion_personalizada": data.norma_certificacion_personalizada,
        "etiqueta_unidad_personalizada": data.etiqueta_unidad_personalizada,
    }
    await registrar_auditoria(
        db, actor, modulo="rh_industrias", accion="TROPICALIZAR_EMPRESA_RH",
        tipo_entidad="rh_config_empresa", id_entidad=str(emp["id"]), empresa_id=emp["id"], datos_despues=out,
    )
    await db.commit()
    return out
