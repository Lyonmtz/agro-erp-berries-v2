"""Actualizacion Grower v2: Boli 18L, Bolsa 35L, sustratos exactos, distancias 44/69/67/64cm y contenedores N/S.

Revision ID: 0020_grower_v2_sustratos
Revises: 0019_actualizacion_grower
Create Date: 2026-11-23
"""

from typing import Sequence, Union
from alembic import op

revision: str = "0020_grower_v2_sustratos"
down_revision: Union[str, None] = "0019_actualizacion_grower"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


STATEMENTS = [
    """
    ALTER TABLE config_modulos_cultivo
        ADD COLUMN IF NOT EXISTS contenedores_linea_norte INT,
        ADD COLUMN IF NOT EXISTS contenedores_linea_sur INT
    """,
    """
    INSERT INTO cat_tipos_contenedor (
        codigo, nombre, unidad_conteo, volumen_litros, dimensiones_cm, material_y_color, vida_util_ciclos, caracteristicas
    ) VALUES
        ('BOLI_18L', 'Boli / Slab 18 Litros', 'BOLI', 18.00, '100 x 15 x 12 cm', 'Funda bicapa blanco/negro UV', 4, 'Estándar Grower Fresa M21-M22: 8 plantas/boli, 45 bolis Norte + 45 bolis Sur por línea.'),
        ('BOLSA_35L', 'Bolsa de Cultivo 35 Litros', 'BOLSA', 35.00, '40 x 40 x 36 cm', 'Bolsa polietileno bicapa UV alta durabilidad', 5, 'Estándar Grower Arándano M1.2, M2.1 y M2.2: 1 planta/bolsa.')
    ON CONFLICT (codigo) DO NOTHING
    """,
    """
    INSERT INTO cat_sustratos (
        codigo, nombre, material_base, condicion_uso, granulometria_o_mezcla,
        ph_objetivo_min, ph_objetivo_max, ce_max_lavado_ms, retencion_humedad_pct, proveedor_referencia, caracteristicas
    ) VALUES
        ('COCO_CHIP70_POLV30_REUT', 'Fibra de Coco Reutilizada (Chip 70% / 30% Polvillo)', 'FIBRA_COCO', 'USADO_1_CICLO', '70% chip / 30% polvillo', 5.50, 6.00, 1.00, 65.00, 'Reutilización NFA', 'Asignado a Frambuesa Módulos 1 al 11.'),
        ('COCO_CHIP70_POLV30_MIX', 'Fibra de Coco Reutilizado/Nuevo (Chip 70% / 30% Polvillo)', 'FIBRA_COCO', 'REACONDICIONADO', '70% chip / 30% polvillo (mezcla reutilizado + nuevo)', 5.50, 6.00, 0.90, 66.00, 'NFA', 'Asignado a Frambuesa Módulo 1.1.'),
        ('COCO_FIB10_POLV90_4ANIOS', 'Fibra de Coco Usada 4 Años (Fibra 10% / 90% Polvillo)', 'FIBRA_COCO', 'USADO_2_CICLOS', '10% fibra / 90% polvillo (4 años de uso)', 5.60, 6.00, 1.00, 74.00, 'Reutilización NFA', 'Asignado a Fresa Módulos 21 y 22 en Boli 18 L.'),
        ('COCO_FIB60_POLV40_NUEVO', 'Fibra de Coco Nueva (60% Fibra / 40% Polvillo)', 'FIBRA_COCO', 'NUEVO', '60% fibra / 40% polvillo', 5.20, 5.60, 0.70, 62.00, 'BIO Nuevo', 'Asignado a Arándano Módulos 1.2 y 2.2.'),
        ('COCO_FIB30_POLV70_NUEVO', 'Fibra de Coco Nueva (30% Fibra / 70% Polvillo)', 'FIBRA_COCO', 'NUEVO', '30% fibra / 70% polvillo', 5.20, 5.60, 0.70, 70.00, 'BIO Nuevo', 'Asignado a Arándano Módulo 2.1.')
    ON CONFLICT (codigo) DO NOTHING
    """,
    """
    UPDATE config_modulos_cultivo
       SET espaciamiento_m = 0.44,
           plantas_por_maceta = 2.00,
           contenedores_linea_norte = 83,
           contenedores_linea_sur = 91,
           tipo_contenedor_id = (SELECT id FROM cat_tipos_contenedor WHERE codigo = 'MACETA_7L'),
           sustrato_id = (SELECT id FROM cat_sustratos WHERE codigo = 'COCO_CHIP70_POLV30_REUT'),
           motivo_ajuste = 'Grower v2: 44cm, Maceta 7L (2 pl), Coco Reutilizado Chip 70/30, 83N/91S'
     WHERE modulo_codigo IN (
         'NFA-FRAMB-M01','NFA-FRAMB-M02','NFA-FRAMB-M03','NFA-FRAMB-M04',
         'NFA-FRAMB-M05','NFA-FRAMB-M06','NFA-FRAMB-M07','NFA-FRAMB-M08',
         'NFA-FRAMB-M09','NFA-FRAMB-M10','NFA-FRAMB-M11'
     ) AND activo = TRUE
    """,
    """
    UPDATE config_modulos_cultivo
       SET superficie_m2 = 27657.50,
           espaciamiento_m = 0.44,
           plantas_por_maceta = 2.00,
           contenedores_linea_norte = 204,
           contenedores_linea_sur = 204,
           tipo_contenedor_id = (SELECT id FROM cat_tipos_contenedor WHERE codigo = 'MACETA_7L'),
           sustrato_id = (SELECT id FROM cat_sustratos WHERE codigo = 'COCO_CHIP70_POLV30_MIX'),
           motivo_ajuste = 'Grower v2: 149.5x185m (27,657.5 m2), 44cm, Maceta 7L, Coco Reut/Nuevo 70/30, 204N/204S'
     WHERE modulo_codigo = 'NFA-FRAMB-M1.1' AND activo = TRUE
    """,
    """
    UPDATE config_modulos_cultivo
       SET espaciamiento_m = NULL,
           slabs_totales = 13500,
           plantas_por_slab_objetivo = 8.00,
           plantas_totales = 108000,
           contenedores_linea_norte = 45,
           contenedores_linea_sur = 45,
           tipo_contenedor_id = (SELECT id FROM cat_tipos_contenedor WHERE codigo = 'BOLI_18L'),
           sustrato_id = (SELECT id FROM cat_sustratos WHERE codigo = 'COCO_FIB10_POLV90_4ANIOS'),
           motivo_ajuste = 'Grower v2: Boli 18L (8 pl/boli, 45N/45S = 13,500 bolis), Coco Usado 4 años Fibra 10%/Polvillo 90%'
     WHERE modulo_codigo IN ('NFA-FRESA-M21','NFA-FRESA-M22') AND activo = TRUE
    """,
    """
    UPDATE config_modulos_cultivo
       SET superficie_m2 = 27657.50,
           espaciamiento_m = 0.69,
           plantas_por_maceta = 1.00,
           contenedores_linea_norte = 130,
           contenedores_linea_sur = 130,
           tipo_contenedor_id = (SELECT id FROM cat_tipos_contenedor WHERE codigo = 'BOLSA_35L'),
           sustrato_id = (SELECT id FROM cat_sustratos WHERE codigo = 'COCO_FIB60_POLV40_NUEVO'),
           motivo_ajuste = 'Grower v2: 149.5x185m (27,657.5 m2), 69cm, Bolsa 35L, Coco Nuevo 60/40, 130N/130S'
     WHERE modulo_codigo = 'BIO-ARAND-M1.2' AND activo = TRUE
    """,
    """
    UPDATE config_modulos_cultivo
       SET espaciamiento_m = 0.67,
           plantas_por_maceta = 1.00,
           contenedores_linea_norte = 133,
           contenedores_linea_sur = 133,
           tipo_contenedor_id = (SELECT id FROM cat_tipos_contenedor WHERE codigo = 'BOLSA_35L'),
           sustrato_id = (SELECT id FROM cat_sustratos WHERE codigo = 'COCO_FIB30_POLV70_NUEVO'),
           motivo_ajuste = 'Grower v2: 67cm, Bolsa 35L, Coco Nuevo 30% fibra/70% polvillo, 133N/133S'
     WHERE modulo_codigo = 'BIO-ARAND-M2.1' AND activo = TRUE
    """,
    """
    UPDATE config_modulos_cultivo
       SET espaciamiento_m = 0.64,
           plantas_por_maceta = 1.00,
           contenedores_linea_norte = 140,
           contenedores_linea_sur = 140,
           tipo_contenedor_id = (SELECT id FROM cat_tipos_contenedor WHERE codigo = 'BOLSA_35L'),
           sustrato_id = (SELECT id FROM cat_sustratos WHERE codigo = 'COCO_FIB60_POLV40_NUEVO'),
           motivo_ajuste = 'Grower v2: 64cm, Bolsa 35L, Coco Nuevo 60/40, 140N/140S'
     WHERE modulo_codigo = 'BIO-ARAND-M2.2' AND activo = TRUE
    """,
]


def upgrade() -> None:
    bind = op.get_bind()
    for stmt in STATEMENTS:
        bind.exec_driver_sql(stmt)


def downgrade() -> None:
    op.execute("ALTER TABLE config_modulos_cultivo DROP COLUMN IF EXISTS contenedores_linea_sur")
    op.execute("ALTER TABLE config_modulos_cultivo DROP COLUMN IF EXISTS contenedores_linea_norte")
