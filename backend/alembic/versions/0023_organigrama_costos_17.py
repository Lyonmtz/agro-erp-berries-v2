"""Organigrama con costos en vivo y Estado de Costos de 17 capítulos + sensibilidad por cultivo.

Revision ID: 0023_organigrama_costos_17
Revises: 0022_psicometria_baterias_puesto
Create Date: 2026-11-23
"""

from typing import Sequence, Union
from alembic import op

revision: str = "0023_organigrama_costos_17"
down_revision: Union[str, None] = "0022_psicometria_baterias_puesto"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS rh_organigrama_nodos (
        id SERIAL PRIMARY KEY,
        codigo VARCHAR(40) UNIQUE NOT NULL,
        empresa_clave VARCHAR(20) NOT NULL DEFAULT 'NFA',
        departamento VARCHAR(60) NOT NULL,
        puesto_nombre VARCHAR(140) NOT NULL,
        nivel_jerarquico INT NOT NULL DEFAULT 3 CHECK (nivel_jerarquico BETWEEN 1 AND 5),
        parent_id INT REFERENCES rh_organigrama_nodos(id) ON DELETE SET NULL,
        circuito_pago VARCHAR(30) NOT NULL DEFAULT 'IMSS_MERQRY'
            CHECK (circuito_pago IN ('IMSS_MERQRY', 'ESPECIAL_CONTABILIDAD')),
        plazas_autorizadas INT NOT NULL DEFAULT 1 CHECK (plazas_autorizadas >= 0),
        plazas_ocupadas INT NOT NULL DEFAULT 0 CHECK (plazas_ocupadas >= 0),
        salario_diario_base NUMERIC(10,2) NOT NULL DEFAULT 350.00,
        factor_carga_social NUMERIC(5,3) NOT NULL DEFAULT 1.310,
        capitulo_costo_nomina VARCHAR(40) NOT NULL DEFAULT 'LABORES_CULTURALES'
            CHECK (capitulo_costo_nomina IN ('LABORES_CULTURALES', 'MO_COSECHA', 'PERSONAL_ADMIN')),
        notas TEXT,
        activo BOOLEAN NOT NULL DEFAULT TRUE,
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS fin_costos_ciclo_cabecera (
        id SERIAL PRIMARY KEY,
        codigo_ciclo VARCHAR(40) UNIQUE NOT NULL,
        cultivo_codigo VARCHAR(20) NOT NULL CHECK (cultivo_codigo IN ('FRAMB', 'FRESA', 'ARAND')),
        empresa_clave VARCHAR(20) NOT NULL DEFAULT 'NFA',
        nombre_ciclo VARCHAR(160) NOT NULL,
        fecha_inicio DATE NOT NULL,
        fecha_fin DATE NOT NULL,
        plantas_totales INT NOT NULL DEFAULT 0,
        cajas_exportacion NUMERIC(14,2) NOT NULL DEFAULT 0,
        cajas_nacional NUMERIC(14,2) NOT NULL DEFAULT 0,
        ingresos_exportacion_mxn NUMERIC(16,2) NOT NULL DEFAULT 0,
        ingresos_nacional_neto_mxn NUMERIC(16,2) NOT NULL DEFAULT 0,
        tipo_cambio_usd NUMERIC(8,4) NOT NULL DEFAULT 18.0000,
        factor_imss NUMERIC(5,3) NOT NULL DEFAULT 1.310,
        factor_efectivo NUMERIC(5,3) NOT NULL DEFAULT 1.070,
        apoyo_bio_pct NUMERIC(5,2) NOT NULL DEFAULT 13.00,
        tarifa_comida_mxn NUMERIC(8,2) NOT NULL DEFAULT 55.00,
        tarifa_lunch_mxn NUMERIC(8,2) NOT NULL DEFAULT 40.00,
        tarifa_camara_fria_usd NUMERIC(8,4) NOT NULL DEFAULT 0.7700,
        costo_agua_litro_mxn NUMERIC(8,5) NOT NULL DEFAULT 0.00780,
        notas TEXT,
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS fin_costos_ciclo_capitulos (
        id SERIAL PRIMARY KEY,
        ciclo_id INT NOT NULL REFERENCES fin_costos_ciclo_cabecera(id) ON DELETE CASCADE,
        orden INT NOT NULL CHECK (orden BETWEEN 1 AND 25),
        codigo_capitulo VARCHAR(40) NOT NULL,
        nombre_capitulo VARCHAR(120) NOT NULL,
        fuente_datos VARCHAR(40) NOT NULL DEFAULT 'HIBRIDO_MERQRY_ERP'
            CHECK (fuente_datos IN ('MERQRY_SOLO_LECTURA', 'ERP_EFECTIVO_CAMPO', 'HIBRIDO_MERQRY_ERP', 'MANUAL_PARAMETRO')),
        cuentas_merqry VARCHAR(180),
        monto_merqry_mxn NUMERIC(16,2) NOT NULL DEFAULT 0,
        monto_erp_efectivo_mxn NUMERIC(16,2) NOT NULL DEFAULT 0,
        monto_ajuste_manual_mxn NUMERIC(16,2) NOT NULL DEFAULT 0,
        estatus_mapeo_merqry VARCHAR(30) NOT NULL DEFAULT 'POR_CONFIRMAR_REPORTE'
            CHECK (estatus_mapeo_merqry IN ('MAPEADO', 'POR_CONFIRMAR_REPORTE', 'SOLO_ERP')),
        reporte_merqry_requerido TEXT,
        observaciones TEXT,
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (ciclo_id, codigo_capitulo)
    )
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_fin_costos_cap_ciclo
        ON fin_costos_ciclo_capitulos (ciclo_id, orden)
    """,
]


def upgrade() -> None:
    for stmt in STATEMENTS:
        op.execute(stmt)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS fin_costos_ciclo_capitulos CASCADE")
    op.execute("DROP TABLE IF EXISTS fin_costos_ciclo_cabecera CASCADE")
    op.execute("DROP TABLE IF EXISTS rh_organigrama_nodos CASCADE")
