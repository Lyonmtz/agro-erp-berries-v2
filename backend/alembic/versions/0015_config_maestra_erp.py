"""Configuracion maestra ERP: parametros de horarios RH, expedientes, costos operativos y Merqry.

Revision ID: 0015_config_maestra_erp
Revises: 0014_politicas_aumentos_rh
Create Date: 2026-11-22
"""

from typing import Sequence, Union
from alembic import op

revision: str = "0015_config_maestra_erp"
down_revision: Union[str, None] = "0014_politicas_aumentos_rh"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS config_parametros_generales (
        id SERIAL PRIMARY KEY,
        clave VARCHAR(60) UNIQUE NOT NULL,
        categoria VARCHAR(30) NOT NULL CHECK (
            categoria IN ('RH_HORARIOS', 'RH_EXPEDIENTES', 'COSTOS_OPERATIVOS', 'MERQRY_SYNC', 'CALIDAD_PRIMUSGFS')
        ),
        nombre VARCHAR(140) NOT NULL,
        valor TEXT NOT NULL,
        unidad_o_tipo VARCHAR(30) NOT NULL DEFAULT 'TEXTO',
        descripcion TEXT,
        actualizado_por_usuario_id UUID REFERENCES usuarios(id),
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    INSERT INTO config_parametros_generales (clave, categoria, nombre, valor, unidad_o_tipo, descripcion) VALUES
        ('RH_HORARIO_STAFF_CULTURALES', 'RH_HORARIOS', 'Horario Staff y Labores Culturales', 'Lunes a Sábado 07:00–15:30 (30 min alimentos, descanso Domingo)', 'HORARIO', 'Jornada estándar conforme a Arts. 59 y 69 LFT y Condiciones NFA/BIO.'),
        ('RH_HORARIO_COSECHA', 'RH_HORARIOS', 'Horario Temporada de Cosecha', 'Lunes a Domingo 06:30 hasta término de corte (1 día descanso rolado)', 'HORARIO', 'Aplicable a cortadores, boteros, seleccionadores y cuarto frío.'),
        ('RH_DIAS_PAGO_NOMINA', 'RH_HORARIOS', 'Días y Horarios de Pago Semanal', 'Culturales L-V: Sábado | Sábado: Lunes | Destajo L-D: Lunes 14:30 hrs', 'TEXTO', 'Calendario oficial de dispersión de nómina semanal.'),
        ('RH_EDAD_MINIMA_INGRESO', 'RH_EXPEDIENTES', 'Edad Mínima de Contratación', '18', 'ANIOS', 'Edad mínima obligatoria verificada contra CURP oficial (18 caracteres).'),
        ('RH_DOCS_OBLIGATORIOS_IMSS', 'RH_EXPEDIENTES', 'Documentos Obligatorios Circuito IMSS', 'INE, CURP, CSF_RFC, NSS_IMSS, COMPROBANTE_DOMICILIO, ACTA_NACIMIENTO, CERTIFICADO_MEDICO', 'LISTA', 'Expediente completo requerido para alta en IMSS / Merqry.'),
        ('RH_DOCS_OBLIGATORIOS_ESPECIAL', 'RH_EXPEDIENTES', 'Documentos Obligatorios Circuito Especial', 'INE, CURP, COMPROBANTE_DOMICILIO, CERTIFICADO_MEDICO, CARTA_COMPROMISO', 'LISTA', 'Expediente base para esquema especial / pago en efectivo (aislado de Merqry).'),
        ('COSTO_MINIMO_SEMANAL_DESTAJO', 'COSTOS_OPERATIVOS', 'Mínimo Semanal Garantizado Cosecha', '2350.00', 'MXN', 'Garantía semanal L-S vigente en motor de prenómina Fase 3B.'),
        ('COSTO_PREENFRIO_CAJA_MXN', 'COSTOS_OPERATIVOS', 'Costo Referencia Preenfrío por Caja', '8.50', 'MXN', 'Tarifa base de preenfrío facturado aparte (editable por contrato).'),
        ('COSTO_RETENCION_CONSIGNADO_MXN', 'COSTOS_OPERATIVOS', 'Retención Material Consignado por Caja', '1.00', 'MXN', 'Retención estándar Hortifrut conciliable al cierre de temporada.'),
        ('MERQRY_POLITICA_IMPORTACION', 'MERQRY_SYNC', 'Política de Integración Merqry', 'SOLO_LECTURA_ESTRICTA (Staging + Export CSV; escritura apagada por seguridad)', 'TEXTO', 'Nunca mezcla circuito ESPECIAL_CONTABILIDAD con Merqry.')
    ON CONFLICT (clave) DO NOTHING
    """,
]


def upgrade() -> None:
    bind = op.get_bind()
    for stmt in STATEMENTS:
        bind.exec_driver_sql(stmt)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS config_parametros_generales")
