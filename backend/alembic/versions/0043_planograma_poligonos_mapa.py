"""Agregar plano_imagen_url al rancho y poligono_json (17 poligonos exactos sobre Planta de Conjunto) al Planograma Visual.

Revision ID: 0043_planograma_poligonos_mapa
Revises: 0042_fix_mod_1_1_arandano
Create Date: 2026-12-26 17:05:00.000000
"""

import json
from alembic import op
import sqlalchemy as sa

revision = "0043_planograma_poligonos_mapa"
down_revision = "0042_fix_mod_1_1_arandano"
branch_labels = None
depends_on = None


POLIGONOS_SEED = {
    # Franja Norte Frambuesa (derecha a izquierda)
    ("FRAMB", "Módulo 1"): [[78.2, 5.2], [86.3, 4.6], [86.5, 24.4], [78.4, 24.9]],
    ("FRAMB", "Módulo 3"): [[69.6, 5.8], [77.7, 5.3], [77.9, 25.0], [69.8, 25.5]],
    ("FRAMB", "Módulo 5"): [[60.1, 6.4], [69.1, 5.8], [69.3, 25.5], [60.3, 26.2]],
    ("FRAMB", "Módulo 7"): [[50.9, 7.1], [59.5, 6.5], [59.7, 26.2], [51.1, 26.8]],
    ("FRAMB", "Módulo 9"): [[42.7, 7.7], [50.4, 7.1], [50.6, 26.8], [42.9, 27.4]],
    ("FRAMB", "Módulo 11"): [[34.8, 8.2], [42.2, 7.7], [42.4, 27.4], [35.0, 27.9]],
    # Franja Media Frambuesa (derecha a izquierda)
    ("FRAMB", "Módulo 2"): [[78.4, 25.7], [86.5, 25.2], [86.7, 44.3], [78.6, 44.8]],
    ("FRAMB", "Módulo 4"): [[69.8, 26.3], [77.9, 25.8], [78.1, 44.9], [70.0, 45.4]],
    ("FRAMB", "Módulo 6"): [[60.3, 27.0], [69.3, 26.4], [69.5, 45.5], [60.5, 46.1]],
    ("FRAMB", "Módulo 8"): [[51.1, 27.6], [59.7, 27.0], [59.9, 46.1], [51.3, 46.7]],
    ("FRAMB", "Módulo 10"): [[42.9, 28.2], [50.6, 27.6], [50.8, 46.7], [43.1, 47.3]],
    # Franja Inferior — 4 grandes de 2.77 ha
    ("FRAMB", "Módulo 1.1"): [[47.2, 49.4], [59.7, 48.6], [60.1, 90.2], [47.6, 91.1]],
    ("ARAND", "Módulo 1.2"): [[33.5, 50.4], [46.0, 49.5], [46.4, 91.2], [33.9, 92.1]],
    ("ARAND", "Módulo 2.1"): [[20.2, 51.3], [32.9, 50.4], [33.3, 92.1], [20.6, 93.0]],
    ("ARAND", "Módulo 2.2"): [[6.7, 52.2], [19.4, 51.4], [19.8, 93.1], [7.1, 94.0]],
    # Franja Inferior Derecha — Fresa (encima de Riego y Empaque)
    ("FRESA", "Módulo 21"): [[60.5, 47.4], [72.0, 46.7], [72.3, 68.3], [60.8, 69.0]],
    ("FRESA", "Módulo 22"): [[72.6, 46.7], [84.3, 45.9], [84.6, 67.5], [72.9, 68.2]],
}


def upgrade() -> None:
    op.execute(
        "ALTER TABLE planograma_ranchos_ciclos ADD COLUMN IF NOT EXISTS plano_imagen_url TEXT DEFAULT '/planos/plano-rancho-principal.png'"
    )
    op.execute(
        "UPDATE planograma_ranchos_ciclos SET plano_imagen_url = '/planos/plano-rancho-principal.png' WHERE plano_imagen_url IS NULL"
    )
    op.execute(
        "ALTER TABLE planograma_bloques_rancho ADD COLUMN IF NOT EXISTS poligono_json JSONB"
    )

    conn = op.get_bind()
    for (ck, mod), pts in POLIGONOS_SEED.items():
        conn.execute(
            sa.text(
                """
                UPDATE planograma_bloques_rancho
                   SET poligono_json = CAST(:poly AS JSONB)
                 WHERE cultivo_clave = :ck AND modulo_etiqueta = :mod
                """
            ),
            {"poly": json.dumps(pts), "ck": ck, "mod": mod},
        )


def downgrade() -> None:
    op.execute("ALTER TABLE planograma_bloques_rancho DROP COLUMN IF EXISTS poligono_json")
    op.execute("ALTER TABLE planograma_ranchos_ciclos DROP COLUMN IF EXISTS plano_imagen_url")
