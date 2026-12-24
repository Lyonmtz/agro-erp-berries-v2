import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  ClipboardCheck,
  MessageSquare,
  Plus,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import type { PaqueteEntrevista, PuestoPerfil } from "./RhPerfilesPuestoPanel";

interface EntrevistaRow {
  id: string;
  folio: string;
  nombre_completo: string;
  area_interes: string;
  nombre_paquete: string | null;
  entrevistador_nombre: string;
  fecha_entrevista: string;
  respuestas_json: Array<{ pregunta: string; respuesta: string }>;
  recomendacion: string;
  vobo_estatus: string;
  vobo_notas: string | null;
}

interface CandidatoLite {
  id: string;
  folio: string;
  nombre_completo: string;
  area_interes: string;
  puesto_nombre?: string | null;
}

const MIN_RESPUESTAS_RECOMENDADO = 5;

export function RhEntrevistasPerfilesPanel({
  session,
  initialSolicitudId,
}: {
  session: AuthSession;
  initialSolicitudId?: string | null;
}) {
  const [puestos, setPuestos] = useState<PuestoPerfil[]>([]);
  const [paquetes, setPaquetes] = useState<PaqueteEntrevista[]>([]);
  const [entrevistas, setEntrevistas] = useState<EntrevistaRow[]>([]);
  const [candidatos, setCandidatos] = useState<CandidatoLite[]>([]);
  const [candSearch, setCandSearch] = useState("");

  const [selCand, setSelCand] = useState(initialSolicitudId || "");
  const [selPaq, setSelPaq] = useState("");
  const [selPerfilId, setSelPerfilId] = useState("");
  const [entrevistador, setEntrevistador] = useState(session.usuario.nombre_completo);
  const [respuestas, setRespuestas] = useState<Record<number, string>>({});
  const [extraPregs, setExtraPregs] = useState<string[]>([]);
  const [nuevaExtra, setNuevaExtra] = useState("");
  const [fortalezas, setFortalezas] = useState("");
  const [areasOportunidad, setAreasOportunidad] = useState("");
  const [recomendacion, setRecomendacion] = useState("RECOMENDADO");
  const [expandedEntId, setExpandedEntId] = useState<string | null>(null);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [pRes, eRes, cRes] = await Promise.all([
        apiRequest<{ puestos?: PuestoPerfil[]; items?: PuestoPerfil[] }>("/api/v1/rh/puestos", {
          token: session.access_token,
        }),
        apiRequest<{ paquetes: PaqueteEntrevista[]; entrevistas: EntrevistaRow[] }>(
          "/api/v1/rh/integral/entrevistas/paquetes",
          { token: session.access_token }
        ),
        apiRequest<{ candidatos?: CandidatoLite[]; items?: CandidatoLite[] }>(
          `/api/v1/rh/solicitudes?limit=200${candSearch.trim() ? `&q=${encodeURIComponent(candSearch.trim())}` : ""}`,
          {
            token: session.access_token,
          }
        ),
      ]);
      const pList = pRes.puestos ?? pRes.items ?? [];
      setPuestos(pList);
      const paqList = eRes.paquetes ?? [];
      setPaquetes(paqList);
      setEntrevistas(eRes.entrevistas ?? []);
      const candList = cRes.candidatos ?? cRes.items ?? [];
      setCandidatos(candList);
      if (!selPaq && paqList.length > 0) setSelPaq(String(paqList[0].id));
      if (!selCand && candList.length > 0) setSelCand(candList[0].id);
      if (!selPerfilId && pList.length > 0) setSelPerfilId(String(pList[0].id));
    } catch {
      // ignore offline
    }
  }, [session.access_token, selPaq, selCand, selPerfilId, candSearch]);

  useEffect(() => {
    if (initialSolicitudId) setSelCand(initialSolicitudId);
  }, [initialSolicitudId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeCand = useMemo(() => candidatos.find((c) => c.id === selCand) || null, [candidatos, selCand]);
  const activePaquete = useMemo(() => paquetes.find((p) => String(p.id) === selPaq) || null, [paquetes, selPaq]);

  // Sincronizar automáticamente el perfil del puesto al cambiar de candidato o paquete
  useEffect(() => {
    if (puestos.length === 0) return;
    if (activeCand?.puesto_nombre) {
      const byName = puestos.find(
        (p) => p.nombre.toLowerCase() === activeCand.puesto_nombre?.toLowerCase()
      );
      if (byName) {
        setSelPerfilId(String(byName.id));
        return;
      }
    }
    const targetArea = (activeCand?.area_interes || activePaquete?.area_funcional || "").toUpperCase();
    if (targetArea) {
      const byArea = puestos.find((p) => p.area_funcional.toUpperCase() === targetArea);
      if (byArea) setSelPerfilId(String(byArea.id));
    }
  }, [activeCand, activePaquete, puestos]);

  const activePerfil = useMemo(
    () => puestos.find((p) => String(p.id) === selPerfilId) || puestos[0] || null,
    [puestos, selPerfilId]
  );

  const allPreguntas = useMemo(
    () => [...(activePaquete?.preguntas_json ?? []), ...extraPregs],
    [activePaquete, extraPregs]
  );

  const contestadasCount = useMemo(() => {
    let n = 0;
    allPreguntas.forEach((_, idx) => {
      const val = (respuestas[idx] || "").trim();
      if (val && !["sin observaciones", "n/a", "na", "-"].includes(val.toLowerCase())) {
        n += 1;
      }
    });
    return n;
  }, [allPreguntas, respuestas]);

  const bloqueadoPorMinimo =
    recomendacion === "RECOMENDADO" && contestadasCount < MIN_RESPUESTAS_RECOMENDADO;

  const handleAddExtraPreg = () => {
    const t = nuevaExtra.trim();
    if (!t) return;
    setExtraPregs((prev) => [...prev, t]);
    setNuevaExtra("");
  };

  const handleSaveEntrevista = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selCand || !activePaquete) return;
    if (bloqueadoPorMinimo) {
      setErr(
        `Para emitir dictamen RECOMENDADO debes contestar al menos ${MIN_RESPUESTAS_RECOMENDADO} preguntas (actualmente ${contestadasCount}).`
      );
      return;
    }
    setMsg(null);
    setErr(null);
    try {
      const qaList = allPreguntas
        .map((preg, idx) => ({
          pregunta: preg,
          respuesta: (respuestas[idx] || "").trim(),
        }))
        .filter((item) => item.respuesta.length > 0);

      await apiRequest("/api/v1/rh/integral/entrevistas/registrar", {
        method: "POST",
        token: session.access_token,
        body: {
          solicitud_id: selCand,
          paquete_id: activePaquete.id,
          entrevistador_nombre: entrevistador.trim(),
          respuestas: qaList,
          fortalezas: fortalezas.trim() || null,
          areas_oportunidad: areasOportunidad.trim() || null,
          recomendacion,
        },
      });
      setMsg(
        `Entrevista registrada con ${qaList.length} preguntas contestadas y lista para Visto Bueno.`
      );
      setRespuestas({});
      setExtraPregs([]);
      setFortalezas("");
      setAreasOportunidad("");
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error registrando entrevista.");
    }
  };

  const handleVoBo = async (entrevistaId: string, estatus: "APROBADO" | "RECHAZADO") => {
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/rh/integral/entrevistas/${entrevistaId}/vobo`, {
        method: "PATCH",
        token: session.access_token,
        body: { vobo_estatus: estatus, vobo_notas: `VoBo ${estatus} por ${session.usuario.nombre_completo}` },
      });
      setMsg(`Visto Bueno actualizado a ${estatus}.`);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error actualizando VoBo.");
    }
  };

  return (
    <div className="space-y-5">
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

      {/* SPLIT VIEW: Entrevista a la izquierda + Perfil del Puesto a un lado (derecha) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <form
          onSubmit={handleSaveEntrevista}
          className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5 text-sm">
              <MessageSquare className="w-4 h-4 text-emerald-700" />
              Aplicar Entrevista por Puesto ({allPreguntas.length} preguntas disponibles)
            </h4>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-black ${
                contestadasCount >= MIN_RESPUESTAS_RECOMENDADO
                  ? "bg-emerald-100 text-emerald-900"
                  : "bg-amber-100 text-amber-900"
              }`}
            >
              Contestadas: {contestadasCount} / {MIN_RESPUESTAS_RECOMENDADO} mín. para RECOMENDADO
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="sm:col-span-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[10px] font-bold text-slate-500 uppercase">Candidato</label>
                <input
                  type="text"
                  value={candSearch}
                  onChange={(e) => setCandSearch(e.target.value)}
                  placeholder="Filtrar por nombre, CURP o folio..."
                  className="rounded-lg border border-slate-300 px-2 py-0.5 text-[11px] w-56 bg-white"
                />
              </div>
              <select
                value={selCand}
                onChange={(e) => setSelCand(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white font-bold"
              >
                {candidatos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.folio} · {c.nombre_completo} ({c.puesto_nombre || c.area_interes})
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Paquete de Preguntas</label>
              <select
                value={selPaq}
                onChange={(e) => {
                  setSelPaq(e.target.value);
                  setRespuestas({});
                  setExtraPregs([]);
                }}
                className="w-full mt-0.5 rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
              >
                {paquetes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre_paquete} ({p.preguntas_json.length} preguntas)
                    {p.requiere_vobo_direccion ? " · Requiere VoBo Dirección" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase">Entrevistador</label>
              <input
                value={entrevistador}
                onChange={(e) => setEntrevistador(e.target.value)}
                placeholder="Nombre entrevistador"
                required
                className="w-full mt-0.5 rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase">Dictamen / Recomendación</label>
              <select
                value={recomendacion}
                onChange={(e) => setRecomendacion(e.target.value)}
                className="w-full mt-0.5 rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white font-bold"
              >
                <option value="RECOMENDADO">RECOMENDADO (exige mín. 5 contestadas)</option>
                <option value="RECOMENDADO_CON_RESERVAS">RECOMENDADO CON RESERVAS</option>
                <option value="NO_RECOMENDADO">NO RECOMENDADO</option>
              </select>
            </div>
          </div>

          {bloqueadoPorMinimo && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-[11px] font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              Faltan {MIN_RESPUESTAS_RECOMENDADO - contestadasCount} pregunta(s) contestada(s) para habilitar el dictamen RECOMENDADO.
            </div>
          )}

          {/* Lista completa de 10+ preguntas */}
          <div className="space-y-2 max-h-[430px] overflow-y-auto pr-1">
            {allPreguntas.map((preg, idx) => {
              const filled = Boolean((respuestas[idx] || "").trim());
              return (
                <div
                  key={idx}
                  className={`space-y-1 p-2.5 rounded-xl border transition ${
                    filled ? "bg-emerald-50/40 border-emerald-300" : "bg-slate-50 border-slate-200"
                  }`}
                >
                  <label className="font-bold text-slate-800 flex items-center justify-between gap-2">
                    <span>
                      {idx + 1}. {preg}
                    </span>
                    {filled && <span className="text-[10px] text-emerald-700 font-black shrink-0">✓ Contestada</span>}
                  </label>
                  <textarea
                    rows={2}
                    value={respuestas[idx] || ""}
                    onChange={(e) => setRespuestas((prev) => ({ ...prev, [idx]: e.target.value }))}
                    placeholder="Captura la respuesta del candidato..."
                    className="w-full rounded-lg border border-slate-300 px-2 py-1 bg-white"
                  />
                </div>
              );
            })}
          </div>

          {/* Agregar pregunta adicional en vivo */}
          <div className="flex gap-2 pt-1">
            <input
              value={nuevaExtra}
              onChange={(e) => setNuevaExtra(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddExtraPreg();
                }
              }}
              placeholder="Agregar pregunta adicional específica para esta entrevista..."
              className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 bg-slate-50"
            />
            <button
              type="button"
              onClick={handleAddExtraPreg}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-bold inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Pregunta
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              value={fortalezas}
              onChange={(e) => setFortalezas(e.target.value)}
              placeholder="Fortalezas detectadas..."
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
            <input
              value={areasOportunidad}
              onChange={(e) => setAreasOportunidad(e.target.value)}
              placeholder="Áreas de oportunidad / notas..."
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
          </div>

          <button
            type="submit"
            disabled={bloqueadoPorMinimo}
            className={`w-full py-2.5 rounded-xl font-extrabold transition ${
              bloqueadoPorMinimo
                ? "bg-slate-300 text-slate-500 cursor-not-allowed"
                : "bg-emerald-800 hover:bg-emerald-900 text-white"
            }`}
          >
            Guardar Entrevista ({contestadasCount} contestadas) y Solicitar VoBo
          </button>
        </form>

        {/* PANEL LATERAL: Perfil del Puesto a un lado mientras entrevistas */}
        <div className="lg:col-span-5 bg-emerald-50/50 rounded-2xl border-2 border-emerald-200 p-4 space-y-3 text-xs lg:sticky lg:top-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-extrabold text-emerald-950 flex items-center gap-1.5 text-sm">
              <Briefcase className="w-4 h-4 text-emerald-700" />
              Perfil del Puesto (Referencia en Entrevista)
            </h4>
          </div>
          <select
            value={selPerfilId}
            onChange={(e) => setSelPerfilId(e.target.value)}
            className="w-full rounded-lg border border-emerald-300 px-2.5 py-1.5 bg-white font-bold text-slate-900"
          >
            {puestos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre} ({p.area_funcional})
              </option>
            ))}
          </select>

          {activePerfil ? (
            <div className="space-y-2.5">
              <div className="bg-white rounded-xl p-3 border border-emerald-200 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-sm text-slate-900">{activePerfil.nombre}</strong>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-[10px] font-black">
                    {activePerfil.area_funcional}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-slate-500">
                  {activePerfil.codigo} · Empresa: {activePerfil.empresa_aplicable} · Pago:{" "}
                  <strong>{activePerfil.esquema_pago_base}</strong>
                </div>
              </div>

              <div className="bg-white rounded-xl p-3 border border-emerald-200 space-y-1">
                <div className="text-[10px] font-black uppercase text-emerald-800">Responsabilidades Clave</div>
                <p className="text-slate-800 leading-relaxed">{activePerfil.responsabilidades}</p>
              </div>

              <div className="bg-white rounded-xl p-3 border border-emerald-200 space-y-1">
                <div className="text-[10px] font-black uppercase text-emerald-800">Requisitos del Puesto</div>
                <p className="text-slate-800 leading-relaxed">{activePerfil.requisitos}</p>
              </div>

              {activePaquete?.criterios_aprobacion && (
                <div className="bg-amber-50 rounded-xl p-3 border border-amber-200 space-y-1">
                  <div className="text-[10px] font-black uppercase text-amber-900">
                    Criterios de Aprobación de Entrevista
                  </div>
                  <p className="text-amber-950">{activePaquete.criterios_aprobacion}</p>
                </div>
              )}
            </div>
          ) : (
            <p className="text-slate-500">Selecciona un puesto para ver su perfil de referencia.</p>
          )}
        </div>
      </div>

      {/* Historial de Entrevistas Registradas y VoBo */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs">
        <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5 text-sm">
          <ClipboardCheck className="w-4 h-4 text-indigo-700" />
          Entrevistas Registradas y Visto Bueno ({entrevistas.length})
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {entrevistas.map((en) => {
            const isOpen = expandedEntId === en.id;
            const qaList = en.respuestas_json ?? [];
            const shownQa = isOpen ? qaList : qaList.slice(0, 2);
            return (
              <div key={en.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex justify-between items-center gap-2">
                  <strong className="text-slate-900">
                    {en.folio} · {en.nombre_completo}
                  </strong>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                      en.vobo_estatus === "APROBADO"
                        ? "bg-emerald-100 text-emerald-900"
                        : en.vobo_estatus === "RECHAZADO"
                        ? "bg-rose-100 text-rose-900"
                        : "bg-amber-100 text-amber-900"
                    }`}
                  >
                    VoBo: {en.vobo_estatus}
                  </span>
                </div>
                <div className="text-[11px] text-slate-600">
                  {en.nombre_paquete} · <strong>{en.recomendacion}</strong> · {qaList.length} respuestas ·{" "}
                  {en.fecha_entrevista}
                </div>
                <div className="space-y-1">
                  {shownQa.map((qa, i) => (
                    <div key={i} className="text-[11px] bg-white p-1.5 rounded border">
                      <span className="font-semibold text-slate-600">
                        {i + 1}. {qa.pregunta}
                      </span>
                      <div className="text-slate-900">→ {qa.respuesta}</div>
                    </div>
                  ))}
                  {qaList.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setExpandedEntId(isOpen ? null : en.id)}
                      className="text-[11px] font-bold text-indigo-700 hover:underline"
                    >
                      {isOpen ? "Ocultar respuestas" : `Ver las ${qaList.length} respuestas completas`}
                    </button>
                  )}
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleVoBo(en.id, "APROBADO")}
                    className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-1"
                  >
                    <ThumbsUp className="w-3 h-3" /> Dar VoBo
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleVoBo(en.id, "RECHAZADO")}
                    className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold inline-flex items-center gap-1"
                  >
                    <ThumbsDown className="w-3 h-3" /> Rechazar
                  </button>
                </div>
              </div>
            );
          })}
          {entrevistas.length === 0 && (
            <p className="col-span-full text-slate-400 text-center py-6">Sin entrevistas registradas todavía.</p>
          )}
        </div>
      </div>
    </div>
  );
}
