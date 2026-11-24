import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Briefcase, CheckCircle2, Edit3, Plus, Save, Search, Trash2, X } from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";

export interface PuestoPerfil {
  id: number;
  codigo: string;
  nombre: string;
  area_funcional: string;
  empresa_aplicable: string;
  esquema_pago_base: string;
  responsabilidades: string;
  requisitos: string;
}

export interface PaqueteEntrevista {
  id: number;
  codigo: string;
  area_funcional: string;
  nombre_paquete: string;
  requiere_vobo_direccion: boolean;
  preguntas_json: string[];
  criterios_aprobacion: string | null;
  minimo_preguntas_recomendado?: number;
}

export function RhPerfilesPuestoPanel({ session }: { session: AuthSession }) {
  const [puestos, setPuestos] = useState<PuestoPerfil[]>([]);
  const [paquetes, setPaquetes] = useState<PaqueteEntrevista[]>([]);
  const [searchQ, setSearchQ] = useState("");
  const [filterArea, setFilterArea] = useState("");

  // Editor de banco de preguntas por paquete
  const [editingPaq, setEditingPaq] = useState<PaqueteEntrevista | null>(null);
  const [draftPregs, setDraftPregs] = useState<string[]>([]);
  const [draftCriterios, setDraftCriterios] = useState("");
  const [newPreg, setNewPreg] = useState("");

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [pRes, eRes] = await Promise.all([
        apiRequest<{ puestos?: PuestoPerfil[]; items?: PuestoPerfil[] }>("/api/v1/rh/puestos", {
          token: session.access_token,
        }),
        apiRequest<{ paquetes: PaqueteEntrevista[] }>("/api/v1/rh/integral/entrevistas/paquetes", {
          token: session.access_token,
        }),
      ]);
      setPuestos(pRes.puestos ?? pRes.items ?? []);
      setPaquetes(eRes.paquetes ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando catálogo de perfiles.");
    }
  }, [session.access_token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const areas = useMemo(
    () => Array.from(new Set(puestos.map((p) => p.area_funcional).filter(Boolean))).sort(),
    [puestos]
  );

  const filteredPuestos = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return puestos.filter((p) => {
      if (filterArea && p.area_funcional !== filterArea) return false;
      if (!q) return true;
      return (
        p.nombre.toLowerCase().includes(q) ||
        p.codigo.toLowerCase().includes(q) ||
        p.area_funcional.toLowerCase().includes(q) ||
        (p.responsabilidades || "").toLowerCase().includes(q) ||
        (p.requisitos || "").toLowerCase().includes(q)
      );
    });
  }, [puestos, filterArea, searchQ]);

  const openEditPaquete = (paq: PaqueteEntrevista) => {
    setEditingPaq(paq);
    setDraftPregs([...(paq.preguntas_json ?? [])]);
    setDraftCriterios(paq.criterios_aprobacion || "");
    setNewPreg("");
    setMsg(null);
    setErr(null);
  };

  const handleAddDraftPreg = () => {
    const t = newPreg.trim();
    if (!t) return;
    setDraftPregs((prev) => [...prev, t]);
    setNewPreg("");
  };

  const handleSavePaquete = async () => {
    if (!editingPaq) return;
    const limpias = draftPregs.map((p) => p.trim()).filter(Boolean);
    if (limpias.length < 5) {
      setErr("Cada paquete de entrevista debe tener al menos 5 preguntas (se recomiendan 10 o más).");
      return;
    }
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/rh/integral/entrevistas/paquetes/${editingPaq.id}/preguntas`, {
        method: "PUT",
        token: session.access_token,
        body: {
          preguntas: limpias,
          criterios_aprobacion: draftCriterios.trim() || null,
        },
      });
      setMsg(`Banco de preguntas actualizado para "${editingPaq.nombre_paquete}" (${limpias.length} preguntas).`);
      setEditingPaq(null);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error guardando preguntas del paquete.");
    }
  };

  return (
    <div className="space-y-5">
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {msg}
        </div>
      )}
      {err && <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">{err}</div>}

      {/* Catálogo Independiente de Perfiles de Puesto */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-emerald-700" />
              Catálogo Independiente de Perfiles de Puesto ({filteredPuestos.length} de {puestos.length})
            </h3>
            <p className="text-xs text-slate-500">
              Consulta responsabilidades, requisitos y esquema de pago por puesto. Al aplicar una entrevista, este perfil aparece automáticamente a un lado del entrevistador.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Buscar puesto, requisito..."
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white min-w-[200px]"
              />
            </div>
            <select
              value={filterArea}
              onChange={(e) => setFilterArea(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white font-semibold"
            >
              <option value="">Todas las áreas ({areas.length})</option>
              {areas.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {filteredPuestos.map((p) => (
            <div key={p.id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 flex flex-col justify-between">
              <div className="space-y-1.5">
                <div className="flex justify-between items-start gap-2">
                  <strong className="text-slate-900 text-[13px]">{p.nombre}</strong>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-[10px] font-bold shrink-0">
                    {p.area_funcional}
                  </span>
                </div>
                <div className="text-[10px] font-mono text-slate-500">
                  {p.codigo} · Empresa: {p.empresa_aplicable} · Pago: {p.esquema_pago_base}
                </div>
                <div className="text-[11px] text-slate-700 bg-white p-2 rounded-lg border border-slate-100">
                  <strong className="text-slate-900">Responsabilidades:</strong> {p.responsabilidades}
                </div>
                <div className="text-[11px] text-slate-600 bg-white p-2 rounded-lg border border-slate-100">
                  <strong className="text-slate-900">Requisitos:</strong> {p.requisitos}
                </div>
              </div>
            </div>
          ))}
          {filteredPuestos.length === 0 && (
            <div className="col-span-full text-center py-8 text-slate-400">
              No se encontraron perfiles con ese filtro.
            </div>
          )}
        </div>
      </div>

      {/* Bancos de Preguntas de Entrevista por Área / Puesto (10+ preguntas configurables) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div>
          <h4 className="text-sm font-extrabold text-slate-900">
            Bancos de Preguntas de Entrevista por Puesto / Área ({paquetes.length} paquetes · 10+ preguntas c/u)
          </h4>
          <p className="text-xs text-slate-500">
            Cada paquete incluye al menos 10 preguntas configurables y exige mínimo 5 contestadas para emitir dictamen <strong>RECOMENDADO</strong>.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {paquetes.map((paq) => (
            <div key={paq.id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <strong className="text-slate-900">{paq.nombre_paquete}</strong>
                  <div className="text-[10px] text-slate-500">
                    Área: {paq.area_funcional} · {paq.preguntas_json.length} preguntas{" "}
                    {paq.requiere_vobo_direccion ? "· Requiere VoBo Dirección" : ""}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openEditPaquete(paq)}
                  className="px-2.5 py-1 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white font-bold inline-flex items-center gap-1 shrink-0"
                >
                  <Edit3 className="w-3 h-3" /> Editar Preguntas
                </button>
              </div>
              <ol className="list-decimal pl-4 space-y-0.5 text-[11px] text-slate-700 max-h-40 overflow-y-auto bg-white p-2 rounded-lg border">
                {paq.preguntas_json.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ol>
            </div>
          ))}
        </div>

        {editingPaq && (
          <div className="p-4 rounded-2xl bg-emerald-50/70 border-2 border-emerald-400 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <strong className="text-emerald-950 text-sm">
                Editando banco de preguntas: {editingPaq.nombre_paquete} ({draftPregs.length} preguntas)
              </strong>
              <button
                type="button"
                onClick={() => setEditingPaq(null)}
                className="p-1 rounded-lg bg-white border text-slate-600 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
              {draftPregs.map((preg, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="font-mono font-bold text-slate-500 w-6 text-right">{idx + 1}.</span>
                  <input
                    value={preg}
                    onChange={(e) =>
                      setDraftPregs((prev) => prev.map((item, i) => (i === idx ? e.target.value : item)))
                    }
                    className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setDraftPregs((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1.5 rounded-lg bg-rose-100 text-rose-700 hover:bg-rose-200"
                    title="Eliminar pregunta"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                value={newPreg}
                onChange={(e) => setNewPreg(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddDraftPreg();
                  }
                }}
                placeholder="Escribe una nueva pregunta para este puesto..."
                className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
              />
              <button
                type="button"
                onClick={handleAddDraftPreg}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-white font-bold inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Agregar
              </button>
            </div>
            <input
              value={draftCriterios}
              onChange={(e) => setDraftCriterios(e.target.value)}
              placeholder="Criterios de aprobación del puesto..."
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingPaq(null)}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 font-bold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleSavePaquete()}
                className="px-4 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold inline-flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" /> Guardar Banco de Preguntas
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
