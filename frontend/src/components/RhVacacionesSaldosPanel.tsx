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
        title="Control de Vacaciones · IMSS vs Especial (Efectivo)"
        purpose="Lleva los saldos de vacaciones separados por circuito contable, incluyendo personal que transitó de Efectivo a IMSS."
        steps={[
          "Filtra por 'Con Saldo Especial', 'Con Saldo IMSS' o 'Proporcional IMSS' según el pago a revisar.",
          "Haz clic en 'Goce / Ajuste' para descontar días tomados en cada circuito de forma independiente.",
          "Exporta el CSV para conciliar con Contabilidad antes de emitir finiquitos o pagos de prima.",
        ]}
      />
      {resumen && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl p-3 border border-slate-200 shadow-sm">
            <div className="text-[11px] font-bold text-slate-500 uppercase">Trabajadores en Control</div>
            <div className="text-2xl font-black text-slate-900">{resumen.total_personas}</div>
            <div className="text-[11px] text-slate-500">Transiciones + Empaque</div>
          </div>
          <div className="bg-emerald-50 rounded-2xl p-3 border border-emerald-200 shadow-sm">
            <div className="text-[11px] font-bold text-emerald-800 uppercase">Saldo Circuito IMSS</div>
            <div className="text-2xl font-black text-emerald-900">{resumen.saldo_total_imss} días</div>
            <div className="text-[11px] text-emerald-700">+ {resumen.proporcionales_imss} proporcionales</div>
          </div>
          <div className="bg-amber-50 rounded-2xl p-3 border border-amber-300 shadow-sm">
            <div className="text-[11px] font-bold text-amber-800 uppercase">Saldo Circuito Especial</div>
            <div className="text-2xl font-black text-amber-900">{resumen.saldo_total_especial} días</div>
            <div className="text-[11px] text-amber-700">{resumen.con_saldo_especial} personas con saldo</div>
          </div>
          <div className="bg-sky-50 rounded-2xl p-3 border border-sky-200 shadow-sm">
            <div className="text-[11px] font-bold text-sky-800 uppercase">Separación Contable</div>
            <div className="text-sm font-black text-sky-950 mt-1">IMSS ≠ ESPECIAL</div>
            <div className="text-[11px] text-sky-700">Aislamiento estricto por circuito</div>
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
              ["PROPORCIONAL", "Proporcional IMSS"],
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
            Exportar CSV
          </button>
          <button
            onClick={() => void loadData()}
            className="p-1.5 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200"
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
        <div className="bg-sky-50 border border-sky-300 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-black text-sky-950 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-sky-700" />
              Registrar días gozados / ajuste: {editing.nombre_completo}
            </h4>
            <button onClick={() => setEditing(null)} className="text-xs font-bold text-slate-500">
              Cerrar
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Días tomados IMSS (pendiente base: {editing.dias_pendientes_imss})
              </label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={tomImss}
                onChange={(e) => setTomImss(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Días tomados Especial (pendiente base: {editing.dias_pendientes_especial})
              </label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={tomEsp}
                onChange={(e) => setTomEsp(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Notas RH</label>
              <input
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                placeholder="Ej. Tomó 2 días en nov 2026"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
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
              {saving ? "Guardando..." : "Guardar Saldo"}
            </button>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600 uppercase">
              <th className="py-2.5 px-3">Emp / ID</th>
              <th className="py-2.5 px-3">Trabajador / Área</th>
              <th className="py-2.5 px-3">Periodo Especial</th>
              <th className="py-2.5 px-3 text-right">Saldo Especial</th>
              <th className="py-2.5 px-3">Alta IMSS</th>
              <th className="py-2.5 px-3 text-right">Saldo IMSS</th>
              <th className="py-2.5 px-3 text-right">Acción</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((i) => (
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
                    <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-900 font-bold text-[10px]">
                      PROPORCIONAL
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
                    className="px-2 py-1 rounded-lg bg-sky-100 text-sky-800 hover:bg-sky-200 text-[11px] font-bold"
                  >
                    Goce / Ajuste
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
