"""Politicas de aumento salarial, historial de incrementos y expedientes digitales de trabajadores activos.

Revision ID: 0014_politicas_aumentos_rh
Revises: 0013_perfil_completo_rh
Create Date: 2026-11-22
"""

from typing import Sequence, Union
from alembic import op

revision: str = "0014_politicas_aumentos_rh"
down_revision: Union[str, None] = "0013_perfil_completo_rh"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS politicas_aumento_salarial (
        id SERIAL PRIMARY KEY,
        codigo_politica VARCHAR(40) UNIQUE NOT NULL,
        nombre VARCHAR(140) NOT NULL,
        empresa_aplicable VARCHAR(10) NOT NULL DEFAULT 'AMBAS' CHECK (empresa_aplicable IN ('NFA', 'BIO', 'AMBAS')),
        tipo_incremento VARCHAR(30) NOT NULL CHECK (
            tipo_incremento IN ('ANUAL_INFLACION', 'MERITO_DESEMPENO', 'PROMOCION_NIVEL', 'AJUSTE_SALARIO_MINIMO')
        ),
        porcentaje_min_pct NUMERIC(5,2) NOT NULL DEFAULT 0.00 CHECK (porcentaje_min_pct >= 0),
        porcentaje_max_pct NUMERIC(5,2) NOT NULL CHECK (porcentaje_max_pct >= porcentaje_min_pct),
        antiguedad_minima_meses INT NOT NULL DEFAULT 0 CHECK (antiguedad_minima_meses >= 0),
        requiere_aprobacion_direccion BOOLEAN NOT NULL DEFAULT TRUE,
        criterios TEXT NOT NULL,
        activo BOOLEAN NOT NULL DEFAULT TRUE,
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS historial_incrementos_salariales (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        relacion_laboral_id UUID NOT NULL REFERENCES relaciones_laborales(id) ON DELETE CASCADE,
        politica_id INT NOT NULL REFERENCES politicas_aumento_salarial(id),
        salario_diario_anterior NUMERIC(10,2) NOT NULL CHECK (salario_diario_anterior > 0),
        porcentaje_aplicado NUMERIC(5,2) NOT NULL CHECK (porcentaje_aplicado > 0),
        salario_diario_nuevo NUMERIC(10,2) NOT NULL CHECK (salario_diario_nuevo >= salario_diario_anterior),
        diferencia_diaria NUMERIC(10,2) NOT NULL,
        impacto_mensual_estimado NUMERIC(12,2) NOT NULL,
        fecha_efectiva DATE NOT NULL DEFAULT CURRENT_DATE,
        motivo TEXT NOT NULL,
        estatus VARCHAR(20) NOT NULL DEFAULT 'APROBADO' CHECK (estatus IN ('PROPUESTO', 'APROBADO', 'APLICADO', 'RECHAZADO')),
        registrado_por_usuario_id UUID REFERENCES usuarios(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    "CREATE INDEX IF NOT EXISTS ix_incrementos_relacion ON historial_incrementos_salariales (relacion_laboral_id, fecha_efectiva DESC)",
    """
    CREATE TABLE IF NOT EXISTS expedientes_trabajadores_docs (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        relacion_laboral_id UUID NOT NULL REFERENCES relaciones_laborales(id) ON DELETE CASCADE,
        tipo_documento VARCHAR(40) NOT NULL CHECK (
            tipo_documento IN (
                'INE', 'CURP', 'CSF_RFC', 'NSS_IMSS', 'COMPROBANTE_DOMICILIO',
                'ACTA_NACIMIENTO', 'CERTIFICADO_MEDICO', 'CONTRATO_FIRMADO',
                'INDUCCION_PRIMUSGFS', 'BENEFICIARIOS_ART501'
            )
        ),
        estatus VARCHAR(15) NOT NULL DEFAULT 'PENDIENTE' CHECK (
            estatus IN ('PENDIENTE', 'RECIBIDO', 'VALIDADO', 'NO_APLICA')
        ),
        observaciones TEXT,
        actualizado_por_usuario_id UUID REFERENCES usuarios(id),
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (relacion_laboral_id, tipo_documento)
    )
    """,
    """
    INSERT INTO politicas_aumento_salarial (
        codigo_politica, nombre, empresa_aplicable, tipo_incremento,
        porcentaje_min_pct, porcentaje_max_pct, antiguedad_minima_meses,
        requiere_aprobacion_direccion, criterios
    ) VALUES
        ('POL-SALARIO-MIN', 'Ajuste Anual por Salario Mínimo / Inflación', 'AMBAS', 'AJUSTE_SALARIO_MINIMO',
         4.00, 12.00, 0, FALSE, 'Aplica cada enero conforme a publicación CONASAMI e INPC para mantener cumplimiento LFT.'),
        ('POL-MERITO-PROD', 'Incremento por Mérito y Productividad en Campo', 'AMBAS', 'MERITO_DESEMPENO',
         3.00, 8.00, 6, TRUE, 'Requiere evaluación de desempeño >= 85%, cero faltas graves de inocuidad PrimusGFS y asistencia >= 95%.'),
        ('POL-PROMOCION', 'Promoción de Nivel / Puesto (Supervisor o Técnico)', 'AMBAS', 'PROMOCION_NIVEL',
         8.00, 20.00, 3, TRUE, 'Aplica al aprobar batería técnica del nuevo puesto (P1-A3) y validación de Dirección General.'),
        ('POL-RETENCION-TEC', 'Retención de Talento Técnico Especializado (Priva / Inocuidad)', 'AMBAS', 'MERITO_DESEMPENO',
         5.00, 15.00, 12, TRUE, 'Puestos clave de fertirrigación Priva, sanidad vegetal o coordinación PrimusGFS.')
    ON CONFLICT (codigo_politica) DO NOTHING
    """,
]


def upgrade() -> None:
    bind = op.get_bind()
    for stmt in STATEMENTS:
        bind.exec_driver_sql(stmt)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS expedientes_trabajadores_docs")
    op.execute("DROP TABLE IF EXISTS historial_incrementos_salariales")
    op.execute("DROP TABLE IF EXISTS politicas_aumento_salarial")
