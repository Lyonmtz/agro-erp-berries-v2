"""Control semanal de costos en tiempo real, importador Merqry y facturación/pagos en cajas.

Revision ID: 0024_costos_semanales_fact
Revises: 0023_organigrama_costos_17
Create Date: 2026-11-23
"""

from typing import Sequence, Union
from alembic import op

revision: str = "0024_costos_semanales_fact"
down_revision: Union[str, None] = "0023_organigrama_costos_17"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS fin_costos_movimientos_semanales (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        ciclo_id INT NOT NULL REFERENCES fin_costos_ciclo_cabecera(id) ON DELETE CASCADE,
        anio INT NOT NULL CHECK (anio BETWEEN 2020 AND 2040),
        semana_num INT NOT NULL CHECK (semana_num BETWEEN 1 AND 53),
        codigo_capitulo VARCHAR(40) NOT NULL,
        fuente VARCHAR(30) NOT NULL DEFAULT 'CAPTURA_MANUAL'
            CHECK (fuente IN ('MERQRY_IMPORT', 'ERP_EFECTIVO', 'CAMPO_ERP', 'CAPTURA_MANUAL')),
        modulo_clave VARCHAR(40),
        concepto VARCHAR(200) NOT NULL,
        cuenta_merqry VARCHAR(60),
        referencia_poliza VARCHAR(80),
        cantidad NUMERIC(14,3) NOT NULL DEFAULT 1,
        unidad VARCHAR(30) NOT NULL DEFAULT 'PZA',
        precio_unitario_mxn NUMERIC(14,4) NOT NULL DEFAULT 0,
        monto_mxn NUMERIC(16,2) NOT NULL DEFAULT 0,
        observaciones TEXT,
        registrado_por_usuario_id UUID REFERENCES usuarios(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_fin_costos_mov_sem_ciclo
        ON fin_costos_movimientos_semanales (ciclo_id, anio, semana_num, codigo_capitulo)
    """,
    """
    CREATE TABLE IF NOT EXISTS fin_facturacion_cajas_cobranza (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        ciclo_id INT NOT NULL REFERENCES fin_costos_ciclo_cabecera(id) ON DELETE CASCADE,
        anio INT NOT NULL CHECK (anio BETWEEN 2020 AND 2040),
        semana_num INT NOT NULL CHECK (semana_num BETWEEN 1 AND 53),
        canal VARCHAR(20) NOT NULL CHECK (canal IN ('EXPORTACION', 'NACIONAL')),
        cliente VARCHAR(140) NOT NULL,
        folio_factura VARCHAR(60) NOT NULL,
        fecha_emision DATE NOT NULL DEFAULT CURRENT_DATE,
        cajas_facturadas NUMERIC(14,2) NOT NULL DEFAULT 0,
        precio_unitario_origen NUMERIC(12,4) NOT NULL DEFAULT 0,
        moneda VARCHAR(10) NOT NULL DEFAULT 'USD' CHECK (moneda IN ('USD', 'MXN')),
        tipo_cambio NUMERIC(8,4) NOT NULL DEFAULT 18.0000,
        importe_bruto_mxn NUMERIC(16,2) NOT NULL DEFAULT 0,
        comision_descuento_mxn NUMERIC(16,2) NOT NULL DEFAULT 0,
        importe_neto_mxn NUMERIC(16,2) NOT NULL DEFAULT 0,
        monto_pagado_mxn NUMERIC(16,2) NOT NULL DEFAULT 0,
        fecha_ultimo_pago DATE,
        estatus_pago VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE'
            CHECK (estatus_pago IN ('PENDIENTE', 'PARCIAL', 'PAGADA')),
        referencia_pago VARCHAR(100),
        cuenta_merqry VARCHAR(60),
        observaciones TEXT,
        registrado_por_usuario_id UUID REFERENCES usuarios(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (ciclo_id, folio_factura)
    )
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_fin_fact_cajas_ciclo
        ON fin_facturacion_cajas_cobranza (ciclo_id, anio, semana_num)
    """,
]


def upgrade() -> None:
    for stmt in STATEMENTS:
        op.execute(stmt)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS fin_facturacion_cajas_cobranza CASCADE")
    op.execute("DROP TABLE IF EXISTS fin_costos_movimientos_semanales CASCADE")
