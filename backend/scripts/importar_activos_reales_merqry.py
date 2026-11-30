"""
Importador idempotente de Empleados ACTIVOS REALES desde exportación MerQry:
  - Fuente principal de vigencia: Personal BIO y Natural2.xlsx (hojas 'BIO' -> Emp 1 MerQry = PG BIO id 2,
    y 'Natural' -> Emp 2 MerQry = PG NFA id 1), filtrando PersonalEstatus = 'ACTIVO' y FechaBaja = NULL.
  - Fuente de enriquecimiento: empleados completos.xlsx (CURP, NSS, Nombre/Apellidos, Departamento, Puesto, FechaAlta, Teléfono).

Reglas estrictas:
  - Todos entran como CATÁLOGO REAL (es_sintetico = FALSE).
  - Todos entran en circuito IMSS_MERQRY (nunca se mezclan con ESPECIAL_CONTABILIDAD).
  - Mapeo invertido oficial: MerQry Emp 1 (BIO) -> PG empresa_id=2; MerQry Emp 2 (NFA) -> PG empresa_id=1.
  - Idempotente: si ya existe por merqry_employee_id o CURP, actualiza sin duplicar.

Uso:
  docker exec agro_v2_backend python scripts/importar_activos_reales_merqry.py \
      /tmp/personal_bio_nat.xlsx /tmp/empleados_completos.xlsx
"""

import asyncio
from datetime import date, datetime
import os
import re
import sys

import asyncpg
import openpyxl


def _clean_str(val) -> str:
    if val is None:
        return ""
    s = str(val).strip()
    return "" if s.upper() in ("NULL", "NONE", "N/A") else s


def _parse_date(val) -> date:
    if isinstance(val, datetime):
        return val.date()
    if isinstance(val, date):
        return val
    s = _clean_str(val)
    if not s:
        return date.today()
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d", "%d/%m/%Y"):
        try:
            return datetime.strptime(s[:19], fmt).date()
        except ValueError:
            pass
    m = re.match(r"(\d{2})/(\d{2})/(\d{4})", s)
    if m:
        return date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    return date.today()


def _split_name(full_name: str) -> tuple[str, str, str]:
    parts = [p for p in full_name.strip().split() if p]
    if len(parts) == 0:
        return ("SIN NOMBRE", "SIN APELLIDO", "")
    if len(parts) == 1:
        return (parts[0], "—", "")
    if len(parts) == 2:
        return (parts[0], parts[1], "")
    if len(parts) == 3:
        return (parts[0], parts[1], parts[2])
    return (" ".join(parts[:-2]), parts[-2], parts[-1])


def load_enrichment(path_completos: str) -> dict[str, dict]:
    wb = openpyxl.load_workbook(path_completos, read_only=True, data_only=True)
    ws = wb.active
    hdr = []
    out: dict[str, dict] = {}
    for i, row in enumerate(ws.iter_rows(values_only=True)):
        if i == 0:
            hdr = [str(x or "").strip().lower() for x in row]
            continue
        if not any(row):
            continue
        rec = {hdr[j]: row[j] for j in range(min(len(hdr), len(row)))}
        cid = _clean_str(rec.get("contacto"))
        if not cid:
            continue
        # Quitar decimales tipo '80001.0'
        if cid.endswith(".0"):
            cid = cid[:-2]
        out[cid] = {
            "nombre": _clean_str(rec.get("nombre")),
            "apellido_paterno": _clean_str(rec.get("apellidopaterno")),
            "apellido_materno": _clean_str(rec.get("apellidomaterno")),
            "departamento": _clean_str(rec.get("departamento")),
            "puesto": _clean_str(rec.get("puesto")),
            "nss": _clean_str(rec.get("nss")),
            "curp": _clean_str(rec.get("curp")).upper(),
            "telefono": _clean_str(rec.get("telefono") or rec.get("celular") or rec.get("tel")),
            "fecha_alta": rec.get("fechaalta"),
        }
    return out


async def import_activos(path_bio_nat: str, path_completos: str) -> None:
    enrich = load_enrichment(path_completos) if os.path.exists(path_completos) else {}
    wb = openpyxl.load_workbook(path_bio_nat, read_only=True, data_only=True)

    # Mapeo invertido oficial:
    #   Hoja 'BIO' (MerQry Empresa 1)     -> PG empresa_id=2 (BIO), sucursal=2, uo=4 (BIO-UO-ARAND)
    #   Hoja 'Natural' (MerQry Empresa 2) -> PG empresa_id=1 (NFA), sucursal=1, uo=3 (NFA-UO-FRAMB)
    sheet_cfg = [
        ("BIO", 2, 2, 4, "BIO"),
        ("Natural", 1, 1, 3, "NFA"),
    ]

    pg_url = os.environ["DATABASE_URL"].replace("+asyncpg", "")
    conn = await asyncpg.connect(pg_url)

    inserted = 0
    updated = 0
    by_empresa = {"BIO": 0, "NFA": 0}
    admin_cnt = 0
    oper_cnt = 0

    try:
        puesto_default_id = await conn.fetchval("SELECT id FROM puestos ORDER BY id LIMIT 1")
        for sheet_name, emp_id, suc_id, uo_id, clave_emp in sheet_cfg:
            if sheet_name not in wb.sheetnames:
                continue
            ws = wb[sheet_name]
            for i, row in enumerate(ws.iter_rows(values_only=True)):
                if i <= 5 or not any(row):
                    continue
                estatus_lit = _clean_str(row[3]).upper()
                fecha_baja = _clean_str(row[6]).upper()
                if estatus_lit != "ACTIVO" or fecha_baja != "":
                    continue

                mq_id = _clean_str(row[0])
                if mq_id.endswith(".0"):
                    mq_id = mq_id[:-2]
                full_name = _clean_str(row[1])
                enr = enrich.get(mq_id, {})

                if enr.get("nombre") and enr.get("apellido_paterno"):
                    nom = enr["nombre"]
                    ap_pat = enr["apellido_paterno"]
                    ap_mat = enr.get("apellido_materno") or None
                else:
                    nom, ap_pat, ap_mat_raw = _split_name(full_name)
                    ap_mat = ap_mat_raw or None

                curp = enr.get("curp") or None
                if curp and len(curp) != 18:
                    curp = None
                nss = enr.get("nss") or None
                tel = enr.get("telefono") or None
                f_ing = _parse_date(row[9] if len(row) > 9 and row[9] else row[4])
                depto_puesto = f"{enr.get('departamento', '')} {enr.get('puesto', '')}".upper()
                if any(k in depto_puesto for k in ("ADMIN", "CONTAB", "COORDINADOR", "GEREN", "RH", "SISTEMA", "JEFE")):
                    admin_cnt += 1
                else:
                    oper_cnt += 1

                num_emp = f"{clave_emp}-{mq_id}"
                qr_code = f"MQ-{clave_emp}-{mq_id}"

                # Buscar si ya existe por merqry_employee_id o por CURP
                existing_pid = await conn.fetchval(
                    """
                    SELECT persona_id::text
                    FROM relaciones_laborales
                    WHERE merqry_employee_id = $1 AND empresa_id = $2
                    LIMIT 1
                    """,
                    mq_id,
                    emp_id,
                )
                if not existing_pid and curp:
                    existing_pid = await conn.fetchval(
                        "SELECT id::text FROM personas WHERE curp = $1 LIMIT 1",
                        curp,
                    )

                if existing_pid:
                    pid = existing_pid
                    await conn.execute(
                        """
                        UPDATE personas
                           SET nombre = $1,
                               apellido_paterno = $2,
                               apellido_materno = COALESCE($3, apellido_materno),
                               nss = COALESCE($4, nss),
                               telefono = COALESCE($5, telefono),
                               es_sintetico = FALSE,
                               activo = TRUE,
                               actualizado_en = NOW()
                         WHERE id = CAST($6 AS uuid)
                        """,
                        nom, ap_pat, ap_mat, nss, tel, pid,
                    )
                    updated += 1
                else:
                    # Evitar colisión de CURP si ya estuviera en otra fila
                    if curp:
                        dup = await conn.fetchval("SELECT 1 FROM personas WHERE curp = $1", curp)
                        if dup:
                            curp = None
                    pid = await conn.fetchval(
                        """
                        INSERT INTO personas (
                            curp, nss, nombre, apellido_paterno, apellido_materno,
                            telefono, clave_interna_qr, activo, es_sintetico
                        ) VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, FALSE)
                        RETURNING id::text
                        """,
                        curp, nss, nom, ap_pat, ap_mat, tel, qr_code,
                    )
                    inserted += 1

                # Asegurar relación laboral ACTIVA en IMSS_MERQRY
                rl_exists = await conn.fetchval(
                    """
                    SELECT id::text
                    FROM relaciones_laborales
                    WHERE persona_id = CAST($1 AS uuid) AND empresa_id = $2
                    LIMIT 1
                    """,
                    pid,
                    emp_id,
                )
                if rl_exists:
                    await conn.execute(
                        """
                        UPDATE relaciones_laborales
                           SET estatus = 'ACTIVO',
                               merqry_employee_id = $1,
                               sucursal_id = $2,
                               unidad_operativa_id = $3,
                               actualizado_en = NOW()
                         WHERE id = CAST($4 AS uuid)
                        """,
                        mq_id, suc_id, uo_id, rl_exists,
                    )
                else:
                    await conn.execute(
                        """
                        INSERT INTO relaciones_laborales (
                            persona_id, empresa_id, sucursal_id, unidad_operativa_id,
                            numero_empleado, merqry_employee_id, circuito_pago,
                            puesto_nominal_id, fecha_ingreso, estatus
                        ) VALUES (
                            CAST($1 AS uuid), $2, $3, $4,
                            $5, $6, 'IMSS_MERQRY',
                            $7, $8, 'ACTIVO'
                        )
                        """,
                        pid, emp_id, suc_id, uo_id,
                        num_emp, mq_id, puesto_default_id, f_ing,
                    )

                by_empresa[clave_emp] += 1

        tot_reales = await conn.fetchval("SELECT COUNT(*) FROM personas WHERE activo = TRUE AND es_sintetico = FALSE")
        tot_sint = await conn.fetchval("SELECT COUNT(*) FROM personas WHERE activo = TRUE AND es_sintetico = TRUE")
        print("=== IMPORTACIÓN ACTIVOS REALES MERQRY COMPLETADA ===")
        print(f"  BIO (Emp 2 PG / Emp 1 MQ): {by_empresa['BIO']} activos")
        print(f"  NFA (Emp 1 PG / Emp 2 MQ): {by_empresa['NFA']} activos")
        print(f"  Total procesados         : {by_empresa['BIO'] + by_empresa['NFA']} (Nuevos: {inserted} | Actualizados: {updated})")
        print(f"  Clasificación estimada   : {admin_cnt} administrativos/staff | {oper_cnt} operativos/campo")
        print(f"  Estado en BD -> Personas REALES: {tot_reales} | Personas SINTÉTICAS: {tot_sint}")
    finally:
        await conn.close()


if __name__ == "__main__":
    p1 = sys.argv[1] if len(sys.argv) > 1 else "/tmp/personal_bio_nat.xlsx"
    p2 = sys.argv[2] if len(sys.argv) > 2 else "/tmp/empleados_completos.xlsx"
    asyncio.run(import_activos(p1, p2))
