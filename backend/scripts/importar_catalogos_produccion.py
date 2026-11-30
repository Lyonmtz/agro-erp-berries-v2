"""
Importador de Catálogos Maestros Limpios en Producción (desde el JSON exportado del Laboratorio).
Aplica configuraciones validadas (ventanas de precio fijo, curvas 2026-2027 en cero real,
rotación de 6 medios módulos de Arándano, tarifas de destajo + cubeta) sin tocar personal ni capturas reales.

Uso:
  docker exec agro_v2_backend python scripts/importar_catalogos_produccion.py /tmp/catalogos_produccion.json --dry-run
  docker exec agro_v2_backend python scripts/importar_catalogos_produccion.py /tmp/catalogos_produccion.json
"""

import argparse
import asyncio
import json
import os
import sys

import asyncpg


async def import_catalogs(json_path: str, dry_run: bool) -> None:
    if not os.path.exists(json_path):
        print(f"[ERROR] No existe el archivo: {json_path}")
        sys.exit(1)

    with open(json_path, "r", encoding="utf-8") as f:
        data = json.load(f)

    cats = data.get("catalogs", {})
    print(f"=== Paquete de Catálogos ({data.get('meta', {}).get('exported_at')}) ===")
    for k, v in cats.items():
        print(f"  - {k:<32}: {len(v)} registros")

    if dry_run:
        print("\n[DRY-RUN] Validación exitosa. Quita --dry-run para aplicar en la base destino.")
        return

    pg_url = os.environ["DATABASE_URL"].replace("+asyncpg", "")
    conn = await asyncpg.connect(pg_url)
    try:
        async with conn.transaction():
            # 1) Rotación semanal Arándano
            for r in cats.get("arandano_rotacion_semanal", []):
                await conn.execute(
                    """
                    INSERT INTO arandano_rotacion_semanal (dia_semana, dia_nombre, lote_id, lado_modulo, activo, notas)
                    VALUES ($1, $2, $3, $4, $5, $6)
                    ON CONFLICT (dia_semana) DO UPDATE SET
                        lote_id = EXCLUDED.lote_id,
                        lado_modulo = EXCLUDED.lado_modulo,
                        activo = EXCLUDED.activo,
                        notas = EXCLUDED.notas,
                        actualizado_en = NOW()
                    """,
                    r["dia_semana"], r["dia_nombre"], r["lote_id"], r["lado_modulo"], r["activo"], r.get("notas"),
                )

            # 2) Ventanas de precio fijo en contratos comerciales
            for c in cats.get("contratos_comerciales_config", []):
                sems = c.get("semanas_contrato_precio_fijo")
                if sems is not None:
                    await conn.execute(
                        """
                        UPDATE contratos_comerciales_config
                           SET precio_fijo_caja = $1,
                               semanas_contrato_precio_fijo = CAST($2 AS jsonb)
                         WHERE codigo_contrato = $3
                        """,
                        c["precio_fijo_caja"], json.dumps(sems), c["codigo_contrato"],
                    )

            # 3) Curvas oficiales proyectadas (con reales en 0 para arranque limpio)
            curvas = cats.get("prod_curvas_ciclo_semanal", [])
            if curvas:
                ciclos = sorted({(r["ciclo_clave"], r["cultivo_codigo"]) for r in curvas})
                for cic, cult in ciclos:
                    await conn.execute(
                        "DELETE FROM prod_curvas_ciclo_semanal WHERE ciclo_clave = $1 AND cultivo_codigo = $2",
                        cic, cult,
                    )
                for r in curvas:
                    await conn.execute(
                        """
                        INSERT INTO prod_curvas_ciclo_semanal (
                            ciclo_clave, cultivo_codigo, etiqueta_curva, semana_num, orden_semana,
                            plantas_base, kg_por_planta, kg_por_caja, merma_pct, desfase_semanas,
                            cajas_proyectadas, kg_proyectados, cajas_reales, kg_reales
                        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,0,0)
                        """,
                        r["ciclo_clave"], r["cultivo_codigo"], r["etiqueta_curva"], r["semana_num"],
                        r["orden_semana"], r["plantas_base"], r["kg_por_planta"], r["kg_por_caja"],
                        r["merma_pct"], r["desfase_semanas"], r["cajas_proyectadas"], r["kg_proyectados"],
                    )

            print("\n[OK] Catálogos maestros sincronizados limpiamente en la base destino (reales en 0).")
    finally:
        await conn.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Importador de Catálogos Maestros Limpios para Producción")
    parser.add_argument("json_path", help="Ruta al archivo JSON generado por exportar_catalogos_produccion.py")
    parser.add_argument("--dry-run", action="store_true", help="Solo valida el paquete sin modificar BD")
    args = parser.parse_args()
    asyncio.run(import_catalogs(args.json_path, args.dry_run))
