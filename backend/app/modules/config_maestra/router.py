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


@router.delete("/usuarios/{usuario_id}")
async def eliminar_usuario(
    usuario_id: str,
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.escribir", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    try:
        uid = str(uuid.UUID(usuario_id))
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="usuario_id inválido.") from exc

    if uid == actor.usuario_id:
        raise HTTPException(status_code=422, detail="No puedes eliminar tu propio usuario activo.")

    target = (
        await db.execute(
            text("SELECT id::text, username, nombre_completo, activo FROM usuarios WHERE id = CAST(:uid AS UUID)"),
            {"uid": uid},
        )
    ).mappings().first()
    if not target:
        raise HTTPException(status_code=404, detail="Usuario no encontrado.")

    # Proteger que no se elimine el último administrador activo
    es_admin = (
        await db.execute(
            text(
                """
                SELECT COUNT(*) FROM usuarios_roles ur
                JOIN roles r ON r.id = ur.rol_id
                WHERE ur.usuario_id = CAST(:uid AS UUID)
                  AND ur.activo = TRUE
                  AND r.codigo IN ('DIRECCION_GENERAL', 'ADMIN_SISTEMA')
                """
            ),
            {"uid": uid},
        )
    ).scalar_one()
    if es_admin > 0:
        otros_admins = (
            await db.execute(
                text(
                    """
                    SELECT COUNT(DISTINCT ur.usuario_id) FROM usuarios_roles ur
                    JOIN roles r ON r.id = ur.rol_id
                    JOIN usuarios u ON u.id = ur.usuario_id
                    WHERE ur.usuario_id != CAST(:uid AS UUID)
                      AND ur.activo = TRUE AND u.activo = TRUE
                      AND r.codigo IN ('DIRECCION_GENERAL', 'ADMIN_SISTEMA')
                    """
                ),
                {"uid": uid},
            )
        ).scalar_one()
        if otros_admins == 0:
            raise HTTPException(
                status_code=422,
                detail="No se puede eliminar el último administrador activo del sistema.",
            )

    from sqlalchemy.exc import IntegrityError

    eliminado_fisicamente = False
    try:
        async with db.begin_nested():
            await db.execute(
                text("DELETE FROM usuarios_roles WHERE usuario_id = CAST(:uid AS UUID)"),
                {"uid": uid},
            )
            await db.execute(
                text("DELETE FROM usuarios WHERE id = CAST(:uid AS UUID)"),
                {"uid": uid},
            )
        eliminado_fisicamente = True
    except IntegrityError:
        # Tiene historial/auditoría referenciada: revocar roles y desactivar
        await db.execute(
            text("DELETE FROM usuarios_roles WHERE usuario_id = CAST(:uid AS UUID)"),
            {"uid": uid},
        )
        await db.execute(
            text("UPDATE usuarios SET activo = FALSE WHERE id = CAST(:uid AS UUID)"),
            {"uid": uid},
        )

    await registrar_auditoria(
        db,
        actor,
        modulo="config_maestra",
        accion="ELIMINAR_USUARIO_RBAC" if eliminado_fisicamente else "REVOCAR_USUARIO_CON_HISTORIAL",
        tipo_entidad="usuarios",
        id_entidad=uid,
        datos_despues={"username": target["username"], "eliminado_fisicamente": eliminado_fisicamente},
    )
    await db.commit()
    return {
        "ok": True,
        "id": uid,
        "username": target["username"],
        "eliminado_fisicamente": eliminado_fisicamente,
        "mensaje": (
            f"Usuario '{target['username']}' eliminado permanentemente."
            if eliminado_fisicamente
            else f"Usuario '{target['username']}' tiene historial auditado: se revocaron sus roles y quedó desactivado."
        ),
    }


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


# ============================================================================
# 4. CATALOGOS CONFIGURABLES DE CONTENEDORES (MACETA/BOLSA/SLAB) Y SUSTRATOS
# ============================================================================


class CrearContenedorIn(BaseModel):
    codigo: str = Field(..., min_length=2, max_length=40, pattern="^[A-Z0-9_-]+$")
    nombre: str = Field(..., min_length=3, max_length=120)
    unidad_conteo: str = Field(..., min_length=2, max_length=30)
    volumen_litros: Optional[float] = Field(None, gt=0)
    dimensiones_cm: Optional[str] = Field(None, max_length=60)
    material_y_color: Optional[str] = Field(None, max_length=100)
    vida_util_ciclos: int = Field(1, ge=1, le=20)
    caracteristicas: Optional[str] = None


class CrearSustratoIn(BaseModel):
    codigo: str = Field(..., min_length=2, max_length=40, pattern="^[A-Z0-9_-]+$")
    nombre: str = Field(..., min_length=3, max_length=140)
    material_base: str = Field("FIBRA_COCO", min_length=2, max_length=40)
    condicion_uso: str = Field(
        "NUEVO",
        pattern="^(NUEVO|USADO_1_CICLO|USADO_2_CICLOS|REACONDICIONADO|NO_APLICA)$",
    )
    granulometria_o_mezcla: Optional[str] = Field(None, max_length=100)
    ph_objetivo_min: Optional[float] = Field(None, ge=3.0, le=9.0)
    ph_objetivo_max: Optional[float] = Field(None, ge=3.0, le=9.0)
    ce_max_lavado_ms: Optional[float] = Field(None, ge=0.0, le=10.0)
    retencion_humedad_pct: Optional[float] = Field(None, ge=0.0, le=100.0)
    proveedor_referencia: Optional[str] = Field(None, max_length=120)
    caracteristicas: Optional[str] = None


@router.get("/contenedores")
async def listar_contenedores(
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id, codigo, nombre, unidad_conteo, volumen_litros::float,
                       dimensiones_cm, material_y_color, vida_util_ciclos, caracteristicas
                FROM cat_tipos_contenedor
                WHERE activo = TRUE
                ORDER BY unidad_conteo, id
                """
            )
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("/contenedores", status_code=status.HTTP_201_CREATED)
async def crear_contenedor(
    data: CrearContenedorIn,
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.escribir", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    cod = data.codigo.strip().upper()
    dup = (await db.execute(text("SELECT id FROM cat_tipos_contenedor WHERE codigo = :c"), {"c": cod})).first()
    if dup:
        raise HTTPException(status_code=409, detail=f"El contenedor '{cod}' ya existe.")
    row = (
        await db.execute(
            text(
                """
                INSERT INTO cat_tipos_contenedor (
                    codigo, nombre, unidad_conteo, volumen_litros, dimensiones_cm,
                    material_y_color, vida_util_ciclos, caracteristicas
                ) VALUES (
                    :cod, :nom, :uni, :vol, :dim, :mat, :vida, :car
                )
                RETURNING id, codigo, nombre, unidad_conteo, volumen_litros::float,
                          dimensiones_cm, material_y_color, vida_util_ciclos, caracteristicas
                """
            ),
            {
                "cod": cod,
                "nom": data.nombre.strip(),
                "uni": data.unidad_conteo.strip().upper(),
                "vol": data.volumen_litros,
                "dim": data.dimensiones_cm,
                "mat": data.material_y_color,
                "vida": data.vida_util_ciclos,
                "car": data.caracteristicas,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="config_maestra", accion="CREAR_TIPO_CONTENEDOR",
        tipo_entidad="cat_tipos_contenedor", id_entidad=str(created["id"]), datos_despues=created,
    )
    await db.commit()
    return created


@router.get("/sustratos")
async def listar_sustratos(
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.leer", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id, codigo, nombre, material_base, condicion_uso, granulometria_o_mezcla,
                       ph_objetivo_min::float, ph_objetivo_max::float, ce_max_lavado_ms::float,
                       retencion_humedad_pct::float, proveedor_referencia, caracteristicas
                FROM cat_sustratos
                WHERE activo = TRUE
                ORDER BY material_base, condicion_uso, id
                """
            )
        )
    ]
    return {"count": len(rows), "items": rows}


@router.post("/sustratos", status_code=status.HTTP_201_CREATED)
async def crear_sustrato(
    data: CrearSustratoIn,
    actor: AuthenticatedActor = Depends(require_permission("config_operativa.escribir", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    cod = data.codigo.strip().upper()
    dup = (await db.execute(text("SELECT id FROM cat_sustratos WHERE codigo = :c"), {"c": cod})).first()
    if dup:
        raise HTTPException(status_code=409, detail=f"El sustrato '{cod}' ya existe.")
    row = (
        await db.execute(
            text(
                """
                INSERT INTO cat_sustratos (
                    codigo, nombre, material_base, condicion_uso, granulometria_o_mezcla,
                    ph_objetivo_min, ph_objetivo_max, ce_max_lavado_ms, retencion_humedad_pct,
                    proveedor_referencia, caracteristicas
                ) VALUES (
                    :cod, :nom, :mat, :cond, :gran, :phmin, :phmax, :ce, :ret, :prov, :car
                )
                RETURNING id, codigo, nombre, material_base, condicion_uso, granulometria_o_mezcla,
                          ph_objetivo_min::float, ph_objetivo_max::float, ce_max_lavado_ms::float,
                          retencion_humedad_pct::float, proveedor_referencia, caracteristicas
                """
            ),
            {
                "cod": cod,
                "nom": data.nombre.strip(),
                "mat": data.material_base.strip().upper(),
                "cond": data.condicion_uso,
                "gran": data.granulometria_o_mezcla,
                "phmin": data.ph_objetivo_min,
                "phmax": data.ph_objetivo_max,
                "ce": data.ce_max_lavado_ms,
                "ret": data.retencion_humedad_pct,
                "prov": data.proveedor_referencia,
                "car": data.caracteristicas,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="config_maestra", accion="CREAR_SUSTRATO",
        tipo_entidad="cat_sustratos", id_entidad=str(created["id"]), datos_despues=created,
    )
    await db.commit()
    return created
