"""Validacion CURP obligatoria, actualizacion de solicitud activa y reingreso por periodo en RH.

Revision ID: 0012_curp_reingreso_rh
Revises: 0011_fase8_9_liq_almacen_mant
Create Date: 2026-11-22
"""

from typing import Sequence, Union
from alembic import op

revision: str = "0012_curp_reingreso_rh"
down_revision: Union[str, None] = "0011_fase8_9_liq_almacen_mant"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    bind.exec_driver_sql(
        """
        ALTER TABLE solicitudes_empleo
            ADD COLUMN IF NOT EXISTS es_reingreso BOOLEAN NOT NULL DEFAULT FALSE,
            ADD COLUMN IF NOT EXISTS alerta_reingreso TEXT,
            ADD COLUMN IF NOT EXISTS periodo_clave VARCHAR(20) NOT NULL DEFAULT '2026-2027',
            ADD COLUMN IF NOT EXISTS solicitud_anterior_id UUID REFERENCES solicitudes_empleo(id)
        """
    )
    bind.exec_driver_sql(
        """
        CREATE INDEX IF NOT EXISTS ix_solicitudes_empleo_curp
            ON solicitudes_empleo (UPPER(curp), creado_en DESC)
        """
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_solicitudes_empleo_curp")
    op.execute(
        """
        ALTER TABLE solicitudes_empleo
            DROP COLUMN IF EXISTS solicitud_anterior_id,
            DROP COLUMN IF EXISTS periodo_clave,
            DROP COLUMN IF EXISTS alerta_reingreso,
            DROP COLUMN IF EXISTS es_reingreso
        """
    )
