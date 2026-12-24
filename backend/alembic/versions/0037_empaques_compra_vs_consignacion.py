"""Empaques multi-comercializadora (Compra Propia vs Consignacion) y kardex de bodega de empaque.

Revision ID: 0037_empaques_compra_consig
Revises: 0036_entregas_camioneta_frio
Create Date: 2026-12-24 00:55:00.000000
"""

from alembic import op

revision = "0037_empaques_compra_consig"
down_revision = "0036_entregas_camioneta_frio"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS empaques_catalogo_comercializadoras (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            codigo VARCHAR(40) NOT NULL UNIQUE,
            comercializadora VARCHAR(120) NOT NULL,
            cultivo_codigo VARCHAR(20) NOT NULL
                CHECK (cultivo_codigo IN ('FRAMB', 'FRESA', 'ARAND')),
            modalidad VARCHAR(20) NOT NULL
                CHECK (modalidad IN ('COMPRA_PROPIA', 'CONSIGNACION')),
            tipo_destino VARCHAR(20) NOT NULL DEFAULT 'EXPORTACION'
                CHECK (tipo_destino IN ('EXPORTACION', 'NACIONAL')),
            nombre_empaque VARCHAR(140) NOT NULL,
            clams_por_caja INT NOT NULL DEFAULT 12,
            cajas_por_tarima INT NOT NULL DEFAULT 240,
            costo_unitario_caja_mxn NUMERIC(10, 2) NOT NULL DEFAULT 0,
            stock_minimo_cajas INT NOT NULL DEFAULT 500,
            activo BOOLEAN NOT NULL DEFAULT TRUE,
            creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    )

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS empaques_movimientos_bodega (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            empaque_id UUID NOT NULL REFERENCES empaques_catalogo_comercializadoras(id),
            fecha DATE NOT NULL DEFAULT CURRENT_DATE,
            tipo_movimiento VARCHAR(30) NOT NULL
                CHECK (tipo_movimiento IN (
                    'COMPRA_INGRESO',
                    'CONSIGNACION_RECIBIDA',
                    'USO_EMPAQUE',
                    'MERMA_DANO',
                    'DEVOLUCION_CONSIGNACION',
                    'AJUSTE'
                )),
            cajas_carton INT NOT NULL DEFAULT 0,
            clamshells INT NOT NULL DEFAULT 0,
            tarimas INT NOT NULL DEFAULT 0,
            referencia_folio VARCHAR(60),
            registrado_por_usuario_id UUID,
            registrado_por_nombre VARCHAR(120),
            observaciones TEXT,
            creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    )

    op.execute(
        """
        CREATE INDEX IF NOT EXISTS idx_empaques_mov_empaque_fecha
            ON empaques_movimientos_bodega (empaque_id, fecha DESC)
        """
    )

    op.execute(
        """
        ALTER TABLE camara_fria_movimientos
            ADD COLUMN IF NOT EXISTS empaque_id UUID REFERENCES empaques_catalogo_comercializadoras(id)
        """
    )

    op.execute(
        """
        INSERT INTO empaques_catalogo_comercializadoras (
            codigo, comercializadora, cultivo_codigo, modalidad, tipo_destino,
            nombre_empaque, clams_por_caja, cajas_por_tarima, costo_unitario_caja_mxn, stock_minimo_cajas
        ) VALUES
            ('EMP-NAC-FRAMB', 'Mercado Nacional', 'FRAMB', 'COMPRA_PROPIA', 'NACIONAL',
             'Empaque Nacional Frambuesa (12x6 oz)', 12, 240, 22.00, 400),
            ('EMP-NAC-FRESA', 'Mercado Nacional', 'FRESA', 'COMPRA_PROPIA', 'NACIONAL',
             'Empaque Nacional Fresa (8x1 lb)', 8, 120, 26.00, 300),
            ('EMP-NAC-ARAND', 'Mercado Nacional', 'ARAND', 'COMPRA_PROPIA', 'NACIONAL',
             'Empaque Nacional Arándano (12x6 oz)', 12, 240, 22.00, 300),
            ('EMP-MPL-FRAMB', 'Mastronardi Produce Limited', 'FRAMB', 'COMPRA_PROPIA', 'EXPORTACION',
             'Caja Exportación Mastronardi 12x6 oz', 12, 240, 28.50, 800),
            ('EMP-HF-ARAND', 'Hortifrut', 'ARAND', 'CONSIGNACION', 'EXPORTACION',
             'Caja Exportación Hortifrut 12x6 oz (Consignación)', 12, 240, 0.00, 600),
            ('EMP-CF-FRAMB', 'Crystal Farms', 'FRAMB', 'CONSIGNACION', 'EXPORTACION',
             'Caja Exportación Crystal Farms 12x6 oz (Consignación)', 12, 240, 0.00, 600)
        ON CONFLICT (codigo) DO NOTHING
        """
    )


def downgrade() -> None:
    op.execute("ALTER TABLE camara_fria_movimientos DROP COLUMN IF EXISTS empaque_id")
    op.execute("DROP TABLE IF EXISTS empaques_movimientos_bodega")
    op.execute("DROP TABLE IF EXISTS empaques_catalogo_comercializadoras")
