"""Curvas oficiales de producción (Caña Larga, Primocaña, Arándano, Fresa) con proyección vs real e histórico 2022-2026.

Revision ID: 0026_curvas_prod_real
Revises: 0025_destajo_meta_y_empaque
Create Date: 2026-11-23
"""

from typing import Sequence, Union
from alembic import op

revision: str = "0026_curvas_prod_real"
down_revision: Union[str, None] = "0025_destajo_meta_y_empaque"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS prod_curvas_ciclo_semanal (
        id SERIAL PRIMARY KEY,
        ciclo_clave VARCHAR(20) NOT NULL DEFAULT '2026-2027',
        cultivo_codigo VARCHAR(24) NOT NULL,
        etiqueta_curva VARCHAR(120) NOT NULL,
        semana_num INT NOT NULL CHECK (semana_num BETWEEN 1 AND 53),
        orden_semana INT NOT NULL DEFAULT 1,
        plantas_base INT NOT NULL DEFAULT 0,
        kg_por_planta NUMERIC(8,4) NOT NULL DEFAULT 1.0,
        kg_por_caja NUMERIC(8,4) NOT NULL DEFAULT 2.04,
        merma_pct NUMERIC(5,2) NOT NULL DEFAULT 5.0,
        desfase_semanas INT NOT NULL DEFAULT 0,
        cajas_proyectadas NUMERIC(12,2) NOT NULL DEFAULT 0,
        kg_proyectados NUMERIC(12,2) NOT NULL DEFAULT 0,
        cajas_reales NUMERIC(12,2) NOT NULL DEFAULT 0,
        kg_reales NUMERIC(12,2) NOT NULL DEFAULT 0,
        observaciones TEXT,
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (ciclo_clave, cultivo_codigo, semana_num)
    )
    """,
    # Seed Frambuesa Caña Larga (Proyección cajas 3 cultivos.xlsx: S05-S21 = 120,765.6 cajas)
    """
    INSERT INTO prod_curvas_ciclo_semanal (
        ciclo_clave, cultivo_codigo, etiqueta_curva, semana_num, orden_semana,
        plantas_base, kg_por_planta, kg_por_caja, merma_pct,
        cajas_proyectadas, kg_proyectados
    ) VALUES
        ('2026-2027', 'FRAMB_CL', 'Frambuesa Caña Larga (Long Cane)', 5, 1, 138404, 1.88, 2.16, 5.0, 48.5, 104.8),
        ('2026-2027', 'FRAMB_CL', 'Frambuesa Caña Larga (Long Cane)', 6, 2, 138404, 1.88, 2.16, 5.0, 302.3, 653.0),
        ('2026-2027', 'FRAMB_CL', 'Frambuesa Caña Larga (Long Cane)', 7, 3, 138404, 1.88, 2.16, 5.0, 626.9, 1354.1),
        ('2026-2027', 'FRAMB_CL', 'Frambuesa Caña Larga (Long Cane)', 8, 4, 138404, 1.88, 2.16, 5.0, 793.9, 1714.8),
        ('2026-2027', 'FRAMB_CL', 'Frambuesa Caña Larga (Long Cane)', 9, 5, 138404, 1.88, 2.16, 5.0, 1283.0, 2771.3),
        ('2026-2027', 'FRAMB_CL', 'Frambuesa Caña Larga (Long Cane)', 10, 6, 138404, 1.88, 2.16, 5.0, 3567.2, 7705.2),
        ('2026-2027', 'FRAMB_CL', 'Frambuesa Caña Larga (Long Cane)', 11, 7, 138404, 1.88, 2.16, 5.0, 9018.3, 19479.5),
        ('2026-2027', 'FRAMB_CL', 'Frambuesa Caña Larga (Long Cane)', 12, 8, 138404, 1.88, 2.16, 5.0, 15101.4, 32619.0),
        ('2026-2027', 'FRAMB_CL', 'Frambuesa Caña Larga (Long Cane)', 13, 9, 138404, 1.88, 2.16, 5.0, 20419.3, 44105.7),
        ('2026-2027', 'FRAMB_CL', 'Frambuesa Caña Larga (Long Cane)', 14, 10, 138404, 1.88, 2.16, 5.0, 20650.1, 44604.2),
        ('2026-2027', 'FRAMB_CL', 'Frambuesa Caña Larga (Long Cane)', 15, 11, 138404, 1.88, 2.16, 5.0, 18626.2, 40232.6),
        ('2026-2027', 'FRAMB_CL', 'Frambuesa Caña Larga (Long Cane)', 16, 12, 138404, 1.88, 2.16, 5.0, 13558.8, 29287.0),
        ('2026-2027', 'FRAMB_CL', 'Frambuesa Caña Larga (Long Cane)', 17, 13, 138404, 1.88, 2.16, 5.0, 9070.8, 19592.9),
        ('2026-2027', 'FRAMB_CL', 'Frambuesa Caña Larga (Long Cane)', 18, 14, 138404, 1.88, 2.16, 5.0, 4904.5, 10593.7),
        ('2026-2027', 'FRAMB_CL', 'Frambuesa Caña Larga (Long Cane)', 19, 15, 138404, 1.88, 2.16, 5.0, 2069.0, 4469.0),
        ('2026-2027', 'FRAMB_CL', 'Frambuesa Caña Larga (Long Cane)', 20, 16, 138404, 1.88, 2.16, 5.0, 627.0, 1354.3),
        ('2026-2027', 'FRAMB_CL', 'Frambuesa Caña Larga (Long Cane)', 21, 17, 138404, 1.88, 2.16, 5.0, 98.5, 212.8)
    ON CONFLICT (ciclo_clave, cultivo_codigo, semana_num) DO NOTHING
    """,
    # Seed Frambuesa Primocaña (Proyección frambuesa primocaña sem 25-2026.xlsx: S24-S36 = 33,934.0 cajas)
    """
    INSERT INTO prod_curvas_ciclo_semanal (
        ciclo_clave, cultivo_codigo, etiqueta_curva, semana_num, orden_semana,
        plantas_base, kg_por_planta, kg_por_caja, merma_pct,
        cajas_proyectadas, kg_proyectados
    ) VALUES
        ('2026-2027', 'FRAMB_PRIMO', 'Frambuesa Primocaña (Verano)', 24, 1, 138404, 0.53, 2.16, 5.0, 161.0, 347.8),
        ('2026-2027', 'FRAMB_PRIMO', 'Frambuesa Primocaña (Verano)', 25, 2, 138404, 0.53, 2.16, 5.0, 324.8, 701.6),
        ('2026-2027', 'FRAMB_PRIMO', 'Frambuesa Primocaña (Verano)', 26, 3, 138404, 0.53, 2.16, 5.0, 1109.8, 2397.2),
        ('2026-2027', 'FRAMB_PRIMO', 'Frambuesa Primocaña (Verano)', 27, 4, 138404, 0.53, 2.16, 5.0, 1834.7, 3963.0),
        ('2026-2027', 'FRAMB_PRIMO', 'Frambuesa Primocaña (Verano)', 28, 5, 138404, 0.53, 2.16, 5.0, 2948.2, 6368.1),
        ('2026-2027', 'FRAMB_PRIMO', 'Frambuesa Primocaña (Verano)', 29, 6, 138404, 0.53, 2.16, 5.0, 4020.6, 8684.5),
        ('2026-2027', 'FRAMB_PRIMO', 'Frambuesa Primocaña (Verano)', 30, 7, 138404, 0.53, 2.16, 5.0, 4804.9, 10378.6),
        ('2026-2027', 'FRAMB_PRIMO', 'Frambuesa Primocaña (Verano)', 31, 8, 138404, 0.53, 2.16, 5.0, 4900.7, 10585.5),
        ('2026-2027', 'FRAMB_PRIMO', 'Frambuesa Primocaña (Verano)', 32, 9, 138404, 0.53, 2.16, 5.0, 4593.4, 9921.7),
        ('2026-2027', 'FRAMB_PRIMO', 'Frambuesa Primocaña (Verano)', 33, 10, 138404, 0.53, 2.16, 5.0, 3854.7, 8326.2),
        ('2026-2027', 'FRAMB_PRIMO', 'Frambuesa Primocaña (Verano)', 34, 11, 138404, 0.53, 2.16, 5.0, 2846.5, 6148.4),
        ('2026-2027', 'FRAMB_PRIMO', 'Frambuesa Primocaña (Verano)', 35, 12, 138404, 0.53, 2.16, 5.0, 1848.5, 3992.8),
        ('2026-2027', 'FRAMB_PRIMO', 'Frambuesa Primocaña (Verano)', 36, 13, 138404, 0.53, 2.16, 5.0, 686.4, 1482.6)
    ON CONFLICT (ciclo_clave, cultivo_codigo, semana_num) DO NOTHING
    """,
    # Seed Arándano Azra Blue (Proyección cajas 3 cultivos.xlsx: S50-S23 = 59,602.0 cajas)
    """
    INSERT INTO prod_curvas_ciclo_semanal (
        ciclo_clave, cultivo_codigo, etiqueta_curva, semana_num, orden_semana,
        plantas_base, kg_por_planta, kg_por_caja, merma_pct,
        cajas_proyectadas, kg_proyectados
    ) VALUES
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 50, 1, 66000, 1.84, 2.04, 1.0, 39.2, 80.0),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 51, 2, 66000, 1.84, 2.04, 1.0, 64.7, 132.0),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 52, 3, 66000, 1.84, 2.04, 1.0, 90.7, 185.0),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 1, 4, 66000, 1.84, 2.04, 1.0, 235.8, 481.0),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 2, 5, 66000, 1.84, 2.04, 1.0, 458.3, 934.9),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 3, 6, 66000, 1.84, 2.04, 1.0, 697.1, 1422.1),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 4, 7, 66000, 1.84, 2.04, 1.0, 1001.0, 2042.0),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 5, 8, 66000, 1.84, 2.04, 1.0, 1520.1, 3101.0),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 6, 9, 66000, 1.84, 2.04, 1.0, 1959.8, 3998.0),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 7, 10, 66000, 1.84, 2.04, 1.0, 2520.6, 5142.0),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 8, 11, 66000, 1.84, 2.04, 1.0, 3137.7, 6400.9),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 9, 12, 66000, 1.84, 2.04, 1.0, 3822.5, 7797.9),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 10, 13, 66000, 1.84, 2.04, 1.0, 4300.0, 8772.0),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 11, 14, 66000, 1.84, 2.04, 1.0, 4528.9, 9239.0),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 12, 15, 66000, 1.84, 2.04, 1.0, 4938.2, 10073.9),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 13, 16, 66000, 1.84, 2.04, 1.0, 4930.9, 10059.0),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 14, 17, 66000, 1.84, 2.04, 1.0, 4915.7, 10028.0),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 15, 18, 66000, 1.84, 2.04, 1.0, 4486.8, 9153.1),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 16, 19, 66000, 1.84, 2.04, 1.0, 4170.1, 8507.0),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 17, 20, 66000, 1.84, 2.04, 1.0, 3505.9, 7152.0),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 18, 21, 66000, 1.84, 2.04, 1.0, 2704.4, 5517.0),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 19, 22, 66000, 1.84, 2.04, 1.0, 2076.5, 4236.1),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 20, 23, 66000, 1.84, 2.04, 1.0, 1551.5, 3165.1),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 21, 24, 66000, 1.84, 2.04, 1.0, 1087.7, 2218.9),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 22, 25, 66000, 1.84, 2.04, 1.0, 620.1, 1265.0),
        ('2026-2027', 'ARAND', 'Arándano Azra Blue (BIO)', 23, 26, 66000, 1.84, 2.04, 1.0, 237.7, 484.9)
    ON CONFLICT (ciclo_clave, cultivo_codigo, semana_num) DO NOTHING
    """,
    # Seed Fresa Victor (Proyección cajas 3 cultivos.xlsx: S46-S14 = 16,815.0 cajas)
    """
    INSERT INTO prod_curvas_ciclo_semanal (
        ciclo_clave, cultivo_codigo, etiqueta_curva, semana_num, orden_semana,
        plantas_base, kg_por_planta, kg_por_caja, merma_pct,
        cajas_proyectadas, kg_proyectados
    ) VALUES
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 46, 1, 102000, 0.60, 3.63, 5.0, 123.4, 447.9),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 47, 2, 102000, 0.60, 3.63, 5.0, 194.5, 706.0),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 48, 3, 102000, 0.60, 3.63, 5.0, 157.1, 570.3),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 49, 4, 102000, 0.60, 3.63, 5.0, 720.0, 2613.6),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 50, 5, 102000, 0.60, 3.63, 5.0, 1000.0, 3630.0),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 51, 6, 102000, 0.60, 3.63, 5.0, 1870.0, 6788.1),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 52, 7, 102000, 0.60, 3.63, 5.0, 1851.3, 6720.2),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 1, 8, 102000, 0.60, 3.63, 5.0, 1345.3, 4883.4),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 2, 9, 102000, 0.60, 3.63, 5.0, 1426.7, 5178.9),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 3, 10, 102000, 0.60, 3.63, 5.0, 1430.0, 5190.9),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 4, 11, 102000, 0.60, 3.63, 5.0, 1100.0, 3993.0),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 5, 12, 102000, 0.60, 3.63, 5.0, 990.0, 3593.7),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 6, 13, 102000, 0.60, 3.63, 5.0, 986.7, 3581.7),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 7, 14, 102000, 0.60, 3.63, 5.0, 783.2, 2843.0),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 8, 15, 102000, 0.60, 3.63, 5.0, 800.0, 2904.0),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 9, 16, 102000, 0.60, 3.63, 5.0, 900.0, 3267.0),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 10, 17, 102000, 0.60, 3.63, 5.0, 949.5, 3446.7),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 11, 18, 102000, 0.60, 3.63, 5.0, 708.3, 2571.1),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 12, 19, 102000, 0.60, 3.63, 5.0, 320.0, 1161.6),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 13, 20, 102000, 0.60, 3.63, 5.0, 234.0, 849.4),
        ('2026-2027', 'FRESA', 'Fresa Victor (NFA)', 14, 21, 102000, 0.60, 3.63, 5.0, 120.0, 435.6)
    ON CONFLICT (ciclo_clave, cultivo_codigo, semana_num) DO NOTHING
    """,
]


def upgrade() -> None:
    for stmt in STATEMENTS:
        op.execute(stmt)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS prod_curvas_ciclo_semanal CASCADE")
