import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Brain,
  Briefcase,
  CheckCircle2,
  Edit3,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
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

interface ExamenLite {
  id: number;
  codigo: string;
  nombre: string;
  categoria: string;
}

interface RecomendacionItem {
  codigo: string;
  nombre: string;
  justificacion: string;
}

export function RhPerfilesPuestoPanel({ session }: { session: AuthSession }) {
  const [puestos, setPuestos] = useState<PuestoPerfil[]>([]);
  const [paquetes, setPaquetes] = useState<PaqueteEntrevista[]>([]);
  const [examenesCatalogo, setExamenesCatalogo] = useState<ExamenLite[]>([]);
  const [searchQ, setSearchQ] = useState("");
  const [filterArea, setFilterArea] = useState("");

  // Crear nuevo puesto + recomendación de exámenes
  const [showCreate, setShowCreate] = useState(false);
  const [newCod, setNewCod] = useState("");
  const [newNom, setNewNom] = useState("");
  const [newArea, setNewArea] = useState<"PRODUCCION" | "COSECHA" | "MANTENIMIENTO" | "ADMINISTRATIVO">(
    "ADMINISTRATIVO"
  );
  const [newEmp, setNewEmp] = useState<"AMBAS" | "NFA" | "BIO">("AMBAS");
  const [newEsq, setNewEsq] = useState<"SUELDO_FIJO" | "JORNAL" | "DESTAJO" | "ESPECIAL_EFECTIVO">("SUELDO_FIJO");
  const [newResp, setNewResp] = useState("");
  const [newReq, setNewReq] = useState("");
  const [selExams, setSelExams] = useState<string[]>(["PSI_INTEGRIDAD", "PSI_PERSONALIDAD_IPIP"]);
  const [recomendaciones, setRecomendaciones] = useState<RecomendacionItem[]>([]);

  // Editor de banco de preguntas por paquete
  const [editingPaq, setEditingPaq] = useState<PaqueteEntrevista | null>(null);
  const [draftPregs, setDraftPregs] = useState<string[]>([]);
  const [draftCriterios, setDraftCriterios] = useState("");
  const [newPreg, setNewPreg] = useState("");

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      // Llamar catalogo primero para asegurar que los 4 puestos adicionales queden sembrados
      const catRes = await apiRequest<{ examenes: ExamenLite[] }>("/api/v1/rh/psicometria/catalogo", {
        token: session.access_token,
      });
      setExamenesCatalogo(catRes.examenes ?? []);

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

  const handleRecomendarExamenes = async () => {
    if (!newNom.trim()) {
      setErr("Escribe al menos el nombre del puesto para recomendar exámenes.");
      return;
    }
    setErr(null);
    try {
      const res = await apiRequest<{ recomendados: RecomendacionItem[] }>(
        "/api/v1/rh/psicometria/recomendar-perfil",
        {
          method: "POST",
          token: session.access_token,
          body: {
            nombre: newNom.trim(),
            area_funcional: newArea,
            responsabilidades: newResp.trim(),
            requisitos: newReq.trim(),
          },
        }
      );
      const list = res.recomendados ?? [];
      setRecomendaciones(list);
      setSelExams(list.map((r) => r.codigo));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error generando recomendación de exámenes.");
    }
  };

  const toggleExam = (cod: string) => {
    setSelExams((prev) => (prev.includes(cod) ? prev.filter((x) => x !== cod) : [...prev, cod]));
  };

  const handleCreatePuesto = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      const autoCode =
        newCod.trim().toUpperCase() ||
        `${newArea.slice(0, 3)}-${newNom
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, "-")
          .slice(0, 14)}`;

      const created = await apiRequest<{ id: number; nombre: string }>("/api/v1/rh/puestos", {
        method: "POST",
        token: session.access_token,
        body: {
          codigo: autoCode,
          nombre: newNom.trim(),
          area_funcional: newArea,
          empresa_aplicable: newEmp,
          esquema_pago_base: newEsq,
          responsabilidades: newResp.trim(),
          requisitos: newReq.trim(),
          vacante_publica_activa: true,
        },
      });

      await apiRequest(`/api/v1/rh/psicometria/config-puestos/${created.id}`, {
        method: "PUT",
        token: session.access_token,
        body: {
          examenes: selExams.map((c) => ({ examen_codigo: c, obligatorio: true })),
        },
      });

      setMsg(
        `Perfil "${created.nombre}" creado y configurado con ${selExams.length} examen(es) psicométrico(s).`
      );
      setShowCreate(false);
      setNewCod("");
      setNewNom("");
      setNewResp("");
      setNewReq("");
      setRecomendaciones([]);
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error creando nuevo perfil de puesto.");
    }
  };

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

      {/* Formulario Crear Nuevo Perfil de Puesto + Asistente de Recomendación de Exámenes */}
      {showCreate && (
        <form
          onSubmit={handleCreatePuesto}
          className="bg-white rounded-2xl border-2 border-emerald-600 p-5 space-y-4 text-xs shadow-sm"
        >
          <div className="flex items-center justify-between border-b pb-2.5">
            <h3 className="text-sm font-black text-emerald-950 flex items-center gap-2">
              <Plus className="w-4 h-4 text-emerald-700" />
              Crear Nuevo Perfil de Puesto y Asignar Exámenes Psicométricos
            </h3>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase">Código (opcional)</label>
              <input
                value={newCod}
                onChange={(e) => setNewCod(e.target.value.toUpperCase())}
                placeholder="Ej. ADM-CONT-01"
                className="w-full mt-0.5 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Nombre del Puesto *</label>
              <input
                value={newNom}
                onChange={(e) => setNewNom(e.target.value)}
                placeholder="Ej. Auxiliar Contable / Coordinador de Exportación"
                required
                className="w-full mt-0.5 rounded-lg border border-slate-300 px-2.5 py-1.5 font-bold"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase">Área Funcional</label>
              <select
                value={newArea}
                onChange={(e) => setNewArea(e.target.value as typeof newArea)}
                className="w-full mt-0.5 rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white font-bold"
              >
                <option value="ADMINISTRATIVO">ADMINISTRATIVO</option>
                <option value="COSECHA">COSECHA</option>
                <option value="PRODUCCION">PRODUCCIÓN</option>
                <option value="MANTENIMIENTO">MANTENIMIENTO</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase">Empresa Aplicable</label>
              <select
                value={newEmp}
                onChange={(e) => setNewEmp(e.target.value as typeof newEmp)}
                className="w-full mt-0.5 rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
              >
                <option value="AMBAS">AMBAS (NFA y BIO)</option>
                <option value="NFA">Solo NFA</option>
                <option value="BIO">Solo BIO</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase">Esquema de Pago Base</label>
              <select
                value={newEsq}
                onChange={(e) => setNewEsq(e.target.value as typeof newEsq)}
                className="w-full mt-0.5 rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
              >
                <option value="SUELDO_FIJO">SUELDO FIJO</option>
                <option value="JORNAL">JORNAL</option>
                <option value="DESTAJO">DESTAJO</option>
                <option value="ESPECIAL_EFECTIVO">ESPECIAL / EFECTIVO</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Responsabilidades del Puesto *</label>
              <textarea
                rows={2}
                value={newResp}
                onChange={(e) => setNewResp(e.target.value)}
                required
                placeholder="Describe funciones principales (ej. pólizas, conciliaciones, embarques, liderazgo de cuadrilla, inocuidad...)"
                className="w-full mt-0.5 rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Requisitos del Puesto *</label>
              <textarea
                rows={2}
                value={newReq}
                onChange={(e) => setNewReq(e.target.value)}
                required
                placeholder="Escolaridad, experiencia, licencias, manejo de Excel/ERP..."
                className="w-full mt-0.5 rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>
          </div>

          {/* Asistente de recomendación automática de exámenes */}
          <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-emerald-950 flex items-center gap-1.5">
                <Brain className="w-4 h-4 text-emerald-700" />
                Exámenes Psicométricos para este Puesto ({selExams.length} seleccionados)
              </strong>
              <button
                type="button"
                onClick={() => void handleRecomendarExamenes()}
                className="px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-bold inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" /> Analizar Perfil y Recomendar Exámenes
              </button>
            </div>

            {recomendaciones.length > 0 && (
              <div className="bg-white rounded-xl p-3 border border-indigo-200 space-y-1">
                <div className="text-[10px] font-black uppercase text-indigo-800">
                  Recomendación sugerida según el perfil capturado:
                </div>
                {recomendaciones.map((r) => (
                  <div key={r.codigo} className="text-[11px] text-slate-700">
                    <strong className="text-slate-900">• {r.nombre}:</strong> {r.justificacion}
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {examenesCatalogo.map((ex) => {
                const checked = selExams.includes(ex.codigo);
                return (
                  <label
                    key={ex.codigo}
                    className={`flex items-start gap-2 p-2.5 rounded-xl border cursor-pointer transition ${
                      checked ? "bg-white border-emerald-500 ring-1 ring-emerald-400" : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleExam(ex.codigo)}
                      className="mt-0.5 accent-emerald-700"
                    />
                    <div>
                      <div className="font-bold text-slate-900">{ex.nombre}</div>
                      <div className="text-[10px] font-mono text-slate-500">{ex.codigo}</div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold inline-flex items-center gap-1.5"
            >
              <Save className="w-4 h-4" /> Crear Puesto y Asignar Exámenes
            </button>
          </div>
        </form>
      )}

      {/* Catálogo Independiente de Perfiles de Puesto */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-emerald-700" />
              Catálogo Independiente de Perfiles de Puesto ({filteredPuestos.length} de {puestos.length})
            </h3>
            <p className="text-xs text-slate-500">
              Consulta, crea nuevos perfiles y asigna sus exámenes psicométricos recomendados. Al entrevistar, este perfil aparece a un lado del entrevistador.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Buscar puesto, requisito..."
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white min-w-[190px]"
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
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold inline-flex items-center gap-1"
            >
              <Plus className="w-4 h-4" /> Nuevo Perfil de Puesto
            </button>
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
