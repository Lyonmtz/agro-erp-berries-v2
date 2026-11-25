import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Coffee, Play, Plus, RefreshCw, Square, Users } from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession, DailyEligibleWorker } from "../types";

interface Integrante {
  id: string;
  persona_id: string;
  numero_empleado: string;
  nombre_completo: string;
  en_pausa: boolean;
  pausa_motivo: string | null;
  minutos_pausa_total: number;
  lineas_atribuidas: number;
  retrabajo_atribuido: number;
}

interface Asignacion {
  id: string;
  fecha_jornada: string;
  modulo_codigo: string;
  lado: string;
  tramo_texto: string | null;
  labor_nombre: string;
  unidad_medida: string;
  meta_unidades: number;
  estatus: "PROPUESTO" | "POR_INICIAR" | "EN_CURSO" | "CERRADO";
  lineas_originales_hechas: number;
  lineas_retrabajo_hechas: number;
  saldo_pendiente: number;
  integrantes: Integrante[];
}

export function TabletCulturalesProgramadas({
  session,
  workers,
  onRequestNip,
}: {
  session: AuthSession;
  workers: DailyEligibleWorker[];
  onRequestNip: (title: string, summary: string, worker: DailyEligibleWorker, onOk: () => Promise<void>) => void;
}) {
  const [items, setItems] = useState<Asignacion[]>([]);
  const [cardErrors, setCardErrors] = useState<Record<string, string>>({});
  const [pickP1, setPickP1] = useState<Record<string, string>>({});
  const [pickP2, setPickP2] = useState<Record<string, string>>({});
  const [lineaNum, setLineaNum] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{ items: Asignacion[] }>("/api/v1/culturales-pro/asignaciones", {
        token: session.access_token,
      });
      setItems((res.items || []).filter((x) => x.estatus !== "CERRADO"));
    } catch {
      // silencioso offline
    }
  }, [session.access_token]);

  useEffect(() => {
    void load();
  }, [load]);

  const setCardErr = (id: string, text: string | null) =>
    setCardErrors((prev) => {
      const next = { ...prev };
      if (!text) delete next[id];
      else next[id] = text;
      return next;
    });

  const handleConfirmEquipo = (a: Asignacion) => {
    const p1 = pickP1[a.id];
    const p2 = pickP2[a.id];
    const ids = [p1, p2].filter(Boolean);
    if (ids.length === 0) {
      setCardErr(a.id, "Elige al menos 1 persona para confirmar el equipo.");
      return;
    }
    const w1 = workers.find((w) => w.person_id === ids[0]);
    const exec = async () => {
      try {
        setCardErr(a.id, null);
        await apiRequest(`/api/v1/culturales-pro/asignaciones/${a.id}/confirmar-equipo`, {
          method: "POST",
          token: session.access_token,
          body: { personas_ids: ids, nip_confirmado: true },
        });
        setMsg(`Equipo confirmado en ${a.modulo_codigo} ${a.lado}.`);
        await load();
      } catch (e) {
        setCardErr(a.id, e instanceof Error ? e.message : "Error confirmando equipo.");
      }
    };
    if (w1) {
      onRequestNip("Confirmar Equipo Cultural (NIP)", `${a.labor_nombre} · ${a.modulo_codigo} ${a.lado}`, w1, exec);
    } else {
      void exec();
    }
  };

  const handleIniciar = async (a: Asignacion) => {
    try {
      setCardErr(a.id, null);
      await apiRequest(`/api/v1/culturales-pro/asignaciones/${a.id}/iniciar`, {
        method: "POST",
        token: session.access_token,
      });
      setMsg(`Labor iniciada: ${a.labor_nombre} (${a.modulo_codigo} ${a.lado}).`);
      await load();
    } catch (e) {
      setCardErr(a.id, e instanceof Error ? e.message : "No se pudo iniciar la labor.");
    }
  };

  const handlePausa = async (a: Asignacion, ig: Integrante, accion: "INICIAR" | "REGRESAR", motivo: "COMIDA" | "BANO" | "OTRA_LABOR" = "BANO") => {
    try {
      setCardErr(a.id, null);
      await apiRequest(`/api/v1/culturales-pro/asignaciones/${a.id}/pausa`, {
        method: "POST",
        token: session.access_token,
        body: { persona_id: ig.persona_id, accion, motivo },
      });
      await load();
    } catch (e) {
      setCardErr(a.id, e instanceof Error ? e.message : "Error en pausa.");
    }
  };

  const handleLinea = async (a: Asignacion, esRetrabajo: boolean) => {
    try {
      setCardErr(a.id, null);
      const nlin = lineaNum[a.id] ? Number(lineaNum[a.id]) : null;
      await apiRequest(`/api/v1/culturales-pro/asignaciones/${a.id}/capturar-linea`, {
        method: "POST",
        token: session.access_token,
        body: { numero_linea: nlin, unidades: 1, es_retrabajo: esRetrabajo },
      });
      setLineaNum((p) => ({ ...p, [a.id]: "" }));
      await load();
    } catch (e) {
      setCardErr(a.id, e instanceof Error ? e.message : "Error capturando línea.");
    }
  };

  const handleCerrar = async (a: Asignacion) => {
    try {
      setCardErr(a.id, null);
      const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
      await apiRequest(`/api/v1/culturales-pro/asignaciones/${a.id}/cerrar`, {
        method: "POST",
        token: session.access_token,
        body: { reprogramar_para_fecha: a.saldo_pendiente > 0 ? tomorrow : null },
      });
      setMsg(`Turno cerrado en ${a.modulo_codigo} ${a.lado}.`);
      await load();
    } catch (e) {
      setCardErr(a.id, e instanceof Error ? e.message : "Error cerrando turno.");
    }
  };

  if (items.length === 0) return null;

  return (
    <div className="bg-indigo-50/70 rounded-2xl border-2 border-indigo-300 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-black text-indigo-950 flex items-center gap-1.5">
          <Users className="w-4 h-4 text-indigo-700" />
          Programado para tu Equipo (Grower · Jefatura) — {items.length} activas
        </h3>
        <button
          type="button"
          onClick={() => void load()}
          className="px-2.5 py-1 rounded-lg bg-white border border-indigo-200 text-xs font-bold inline-flex items-center gap-1"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Actualizar
        </button>
      </div>

      {msg && (
        <div className="p-2.5 rounded-xl bg-emerald-100 text-emerald-950 text-xs font-bold flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4" /> {msg}
        </div>
      )}

      <div className="space-y-3">
        {items.map((a) => (
          <div key={a.id} className="bg-white rounded-2xl border-2 border-slate-200 p-3.5 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-black text-sm text-slate-950">
                  {a.labor_nombre} · {a.modulo_codigo} ({a.lado})
                </div>
                <div className="text-[11px] text-slate-600">
                  Fecha jornada: <strong>{a.fecha_jornada}</strong> · Meta: <strong>{a.lineas_originales_hechas} / {a.meta_unidades} {a.unidad_medida}</strong>
                  {a.lineas_retrabajo_hechas > 0 ? ` · Retrabajo: ${a.lineas_retrabajo_hechas}` : ""}
                </div>
              </div>
              <span className={`px-2.5 py-1 rounded-full text-[11px] font-black ${a.estatus === "EN_CURSO" ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-950"}`}>
                {a.estatus}
              </span>
            </div>

            {/* Si falta confirmar equipo */}
            {a.estatus === "PROPUESTO" && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <select
                  value={pickP1[a.id] || ""}
                  onChange={(e) => setPickP1((p) => ({ ...p, [a.id]: e.target.value }))}
                  className="min-h-[42px] rounded-xl border px-2 font-bold"
                >
                  <option value="">Integrante 1...</option>
                  {workers.map((w) => (
                    <option key={w.person_id} value={w.person_id}>
                      {w.numero_empleado} · {w.nombre_operativo}
                    </option>
                  ))}
                </select>
                <select
                  value={pickP2[a.id] || ""}
                  onChange={(e) => setPickP2((p) => ({ ...p, [a.id]: e.target.value }))}
                  className="min-h-[42px] rounded-xl border px-2 font-bold"
                >
                  <option value="">Pareja (opcional)...</option>
                  {workers
                    .filter((w) => w.person_id !== pickP1[a.id])
                    .map((w) => (
                      <option key={w.person_id} value={w.person_id}>
                        {w.numero_empleado} · {w.nombre_operativo}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  onClick={() => handleConfirmEquipo(a)}
                  className="min-h-[42px] rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-black touch-manipulation"
                >
                  Confirmar Equipo (NIP)
                </button>
              </div>
            )}

            {/* Integrantes + Pausas individuales */}
            {a.integrantes.length > 0 && (
              <div className="space-y-1.5">
                {a.integrantes.map((ig) => (
                  <div
                    key={ig.id}
                    className={`p-2 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                      ig.en_pausa ? "bg-amber-50 border-amber-400" : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <div>
                      <span className="font-black text-slate-900">
                        {ig.numero_empleado} · {ig.nombre_completo}
                      </span>
                      <span className="ml-2 text-[11px] font-mono text-emerald-800 font-bold">
                        {ig.lineas_atribuidas} lín
                      </span>
                      {ig.en_pausa && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-200 text-amber-950 font-black text-[10px]">
                          PAUSA: {ig.pausa_motivo}
                        </span>
                      )}
                    </div>
                    {a.estatus === "EN_CURSO" && (
                      <div className="flex items-center gap-1">
                        {!ig.en_pausa ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void handlePausa(a, ig, "INICIAR", "COMIDA")}
                              className="px-2 py-1 rounded-lg bg-amber-100 text-amber-950 font-bold inline-flex items-center gap-1 touch-manipulation"
                            >
                              <Coffee className="w-3 h-3" /> Comida
                            </button>
                            <button
                              type="button"
                              onClick={() => void handlePausa(a, ig, "INICIAR", "BANO")}
                              className="px-2 py-1 rounded-lg bg-slate-200 text-slate-900 font-bold touch-manipulation"
                            >
                              Baño
                            </button>
                            <button
                              type="button"
                              onClick={() => void handlePausa(a, ig, "INICIAR", "OTRA_LABOR")}
                              className="px-2 py-1 rounded-lg bg-indigo-100 text-indigo-900 font-bold touch-manipulation"
                            >
                              Otra Labor
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handlePausa(a, ig, "REGRESAR")}
                            className="px-3 py-1 rounded-lg bg-emerald-700 text-white font-black touch-manipulation"
                          >
                            ✓ Regresó
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Botones de acción + error pegado junto al botón (mejora .4 del handoff!) */}
            {a.estatus === "POR_INICIAR" && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => void handleIniciar(a)}
                  className="w-full min-h-[48px] rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-black inline-flex items-center justify-center gap-1.5 touch-manipulation"
                >
                  <Play className="w-4 h-4" /> Iniciar Labor ({a.fecha_jornada})
                </button>
              </div>
            )}

            {a.estatus === "EN_CURSO" && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="number"
                  min={1}
                  value={lineaNum[a.id] || ""}
                  onChange={(e) => setLineaNum((p) => ({ ...p, [a.id]: e.target.value }))}
                  placeholder="# Línea (opc)"
                  className="w-28 min-h-[46px] rounded-xl border-2 border-slate-300 px-2.5 font-mono font-bold"
                />
                <button
                  type="button"
                  onClick={() => void handleLinea(a, false)}
                  className="flex-1 min-h-[46px] rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-black inline-flex items-center justify-center gap-1 touch-manipulation"
                >
                  <Plus className="w-4 h-4" /> +1 Línea Original
                </button>
                <button
                  type="button"
                  onClick={() => void handleLinea(a, true)}
                  className="px-3 min-h-[46px] rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 font-black touch-manipulation"
                >
                  +1 Retrabajo
                </button>
                <button
                  type="button"
                  onClick={() => void handleCerrar(a)}
                  className="px-3 min-h-[46px] rounded-xl bg-slate-900 text-white font-black inline-flex items-center gap-1 touch-manipulation"
                >
                  <Square className="w-3.5 h-3.5" /> Cerrar Turno
                </button>
              </div>
            )}

            {cardErrors[a.id] && (
              <div className="p-2.5 rounded-xl bg-rose-50 border-2 border-rose-300 text-rose-900 text-xs font-bold">
                {cardErrors[a.id]}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
