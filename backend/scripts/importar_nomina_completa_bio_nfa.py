"""
Importador idempotente de la nómina completa REAL (BIO-ORGÁNICOS + NATURAL FRUITS),
separando estrictamente circuito IMSS_MERQRY vs ESPECIAL_CONTABILIDAD (EFECTIVO),
autocompletando CURP, RFC, NSS, Teléfono y Fecha de Nacimiento (extraída de CURP)
desde empleados_completos.xlsx y solicitudes_empleo, y emitiendo el reporte exacto
de datos personales faltantes por trabajador.

Uso:
  python -m scripts.importar_nomina_completa_bio_nfa \
      --csv /tmp/nomina_bio_nfa.csv \
      --completos /tmp/empleados_completos.xlsx \
      --out-faltantes /tmp/faltantes_datos_activos.csv
"""

from __future__ import annotations

import argparse
import asyncio
import csv
from datetime import date, datetime
import json
import os
import re
import unicodedata
from typing import Any, Dict, List, Optional, Tuple

import openpyxl
from sqlalchemy import text

from app.core.database import AsyncSessionLocal

CURP_RE = re.compile(r"^[A-Z]{4}(\d{2})(\d{2})(\d{2})[HM][A-Z]{5}([0-9A-Z])\d$")


def norm(s: Any) -> str:
    if not s:
        return ""
    raw = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"\s+", " ", raw.upper().strip())


def parse_date(val: Any) -> date:
    s = str(val or "").strip()
    if not s:
        return date.today()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            return datetime.strptime(s[:10], fmt).date()
        except ValueError:
            pass
    return date.today()


def fecha_nac_from_curp(curp: Optional[str]) -> Optional[date]:
    if not curp:
        return None
    m = CURP_RE.match(curp.upper())
    if not m:
        return None
    yy, mm, dd, pen = int(m.group(1)), int(m.group(2)), int(m.group(3)), m.group(4)
    # En CURP mexicana: penúltimo dígito numérico (0-9) => 1900s, letra (A-Z) => 2000s
    century = 2000 if pen.isalpha() else 1900
    try:
        return date(century + yy, mm, dd)
    except ValueError:
        return None


def split_apellidos_nombre(full_name: str) -> Tuple[str, str, Optional[str]]:
    """Los listados de nómina vienen como APELLIDO_PATERNO APELLIDO_MATERNO NOMBRE(S)."""
    parts = [p for p in re.sub(r"\s+", " ", full_name.strip()).split(" ") if p]
    if len(parts) <= 1:
        return (parts[0] if parts else "SIN NOMBRE", "—", None)
    if len(parts) == 2:
        return (parts[1], parts[0], None)
    if len(parts) == 3:
        return (parts[2], parts[0], parts[1])
    return (" ".join(parts[2:]), parts[0], parts[1])


def load_completos(path: Optional[str]) -> Tuple[Dict[str, Dict[str, str]], Dict[str, Dict[str, str]]]:
    by_id: Dict[str, Dict[str, str]] = {}
    by_curp: Dict[str, Dict[str, str]] = {}
    if not path or not os.path.exists(path):
        return by_id, by_curp
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb.active
    hdr: List[str] = []
    for i, row in enumerate(ws.iter_rows(values_only=True)):
        if i == 0:
            hdr = [norm(x) for x in row]
            continue
        if not any(row):
            continue
        rec = {hdr[j]: row[j] for j in range(min(len(hdr), len(row))) if hdr[j]}
        cid = str(rec.get("CONTACTO") or "").strip()
        if cid.endswith(".0"):
            cid = cid[:-2]
        item = {
            "nombre": str(rec.get("NOMBRE") or "").strip(),
            "apellido_paterno": str(rec.get("APELLIDOPATERNO") or "").strip(),
            "apellido_materno": str(rec.get("APELLIDOMATERNO") or "").strip(),
            "curp": norm(rec.get("CURP")),
            "rfc": norm(rec.get("RFC")),
            "nss": str(rec.get("NSS") or "").strip(),
            "telefono": str(rec.get("TELEFONO") or "").strip(),
        }
        if cid:
            by_id[cid] = item
        if item["curp"] and CURP_RE.match(item["curp"]):
            by_curp[item["curp"]] = item
    return by_id, by_curp


async def run_import(csv_path: str, completos_path: Optional[str], out_faltantes: Optional[str]) -> Dict[str, Any]:
    enr_id, enr_curp = load_completos(completos_path)

    with open(csv_path, encoding="utf-8") as f:
        all_rows = list(csv.DictReader(f))

    activos = [r for r in all_rows if r["ESTATUS"].strip().upper() == "ACTIVO"]

    async with AsyncSessionLocal() as db:
        puesto_default_id = (await db.execute(text("SELECT id FROM puestos ORDER BY id LIMIT 1"))).scalar_one()

        sols = (
            await db.execute(
                text(
                    "SELECT id, curp, nombre_completo, telefono, rfc, nss, municipio FROM solicitudes_empleo"
                )
            )
        ).fetchall()
        s_by_curp = {norm(s.curp): s for s in sols if s.curp}
        s_by_name = {norm(s.nombre_completo): s for s in sols if s.nombre_completo}

        stats = {
            "activos_csv": len(activos),
            "personas_creadas": 0,
            "personas_actualizadas": 0,
            "relaciones_creadas": 0,
            "relaciones_actualizadas": 0,
            "imss_merqry": 0,
            "especial_contabilidad": 0,
            "faltan_curp": 0,
            "faltan_rfc": 0,
            "faltan_nss_imss": 0,
            "faltan_telefono": 0,
            "faltan_emergencia_medicos": 0,
        }
        faltantes_rows: List[Dict[str, Any]] = []

        for r in activos:
            emp_raw = r["EMPRESA"].strip().upper()
            if "BIO" in emp_raw:
                empresa_id, sucursal_id, uo_id, clave_emp = 2, 2, 4, "BIO"
            else:
                empresa_id, sucursal_id, uo_id, clave_emp = 1, 1, 3, "NFA"

            mq_id = r["ID"].strip()
            modalidad = r["MODALIDAD"].strip().upper()
            circuito = "IMSS_MERQRY" if modalidad == "IMSS" else "ESPECIAL_CONTABILIDAD"
            if circuito == "IMSS_MERQRY":
                stats["imss_merqry"] += 1
            else:
                stats["especial_contabilidad"] += 1

            curp_csv = norm(r["CURP"])
            curp_valid = curp_csv if CURP_RE.match(curp_csv) else None
            rfc_csv = norm(r["RFC"]) or None

            enr = enr_id.get(mq_id) or (curp_valid and enr_curp.get(curp_valid)) or {}
            sol = (curp_valid and s_by_curp.get(curp_valid)) or s_by_name.get(norm(r["NOMBRE"]))

            curp_final = curp_valid or (enr.get("curp") if CURP_RE.match(enr.get("curp", "")) else None) or (
                norm(sol.curp) if (sol and sol.curp and CURP_RE.match(norm(sol.curp))) else None
            )
            rfc_final = rfc_csv or enr.get("rfc") or (norm(sol.rfc) if (sol and sol.rfc) else None) or None
            nss_final = enr.get("nss") or (str(sol.nss).strip() if (sol and sol.nss) else None) or None
            if nss_final and nss_final.upper() in ("NONE", "NULL", "N/A", "0"):
                nss_final = None

            tel_sol = str(sol.telefono).strip() if (sol and sol.telefono) else ""
            if tel_sol.upper() in ("PENDIENTE", "NONE", "NULL", "N/A", "0"):
                tel_sol = ""
            tel_final = enr.get("telefono") or tel_sol or None
            if tel_final and tel_final.upper() in ("NONE", "NULL", "N/A", "0", "PENDIENTE"):
                tel_final = None

            fnac = fecha_nac_from_curp(curp_final)
            if enr.get("nombre") and enr.get("apellido_paterno"):
                nom = enr["nombre"]
                ap_pat = enr["apellido_paterno"]
                ap_mat = enr.get("apellido_materno") or None
            else:
                nom, ap_pat, ap_mat = split_apellidos_nombre(r["NOMBRE"])

            f_ing = parse_date(r["INGRESO"])
            num_emp = f"{clave_emp}-{mq_id}"
            qr_code = f"MQ-{clave_emp}-{mq_id}"

            cultivo_raw = r.get("CULTIVO", "").upper()
            cultivos_list: List[str] = []
            if "FRESA" in cultivo_raw:
                cultivos_list.append("FRESA")
            if "FRAM" in cultivo_raw or "FRMB" in cultivo_raw:
                cultivos_list.append("FRAMBUESA")
            if empresa_id == 2 and not cultivos_list:
                cultivos_list.append("ARANDANO")

            # Buscar persona existente por merqry_employee_id, numero_empleado o CURP
            pid = (
                await db.execute(
                    text(
                        """
                        SELECT persona_id::text FROM relaciones_laborales
                        WHERE (merqry_employee_id = :mid AND empresa_id = :eid)
                           OR numero_empleado = :nemp
                        LIMIT 1
                        """
                    ),
                    {"mid": mq_id, "eid": empresa_id, "nemp": num_emp},
                )
            ).scalar_one_or_none()

            if not pid and curp_final:
                pid = (
                    await db.execute(
                        text("SELECT id::text FROM personas WHERE curp = :c AND es_sintetico = FALSE LIMIT 1"),
                        {"c": curp_final},
                    )
                ).scalar_one_or_none()

            if pid:
                # Evitar colision de curp si pertenece a otro registro
                curp_to_set = curp_final
                if curp_to_set:
                    other = (
                        await db.execute(
                            text("SELECT 1 FROM personas WHERE curp = :c AND id != CAST(:pid AS uuid)"),
                            {"c": curp_to_set, "pid": pid},
                        )
                    ).scalar_one_or_none()
                    if other:
                        curp_to_set = None

                await db.execute(
                    text(
                        """
                        UPDATE personas
                        SET curp = COALESCE(curp, :curp),
                            rfc = COALESCE(rfc, :rfc),
                            nss = COALESCE(nss, :nss),
                            telefono = COALESCE(telefono, :tel),
                            fecha_nacimiento = COALESCE(fecha_nacimiento, :fnac),
                            activo = TRUE,
                            es_sintetico = FALSE,
                            actualizado_en = now()
                        WHERE id = CAST(:pid AS uuid)
                        """
                    ),
                    {"curp": curp_to_set, "rfc": rfc_final, "nss": nss_final, "tel": tel_final, "fnac": fnac, "pid": pid},
                )
                stats["personas_actualizadas"] += 1
            else:
                curp_to_ins = curp_final
                if curp_to_ins:
                    dup = (
                        await db.execute(text("SELECT 1 FROM personas WHERE curp = :c"), {"c": curp_to_ins})
                    ).scalar_one_or_none()
                    if dup:
                        curp_to_ins = None
                pid = (
                    await db.execute(
                        text(
                            """
                            INSERT INTO personas (
                                curp, rfc, nss, nombre, apellido_paterno, apellido_materno,
                                fecha_nacimiento, telefono, clave_interna_qr, activo, es_sintetico
                            )
                            VALUES (
                                :curp, :rfc, :nss, :nom, :ap, :am,
                                :fnac, :tel, :qr, TRUE, FALSE
                            )
                            RETURNING id::text
                            """
                        ),
                        {
                            "curp": curp_to_ins,
                            "rfc": rfc_final,
                            "nss": nss_final,
                            "nom": nom,
                            "ap": ap_pat,
                            "am": ap_mat,
                            "fnac": fnac,
                            "tel": tel_final,
                            "qr": qr_code,
                        },
                    )
                ).scalar_one()
                stats["personas_creadas"] += 1

            # Upsert relacion laboral
            rl_id = (
                await db.execute(
                    text(
                        """
                        SELECT id::text FROM relaciones_laborales
                        WHERE persona_id = CAST(:pid AS uuid) AND empresa_id = :eid
                        ORDER BY creado_en DESC LIMIT 1
                        """
                    ),
                    {"pid": pid, "eid": empresa_id},
                )
            ).scalar_one_or_none()

            if rl_id:
                await db.execute(
                    text(
                        """
                        UPDATE relaciones_laborales
                        SET numero_empleado = COALESCE(numero_empleado, :nemp),
                            merqry_employee_id = COALESCE(merqry_employee_id, :mid),
                            circuito_pago = :circ,
                            fecha_ingreso = COALESCE(fecha_ingreso, :fing),
                            estatus = 'ACTIVO',
                            cultivos_autorizados = CASE WHEN :cults <> '[]' THEN CAST(:cults AS jsonb) ELSE cultivos_autorizados END,
                            actualizado_en = now()
                        WHERE id = CAST(:rlid AS uuid)
                        """
                    ),
                    {
                        "nemp": num_emp,
                        "mid": mq_id,
                        "circ": circuito,
                        "fing": f_ing,
                        "cults": json.dumps(cultivos_list),
                        "rlid": rl_id,
                    },
                )
                stats["relaciones_actualizadas"] += 1
            else:
                await db.execute(
                    text(
                        """
                        INSERT INTO relaciones_laborales (
                            persona_id, empresa_id, sucursal_id, unidad_operativa_id,
                            numero_empleado, merqry_employee_id, circuito_pago,
                            puesto_nominal_id, fecha_ingreso, estatus,
                            multicultivo_habilitado, cultivos_autorizados
                        )
                        VALUES (
                            CAST(:pid AS uuid), :eid, :sid, :uoid,
                            :nemp, :mid, :circ,
                            :puesto_id, :fing, 'ACTIVO',
                            :multi, CAST(:cults AS jsonb)
                        )
                        """
                    ),
                    {
                        "pid": pid,
                        "eid": empresa_id,
                        "sid": sucursal_id,
                        "uoid": uo_id,
                        "nemp": num_emp,
                        "mid": mq_id,
                        "circ": circuito,
                        "puesto_id": puesto_default_id,
                        "fing": f_ing,
                        "multi": len(cultivos_list) > 1,
                        "cults": json.dumps(cultivos_list),
                    },
                )
                stats["relaciones_creadas"] += 1

            # Leer estado real final de la persona para el reporte exacto de faltantes
            p_now = (
                await db.execute(
                    text(
                        """
                        SELECT curp, rfc, nss, telefono, fecha_nacimiento,
                               contacto_emergencia_nombre, tipo_sangre
                        FROM personas WHERE id = CAST(:pid AS uuid)
                        """
                    ),
                    {"pid": pid},
                )
            ).mappings().first()

            faltan_esta: List[str] = []
            if not p_now["curp"]:
                faltan_esta.append("CURP" if not r["CURP"].strip() else f"PERMISO_EXTRANJERO({r['CURP'].strip()})")
                stats["faltan_curp"] += 1
            if not p_now["rfc"]:
                faltan_esta.append("RFC")
                stats["faltan_rfc"] += 1
            if circuito == "IMSS_MERQRY" and not p_now["nss"]:
                faltan_esta.append("NSS_IMSS")
                stats["faltan_nss_imss"] += 1
            if not p_now["telefono"]:
                faltan_esta.append("TELEFONO")
                stats["faltan_telefono"] += 1
            if not p_now["contacto_emergencia_nombre"] or not p_now["tipo_sangre"]:
                faltan_esta.append("CONTACTO_EMERGENCIA_Y_SANGRE")
                stats["faltan_emergencia_medicos"] += 1

            faltantes_rows.append(
                {
                    "empresa": clave_emp,
                    "id_merqry": mq_id,
                    "nombre": r["NOMBRE"],
                    "circuito": circuito,
                    "nomina": r["NOMINA"],
                    "puesto_funcional": r["PUESTO_FUNCIONAL"],
                    "departamento": r["DEPARTAMENTO"],
                    "curp": p_now["curp"] or "",
                    "rfc": p_now["rfc"] or "",
                    "nss": p_now["nss"] or "",
                    "telefono": p_now["telefono"] or "",
                    "fecha_nacimiento": str(p_now["fecha_nacimiento"] or ""),
                    "faltantes": " | ".join(faltan_esta) if faltan_esta else "COMPLETO",
                }
            )

        await db.commit()

    if out_faltantes and faltantes_rows:
        with open(out_faltantes, "w", newline="", encoding="utf-8-sig") as f:
            writer = csv.DictWriter(f, fieldnames=list(faltantes_rows[0].keys()))
            writer.writeheader()
            writer.writerows(faltantes_rows)

    return stats


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--csv", required=True)
    parser.add_argument("--completos", default=None)
    parser.add_argument("--out-faltantes", default=None)
    args = parser.parse_args()
    res = asyncio.run(run_import(args.csv, args.completos, args.out_faltantes))
    print(json.dumps(res, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
