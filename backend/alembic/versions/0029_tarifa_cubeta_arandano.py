"""Tarifa configurable por cubeta de Arándano en reglas de prenómina y detalle semanal.

Revision ID: 0029_tarifa_cubeta_arandano
Revises: 0028_cosecha_3cultivos_peso
Create Date: 2026-11-29
"""

from alembic import op

revision = "0029_tarifa_cubeta_arandano"
down_revision = "0028_cosecha_3cultivos_peso"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE prenomina_reglas_semanales
            ADD COLUMN IF NOT EXISTS tarifa_cubeta_arandano NUMERIC(10, 2) NOT NULL DEFAULT 35.00;
        """
    )
    op.execute(
        """
        ALTER TABLE prenomina_semanal_detalle
            ADD COLUMN IF NOT EXISTS cubetas_arandano NUMERIC(10, 2) NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS pago_cubetas_arandano NUMERIC(12, 2) NOT NULL DEFAULT 0;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE prenomina_semanal_detalle
            DROP COLUMN IF EXISTS pago_cubetas_arandano,
            DROP COLUMN IF EXISTS cubetas_arandano;
        """
    )
    op.execute(
        """
        ALTER TABLE prenomina_reglas_semanales
            DROP COLUMN IF EXISTS tarifa_cubeta_arandano;
        """
    )
