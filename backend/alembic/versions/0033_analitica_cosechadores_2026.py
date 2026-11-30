"""Analítica avanzada de cosechadores 2026 (domingos, estancia, promedio diario y score RH).

Revision ID: 0033_analitica_cosecha_2026
Revises: 0032_historial_cosecha_2026
Create Date: 2026-11-30 00:02:00.000000
"""

from alembic import op

revision = "0033_analitica_cosecha_2026"
down_revision = "0032_historial_cosecha_2026"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE rh_historial_cosechadores_2026 ADD COLUMN IF NOT EXISTS primera_semana VARCHAR(10) NULL"
    )
    op.execute(
        "ALTER TABLE rh_historial_cosechadores_2026 ADD COLUMN IF NOT EXISTS ultima_semana VARCHAR(10) NULL"
    )
    op.execute(
        "ALTER TABLE rh_historial_cosechadores_2026 ADD COLUMN IF NOT EXISTS domingos_trabajados INTEGER NOT NULL DEFAULT 0"
    )
    op.execute(
        "ALTER TABLE rh_historial_cosechadores_2026 ADD COLUMN IF NOT EXISTS cajas_en_domingos NUMERIC(10, 2) NOT NULL DEFAULT 0"
    )
    op.execute(
        "ALTER TABLE rh_historial_cosechadores_2026 ADD COLUMN IF NOT EXISTS dias_trabajados_muestra INTEGER NOT NULL DEFAULT 0"
    )
    op.execute(
        "ALTER TABLE rh_historial_cosechadores_2026 ADD COLUMN IF NOT EXISTS descansos_faltas_muestra INTEGER NOT NULL DEFAULT 0"
    )
    op.execute(
        "ALTER TABLE rh_historial_cosechadores_2026 ADD COLUMN IF NOT EXISTS promedio_cajas_dia NUMERIC(10, 2) NOT NULL DEFAULT 0"
    )
    op.execute(
        "ALTER TABLE rh_historial_cosechadores_2026 ADD COLUMN IF NOT EXISTS cumple_meta_14_dia BOOLEAN NOT NULL DEFAULT FALSE"
    )
    op.execute(
        "ALTER TABLE rh_historial_cosechadores_2026 ADD COLUMN IF NOT EXISTS score_recontratacion INTEGER NOT NULL DEFAULT 0"
    )
    op.execute(
        "ALTER TABLE rh_historial_cosechadores_2026 ADD COLUMN IF NOT EXISTS recomendacion_rh VARCHAR(40) NOT NULL DEFAULT 'EVALUAR'"
    )
    op.execute(
        "ALTER TABLE rh_historial_cosechadores_2026 ADD COLUMN IF NOT EXISTS detalle_diario_json JSONB NOT NULL DEFAULT '{}'::jsonb"
    )
    op.execute(
        "ALTER TABLE rh_historial_cosechadores_2026 ADD COLUMN IF NOT EXISTS documentos_cargados INTEGER NOT NULL DEFAULT 0"
    )


def downgrade() -> None:
    for col in (
        "documentos_cargados",
        "detalle_diario_json",
        "recomendacion_rh",
        "score_recontratacion",
        "cumple_meta_14_dia",
        "promedio_cajas_dia",
        "descansos_faltas_muestra",
        "dias_trabajados_muestra",
        "cajas_en_domingos",
        "domingos_trabajados",
        "ultima_semana",
        "primera_semana",
    ):
        op.execute(f"ALTER TABLE rh_historial_cosechadores_2026 DROP COLUMN IF EXISTS {col}")
