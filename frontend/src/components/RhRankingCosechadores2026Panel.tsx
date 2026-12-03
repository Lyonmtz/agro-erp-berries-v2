import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Award,
  CalendarCheck,
  CheckCircle2,
  Download,
  ExternalLink,
  Phone,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Sun,
  UserCheck,
  UserPlus,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import { exportObjectsToCsv } from "../utils/exportCsv";
import { SectionGuide } from "./ui/UxHelpers";

interface Props {
  session: AuthSession;
  onOpenSolicitud?: (solicitudId: string) => void;
}

interface RankingItem {
  id: string;
  ranking_posicion: number;
  merqry_id: string | null;
  curp: string | null;
  curp_observacion: string | null;
  puesto_historico: string;
  es_abandono: boolean;
  nombre_completo: string;
  cajas_por_semana_json: Record<string, number>;
  total_cajas: number;
  semanas_activas: number;
  primera_semana: string | null;
  ultima_semana: string | null;
  promedio_semanal: number;
  mejor_semana: string | null;
  max_cajas_semana: number;
  domingos_trabajados: number;
  cajas_en_domingos: number;
  dias_trabajados_muestra: number;
  descansos_faltas_muestra: number;
  promedio_cajas_dia: number;
  cumple_meta_14_dia: boolean;
  score_recontratacion: number;
  recomendacion_rh: string;
  documentos_cargados: number;
  persona_id: string | null;
  solicitud_id: string | null;
  solicitud_folio: string | null;
  solicitud_estado: string | null;
  telefono: string;
  estatus_cruce: string;
  datos_faltantes_json: string[];
  prioridad_reclutamiento: string;
  notas_rh: string | null;
}

interface ResumenRanking {
  total_cosechadores: number;
  activos_en_plantilla: number;
  por_reclutar_estrellas: number;
  por_reclutar_total: number;
  trabajaron_domingos: number;
  alertas_abandono: number;
  faltan_datos: number;
  total_cajas_primocana: number;
  meta_tabulador_8h_cajas: number;
}

type Filtro = "TODOS" | "POR_RECLUTAR" | "DOMINGOS" | "ACTIVOS" | "CON_ABANDONO" | "FALTAN_DATOS";

export function RhRankingCosechadores2026Panel({ session, onOpenSolicitud }: Props) {
  const [filtro, setFiltro] = useState<Filtro>("POR_RECLUTAR");
  const [q, setQ] = useState("");
  const [items, setItems] = useState<RankingItem[]>([]);
  const [semanas, setSemanas] = useState<string[]>([]);
  const [resumen, setResumen] = useState<ResumenRanking | null>(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [editing, setEditing] = useState<RankingItem | null>(null);
  const [editTel, setEditTel] = useState("");
  const [editCurp, setEditCurp] = useState("");
  const [editNotas, setEditNotas] = useState("");
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const params = new URLSearchParams({ filtro });
      if (q.trim()) params.set("q", q.trim());
      const res = await apiRequest<{
        resumen: ResumenRanking;
        semanas_clave: string[];
        items: RankingItem[];
      }>(`/api/v1/rh/ranking-cosechadores-2026?${params.toString()}`, {
        token: session.access_token,
      });
      setResumen(res.resumen);
      setSemanas(res.semanas_clave ?? []);
      setItems(res.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando ranking de cosechadores 2026.");
    } finally {
      setLoading(false);
    }
  }, [session.access_token, filtro, q]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleOpenEdit = (item: RankingItem) => {
    setEditing(item);
    setEditTel(item.telefono && item.telefono !== "PENDIENTE" ? item.telefono : "");
    setEditCurp(item.curp ?? "");
    setEditNotas(item.notas_rh ?? "");
    setMsg(null);
    setErr(null);
  };

  const handleSaveEdit = async () => {
    if (!editing) return;
    setSaving(true);
    setErr(null);
    try {
      await apiRequest(`/api/v1/rh/ranking-cosechadores-2026/${editing.id}/completar-datos`, {
        method: "PATCH",
        token: session.access_token,
        body: {
          telefono: editTel.trim() || null,
          curp: editCurp.trim().toUpperCase() || null,
          notas_rh: editNotas.trim() || null,
        },
      });
      setMsg(`Datos actualizados para ${editing.nombre_completo}.`);
      setEditing(null);
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error guardando datos del cosechador.");
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const rows = items.map((i) => ({
      ranking_posicion: i.ranking_posicion,
      score_recontratacion: i.score_recontratacion,
      recomendacion_rh: i.recomendacion_rh,
      nombre_completo: i.nombre_completo,
      merqry_id: i.merqry_id ?? "",
      curp: i.curp ?? i.curp_observacion ?? "",
      telefono: i.telefono || "PENDIENTE",
      estatus_cruce: i.estatus_cruce,
      total_cajas: i.total_cajas,
      semanas_activas: i.semanas_activas,
      estancia: i.primera_semana && i.ultima_semana ? `${i.primera_semana}-${i.ultima_semana}` : "",
      promedio_semanal: i.promedio_semanal,
      promedio_cajas_dia: i.promedio_cajas_dia,
      cumple_meta_14: i.cumple_meta_14_dia ? "SI" : "NO",
      domingos_trabajados: i.domingos_trabajados,
      cajas_en_domingos: i.cajas_en_domingos,
      datos_faltantes: (i.datos_faltantes_json ?? []).join(" | "),
      solicitud_folio: i.solicitud_folio ?? "",
    }));
    const headers: { key: keyof (typeof rows)[number]; label: string }[] = [
      { key: "ranking_posicion", label: "Rank" },
      { key: "score_recontratacion", label: "Score RH (0-100)" },
      { key: "recomendacion_rh", label: "Recomendación RH" },
      { key: "nombre_completo", label: "Nombre" },
      { key: "merqry_id", label: "ID MerQry" },
      { key: "curp", label: "CURP" },
      { key: "telefono", label: "Teléfono" },
      { key: "estatus_cruce", label: "Estatus BD" },
      { key: "total_cajas", label: "Total Cajas 2026" },
      { key: "semanas_activas", label: "Semanas Duradas" },
      { key: "estancia", label: "Rango Semanas" },
      { key: "promedio_semanal", label: "Prom Cajas/Sem" },
      { key: "promedio_cajas_dia", label: "Prom Cajas/Día" },
      { key: "cumple_meta_14", label: "Cumple Meta 14/día" },
      { key: "domingos_trabajados", label: "Domingos Trab." },
      { key: "cajas_en_domingos", label: "Cajas en Domingos" },
      { key: "datos_faltantes", label: "Datos Faltantes" },
      { key: "solicitud_folio", label: "Folio Prospecto" },
    ];
    exportObjectsToCsv(`ranking_cosechadores_2026_${filtro.toLowerCase()}.csv`, headers, rows);
  };

  return (
    <div className="space-y-4">
      <SectionGuide
        title="Inteligencia de Recontratación · Ranking Cosechadores 2026"
        purpose="Prioriza llamadas a ex-cosechadores de Frambuesa 2026 según Score (0–100), estancia semanal, meta de 14 cajas/día y domingos trabajados."
        steps={[
          "Filtra en 'Por Reclutar (Score)' para ver primero a los candidatos LLAMAR YA (TOP) que no están activos.",
          "Usa 'Completar' para capturar teléfono, CURP o notas de llamada en 1 clic sin salir de la tabla.",
          "Abre 'Ficha' para subir documentos cifrados o usa 'Exportar Lista Llamadas CSV' para tu equipo de RH.",
        ]}
        tip="Los registros con badge rojo ABANDONO tienen Score 0/100 para evitar recontrataciones accidentales sin autorización."
      />
      {resumen && (
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
          <div className="bg-white rounded-2xl p-3 border border-slate-200 shadow-sm">
            <div className="text-[11px] font-bold text-slate-500 uppercase">Total Ranking</div>
            <div className="text-2xl font-black text-slate-900">{resumen.total_cosechadores}</div>
            <div className="text-[11px] text-slate-500">
              {resumen.total_cajas_primocana.toLocaleString("es-MX")} cajas
            </div>
          </div>
          <div className="bg-amber-50 rounded-2xl p-3 border border-amber-300 shadow-sm">
            <div className="text-[11px] font-bold text-amber-800 uppercase flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5" /> Llamar YA (Top)
            </div>
            <div className="text-2xl font-black text-amber-900">{resumen.por_reclutar_estrellas}</div>
            <div className="text-[11px] text-amber-700">de {resumen.por_reclutar_total} por reclutar</div>
          </div>
          <div className="bg-emerald-50 rounded-2xl p-3 border border-emerald-200 shadow-sm">
            <div className="text-[11px] font-bold text-emerald-800 uppercase flex items-center gap-1">
              <UserCheck className="w-3.5 h-3.5" /> Ya Activos
            </div>
            <div className="text-2xl font-black text-emerald-900">{resumen.activos_en_plantilla}</div>
            <div className="text-[11px] text-emerald-700">IMSS + Efectivo</div>
          </div>
          <div className="bg-orange-50 rounded-2xl p-3 border border-orange-200 shadow-sm">
            <div className="text-[11px] font-bold text-orange-800 uppercase flex items-center gap-1">
              <Sun className="w-3.5 h-3.5" /> Domingos
            </div>
            <div className="text-2xl font-black text-orange-900">{resumen.trabajaron_domingos}</div>
            <div className="text-[11px] text-orange-700">Trabajaron domingo</div>
          </div>
          <div className="bg-sky-50 rounded-2xl p-3 border border-sky-200 shadow-sm">
            <div className="text-[11px] font-bold text-sky-800 uppercase flex items-center gap-1">
              <UserPlus className="w-3.5 h-3.5" /> Faltan Datos
            </div>
            <div className="text-2xl font-black text-sky-900">{resumen.faltan_datos}</div>
            <div className="text-[11px] text-sky-700">Tel / CURP / Docs</div>
          </div>
          <div className="bg-rose-50 rounded-2xl p-3 border border-rose-200 shadow-sm">
            <div className="text-[11px] font-bold text-rose-800 uppercase flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" /> Abandono
            </div>
            <div className="text-2xl font-black text-rose-900">{resumen.alertas_abandono}</div>
            <div className="text-[11px] text-rose-700">No recomendables</div>
          </div>
        </div>
      )}

      {/* Filtros y acciones */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["POR_RECLUTAR", "Por Reclutar (Score)"],
              ["DOMINGOS", "Trabajaron Domingos"],
              ["ACTIVOS", "Ya Activos (56)"],
              ["TODOS", "Todos (96)"],
              ["FALTAN_DATOS", "Faltan Datos"],
              ["CON_ABANDONO", "Abandono (25)"],
            ] as [Filtro, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setFiltro(key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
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
              placeholder="Buscar nombre, CURP o ID..."
              className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs w-52"
            />
          </div>
          <button
            onClick={handleExportCsv}
            className="px-3 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 hover:bg-slate-900"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar Lista Llamadas CSV
          </button>
          <button
            onClick={() => void loadData()}
            className="p-1.5 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200"
            title="Recargar"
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
              <Phone className="w-4 h-4 text-sky-700" />
              Completar datos de contacto y expediente: {editing.nombre_completo}
            </h4>
            <button
              onClick={() => setEditing(null)}
              className="text-xs font-bold text-slate-500 hover:text-slate-800"
            >
              Cerrar
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Teléfono / WhatsApp</label>
              <input
                value={editTel}
                onChange={(e) => setEditTel(e.target.value)}
                placeholder="Ej. 7711234567"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">CURP (18 caracteres)</label>
              <input
                value={editCurp}
                onChange={(e) => setEditCurp(e.target.value.toUpperCase())}
                maxLength={18}
                placeholder="ABCD990101H..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Notas de seguimiento RH</label>
              <input
                value={editNotas}
                onChange={(e) => setEditNotas(e.target.value)}
                placeholder="Ej. Confirma asistencia para 15 dic..."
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
              onClick={() => void handleSaveEdit()}
              className="px-4 py-1.5 rounded-xl bg-sky-700 text-white text-xs font-bold flex items-center gap-1.5 hover:bg-sky-800 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? "Guardando..." : "Guardar en Prospecto y Ranking"}
            </button>
          </div>
        </div>
      )}

      {/* Tabla analítica */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600 uppercase">
              <th className="py-2.5 px-3">Rank / Score</th>
              <th className="py-2.5 px-3">Cosechador / ID / CURP</th>
              <th className="py-2.5 px-3">Decisión RH</th>
              <th className="py-2.5 px-3 text-right">Cajas / Día</th>
              <th className="py-2.5 px-3">Estancia &amp; Domingos</th>
              <th className="py-2.5 px-3">Últimas Semanas</th>
              <th className="py-2.5 px-3">Faltantes</th>
              <th className="py-2.5 px-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((item) => {
              const activeWeeks = semanas
                .map((s) => ({ s, v: Number(item.cajas_por_semana_json?.[s] ?? 0) }))
                .filter((w) => w.v > 0);
              return (
                <tr
                  key={item.id}
                  className={
                    item.es_abandono
                      ? "bg-rose-50/50 hover:bg-rose-50"
                      : item.recomendacion_rh === "LLAMAR_YA_TOP"
                      ? "bg-amber-50/40 hover:bg-amber-50/80"
                      : "hover:bg-slate-50"
                  }
                >
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <div className="font-black text-slate-900">#{item.ranking_posicion}</div>
                    <span
                      className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-black ${
                        item.score_recontratacion >= 70
                          ? "bg-emerald-700 text-white"
                          : item.score_recontratacion >= 45
                          ? "bg-sky-100 text-sky-900"
                          : item.score_recontratacion > 0
                          ? "bg-slate-200 text-slate-700"
                          : "bg-rose-200 text-rose-900"
                      }`}
                    >
                      {item.score_recontratacion}/100
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-bold text-slate-900">{item.nombre_completo}</div>
                    <div className="text-[11px] text-slate-500 flex flex-wrap gap-2">
                      {item.merqry_id && <span>ID: {item.merqry_id}</span>}
                      <span>{item.curp ?? item.curp_observacion ?? "Sin CURP"}</span>
                    </div>
                    {item.telefono && item.telefono !== "PENDIENTE" && (
                      <div className="text-[11px] text-emerald-700 font-bold">Tel: {item.telefono}</div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    {item.es_abandono ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-black">
                        <AlertTriangle className="w-3 h-3" /> ABANDONO
                      </span>
                    ) : item.persona_id ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                        <UserCheck className="w-3 h-3" /> YA ACTIVO
                      </span>
                    ) : item.recomendacion_rh === "LLAMAR_YA_TOP" ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-black">
                        <Award className="w-3 h-3" /> LLAMAR YA (TOP)
                      </span>
                    ) : item.recomendacion_rh === "LLAMAR_CONFIABLE" ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-100 text-sky-900 text-[10px] font-black">
                        <CalendarCheck className="w-3 h-3" /> CONFIABLE
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold">
                        EVALUAR ESTANCIA
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    <div className="font-black text-slate-900">
                      {item.total_cajas.toLocaleString("es-MX")} cjs
                    </div>
                    <div
                      className={`text-[11px] font-bold ${
                        item.cumple_meta_14_dia ? "text-emerald-700" : "text-slate-500"
                      }`}
                    >
                      {item.promedio_cajas_dia.toFixed(1)}/día {item.cumple_meta_14_dia ? "✓≥14" : ""}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <div className="text-[11px] font-bold text-slate-800">
                      {item.semanas_activas} sem{" "}
                      <span className="text-slate-400 font-normal">
                        ({item.primera_semana ?? "-"}→{item.ultima_semana ?? "-"})
                      </span>
                    </div>
                    {item.domingos_trabajados > 0 ? (
                      <span className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded bg-orange-100 text-orange-900 text-[10px] font-black">
                        <Sun className="w-3 h-3" /> {item.domingos_trabajados} dom ({Math.round(item.cajas_en_domingos)} cjs)
                      </span>
                    ) : (
                      <span className="text-[10px] text-slate-400">Sin domingo en muestra</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex flex-wrap gap-1 max-w-[200px]">
                      {activeWeeks.slice(-5).map((w) => (
                        <span
                          key={w.s}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                            w.s === item.mejor_semana
                              ? "bg-emerald-700 text-white font-bold"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {w.s}:{Math.round(w.v)}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    {(item.datos_faltantes_json ?? []).length === 0 ? (
                      <span className="text-[11px] font-bold text-emerald-700">Completo</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {item.datos_faltantes_json.map((f) => (
                          <span
                            key={f}
                            className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold"
                          >
                            {f}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
                    <button
                      onClick={() => handleOpenEdit(item)}
                      className="px-2 py-1 rounded-lg bg-sky-100 text-sky-800 hover:bg-sky-200 text-[11px] font-bold"
                    >
                      Completar
                    </button>
                    {item.solicitud_id && onOpenSolicitud && (
                      <button
                        onClick={() => onOpenSolicitud(item.solicitud_id!)}
                        className="px-2 py-1 rounded-lg bg-emerald-100 text-emerald-900 hover:bg-emerald-200 text-[11px] font-bold inline-flex items-center gap-1"
                        title="Abrir ficha de prospecto en Reclutamiento"
                      >
                        Ficha <ExternalLink className="w-3 h-3" />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {!loading && items.length === 0 && (
              <tr>
                <td colSpan={8} className="py-8 text-center text-slate-400 text-xs">
                  Sin cosechadores para el filtro seleccionado.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
