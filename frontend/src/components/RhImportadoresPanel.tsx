import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Phone, Search, Upload, UserCheck, UserX, Users } from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";

interface ProspectoRow {
  id: string;
  folio: string;
  nombre_completo: string;
  curp: string | null;
  telefono: string | null;
  empresa_preferida: string;
  area_interes: string | null;
  puesto_nombre: string | null;
  experiencia_berries: string | null;
  estado: string;
}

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

  // Banco de prospectos de reingreso (seleccionar / quitar)
  const [prospectos, setProspectos] = useState<ProspectoRow[]>([]);
  const [resumenPros, setResumenPros] = useState<{
    total?: number;
    con_telefono?: number;
    seleccionados?: number;
    descartados?: number;
  }>({});
  const [qPros, setQPros] = useState("");
  const [soloTel, setSoloTel] = useState(false);
  const [estadoFiltro, setEstadoFiltro] = useState("");

  const loadProspectos = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (qPros.trim()) qs.set("q", qPros.trim());
      if (soloTel) qs.set("solo_con_telefono", "true");
      if (estadoFiltro) qs.set("estado", estadoFiltro);
      const res = await apiRequest<{ resumen: typeof resumenPros; items: ProspectoRow[] }>(
        `/api/v1/rh/integral/prospectos-reingreso?${qs.toString()}`,
        { token: session.access_token }
      );
      setProspectos(res.items || []);
      setResumenPros(res.resumen || {});
    } catch {
      // silencioso
    }
  }, [session.access_token, qPros, soloTel, estadoFiltro]);

  useEffect(() => {
    void loadProspectos();
  }, [loadProspectos]);

  const handleDecision = async (id: string, estado: "LISTO_CONTRATACION" | "DOCUMENTACION" | "DESCARTADO") => {
    try {
      await apiRequest(`/api/v1/rh/integral/prospectos-reingreso/${id}`, {
        method: "PATCH",
        token: session.access_token,
        body: { estado },
      });
      await loadProspectos();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error actualizando prospecto.");
    }
  };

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
      await loadProspectos();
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

      {/* BANCO DE PROSPECTOS DE REINGRESO (SELECCIONAR O QUITAR PARA ESTE CICLO) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <h4 className="font-extrabold text-slate-900">
              Banco de Prospectos Históricos / Reingreso ({resumenPros.total ?? 0} cargados · {resumenPros.con_telefono ?? 0} con teléfono ·{" "}
              <span className="text-emerald-800">{resumenPros.seleccionados ?? 0} seleccionados</span> ·{" "}
              <span className="text-rose-700">{resumenPros.descartados ?? 0} descartados</span>)
            </h4>
            <p className="text-[11px] text-slate-500">
              Compatible directo con <code>empleados completos.xlsx</code> y hojas de cosechadores. Selecciona a quién invitar al ciclo o descarta a quien ya no regresará.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                value={qPros}
                onChange={(e) => setQPros(e.target.value)}
                placeholder="Buscar nombre, CURP o tel..."
                className="pl-7 pr-2.5 py-1.5 rounded-lg border bg-white text-xs w-52"
              />
            </div>
            <label className="inline-flex items-center gap-1 font-bold text-slate-700">
              <input type="checkbox" checked={soloTel} onChange={(e) => setSoloTel(e.target.checked)} />
              Solo con teléfono
            </label>
            <select
              value={estadoFiltro}
              onChange={(e) => setEstadoFiltro(e.target.value)}
              className="rounded-lg border px-2 py-1.5 bg-white font-bold text-xs"
            >
              <option value="">Todos los estados</option>
              <option value="LISTO_CONTRATACION">Seleccionados para Ciclo</option>
              <option value="DOCUMENTACION">En Revisión / Prospecto</option>
              <option value="DESCARTADO">Descartados</option>
            </select>
          </div>
        </div>
        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-[10px] sticky top-0">
              <tr>
                <th className="px-3 py-2">Nombre / CURP</th>
                <th className="px-3 py-2">Teléfono</th>
                <th className="px-3 py-2">Empresa / Puesto</th>
                <th className="px-3 py-2">Historial / Notas</th>
                <th className="px-3 py-2">Estado</th>
                <th className="px-3 py-2 text-right">Seleccionar / Quitar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {prospectos.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2">
                    <div className="font-bold text-slate-900">{p.nombre_completo}</div>
                    <div className="text-[10px] font-mono text-slate-500">{p.curp || "Sin CURP"}</div>
                  </td>
                  <td className="px-3 py-2 font-mono">
                    {p.telefono && p.telefono !== "0000000000" ? (
                      <span className="inline-flex items-center gap-1 text-emerald-800 font-bold">
                        <Phone className="w-3 h-3" /> {p.telefono}
                      </span>
                    ) : (
                      <span className="text-slate-400">Sin tel.</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <span className="font-bold">{p.empresa_preferida}</span>
                    <div className="text-[10px] text-slate-500">{p.puesto_nombre || p.area_interes || "Cosecha"}</div>
                  </td>
                  <td className="px-3 py-2 text-[11px] text-slate-600 max-w-xs truncate" title={p.experiencia_berries || ""}>
                    {p.experiencia_berries || "—"}
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                        p.estado === "LISTO_CONTRATACION"
                          ? "bg-emerald-100 text-emerald-900"
                          : p.estado === "DESCARTADO"
                          ? "bg-rose-100 text-rose-900"
                          : "bg-amber-100 text-amber-900"
                      }`}
                    >
                      {p.estado === "LISTO_CONTRATACION" ? "SELECCIONADO" : p.estado}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right space-x-1 whitespace-nowrap">
                    {p.estado !== "LISTO_CONTRATACION" && (
                      <button
                        type="button"
                        onClick={() => void handleDecision(p.id, "LISTO_CONTRATACION")}
                        className="px-2 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-1"
                      >
                        <UserCheck className="w-3 h-3" /> Seleccionar
                      </button>
                    )}
                    {p.estado !== "DESCARTADO" && (
                      <button
                        type="button"
                        onClick={() => void handleDecision(p.id, "DESCARTADO")}
                        className="px-2 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-900 font-bold inline-flex items-center gap-1"
                      >
                        <UserX className="w-3 h-3" /> Quitar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {prospectos.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                    Sube <code>empleados completos.xlsx</code> o tu hoja de cosechadores históricos arriba para llenar el banco de prospectos.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
