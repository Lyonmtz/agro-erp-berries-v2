"""Planograma visual del rancho multi-cultivo y multi-estructura (Invernadero, Macrotunel, Malla Sombra, Campo Abierto).

Revision ID: 0040_planograma_multicultivo
Revises: 0039_planeacion_cosecha_cultivos
Create Date: 2026-12-26 15:20:00.000000
"""

from alembic import op
import sqlalchemy as sa

revision = "0040_planograma_multicultivo"
down_revision = "0039_planeacion_cosecha_cultivos"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1. Quitar restriccion cerrada de 3 cultivos para permitir cualquier cultivo (Tomate, Zarzamora, etc.)
    op.execute(
        "ALTER TABLE planeacion_cosecha_config DROP CONSTRAINT IF EXISTS planeacion_cosecha_config_cultivo_clave_check"
    )
    op.execute(
        "ALTER TABLE planeacion_cosecha_curva_modulos DROP CONSTRAINT IF EXISTS planeacion_cosecha_curva_modulos_cultivo_clave_check"
    )
    op.execute(
        "ALTER TABLE planeacion_cosecha_overrides DROP CONSTRAINT IF EXISTS planeacion_cosecha_overrides_cultivo_clave_check"
    )

    # 2. Agregar color, unidad y bandera activo a planeacion_cosecha_config
    op.execute(
        "ALTER TABLE planeacion_cosecha_config ADD COLUMN IF NOT EXISTS color_hex VARCHAR(16) NOT NULL DEFAULT '#059669'"
    )
    op.execute(
        "ALTER TABLE planeacion_cosecha_config ADD COLUMN IF NOT EXISTS unidad_cosecha VARCHAR(24) NOT NULL DEFAULT 'Cajas'"
    )
    op.execute(
        "ALTER TABLE planeacion_cosecha_config ADD COLUMN IF NOT EXISTS activo BOOLEAN NOT NULL DEFAULT TRUE"
    )

    op.execute(
        "UPDATE planeacion_cosecha_config SET color_hex = '#be185d', unidad_cosecha = 'Cajas' WHERE cultivo_clave = 'FRAMB'"
    )
    op.execute(
        "UPDATE planeacion_cosecha_config SET color_hex = '#1d4ed8', unidad_cosecha = 'Cajas' WHERE cultivo_clave = 'ARAND'"
    )
    op.execute(
        "UPDATE planeacion_cosecha_config SET color_hex = '#dc2626', unidad_cosecha = 'Cajas' WHERE cultivo_clave = 'FRESA'"
    )

    # 3. Configuracion del Rancho / Sitio por ciclo (multi-rancho + tope Villas editable)
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS planograma_ranchos_ciclos (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            rancho_clave VARCHAR(32) NOT NULL DEFAULT 'RANCHO_PRINCIPAL',
            rancho_nombre VARCHAR(100) NOT NULL DEFAULT 'Rancho Principal (Tuxcueca)',
            ciclo_clave VARCHAR(24) NOT NULL DEFAULT '2026-2027',
            villas_capacidad_max INTEGER NOT NULL DEFAULT 160,
            notas TEXT,
            actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (rancho_clave, ciclo_clave)
        )
        """
    )
    op.execute(
        """
        INSERT INTO planograma_ranchos_ciclos (rancho_clave, rancho_nombre, ciclo_clave, villas_capacidad_max)
        VALUES ('RANCHO_PRINCIPAL', 'Rancho Principal (Tuxcueca)', '2026-2027', 160)
        ON CONFLICT (rancho_clave, ciclo_clave) DO NOTHING
        """
    )

    # 4. Planograma visual de bloques/modulos/macrotuneles del rancho por ciclo
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS planograma_bloques_rancho (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            rancho_clave VARCHAR(32) NOT NULL DEFAULT 'RANCHO_PRINCIPAL',
            ciclo_clave VARCHAR(24) NOT NULL DEFAULT '2026-2027',
            modulo_etiqueta VARCHAR(50) NOT NULL,
            tipo_estructura VARCHAR(24) NOT NULL DEFAULT 'INVERNADERO'
                CHECK (tipo_estructura IN ('INVERNADERO', 'MACROTUNEL', 'MALLA_SOMBRA', 'CAMPO_ABIERTO')),
            cultivo_clave VARCHAR(24) NOT NULL,
            variedad VARCHAR(60),
            superficie_ha NUMERIC(8,2) NOT NULL DEFAULT 1.0,
            estatus VARCHAR(20) NOT NULL DEFAULT 'ACTIVO'
                CHECK (estatus IN ('ACTIVO', 'PREPARACION', 'DESCANSO')),
            orden_visual INTEGER NOT NULL DEFAULT 100,
            notas TEXT,
            actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (rancho_clave, ciclo_clave, modulo_etiqueta, cultivo_clave)
        )
        """
    )
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_planograma_bloques_ciclo
            ON planograma_bloques_rancho (rancho_clave, ciclo_clave, tipo_estructura, orden_visual)
        """
    )

    # 5. Sembrar automaticamente en el Planograma todos los modulos que ya existen en la curva 2026-2027
    conn = op.get_bind()
    existing_mods = conn.execute(
        sa.text(
            """
            SELECT DISTINCT ciclo_clave, cultivo_clave, modulo_etiqueta
            FROM planeacion_cosecha_curva_modulos
            ORDER BY cultivo_clave, modulo_etiqueta
            """
        )
    ).fetchall()
    for idx, row in enumerate(existing_mods, start=1):
        conn.execute(
            sa.text(
                """
                INSERT INTO planograma_bloques_rancho (
                    rancho_clave, ciclo_clave, modulo_etiqueta, tipo_estructura,
                    cultivo_clave, variedad, superficie_ha, estatus, orden_visual
                ) VALUES (
                    'RANCHO_PRINCIPAL', :ciclo, :mod, 'INVERNADERO',
                    :ck, NULL, 1.0, 'ACTIVO', :ord
                )
                ON CONFLICT (rancho_clave, ciclo_clave, modulo_etiqueta, cultivo_clave) DO NOTHING
                """
            ),
            {"ciclo": row[0], "mod": row[2], "ck": row[1], "ord": idx * 10},
        )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS planograma_bloques_rancho")
    op.execute("DROP TABLE IF EXISTS planograma_ranchos_ciclos")
