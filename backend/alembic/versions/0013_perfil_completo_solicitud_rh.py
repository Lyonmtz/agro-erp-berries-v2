"""Perfil completo de evaluacion en solicitudes_empleo (escolaridad, transporte, villas y perfil_evaluacion_json).

Revision ID: 0013_perfil_completo_rh
Revises: 0012_curp_reingreso_rh
Create Date: 2026-11-22
"""

from typing import Sequence, Union
from alembic import op

revision: str = "0013_perfil_completo_rh"
down_revision: Union[str, None] = "0012_curp_reingreso_rh"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    bind.exec_driver_sql(
        """
        ALTER TABLE solicitudes_empleo
            ADD COLUMN IF NOT EXISTS escolaridad VARCHAR(40),
            ADD COLUMN IF NOT EXISTS requiere_transporte BOOLEAN NOT NULL DEFAULT FALSE,
            ADD COLUMN IF NOT EXISTS requiere_villas BOOLEAN NOT NULL DEFAULT FALSE,
            ADD COLUMN IF NOT EXISTS perfil_evaluacion_json JSONB NOT NULL DEFAULT '{}'::jsonb
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE solicitudes_empleo
            DROP COLUMN IF EXISTS perfil_evaluacion_json,
            DROP COLUMN IF EXISTS requiere_villas,
            DROP COLUMN IF EXISTS requiere_transporte,
            DROP COLUMN IF EXISTS escolaridad
        """
    )
