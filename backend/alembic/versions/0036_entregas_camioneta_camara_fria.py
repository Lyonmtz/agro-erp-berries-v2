"""Entregas de fruta a camionetas, recepcion en camara fria e inventario vivo de almacen frio.

Revision ID: 0036_entregas_camioneta_frio
Revises: 0035_cosecha_2027_antifraude
Create Date: 2026-12-24 00:45:00.000000
"""

from alembic import op

revision = "0036_entregas_camioneta_frio"
down_revision = "0035_cosecha_2027_antifraude"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE SEQUENCE IF NOT EXISTS seq_viaje_camioneta_folio START WITH 1 INCREMENT BY 1")

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS entregas_fruta_camioneta (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            folio_viaje VARCHAR(40) NOT NULL UNIQUE,
            fecha DATE NOT NULL DEFAULT CURRENT_DATE,
            empresa_id INT REFERENCES empresas(id),
            lote_id INT REFERENCES lotes_produccion(id),
            lote_codigo VARCHAR(40),
            cultivo_codigo VARCHAR(20) NOT NULL
                CHECK (cultivo_codigo IN ('FRAMB', 'FRESA', 'ARAND')),
            camioneta VARCHAR(80) NOT NULL,
            chofer_nombre VARCHAR(120) NOT NULL,
            entregado_por_nombre VARCHAR(120) NOT NULL,
            entregado_por_usuario_id UUID,
            entregado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            cajas_exp_enviadas NUMERIC(10, 2) NOT NULL DEFAULT 0,
            cajas_nac_enviadas NUMERIC(10, 2) NOT NULL DEFAULT 0,
            cajas_merma_enviadas NUMERIC(10, 2) NOT NULL DEFAULT 0,
            cubetas_enviadas NUMERIC(10, 2) NOT NULL DEFAULT 0,
            estatus VARCHAR(30) NOT NULL DEFAULT 'EN_TRANSITO'
                CHECK (estatus IN ('EN_TRANSITO', 'RECIBIDO', 'RECIBIDO_CON_DIFERENCIA', 'CANCELADO')),
            recibido_por_nombre VARCHAR(120),
            recibido_por_usuario_id UUID,
            recibido_en TIMESTAMPTZ,
            cajas_exp_recibidas NUMERIC(10, 2),
            cajas_nac_recibidas NUMERIC(10, 2),
            cajas_merma_recibidas NUMERIC(10, 2),
            cubetas_recibidas NUMERIC(10, 2),
            temp_llegada_c NUMERIC(5, 2),
            observaciones_entrega TEXT,
            observaciones_recepcion TEXT
        )
        """
    )

    op.execute(
        """
        CREATE INDEX IF NOT EXISTS idx_entregas_camioneta_fecha_est
            ON entregas_fruta_camioneta (fecha DESC, estatus)
        """
    )

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS camara_fria_movimientos (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            fecha DATE NOT NULL DEFAULT CURRENT_DATE,
            tipo_movimiento VARCHAR(30) NOT NULL
                CHECK (tipo_movimiento IN (
                    'ENTRADA_CAMIONETA',
                    'SALIDA_EMBARQUE',
                    'SALIDA_VENTA_LOCAL',
                    'MERMA_CAMARA',
                    'AJUSTE_INVENTARIO'
                )),
            cultivo_codigo VARCHAR(20) NOT NULL
                CHECK (cultivo_codigo IN ('FRAMB', 'FRESA', 'ARAND')),
            calidad VARCHAR(20) NOT NULL
                CHECK (calidad IN ('EXPORTACION', 'NACIONAL', 'MERMA', 'CUBETAS')),
            cantidad NUMERIC(10, 2) NOT NULL,
            referencia_folio VARCHAR(60),
            entrega_id UUID REFERENCES entregas_fruta_camioneta(id),
            destino_o_cliente VARCHAR(140),
            chofer_o_unidad VARCHAR(140),
            registrado_por_usuario_id UUID,
            registrado_por_nombre VARCHAR(120),
            observaciones TEXT,
            creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    )

    op.execute(
        """
        CREATE INDEX IF NOT EXISTS idx_camara_fria_mov_cultivo_calidad
            ON camara_fria_movimientos (cultivo_codigo, calidad, fecha DESC)
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS camara_fria_movimientos")
    op.execute("DROP TABLE IF EXISTS entregas_fruta_camioneta")
    op.execute("DROP SEQUENCE IF EXISTS seq_viaje_camioneta_folio")
