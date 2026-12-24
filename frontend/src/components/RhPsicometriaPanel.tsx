import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  ClipboardList,
  Play,
  Save,
  Settings2,
  X,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";

interface OpcionReactivo {
  texto: string;
  puntos: number;
}

interface ReactivoPsico {
  id: number;
  dimension: string;
  pregunta: string;
  opciones: OpcionReactivo[];
}

interface ExamenCatalogo {
  id: number;
  codigo: string;
  nombre: string;
  categoria: string;
  licencia_nota?: string;
  descripcion?: string;
  duracion_minutos: number;
  puntaje_minimo_aprobatorio: number;
  reactivos_json?: ReactivoPsico[];
}

interface AplicacionRow {
  id: string;
  examen_codigo: string;
  examen_nombre: string;
  puntaje_total: number;
  puntaje_maximo: number;
  porcentaje: number;
  dimensiones_json: Record<string, number>;
  resultado: string;
  interpretacion_automatica: string;
  respuestas_json: Array<{
    reactivo_id: number;
    dimension: string;
    pregunta: string;
    respuesta_elegida: string;
    puntos_obtenidos: number;
    puntos_maximos: number;
  }>;
  aplicado_en: string;
}

interface ExamenPuestoCandidato {
  examen_id: number;
  codigo: string;
  nombre: string;
  categoria: string;
  descripcion: string;
  duracion_minutos: number;
  puntaje_minimo: number;
  obligatorio: boolean;
  reactivos_json: ReactivoPsico[];
  estatus: string;
  ultima_aplicacion: AplicacionRow | null;
}

interface CandidatoPsicoResp {
  candidato: {
    solicitud_id: string;
    folio: string;
    nombre_completo: string;
    area_interes: string;
    puesto_id: number;
    puesto_nombre: string;
  };
  resumen: {
    total_asignados: number;
    obligatorios: number;
    obligatorios_aprobados: number;
    bateria_psicometrica_completa: boolean;
  };
  examenes_puesto: ExamenPuestoCandidato[];
}

interface PuestoConfigRow {
  id: number;
  codigo: string;
  nombre: string;
  area_funcional: string;
  examenes_psicometricos: Array<{
    examen_codigo: string;
    examen_nombre: string;
    obligatorio: boolean;
    puntaje_minimo: number;
  }>;
}

interface CandidatoLite {
  id: string;
  folio: string;
  nombre_completo: string;
  area_interes: string;
  puesto_nombre?: string;
}

export function RhPsicometriaPanel({
  session,
  initialSolicitudId,
}: {
  session: AuthSession;
  initialSolicitudId?: string | null;
}) {
  const [innerTab, setInnerTab] = useState<"aplicar" | "config_puestos" | "catalogo">("aplicar");
  const [candidatos, setCandidatos] = useState<CandidatoLite[]>([]);
  const [selCandId, setSelCandId] = useState(initialSolicitudId || "");
  const [candData, setCandData] = useState<CandidatoPsicoResp | null>(null);

  // Examen activo en pantalla
  const [activeExam, setActiveExam] = useState<ExamenPuestoCandidato | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [expandedAppId, setExpandedAppId] = useState<string | null>(null);

  // Config por puesto
  const [puestosCfg, setPuestosCfg] = useState<PuestoConfigRow[]>([]);
  const [catalogo, setCatalogo] = useState<ExamenCatalogo[]>([]);
  const [draftMatrix, setDraftMatrix] = useState<Record<number, string[]>>({});
  const [expandedCatId, setExpandedCatId] = useState<number | null>(null);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (initialSolicitudId) setSelCandId(initialSolicitudId);
  }, [initialSolicitudId]);

  const loadBase = useCallback(async () => {
    try {
      const [cRes, catRes, cfgRes] = await Promise.all([
        apiRequest<{ items?: CandidatoLite[]; candidatos?: CandidatoLite[] }>(
          "/api/v1/rh/solicitudes?limit=200",
          {
            token: session.access_token,
          }
        ),
        apiRequest<{ examenes: ExamenCatalogo[] }>("/api/v1/rh/psicometria/catalogo", {
          token: session.access_token,
        }),
        apiRequest<{ puestos: PuestoConfigRow[] }>("/api/v1/rh/psicometria/config-puestos", {
          token: session.access_token,
        }),
      ]);
      const cList = cRes.items ?? cRes.candidatos ?? [];
      setCandidatos(cList);
      if (!selCandId && cList.length > 0) setSelCandId(cList[0].id);
      setCatalogo(catRes.examenes ?? []);
      const pList = cfgRes.puestos ?? [];
      setPuestosCfg(pList);
      const initMatrix: Record<number, string[]> = {};
      for (const p of pList) {
        initMatrix[p.id] = (p.examenes_psicometricos ?? []).map((x) => x.examen_codigo);
      }
      setDraftMatrix(initMatrix);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando módulo psicométrico.");
    }
  }, [session.access_token, selCandId]);

  const loadCandidato = useCallback(
    async (sid: string) => {
      if (!sid) return;
      try {
        const res = await apiRequest<CandidatoPsicoResp>(`/api/v1/rh/psicometria/candidato/${sid}`, {
          token: session.access_token,
        });
        setCandData(res);
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Error cargando exámenes del candidato.");
      }
    },
    [session.access_token]
  );

  useEffect(() => {
    void loadBase();
  }, [loadBase]);

  useEffect(() => {
    if (selCandId) void loadCandidato(selCandId);
  }, [selCandId, loadCandidato]);

  const handleStartExam = (ex: ExamenPuestoCandidato) => {
    setActiveExam(ex);
    setAnswers({});
    setMsg(null);
    setErr(null);
  };

  const handleSubmitExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeExam || !selCandId) return;
    const totalQ = activeExam.reactivos_json.length;
    const answeredCount = Object.keys(answers).length;
    if (answeredCount < totalQ) {
      setErr(`Faltan ${totalQ - answeredCount} pregunta(s) por contestar antes de calificar.`);
      return;
    }
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<AplicacionRow>("/api/v1/rh/psicometria/aplicar", {
        method: "POST",
        token: session.access_token,
        body: {
          solicitud_id: selCandId,
          examen_codigo: activeExam.codigo,
          respuestas: activeExam.reactivos_json.map((r) => ({
            reactivo_id: r.id,
            opcion_index: answers[r.id],
          })),
        },
      });
      setMsg(
        `Examen "${activeExam.nombre}" calificado automáticamente: ${res.porcentaje}% (${res.resultado}).`
      );
      setActiveExam(null);
      setAnswers({});
      await loadCandidato(selCandId);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error calificando examen.");
    }
  };

  const toggleMatrixExam = (puestoId: number, codigo: string) => {
    setDraftMatrix((prev) => {
      const cur = prev[puestoId] ?? [];
      const next = cur.includes(codigo) ? cur.filter((x) => x !== codigo) : [...cur, codigo];
      return { ...prev, [puestoId]: next };
    });
  };

  const handleSavePuestoConfig = async (puesto: PuestoConfigRow) => {
    setMsg(null);
    setErr(null);
    try {
      const codes = draftMatrix[puesto.id] ?? [];
      await apiRequest(`/api/v1/rh/psicometria/config-puestos/${puesto.id}`, {
        method: "PUT",
        token: session.access_token,
        body: {
          examenes: codes.map((c) => ({ examen_codigo: c, obligatorio: true })),
        },
      });
      setMsg(`Batería psicométrica actualizada para "${puesto.nombre}" (${codes.length} pruebas).`);
      await loadBase();
      if (selCandId) await loadCandidato(selCandId);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error guardando configuración del puesto.");
    }
  };

  return (
    <div className="space-y-4">
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {err}
        </div>
      )}

      {/* Sub-navegación interna */}
      <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1.5 rounded-xl border border-slate-200 text-xs font-bold">
        <button
          type="button"
          onClick={() => setInnerTab("aplicar")}
          className={`px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition ${
            innerTab === "aplicar" ? "bg-white text-emerald-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <Play className="w-3.5 h-3.5" /> Aplicar Exámenes a Candidato
        </button>
        <button
          type="button"
          onClick={() => setInnerTab("config_puestos")}
          className={`px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition ${
            innerTab === "config_puestos"
              ? "bg-white text-emerald-900 shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <Settings2 className="w-3.5 h-3.5" /> Configurar Baterías por Puesto ({puestosCfg.length})
        </button>
        <button
          type="button"
          onClick={() => setInnerTab("catalogo")}
          className={`px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition ${
            innerTab === "catalogo" ? "bg-white text-emerald-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <ClipboardList className="w-3.5 h-3.5" /> Catálogo de 6 Pruebas Libres (60 reactivos)
        </button>
      </div>

      {/* SUB-VISTA 1: APLICAR EXÁMENES PSICOMÉTRICOS EN PANTALLA */}
      {innerTab === "aplicar" && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Brain className="w-5 h-5 text-emerald-700" />
              <div>
                <div className="text-xs font-extrabold text-slate-900">
                  Evaluación Psicométrica en Línea (100% Libre, Calificación Automática)
                </div>
                <div className="text-[11px] text-slate-500">
                  Selecciona un candidato para ver y aplicar los exámenes configurados para su puesto.
                </div>
              </div>
            </div>
            <select
              value={selCandId}
              onChange={(e) => {
                setSelCandId(e.target.value);
                setActiveExam(null);
              }}
              className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold bg-white min-w-[290px]"
            >
              {candidatos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.folio} · {c.nombre_completo} ({c.puesto_nombre || c.area_interes})
                </option>
              ))}
            </select>
          </div>

          {/* Cuestionario interactivo activo */}
          {activeExam && candData && (
            <form
              onSubmit={handleSubmitExam}
              className="bg-white rounded-2xl border-2 border-emerald-600 p-5 space-y-4 text-xs shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-2 border-b pb-3">
                <div>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 font-mono text-[10px] font-black">
                    {activeExam.codigo} · {activeExam.categoria}
                  </span>
                  <h4 className="text-base font-black text-slate-900 mt-1">{activeExam.nombre}</h4>
                  <div className="text-[11px] text-slate-600">
                    Candidato: <strong>{candData.candidato.nombre_completo}</strong> · Puesto:{" "}
                    <strong>{candData.candidato.puesto_nombre}</strong> · Progreso:{" "}
                    <strong>
                      {Object.keys(answers).length} / {activeExam.reactivos_json.length}
                    </strong>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveExam(null)}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" /> Cancelar
                </button>
              </div>

              <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                {activeExam.reactivos_json.map((r, qIdx) => (
                  <div
                    key={r.id}
                    className={`p-3.5 rounded-xl border space-y-2 ${
                      answers[r.id] !== undefined
                        ? "bg-emerald-50/40 border-emerald-300"
                        : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <div className="flex justify-between items-center gap-2">
                      <strong className="text-slate-900">
                        {qIdx + 1}. {r.pregunta}
                      </strong>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-semibold shrink-0">
                        {r.dimension}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {r.opciones.map((opt, optIdx) => {
                        const checked = answers[r.id] === optIdx;
                        return (
                          <label
                            key={optIdx}
                            className={`flex items-center gap-2.5 p-2 rounded-lg border cursor-pointer transition ${
                              checked
                                ? "bg-emerald-800 text-white border-emerald-900 font-bold"
                                : "bg-white hover:bg-emerald-50 border-slate-200 text-slate-800"
                            }`}
                          >
                            <input
                              type="radio"
                              name={`q_${r.id}`}
                              checked={checked}
                              onChange={() => setAnswers((prev) => ({ ...prev, [r.id]: optIdx }))}
                              className="accent-emerald-600"
                            />
                            <span>{opt.texto}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2 border-t">
                <span className="font-bold text-slate-700">
                  Contestadas: {Object.keys(answers).length} de {activeExam.reactivos_json.length} preguntas
                </span>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold"
                >
                  Finalizar y Calificar Automáticamente
                </button>
              </div>
            </form>
          )}

          {/* Tarjetas de exámenes asignados al puesto del candidato */}
          {candData && !activeExam && (
            <div className="space-y-3">
              <div className="bg-emerald-900 text-white rounded-2xl p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="text-[10px] uppercase text-emerald-200 font-bold">
                    Batería Psicométrica del Puesto
                  </div>
                  <div className="text-base font-black">
                    {candData.candidato.nombre_completo} — {candData.candidato.puesto_nombre}
                  </div>
                  <div className="text-[11px] text-emerald-100">
                    Folio {candData.candidato.folio} · Área {candData.candidato.area_interes}
                  </div>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-white/15 border border-white/25 font-black">
                  Obligatorios aprobados: {candData.resumen.obligatorios_aprobados} /{" "}
                  {candData.resumen.obligatorios}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {candData.examenes_puesto.map((ex) => {
                  const ap = ex.ultima_aplicacion;
                  const isExp = expandedAppId === ap?.id;
                  return (
                    <div
                      key={ex.codigo}
                      className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5 flex flex-col justify-between"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="font-mono text-[10px] font-bold text-emerald-800">
                              {ex.codigo} · ~{ex.duracion_minutos} min · Mín. {ex.puntaje_minimo}%
                            </span>
                            <h5 className="font-extrabold text-slate-900 text-sm">{ex.nombre}</h5>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                              ex.estatus === "APTO"
                                ? "bg-emerald-100 text-emerald-900"
                                : ex.estatus === "APTO_CON_OBSERVACIONES"
                                ? "bg-amber-100 text-amber-900"
                                : ex.estatus === "NO_APTO"
                                ? "bg-rose-100 text-rose-900"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {ex.estatus}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600">{ex.descripcion}</p>

                        {ap && (
                          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                            <div className="flex justify-between font-black text-slate-900">
                              <span>Calificación: {ap.porcentaje}%</span>
                              <span className="font-mono">
                                {ap.puntaje_total}/{ap.puntaje_maximo} pts
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-700">{ap.interpretacion_automatica}</p>
                            {/* Barras por dimensión */}
                            <div className="space-y-1">
                              {Object.entries(ap.dimensiones_json ?? {}).map(([dim, pct]) => (
                                <div key={dim} className="space-y-0.5">
                                  <div className="flex justify-between text-[10px] font-bold text-slate-600">
                                    <span>{dim}</span>
                                    <span>{pct}%</span>
                                  </div>
                                  <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                    <div
                                      className={`h-full rounded-full ${
                                        pct >= 75 ? "bg-emerald-600" : pct >= 60 ? "bg-amber-500" : "bg-rose-600"
                                      }`}
                                      style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                                    />
                                  </div>
                                </div>
                              ))}
                            </div>
                            <button
                              type="button"
                              onClick={() => setExpandedAppId(isExp ? null : ap.id)}
                              className="text-[11px] font-bold text-indigo-700 hover:underline"
                            >
                              {isExp ? "Ocultar respuestas" : "Ver las 10 respuestas contestadas"}
                            </button>
                            {isExp && (
                              <div className="space-y-1 max-h-52 overflow-y-auto pt-1">
                                {(ap.respuestas_json ?? []).map((qa) => (
                                  <div key={qa.reactivo_id} className="p-1.5 rounded bg-white border text-[10px]">
                                    <strong className="text-slate-700">
                                      {qa.reactivo_id}. {qa.pregunta}
                                    </strong>
                                    <div className="text-slate-900">
                                      → {qa.respuesta_elegida} ({qa.puntos_obtenidos}/{qa.puntos_maximos} pts)
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleStartExam(ex)}
                        className="w-full py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold inline-flex items-center justify-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {ap ? "Re-aplicar Examen en Pantalla" : "Aplicar Examen en Pantalla"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-VISTA 2: CONFIGURAR BATERÍAS PSICOMÉTRICAS POR PUESTO */}
      {innerTab === "config_puestos" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b">
            <h4 className="text-sm font-extrabold text-slate-900">
              Matriz Configurable de Exámenes Psicométricos por Puesto
            </h4>
            <p className="text-xs text-slate-500">
              Marca qué pruebas psicométricas debe contestar cada puesto y guarda. Los cambios aplican de inmediato en Reclutamiento.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                <tr>
                  <th className="px-3 py-2.5">Puesto / Área</th>
                  {catalogo.map((ex) => (
                    <th key={ex.codigo} className="px-2 py-2.5 text-center" title={ex.nombre}>
                      {ex.codigo.replace("PSI_", "")}
                    </th>
                  ))}
                  <th className="px-3 py-2.5 text-right">Guardar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {puestosCfg.map((p) => {
                  const selected = draftMatrix[p.id] ?? [];
                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5">
                        <div className="font-bold text-slate-900">{p.nombre}</div>
                        <div className="text-[10px] text-slate-500">{p.area_funcional}</div>
                      </td>
                      {catalogo.map((ex) => (
                        <td key={ex.codigo} className="px-2 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={selected.includes(ex.codigo)}
                            onChange={() => toggleMatrixExam(p.id, ex.codigo)}
                            className="w-4 h-4 accent-emerald-700 cursor-pointer"
                          />
                        </td>
                      ))}
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => void handleSavePuestoConfig(p)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white font-bold inline-flex items-center gap-1"
                        >
                          <Save className="w-3 h-3" /> Guardar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-VISTA 3: CATÁLOGO DE 6 PRUEBAS LIBRES */}
      {innerTab === "catalogo" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {catalogo.map((ex) => {
            const isOpen = expandedCatId === ex.id;
            return (
              <div key={ex.id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
                <div className="flex justify-between items-start gap-2">
                  <div>
                    <span className="font-mono text-[10px] font-bold text-emerald-800">
                      {ex.codigo} · {ex.categoria} · Mín. {ex.puntaje_minimo_aprobatorio}%
                    </span>
                    <h5 className="font-extrabold text-slate-900 text-sm">{ex.nombre}</h5>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-[10px] font-black shrink-0">
                    100% LIBRE
                  </span>
                </div>
                <p className="text-[11px] text-slate-600">{ex.descripcion}</p>
                {ex.licencia_nota && <p className="text-[10px] text-slate-400 italic">{ex.licencia_nota}</p>}
                <button
                  type="button"
                  onClick={() => setExpandedCatId(isOpen ? null : ex.id)}
                  className="text-[11px] font-bold text-emerald-800 hover:underline"
                >
                  {isOpen
                    ? "Ocultar reactivos"
                    : `Revisar las ${ex.reactivos_json?.length ?? 10} preguntas de esta prueba`}
                </button>
                {isOpen && (
                  <ol className="list-decimal pl-4 space-y-1.5 text-[11px] text-slate-700 max-h-64 overflow-y-auto bg-slate-50 p-2.5 rounded-xl border">
                    {(ex.reactivos_json ?? []).map((r) => (
                      <li key={r.id}>
                        <strong className="text-slate-900">{r.pregunta}</strong>{" "}
                        <span className="text-[10px] text-slate-500">({r.dimension})</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
