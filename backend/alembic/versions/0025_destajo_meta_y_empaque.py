"""Tarifas de destajo con meta L-S y vigencia por semanas/ciclo + recetas de empaque ligadas a facturación/envíos.

Revision ID: 0025_destajo_meta_y_empaque
Revises: 0024_costos_semanales_fact
Create Date: 2026-11-23
"""

from typing import Sequence, Union
from alembic import op

revision: str = "0025_destajo_meta_y_empaque"
down_revision: Union[str, None] = "0024_costos_semanales_fact"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


STATEMENTS = [
    """
    ALTER TABLE prenomina_reglas_semanales
        ADD COLUMN IF NOT EXISTS cultivo_codigo VARCHAR(20) NOT NULL DEFAULT 'TODOS',
        ADD COLUMN IF NOT EXISTS vigente_desde DATE,
        ADD COLUMN IF NOT EXISTS vigente_hasta DATE,
        ADD COLUMN IF NOT EXISTS semana_inicio INT,
        ADD COLUMN IF NOT EXISTS semana_fin INT,
        ADD COLUMN IF NOT EXISTS meta_cajas_ls NUMERIC(10,2) NOT NULL DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS tarifa_caja_ls_meta NUMERIC(10,2) NOT NULL DEFAULT 30.00,
        ADD COLUMN IF NOT EXISTS meta_aplica_todo BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS notas TEXT
    """,
    """
    ALTER TABLE fin_facturacion_cajas_cobranza
        ADD COLUMN IF NOT EXISTS presentacion_empaque VARCHAR(30) NOT NULL DEFAULT 'EXP_12OZ',
        ADD COLUMN IF NOT EXISTS costo_empaque_generado_mxn NUMERIC(16,2) NOT NULL DEFAULT 0.00
    """,
    """
    CREATE TABLE IF NOT EXISTS fin_recetas_empaque_presentacion (
        id SERIAL PRIMARY KEY,
        codigo VARCHAR(30) UNIQUE NOT NULL,
        nombre VARCHAR(140) NOT NULL,
        canal VARCHAR(20) NOT NULL CHECK (canal IN ('EXPORTACION', 'NACIONAL')),
        cajas_por_pallet INT NOT NULL DEFAULT 240,
        clams_por_caja INT NOT NULL DEFAULT 12,
        costo_caja_mxn NUMERIC(12,4) NOT NULL,
        desglose_notas TEXT,
        activo BOOLEAN NOT NULL DEFAULT TRUE,
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    INSERT INTO fin_recetas_empaque_presentacion (
        codigo, nombre, canal, cajas_por_pallet, clams_por_caja, costo_caja_mxn, desglose_notas
    ) VALUES
        ('EXP_6OZ', 'Exportación 12×6 oz (Caja + Tarima + 12 Clams + Fleje/PTI)', 'EXPORTACION', 240, 12, 27.4370,
         'Caja $7.955 + Tarima $0.967 + 12 Clams 6oz $18.026 + Interlok/Fleje/Esquinero/Sellos/PTI $0.489 (TC 18.5).'),
        ('EXP_12OZ', 'Exportación 6×12 oz (Caja + Tarima + 6 Clams + Label 2x2 + PTI)', 'EXPORTACION', 240, 6, 30.1972,
         'Caja $7.955 + Tarima $0.967 + 6 Clams 12oz $20.324 + Label $0.463 + Interlok/Fleje/Esquinero/Sellos/PTI $0.489.'),
        ('NAC_6OZ', 'Mercado Nacional 12×6 oz (Caja + 12 Clams s/etiq + 12 Etiquetas)', 'NACIONAL', 240, 12, 33.4644,
         'Caja $7.77 + 12 Clams 6oz $16.6944 + 12 Etiquetas $9.00.')
    ON CONFLICT (codigo) DO NOTHING
    """,
]


def upgrade() -> None:
    for stmt in STATEMENTS:
        op.execute(stmt)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS fin_recetas_empaque_presentacion CASCADE")
