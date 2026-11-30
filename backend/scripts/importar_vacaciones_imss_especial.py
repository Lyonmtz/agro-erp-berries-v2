"""Importador idempotente de saldos de vacaciones separados IMSS vs Especial (Efectivo).

Uso:
  python -m scripts.importar_vacaciones_imss_especial --csv /tmp/vacaciones_imss_especial.csv
"""

from __future__ import annotations

import argparse
import asyncio
import csv
from datetime import date, datetime
import json
import re
import unicodedata
from typing import Any, Dict, Optional

from sqlalchemy import text

from app.core.database import AsyncSessionLocal


def norm(s: Any) -> str:
    if not s:
        return ""
    raw = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"\s+", " ", raw.upper().strip())


def parse_date(val: Any) -> Optional[date]:
    s = str(val or "").strip()
    if not s or s.upper() in ("NA", "N/A", "NULL", "NONE"):
        return None
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            return datetime.strptime(s[:10], fmt).date()
        except ValueError:
            pass
    return None


def parse_days(val: Any) -> tuple[float, bool]:
    s = str(val or "").strip().upper()
    if not s or s in ("NA", "N/A", "NULL", "NONE"):
        return (0.0, False)
    if "PROPORCIONAL" in s:
        return (0.0, True)
    try:
        return (round(float(s), 2), False)
    except ValueError:
        return (0.0, False)


async def run_import(csv_path: str) -> Dict[str, Any]:
    with open(csv_path, encoding="utf-8") as f:
        rows = list(csv.DictReader(f))

    async with AsyncSessionLocal() as db:
        personas = (
            await db.execute(
                text(
                    """
                    SELECT p.id, p.nombre, p.apellido_paterno, p.apellido_materno,
                           rl.merqry_employee_id, rl.numero_empleado
                    FROM personas p
                    LEFT JOIN relaciones_laborales rl ON rl.persona_id = p.id
                    WHERE p.es_sintetico = FALSE
                    """
                )
            )
        ).fetchall()

        p_by_emp: Dict[str, Any] = {}
        p_by_name: Dict[str, Any] = {}
        for p in personas:
            if p.merqry_employee_id:
                p_by_emp[str(p.merqry_employee_id).strip()] = p
            if p.numero_empleado:
                raw = str(p.numero_empleado).strip()
                p_by_emp[raw] = p
                if "-" in raw:
                    p_by_emp[raw.split("-")[-1]] = p
            p_by_name[norm(f"{p.apellido_paterno or ''} {p.apellido_materno or ''} {p.nombre or ''}")] = p
            p_by_name[norm(f"{p.nombre or ''} {p.apellido_paterno or ''} {p.apellido_materno or ''}")] = p

        stats = {
            "registros_cargados": 0,
            "vinculados_persona_real": 0,
            "total_dias_especial": 0.0,
            "total_dias_imss": 0.0,
            "proporcionales_imss": 0,
        }

        for r in rows:
            nombre = re.sub(r"\s+", " ", (r.get("NOMBRE") or "").strip())
            if not nombre:
                continue
            nnorm = norm(nombre)
            mid = (r.get("ID") or "").strip() or None
            emp_raw = (r.get("EMPRESA") or "BIO").upper()
            emp_clave = "NFA" if "NATURAL" in emp_raw or "NFA" in emp_raw else "BIO"

            d_esp, _ = parse_days(r.get("DIAS_ESPECIAL"))
            d_imss, is_prop = parse_days(r.get("DIAS_IMSS"))
            f_ing_esp = parse_date(r.get("INGRESO_ESPECIAL"))
            f_baja_esp = parse_date(r.get("BAJA_ESPECIAL"))
            f_alta_imss = parse_date(r.get("ALTA_IMSS"))

            p_match = (mid and p_by_emp.get(mid)) or p_by_name.get(nnorm)
            pid = p_match.id if p_match else None
            if pid:
                stats["vinculados_persona_real"] += 1

            await db.execute(
                text(
                    """
                    INSERT INTO rh_saldos_vacaciones (
                        persona_id, empresa_clave, merqry_id, nombre_completo, nombre_normalizado,
                        puesto, area, fecha_ingreso_especial, fecha_baja_especial,
                        dias_pendientes_especial, fecha_alta_imss, dias_pendientes_imss,
                        es_proporcional_imss, origen_carga, notas, actualizado_en
                    )
                    VALUES (
                        :pid, :emp, :mid, :nom, :nnorm,
                        :puesto, :area, :f_ie, :f_be,
                        :d_esp, :f_ai, :d_imss,
                        :is_prop, :origen, :notas, now()
                    )
                    ON CONFLICT (nombre_normalizado) DO UPDATE SET
                        persona_id = COALESCE(EXCLUDED.persona_id, rh_saldos_vacaciones.persona_id),
                        merqry_id = COALESCE(EXCLUDED.merqry_id, rh_saldos_vacaciones.merqry_id),
                        puesto = COALESCE(EXCLUDED.puesto, rh_saldos_vacaciones.puesto),
                        area = COALESCE(EXCLUDED.area, rh_saldos_vacaciones.area),
                        fecha_ingreso_especial = COALESCE(EXCLUDED.fecha_ingreso_especial, rh_saldos_vacaciones.fecha_ingreso_especial),
                        fecha_baja_especial = COALESCE(EXCLUDED.fecha_baja_especial, rh_saldos_vacaciones.fecha_baja_especial),
                        dias_pendientes_especial = GREATEST(rh_saldos_vacaciones.dias_pendientes_especial, EXCLUDED.dias_pendientes_especial),
                        fecha_alta_imss = COALESCE(EXCLUDED.fecha_alta_imss, rh_saldos_vacaciones.fecha_alta_imss),
                        dias_pendientes_imss = CASE WHEN EXCLUDED.dias_pendientes_imss > 0 THEN EXCLUDED.dias_pendientes_imss ELSE rh_saldos_vacaciones.dias_pendientes_imss END,
                        es_proporcional_imss = rh_saldos_vacaciones.es_proporcional_imss OR EXCLUDED.es_proporcional_imss,
                        notas = COALESCE(EXCLUDED.notas, rh_saldos_vacaciones.notas),
                        actualizado_en = now()
                    """
                ),
                {
                    "pid": pid,
                    "emp": emp_clave,
                    "mid": mid,
                    "nom": nombre,
                    "nnorm": nnorm,
                    "puesto": (r.get("PUESTO") or "").strip() or None,
                    "area": (r.get("AREA") or "").strip() or None,
                    "f_ie": f_ing_esp,
                    "f_be": f_baja_esp,
                    "d_esp": d_esp,
                    "f_ai": f_alta_imss,
                    "d_imss": d_imss,
                    "is_prop": is_prop,
                    "origen": (r.get("ORIGEN") or "TRANSICION_EFECTIVO_IMSS").strip(),
                    "notas": (r.get("NOTAS") or "").strip() or None,
                },
            )
            stats["registros_cargados"] += 1
            stats["total_dias_especial"] += d_esp
            stats["total_dias_imss"] += d_imss
            if is_prop:
                stats["proporcionales_imss"] += 1

        await db.commit()
    return stats


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--csv", required=True)
    args = parser.parse_args()
    print(json.dumps(asyncio.run(run_import(args.csv)), indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
