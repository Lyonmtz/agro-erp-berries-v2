"""Corregir Modulo 10 (Bloque 2) -> Modulo 1.1 en Frambuesa y consolidar Modulo 2.1 y 2.2 en Arandano (17 invernaderos exactos).

Revision ID: 0042_fix_mod_1_1_arandano
Revises: 0041_planograma_plantas_tuneles
Create Date: 2026-12-26 15:45:00.000000
"""

from alembic import op
import sqlalchemy as sa

revision = "0042_fix_mod_1_1_arandano"
down_revision = "0041_planograma_plantas_tuneles"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()

    # 1. Frambuesa: renombrar 'Módulo 10 (Bloque 2)' -> 'Módulo 1.1'
    conn.execute(
        sa.text(
            """
            UPDATE planeacion_cosecha_curva_modulos
               SET modulo_etiqueta = 'Módulo 1.1'
             WHERE cultivo_clave = 'FRAMB' AND modulo_etiqueta = 'Módulo 10 (Bloque 2)'
            """
        )
    )
    conn.execute(
        sa.text(
            """
            UPDATE planograma_bloques_rancho
               SET modulo_etiqueta = 'Módulo 1.1',
                   plantas_totales = 53040,
                   tuneles = 13,
                   superficie_ha = 2.77,
                   variedad = 'Diamond Jubilee'
             WHERE cultivo_clave = 'FRAMB' AND modulo_etiqueta = 'Módulo 10 (Bloque 2)'
            """
        )
    )

    # 2. Arandano: consolidar (A) + (B) en 'Módulo 2.1' y 'Módulo 2.2' (sumando cajas por semana)
    for destino, orig_a, orig_b, plt, tun, ha in [
        ("Módulo 2.1", "Módulo 2.1 (A)", "Módulo 2.1 (B)", 20020, 15, 2.78),
        ("Módulo 2.2", "Módulo 2.2 (A)", "Módulo 2.2 (B)", 20750, 15, 2.78),
    ]:
        rows = conn.execute(
            sa.text(
                """
                SELECT ciclo_clave, semana_num, orden_semana, SUM(cajas_proyectadas) AS cajas
                FROM planeacion_cosecha_curva_modulos
                WHERE cultivo_clave = 'ARAND' AND modulo_etiqueta IN (:a, :b)
                GROUP BY ciclo_clave, semana_num, orden_semana
                """
            ),
            {"a": orig_a, "b": orig_b},
        ).fetchall()

        if rows:
            conn.execute(
                sa.text(
                    """
                    DELETE FROM planeacion_cosecha_curva_modulos
                    WHERE cultivo_clave = 'ARAND' AND modulo_etiqueta IN (:a, :b)
                    """
                ),
                {"a": orig_a, "b": orig_b},
            )
            for r in rows:
                conn.execute(
                    sa.text(
                        """
                        INSERT INTO planeacion_cosecha_curva_modulos (
                            ciclo_clave, cultivo_clave, modulo_etiqueta, semana_num, orden_semana, cajas_proyectadas
                        ) VALUES (:ciclo, 'ARAND', :dest, :sem, :ord, :cajas)
                        ON CONFLICT (ciclo_clave, cultivo_clave, modulo_etiqueta, semana_num)
                        DO UPDATE SET cajas_proyectadas = EXCLUDED.cajas_proyectadas
                        """
                    ),
                    {"ciclo": r[0], "dest": destino, "sem": r[1], "ord": r[2], "cajas": float(r[3])},
                )

            conn.execute(
                sa.text(
                    """
                    DELETE FROM planograma_bloques_rancho
                    WHERE cultivo_clave = 'ARAND' AND modulo_etiqueta IN (:a, :b)
                    """
                ),
                {"a": orig_a, "b": orig_b},
            )
            conn.execute(
                sa.text(
                    """
                    INSERT INTO planograma_bloques_rancho (
                        rancho_clave, ciclo_clave, modulo_etiqueta, tipo_estructura,
                        cultivo_clave, variedad, superficie_ha, plantas_totales, tuneles, estatus
                    ) VALUES (
                        'RANCHO_PRINCIPAL', '2026-2027', :dest, 'INVERNADERO',
                        'ARAND', 'Azra Blue', :ha, :plt, :tun, 'ACTIVO'
                    )
                    ON CONFLICT (rancho_clave, ciclo_clave, modulo_etiqueta, cultivo_clave) DO UPDATE SET
                        plantas_totales = EXCLUDED.plantas_totales,
                        tuneles = EXCLUDED.tuneles,
                        superficie_ha = EXCLUDED.superficie_ha
                    """
                ),
                {"dest": destino, "ha": ha, "plt": plt, "tun": tun},
            )


def downgrade() -> None:
    pass
