import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload, UserCheck, Users } from "lucide-react";
import type { AuthSession } from "../types";

interface ImportResult {
  archivo: string;
  procesados: number;
  nuevos?: number;
  prospectos_nuevos?: number;
  actualizados: number;
  errores_count: number;
  errores: Array<{ fila: number; motivo: string }>;
}

function downloadTemplateCsv(filename: string, headers: string[], sampleRow: string[]) {
  const bom = "\uFEFF";
  const csv = `${bom}${headers.join(",")}\n${sampleRow.join(",")}\n`;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function RhImportadoresPanel({
  session,
  onGoToPipeline,
  onGoToPersonal,
}: {
  session: AuthSession;
  onGoToPipeline: () => void;
  onGoToPersonal: () => void;
}) {
  const [mqFile, setMqFile] = useState<File | null>(null);
  const [mqRes, setMqRes] = useState<ImportResult | null>(null);
  const [mqBusy, setMqBusy] = useState(false);

  const [efFile, setEfFile] = useState<File | null>(null);
  const [efRes, setEfRes] = useState<ImportResult | null>(null);
  const [efBusy, setEfBusy] = useState(false);

  const [err, setErr] = useState<string | null>(null);

  const handleImportMerqry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mqFile) return;
    setErr(null);
    setMqRes(null);
    setMqBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", mqFile);
      const resp = await fetch("/api/v1/rh/integral/importar/merqry-personal", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: fd,
      });
      const body = await resp.json();
      if (!resp.ok) throw new Error(body.detail || "Error importando archivo de Merqry RH.");
      setMqRes(body as ImportResult);
      setMqFile(null);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error importando personal Merqry.");
    } finally {
      setMqBusy(false);
    }
  };

  const handleImportEfectivo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!efFile) return;
    setErr(null);
    setEfRes(null);
    setEfBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", efFile);
      const resp = await fetch("/api/v1/rh/integral/importar/prospectos-efectivo", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: fd,
      });
      const body = await resp.json();
      if (!resp.ok) throw new Error(body.detail || "Error importando Excel de históricos en efectivo.");
      setEfRes(body as ImportResult);
      setEfFile(null);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error importando prospectos en efectivo.");
    } finally {
      setEfBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {err && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {err}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        {/* TARJETA 1: IMPORTADOR MERQRY RH (IMSS) */}
        <form
          onSubmit={handleImportMerqry}
          className="bg-white rounded-2xl border-2 border-emerald-200 p-5 space-y-3.5 flex flex-col justify-between"
        >
          <div className="space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-[10px] font-black">
                  CIRCUITO IMSS / MERQRY
                </span>
                <h3 className="text-sm font-black text-slate-900 mt-1 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-emerald-700" />
                  1. Importar Personal IMSS desde Merqry (.xlsx / .csv)
                </h3>
              </div>
              <button
                type="button"
                onClick={() =>
                  downloadTemplateCsv(
                    "Plantilla_Importacion_Merqry_RH.csv",
                    [
                      "NUMERO_EMPLEADO",
                      "NOMBRE_COMPLETO",
                      "CURP",
                      "RFC",
                      "NSS",
                      "EMPRESA",
                      "FECHA_INGRESO",
                      "CONTACTO_EMERGENCIA",
                      "TELEFONO_EMERGENCIA",
                      "ESTATUS",
                    ],
                    [
                      "NFA-0101",
                      "Juan Carlos Perez Lopez",
                      "PELJ900510HHGRRN01",
                      "PELJ900510AB1",
                      "12345678901",
                      "NFA",
                      "2026-01-15",
                      "Maria Lopez",
                      "7721234567",
                      "ACTIVO",
                    ]
                  )
                }
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold inline-flex items-center gap-1 shrink-0"
              >
                <Download className="w-3.5 h-3.5" /> Plantilla CSV
              </button>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Sube el listado exportado de Merqry RH en <strong>Excel (.xlsx) o CSV</strong>. Concilia estrictamente por{" "}
              <strong>CURP</strong> (sin duplicar personas), crea o actualiza RFC, NSS y contacto de emergencia y los deja activos en{" "}
              <strong>Administración de Personal (1 a 1)</strong> bajo circuito IMSS.
            </p>
            <input
              type="file"
              accept=".xlsx,.xlsm,.csv,text/csv"
              onChange={(e) => setMqFile(e.target.files?.[0] || null)}
              required
              className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 text-[11px]"
            />

            {mqRes && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 space-y-1.5">
                <div className="font-black text-emerald-950 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  Importación Merqry completada ({mqRes.procesados} filas)
                </div>
                <div className="text-[11px] text-emerald-900">
                  Nuevos: <strong>{mqRes.nuevos ?? 0}</strong> · Actualizados: <strong>{mqRes.actualizados}</strong> ·
                  Observaciones/Errores: <strong>{mqRes.errores_count}</strong>
                </div>
                {mqRes.errores.slice(0, 5).map((er, i) => (
                  <div key={i} className="text-[10px] text-rose-800">
                    Fila {er.fila}: {er.motivo}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={onGoToPersonal}
                  className="mt-1 px-3 py-1 rounded-lg bg-emerald-800 text-white font-bold text-[11px]"
                >
                  Ir a Administración de Personal (1 a 1) →
                </button>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={mqBusy}
            className="w-full py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold inline-flex items-center justify-center gap-1.5"
          >
            <Upload className="w-4 h-4" />
            {mqBusy ? "Importando..." : "Importar Personal IMSS de Merqry"}
          </button>
        </form>

        {/* TARJETA 2: IMPORTADOR HISTÓRICOS POR FUERA / EFECTIVO -> PROSPECTOS DE REINGRESO */}
        <form
          onSubmit={handleImportEfectivo}
          className="bg-white rounded-2xl border-2 border-amber-300 p-5 space-y-3.5 flex flex-col justify-between"
        >
          <div className="space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-950 text-[10px] font-black">
                  HISTÓRICO EFECTIVO → PROSPECTOS REINGRESO
                </span>
                <h3 className="text-sm font-black text-slate-900 mt-1 flex items-center gap-1.5">
                  <FileSpreadsheet className="w-4 h-4 text-amber-700" />
                  2. Importar Personal en Efectivo como Prospectos (.xlsx / .csv)
                </h3>
              </div>
              <button
                type="button"
                onClick={() =>
                  downloadTemplateCsv(
                    "Plantilla_Historico_Efectivo_Prospectos.csv",
                    [
                      "NOMBRE_COMPLETO",
                      "CURP",
                      "TELEFONO",
                      "LOCALIDAD",
                      "PUESTO",
                      "EMPRESA",
                      "ESCOLARIDAD",
                      "TRANSPORTE",
                      "VILLAS",
                      "EXPERIENCIA",
                    ],
                    [
                      "Maria Guadalupe Hernandez Cruz",
                      "HECM940812MGTLRR03",
                      "7725558899",
                      "Actopan",
                      "Cosechador",
                      "NFA",
                      "Secundaria",
                      "SI",
                      "NO",
                      "Cosecha frambuesa y arandano temporada 2025",
                    ]
                  )
                }
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold inline-flex items-center gap-1 shrink-0"
              >
                <Download className="w-3.5 h-3.5" /> Plantilla CSV
              </button>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Sube la hoja de Excel de quienes trabajaron por fuera / en efectivo en temporadas pasadas. Entran como{" "}
              <strong>Prospectos de Reingreso (en etapa DOCUMENTACIÓN)</strong> con su checklist digital listo para subir INE/CURP/Acta desde ahora y{" "}
              <strong>solo confirmar su contratación con 1 clic cuando lleguen a la temporada</strong>.
            </p>
            <input
              type="file"
              accept=".xlsx,.xlsm,.csv,text/csv"
              onChange={(e) => setEfFile(e.target.files?.[0] || null)}
              required
              className="w-full p-2.5 rounded-xl border border-amber-300 bg-amber-50/40 text-[11px]"
            />

            {efRes && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 space-y-1.5">
                <div className="font-black text-amber-950 flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-amber-700" />
                  Prospectos de Reingreso cargados ({efRes.procesados} filas)
                </div>
                <div className="text-[11px] text-amber-900">
                  Prospectos nuevos: <strong>{efRes.prospectos_nuevos ?? 0}</strong> · Actualizados:{" "}
                  <strong>{efRes.actualizados}</strong> · Errores: <strong>{efRes.errores_count}</strong>
                </div>
                {efRes.errores.slice(0, 5).map((er, i) => (
                  <div key={i} className="text-[10px] text-rose-800">
                    Fila {er.fila}: {er.motivo}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={onGoToPipeline}
                  className="mt-1 px-3 py-1 rounded-lg bg-amber-700 text-white font-bold text-[11px]"
                >
                  Ver Prospectos en Reclutamiento &amp; QR para subir docs / confirmar →
                </button>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={efBusy}
            className="w-full py-2.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-extrabold inline-flex items-center justify-center gap-1.5"
          >
            <Upload className="w-4 h-4" />
            {efBusy ? "Importando..." : "Importar como Prospectos de Temporada"}
          </button>
        </form>
      </div>
    </div>
  );
}
