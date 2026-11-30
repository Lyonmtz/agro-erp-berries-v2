from datetime import date
from decimal import Decimal
import hashlib
import json
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import registrar_auditoria
from app.core.database import get_db
from app.core.security import AuthenticatedActor, assert_scope, require_permission
from app.modules.prenomina.motor_semanal import calcular_prenomina_trabajador_semanal
from app.modules.rh_reclutamiento.doc_engine import build_pdf_bytes

router = APIRouter(prefix="/api/v1/prenomina", tags=["Prenómina Semanal (Fase 3B)"])


class GenerarPrenominaSemanalIn(BaseModel):
    empresa_id: int
    anio: int = Field(..., ge=2024, le=2100)
    semana_seah: int = Field(..., ge=1, le=53)
    fecha_inicio: date
    fecha_fin: date
    regla_id: Optional[int] = None


class TransicionPrenominaIn(BaseModel):
    nuevo_estatus: str = Field(..., pattern="^(AUTORIZADA|PAGABLE|EXPORTADA|RECIBIDA)$")


def _uuid(raw: str, label: str) -> str:
    try:
        return str(uuid.UUID(raw))
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=404, detail=f"{label} inválido o no encontrado.") from exc


@router.post("/semanal/generar", status_code=status.HTTP_201_CREATED)
async def generar_prenomina_semanal(
    data: GenerarPrenominaSemanalIn,
    actor: AuthenticatedActor = Depends(require_permission("prenomina.calcular", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    """
    Calcula la prenomina semanal sobre capturas AUTORIZADAS por oficina (nunca capturas sin revisar).
    Si la semana ya esta en PAGABLE/EXPORTADA/RECIBIDA -> 409 PRENOMINA_INMUTABLE.
    Separa estrictamente totales IMSS_MERQRY vs ESPECIAL_CONTABILIDAD.
    """
    assert_scope(actor, "prenomina.calcular", empresa_id=data.empresa_id, min_level=3)
    if data.fecha_fin < data.fecha_inicio:
        raise HTTPException(status_code=400, detail="fecha_fin debe ser >= fecha_inicio.")

    # Verificar si ya existe prenomina para esa empresa/anio/semana
    prev = (
        await db.execute(
            text(
                """
                SELECT id::text AS id, estatus, hash_cierre_inmutable
                FROM prenomina_semanal
                WHERE empresa_id = :emp AND anio = :anio AND semana_seah = :sem
                FOR UPDATE
                """
            ),
            {"emp": data.empresa_id, "anio": data.anio, "sem": data.semana_seah},
        )
    ).first()
    if prev and prev.estatus in ("PAGABLE", "EXPORTADA", "RECIBIDA"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "PRENOMINA_INMUTABLE",
                "message": f"La prenómina semana {data.semana_seah}/{data.anio} ya tiene cierre inmutable ({prev.estatus}).",
                "hash_cierre_inmutable": prev.hash_cierre_inmutable,
            },
        )

    # Cargar regla configurable vigente (prioriza regla con vigencia de fechas o semanas sobre la regla base)
    if data.regla_id:
        regla = (
            await db.execute(
                text("SELECT * FROM prenomina_reglas_semanales WHERE id = :rid AND empresa_id = :emp"),
                {"rid": data.regla_id, "emp": data.empresa_id},
            )
        ).first()
    else:
        regla = (
            await db.execute(
                text(
                    """
                    SELECT *
                    FROM prenomina_reglas_semanales
                    WHERE empresa_id = :emp
                      AND activa = TRUE
                      AND (
                          (vigente_desde IS NOT NULL AND vigente_hasta IS NOT NULL AND :fi >= vigente_desde AND :ff <= vigente_hasta)
                          OR (semana_inicio IS NOT NULL AND semana_fin IS NOT NULL AND :sem BETWEEN semana_inicio AND semana_fin)
                          OR (vigente_desde IS NULL AND vigente_hasta IS NULL AND semana_inicio IS NULL AND semana_fin IS NULL)
                      )
                    ORDER BY
                        CASE
                            WHEN (vigente_desde IS NOT NULL AND vigente_hasta IS NOT NULL AND :fi >= vigente_desde AND :ff <= vigente_hasta) THEN 1
                            WHEN (semana_inicio IS NOT NULL AND semana_fin IS NOT NULL AND :sem BETWEEN semana_inicio AND semana_fin) THEN 2
                            ELSE 3
                        END,
                        id DESC
                    LIMIT 1
                    """
                ),
                {"emp": data.empresa_id, "fi": data.fecha_inicio, "ff": data.fecha_fin, "sem": data.semana_seah},
            )
        ).first()
    if not regla:
        raise HTTPException(status_code=404, detail="No existe regla semanal activa para esta empresa.")

    # Agregar SOLO capturas en estado AUTORIZADA (excluye CAPTURADA y CIERRE_TECNICO sin revision!)
    # Incluye clams_sueltos de Frambuesa (convertidos con clams_por_caja) y conserva desglose de clams/cubetas.
    agg = (
        await db.execute(
            text(
                """
                SELECT
                    c.persona_id::text AS persona_id,
                    c.relacion_laboral_id::text AS relacion_laboral_id,
                    rl.numero_empleado,
                    CONCAT_WS(' ', p.nombre, p.apellido_paterno) AS nombre_trabajador,
                    c.circuito_pago,
                    COUNT(DISTINCT c.fecha) AS dias_trabajados,
                    COALESCE(SUM(CASE WHEN NOT c.es_domingo THEN (
                        c.cajas_exportacion + c.cajas_nacional
                        + CASE
                            WHEN c.unidad_campo = 'CAJA' AND c.clams_sueltos > 0
                            THEN ROUND((c.clams_sueltos::numeric / GREATEST(c.clams_por_caja, 1)), 2)
                            ELSE 0
                          END
                    ) ELSE 0 END), 0) AS cajas_ls,
                    COALESCE(SUM(CASE WHEN c.es_domingo THEN (
                        c.cajas_exportacion + c.cajas_nacional
                        + CASE
                            WHEN c.unidad_campo = 'CAJA' AND c.clams_sueltos > 0
                            THEN ROUND((c.clams_sueltos::numeric / GREATEST(c.clams_por_caja, 1)), 2)
                            ELSE 0
                          END
                    ) ELSE 0 END), 0) AS cajas_domingo,
                    COALESCE(SUM(c.cajas_merma_rezaga), 0) AS cajas_merma,
                    COALESCE(SUM(c.clams_sueltos), 0)::int AS clams_sueltos,
                    COALESCE(SUM(c.cubetas_cantidad), 0)::float AS cubetas_cantidad
                FROM campo_capturas_cosecha c
                JOIN relaciones_laborales rl ON rl.id = c.relacion_laboral_id
                JOIN personas p ON p.id = c.persona_id
                WHERE c.empresa_id = :emp
                  AND c.fecha BETWEEN :fi AND :ff
                  AND c.estatus_flujo = 'AUTORIZADA'
                GROUP BY c.persona_id, c.relacion_laboral_id, rl.numero_empleado, p.nombre, p.apellido_paterno, c.circuito_pago
                ORDER BY rl.numero_empleado
                """
            ),
            {"emp": data.empresa_id, "fi": data.fecha_inicio, "ff": data.fecha_fin},
        )
    ).all()

    if not agg:
        raise HTTPException(
            status_code=409,
            detail="SIN_CAPTURAS_AUTORIZADAS: No hay capturas en estado AUTORIZADA para el rango semanal.",
        )

    if prev:
        pre_id = prev.id
        await db.execute(
            text("DELETE FROM prenomina_semanal_detalle WHERE prenomina_semanal_id = CAST(:pid AS uuid)"),
            {"pid": pre_id},
        )
    else:
        pre_id = (
            await db.execute(
                text(
                    """
                    INSERT INTO prenomina_semanal (
                        empresa_id, anio, semana_seah, fecha_inicio, fecha_fin,
                        regla_id, estatus, generado_por_usuario_id
                    ) VALUES (
                        :emp, :anio, :sem, :fi, :ff, :rid, 'EN_REVISION', CAST(:uid AS uuid)
                    )
                    RETURNING id::text
                    """
                ),
                {
                    "emp": data.empresa_id,
                    "anio": data.anio,
                    "sem": data.semana_seah,
                    "fi": data.fecha_inicio,
                    "ff": data.fecha_fin,
                    "rid": regla.id,
                    "uid": actor.usuario_id,
                },
            )
        ).scalar()

    tot_imss = Decimal("0.00")
    tot_esp = Decimal("0.00")
    detalles = []

    for r in agg:
        calc = calcular_prenomina_trabajador_semanal(
            cajas_ls=Decimal(str(r.cajas_ls)),
            cajas_domingo=Decimal(str(r.cajas_domingo)),
            cajas_merma=Decimal(str(r.cajas_merma)),
            dias_trabajados=int(r.dias_trabajados),
            tarifa_caja_ls=Decimal(str(regla.tarifa_caja_ls)),
            meta_cajas_ls=Decimal(str(getattr(regla, "meta_cajas_ls", 0) or 0)),
            tarifa_caja_ls_meta=Decimal(str(getattr(regla, "tarifa_caja_ls_meta", 30) or 30)),
            meta_aplica_todo=bool(getattr(regla, "meta_aplica_todo", False)),
            domingo_umbral_cajas=Decimal(str(regla.domingo_umbral_cajas)),
            domingo_tarifa_base=Decimal(str(regla.domingo_tarifa_base)),
            domingo_tarifa_excedente=Decimal(str(regla.domingo_tarifa_excedente)),
            minimo_semanal_garantizado=Decimal(str(regla.minimo_semanal_garantizado)),
            dias_minimos_para_garantia=int(regla.dias_minimos_para_garantia),
            alerta_merma_pct=Decimal(str(regla.alerta_merma_pct)),
            cubetas_arandano=Decimal(str(r.cubetas_cantidad or 0)),
            tarifa_cubeta_arandano=Decimal(str(getattr(regla, "tarifa_cubeta_arandano", 35) or 0)),
        )
        if r.circuito_pago == "IMSS_MERQRY":
            tot_imss += calc["total_pagar"]
        else:
            tot_esp += calc["total_pagar"]

        await db.execute(
            text(
                """
                INSERT INTO prenomina_semanal_detalle (
                    prenomina_semanal_id, persona_id, relacion_laboral_id, numero_empleado,
                    circuito_pago, dias_trabajados, cajas_ls, cajas_domingo, cajas_merma,
                    cubetas_arandano, pago_cubetas_arandano,
                    porcentaje_merma_semanal, alerta_merma, pago_ls, pago_domingo_base,
                    pago_domingo_excedente, subtotal_destajo, ajuste_minimo_semanal, total_pagar
                ) VALUES (
                    CAST(:pre AS uuid), CAST(:pid AS uuid), CAST(:rlid AS uuid), :num,
                    :circ, :dias, :cls, :cdom, :cmer,
                    :cub, :pcub,
                    :pmer, :al, :pls, :pdb,
                    :pde, :sub, :aju, :tot
                )
                """
            ),
            {
                "pre": pre_id,
                "pid": r.persona_id,
                "rlid": r.relacion_laboral_id,
                "num": r.numero_empleado,
                "circ": r.circuito_pago,
                "dias": int(r.dias_trabajados),
                "cls": r.cajas_ls,
                "cdom": r.cajas_domingo,
                "cmer": r.cajas_merma,
                "cub": r.cubetas_cantidad or 0,
                "pcub": calc["pago_cubetas_arandano"],
                "pmer": calc["porcentaje_merma_semanal"],
                "al": calc["alerta_merma"],
                "pls": calc["pago_ls"],
                "pdb": calc["pago_domingo_base"],
                "pde": calc["pago_domingo_excedente"],
                "sub": calc["subtotal_destajo"],
                "aju": calc["ajuste_minimo_semanal"],
                "tot": calc["total_pagar"],
            },
        )
        detalles.append(
            {
                "numero_empleado": r.numero_empleado,
                "nombre_trabajador": r.nombre_trabajador,
                "circuito_pago": r.circuito_pago,
                "dias_trabajados": int(r.dias_trabajados),
                "cajas_ls": float(r.cajas_ls),
                "cajas_domingo": float(r.cajas_domingo),
                "clams_sueltos": int(r.clams_sueltos or 0),
                "cubetas_cantidad": float(r.cubetas_cantidad or 0),
                "pago_cubetas_arandano": float(calc["pago_cubetas_arandano"]),
                "pago_ls": float(calc["pago_ls"]),
                "pago_domingo_base": float(calc["pago_domingo_base"]),
                "pago_domingo_excedente": float(calc["pago_domingo_excedente"]),
                "subtotal_destajo": float(calc["subtotal_destajo"]),
                "ajuste_minimo_semanal": float(calc["ajuste_minimo_semanal"]),
                "total_pagar": float(calc["total_pagar"]),
                "alerta_merma": calc["alerta_merma"],
            }
        )

    tot_gen = tot_imss + tot_esp
    await db.execute(
        text(
            """
            UPDATE prenomina_semanal
               SET estatus = 'EN_REVISION',
                   total_trabajadores = :cnt,
                   total_imss_merqry = :imss,
                   total_especial_contabilidad = :esp,
                   total_general = :gen
             WHERE id = CAST(:pre AS uuid)
            """
        ),
        {"cnt": len(detalles), "imss": tot_imss, "esp": tot_esp, "gen": tot_gen, "pre": pre_id},
    )
    await registrar_auditoria(
        db,
        actor,
        modulo="prenomina",
        accion="GENERAR_PRENOMINA_SEMANAL",
        tipo_entidad="PRENOMINA_SEMANAL",
        id_entidad=pre_id,
        empresa_id=data.empresa_id,
        datos_despues={
            "semana_seah": data.semana_seah,
            "total_imss_merqry": str(tot_imss),
            "total_especial_contabilidad": str(tot_esp),
        },
    )
    await db.commit()
    return {
        "prenomina_id": pre_id,
        "estatus": "EN_REVISION",
        "total_trabajadores": len(detalles),
        "total_imss_merqry": float(tot_imss),
        "total_especial_contabilidad": float(tot_esp),
        "total_general": float(tot_gen),
        "detalles": detalles,
    }


class AutorizarCapturasRangoIn(BaseModel):
    empresa_id: int
    fecha_inicio: date
    fecha_fin: date


@router.get("/semanal/resumen-operativo")
async def resumen_operativo_prenomina(
    empresa_id: int,
    fecha_inicio: date,
    fecha_fin: date,
    actor: AuthenticatedActor = Depends(require_permission("prenomina.calcular", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    """
    Consolida para Oficina/Nómina el avance semanal de:
      1) Cosecha 3 cultivos por estatus (pendientes vs autorizadas)
      2) Labores Culturales Pro (días, líneas originales, retrabajos y pausas por persona)
    """
    assert_scope(actor, "prenomina.calcular", empresa_id=empresa_id, min_level=2)

    estatus_rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT estatus_flujo, COUNT(*)::int AS capturas,
                       COALESCE(SUM(cajas_exportacion + cajas_nacional), 0)::float AS cajas,
                       COALESCE(SUM(clams_sueltos), 0)::int AS clams,
                       COALESCE(SUM(cubetas_cantidad), 0)::float AS cubetas
                FROM campo_capturas_cosecha
                WHERE empresa_id = :emp AND fecha BETWEEN :fi AND :ff
                GROUP BY estatus_flujo
                ORDER BY estatus_flujo
                """
            ),
            {"emp": empresa_id, "fi": fecha_inicio, "ff": fecha_fin},
        )
    ]

    cultivos_rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT c.codigo AS cultivo_codigo, c.nombre AS cultivo_nombre,
                       COUNT(*)::int AS capturas,
                       COUNT(DISTINCT cc.persona_id)::int AS trabajadores,
                       COALESCE(SUM(cc.cajas_exportacion + cc.cajas_nacional), 0)::float AS cajas,
                       COALESCE(SUM(cc.clams_sueltos), 0)::int AS clams_sueltos,
                       COALESCE(SUM(cc.cubetas_cantidad), 0)::float AS cubetas
                FROM campo_capturas_cosecha cc
                JOIN cultivos c ON c.id = cc.cultivo_id
                WHERE cc.empresa_id = :emp AND cc.fecha BETWEEN :fi AND :ff
                GROUP BY c.codigo, c.nombre
                ORDER BY c.codigo
                """
            ),
            {"emp": empresa_id, "fi": fecha_inicio, "ff": fecha_fin},
        )
    ]

    culturales_rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT
                    ai.persona_id::text AS persona_id,
                    COALESCE(rl.numero_empleado, MAX(ai.numero_empleado), '—') AS numero_empleado,
                    CONCAT_WS(' ', p.nombre, p.apellido_paterno) AS nombre_trabajador,
                    COALESCE(rl.circuito_pago, 'IMSS_MERQRY') AS circuito_pago,
                    COUNT(DISTINCT ae.fecha_jornada)::int AS dias_culturales,
                    COALESCE(SUM(ai.lineas_atribuidas), 0)::float AS lineas_originales,
                    COALESCE(SUM(ai.retrabajo_atribuido), 0)::float AS lineas_retrabajo,
                    COALESCE(SUM(ai.minutos_pausa_total), 0)::int AS minutos_pausa
                FROM cult_asignacion_integrantes ai
                JOIN cult_asignaciones_equipo ae ON ae.id = ai.asignacion_id
                JOIN personas p ON p.id = ai.persona_id
                LEFT JOIN relaciones_laborales rl ON rl.persona_id = ai.persona_id AND rl.empresa_id = :emp AND rl.estatus = 'ACTIVO'
                WHERE ae.fecha_jornada BETWEEN :fi AND :ff
                GROUP BY ai.persona_id, rl.numero_empleado, p.nombre, p.apellido_paterno, rl.circuito_pago
                ORDER BY dias_culturales DESC, nombre_trabajador
                """
            ),
            {"emp": empresa_id, "fi": fecha_inicio, "ff": fecha_fin},
        )
    ]

    pendientes_autorizar = sum(
        r["capturas"] for r in estatus_rows if r["estatus_flujo"] in ("CAPTURADA", "CIERRE_TECNICO", "EN_REVISION")
    )
    autorizadas = sum(r["capturas"] for r in estatus_rows if r["estatus_flujo"] == "AUTORIZADA")

    return {
        "empresa_id": empresa_id,
        "fecha_inicio": fecha_inicio.isoformat(),
        "fecha_fin": fecha_fin.isoformat(),
        "pendientes_autorizar": pendientes_autorizar,
        "capturas_autorizadas": autorizadas,
        "por_estatus": estatus_rows,
        "por_cultivo": cultivos_rows,
        "culturales_pro": culturales_rows,
    }


@router.post("/semanal/autorizar-capturas-rango")
async def autorizar_capturas_semana_prenomina(
    data: AutorizarCapturasRangoIn,
    actor: AuthenticatedActor = Depends(require_permission("prenomina.calcular", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    """Autoriza en bloque las capturas de cosecha del rango semanal para habilitar el cálculo de prenómina."""
    assert_scope(actor, "prenomina.calcular", empresa_id=data.empresa_id, min_level=3)
    res = await db.execute(
        text(
            """
            UPDATE campo_capturas_cosecha
               SET estatus_flujo = 'AUTORIZADA',
                   revisado_por_usuario_id = CAST(:uid AS uuid),
                   revisado_en = NOW()
             WHERE empresa_id = :emp
               AND fecha BETWEEN :fi AND :ff
               AND estatus_flujo IN ('CAPTURADA', 'CIERRE_TECNICO', 'EN_REVISION')
            RETURNING id::text
            """
        ),
        {"uid": actor.usuario_id, "emp": data.empresa_id, "fi": data.fecha_inicio, "ff": data.fecha_fin},
    )
    ids = [r[0] for r in res.all()]
    await registrar_auditoria(
        db,
        actor,
        modulo="prenomina",
        accion="AUTORIZAR_CAPTURAS_PRENOMINA_RANGO",
        tipo_entidad="campo_capturas_cosecha",
        id_entidad=f"{data.empresa_id}:{data.fecha_inicio}:{data.fecha_fin}",
        empresa_id=data.empresa_id,
        datos_despues={"capturas_autorizadas": len(ids)},
    )
    await db.commit()
    return {
        "empresa_id": data.empresa_id,
        "fecha_inicio": data.fecha_inicio.isoformat(),
        "fecha_fin": data.fecha_fin.isoformat(),
        "capturas_autorizadas": len(ids),
    }


@router.patch("/semanal/{prenomina_id}/transicion")
async def transicionar_prenomina_semanal(
    prenomina_id: str,
    data: TransicionPrenominaIn,
    actor: AuthenticatedActor = Depends(require_permission("prenomina.autorizar_cerrar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    """
    Maquina estricta: EN_REVISION -> AUTORIZADA -> PAGABLE (cierre inmutable + SHA-256) -> EXPORTADA -> RECIBIDA.
    """
    pid = _uuid(prenomina_id, "Prenómina semanal")
    pre = (
        await db.execute(
            text(
                """
                SELECT id::text AS id, empresa_id, anio, semana_seah, fecha_inicio, fecha_fin,
                       estatus, total_imss_merqry, total_especial_contabilidad, total_general
                FROM prenomina_semanal
                WHERE id = CAST(:id AS uuid)
                FOR UPDATE
                """
            ),
            {"id": pid},
        )
    ).first()
    if not pre:
        raise HTTPException(status_code=404, detail="Prenómina semanal no encontrada.")
    assert_scope(actor, "prenomina.autorizar_cerrar", empresa_id=pre.empresa_id, min_level=3)

    transitions = {
        "BORRADOR": {"EN_REVISION"},
        "EN_REVISION": {"AUTORIZADA"},
        "AUTORIZADA": {"PAGABLE"},
        "PAGABLE": {"EXPORTADA"},
        "EXPORTADA": {"RECIBIDA"},
    }
    if data.nuevo_estatus not in transitions.get(pre.estatus, set()):
        raise HTTPException(
            status_code=409,
            detail=f"Transición inválida en prenómina: {pre.estatus} -> {data.nuevo_estatus}.",
        )

    hash_inm = None
    if data.nuevo_estatus == "AUTORIZADA":
        await db.execute(
            text(
                """
                UPDATE prenomina_semanal
                   SET estatus = 'AUTORIZADA',
                       autorizado_por_usuario_id = CAST(:uid AS uuid),
                       autorizado_en = NOW()
                 WHERE id = CAST(:id AS uuid)
                """
            ),
            {"uid": actor.usuario_id, "id": pid},
        )
    elif data.nuevo_estatus == "PAGABLE":
        det_rows = [
            dict(r._mapping)
            for r in await db.execute(
                text(
                    """
                    SELECT numero_empleado, circuito_pago, total_pagar::text AS total_pagar
                    FROM prenomina_semanal_detalle
                    WHERE prenomina_semanal_id = CAST(:id AS uuid)
                    ORDER BY numero_empleado
                    """
                ),
                {"id": pid},
            )
        ]
        canonical = json.dumps(
            {
                "prenomina_id": pid,
                "empresa_id": pre.empresa_id,
                "anio": pre.anio,
                "semana_seah": pre.semana_seah,
                "detalles": det_rows,
            },
            sort_keys=True,
            separators=(",", ":"),
        )
        hash_inm = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
        await db.execute(
            text(
                """
                UPDATE prenomina_semanal
                   SET estatus = 'PAGABLE',
                       hash_cierre_inmutable = :h,
                       cerrado_inmutable_en = NOW()
                 WHERE id = CAST(:id AS uuid)
                """
            ),
            {"h": hash_inm, "id": pid},
        )
        await db.execute(
            text(
                """
                UPDATE campo_capturas_cosecha
                   SET estatus_flujo = 'PAGABLE'
                 WHERE empresa_id = :emp
                   AND fecha BETWEEN :fi AND :ff
                   AND estatus_flujo = 'AUTORIZADA'
                """
            ),
            {"emp": pre.empresa_id, "fi": pre.fecha_inicio, "ff": pre.fecha_fin},
        )
    else:
        await db.execute(
            text("UPDATE prenomina_semanal SET estatus = :est WHERE id = CAST(:id AS uuid)"),
            {"est": data.nuevo_estatus, "id": pid},
        )
        if data.nuevo_estatus in ("EXPORTADA", "RECIBIDA"):
            prev_cap = "PAGABLE" if data.nuevo_estatus == "EXPORTADA" else "EXPORTADA"
            await db.execute(
                text(
                    """
                    UPDATE campo_capturas_cosecha
                       SET estatus_flujo = :nest
                     WHERE empresa_id = :emp
                       AND fecha BETWEEN :fi AND :ff
                       AND estatus_flujo = :prev
                    """
                ),
                {"nest": data.nuevo_estatus, "emp": pre.empresa_id, "fi": pre.fecha_inicio, "ff": pre.fecha_fin, "prev": prev_cap},
            )

    await registrar_auditoria(
        db,
        actor,
        modulo="prenomina",
        accion=f"PRENOMINA_{data.nuevo_estatus}",
        tipo_entidad="PRENOMINA_SEMANAL",
        id_entidad=pid,
        empresa_id=pre.empresa_id,
        datos_antes={"estatus": pre.estatus},
        datos_despues={"estatus": data.nuevo_estatus, "hash_cierre_inmutable": hash_inm},
    )
    await db.commit()
    return {"prenomina_id": pid, "estatus": data.nuevo_estatus, "hash_cierre_inmutable": hash_inm}


@router.get("/semanal/{prenomina_id}")
async def consultar_prenomina_semanal_separada(
    prenomina_id: str,
    actor: AuthenticatedActor = Depends(require_permission("prenomina.calcular", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    pid = _uuid(prenomina_id, "Prenómina semanal")
    pre = (
        await db.execute(
            text("SELECT * FROM prenomina_semanal WHERE id = CAST(:id AS uuid)"),
            {"id": pid},
        )
    ).first()
    if not pre:
        raise HTTPException(status_code=404, detail="Prenómina no encontrada.")
    assert_scope(actor, "prenomina.calcular", empresa_id=pre.empresa_id, min_level=3)

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT * FROM prenomina_semanal_detalle
                WHERE prenomina_semanal_id = CAST(:id AS uuid)
                ORDER BY circuito_pago, numero_empleado
                """
            ),
            {"id": pid},
        )
    ]
    return {
        "cabecera": dict(pre._mapping),
        "imss_merqry": [r for r in rows if r["circuito_pago"] == "IMSS_MERQRY"],
        "especial_contabilidad": [r for r in rows if r["circuito_pago"] == "ESPECIAL_CONTABILIDAD"],
    }


@router.get("/semanal/{prenomina_id}/recibos.pdf")
async def descargar_recibos_prenomina_pdf(
    prenomina_id: str,
    numero_empleado: Optional[str] = None,
    actor: AuthenticatedActor = Depends(require_permission("prenomina.calcular", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    """Genera recibos semanales imprimibles (PDF) para 1 trabajador o toda la prenómina semanal."""
    pid = _uuid(prenomina_id, "Prenómina semanal")
    pre = (
        await db.execute(
            text(
                """
                SELECT ps.id::text, ps.empresa_id, e.clave AS empresa_clave, e.razon_social,
                       ps.anio, ps.semana_seah, ps.fecha_inicio::text, ps.fecha_fin::text,
                       ps.estatus, ps.hash_cierre_inmutable
                FROM prenomina_semanal ps
                JOIN empresas e ON e.id = ps.empresa_id
                WHERE ps.id = CAST(:id AS uuid)
                """
            ),
            {"id": pid},
        )
    ).mappings().first()
    if not pre:
        raise HTTPException(status_code=404, detail="Prenómina no encontrada.")
    assert_scope(actor, "prenomina.calcular", empresa_id=pre["empresa_id"], min_level=2)

    clauses = ["d.prenomina_semanal_id = CAST(:id AS uuid)"]
    params = {"id": pid}
    if numero_empleado:
        clauses.append("d.numero_empleado = :num")
        params["num"] = numero_empleado.strip()

    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                f"""
                SELECT d.numero_empleado,
                       CONCAT_WS(' ', p.nombre, p.apellido_paterno, p.apellido_materno) AS nombre_completo,
                       d.circuito_pago, d.dias_trabajados,
                       d.cajas_ls::float, d.cajas_domingo::float,
                       COALESCE(d.cubetas_arandano, 0)::float AS cubetas_arandano,
                       COALESCE(d.pago_cubetas_arandano, 0)::float AS pago_cubetas_arandano,
                       d.pago_ls::float, d.pago_domingo_base::float, d.pago_domingo_excedente::float,
                       d.subtotal_destajo::float, d.ajuste_minimo_semanal::float, d.total_pagar::float,
                       d.alerta_merma
                FROM prenomina_semanal_detalle d
                JOIN personas p ON p.id = d.persona_id
                WHERE {' AND '.join(clauses)}
                ORDER BY d.circuito_pago, d.numero_empleado
                """
            ),
            params,
        )
    ]
    if not rows:
        raise HTTPException(status_code=404, detail="No hay recibos para el filtro solicitado.")

    lines = [
        f"EMPRESA: {pre['empresa_clave']} - {pre['razon_social']}",
        f"SEMANA SEAH: S{pre['semana_seah']:02d}/{pre['anio']} ({pre['fecha_inicio']} al {pre['fecha_fin']}) | ESTATUS: {pre['estatus']}",
        f"SELLADO INMUTABLE: {pre['hash_cierre_inmutable'] or 'EN REVISION / PRELIMINAR'}",
        "========================================================================",
    ]
    for r in rows:
        pago_dom = round(r["pago_domingo_base"] + r["pago_domingo_excedente"], 2)
        lines.extend(
            [
                f"TRABAJADOR: [{r['numero_empleado']}] {r['nombre_completo']}  |  CIRCUITO: {r['circuito_pago']}",
                f"  Dias trabajados: {r['dias_trabajados']}   |   Cajas L-S: {r['cajas_ls']:.2f}   |   Cajas Dom: {r['cajas_domingo']:.2f}   |   Cubetas Arandano: {r['cubetas_arandano']:.2f}",
                f"  Destajo L-S: ${r['pago_ls']:,.2f}   |   Destajo Dom: ${pago_dom:,.2f}   |   Cubetas Arandano: ${r['pago_cubetas_arandano']:,.2f}",
                f"  Subtotal Destajo: ${r['subtotal_destajo']:,.2f}   |   Ajuste Minimo Semanal: +${r['ajuste_minimo_semanal']:,.2f}",
                f"  >>> TOTAL NETO A PAGAR: ${r['total_pagar']:,.2f} MXN {'[ALERTA MERMA >7%]' if r['alerta_merma'] else ''}",
                "  Firma de conformidad / NIP confirmado: _______________________________",
                "------------------------------------------------------------------------",
            ]
        )

    pdf_bytes = build_pdf_bytes(
        title=f"RECIBOS DE PRENOMINA SEMANAL - S{pre['semana_seah']:02d}/{pre['anio']}",
        rendered_text="\n".join(lines),
    )
    fname = (
        f"Recibo_{numero_empleado}_S{pre['semana_seah']:02d}_{pre['anio']}.pdf"
        if numero_empleado
        else f"Recibos_Prenomina_S{pre['semana_seah']:02d}_{pre['anio']}.pdf"
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


# ============================================================================
# REGLAS DE DESTAJO CONFIGURABLES POR CICLO / SEMANAS Y SIMULADOR EN VIVO
# ============================================================================


class ReglaDestajoIn(BaseModel):
    empresa_id: int = 1
    nombre: str = Field(..., min_length=3, max_length=120)
    cultivo_codigo: str = Field("TODOS", max_length=20)
    vigente_desde: Optional[date] = None
    vigente_hasta: Optional[date] = None
    semana_inicio: Optional[int] = Field(None, ge=1, le=53)
    semana_fin: Optional[int] = Field(None, ge=1, le=53)
    tarifa_caja_ls: float = Field(28.0, gt=0)
    meta_cajas_ls: float = Field(0.0, ge=0)
    tarifa_caja_ls_meta: float = Field(30.0, gt=0)
    meta_aplica_todo: bool = False
    domingo_umbral_cajas: float = Field(10.0, ge=0)
    domingo_tarifa_base: float = Field(28.0, gt=0)
    domingo_tarifa_excedente: float = Field(40.0, gt=0)
    tarifa_cubeta_arandano: float = Field(35.0, ge=0)
    minimo_semanal_garantizado: float = Field(2350.0, ge=0)
    dias_minimos_para_garantia: int = Field(1, ge=1, le=7)
    alerta_merma_pct: float = Field(7.0, ge=0, le=100)
    activa: bool = True
    notas: Optional[str] = None


class SimularDestajoIn(BaseModel):
    regla_id: Optional[int] = None
    cajas_ls: float = Field(0.0, ge=0)
    cajas_domingo: float = Field(0.0, ge=0)
    cajas_merma: float = Field(0.0, ge=0)
    dias_trabajados: int = Field(6, ge=0, le=7)
    tarifa_caja_ls: float = Field(28.0, gt=0)
    meta_cajas_ls: float = Field(0.0, ge=0)
    tarifa_caja_ls_meta: float = Field(30.0, gt=0)
    meta_aplica_todo: bool = False
    domingo_umbral_cajas: float = Field(10.0, ge=0)
    domingo_tarifa_base: float = Field(28.0, gt=0)
    domingo_tarifa_excedente: float = Field(40.0, gt=0)
    tarifa_cubeta_arandano: float = Field(35.0, ge=0)
    minimo_semanal_garantizado: float = Field(2350.0, ge=0)
    dias_minimos_para_garantia: int = Field(1, ge=1, le=7)
    alerta_merma_pct: float = Field(7.0, ge=0, le=100)


@router.get("/reglas")
async def listar_reglas_destajo(
    empresa_id: int = 1,
    actor: AuthenticatedActor = Depends(require_permission("prenomina.calcular", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    rows = [
        dict(r._mapping)
        for r in await db.execute(
            text(
                """
                SELECT id, empresa_id, nombre_regla AS nombre, cultivo_codigo,
                       vigente_desde::text, vigente_hasta::text,
                       semana_inicio, semana_fin,
                       tarifa_caja_ls::float, meta_cajas_ls::float,
                       tarifa_caja_ls_meta::float, meta_aplica_todo,
                       domingo_umbral_cajas::float, domingo_tarifa_base::float,
                       domingo_tarifa_excedente::float,
                       COALESCE(tarifa_cubeta_arandano, 35.00)::float AS tarifa_cubeta_arandano,
                       minimo_semanal_garantizado::float, dias_minimos_para_garantia,
                       alerta_merma_pct::float, activa, notas
                FROM prenomina_reglas_semanales
                WHERE empresa_id = :emp
                ORDER BY activa DESC,
                         (vigente_desde IS NOT NULL OR semana_inicio IS NOT NULL) DESC,
                         id DESC
                """
            ),
            {"emp": empresa_id},
        )
    ]
    return {"empresa_id": empresa_id, "reglas": rows}


@router.post("/reglas", status_code=status.HTTP_201_CREATED)
async def crear_regla_destajo(
    data: ReglaDestajoIn,
    actor: AuthenticatedActor = Depends(require_permission("prenomina.autorizar_cerrar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    if data.vigente_desde and data.vigente_hasta and data.vigente_hasta < data.vigente_desde:
        raise HTTPException(status_code=400, detail="vigente_hasta debe ser >= vigente_desde.")
    if data.semana_inicio and data.semana_fin and data.semana_fin < data.semana_inicio:
        raise HTTPException(status_code=400, detail="semana_fin debe ser >= semana_inicio.")

    row = (
        await db.execute(
            text(
                """
                INSERT INTO prenomina_reglas_semanales (
                    empresa_id, nombre_regla, cultivo_codigo,
                    vigente_desde, vigente_hasta, semana_inicio, semana_fin,
                    tarifa_caja_ls, meta_cajas_ls, tarifa_caja_ls_meta, meta_aplica_todo,
                    domingo_umbral_cajas, domingo_tarifa_base, domingo_tarifa_excedente,
                    tarifa_cubeta_arandano,
                    minimo_semanal_garantizado, dias_minimos_para_garantia,
                    alerta_merma_pct, activa, notas
                ) VALUES (
                    :emp, :nom, :cul,
                    :vd, :vh, :si, :sf,
                    :tls, :mls, :tlm, :mat,
                    :du, :dtb, :dte,
                    :tca,
                    :min_g, :dmg,
                    :amp, :act, :not
                )
                RETURNING id, empresa_id, nombre_regla AS nombre, cultivo_codigo,
                          vigente_desde::text, vigente_hasta::text,
                          semana_inicio, semana_fin,
                          tarifa_caja_ls::float, meta_cajas_ls::float,
                          tarifa_caja_ls_meta::float, meta_aplica_todo,
                          domingo_umbral_cajas::float, domingo_tarifa_base::float,
                          domingo_tarifa_excedente::float,
                          COALESCE(tarifa_cubeta_arandano, 35.00)::float AS tarifa_cubeta_arandano,
                          minimo_semanal_garantizado::float, dias_minimos_para_garantia,
                          alerta_merma_pct::float, activa, notas
                """
            ),
            {
                "emp": data.empresa_id,
                "nom": data.nombre.strip(),
                "cul": data.cultivo_codigo.strip().upper(),
                "vd": data.vigente_desde,
                "vh": data.vigente_hasta,
                "si": data.semana_inicio,
                "sf": data.semana_fin,
                "tls": data.tarifa_caja_ls,
                "mls": data.meta_cajas_ls,
                "tlm": data.tarifa_caja_ls_meta,
                "mat": data.meta_aplica_todo,
                "du": data.domingo_umbral_cajas,
                "dtb": data.domingo_tarifa_base,
                "dte": data.domingo_tarifa_excedente,
                "tca": data.tarifa_cubeta_arandano,
                "min_g": data.minimo_semanal_garantizado,
                "dmg": data.dias_minimos_para_garantia,
                "amp": data.alerta_merma_pct,
                "act": data.activa,
                "not": data.notas,
            },
        )
    ).mappings().first()
    created = dict(row)
    await registrar_auditoria(
        db, actor, modulo="prenomina", accion="CREAR_REGLA_DESTAJO",
        tipo_entidad="prenomina_reglas_semanales", id_entidad=str(created["id"]),
        empresa_id=data.empresa_id, datos_despues=created,
    )
    await db.commit()
    return created


@router.put("/reglas/{regla_id}")
async def actualizar_regla_destajo(
    regla_id: int,
    data: ReglaDestajoIn,
    actor: AuthenticatedActor = Depends(require_permission("prenomina.autorizar_cerrar", min_level=3)),
    db: AsyncSession = Depends(get_db),
):
    if data.vigente_desde and data.vigente_hasta and data.vigente_hasta < data.vigente_desde:
        raise HTTPException(status_code=400, detail="vigente_hasta debe ser >= vigente_desde.")
    if data.semana_inicio and data.semana_fin and data.semana_fin < data.semana_inicio:
        raise HTTPException(status_code=400, detail="semana_fin debe ser >= semana_inicio.")

    row = (
        await db.execute(
            text(
                """
                UPDATE prenomina_reglas_semanales
                   SET nombre_regla = :nom,
                       cultivo_codigo = :cul,
                       vigente_desde = :vd,
                       vigente_hasta = :vh,
                       semana_inicio = :si,
                       semana_fin = :sf,
                       tarifa_caja_ls = :tls,
                       meta_cajas_ls = :mls,
                       tarifa_caja_ls_meta = :tlm,
                       meta_aplica_todo = :mat,
                       domingo_umbral_cajas = :du,
                       domingo_tarifa_base = :dtb,
                       domingo_tarifa_excedente = :dte,
                       tarifa_cubeta_arandano = :tca,
                       minimo_semanal_garantizado = :min_g,
                       dias_minimos_para_garantia = :dmg,
                       alerta_merma_pct = :amp,
                       activa = :act,
                       notas = :not
                 WHERE id = :rid
                RETURNING id, empresa_id, nombre_regla AS nombre, cultivo_codigo,
                          vigente_desde::text, vigente_hasta::text,
                          semana_inicio, semana_fin,
                          tarifa_caja_ls::float, meta_cajas_ls::float,
                          tarifa_caja_ls_meta::float, meta_aplica_todo,
                          domingo_umbral_cajas::float, domingo_tarifa_base::float,
                          domingo_tarifa_excedente::float,
                          minimo_semanal_garantizado::float, dias_minimos_para_garantia,
                          alerta_merma_pct::float, activa, notas
                """
            ),
            {
                "rid": regla_id,
                "nom": data.nombre.strip(),
                "cul": data.cultivo_codigo.strip().upper(),
                "vd": data.vigente_desde,
                "vh": data.vigente_hasta,
                "si": data.semana_inicio,
                "sf": data.semana_fin,
                "tls": data.tarifa_caja_ls,
                "mls": data.meta_cajas_ls,
                "tlm": data.tarifa_caja_ls_meta,
                "mat": data.meta_aplica_todo,
                "du": data.domingo_umbral_cajas,
                "dtb": data.domingo_tarifa_base,
                "dte": data.domingo_tarifa_excedente,
                "tca": data.tarifa_cubeta_arandano,
                "min_g": data.minimo_semanal_garantizado,
                "dmg": data.dias_minimos_para_garantia,
                "amp": data.alerta_merma_pct,
                "act": data.activa,
                "not": data.notas,
            },
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Regla de destajo no encontrada.")
    updated = dict(row)
    await registrar_auditoria(
        db, actor, modulo="prenomina", accion="ACTUALIZAR_REGLA_DESTAJO",
        tipo_entidad="prenomina_reglas_semanales", id_entidad=str(regla_id),
        empresa_id=updated["empresa_id"], datos_despues=updated,
    )
    await db.commit()
    return updated


@router.post("/reglas/simular")
async def simular_regla_destajo(
    data: SimularDestajoIn,
    actor: AuthenticatedActor = Depends(require_permission("prenomina.calcular", min_level=2)),
    db: AsyncSession = Depends(get_db),
):
    params = {
        "tarifa_caja_ls": Decimal(str(data.tarifa_caja_ls)),
        "meta_cajas_ls": Decimal(str(data.meta_cajas_ls)),
        "tarifa_caja_ls_meta": Decimal(str(data.tarifa_caja_ls_meta)),
        "meta_aplica_todo": data.meta_aplica_todo,
        "domingo_umbral_cajas": Decimal(str(data.domingo_umbral_cajas)),
        "domingo_tarifa_base": Decimal(str(data.domingo_tarifa_base)),
        "domingo_tarifa_excedente": Decimal(str(data.domingo_tarifa_excedente)),
        "minimo_semanal_garantizado": Decimal(str(data.minimo_semanal_garantizado)),
        "dias_minimos_para_garantia": data.dias_minimos_para_garantia,
        "alerta_merma_pct": Decimal(str(data.alerta_merma_pct)),
    }
    if data.regla_id is not None:
        r = (
            await db.execute(
                text("SELECT * FROM prenomina_reglas_semanales WHERE id = :rid"),
                {"rid": data.regla_id},
            )
        ).first()
        if not r:
            raise HTTPException(status_code=404, detail="Regla de destajo no encontrada.")
        params = {
            "tarifa_caja_ls": Decimal(str(r.tarifa_caja_ls)),
            "meta_cajas_ls": Decimal(str(getattr(r, "meta_cajas_ls", 0) or 0)),
            "tarifa_caja_ls_meta": Decimal(str(getattr(r, "tarifa_caja_ls_meta", 30) or 30)),
            "meta_aplica_todo": bool(getattr(r, "meta_aplica_todo", False)),
            "domingo_umbral_cajas": Decimal(str(r.domingo_umbral_cajas)),
            "domingo_tarifa_base": Decimal(str(r.domingo_tarifa_base)),
            "domingo_tarifa_excedente": Decimal(str(r.domingo_tarifa_excedente)),
            "minimo_semanal_garantizado": Decimal(str(r.minimo_semanal_garantizado)),
            "dias_minimos_para_garantia": int(r.dias_minimos_para_garantia),
            "alerta_merma_pct": Decimal(str(r.alerta_merma_pct)),
        }

    calc = calcular_prenomina_trabajador_semanal(
        cajas_ls=Decimal(str(data.cajas_ls)),
        cajas_domingo=Decimal(str(data.cajas_domingo)),
        cajas_merma=Decimal(str(data.cajas_merma)),
        dias_trabajados=data.dias_trabajados,
        **params,
    )
    return {
        "cajas_ls": data.cajas_ls,
        "cajas_domingo": data.cajas_domingo,
        "cajas_merma": data.cajas_merma,
        "dias_trabajados": data.dias_trabajados,
        "meta_superada": float(params["meta_cajas_ls"]) > 0 and data.cajas_ls > float(params["meta_cajas_ls"]),
        "pago_ls": float(calc["pago_ls"]),
        "pago_domingo_base": float(calc["pago_domingo_base"]),
        "pago_domingo_excedente": float(calc["pago_domingo_excedente"]),
        "subtotal_destajo": float(calc["subtotal_destajo"]),
        "ajuste_minimo_semanal": float(calc["ajuste_minimo_semanal"]),
        "total_pagar": float(calc["total_pagar"]),
        "porcentaje_merma_semanal": float(calc["porcentaje_merma_semanal"]),
        "alerta_merma": bool(calc["alerta_merma"]),
    }
