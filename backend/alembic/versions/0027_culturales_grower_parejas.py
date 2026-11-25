"""Labores culturales integrales: Plan Grower -> Reparto Jefatura -> Supervisión Tablet con Parejas, Pausas, Retrabajo y Reprogramación.

Revision ID: 0027_culturales_grower_parejas
Revises: 0026_curvas_prod_real
Create Date: 2026-11-24
"""

from typing import Sequence, Union
from alembic import op

revision: str = "0027_culturales_grower_parejas"
down_revision: Union[str, None] = "0026_curvas_prod_real"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS cult_encargos_grower (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        fecha_programada DATE NOT NULL,
        cultivo_codigo VARCHAR(20) NOT NULL DEFAULT 'FRAMB',
        lote_id INT REFERENCES lotes_produccion(id),
        modulo_codigo VARCHAR(50) NOT NULL,
        lado VARCHAR(20) NOT NULL DEFAULT 'COMPLETO' CHECK (lado IN ('NORTE', 'SUR', 'COMPLETO')),
        labor_codigo VARCHAR(40) NOT NULL,
        labor_nombre VARCHAR(120) NOT NULL,
        unidad_medida VARCHAR(20) NOT NULL DEFAULT 'LINEA',
        meta_unidades NUMERIC(10,2) NOT NULL DEFAULT 40 CHECK (meta_unidades > 0),
        ritmo_esperado_hora NUMERIC(8,2),
        estatus VARCHAR(25) NOT NULL DEFAULT 'PENDIENTE_REPARTO' CHECK (
            estatus IN ('BORRADOR', 'PENDIENTE_REPARTO', 'REPARTIDO', 'EN_CURSO', 'CERRADO', 'CANCELADO')
        ),
        encargo_origen_id UUID REFERENCES cult_encargos_grower(id),
        notas TEXT,
        creado_por_usuario_id UUID REFERENCES usuarios(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS cult_asignaciones_equipo (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        encargo_id UUID REFERENCES cult_encargos_grower(id) ON DELETE SET NULL,
        fecha_jornada DATE NOT NULL,
        cultivo_codigo VARCHAR(20) NOT NULL DEFAULT 'FRAMB',
        lote_id INT REFERENCES lotes_produccion(id),
        modulo_codigo VARCHAR(50) NOT NULL,
        lado VARCHAR(20) NOT NULL DEFAULT 'NORTE' CHECK (lado IN ('NORTE', 'SUR', 'COMPLETO')),
        tramo_texto VARCHAR(80),
        labor_codigo VARCHAR(40) NOT NULL,
        labor_nombre VARCHAR(120) NOT NULL,
        unidad_medida VARCHAR(20) NOT NULL DEFAULT 'LINEA',
        meta_unidades NUMERIC(10,2) NOT NULL DEFAULT 20 CHECK (meta_unidades > 0),
        ritmo_esperado_hora NUMERIC(8,2),
        supervisor_nombre VARCHAR(120),
        es_retrabajo BOOLEAN NOT NULL DEFAULT FALSE,
        estatus VARCHAR(25) NOT NULL DEFAULT 'PROPUESTO' CHECK (
            estatus IN ('PROPUESTO', 'POR_INICIAR', 'EN_CURSO', 'CERRADO')
        ),
        iniciado_en TIMESTAMPTZ,
        cerrado_en TIMESTAMPTZ,
        lineas_originales_hechas NUMERIC(10,2) NOT NULL DEFAULT 0,
        lineas_retrabajo_hechas NUMERIC(10,2) NOT NULL DEFAULT 0,
        notas TEXT,
        creado_por_usuario_id UUID REFERENCES usuarios(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS cult_asignacion_integrantes (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        asignacion_id UUID NOT NULL REFERENCES cult_asignaciones_equipo(id) ON DELETE CASCADE,
        persona_id UUID NOT NULL REFERENCES personas(id),
        relacion_laboral_id UUID REFERENCES relaciones_laborales(id),
        numero_empleado VARCHAR(40) NOT NULL,
        nombre_completo VARCHAR(180) NOT NULL,
        en_pausa BOOLEAN NOT NULL DEFAULT FALSE,
        pausa_motivo VARCHAR(30),
        pausa_desde TIMESTAMPTZ,
        minutos_pausa_total INT NOT NULL DEFAULT 0,
        lineas_atribuidas NUMERIC(10,2) NOT NULL DEFAULT 0,
        retrabajo_atribuido NUMERIC(10,2) NOT NULL DEFAULT 0,
        nip_confirmado BOOLEAN NOT NULL DEFAULT FALSE,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (asignacion_id, persona_id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS cult_capturas_lineas (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        asignacion_id UUID NOT NULL REFERENCES cult_asignaciones_equipo(id) ON DELETE CASCADE,
        numero_linea INT,
        unidades NUMERIC(10,2) NOT NULL DEFAULT 1 CHECK (unidades > 0),
        es_retrabajo BOOLEAN NOT NULL DEFAULT FALSE,
        integrantes_presentes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        notas TEXT,
        registrado_por_usuario_id UUID REFERENCES usuarios(id),
        registrado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS cult_pausas_log (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        asignacion_id UUID NOT NULL REFERENCES cult_asignaciones_equipo(id) ON DELETE CASCADE,
        integrante_id UUID NOT NULL REFERENCES cult_asignacion_integrantes(id) ON DELETE CASCADE,
        persona_id UUID NOT NULL REFERENCES personas(id),
        motivo VARCHAR(30) NOT NULL CHECK (motivo IN ('COMIDA', 'BANO', 'OTRA_LABOR')),
        inicio_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        fin_en TIMESTAMPTZ,
        minutos INT NOT NULL DEFAULT 0,
        notas TEXT
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_cult_encargos_fecha ON cult_encargos_grower (fecha_programada, estatus)",
    "CREATE INDEX IF NOT EXISTS idx_cult_asig_fecha ON cult_asignaciones_equipo (fecha_jornada, estatus)",
    "CREATE INDEX IF NOT EXISTS idx_cult_integ_persona ON cult_asignacion_integrantes (persona_id, asignacion_id)",
]


def upgrade() -> None:
    for stmt in STATEMENTS:
        op.execute(stmt)


def downgrade() -> None:
    for tbl in (
        "cult_pausas_log",
        "cult_capturas_lineas",
        "cult_asignacion_integrantes",
        "cult_asignaciones_equipo",
        "cult_encargos_grower",
    ):
        op.execute(f"DROP TABLE IF EXISTS {tbl} CASCADE")
