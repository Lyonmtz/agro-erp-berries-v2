"""
Importador único e idempotente del respaldo SQLite de la app anterior del rancho (campo-shared.sqlite)
hacia las tablas de Labores Culturales Pro de agro-erp-berries-v2.

Uso:
  # 1) Previsualizar tablas y registros sin modificar Postgres:
  docker exec agro_v2_backend python scripts/importar_sqlite_campo_anterior.py /tmp/campo-shared.sqlite --dry-run

  # 2) Importar realmente (idempotente por notas/referencia externa):
  docker exec agro_v2_backend python scripts/importar_sqlite_campo_anterior.py /tmp/campo-shared.sqlite
"""

import argparse
import asyncio
from datetime import date
import os
import sqlite3
import sys

import asyncpg


def inspect_sqlite(sqlite_path: str) -> dict:
    conn = sqlite3.connect(sqlite_path)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    tables = [r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").fetchall()]
    summary = {}
    for t in tables:
        cnt = cur.execute(f"SELECT COUNT(*) FROM \"{t}\"").fetchone()[0]
        cols = [r[1] for r in cur.execute(f"PRAGMA table_info(\"{t}\")").fetchall()]
        summary[t] = {"count": cnt, "columns": cols}
    conn.close()
    return summary


async def import_culturales(sqlite_path: str, dry_run: bool) -> None:
    if not os.path.exists(sqlite_path):
        print(f"[ERROR] No existe el archivo SQLite: {sqlite_path}")
        sys.exit(1)

    summary = inspect_sqlite(sqlite_path)
    print(f"=== Inspección de {sqlite_path} ===")
    for t, info in summary.items():
        print(f"  - {t}: {info['count']} filas | cols: {', '.join(info['columns'][:8])}")

    # Buscar tabla de encargos/solicitudes/actividades culturales en SQLite
    candidate_tables = [
        t for t in summary
        if any(k in t.lower() for k in ("encargo", "solicitud", "cultural", "actividad", "labor", "task", "job"))
        and summary[t]["count"] > 0
    ]
    if not candidate_tables:
        print("\n[INFO] No se encontraron tablas con registros de labores culturales para importar.")
        return

    conn_sq = sqlite3.connect(sqlite_path)
    conn_sq.row_factory = sqlite3.Row
    pg_url = os.environ["DATABASE_URL"].replace("+asyncpg", "")
    pg = await asyncpg.connect(pg_url)

    imported = 0
    skipped = 0
    try:
        for tbl in candidate_tables:
            cols = {c.lower(): c for c in summary[tbl]["columns"]}
            fecha_col = next((cols[k] for k in cols if "fecha" in k or "date" in k), None)
            labor_col = next((cols[k] for k in cols if "labor" in k or "actividad" in k or "activity" in k), None)
            mod_col = next((cols[k] for k in cols if "modulo" in k or "invernadero" in k or "lote" in k), None)
            lado_col = next((cols[k] for k in cols if "lado" in k or "side" in k), None)
            meta_col = next((cols[k] for k in cols if "meta" in k or "lineas" in k or "target" in k), None)

            if not (fecha_col and labor_col):
                continue

            rows = conn_sq.execute(f"SELECT * FROM \"{tbl}\"").fetchall()
            print(f"\nProcesando tabla '{tbl}' ({len(rows)} filas)...")
            for idx, r in enumerate(rows, start=1):
                raw_fecha = str(r[fecha_col] or "")[:10]
                try:
                    f_prog = date.fromisoformat(raw_fecha)
                except ValueError:
                    skipped += 1
                    continue

                labor_nom = str(r[labor_col] or "Labor Cultural").strip()
                labor_cod = labor_nom.upper().replace(" ", "_")[:36]
                modulo = str(r[mod_col] or "NFA-FRAMB-M01").strip()[:48] if mod_col else "NFA-FRAMB-M01"
                lado_raw = str(r[lado_col] or "COMPLETO").upper() if lado_col else "COMPLETO"
                lado = lado_raw if lado_raw in ("NORTE", "SUR", "COMPLETO") else "COMPLETO"
                try:
                    meta = float(r[meta_col]) if meta_col and r[meta_col] else 20.0
                    if meta <= 0:
                        meta = 20.0
                except (ValueError, TypeError):
                    meta = 20.0

                tag = f"[SQLITE_IMPORT:{tbl}:{idx}]"
                exists = await pg.fetchval(
                    "SELECT 1 FROM cult_encargos_grower WHERE notas LIKE $1 LIMIT 1",
                    f"%{tag}%",
                )
                if exists:
                    skipped += 1
                    continue

                if dry_run:
                    print(f"  [DRY-RUN] {f_prog} | {modulo} ({lado}) | {labor_nom} | meta={meta}")
                    imported += 1
                else:
                    await pg.execute(
                        """
                        INSERT INTO cult_encargos_grower (
                            fecha_programada, cultivo_codigo, modulo_codigo, lado,
                            labor_codigo, labor_nombre, unidad_medida, meta_unidades,
                            estatus, notas
                        ) VALUES ($1, 'FRAMB', $2, $3, $4, $5, 'LINEA', $6, 'CERRADO', $7)
                        """,
                        f_prog, modulo, lado, labor_cod, labor_nom, meta,
                        f"Importado de app campo anterior {tag}",
                    )
                    imported += 1
    finally:
        await pg.close()
        conn_sq.close()

    print(f"\n=== Resultado {'(DRY-RUN)' if dry_run else '(APLICADO)'} ===")
    print(f"  Importados: {imported} | Omitidos/duplicados: {skipped}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Importador SQLite de app anterior del rancho")
    parser.add_argument("sqlite_path", help="Ruta al archivo campo-shared.sqlite")
    parser.add_argument("--dry-run", action="store_true", help="Solo inspecciona y simula sin escribir en Postgres")
    args = parser.parse_args()
    asyncio.run(import_culturales(args.sqlite_path, args.dry_run))
