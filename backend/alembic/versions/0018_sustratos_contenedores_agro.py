"""Catalogo configurable de contenedores (maceta/bolsa/slab) y sustratos (coco nuevo/usado/otros).

Revision ID: 0018_sustratos_contenedores_agro
Revises: 0017_rh_industrias_multiempresa
Create Date: 2026-11-23
"""

from typing import Sequence, Union
from alembic import op

revision: str = "0018_sustratos_contenedores_agro"
down_revision: Union[str, None] = "0017_rh_industrias_multiempresa"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS cat_tipos_contenedor (
        id SERIAL PRIMARY KEY,
        codigo VARCHAR(40) UNIQUE NOT NULL,
        nombre VARCHAR(120) NOT NULL,
        unidad_conteo VARCHAR(30) NOT NULL DEFAULT 'MACETA',
        volumen_litros NUMERIC(6,2),
        dimensiones_cm VARCHAR(60),
        material_y_color VARCHAR(100),
        vida_util_ciclos INT DEFAULT 1,
        caracteristicas TEXT,
        activo BOOLEAN NOT NULL DEFAULT TRUE,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS cat_sustratos (
        id SERIAL PRIMARY KEY,
        codigo VARCHAR(40) UNIQUE NOT NULL,
        nombre VARCHAR(140) NOT NULL,
        material_base VARCHAR(40) NOT NULL DEFAULT 'FIBRA_COCO',
        condicion_uso VARCHAR(30) NOT NULL DEFAULT 'NUEVO' CHECK (
            condicion_uso IN ('NUEVO', 'USADO_1_CICLO', 'USADO_2_CICLOS', 'REACONDICIONADO', 'NO_APLICA')
        ),
        granulometria_o_mezcla VARCHAR(100),
        ph_objetivo_min NUMERIC(4,2),
        ph_objetivo_max NUMERIC(4,2),
        ce_max_lavado_ms NUMERIC(5,2),
        retencion_humedad_pct NUMERIC(5,2),
        proveedor_referencia VARCHAR(120),
        caracteristicas TEXT,
        activo BOOLEAN NOT NULL DEFAULT TRUE,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    ALTER TABLE config_modulos_cultivo
        ADD COLUMN IF NOT EXISTS tipo_contenedor_id INT REFERENCES cat_tipos_contenedor(id),
        ADD COLUMN IF NOT EXISTS sustrato_id INT REFERENCES cat_sustratos(id)
    """,
    """
    INSERT INTO cat_tipos_contenedor (
        codigo, nombre, unidad_conteo, volumen_litros, dimensiones_cm, material_y_color, vida_util_ciclos, caracteristicas
    ) VALUES
        ('MACETA_7L', 'Maceta Rígida 7 Litros', 'MACETA', 7.00, '24 x 24 x 22 cm', 'Polipropileno negro UV con drenaje lateral', 5, 'Estándar Frambuesa Long Cane (2 plantas/maceta).'),
        ('MACETA_35L', 'Maceta Rígida 35 Litros', 'MACETA', 35.00, '40 x 40 x 36 cm', 'Polipropileno negro UV alta durabilidad', 6, 'Estándar Arándano Azra Blue (1 planta/maceta).'),
        ('SLAB_1M_18L', 'Slab Hidropónico 100 cm (18L)', 'SLAB', 18.00, '100 x 15 x 12 cm', 'Funda bicapa blanco exterior / negro interior UV', 2, 'Estándar Fresa Victor en canaleta elevada (8 a 9 plantas/slab).'),
        ('BOLSA_10L', 'Bolsa de Cultivo 10 Litros', 'BOLSA', 10.00, '25 x 25 x 26 cm', 'Polietileno bicapa calibre 600 con perforaciones', 2, 'Alternativa económica para frambuesa/zarzamora o replante.'),
        ('BOLSA_25L', 'Bolsa de Cultivo 25 Litros', 'BOLSA', 25.00, '35 x 35 x 34 cm', 'Polietileno bicapa UV calibre 700', 3, 'Opción para arándano en expansión o nuevos módulos.')
    ON CONFLICT (codigo) DO NOTHING
    """,
    """
    INSERT INTO cat_sustratos (
        codigo, nombre, material_base, condicion_uso, granulometria_o_mezcla,
        ph_objetivo_min, ph_objetivo_max, ce_max_lavado_ms, retencion_humedad_pct, proveedor_referencia, caracteristicas
    ) VALUES
        ('COCO_NUEVA_70_30', 'Fibra de Coco Nueva 70/30', 'FIBRA_COCO', 'NUEVO', '70% polvo / 30% chip', 5.50, 6.20, 0.80, 68.00, 'Galuku / Pelemix', 'Sustrato virgen lavado y bufferizado para primer ciclo.'),
        ('COCO_USADA_C2', 'Fibra de Coco Usada (2.º Ciclo)', 'FIBRA_COCO', 'USADO_1_CICLO', '70% polvo / 30% chip desinfectado', 5.40, 6.10, 1.00, 72.00, 'Reutilización Interna', 'Requiere lavado de sales y solarización/desinfección previa.'),
        ('COCO_PERLITA_70_30', 'Mezcla Fibra de Coco + Perlita (70/30)', 'MEZCLA_COMPUESTA', 'NUEVO', '70% fibra de coco / 30% perlita agrícola', 5.20, 5.80, 0.75, 60.00, 'Mezcla Especializada', 'Mayor aireación radicular ideal para arándano o zonas húmedas.'),
        ('PEATMOSS_PERLITA', 'Turba Peat Moss + Perlita (80/20)', 'PEAT_MOSS', 'NUEVO', '80% peat moss rubio / 20% perlita', 5.00, 5.60, 0.60, 75.00, 'Lambert / Premier', 'Alta retención y pH ácido natural para arándano y propagación.'),
        ('TEZONTLE_FINO', 'Tezontle Agrícola Tamizado', 'TEZONTLE', 'REACONDICIONADO', 'Granulometría 3–8 mm lavado', 6.00, 6.80, 0.50, 42.00, 'Banco Regional', 'Sustrato mineral inerte de alta duración y drenaje rápido.')
    ON CONFLICT (codigo) DO NOTHING
    """,
    """
    UPDATE config_modulos_cultivo cm
       SET tipo_contenedor_id = (
           SELECT id FROM cat_tipos_contenedor WHERE codigo = CASE
               WHEN cm.cultivo_id = (SELECT id FROM cultivos WHERE codigo = 'FRESA') THEN 'SLAB_1M_18L'
               WHEN cm.cultivo_id = (SELECT id FROM cultivos WHERE codigo = 'ARAND') THEN 'MACETA_35L'
               ELSE 'MACETA_7L'
           END
       ),
           sustrato_id = (SELECT id FROM cat_sustratos WHERE codigo = 'COCO_NUEVA_70_30')
     WHERE cm.tipo_contenedor_id IS NULL OR cm.sustrato_id IS NULL
    """,
]


def upgrade() -> None:
    bind = op.get_bind()
    for stmt in STATEMENTS:
        bind.exec_driver_sql(stmt)


def downgrade() -> None:
    op.execute("ALTER TABLE config_modulos_cultivo DROP COLUMN IF EXISTS sustrato_id")
    op.execute("ALTER TABLE config_modulos_cultivo DROP COLUMN IF EXISTS tipo_contenedor_id")
    op.execute("DROP TABLE IF EXISTS cat_sustratos")
    op.execute("DROP TABLE IF EXISTS cat_tipos_contenedor")
