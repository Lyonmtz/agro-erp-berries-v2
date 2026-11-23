"""
Router FastAPI Configuracion Maestra ERP:
  - Usuarios, Roles y Matriz de Seguridad / Permisos (RBAC)
  - Parametros Generales Editables (Horarios RH, Requisitos Expedientes, Costos Operativos)
  - Resumen de Integracion e Importaciones Merqry (fail-closed, solo lectura)
"""

from typing import Any, Dict, List, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.config import settings
from app.core.database import get_db
from app.core.security import AuthenticatedActor, hash_secret, require_permission

router = APIRouter(
    prefix="/api/v1/config-maestra",
    tags=["Configuración Maestra, Usuarios, Matriz RBAC y Merqry"],
)


class CrearUsuarioIn(BaseModel):
    username: str = Field(..., min_length=3, max_length=60)
    nombre_completo: str = Field(..., min_length=3, max_length=160)
    email: Optional[str] = Field(None, max_length=120)
    password: str = Field(..., min_length=8, max_length=100)
    rol_codigo: str = Field(..., min_length=3, max_length=50)
    empresa_clave: Optional[str] = Field(None, pattern="^(NFA|BIO)$")


class ToggleUsuarioActivoIn(BaseModel):
    activo: bool


class TogglePermisoRolIn(BaseModel):
    rol_id: int
    permiso_id: int
    habilitado: bool


class ActualizarParametroIn(BaseModel):
    valor: str = Field(..., min_length=1)
    descripcion: Optional[str] = None


@router.get("/seguridad")
async def obtener_matriz_seguridad_y_usuarios(
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    usuarios = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    u.id::text, u.username, u.nombre_completo, u.email, u.activo,
                    COALESCE(
                        STRING_AGG(DISTINCT r.codigo, ', ' ORDER BY r.codigo),
                        'SIN_ROL'
                    ) AS roles_asignados
                FROM usuarios u
                LEFT JOIN usuarios_roles ur ON ur.usuario_id = u.id AND ur.activo = TRUE
                LEFT JOIN roles r ON r.id = ur.rol_id
                GROUP BY u.id
                ORDER BY u.activo DESC, u.username
                """
            )
        )
    ]

    roles = [
        dict(r._mapping)
        for r in await db.execute(
            text("SELECT id, codigo, nombre, nivel_autorizacion FROM roles ORDER BY nivel_autorizacion DESC, codigo")
        )
    ]

    permisos = [
        dict(r._mapping)
        for r in await db.execute(
            text("SELECT id, codigo, modulo, descripcion FROM permisos ORDER BY modulo, codigo")
        )
    ]

    rp_rows = [
        dict(r._mapping)
        for r in await db.execute(text("SELECT rol_id, permiso_id FROM roles_permisos"))
    ]
    matriz: Dict[str, List[int]] = {}
    for rp in rp_rows:
        matriz.setdefault(str(rp["rol_id"]), []).append(int(rp["permiso_id"]))

    return {
        "usuarios": usuarios,
        "roles": roles,
        "permisos": permisos,
        "matriz_rol_permisos": matriz,
    }


@router.post("/usuarios", status_code=status.HTTP_201_CREATED)
async def crear_usuario_rbac(
    data: CrearUsuarioIn,
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.escribir", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    rol = (
        await db.execute(text("SELECT id, codigo FROM roles WHERE codigo = :cod"), {"cod": data.rol_codigo.strip().upper()})
    ).mappings().first()
    if not rol:
        raise HTTPException(status_code=404, detail=f"Rol '{data.rol_codigo}' no encontrado.")

    emp_id = None
    if data.empresa_clave:
        emp_id = (
            await db.execute(text("SELECT id FROM empresas WHERE clave = :cl"), {"cl": data.empresa_clave})
        ).scalar()

    uname = data.username.strip().lower()
    dup = (await db.execute(text("SELECT id FROM usuarios WHERE username = :u"), {"u": uname})).first()
    if dup:
        raise HTTPException(status_code=409, detail=f"El usuario '{uname}' ya existe.")

    pw_hash = hash_secret(data.password)
    u_row = (
        await db.execute(
            text(
                """
                INSERT INTO usuarios (username, nombre_completo, email, password_hash, activo)
                VALUES (:u, :nom, :em, :pwh, TRUE)
                RETURNING id::text, username, nombre_completo, email, activo
                """
            ),
            {"u": uname, "nom": data.nombre_completo.strip(), "em": data.email, "pwh": pw_hash},
        )
    ).mappings().first()
    created = dict(u_row)

    await db.execute(
        text(
            """
            INSERT INTO usuarios_roles (usuario_id, rol_id, empresa_id, activo)
            VALUES (CAST(:uid AS UUID), :rid, :eid, TRUE)
            """
        ),
        {"uid": created["id"], "rid": rol["id"], "eid": emp_id},
    )

    await registrar_auditoria(
        db, actor, modulo="config_maestra", accion="CREAR_USUARIO_RBAC",
        tipo_entidad="usuarios", id_entidad=created["id"],
        datos_despues={"username": uname, "rol": rol["codigo"], "empresa_clave": data.empresa_clave},
    )
    await db.commit()
    return {**created, "rol_codigo": rol["codigo"]}


@router.patch("/usuarios/{usuario_id}/activo")
async def toggle_usuario_activo(
    usuario_id: str,
    data: ToggleUsuarioActivoIn,
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.escribir", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    try:
        uid = str(uuid.UUID(usuario_id))
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="usuario_id inválido.") from exc

    if uid == actor.usuario_id and not data.activo:
        raise HTTPException(status_code=422, detail="No puedes desactivar tu propio usuario activo.")

    row = (
        await db.execute(
            text("UPDATE usuarios SET activo = :act WHERE id = CAST(:uid AS UUID) RETURNING id::text, username, activo"),
            {"uid": uid, "act": data.activo},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Usuario no encontrado.")
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="config_maestra", accion="CAMBIAR_ESTATUS_USUARIO",
        tipo_entidad="usuarios", id_entidad=uid, datos_despues=updated,
    )
    await db.commit()
    return updated


@router.put("/matriz-permisos")
async def actualizar_matriz_permiso_rol(
    data: TogglePermisoRolIn,
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.escribir", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    rol = (await db.execute(text("SELECT id, codigo FROM roles WHERE id = :rid"), {"rid": data.rol_id})).mappings().first()
    if not rol:
        raise HTTPException(status_code=404, detail="Rol no encontrado.")
    if not data.habilitado and rol["codigo"] in ("DIRECCION_GENERAL", "ADMIN_SISTEMA"):
        raise HTTPException(status_code=422, detail="No se permite revocar permisos críticos al rol administrador.")

    if data.habilitado:
        await db.execute(
            text("INSERT INTO roles_permisos (rol_id, permiso_id) VALUES (:rid, :pid) ON CONFLICT DO NOTHING"),
            {"rid": data.rol_id, "pid": data.permiso_id},
        )
    else:
        await db.execute(
            text("DELETE FROM roles_permisos WHERE rol_id = :rid AND permiso_id = :pid"),
            {"rid": data.rol_id, "pid": data.permiso_id},
        )

    await registrar_auditoria(
        db, actor, modulo="config_maestra", accion="ACTUALIZAR_MATRIZ_RBAC",
        tipo_entidad="roles_permisos", id_entidad=f"{data.rol_id}:{data.permiso_id}",
        datos_despues=data.model_dump(),
    )
    await db.commit()
    return {"ok": True, **data.model_dump()}


@router.get("/parametros")
async def listar_parametros_generales(
    categoria: Optional[str] = Query(None),
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    clauses = ["1=1"]
    params: Dict[str, Any] = {}
    if categoria:
        clauses.append("categoria = :cat")
        params["cat"] = categoria.strip().upper()
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT id, clave, categoria, nombre, valor, unidad_o_tipo, descripcion, actualizado_en::text
                FROM config_parametros_generales
                WHERE {' AND '.join(clauses)}
                ORDER BY categoria, id
                """
            ),
            params,
        )
    ]
    return {"count": len(rows), "items": rows}


@router.put("/parametros/{clave}")
async def actualizar_parametro_general(
    clave: str,
    data: ActualizarParametroIn,
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.escribir", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    row = (
        await db.execute(
            text(
                """
                UPDATE config_parametros_generales
                   SET valor = :val,
                       descripcion = COALESCE(:desc, descripcion),
                       actualizado_por_usuario_id = CAST(:uid AS UUID),
                       actualizado_en = NOW()
                 WHERE clave = :cl
                RETURNING id, clave, categoria, nombre, valor, unidad_o_tipo, descripcion, actualizado_en::text
                """
            ),
            {"cl": clave.strip().upper(), "val": data.valor.strip(), "desc": data.descripcion, "uid": actor.usuario_id},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Parámetro '{clave}' no encontrado.")
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="config_maestra", accion="ACTUALIZAR_PARAMETRO_GENERAL",
        tipo_entidad="config_parametros_generales", id_entidad=updated["clave"], datos_despues=updated,
    )
    await db.commit()
    return updated


@router.get("/merqry-resumen")
async def obtener_resumen_merqry(
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    staging_cnt = int((await db.execute(text("SELECT COUNT(*) FROM merqry_staging_empleados"))).scalar() or 0)
    exports_cnt = int((await db.execute(text("SELECT COUNT(*) FROM merqry_exports_nomina"))).scalar() or 0)
    outbox_cnt = int((await db.execute(text("SELECT COUNT(*) FROM merqry_write_outbox"))).scalar() or 0)
    imss_activos = int(
        (
            await db.execute(
                text("SELECT COUNT(*) FROM relaciones_laborales WHERE estatus = 'ACTIVO' AND circuito_pago = 'IMSS_MERQRY'")
            )
        ).scalar()
        or 0
    )
    esp_activos = int(
        (
            await db.execute(
                text("SELECT COUNT(*) FROM relaciones_laborales WHERE estatus = 'ACTIVO' AND circuito_pago = 'ESPECIAL_CONTABILIDAD'")
            )
        ).scalar()
        or 0
    )

    return {
        "merqry_readonly_mode": settings.merqry_readonly_mode,
        "merqry_write_enabled": settings.merqry_write_enabled,
        "merqry_write_mode": settings.merqry_write_mode,
        "staging_empleados_importados": staging_cnt,
        "exports_nomina_generados": exports_cnt,
        "outbox_escritura_pendientes": outbox_cnt,
        "trabajadores_imss_merqry": imss_activos,
        "trabajadores_especial_aislados": esp_activos,
    }
