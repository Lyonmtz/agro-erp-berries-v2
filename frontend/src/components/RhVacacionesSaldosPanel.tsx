import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Download,
  RefreshCw,
  Save,
  Search,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import { exportObjectsToCsv } from "../utils/exportCsv";
import { SectionGuide } from "./ui/UxHelpers";

interface Props {
  session: AuthSession;
}

interface VacItem {
  id: string;
  empresa_clave: string;
  merqry_id: string | null;
  nombre_completo: string;
  puesto: string | null;
  area: string | null;
  fecha_ingreso_especial: string | null;
  fecha_baja_especial: string | null;
  dias_pendientes_especial: number;
  dias_tomados_especial: number;
  saldo_especial: number;
  fecha_alta_imss: string | null;
  dias_pendientes_imss: number;
  dias_tomados_imss: number;
  saldo_imss: number;
  es_proporcional_imss: boolean;
  origen_carga: string;
  notas: string | null;
}

interface VacResumen {
  total_personas: number;
  saldo_total_imss: number;
  saldo_total_especial: number;
  con_saldo_especial: number;
  proporcionales_imss: number;
}

type FiltroVac = "TODOS" | "CON_ESPECIAL" | "CON_IMSS" | "PROPORCIONAL";

export function RhVacacionesSaldosPanel({ session }: Props) {
  const [filtro, setFiltro] = useState<FiltroVac>("TODOS");
  const [empresaFiltro, setEmpresaFiltro] = useState<"TODAS" | "BIO" | "NFA">("TODAS");
  const [q, setQ] = useState("");
  const [items, setItems] = useState<VacItem[]>([]);
  const [resumen, setResumen] = useState<VacResumen | null>(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [editing, setEditing] = useState<VacItem | null>(null);
  const [tomImss, setTomImss] = useState("0");
  const [tomEsp, setTomEsp] = useState("0");
  const [notas, setNotas] = useState("");
  const [saving, setSaving] = useState(false);

  const visibleItems =
    empresaFiltro === "TODAS"
      ? items
      : items.filter((i) => i.empresa_clave === empresaFiltro);

  const addQuickDays = (which: "imss" | "esp", delta: number) => {
    if (which === "imss") {
      const next = Math.max(0, (Number(tomImss) || 0) + delta);
      setTomImss(String(next));
    } else {
      const next = Math.max(0, (Number(tomEsp) || 0) + delta);
      setTomEsp(String(next));
    }
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const params = new URLSearchParams({ filtro });
      if (q.trim()) params.set("q", q.trim());
      const res = await apiRequest<{ resumen: VacResumen; items: VacItem[] }>(
        `/api/v1/rh/vacaciones-saldos?${params.toString()}`,
        { token: session.access_token }
      );
      setResumen(res.resumen);
      setItems(res.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando saldos de vacaciones.");
    } finally {
      setLoading(false);
    }
  }, [session.access_token, filtro, q]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleOpenEdit = (item: VacItem) => {
    setEditing(item);
    setTomImss(String(item.dias_tomados_imss));
    setTomEsp(String(item.dias_tomados_especial));
    setNotas(item.notas ?? "");
    setMsg(null);
    setErr(null);
  };

  const handleSave = async () => {
    if (!editing) return;
    setSaving(true);
    setErr(null);
    try {
      await apiRequest(`/api/v1/rh/vacaciones-saldos/${editing.id}/registrar-goce`, {
        method: "PATCH",
        token: session.access_token,
        body: {
          dias_tomados_imss: Number(tomImss) || 0,
          dias_tomados_especial: Number(tomEsp) || 0,
          notas: notas.trim() || null,
        },
      });
      setMsg(`Saldos actualizados para ${editing.nombre_completo}.`);
      setEditing(null);
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error actualizando vacaciones.");
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const rows = items.map((i) => ({
      empresa: i.empresa_clave,
      id: i.merqry_id ?? "",
      nombre: i.nombre_completo,
      puesto: i.puesto ?? "",
      area: i.area ?? "",
      ingreso_especial: i.fecha_ingreso_especial ?? "",
      baja_especial: i.fecha_baja_especial ?? "",
      saldo_especial: i.saldo_especial,
      alta_imss: i.fecha_alta_imss ?? "",
      saldo_imss: i.es_proporcional_imss ? "PROPORCIONAL" : i.saldo_imss,
      notas: i.notas ?? "",
    }));
    const headers: { key: keyof (typeof rows)[number]; label: string }[] = [
      { key: "empresa", label: "Empresa" },
      { key: "id", label: "ID" },
      { key: "nombre", label: "Nombre" },
      { key: "puesto", label: "Puesto" },
      { key: "area", label: "Área" },
      { key: "ingreso_especial", label: "Ingreso Especial" },
      { key: "baja_especial", label: "Baja Especial" },
      { key: "saldo_especial", label: "Días Pend. Especial" },
      { key: "alta_imss", label: "Alta IMSS" },
      { key: "saldo_imss", label: "Días Pend. IMSS" },
      { key: "notas", label: "Notas" },
    ];
    exportObjectsToCsv(`saldos_vacaciones_imss_especial_${filtro.toLowerCase()}.csv`, headers, rows);
  };

  return (
    <div className="space-y-4">
      <SectionGuide
        title="Control de Vacaciones · Nómina IMSS vs Efectivo Especial"
        purpose="Lleva por separado los días de vacaciones de Nómina IMSS y los de Efectivo Especial, sin mezclarlos nunca (incluso si la persona cambió de Efectivo a IMSS)."
        steps={[
          "Usa las tarjetas de colores o el buscador para encontrar al trabajador.",
          "Haz clic en 'Registrar días' y usa los botones +1, +2 o +3 días para descontar vacaciones sin hacer cuentas mentales.",
          "Descarga el archivo Excel/CSV cuando necesites enviarlo a Contabilidad.",
        ]}
      />
      {resumen && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => setFiltro("TODOS")}
            className={`text-left bg-white rounded-2xl p-3 border shadow-sm transition ${
              filtro === "TODOS"
                ? "border-slate-800 ring-2 ring-slate-400"
                : "border-slate-200 hover:border-slate-400"
            }`}
          >
            <div className="text-[11px] font-bold text-slate-500 uppercase">Personas en Control</div>
            <div className="text-2xl font-black text-slate-900">{resumen.total_personas}</div>
            <div className="text-[11px] text-slate-500">Clic para ver todos</div>
          </button>
          <button
            type="button"
            onClick={() => setFiltro(filtro === "CON_IMSS" ? "TODOS" : "CON_IMSS")}
            className={`text-left bg-emerald-50 rounded-2xl p-3 border shadow-sm transition ${
              filtro === "CON_IMSS"
                ? "border-emerald-600 ring-2 ring-emerald-400"
                : "border-emerald-200 hover:border-emerald-400"
            }`}
          >
            <div className="text-[11px] font-bold text-emerald-800 uppercase">Días Pendientes IMSS</div>
            <div className="text-2xl font-black text-emerald-900">{resumen.saldo_total_imss} días</div>
            <div className="text-[11px] text-emerald-700">+ {resumen.proporcionales_imss} proporcionales (&lt;1 año)</div>
          </button>
          <button
            type="button"
            onClick={() => setFiltro(filtro === "CON_ESPECIAL" ? "TODOS" : "CON_ESPECIAL")}
            className={`text-left bg-amber-50 rounded-2xl p-3 border shadow-sm transition ${
              filtro === "CON_ESPECIAL"
                ? "border-amber-600 ring-2 ring-amber-400"
                : "border-amber-300 hover:border-amber-500"
            }`}
          >
            <div className="text-[11px] font-bold text-amber-800 uppercase">Días Pendientes Especial</div>
            <div className="text-2xl font-black text-amber-900">{resumen.saldo_total_especial} días</div>
            <div className="text-[11px] text-amber-700">{resumen.con_saldo_especial} personas con saldo</div>
          </button>
          <div className="bg-sky-50 rounded-2xl p-3 border border-sky-200 shadow-sm">
            <div className="text-[11px] font-bold text-sky-800 uppercase">Regla Contable</div>
            <div className="text-sm font-black text-sky-950 mt-1">IMSS ≠ ESPECIAL</div>
            <div className="text-[11px] text-sky-700">Nunca se mezclan ambos saldos</div>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["TODOS", "Todos"],
              ["CON_ESPECIAL", "Con Saldo Especial"],
              ["CON_IMSS", "Con Saldo IMSS"],
              ["PROPORCIONAL", "Proporcional (<1 año IMSS)"],
            ] as [FiltroVac, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setFiltro(key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                filtro === key
                  ? "bg-emerald-800 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={empresaFiltro}
            onChange={(e) => setEmpresaFiltro(e.target.value as "TODAS" | "BIO" | "NFA")}
            className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-bold bg-white"
          >
            <option value="TODAS">Todas empresas</option>
            <option value="BIO">Solo BIO</option>
            <option value="NFA">Solo NFA</option>
          </select>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar nombre, ID o área..."
              className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs w-52"
            />
          </div>
          <button
            onClick={handleExportCsv}
            className="px-3 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 hover:bg-slate-900"
          >
            <Download className="w-3.5 h-3.5" />
            Descargar Excel/CSV
          </button>
          <button
            onClick={() => void loadData()}
            className="p-1.5 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200"
            title="Actualizar"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {err}
        </div>
      )}

      {editing && (
        <div className="bg-sky-50 border-2 border-sky-400 rounded-2xl p-4 space-y-3 shadow-sm">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-black text-sky-950 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-sky-700" />
              Registrar vacaciones tomadas: {editing.nombre_completo}
            </h4>
            <button onClick={() => setEditing(null)} className="text-xs font-bold text-slate-500 hover:text-slate-800">
              Cerrar
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Bloque IMSS */}
            <div className="bg-white rounded-xl p-3 border border-emerald-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-emerald-900">Nómina IMSS</span>
                <span className="text-[11px] font-bold text-emerald-700">
                  Nuevo saldo:{" "}
                  <strong>
                    {Math.max(0, editing.dias_pendientes_imss - (Number(tomImss) || 0))} días
                  </strong>
                </span>
              </div>
              <div className="text-[11px] text-slate-500">
                Base disponible: <strong>{editing.dias_pendientes_imss} d</strong> · Ya tomados:{" "}
                <strong>{editing.dias_tomados_imss} d</strong>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[1, 2, 3, 6].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => addQuickDays("imss", d)}
                    className="px-2 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-[11px] font-bold"
                  >
                    +{d}d
                  </button>
                ))}
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={tomImss}
                  onChange={(e) => setTomImss(e.target.value)}
                  className="w-20 px-2 py-1 rounded-lg border border-slate-300 text-xs font-mono text-right bg-white"
                  title="Total acumulado de días tomados IMSS"
                />
                <span className="text-[10px] text-slate-500">días tomados</span>
              </div>
            </div>

            {/* Bloque Especial */}
            <div className="bg-white rounded-xl p-3 border border-amber-300 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-amber-900">Efectivo Especial</span>
                <span className="text-[11px] font-bold text-amber-800">
                  Nuevo saldo:{" "}
                  <strong>
                    {Math.max(0, editing.dias_pendientes_especial - (Number(tomEsp) || 0))} días
                  </strong>
                </span>
              </div>
              <div className="text-[11px] text-slate-500">
                Base disponible: <strong>{editing.dias_pendientes_especial} d</strong> · Ya tomados:{" "}
                <strong>{editing.dias_tomados_especial} d</strong>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[1, 2, 3, 6].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => addQuickDays("esp", d)}
                    className="px-2 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 text-[11px] font-bold"
                  >
                    +{d}d
                  </button>
                ))}
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={tomEsp}
                  onChange={(e) => setTomEsp(e.target.value)}
                  className="w-20 px-2 py-1 rounded-lg border border-slate-300 text-xs font-mono text-right bg-white"
                  title="Total acumulado de días tomados Especial"
                />
                <span className="text-[10px] text-slate-500">días tomados</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              placeholder="Nota (ej. Tomó 2 días del 10 al 11 de dic, autorizado por supervisión)..."
              className="flex-1 min-w-[240px] px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
            />
            <div className="flex gap-2">
              <button
                onClick={() => setEditing(null)}
                className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-700"
              >
                Cancelar
              </button>
              <button
                disabled={saving}
                onClick={() => void handleSave()}
                className="px-4 py-1.5 rounded-xl bg-sky-700 text-white text-xs font-bold flex items-center gap-1.5 hover:bg-sky-800 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? "Guardando..." : "Guardar Vacaciones"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600 uppercase">
              <th className="py-2.5 px-3">Emp / ID</th>
              <th className="py-2.5 px-3">Trabajador / Área / Notas</th>
              <th className="py-2.5 px-3">Periodo Especial</th>
              <th className="py-2.5 px-3 text-right">Saldo Especial</th>
              <th className="py-2.5 px-3">Alta IMSS</th>
              <th className="py-2.5 px-3 text-right">Saldo IMSS</th>
              <th className="py-2.5 px-3 text-right">Acción</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibleItems.map((i) => (
              <tr key={i.id} className="hover:bg-slate-50">
                <td className="py-2.5 px-3 whitespace-nowrap">
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 font-bold text-[10px]">{i.empresa_clave}</span>
                  <div className="text-[11px] text-slate-500 mt-0.5">{i.merqry_id ?? "—"}</div>
                </td>
                <td className="py-2.5 px-3">
                  <div className="font-bold text-slate-900">{i.nombre_completo}</div>
                  <div className="text-[11px] text-slate-500">
                    {i.puesto ?? "—"} {i.area ? `• ${i.area}` : ""}
                  </div>
                  {i.notas && (
                    <div className="text-[10px] text-sky-800 bg-sky-50 inline-block px-1.5 py-0.5 rounded mt-0.5">
                      Nota: {i.notas}
                    </div>
                  )}
                </td>
                <td className="py-2.5 px-3 text-[11px] text-slate-600 whitespace-nowrap">
                  {i.fecha_ingreso_especial ? `${i.fecha_ingreso_especial} → ${i.fecha_baja_especial ?? "Activo"}` : "—"}
                </td>
                <td className="py-2.5 px-3 text-right whitespace-nowrap">
                  {i.saldo_especial > 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-black">
                      {i.saldo_especial} d
                    </span>
                  ) : (
                    <span className="text-slate-400">0</span>
                  )}
                </td>
                <td className="py-2.5 px-3 text-[11px] text-slate-600 whitespace-nowrap">
                  {i.fecha_alta_imss ?? "—"}
                </td>
                <td className="py-2.5 px-3 text-right whitespace-nowrap">
                  {i.es_proporcional_imss ? (
                    <span
                      className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-900 font-bold text-[10px]"
                      title="Menos de 1 año en IMSS: se calcula proporcional"
                    >
                      Proporcional (&lt;1 año)
                    </span>
                  ) : i.saldo_imss > 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 font-black">
                      {i.saldo_imss} d
                    </span>
                  ) : (
                    <span className="text-slate-400">0</span>
                  )}
                </td>
                <td className="py-2.5 px-3 text-right">
                  <button
                    onClick={() => handleOpenEdit(i)}
                    className="px-2.5 py-1 rounded-lg bg-sky-100 text-sky-800 hover:bg-sky-200 text-[11px] font-bold"
                  >
                    Registrar días
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
