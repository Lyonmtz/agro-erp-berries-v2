"""Actualizacion oficial Grower: dimensiones, m2, lineas, plantas y 36m Norte / 40m Sur (Frambuesa 1-11).

Revision ID: 0019_actualizacion_grower
Revises: 0018_sustratos_contenedores_agro
Create Date: 2026-11-23
"""

from typing import Sequence, Union
from alembic import op

revision: str = "0019_actualizacion_grower"
down_revision: Union[str, None] = "0018_sustratos_contenedores_agro"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


STATEMENTS = [
    """
    ALTER TABLE config_modulos_cultivo
        ADD COLUMN IF NOT EXISTS dimensiones_texto VARCHAR(60),
        ADD COLUMN IF NOT EXISTS superficie_m2 NUMERIC(10,2),
        ADD COLUMN IF NOT EXISTS lineas_totales INT,
        ADD COLUMN IF NOT EXISTS largo_norte_m NUMERIC(6,2),
        ADD COLUMN IF NOT EXISTS largo_sur_m NUMERIC(6,2)
    """,
    """
    UPDATE config_modulos_cultivo
       SET dimensiones_texto = '96 m x 80 m',
           superficie_m2 = 7680.00,
           tuneles = 10,
           lineas_totales = 40,
           largo_norte_m = 36.00,
           largo_sur_m = 40.00,
           macetas_totales = 6960,
           plantas_totales = 13920,
           motivo_ajuste = 'Actualización oficial Grower (96x80m, 36m Norte / 40m Sur, 13,920 plantas)'
     WHERE modulo_codigo IN (
         'NFA-FRAMB-M01','NFA-FRAMB-M02','NFA-FRAMB-M03','NFA-FRAMB-M04',
         'NFA-FRAMB-M05','NFA-FRAMB-M06','NFA-FRAMB-M07','NFA-FRAMB-M08'
     ) AND activo = TRUE
    """,
    """
    UPDATE config_modulos_cultivo
       SET dimensiones_texto = '86.4 m x 80 m',
           superficie_m2 = 6912.00,
           tuneles = 9,
           lineas_totales = 36,
           largo_norte_m = 36.00,
           largo_sur_m = 40.00,
           macetas_totales = 6264,
           plantas_totales = 12528,
           motivo_ajuste = 'Actualización oficial Grower (86.4x80m, 36m Norte / 40m Sur, 12,528 plantas)'
     WHERE modulo_codigo IN ('NFA-FRAMB-M09','NFA-FRAMB-M10','NFA-FRAMB-M11')
       AND activo = TRUE
    """,
    """
    UPDATE config_modulos_cultivo
       SET dimensiones_texto = '149.5 m x 185 m',
           superficie_m2 = 27565.00,
           tuneles = 13,
           lineas_totales = 65,
           largo_norte_m = NULL,
           largo_sur_m = NULL,
           macetas_totales = 26520,
           plantas_totales = 53040,
           motivo_ajuste = 'Actualización oficial Grower (149.5x185m, 13 túneles, 65 líneas, 53,040 plantas)'
     WHERE modulo_codigo = 'NFA-FRAMB-M1.1' AND activo = TRUE
    """,
    """
    UPDATE config_modulos_cultivo
       SET dimensiones_texto = '96 m x 136.5 m',
           superficie_m2 = 13104.00,
           tuneles = 15,
           lineas_totales = 150,
           slabs_totales = 12000,
           plantas_por_slab_objetivo = 9.00,
           plantas_totales = 108000,
           motivo_ajuste = 'Actualización oficial Grower (96x136.5m, 15 túneles, 150 líneas, 108,000 plantas en slabs)'
     WHERE modulo_codigo IN ('NFA-FRESA-M21','NFA-FRESA-M22') AND activo = TRUE
    """,
    """
    UPDATE config_modulos_cultivo
       SET dimensiones_texto = '149.5 m x 185 m',
           superficie_m2 = 27565.00,
           tuneles = 13,
           lineas_totales = 154,
           macetas_totales = 20020,
           plantas_totales = 20020,
           motivo_ajuste = 'Actualización oficial Grower (149.5x185m, 13 túneles, 154 líneas, 20,020 plantas)'
     WHERE modulo_codigo = 'BIO-ARAND-M1.2' AND activo = TRUE
    """,
    """
    UPDATE config_modulos_cultivo
       SET dimensiones_texto = '150 m x 185 m',
           superficie_m2 = 27750.00,
           tuneles = 15,
           lineas_totales = 150,
           macetas_totales = 20020,
           plantas_totales = 20020,
           motivo_ajuste = 'Actualización oficial Grower (150x185m, 15 túneles, 150 líneas, 20,020 plantas)'
     WHERE modulo_codigo = 'BIO-ARAND-M2.1' AND activo = TRUE
    """,
    """
    UPDATE config_modulos_cultivo
       SET dimensiones_texto = '150 m x 185 m',
           superficie_m2 = 27750.00,
           tuneles = 15,
           lineas_totales = 148,
           macetas_totales = 20750,
           plantas_totales = 20750,
           motivo_ajuste = 'Actualización oficial Grower (150x185m, 15 túneles, 148 líneas, 20,750 plantas)'
     WHERE modulo_codigo = 'BIO-ARAND-M2.2' AND activo = TRUE
    """,
]


def upgrade() -> None:
    bind = op.get_bind()
    for stmt in STATEMENTS:
        bind.exec_driver_sql(stmt)


def downgrade() -> None:
    op.execute("ALTER TABLE config_modulos_cultivo DROP COLUMN IF EXISTS largo_sur_m")
    op.execute("ALTER TABLE config_modulos_cultivo DROP COLUMN IF EXISTS largo_norte_m")
    op.execute("ALTER TABLE config_modulos_cultivo DROP COLUMN IF EXISTS lineas_totales")
    op.execute("ALTER TABLE config_modulos_cultivo DROP COLUMN IF EXISTS superficie_m2")
    op.execute("ALTER TABLE config_modulos_cultivo DROP COLUMN IF EXISTS dimensiones_texto")
