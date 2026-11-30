"""Historial de cosechadores y volumen semanal 2025-2026 para reclutamiento y referencia.

Revision ID: 0032_historial_cosecha_2026
Revises: 0031_qa_lab_sistema_completo
Create Date: 2026-11-29 23:45:00.000000
"""

from alembic import op

revision = "0032_historial_cosecha_2026"
down_revision = "0031_qa_lab_sistema_completo"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS rh_historial_cosechadores_2026 (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            ciclo VARCHAR(20) NOT NULL DEFAULT '2025-2026',
            cultivo VARCHAR(20) NOT NULL DEFAULT 'FRAMBUESA',
            etapa VARCHAR(30) NOT NULL DEFAULT 'PRIMOCANA_S22_S37',
            ranking_posicion INTEGER NOT NULL,
            merqry_id VARCHAR(30) NULL,
            curp VARCHAR(24) NULL,
            curp_observacion VARCHAR(120) NULL,
            puesto_historico VARCHAR(60) NOT NULL DEFAULT 'COSECHADOR',
            es_abandono BOOLEAN NOT NULL DEFAULT FALSE,
            nombre_completo VARCHAR(200) NOT NULL,
            nombre_normalizado VARCHAR(200) NOT NULL,
            cajas_por_semana_json JSONB NOT NULL DEFAULT '{}'::jsonb,
            total_cajas NUMERIC(12, 2) NOT NULL DEFAULT 0,
            semanas_activas INTEGER NOT NULL DEFAULT 0,
            promedio_semanal NUMERIC(10, 2) NOT NULL DEFAULT 0,
            mejor_semana VARCHAR(10) NULL,
            max_cajas_semana NUMERIC(10, 2) NOT NULL DEFAULT 0,
            persona_id UUID NULL REFERENCES personas(id) ON DELETE SET NULL,
            solicitud_id UUID NULL REFERENCES solicitudes_empleo(id) ON DELETE SET NULL,
            estatus_cruce VARCHAR(40) NOT NULL DEFAULT 'PROSPECTO_NUEVO_CREADO',
            datos_faltantes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
            prioridad_reclutamiento VARCHAR(24) NOT NULL DEFAULT 'MEDIA',
            notas_rh TEXT NULL,
            creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
            actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT uq_rh_hist_cosecha_persona UNIQUE (ciclo, cultivo, nombre_normalizado)
        )
        """
    )

    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_rh_hist_cosecha_total
        ON rh_historial_cosechadores_2026 (total_cajas DESC)
        """
    )

    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_rh_hist_cosecha_estatus
        ON rh_historial_cosechadores_2026 (estatus_cruce, es_abandono)
        """
    )

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS prod_historico_cosecha_semanal_2026 (
            id SERIAL PRIMARY KEY,
            ciclo VARCHAR(20) NOT NULL DEFAULT '2025-2026',
            cultivo VARCHAR(20) NOT NULL DEFAULT 'FRAMBUESA',
            etapa VARCHAR(30) NOT NULL,
            semana_iso INTEGER NOT NULL,
            cajas_nacional_6oz NUMERIC(12, 2) NOT NULL DEFAULT 0,
            cajas_exportacion_6oz NUMERIC(12, 2) NOT NULL DEFAULT 0,
            cajas_exportacion_12oz NUMERIC(12, 2) NOT NULL DEFAULT 0,
            total_cajas_real NUMERIC(12, 2) NOT NULL DEFAULT 0,
            cajas_proyectadas NUMERIC(12, 2) NOT NULL DEFAULT 0,
            meta_cajas_jornada_8h NUMERIC(6, 2) NOT NULL DEFAULT 14.00,
            creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT uq_prod_hist_cosecha_sem UNIQUE (ciclo, cultivo, etapa, semana_iso)
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS prod_historico_cosecha_semanal_2026")
    op.execute("DROP TABLE IF EXISTS rh_historial_cosechadores_2026")
