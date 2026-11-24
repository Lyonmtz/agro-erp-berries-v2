import React, { useCallback, useEffect, useState } from "react";
import { Briefcase, CheckCircle2, ClipboardCheck, MessageSquare, ThumbsDown, ThumbsUp } from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";

interface PuestoPerfil {
  id: number;
  codigo: string;
  nombre: string;
  area_funcional: string;
  empresa_aplicable: string;
  esquema_pago_base: string;
  responsabilidades: string;
  requisitos: string;
}

interface PaqueteEntrevista {
  id: number;
  codigo: string;
  area_funcional: string;
  nombre_paquete: string;
  requiere_vobo_direccion: boolean;
  preguntas_json: string[];
  criterios_aprobacion: string | null;
}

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
}

export function RhEntrevistasPerfilesPanel({ session }: { session: AuthSession }) {
  const [puestos, setPuestos] = useState<PuestoPerfil[]>([]);
  const [paquetes, setPaquetes] = useState<PaqueteEntrevista[]>([]);
  const [entrevistas, setEntrevistas] = useState<EntrevistaRow[]>([]);
  const [candidatos, setCandidatos] = useState<CandidatoLite[]>([]);

  const [selCand, setSelCand] = useState("");
  const [selPaq, setSelPaq] = useState("");
  const [entrevistador, setEntrevistador] = useState(session.usuario.nombre_completo);
  const [respuestas, setRespuestas] = useState<Record<number, string>>({});
  const [fortalezas, setFortalezas] = useState("");
  const [recomendacion, setRecomendacion] = useState("RECOMENDADO");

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
        apiRequest<{ candidatos?: CandidatoLite[]; items?: CandidatoLite[] }>("/api/v1/rh/candidatos", {
          token: session.access_token,
        }),
      ]);
      setPuestos(pRes.puestos ?? pRes.items ?? []);
      const paqList = eRes.paquetes ?? [];
      setPaquetes(paqList);
      setEntrevistas(eRes.entrevistas ?? []);
      const candList = cRes.candidatos ?? cRes.items ?? [];
      setCandidatos(candList);
      if (!selPaq && paqList.length > 0) setSelPaq(String(paqList[0].id));
      if (!selCand && candList.length > 0) setSelCand(candList[0].id);
    } catch {
      // ignore offline
    }
  }, [session.access_token, selPaq, selCand]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activePaquete = paquetes.find((p) => String(p.id) === selPaq);

  const handleSaveEntrevista = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selCand || !activePaquete) return;
    setMsg(null);
    setErr(null);
    try {
      const qaList = (activePaquete.preguntas_json ?? []).map((preg, idx) => ({
        pregunta: preg,
        respuesta: (respuestas[idx] || "Sin observaciones").trim(),
      }));
      await apiRequest("/api/v1/rh/integral/entrevistas/registrar", {
        method: "POST",
        token: session.access_token,
        body: {
          solicitud_id: selCand,
          paquete_id: activePaquete.id,
          entrevistador_nombre: entrevistador.trim(),
          respuestas: qaList,
          fortalezas: fortalezas.trim() || null,
          recomendacion,
        },
      });
      setMsg("Entrevista registrada con respuestas completas y lista para VoBo.");
      setRespuestas({});
      setFortalezas("");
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
          <CheckCircle2 className="w-4 h-4" /> {msg}
        </div>
      )}
      {err && <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">{err}</div>}

      {/* Registro de Entrevista por Paquete + Lista con VoBo */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={handleSaveEntrevista} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs">
          <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
            <MessageSquare className="w-4 h-4 text-emerald-700" />
            Aplicar Paquete de Entrevista por Puesto
          </h4>
          <div className="grid grid-cols-2 gap-2">
            <select value={selCand} onChange={(e) => setSelCand(e.target.value)} className="col-span-2 rounded-lg border px-2.5 py-1.5 bg-white font-bold">
              {candidatos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.folio} · {c.nombre_completo} ({c.area_interes})
                </option>
              ))}
            </select>
            <select value={selPaq} onChange={(e) => setSelPaq(e.target.value)} className="col-span-2 rounded-lg border px-2.5 py-1.5 bg-white">
              {paquetes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre_paquete} {p.requiere_vobo_direccion ? "(Requiere VoBo Dirección)" : ""}
                </option>
              ))}
            </select>
            <input value={entrevistador} onChange={(e) => setEntrevistador(e.target.value)} placeholder="Nombre entrevistador" required className="rounded-lg border px-2.5 py-1.5" />
            <select value={recomendacion} onChange={(e) => setRecomendacion(e.target.value)} className="rounded-lg border px-2.5 py-1.5 bg-white font-bold">
              <option value="RECOMENDADO">RECOMENDADO</option>
              <option value="RECOMENDADO_CON_RESERVAS">CON RESERVAS</option>
              <option value="NO_RECOMENDADO">NO RECOMENDADO</option>
            </select>
          </div>
          {activePaquete && (
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {(activePaquete.preguntas_json ?? []).map((preg, idx) => (
                <div key={idx} className="space-y-1 bg-slate-50 p-2 rounded-xl border">
                  <label className="font-bold text-slate-800 block">{idx + 1}. {preg}</label>
                  <textarea
                    rows={2}
                    value={respuestas[idx] || ""}
                    onChange={(e) => setRespuestas((prev) => ({ ...prev, [idx]: e.target.value }))}
                    placeholder="Respuesta del candidato..."
                    className="w-full rounded-lg border px-2 py-1 bg-white"
                  />
                </div>
              ))}
            </div>
          )}
          <input value={fortalezas} onChange={(e) => setFortalezas(e.target.value)} placeholder="Fortalezas / notas clave..." className="w-full rounded-lg border px-2.5 py-1.5" />
          <button type="submit" className="w-full py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold">
            Guardar Entrevista y Solicitar VoBo
          </button>
        </form>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5 text-xs">
          <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
            <ClipboardCheck className="w-4 h-4 text-indigo-700" />
            Entrevistas Registradas y Visto Bueno ({entrevistas.length})
          </h4>
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {entrevistas.map((en) => (
              <div key={en.id} className="p-3 rounded-xl bg-slate-50 border space-y-1.5">
                <div className="flex justify-between items-center gap-2">
                  <strong className="text-slate-900">{en.folio} · {en.nombre_completo}</strong>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                    en.vobo_estatus === "APROBADO" ? "bg-emerald-100 text-emerald-900" : en.vobo_estatus === "RECHAZADO" ? "bg-rose-100 text-rose-900" : "bg-amber-100 text-amber-900"
                  }`}>
                    VoBo: {en.vobo_estatus}
                  </span>
                </div>
                <div className="text-[11px] text-slate-600">{en.nombre_paquete} · {en.recomendacion} · {en.fecha_entrevista}</div>
                {(en.respuestas_json ?? []).slice(0, 2).map((qa, i) => (
                  <div key={i} className="text-[11px] bg-white p-1.5 rounded border">
                    <span className="font-semibold text-slate-600">{qa.pregunta}</span>
                    <div className="text-slate-900">→ {qa.respuesta}</div>
                  </div>
                ))}
                <div className="flex gap-2 pt-1">
                  <button type="button" onClick={() => void handleVoBo(en.id, "APROBADO")} className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white font-bold inline-flex items-center gap-1">
                    <ThumbsUp className="w-3 h-3" /> Dar VoBo
                  </button>
                  <button type="button" onClick={() => void handleVoBo(en.id, "RECHAZADO")} className="px-2.5 py-1 rounded-lg bg-rose-700 text-white font-bold inline-flex items-center gap-1">
                    <ThumbsDown className="w-3 h-3" /> Rechazar
                  </button>
                </div>
              </div>
            ))}
            {entrevistas.length === 0 && <p className="text-slate-400 text-center py-6">Sin entrevistas registradas todavía.</p>}
          </div>
        </div>
      </div>

      {/* Catálogo Completo de Perfiles de Puesto */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
          <Briefcase className="w-4 h-4 text-emerald-700" />
          Catálogo de Perfiles de Puesto ({puestos.length} perfiles)
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {puestos.map((p) => (
            <div key={p.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="flex justify-between items-center gap-1">
                <strong className="text-slate-900">{p.nombre}</strong>
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-[10px] font-bold">
                  {p.area_funcional}
                </span>
              </div>
              <div className="text-[10px] font-mono text-slate-500">{p.codigo} · {p.empresa_aplicable} · {p.esquema_pago_base}</div>
              <div className="text-[11px] text-slate-700"><strong>Responsabilidades:</strong> {p.responsabilidades}</div>
              <div className="text-[11px] text-slate-600"><strong>Requisitos:</strong> {p.requisitos}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
