"""
Script reversible para sembrar 70 trabajadores de simulación de Frambuesa (NFA)
tomando nombres/CURP reales del banco de prospectos ya importado:
  - 60 Cosechadores / Recolectores (5 por módulo x 12 módulos: M1.1, M01..M11)
  -  3 Supervisores de Campo
  -  3 Pesadores / Capturistas de Módulo
  -  4 Operadores de Recolección / Empaque (NFA-UO-EMPAQUE)

Todos quedan identificados con numero_empleado = 'SIM-FRAMB-001'..'SIM-FRAMB-070'.
Para limpiarlos al terminar la simulación:
    python scripts/seed_simulacion_frambuesa.py --cleanup
"""

import asyncio
from datetime import date
import os
import sys
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

sys.path.insert(0, "/app")
from app.core.security import hash_secret


MODULOS_FRAMB = [
    "M1.1", "M01", "M02", "M03", "M04", "M05",
    "M06", "M07", "M08", "M09", "M10", "M11",
]


def split_nombre(full: str) -> tuple[str, str, str]:
    parts = [p for p in (full or "").strip().split() if p]
    if len(parts) == 1:
        return parts[0], "SIM", ""
    if len(parts) == 2:
        return parts[0], parts[1], ""
    if len(parts) == 3:
        return parts[0], parts[1], parts[2]
    return " ".join(parts[:-2]), parts[-2], parts[-1]


async def cleanup(conn) -> None:
    res = await conn.execute(
        text(
            """
            DELETE FROM relaciones_laborales
            WHERE numero_empleado LIKE 'SIM-FRAMB-%'
            RETURNING id::text, numero_empleado
            """
        )
    )
    deleted = res.all()
    print(f"CLEANUP COMPLETADO: {len(deleted)} relaciones SIM-FRAMB-* eliminadas.")


async def seed(conn) -> None:
    # 1. Tomar 70 prospectos reales (priorizando los 45 cosechadores seleccionados 2025-2026)
    prospectos = [
        dict(r._mapping)
        for r in await conn.execute(
            text(
                """
                SELECT DISTINCT ON (UPPER(curp))
                       nombre_completo, UPPER(curp) AS curp, telefono
                FROM solicitudes_empleo
                WHERE curp IS NOT NULL AND LENGTH(curp) = 18
                ORDER BY UPPER(curp),
                         (estado = 'PRUEBAS_APROBADAS') DESC,
                         (telefono IS NOT NULL AND telefono <> '0000000000') DESC
                LIMIT 70
                """
            )
        )
    ]

    # Reordenar para que los seleccionados queden primero
    sel_curps = {
        r[0]
        for r in (
            await conn.execute(
                text(
                    "SELECT UPPER(curp) FROM solicitudes_empleo WHERE estado = 'PRUEBAS_APROBADAS' AND curp IS NOT NULL"
                )
            )
        ).all()
    }
    prospectos.sort(key=lambda x: (0 if x["curp"] in sel_curps else 1, x["nombre_completo"]))

    # Completar si hubiera menos de 70
    idx_syn = 1
    while len(prospectos) < 70:
        prospectos.append(
            {
                "nombre_completo": f"TRABAJADOR SIMULACION {idx_syn:02d}",
                "curp": f"SIMF900101HHGTR{idx_syn:03d}"[:18],
                "telefono": f"772000{idx_syn:04d}",
            }
        )
        idx_syn += 1

    # Definir roles para los 70 trabajadores
    roles_plan = []
    # 60 cosechadores (5 por cada uno de los 12 módulos)
    for m_idx, mod in enumerate(MODULOS_FRAMB):
        for k in range(1, 6):
            circ = "IMSS_MERQRY" if k <= 3 else "ESPECIAL_CONTABILIDAD"
            roles_plan.append(
                {
                    "rol_label": f"Cosechador {mod}",
                    "puesto_id": 3,
                    "uo_id": 3,  # NFA-UO-FRAMB
                    "circuito": circ,
                    "actividades": '["COSECHA","LABORES_CULTURALES","TRASPLANTE"]',
                }
            )
    # 3 Supervisores de Campo
    for blk in ("M1.1-M04", "M05-M08", "M09-M11"):
        roles_plan.append(
            {
                "rol_label": f"Supervisor {blk}",
                "puesto_id": 1,
                "uo_id": 3,
                "circuito": "IMSS_MERQRY",
                "actividades": '["COSECHA","LABORES_CULTURALES","SUPERVISION"]',
            }
        )
    # 3 Pesadores / Capturistas de Módulo
    for blk in ("M1.1-M04", "M05-M08", "M09-M11"):
        roles_plan.append(
            {
                "rol_label": f"Pesador {blk}",
                "puesto_id": 2,
                "uo_id": 3,
                "circuito": "IMSS_MERQRY",
                "actividades": '["COSECHA","PESAJE"]',
            }
        )
    # 4 Recolección / Empaque
    for k in range(1, 5):
        roles_plan.append(
            {
                "rol_label": f"Empaque/Recoleccion #{k}",
                "puesto_id": 3,
                "uo_id": 1,  # NFA-UO-EMPAQUE
                "circuito": "IMSS_MERQRY",
                "actividades": '["EMPAQUE","RECOLECCION"]',
            }
        )

    creados = 0
    existentes = 0
    for i, (pros, plan) in enumerate(zip(prospectos, roles_plan), start=1):
        num_emp = f"SIM-FRAMB-{i:03d}"
        curp = pros["curp"]
        nom, ap_pat, ap_mat = split_nombre(pros["nombre_completo"])

        # Buscar o crear persona por CURP
        pid = (
            await conn.execute(
                text("SELECT id::text FROM personas WHERE UPPER(curp) = :curp LIMIT 1"),
                {"curp": curp},
            )
        ).scalar()
        if not pid:
            pid = (
                await conn.execute(
                    text(
                        """
                        INSERT INTO personas (nombre, apellido_paterno, apellido_materno, curp, telefono, clave_interna_qr)
                        VALUES (:nom, :pat, :mat, :curp, :tel, :qr)
                        RETURNING id::text
                        """
                    ),
                    {
                        "nom": nom[:80],
                        "pat": ap_pat[:80],
                        "mat": ap_mat[:80],
                        "curp": curp,
                        "tel": (pros.get("telefono") or "")[:30] or None,
                        "qr": f"QR-{num_emp}",
                    },
                )
            ).scalar()

        # Asignar NIP de simulación bcrypt (SIM-FRAMB-001 -> 1001, ..., SIM-FRAMB-070 -> 1070)
        nip_plain = f"{1000 + i}"
        nip_hash = hash_secret(nip_plain)
        await conn.execute(
            text(
                """
                INSERT INTO nips_personal (persona_id, nip_hash, intentos_fallidos, bloqueado_hasta, actualizado_en)
                VALUES (CAST(:pid AS UUID), :nh, 0, NULL, NOW())
                ON CONFLICT (persona_id) DO UPDATE SET
                    nip_hash = EXCLUDED.nip_hash,
                    intentos_fallidos = 0,
                    bloqueado_hasta = NULL,
                    actualizado_en = NOW()
                """
            ),
            {"pid": pid, "nh": nip_hash},
        )

        # Verificar si ya existe la relación SIM-FRAMB-XXX
        prev_rl = (
            await conn.execute(
                text("SELECT id::text FROM relaciones_laborales WHERE numero_empleado = :num LIMIT 1"),
                {"num": num_emp},
            )
        ).scalar()
        if prev_rl:
            existentes += 1
            continue

        await conn.execute(
            text(
                """
                INSERT INTO relaciones_laborales (
                    persona_id, empresa_id, unidad_operativa_id, numero_empleado,
                    circuito_pago, puesto_nominal_id, fecha_ingreso, estatus,
                    multicultivo_habilitado, cultivos_autorizados, actividades_autorizadas,
                    aplica_calculo_comidas_destajo
                ) VALUES (
                    CAST(:pid AS UUID), 1, :uo, :num,
                    :circ, :puesto, :fing, 'ACTIVO',
                    TRUE, '["FRAMB","FRESA","ARAND"]'::jsonb, CAST(:acts AS jsonb),
                    TRUE
                )
                """
            ),
            {
                "pid": pid,
                "uo": plan["uo_id"],
                "num": num_emp,
                "circ": plan["circuito"],
                "puesto": plan["puesto_id"],
                "fing": date(2026, 11, 1),
                "acts": plan["actividades"],
            },
        )
        creados += 1

    print(
        f"SIMULACION FRAMBUESA LISTA: {creados} trabajadores nuevos, {existentes} ya existentes (Total=70: 60 cosechadores en 12 módulos + 3 supervisores + 3 pesadores + 4 empaque)."
    )


async def main():
    eng = create_async_engine(os.environ["DATABASE_URL"])
    async with eng.begin() as conn:
        if "--cleanup" in sys.argv:
            await cleanup(conn)
        else:
            await seed(conn)
    await eng.dispose()


if __name__ == "__main__":
    asyncio.run(main())
