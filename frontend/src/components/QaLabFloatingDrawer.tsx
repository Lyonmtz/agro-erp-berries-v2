import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  FlaskConical,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";

interface QaItem {
  id: number;
  codigo: string;
  area_codigo: string;
  area_nombre: string;
  titulo: string;
  criterio_prueba: string;
  prueba_auto_ok: boolean;
  prueba_manual_ok: boolean;
  notas: string | null;
  validado_por: string | null;
  validado_en: string | null;
}

interface QaArea {
  area_orden: number;
  area_codigo: string;
  area_nombre: string;
  total: number;
  auto_ok: number;
  manual_ok: number;
  porcentaje_manual: number;
  items: QaItem[];
}

interface QaChecklistResp {
  total_pasos: number;
  manual_completados: number;
  auto_completados: number;
  porcentaje_global: number;
  areas: QaArea[];
}

interface PersonaClasif {
  persona_id: string;
  nombre_completo: string;
  curp: string | null;
  es_sintetico: boolean;
  numero_empleado: string | null;
  circuito_pago: string | null;
  empresa_clave: string | null;
  tiene_nip: boolean;
}

export const QaLabFloatingDrawer: React.FC<{ session: AuthSession }> = ({ session }) => {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"checklist" | "personas">("checklist");
  const [data, setData] = useState<QaChecklistResp | null>(null);
  const [selectedArea, setSelectedArea] = useState<string>("TODAS");
  const [personas, setPersonas] = useState<{ reales: number; sinteticos: number; items: PersonaClasif[] }>({
    reales: 0,
    sinteticos: 0,
    items: [],
  });
  const [personaFilter, setPersonaFilter] = useState<"TODOS" | "REALES" | "SINTETICOS">("TODOS");
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [showAdd, setShowAdd] = useState(false);
  const [newArea, setNewArea] = useState("RH_ALTAS");
  const [newTitulo, setNewTitulo] = useState("");
  const [newCriterio, setNewCriterio] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadChecklist = useCallback(async () => {
    try {
      const res = await apiRequest<QaChecklistResp>("/api/v1/qa-lab/checklist", {
        token: session.access_token,
      });
      setData(res);
    } catch {
      // Silencioso si está offline
    }
  }, [session.access_token]);

  const loadPersonas = useCallback(async () => {
    try {
      const res = await apiRequest<{ reales: number; sinteticos: number; items: PersonaClasif[] }>(
        "/api/v1/qa-lab/personas-clasificacion",
        { token: session.access_token }
      );
      setPersonas(res);
    } catch {
      // Silencioso si está offline
    }
  }, [session.access_token]);

  useEffect(() => {
    void loadChecklist();
  }, [loadChecklist]);

  useEffect(() => {
    if (open && tab === "personas") {
      void loadPersonas();
    }
  }, [open, tab, loadPersonas]);

  const handleToggleManual = async (item: QaItem) => {
    setErr(null);
    try {
      await apiRequest(`/api/v1/qa-lab/checklist/${item.codigo}`, {
        method: "PATCH",
        token: session.access_token,
        body: {
          prueba_manual_ok: !item.prueba_manual_ok,
          notas: noteDrafts[item.codigo] ?? item.notas ?? undefined,
        },
      });
      await loadChecklist();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error actualizando paso QA.");
    }
  };

  const handleSaveNota = async (item: QaItem) => {
    const txt = noteDrafts[item.codigo];
    if (txt === undefined) return;
    try {
      await apiRequest(`/api/v1/qa-lab/checklist/${item.codigo}`, {
        method: "PATCH",
        token: session.access_token,
        body: { notas: txt },
      });
      setMsg(`Nota guardada en "${item.titulo}".`);
      await loadChecklist();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error guardando nota.");
    }
  };

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitulo.trim() || !newCriterio.trim()) return;
    setErr(null);
    try {
      await apiRequest("/api/v1/qa-lab/checklist", {
        method: "POST",
        token: session.access_token,
        body: { area_codigo: newArea, titulo: newTitulo.trim(), criterio_prueba: newCriterio.trim() },
      });
      setNewTitulo("");
      setNewCriterio("");
      setShowAdd(false);
      setMsg("Punto de verificación agregado.");
      await loadChecklist();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error creando paso QA.");
    }
  };

  const handleToggleClasif = async (p: PersonaClasif) => {
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/qa-lab/personas/${p.persona_id}/clasificacion`, {
        method: "PATCH",
        token: session.access_token,
        body: { es_sintetico: !p.es_sintetico },
      });
      setMsg(
        `${p.nombre_completo} marcado como ${!p.es_sintetico ? "SINTÉTICO (ensayo)" : "CATÁLOGO REAL (se migra a Producción)"}.`
      );
      await loadPersonas();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cambiando clasificación.");
    }
  };

  const handleDeleteSintetico = async (p: PersonaClasif) => {
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/qa-lab/personas/${p.persona_id}`, {
        method: "DELETE",
        token: session.access_token,
      });
      setMsg(`Persona sintética "${p.nombre_completo}" eliminada.`);
      await loadPersonas();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error eliminando persona sintética.");
    }
  };

  const pct = data?.porcentaje_global ?? 0;
  const visibleAreas = (data?.areas ?? []).filter(
    (a) => selectedArea === "TODAS" || a.area_codigo === selectedArea
  );
  const visiblePersonas = personas.items.filter((p) => {
    if (personaFilter === "REALES") return !p.es_sintetico;
    if (personaFilter === "SINTETICOS") return p.es_sintetico;
    return true;
  });

  return (
    <>
      {/* Botón flotante persistente en esquina inferior derecha */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-16 lg:bottom-5 right-4 z-40 px-4 py-2.5 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shadow-xl border-2 border-amber-700 flex items-center gap-2 transition active:scale-95"
        title="Abrir Control de Pruebas QA (Laboratorio)"
      >
        <FlaskConical className="w-4 h-4" />
        <span>
          QA Lab · {pct}% ({data?.manual_completados ?? 0}/{data?.total_pasos ?? 0})
        </span>
      </button>

      {/* Cajón lateral flotante sin perder la pantalla actual */}
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end pointer-events-none">
          <div
            className="fixed inset-0 bg-slate-950/30 pointer-events-auto"
            onClick={() => setOpen(false)}
          />
          <div className="relative w-full max-w-xl bg-white h-full shadow-2xl border-l-4 border-amber-500 flex flex-col pointer-events-auto">
            {/* Encabezado */}
            <div className="bg-amber-500 text-slate-950 px-4 py-3 flex items-center justify-between">
              <div>
                <div className="font-black text-sm flex items-center gap-1.5">
                  <ClipboardCheck className="w-4 h-4" />
                  Control de Pruebas QA · Laboratorio → Producción
                </div>
                <div className="text-[11px] font-bold">
                  Avance Manual Real: {pct}% ({data?.manual_completados ?? 0} de {data?.total_pasos ?? 0} pasos cerrados)
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void loadChecklist();
                    if (tab === "personas") void loadPersonas();
                  }}
                  className="p-1.5 rounded-lg bg-amber-600/30 hover:bg-amber-600/50"
                  title="Refrescar"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="p-1.5 rounded-lg bg-slate-950 text-white hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Barra de progreso global */}
            <div className="px-4 py-2 bg-amber-50 border-b border-amber-200">
              <div className="h-2.5 w-full rounded-full bg-amber-200 overflow-hidden">
                <div
                  className="h-full bg-emerald-600 transition-all"
                  style={{ width: `${Math.min(100, pct)}%` }}
                />
              </div>
              <div className="flex gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => setTab("checklist")}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 ${
                    tab === "checklist" ? "bg-slate-900 text-white" : "bg-white text-slate-700 border border-slate-300"
                  }`}
                >
                  <ClipboardCheck className="w-3.5 h-3.5" /> Checklist por Área ({pct}%)
                </button>
                <button
                  type="button"
                  onClick={() => setTab("personas")}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 ${
                    tab === "personas" ? "bg-slate-900 text-white" : "bg-white text-slate-700 border border-slate-300"
                  }`}
                >
                  <Users className="w-3.5 h-3.5" /> Personas: Real vs Sintético
                </button>
              </div>
            </div>

            {msg && (
              <div className="mx-4 mt-2 p-2 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-900 text-[11px] font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> {msg}
              </div>
            )}
            {err && (
              <div className="mx-4 mt-2 p-2 rounded-lg bg-rose-50 border border-rose-300 text-rose-900 text-[11px] font-bold flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" /> {err}
              </div>
            )}

            {/* CONTENIDO */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {tab === "checklist" && data && (
                <>
                  {/* Resumen de % por área (1 toque para filtrar) */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedArea("TODAS")}
                      className={`p-2 rounded-xl border text-left text-[11px] font-bold ${
                        selectedArea === "TODAS"
                          ? "bg-slate-900 text-white border-slate-900"
                          : "bg-slate-50 text-slate-700 border-slate-200"
                      }`}
                    >
                      Todas las Áreas ({data.manual_completados}/{data.total_pasos}) · {data.porcentaje_global}%
                    </button>
                    {data.areas.map((a) => (
                      <button
                        key={a.area_codigo}
                        type="button"
                        onClick={() => setSelectedArea(a.area_codigo)}
                        className={`p-2 rounded-xl border text-left text-[11px] ${
                          selectedArea === a.area_codigo
                            ? "bg-emerald-900 text-white border-emerald-950"
                            : "bg-white text-slate-800 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <div className="font-black truncate">{a.area_nombre}</div>
                        <div className="flex items-center justify-between mt-1">
                          <span>
                            {a.manual_ok}/{a.total}
                          </span>
                          <span className="font-black">{a.porcentaje_manual}%</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-200/70 mt-1 overflow-hidden">
                          <div
                            className="h-full bg-emerald-500"
                            style={{ width: `${a.porcentaje_manual}%` }}
                          />
                        </div>
                      </button>
                    ))}
                  </div>

                  {/* Botón agregar punto nuevo */}
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setShowAdd((v) => !v)}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" /> Agregar punto de prueba
                    </button>
                  </div>

                  {showAdd && (
                    <form onSubmit={handleAddItem} className="p-3 rounded-xl bg-slate-50 border border-slate-300 space-y-2 text-xs">
                      <select
                        value={newArea}
                        onChange={(e) => setNewArea(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-2 py-1.5 bg-white font-bold"
                      >
                        {data.areas.map((a) => (
                          <option key={a.area_codigo} value={a.area_codigo}>
                            {a.area_nombre}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        placeholder="Título del paso a verificar..."
                        value={newTitulo}
                        onChange={(e) => setNewTitulo(e.target.value)}
                        required
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                      />
                      <input
                        type="text"
                        placeholder="Criterio de aceptación (ej. rechaza dato inválido)..."
                        value={newCriterio}
                        onChange={(e) => setNewCriterio(e.target.value)}
                        required
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                      />
                      <button
                        type="submit"
                        className="w-full py-1.5 rounded-lg bg-emerald-800 text-white font-black"
                      >
                        Guardar Punto
                      </button>
                    </form>
                  )}

                  {/* Lista de pasos por área */}
                  {visibleAreas.map((area) => (
                    <div key={area.area_codigo} className="space-y-2">
                      <div className="flex items-center justify-between border-b border-slate-200 pb-1">
                        <h4 className="font-black text-xs text-slate-900">{area.area_nombre}</h4>
                        <span className="text-[11px] font-black text-emerald-800">
                          {area.manual_ok}/{area.total} ({area.porcentaje_manual}%)
                        </span>
                      </div>
                      {area.items.map((item) => (
                        <div
                          key={item.codigo}
                          className={`rounded-xl border p-2.5 space-y-1.5 text-xs ${
                            item.prueba_manual_ok
                              ? "bg-emerald-50/70 border-emerald-300"
                              : "bg-white border-slate-200"
                          }`}
                        >
                          <div className="flex items-start gap-2.5">
                            <input
                              type="checkbox"
                              checked={item.prueba_manual_ok}
                              onChange={() => void handleToggleManual(item)}
                              className="mt-0.5 w-4 h-4 accent-emerald-700 cursor-pointer shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`font-bold ${
                                    item.prueba_manual_ok ? "line-through text-emerald-900" : "text-slate-900"
                                  }`}
                                >
                                  {item.titulo}
                                </span>
                                {item.prueba_auto_ok && (
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[9px] font-black">
                                    AUTO OK
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-600 mt-0.5">{item.criterio_prueba}</p>
                              <div className="flex items-center gap-1.5 mt-1.5">
                                <input
                                  type="text"
                                  placeholder="Nota rápida de tu prueba..."
                                  value={noteDrafts[item.codigo] ?? item.notas ?? ""}
                                  onChange={(e) =>
                                    setNoteDrafts((prev) => ({ ...prev, [item.codigo]: e.target.value }))
                                  }
                                  onBlur={() => void handleSaveNota(item)}
                                  className="flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ))}
                </>
              )}

              {tab === "personas" && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-xl bg-emerald-50 border border-emerald-300 p-2.5">
                      <div className="text-[10px] font-bold text-emerald-800 uppercase">Catálogo REAL (se migra a Prod)</div>
                      <div className="text-xl font-black text-emerald-950">{personas.reales}</div>
                    </div>
                    <div className="rounded-xl bg-amber-50 border border-amber-300 p-2.5">
                      <div className="text-[10px] font-bold text-amber-800 uppercase">Sintéticos / Ensayo (se omiten)</div>
                      <div className="text-xl font-black text-amber-950">{personas.sinteticos}</div>
                    </div>
                  </div>

                  <div className="flex gap-1.5 text-xs">
                    {(["TODOS", "REALES", "SINTETICOS"] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setPersonaFilter(f)}
                        className={`px-3 py-1 rounded-lg font-bold border ${
                          personaFilter === f
                            ? "bg-slate-900 text-white border-slate-900"
                            : "bg-white text-slate-700 border-slate-300"
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    {visiblePersonas.map((p) => (
                      <div
                        key={p.persona_id}
                        className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 text-xs ${
                          p.es_sintetico ? "bg-amber-50/60 border-amber-300" : "bg-white border-emerald-200"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 truncate">
                            <span className="font-mono text-slate-600 mr-1.5">{p.numero_empleado || "SIN-NUM"}</span>
                            {p.nombre_completo}
                          </div>
                          <div className="text-[10px] text-slate-500 flex flex-wrap gap-1.5 mt-0.5">
                            <span>{p.circuito_pago || "—"}</span>
                            <span>· {p.tiene_nip ? "NIP OK" : "Sin NIP"}</span>
                            {p.curp && <span>· {p.curp}</span>}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleToggleClasif(p)}
                            className={`px-2 py-1 rounded-lg text-[10px] font-black border ${
                              p.es_sintetico
                                ? "bg-amber-200 text-amber-950 border-amber-400"
                                : "bg-emerald-100 text-emerald-900 border-emerald-300"
                            }`}
                            title="Cambiar entre REAL y SINTÉTICO"
                          >
                            {p.es_sintetico ? "SINTÉTICO" : "REAL"}
                          </button>
                          {p.es_sintetico && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteSintetico(p)}
                              className="p-1.5 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800"
                              title="Eliminar persona sintética"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
