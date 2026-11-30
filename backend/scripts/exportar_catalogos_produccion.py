"""
Exportador de Catálogos Maestros Limpios (Laboratorio -> Producción).

Exporta ÚNICAMENTE la configuración validada en Laboratorio:
  - Estructura física y Grower: empresas, sucursales, unidades_operativas, cultivos, variedades, lotes_produccion
  - Reglas comerciales y empaque: contratos_comerciales_config (incluye ventana $19 USD), presentaciones_empaque_config
  - Reglas de destajo y arándano: prenomina_reglas_semanales (incluye tarifa cubeta), arandano_rotacion_semanal
  - Curvas oficiales 2026-2027: prod_curvas_ciclo_semanal (CON cajas_reales = 0 y kg_reales = 0, listas para arranque limpio!)
  - Catálogos RH: puestos

NUNCA exporta datos transaccionales de pruebas (cero trabajadores SIM-FRAMB-*, cero capturas de cosecha,
cero culturales de ensayo, cero cajas pesadas, cero prenóminas de prueba).

Uso:
  docker exec agro_v2_backend python scripts/exportar_catalogos_produccion.py /app/catalogos_produccion_2026.json
"""

import asyncio
from datetime import date, datetime
from decimal import Decimal
import json
import os
import sys
import uuid

import asyncpg


def _json_default(obj):
    if isinstance(obj, (datetime, date)):
        return obj.isoformat()
    if isinstance(obj, Decimal):
        return float(obj)
    if isinstance(obj, uuid.UUID):
        return str(obj)
    return str(obj)


CATALOG_TABLES = [
    ("empresas", "SELECT * FROM empresas ORDER BY id"),
    ("sucursales", "SELECT * FROM sucursales ORDER BY id"),
    ("unidades_operativas", "SELECT * FROM unidades_operativas ORDER BY id"),
    ("cultivos", "SELECT * FROM cultivos ORDER BY id"),
    ("lotes_produccion", "SELECT * FROM lotes_produccion ORDER BY id"),
    ("contratos_comerciales_config", "SELECT * FROM contratos_comerciales_config ORDER BY codigo_contrato"),
    ("presentaciones_empaque_config", "SELECT * FROM presentaciones_empaque_config ORDER BY codigo_presentacion"),
    ("prenomina_reglas_semanales", "SELECT * FROM prenomina_reglas_semanales ORDER BY id"),
    ("arandano_rotacion_semanal", "SELECT * FROM arandano_rotacion_semanal ORDER BY dia_semana"),
    (
        "prod_curvas_ciclo_semanal",
        """
        SELECT ciclo_clave, cultivo_codigo, etiqueta_curva, semana_num, orden_semana,
               plantas_base, kg_por_planta, kg_por_caja, merma_pct, desfase_semanas,
               cajas_proyectadas, kg_proyectados,
               0::numeric AS cajas_reales, 0::numeric AS kg_reales
        FROM prod_curvas_ciclo_semanal
        ORDER BY ciclo_clave, cultivo_codigo, orden_semana, semana_num
        """,
    ),
    ("puestos", "SELECT * FROM puestos ORDER BY id"),
    (
        "personas_reales",
        "SELECT * FROM personas WHERE COALESCE(es_sintetico, FALSE) = FALSE AND activo = TRUE ORDER BY creado_en",
    ),
    (
        "relaciones_laborales_reales",
        """
        SELECT rl.*
        FROM relaciones_laborales rl
        JOIN personas p ON p.id = rl.persona_id
        WHERE COALESCE(p.es_sintetico, FALSE) = FALSE
        ORDER BY rl.creado_en
        """,
    ),
    (
        "nips_personal_reales",
        """
        SELECT np.*
        FROM nips_personal np
        JOIN personas p ON p.id = np.persona_id
        WHERE COALESCE(p.es_sintetico, FALSE) = FALSE
        """,
    ),
    (
        "expedientes_trabajadores_docs_reales",
        """
        SELECT d.*
        FROM expedientes_trabajadores_docs d
        JOIN relaciones_laborales rl ON rl.id = d.relacion_laboral_id
        JOIN personas p ON p.id = rl.persona_id
        WHERE COALESCE(p.es_sintetico, FALSE) = FALSE
        """,
    ),
]


async def export_catalogs(out_path: str) -> None:
    pg_url = os.environ["DATABASE_URL"].replace("+asyncpg", "")
    conn = await asyncpg.connect(pg_url)
    payload = {
        "meta": {
            "exported_at": datetime.utcnow().isoformat() + "Z",
            "source_env": os.environ.get("ENVIRONMENT", "DEVELOPMENT"),
            "description": "Catálogos Maestros Limpios (Laboratorio -> Producción) sin datos transaccionales de prueba.",
        },
        "catalogs": {},
    }
    try:
        for name, query in CATALOG_TABLES:
            rows = [dict(r) for r in await conn.fetch(query)]
            payload["catalogs"][name] = rows
            print(f"  [OK] {name:<32} -> {len(rows)} registros")
    finally:
        await conn.close()

    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2, default=_json_default)
    print(f"\n[EXPORTADO] Archivo limpio listo para Producción: {out_path}")


if __name__ == "__main__":
    dest = sys.argv[1] if len(sys.argv) > 1 else "/tmp/catalogos_produccion.json"
    asyncio.run(export_catalogs(dest))
