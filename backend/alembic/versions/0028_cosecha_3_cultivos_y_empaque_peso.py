"""Cosecha diferenciada 3 cultivos (Frambuesa/Fresa/Arándano), Rotación Arándano y Pesaje Clams 2.140 kg netos.

Revision ID: 0028_cosecha_3cultivos_peso
Revises: 0027_culturales_grower_parejas
Create Date: 2026-11-29
"""

from alembic import op

revision = "0028_cosecha_3cultivos_peso"
down_revision = "0027_culturales_grower_parejas"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1) Ampliar campo_capturas_cosecha de forma 100% retrocompatible para 3 cultivos:
    #    - FRAMB: cajas + clams_sueltos
    #    - FRESA: clams por cosechador (unidad_campo = 'CLAM')
    #    - ARAND: cubetas por persona/sección (unidad_campo = 'CUBETA') + lado_modulo (NORTE/SUR)
    op.execute(
        """
        ALTER TABLE campo_capturas_cosecha
            ADD COLUMN IF NOT EXISTS unidad_campo VARCHAR(20) NOT NULL DEFAULT 'CAJA',
            ADD COLUMN IF NOT EXISTS clams_sueltos INTEGER NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS clams_por_caja INTEGER NOT NULL DEFAULT 12,
            ADD COLUMN IF NOT EXISTS cubetas_cantidad NUMERIC(10, 2) NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS kg_estimados_campo NUMERIC(10, 3) NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS lado_modulo VARCHAR(20);
        """
    )
    op.execute("ALTER TABLE campo_capturas_cosecha DROP CONSTRAINT IF EXISTS campo_capturas_cosecha_check;")
    op.execute("ALTER TABLE campo_capturas_cosecha DROP CONSTRAINT IF EXISTS campo_capturas_cosecha_volumen_check;")
    op.execute(
        """
        ALTER TABLE campo_capturas_cosecha
            ADD CONSTRAINT campo_capturas_cosecha_volumen_check
            CHECK ((cajas_exportacion + cajas_nacional + cajas_merma_rezaga) > 0 OR clams_sueltos > 0 OR cubetas_cantidad > 0);
        """
    )

    # 2) Rotación semanal editable de 6 medios módulos de Arándano (Lun-Sáb)
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS arandano_rotacion_semanal (
            id SERIAL PRIMARY KEY,
            dia_semana SMALLINT NOT NULL UNIQUE CHECK (dia_semana BETWEEN 1 AND 7),
            dia_nombre VARCHAR(20) NOT NULL,
            lote_id INTEGER NOT NULL REFERENCES lotes_produccion(id),
            lado_modulo VARCHAR(20) NOT NULL CHECK (lado_modulo IN ('NORTE', 'SUR', 'COMPLETO')),
            activo BOOLEAN NOT NULL DEFAULT TRUE,
            notas TEXT,
            actualizado_por_usuario_id UUID,
            actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        """
    )

    # Seed inicial de los 6 medios módulos oficiales (M1.2, M2.1, M2.2 Norte/Sur)
    op.execute(
        """
        INSERT INTO arandano_rotacion_semanal (dia_semana, dia_nombre, lote_id, lado_modulo, notas)
        SELECT v.dia_semana, v.dia_nombre, l.id, v.lado_modulo, v.notas
        FROM (VALUES
            (1, 'Lunes',     'BIO-ARAND-M1.2', 'NORTE', 'Rotación base: Módulo 1.2 lado Norte'),
            (2, 'Martes',    'BIO-ARAND-M1.2', 'SUR',   'Rotación base: Módulo 1.2 lado Sur'),
            (3, 'Miércoles', 'BIO-ARAND-M2.1', 'NORTE', 'Rotación base: Módulo 2.1 lado Norte'),
            (4, 'Jueves',    'BIO-ARAND-M2.1', 'SUR',   'Rotación base: Módulo 2.1 lado Sur'),
            (5, 'Viernes',   'BIO-ARAND-M2.2', 'NORTE', 'Rotación base: Módulo 2.2 lado Norte'),
            (6, 'Sábado',    'BIO-ARAND-M2.2', 'SUR',   'Rotación base: Módulo 2.2 lado Sur')
        ) AS v(dia_semana, dia_nombre, codigo_lote, lado_modulo, notas)
        JOIN lotes_produccion l ON l.codigo_lote = v.codigo_lote
        ON CONFLICT (dia_semana) DO NOTHING;
        """
    )

    # 3) Control de pesaje individual por clam en Empaque (Sin Tara -> meta 2.140 kg netos/caja de 12x6 oz)
    op.execute("CREATE SEQUENCE IF NOT EXISTS seq_empaque_caja_pesaje START 1;")
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS empaque_cajas_pesaje (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            folio_caja VARCHAR(40) NOT NULL UNIQUE,
            fecha DATE NOT NULL DEFAULT CURRENT_DATE,
            cultivo_codigo VARCHAR(20) NOT NULL DEFAULT 'ARAND',
            lote_id INTEGER REFERENCES lotes_produccion(id),
            lado_modulo VARCHAR(20),
            presentacion_etiqueta VARCHAR(40) NOT NULL DEFAULT '12x6oz',
            clams_esperados INTEGER NOT NULL DEFAULT 12 CHECK (clams_esperados BETWEEN 1 AND 36),
            peso_meta_neto_kg NUMERIC(8, 3) NOT NULL DEFAULT 2.140,
            tolerancia_min_kg NUMERIC(8, 3) NOT NULL DEFAULT 2.110,
            tolerancia_max_kg NUMERIC(8, 3) NOT NULL DEFAULT 2.220,
            sin_tara BOOLEAN NOT NULL DEFAULT TRUE,
            clams_pesados INTEGER NOT NULL DEFAULT 0,
            peso_neto_acumulado_kg NUMERIC(8, 3) NOT NULL DEFAULT 0,
            variacion_vs_meta_g NUMERIC(10, 1) NOT NULL DEFAULT 0,
            estatus VARCHAR(24) NOT NULL DEFAULT 'EN_PESAJE'
                CHECK (estatus IN ('EN_PESAJE', 'COMPLETA_OK', 'BAJO_PESO', 'SOBREPESO', 'CERRADA')),
            pesador_persona_id UUID REFERENCES personas(id),
            nip_confirmado BOOLEAN NOT NULL DEFAULT FALSE,
            observaciones TEXT,
            creado_por_usuario_id UUID,
            creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            cerrada_en TIMESTAMPTZ
        );
        """
    )
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_empaque_cajas_pesaje_fecha_cult
            ON empaque_cajas_pesaje (fecha, cultivo_codigo);
        """
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS empaque_clams_pesaje (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            caja_id UUID NOT NULL REFERENCES empaque_cajas_pesaje(id) ON DELETE CASCADE,
            numero_clam INTEGER NOT NULL CHECK (numero_clam >= 1),
            peso_neto_g NUMERIC(8, 2) NOT NULL CHECK (peso_neto_g > 0),
            peso_meta_clam_g NUMERIC(8, 2) NOT NULL DEFAULT 178.33,
            estatus_clam VARCHAR(16) NOT NULL CHECK (estatus_clam IN ('OK', 'BAJO', 'ALTO')),
            capturado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (caja_id, numero_clam)
        );
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS empaque_clams_pesaje;")
    op.execute("DROP TABLE IF EXISTS empaque_cajas_pesaje;")
    op.execute("DROP SEQUENCE IF EXISTS seq_empaque_caja_pesaje;")
    op.execute("DROP TABLE IF EXISTS arandano_rotacion_semanal;")
    op.execute(
        """
        ALTER TABLE campo_capturas_cosecha
            DROP COLUMN IF EXISTS lado_modulo,
            DROP COLUMN IF EXISTS kg_estimados_campo,
            DROP COLUMN IF EXISTS cubetas_cantidad,
            DROP COLUMN IF EXISTS clams_por_caja,
            DROP COLUMN IF EXISTS clams_sueltos,
            DROP COLUMN IF EXISTS unidad_campo;
        """
    )
