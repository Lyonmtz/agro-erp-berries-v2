import React, { useCallback, useEffect, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  MessageCircle,
  PhoneCall,
  RefreshCw,
  UserCheck,
  Users,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";

interface AtsResumen {
  vacantes: {
    vacantes_autorizadas?: number;
    vacantes_por_autorizar?: number;
    vacantes_cubiertas?: number;
  };
  bandeja: {
    sin_contactar?: number;
    llamar_hoy_o_vencidos?: number;
    citados?: number;
    confirmados_ingreso?: number;
    en_proceso?: number;
    contratados_portal?: number;
  };
  actividad: {
    contactos_hoy?: number;
    contactos_7d?: number;
    llamadas_7d?: number;
    whatsapp_7d?: number;
    presencial_7d?: number;
    exitosos_7d?: number;
  };
  por_reclutador: Array<{
    reclutador: string;
    hoy: number;
    ultimos_7d: number;
    citados_o_confirmados: number;
  }>;
  agenda: Array<{
    id: string;
    folio: string;
    nombre_completo: string;
    telefono: string;
    area_interes: string;
    estado: string;
    canal_origen: string;
    ultimo_resultado_contacto: string | null;
    proxima_accion_en: string | null;
    total_contactos: number;
  }>;
}

interface ContactoItem {
  id: string;
  canal_contacto: string;
  resultado: string;
  proxima_accion_en: string | null;
  nota: string | null;
  registrado_por_nombre: string;
  creado_en: string;
}

const RESULTADO_LABEL: Record<string, string> = {
  CONTESTO_CITADO: "Citado ✓",
  NO_CONTESTO: "No contestó",
  VOLVER_A_LLAMAR: "Volver a llamar",
  CONFIRMO_INGRESO: "Confirmó ingreso",
  NO_INTERESADO: "No le interesó",
  NUMERO_INCORRECTO: "Número incorrecto",
};

const RESULTADO_STYLE: Record<string, string> = {
  CONTESTO_CITADO: "bg-emerald-100 text-emerald-900 border-emerald-300",
  CONFIRMO_INGRESO: "bg-sky-100 text-sky-900 border-sky-300",
  VOLVER_A_LLAMAR: "bg-amber-100 text-amber-900 border-amber-300",
  NO_CONTESTO: "bg-slate-100 text-slate-700 border-slate-300",
  NO_INTERESADO: "bg-rose-100 text-rose-900 border-rose-300",
  NUMERO_INCORRECTO: "bg-rose-100 text-rose-900 border-rose-300",
};

const CANAL_LABEL: Record<string, string> = {
  TELEFONO: "Teléfono",
  WHATSAPP: "WhatsApp",
  PRESENCIAL: "Presencial",
  OTRO: "Otro",
};

export function RhAtsResumenBar({
  session,
  refreshKey,
  onSelectCandidato,
}: {
  session: AuthSession;
  refreshKey: number;
  onSelectCandidato: (id: string) => void;
}) {
  const [data, setData] = useState<AtsResumen | null>(null);
  const [showAgenda, setShowAgenda] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<AtsResumen>("/api/v1/rh/ats/resumen", {
        token: session.access_token,
      });
      setData(res);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [session.access_token]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  if (!data) return null;

  const vacAut = data.vacantes.vacantes_autorizadas ?? 0;
  const vacPend = data.vacantes.vacantes_por_autorizar ?? 0;
  const contratados = data.bandeja.contratados_portal ?? 0;
  const pctAvance = vacAut > 0 ? Math.min(100, Math.round((contratados / vacAut) * 100)) : 0;

  return (
    <div className="bg-white rounded-2xl border-2 border-indigo-200 p-3.5 shadow-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PhoneCall className="w-4 h-4 text-indigo-700" />
          <h3 className="text-xs sm:text-sm font-black text-indigo-950">
            CRM de Reclutamiento (ATS) — Avance de Vacantes y Actividad Diaria
          </h3>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowAgenda((v) => !v)}
            className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-300 text-indigo-900 text-[11px] font-extrabold inline-flex items-center gap-1"
          >
            <CalendarClock className="w-3.5 h-3.5" />
            {showAgenda
              ? "Ocultar Agenda"
              : `Agenda de Llamadas / Citas (${data.agenda.length})`}
          </button>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600"
            title="Actualizar métricas ATS"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* 4 tarjetas claras para Direccion y Reclutamiento */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-2.5 space-y-1">
          <div className="text-[10px] font-bold text-indigo-800 uppercase">Avance vs Vacantes (F01)</div>
          <div className="text-lg font-black text-indigo-950">
            {contratados} contratados / {vacAut} aut.
          </div>
          <div className="w-full h-1.5 rounded-full bg-indigo-100 overflow-hidden">
            <div className="h-full bg-indigo-700 rounded-full" style={{ width: `${pctAvance}%` }} />
          </div>
          <div className="text-[10px] text-slate-600">
            {vacPend > 0 ? `${vacPend} vacantes por autorizar · ` : ""}
            En proceso: <strong>{data.bandeja.en_proceso ?? 0}</strong>
          </div>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-2.5">
          <div className="text-[10px] font-bold text-amber-900 uppercase">Bandeja del Reclutador</div>
          <div className="text-lg font-black text-amber-950">
            {data.bandeja.sin_contactar ?? 0} sin contactar
          </div>
          <div className="text-[10px] text-amber-900 font-semibold">
            Llamar hoy/vencidos: <strong>{data.bandeja.llamar_hoy_o_vencidos ?? 0}</strong>
          </div>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-2.5">
          <div className="text-[10px] font-bold text-emerald-900 uppercase">Citados y Confirmados</div>
          <div className="text-lg font-black text-emerald-950">
            {data.bandeja.citados ?? 0} citados · {data.bandeja.confirmados_ingreso ?? 0} conf.
          </div>
          <div className="text-[10px] text-emerald-800 font-semibold">
            Exitosos últimos 7 días: <strong>{data.actividad.exitosos_7d ?? 0}</strong>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
          <div className="text-[10px] font-bold text-slate-600 uppercase">Actividad (Llamadas / WA)</div>
          <div className="text-lg font-black text-slate-900">
            {data.actividad.contactos_hoy ?? 0} hoy · {data.actividad.contactos_7d ?? 0} (7d)
          </div>
          <div className="text-[10px] text-slate-600">
            Tel: {data.actividad.llamadas_7d ?? 0} · WA: {data.actividad.whatsapp_7d ?? 0} · Pres:{" "}
            {data.actividad.presencial_7d ?? 0}
          </div>
        </div>
      </div>

      {/* Productividad por reclutador (si ya hay registros) */}
      {data.por_reclutador.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] pt-0.5">
          <span className="font-bold text-slate-600 inline-flex items-center gap-1">
            <Users className="w-3.5 h-3.5 text-indigo-700" /> Ritmo por reclutador (7 días):
          </span>
          {data.por_reclutador.map((r) => (
            <span
              key={r.reclutador}
              className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 font-semibold text-slate-800"
            >
              {r.reclutador}: <strong>{r.hoy}</strong> hoy · <strong>{r.ultimos_7d}</strong> sem. (
              {r.citados_o_confirmados} citados)
            </span>
          ))}
        </div>
      )}

      {/* Agenda desplegable de llamadas y citas */}
      {showAgenda && (
        <div className="border-t pt-2.5 space-y-1.5">
          <div className="text-[11px] font-extrabold text-indigo-950">
            Candidatos en seguimiento / citados (clic para abrir ficha):
          </div>
          {data.agenda.length === 0 ? (
            <div className="text-xs text-slate-500 py-2">
              Aún no hay llamadas ni citas registradas. Abre cualquier candidato y registra su primer contacto en 5 segundos.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto">
              {data.agenda.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => onSelectCandidato(a.id)}
                  className="text-left p-2 rounded-xl border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/40 flex items-center justify-between gap-2 text-[11px]"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">{a.nombre_completo}</div>
                    <div className="text-[10px] text-slate-500">
                      {a.folio} · {a.area_interes} · {a.total_contactos} contacto(s)
                    </div>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                      RESULTADO_STYLE[a.ultimo_resultado_contacto || ""] || "bg-slate-100"
                    }`}
                  >
                    {RESULTADO_LABEL[a.ultimo_resultado_contacto || ""] || a.estado}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function RhAtsBitacoraCandidato({
  session,
  solicitudId,
  onContactoGuardado,
}: {
  session: AuthSession;
  solicitudId: string;
  onContactoGuardado: () => void;
}) {
  const [items, setItems] = useState<ContactoItem[]>([]);
  const [canal, setCanal] = useState<"TELEFONO" | "WHATSAPP" | "PRESENCIAL">("TELEFONO");
  const [resultado, setResultado] = useState<
    "CONTESTO_CITADO" | "NO_CONTESTO" | "VOLVER_A_LLAMAR" | "CONFIRMO_INGRESO" | "NO_INTERESADO"
  >("CONTESTO_CITADO");
  const [proximaFecha, setProximaFecha] = useState("");
  const [nota, setNota] = useState("");
  const [saving, setSaving] = useState(false);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const loadContactos = useCallback(async () => {
    try {
      const res = await apiRequest<{ items: ContactoItem[] }>(
        `/api/v1/rh/ats/candidatos/${solicitudId}/contactos`,
        { token: session.access_token }
      );
      setItems(res.items ?? []);
    } catch {
      // silent
    }
  }, [session.access_token, solicitudId]);

  useEffect(() => {
    void loadContactos();
    setOkMsg(null);
  }, [loadContactos]);

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setOkMsg(null);
    try {
      await apiRequest(`/api/v1/rh/ats/candidatos/${solicitudId}/contactos`, {
        method: "POST",
        token: session.access_token,
        body: {
          canal_contacto: canal,
          resultado,
          proxima_accion_en: proximaFecha ? new Date(proximaFecha).toISOString() : null,
          nota: nota.trim() || null,
        },
      });
      setNota("");
      setProximaFecha("");
      setOkMsg("Contacto guardado en bitácora.");
      await loadContactos();
      onContactoGuardado();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border-2 border-indigo-200 bg-indigo-50/40 p-3 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-extrabold text-indigo-950 flex items-center gap-1.5">
          <PhoneCall className="w-4 h-4 text-indigo-700" />
          Bitácora de Llamadas / WhatsApp ({items.length})
        </h4>
        {okMsg && (
          <span className="text-[11px] font-bold text-emerald-700 inline-flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" /> {okMsg}
          </span>
        )}
      </div>

      <form onSubmit={handleGuardar} className="space-y-2">
        {/* Canal en 1 clic */}
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "TELEFONO", label: "Teléfono", Icon: PhoneCall },
              { id: "WHATSAPP", label: "WhatsApp", Icon: MessageCircle },
              { id: "PRESENCIAL", label: "Presencial", Icon: UserCheck },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setCanal(id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1 ${
                canal === id
                  ? "bg-indigo-700 text-white border-indigo-800"
                  : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
              }`}
            >
              <Icon className="w-3 h-3" /> {label}
            </button>
          ))}
        </div>

        {/* Resultado en 1 clic */}
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              "CONTESTO_CITADO",
              "NO_CONTESTO",
              "VOLVER_A_LLAMAR",
              "CONFIRMO_INGRESO",
              "NO_INTERESADO",
            ] as const
          ).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setResultado(r)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                resultado === r
                  ? "ring-2 ring-indigo-600 " + (RESULTADO_STYLE[r] || "bg-slate-100")
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {RESULTADO_LABEL[r]}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <input
            type="text"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="Nota rápida (ej. Viene el lunes 8am con INE y CURP)..."
            className="sm:col-span-6 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          />
          <input
            type="datetime-local"
            value={proximaFecha}
            onChange={(e) => setProximaFecha(e.target.value)}
            title="Fecha/hora de cita o próxima llamada (opcional)"
            className="sm:col-span-4 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px]"
          />
          <button
            type="submit"
            disabled={saving}
            className="sm:col-span-2 px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-black text-xs"
          >
            {saving ? "..." : "Guardar"}
          </button>
        </div>
      </form>

      {/* Historial de contactos */}
      {items.length > 0 && (
        <div className="space-y-1 max-h-36 overflow-y-auto pt-1 border-t border-indigo-200">
          {items.map((c) => (
            <div
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-lg px-2.5 py-1.5 border border-slate-200 text-[11px]"
            >
              <div className="space-y-0.5">
                <span className="font-bold text-slate-900">
                  {CANAL_LABEL[c.canal_contacto] || c.canal_contacto} ·{" "}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${
                    RESULTADO_STYLE[c.resultado] || "bg-slate-100"
                  }`}
                >
                  {RESULTADO_LABEL[c.resultado] || c.resultado}
                </span>
                {c.nota && <span className="ml-1.5 text-slate-700">— {c.nota}</span>}
              </div>
              <div className="text-[10px] text-slate-500">
                {c.registrado_por_nombre} · {c.creado_en.slice(0, 16).replace("T", " ")}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
