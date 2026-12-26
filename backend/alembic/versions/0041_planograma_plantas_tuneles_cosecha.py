"""Agregar plantas_totales y tuneles al Planograma Visual y sincronizar datos reales de config_modulos_cultivo + Fresa M21/M22.

Revision ID: 0041_planograma_plantas_tuneles
Revises: 0040_planograma_multicultivo
Create Date: 2026-12-26 15:45:00.000000
"""

from alembic import op
import sqlalchemy as sa

revision = "0041_planograma_plantas_tuneles"
down_revision = "0040_planograma_multicultivo"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE planograma_bloques_rancho ADD COLUMN IF NOT EXISTS plantas_totales INTEGER NOT NULL DEFAULT 0"
    )
    op.execute(
        "ALTER TABLE planograma_bloques_rancho ADD COLUMN IF NOT EXISTS tuneles INTEGER NOT NULL DEFAULT 0"
    )

    conn = op.get_bind()

    # Sincronizar plantas, tuneles, variedad y hectareas reales desde config_modulos_cultivo
    conn.execute(
        sa.text(
            """
            UPDATE planograma_bloques_rancho pb
               SET plantas_totales = COALESCE(cm.plantas_totales, pb.plantas_totales),
                   tuneles = COALESCE(cm.tuneles, pb.tuneles),
                   variedad = COALESCE(cm.variedad_nombre, pb.variedad),
                   superficie_ha = CASE
                       WHEN cm.superficie_m2 IS NOT NULL AND cm.superficie_m2 > 0
                       THEN ROUND((cm.superficie_m2 / 10000.0)::numeric, 2)
                       ELSE pb.superficie_ha
                   END
              FROM config_modulos_cultivo cm
             WHERE cm.activo = true
               AND pb.modulo_etiqueta = cm.modulo_nombre
               AND pb.cultivo_clave = CASE
                   WHEN cm.modulo_codigo LIKE '%FRAMB%' THEN 'FRAMB'
                   WHEN cm.modulo_codigo LIKE '%ARAND%' THEN 'ARAND'
                   WHEN cm.modulo_codigo LIKE '%FRESA%' THEN 'FRESA'
                   ELSE pb.cultivo_clave
               END
            """
        )
    )

    # Para bloques divididos de Arandano (2.1 A/B y 2.2 A/B) y Bloque 2 de Frambuesa, asignar datos reales
    updates_especiales = [
        ("ARAND", "Módulo 2.1 (A)", "Azra Blue", 15, 19500, 2.70),
        ("ARAND", "Módulo 2.1 (B)", "Azra Blue", 1, 520, 0.08),
        ("ARAND", "Módulo 2.2 (A)", "Azra Blue", 13, 18000, 2.40),
        ("ARAND", "Módulo 2.2 (B)", "Azra Blue", 2, 2750, 0.38),
        ("FRAMB", "Módulo 10 (Bloque 2)", "Diamond Jubilee", 13, 53040, 2.77),
    ]
    for ck, mod, var, tun, plt, ha in updates_especiales:
        conn.execute(
            sa.text(
                """
                UPDATE planograma_bloques_rancho
                   SET variedad = COALESCE(variedad, :var),
                       tuneles = CASE WHEN tuneles = 0 THEN :tun ELSE tuneles END,
                       plantas_totales = CASE WHEN plantas_totales = 0 THEN :plt ELSE plantas_totales END,
                       superficie_ha = :ha
                 WHERE cultivo_clave = :ck AND modulo_etiqueta = :mod
                """
            ),
            {"ck": ck, "mod": mod, "var": var, "tun": tun, "plt": plt, "ha": ha},
        )

    # Sembrar Modulos 21 y 22 de Fresa (Victor) en el Planograma Visual desde config_modulos_cultivo
    for idx, (mod, var, tun, plt, ha) in enumerate(
        [
            ("Módulo 21", "Victor", 15, 108000, 1.31),
            ("Módulo 22", "Victor", 15, 108000, 1.31),
        ],
        start=1,
    ):
        conn.execute(
            sa.text(
                """
                INSERT INTO planograma_bloques_rancho (
                    rancho_clave, ciclo_clave, modulo_etiqueta, tipo_estructura,
                    cultivo_clave, variedad, superficie_ha, plantas_totales, tuneles,
                    estatus, orden_visual
                ) VALUES (
                    'RANCHO_PRINCIPAL', '2026-2027', :mod, 'INVERNADERO',
                    'FRESA', :var, :ha, :plt, :tun,
                    'ACTIVO', :ord
                )
                ON CONFLICT (rancho_clave, ciclo_clave, modulo_etiqueta, cultivo_clave) DO UPDATE SET
                    variedad = EXCLUDED.variedad,
                    superficie_ha = EXCLUDED.superficie_ha,
                    plantas_totales = EXCLUDED.plantas_totales,
                    tuneles = EXCLUDED.tuneles
                """
            ),
            {"mod": mod, "var": var, "ha": ha, "plt": plt, "tun": tun, "ord": 200 + idx * 10},
        )


def downgrade() -> None:
    op.execute("ALTER TABLE planograma_bloques_rancho DROP COLUMN IF EXISTS tuneles")
    op.execute("ALTER TABLE planograma_bloques_rancho DROP COLUMN IF EXISTS plantas_totales")
