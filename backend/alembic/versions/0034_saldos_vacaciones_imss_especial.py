"""Saldos de vacaciones separados por circuito IMSS vs Especial (Efectivo).

Revision ID: 0034_vacaciones_imss_especial
Revises: 0033_analitica_cosecha_2026
Create Date: 2026-11-30 00:08:00.000000
"""

from alembic import op

revision = "0034_vacaciones_imss_especial"
down_revision = "0033_analitica_cosecha_2026"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS rh_saldos_vacaciones (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            persona_id UUID NULL REFERENCES personas(id) ON DELETE SET NULL,
            empresa_clave VARCHAR(20) NOT NULL DEFAULT 'BIO',
            merqry_id VARCHAR(30) NULL,
            nombre_completo VARCHAR(200) NOT NULL,
            nombre_normalizado VARCHAR(200) NOT NULL UNIQUE,
            puesto VARCHAR(120) NULL,
            area VARCHAR(120) NULL,
            fecha_ingreso_especial DATE NULL,
            fecha_baja_especial DATE NULL,
            dias_pendientes_especial NUMERIC(6, 2) NOT NULL DEFAULT 0,
            fecha_alta_imss DATE NULL,
            dias_pendientes_imss NUMERIC(6, 2) NOT NULL DEFAULT 0,
            es_proporcional_imss BOOLEAN NOT NULL DEFAULT FALSE,
            dias_tomados_especial NUMERIC(6, 2) NOT NULL DEFAULT 0,
            dias_tomados_imss NUMERIC(6, 2) NOT NULL DEFAULT 0,
            origen_carga VARCHAR(40) NOT NULL DEFAULT 'TRANSICION_EFECTIVO_IMSS',
            notas TEXT NULL,
            creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
            actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_rh_saldos_vacaciones_empresa
        ON rh_saldos_vacaciones (empresa_clave, dias_pendientes_imss DESC, dias_pendientes_especial DESC)
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS rh_saldos_vacaciones")
