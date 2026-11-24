"""Exámenes psicométricos libres y configuración de baterías por puesto.

Revision ID: 0022_psicometria_baterias_puesto
Revises: 0021_rh_integral_12_puntos
Create Date: 2026-11-23
"""

from typing import Sequence, Union
from alembic import op

revision: str = "0022_psicometria_baterias_puesto"
down_revision: Union[str, None] = "0021_rh_integral_12_puntos"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS rh_examenes_psicometricos (
        id SERIAL PRIMARY KEY,
        codigo VARCHAR(40) UNIQUE NOT NULL,
        nombre VARCHAR(160) NOT NULL,
        categoria VARCHAR(40) NOT NULL,
        licencia_nota TEXT,
        descripcion TEXT,
        duracion_minutos INT NOT NULL DEFAULT 10,
        puntaje_minimo_aprobatorio NUMERIC(5,2) NOT NULL DEFAULT 70.00,
        reactivos_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        activo BOOLEAN NOT NULL DEFAULT TRUE,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS rh_puesto_baterias_config (
        id SERIAL PRIMARY KEY,
        puesto_id INT NOT NULL REFERENCES puestos_perfiles(id) ON DELETE CASCADE,
        examen_id INT NOT NULL REFERENCES rh_examenes_psicometricos(id) ON DELETE CASCADE,
        obligatorio BOOLEAN NOT NULL DEFAULT TRUE,
        puntaje_minimo_override NUMERIC(5,2),
        activo BOOLEAN NOT NULL DEFAULT TRUE,
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (puesto_id, examen_id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS rh_aplicaciones_psicometricas (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        solicitud_id UUID NOT NULL REFERENCES solicitudes_empleo(id) ON DELETE CASCADE,
        relacion_laboral_id UUID REFERENCES relaciones_laborales(id) ON DELETE SET NULL,
        examen_id INT NOT NULL REFERENCES rh_examenes_psicometricos(id) ON DELETE CASCADE,
        respuestas_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        puntaje_total NUMERIC(6,2) NOT NULL DEFAULT 0,
        puntaje_maximo NUMERIC(6,2) NOT NULL DEFAULT 100,
        porcentaje NUMERIC(5,2) NOT NULL DEFAULT 0,
        dimensiones_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        resultado VARCHAR(30) NOT NULL DEFAULT 'PENDIENTE'
            CHECK (resultado IN ('APTO', 'APTO_CON_OBSERVACIONES', 'NO_APTO', 'PENDIENTE')),
        interpretacion_automatica TEXT,
        aplicado_por_usuario_id UUID REFERENCES usuarios(id),
        aplicado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_rh_aplic_psico_solicitud
        ON rh_aplicaciones_psicometricas (solicitud_id, aplicado_en DESC)
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_rh_aplic_psico_relacion
        ON rh_aplicaciones_psicometricas (relacion_laboral_id)
    """,
]


def upgrade() -> None:
    for stmt in STATEMENTS:
        op.execute(stmt)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS rh_aplicaciones_psicometricas CASCADE")
    op.execute("DROP TABLE IF EXISTS rh_puesto_baterias_config CASCADE")
    op.execute("DROP TABLE IF EXISTS rh_examenes_psicometricos CASCADE")
