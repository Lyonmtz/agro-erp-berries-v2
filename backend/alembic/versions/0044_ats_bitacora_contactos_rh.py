"""ATS / CRM de Reclutamiento: bitacora de llamadas, WhatsApp, citas y avance contra vacantes.

Revision ID: 0044_ats_bitacora_contactos_rh
Revises: 0043_planograma_poligonos_mapa
Create Date: 2026-12-26 19:00:00.000000
"""

from alembic import op

revision = "0044_ats_bitacora_contactos_rh"
down_revision = "0043_planograma_poligonos_mapa"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS rh_ats_contactos (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            solicitud_id UUID NOT NULL REFERENCES solicitudes_empleo(id) ON DELETE CASCADE,
            canal_contacto VARCHAR(24) NOT NULL
                CHECK (canal_contacto IN ('TELEFONO', 'WHATSAPP', 'PRESENCIAL', 'OTRO')),
            resultado VARCHAR(32) NOT NULL
                CHECK (resultado IN (
                    'CONTESTO_CITADO',
                    'NO_CONTESTO',
                    'VOLVER_A_LLAMAR',
                    'CONFIRMO_INGRESO',
                    'NO_INTERESADO',
                    'NUMERO_INCORRECTO'
                )),
            proxima_accion_en TIMESTAMPTZ,
            nota TEXT,
            registrado_por_usuario_id UUID,
            registrado_por_nombre VARCHAR(140) NOT NULL,
            creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    )
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_rh_ats_contactos_solicitud
            ON rh_ats_contactos (solicitud_id, creado_en DESC)
        """
    )
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_rh_ats_contactos_creado
            ON rh_ats_contactos (creado_en DESC)
        """
    )
    op.execute(
        "ALTER TABLE solicitudes_empleo ADD COLUMN IF NOT EXISTS ultimo_contacto_en TIMESTAMPTZ"
    )
    op.execute(
        "ALTER TABLE solicitudes_empleo ADD COLUMN IF NOT EXISTS ultimo_resultado_contacto VARCHAR(32)"
    )
    op.execute(
        "ALTER TABLE solicitudes_empleo ADD COLUMN IF NOT EXISTS proxima_accion_en TIMESTAMPTZ"
    )
    op.execute(
        "ALTER TABLE solicitudes_empleo ADD COLUMN IF NOT EXISTS total_contactos INTEGER NOT NULL DEFAULT 0"
    )
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_solicitudes_ats_proxima
            ON solicitudes_empleo (proxima_accion_en)
            WHERE proxima_accion_en IS NOT NULL
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS rh_ats_contactos")
    op.execute("ALTER TABLE solicitudes_empleo DROP COLUMN IF EXISTS total_contactos")
    op.execute("ALTER TABLE solicitudes_empleo DROP COLUMN IF EXISTS proxima_accion_en")
    op.execute("ALTER TABLE solicitudes_empleo DROP COLUMN IF EXISTS ultimo_resultado_contacto")
    op.execute("ALTER TABLE solicitudes_empleo DROP COLUMN IF EXISTS ultimo_contacto_en")
