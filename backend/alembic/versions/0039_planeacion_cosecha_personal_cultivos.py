"""Planeacion semanal configurable de cosecha y personal por cultivo (Frambuesa, Arandano, Fresa).

Revision ID: 0039_planeacion_cosecha_cultivos
Revises: 0038_formatos_req_prestamos
Create Date: 2026-12-24 14:15:00.000000
"""

import json
from alembic import op
import sqlalchemy as sa

revision = "0039_planeacion_cosecha_cultivos"
down_revision = "0038_formatos_req_prestamos"
branch_labels = None
depends_on = None


NOTAS_PUESTOS_BASE = {
    "Cosechadores": {
        "momento": "De 1 a 2 semanas antes del primer corte para capacitar cuadrilla inicial. Incorporar refuerzos escalonados según volumen semanal.",
        "caracteristicas": "Experiencia en cosecha de berries (preferente del cultivo). Destreza manual para cortar sin dañar fruta; si no tiene experiencia en cosecha, al menos en labores agrícolas.",
        "local": True,
        "foraneo": True,
    },
    "Pesadores": {
        "momento": "1 semana antes del primer corte para practicar báscula, tara y registro. Incorporar refuerzos conforme aumente el volumen.",
        "caracteristicas": "Persona ordenada y precisa para registrar cajas por cosechador y envíos a empaque; uso de báscula, tara y control de peso.",
        "local": True,
        "foraneo": True,
    },
    "Supervisoras": {
        "momento": "1 a 2 semanas antes del primer corte para capacitar cuadrillas y control de cosecha por invernadero/módulo.",
        "caracteristicas": "Experiencia en manejo de personal, control preciso de cajas a empaque, criterios de calidad y limpieza de fruta merma en planta.",
        "local": True,
        "foraneo": True,
    },
    "Aux de mano de obra": {
        "momento": "1 a 2 semanas antes del primer corte para apoyar con altas, listas y capacitación de ingreso.",
        "caracteristicas": "Seguimiento al programa de cosecha por invernadero, comunicación con supervisoras y reporte de atrasos o necesidades de personal.",
        "local": True,
        "foraneo": True,
    },
}

# Curva real Frambuesa 2026-2027 (Hoja2: Semanas 3 a 19)
FRAMB_SEMANAS = list(range(3, 20))
FRAMB_MODULOS = {
    "Módulo 1": [39, 82, 64, 79, 395, 1105, 1421, 1579, 1263, 1026, 631, 316, 79, 0, 0, 0, 0],
    "Módulo 2": [0, 39, 82, 64, 86, 428, 1199, 1540, 1713, 1370, 1113, 685, 343, 86, 0, 0, 0],
    "Módulo 3": [39, 82, 64, 33, 215, 715, 1302, 1570, 1540, 1238, 922, 537, 235, 51, 0, 0, 0],
    "Módulo 4": [0, 42, 87, 68, 101, 504, 1411, 1814, 2015, 1612, 1310, 806, 403, 101, 0, 0, 0],
    "Módulo 5": [0, 44, 92, 71, 98, 489, 1370, 1762, 1958, 1566, 1273, 783, 392, 98, 0, 0, 0],
    "Módulo 6": [0, 44, 93, 72, 71, 384, 1138, 1679, 1934, 1707, 1379, 938, 512, 185, 0, 0, 0],
    "Módulo 7": [0, 41, 86, 67, 103, 513, 1437, 1848, 2053, 1650, 1335, 821, 411, 103, 0, 0, 0],
    "Módulo 8": [0, 0, 49, 103, 100, 96, 482, 1351, 1736, 1929, 1543, 1254, 772, 386, 96, 0, 0],
    "Módulo 9": [0, 0, 44, 93, 72, 87, 434, 1215, 1563, 1736, 1401, 1129, 695, 347, 87, 0, 0],
    "Módulo 10": [0, 0, 40, 85, 66, 95, 474, 1326, 1705, 1894, 1515, 1231, 758, 379, 95, 0, 0],
    "Módulo 11": [0, 0, 46, 96, 75, 62, 334, 990, 1462, 1686, 1489, 1204, 820, 448, 162, 25, 0],
    "Módulo 10 (Bloque 2)": [0, 0, 0, 79, 206, 215, 239, 1001, 3119, 5098, 6016, 5618, 4528, 3240, 1836, 746, 144],
}

# Curva real Arandano (Semanas 51..53, 1..25)
ARAND_SEMANAS = [51, 52, 53] + list(range(1, 26))
ARAND_MODULOS = {
    "Módulo 2.1 (A)": [26, 43, 60, 131, 262, 377, 491, 688, 794, 917, 1014, 1246, 1237, 1184, 1096, 1001, 803, 614, 553, 399, 153, 0, 0, 0, 0, 0, 0, 0],
    "Módulo 2.1 (B)": [0, 0, 0, 0.6, 1.0, 1.4, 3.0, 6.0, 8.6, 11.2, 15.7, 18.1, 20.9, 23.1, 28.4, 28.2, 27.0, 25.0, 22.8, 18.3, 14.0, 12.6, 9.1, 3.5, 0, 0, 0, 0],
    "Módulo 1.2": [0, 0, 0, 0, 23.6, 38.9, 54.5, 118.1, 236.5, 339.9, 442.6, 619.9, 715.3, 826.4, 913.2, 1122.9, 1114.7, 1067.0, 987.8, 901.8, 723.3, 553.1, 498.0, 359.3, 137.8, 0, 0, 0],
    "Módulo 2.2 (A)": [0, 0, 0, 0, 0, 12.8, 21.1, 29.6, 64.2, 128.5, 184.7, 240.5, 336.9, 388.7, 449.1, 496.3, 610.2, 605.7, 579.8, 536.8, 490.0, 393.0, 300.5, 270.6, 195.2, 74.9, 0, 0],
    "Módulo 2.2 (B)": [0, 0, 0, 0, 0, 0, 0, 0, 1.9, 3.1, 4.3, 9.3, 18.7, 26.9, 35.0, 49.1, 56.6, 65.4, 72.3, 88.9, 88.2, 84.5, 78.2, 71.4, 57.3, 43.8, 39.4, 28.4],
}


def _orden_semana(sem: int) -> int:
    # Ciclo agricola corre de Sem 26..53 del anio 1 y luego Sem 1..25 del anio 2
    return sem if sem >= 26 else sem + 53


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS planeacion_cosecha_config (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            ciclo_clave VARCHAR(24) NOT NULL DEFAULT '2026-2027',
            cultivo_clave VARCHAR(16) NOT NULL CHECK (cultivo_clave IN ('FRAMB', 'ARAND', 'FRESA')),
            cultivo_nombre VARCHAR(40) NOT NULL,
            cajas_sem_cosechador_arranque NUMERIC(10,2) NOT NULL DEFAULT 100.0,
            cajas_sem_cosechador_pico NUMERIC(10,2) NOT NULL DEFAULT 130.0,
            semana_inicio_pico INTEGER NOT NULL DEFAULT 9,
            semana_fin_pico INTEGER NOT NULL DEFAULT 18,
            cajas_sem_pesador NUMERIC(10,2) NOT NULL DEFAULT 750.0,
            cosechadores_por_supervisora INTEGER NOT NULL DEFAULT 20,
            supervisoras_minimo INTEGER NOT NULL DEFAULT 1,
            staff_base INTEGER NOT NULL DEFAULT 0,
            encargada_mano_obra INTEGER NOT NULL DEFAULT 0,
            aux_mano_obra_umbral_personas INTEGER NOT NULL DEFAULT 30,
            semanas_anticipacion_contratacion INTEGER NOT NULL DEFAULT 2,
            pct_foraneo_objetivo NUMERIC(5,2) NOT NULL DEFAULT 50.0,
            notas_puestos_json JSONB NOT NULL DEFAULT '{}'::jsonb,
            actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (ciclo_clave, cultivo_clave)
        )
        """
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS planeacion_cosecha_curva_modulos (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            ciclo_clave VARCHAR(24) NOT NULL DEFAULT '2026-2027',
            cultivo_clave VARCHAR(16) NOT NULL CHECK (cultivo_clave IN ('FRAMB', 'ARAND', 'FRESA')),
            modulo_etiqueta VARCHAR(50) NOT NULL,
            semana_num INTEGER NOT NULL CHECK (semana_num BETWEEN 1 AND 53),
            orden_semana INTEGER NOT NULL,
            cajas_proyectadas NUMERIC(12,2) NOT NULL DEFAULT 0,
            UNIQUE (ciclo_clave, cultivo_clave, modulo_etiqueta, semana_num)
        )
        """
    )
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_planeacion_curva_ciclo_cultivo
            ON planeacion_cosecha_curva_modulos (ciclo_clave, cultivo_clave, orden_semana)
        """
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS planeacion_cosecha_overrides (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            ciclo_clave VARCHAR(24) NOT NULL DEFAULT '2026-2027',
            cultivo_clave VARCHAR(16) NOT NULL CHECK (cultivo_clave IN ('FRAMB', 'ARAND', 'FRESA')),
            semana_num INTEGER NOT NULL CHECK (semana_num BETWEEN 1 AND 53),
            cosechadores_override INTEGER,
            pesadores_override INTEGER,
            supervisoras_override INTEGER,
            staff_override INTEGER,
            encargada_override INTEGER,
            aux_override INTEGER,
            nota TEXT,
            UNIQUE (ciclo_clave, cultivo_clave, semana_num)
        )
        """
    )

    conn = op.get_bind()
    notas_str = json.dumps(NOTAS_PUESTOS_BASE, ensure_ascii=False)

    # Semillas de configuracion para los 3 cultivos
    configs = [
        ("2026-2027", "FRAMB", "Frambuesa", 90.0, 114.3, 9, 16, 700.0, 20, 1, 10, 1, 30, 2, 60.0),
        ("2026-2027", "ARAND", "Arándano", 131.2, 180.5, 9, 18, 900.0, 20, 1, 0, 0, 0, 2, 20.0),
        ("2026-2027", "FRESA", "Fresa", 100.0, 140.0, 9, 18, 750.0, 20, 1, 2, 0, 30, 2, 40.0),
    ]
    for cfg in configs:
        conn.execute(
            sa.text(
                """
                INSERT INTO planeacion_cosecha_config (
                    ciclo_clave, cultivo_clave, cultivo_nombre,
                    cajas_sem_cosechador_arranque, cajas_sem_cosechador_pico,
                    semana_inicio_pico, semana_fin_pico, cajas_sem_pesador,
                    cosechadores_por_supervisora, supervisoras_minimo,
                    staff_base, encargada_mano_obra, aux_mano_obra_umbral_personas,
                    semanas_anticipacion_contratacion, pct_foraneo_objetivo, notas_puestos_json
                ) VALUES (
                    :ciclo, :ck, :cn, :ca, :cp, :sip, :sfp, :cpes, :cps, :smin,
                    :staff, :enc, :auxu, :ant, :pfor, CAST(:notas AS JSONB)
                )
                ON CONFLICT (ciclo_clave, cultivo_clave) DO NOTHING
                """
            ),
            {
                "ciclo": cfg[0], "ck": cfg[1], "cn": cfg[2], "ca": cfg[3], "cp": cfg[4],
                "sip": cfg[5], "sfp": cfg[6], "cpes": cfg[7], "cps": cfg[8], "smin": cfg[9],
                "staff": cfg[10], "enc": cfg[11], "auxu": cfg[12], "ant": cfg[13], "pfor": cfg[14],
                "notas": notas_str,
            },
        )

    # Curva Frambuesa
    for mod, vals in FRAMB_MODULOS.items():
        for idx, sem in enumerate(FRAMB_SEMANAS):
            cajas = float(vals[idx])
            if cajas <= 0:
                continue
            conn.execute(
                sa.text(
                    """
                    INSERT INTO planeacion_cosecha_curva_modulos (
                        ciclo_clave, cultivo_clave, modulo_etiqueta, semana_num, orden_semana, cajas_proyectadas
                    ) VALUES ('2026-2027', 'FRAMB', :mod, :sem, :ord, :cajas)
                    ON CONFLICT (ciclo_clave, cultivo_clave, modulo_etiqueta, semana_num) DO NOTHING
                    """
                ),
                {"mod": mod, "sem": sem, "ord": _orden_semana(sem), "cajas": cajas},
            )

    # Curva Arandano
    for mod, vals in ARAND_MODULOS.items():
        for idx, sem in enumerate(ARAND_SEMANAS):
            cajas = float(vals[idx])
            if cajas <= 0:
                continue
            conn.execute(
                sa.text(
                    """
                    INSERT INTO planeacion_cosecha_curva_modulos (
                        ciclo_clave, cultivo_clave, modulo_etiqueta, semana_num, orden_semana, cajas_proyectadas
                    ) VALUES ('2026-2027', 'ARAND', :mod, :sem, :ord, :cajas)
                    ON CONFLICT (ciclo_clave, cultivo_clave, modulo_etiqueta, semana_num) DO NOTHING
                    """
                ),
                {"mod": mod, "sem": sem, "ord": _orden_semana(sem), "cajas": cajas},
            )

    # Overrides iniciales de Frambuesa (Staff sube a 20 en Sem 18 y 30 en Sem 19, segun archivo de Brenda)
    for sem, staff_v, nota in [
        (18, 20, "Cierre de temporada: refuerzo Staff mantenimiento/poda"),
        (19, 30, "Cierre de temporada: refuerzo Staff mantenimiento/poda"),
    ]:
        conn.execute(
            sa.text(
                """
                INSERT INTO planeacion_cosecha_overrides (
                    ciclo_clave, cultivo_clave, semana_num, staff_override, nota
                ) VALUES ('2026-2027', 'FRAMB', :sem, :sv, :nota)
                ON CONFLICT (ciclo_clave, cultivo_clave, semana_num) DO NOTHING
                """
            ),
            {"sem": sem, "sv": staff_v, "nota": nota},
        )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS planeacion_cosecha_overrides")
    op.execute("DROP TABLE IF EXISTS planeacion_cosecha_curva_modulos")
    op.execute("DROP TABLE IF EXISTS planeacion_cosecha_config")
