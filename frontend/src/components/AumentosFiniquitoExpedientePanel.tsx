import React, { useCallback, useEffect, useState } from "react";
import {
  Calculator,
  CheckCircle2,
  Download,
  FileText,
  FolderCheck,
  TrendingUp,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";

export interface TrabajadorLite {
  relacion_id: string;
  numero_empleado: string;
  nombre_completo: string;
  curp: string;
  empresa_clave: string;
  puesto_titulo: string;
}

interface PoliticaAumento {
  id: number;
  codigo_politica: string;
  nombre: string;
  tipo_incremento: string;
  porcentaje_min_pct: number;
  porcentaje_max_pct: number;
  antiguedad_minima_meses: number;
  requiere_aprobacion_direccion: boolean;
  criterios: string;
}

interface IncrementoRow {
  id: string;
  numero_empleado: string;
  nombre_completo: string;
  politica_nombre: string;
  salario_diario_anterior: number;
  porcentaje_aplicado: number;
  salario_diario_nuevo: number;
  impacto_mensual_estimado: number;
  fecha_efectiva: string;
  estatus: string;
}

interface FiniquitoCalcRes {
  numero_empleado: string;
  nombre_completo: string;
  dias_antiguedad: number;
  causa_baja: string;
  desglose: {
    dias_trabajados_pendientes: number;
    aguinaldo_proporcional_15d: number;
    vacaciones_proporcionales_lft: number;
    prima_vacacional_25_pct: number;
    indemnizacion_90_dias: number;
    prima_antiguedad_12d_anio: number;
  };
  total_finiquito_mxn: number;
}

interface ExpDocRow {
  id: string;
  tipo_documento: string;
  estatus: string;
  observaciones: string | null;
}

interface Props {
  session: AuthSession;
  trabajadores: TrabajadorLite[];
  mode: "aumentos" | "finiquito" | "expedientes";
  selectedRelId?: string;
}

export function AumentosFiniquitoExpedientePanel({
  session,
  trabajadores,
  mode,
  selectedRelId: controlledRelId,
}: Props) {
  const [politicas, setPoliticas] = useState<PoliticaAumento[]>([]);
  const [incrementos, setIncrementos] = useState<IncrementoRow[]>([]);

  // Form incremento
  const [incRelId, setIncRelId] = useState("");
  const [incPolId, setIncPolId] = useState("");
  const [incSalAnt, setIncSalAnt] = useState("330");
  const [incPct, setIncPct] = useState("6.0");
  const [incMotivo, setIncMotivo] = useState("Evaluación de desempeño sobresaliente");

  // Form finiquito LFT
  const [finRelId, setFinRelId] = useState("");
  const [finSal, setFinSal] = useState("330");
  const [finFecha, setFinFecha] = useState(new Date().toISOString().slice(0, 10));
  const [finDiasPend, setFinDiasPend] = useState("5");
  const [finCausa, setFinCausa] = useState("RENUNCIA_VOLUNTARIA");
  const [finRes, setFinRes] = useState<FiniquitoCalcRes | null>(null);

  // Expediente activo
  const [expRelId, setExpRelId] = useState("");
  const [expPct, setExpPct] = useState(0);
  const [expDocs, setExpDocs] = useState<ExpDocRow[]>([]);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAumentos = useCallback(async () => {
    try {
      const [pRes, iRes] = await Promise.all([
        apiRequest<{ items: PoliticaAumento[] }>("/api/v1/rh/personal/politicas-aumento", {
          token: session.access_token,
        }),
        apiRequest<{ items: IncrementoRow[] }>("/api/v1/rh/personal/incrementos", {
          token: session.access_token,
        }),
      ]);
      const pList = pRes.items ?? [];
      setPoliticas(pList);
      setIncrementos(iRes.items ?? []);
      if (!incPolId && pList.length > 0) setIncPolId(String(pList[0].id));
    } catch {
      // ignore offline
    }
  }, [session.access_token, incPolId]);

  const loadExpediente = useCallback(
    async (relId: string) => {
      if (!relId) return;
      try {
        const res = await apiRequest<{ cumplimiento_pct: number; documentos: ExpDocRow[] }>(
          `/api/v1/rh/personal/plantilla/${relId}/expediente`,
          { token: session.access_token }
        );
        setExpPct(res.cumplimiento_pct);
        setExpDocs(res.documentos ?? []);
      } catch {
        // ignore
      }
    },
    [session.access_token]
  );

  useEffect(() => {
    void loadAumentos();
    if (controlledRelId) {
      setIncRelId(controlledRelId);
      setFinRelId(controlledRelId);
      setExpRelId(controlledRelId);
    } else if (trabajadores.length > 0) {
      if (!incRelId) setIncRelId(trabajadores[0].relacion_id);
      if (!finRelId) setFinRelId(trabajadores[0].relacion_id);
      if (!expRelId) setExpRelId(trabajadores[0].relacion_id);
    }
  }, [loadAumentos, controlledRelId, trabajadores, incRelId, finRelId, expRelId]);

  useEffect(() => {
    if (mode === "expedientes" && expRelId) {
      void loadExpediente(expRelId);
    }
  }, [mode, expRelId, loadExpediente]);

  const handleRegistrarIncremento = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!incRelId || !incPolId) return;
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<{
        salario_diario_nuevo: number;
        impacto_mensual_estimado: number;
        estatus: string;
      }>("/api/v1/rh/personal/incrementos", {
        method: "POST",
        token: session.access_token,
        body: {
          relacion_laboral_id: incRelId,
          politica_id: Number(incPolId),
          salario_diario_anterior: Number(incSalAnt),
          porcentaje_aplicado: Number(incPct),
          motivo: incMotivo,
        },
      });
      setMsg(
        `Incremento registrado (${res.estatus}): Nuevo salario diario $${res.salario_diario_nuevo.toFixed(2)} MXN · Impacto mensual +$${res.impacto_mensual_estimado.toFixed(2)} MXN.`
      );
      await loadAumentos();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error registrando incremento.");
    }
  };

  const handleCalcularFiniquito = async (descargarPdf: boolean) => {
    if (!finRelId) return;
    setMsg(null);
    setErr(null);
    const body = {
      relacion_laboral_id: finRelId,
      salario_diario: Number(finSal),
      fecha_baja: finFecha,
      dias_trabajados_pendientes: Number(finDiasPend),
      causa_baja: finCausa,
      descargar_pdf: descargarPdf,
    };
    try {
      if (descargarPdf) {
        const resp = await fetch("/api/v1/rh/personal/finiquitos/calcular", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
        });
        if (!resp.ok) throw new Error("No fue posible generar el PDF del finiquito.");
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `Finiquito_LFT_${finFecha}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
        return;
      }
      const res = await apiRequest<FiniquitoCalcRes>("/api/v1/rh/personal/finiquitos/calcular", {
        method: "POST",
        token: session.access_token,
        body,
      });
      setFinRes(res);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error calculando finiquito.");
    }
  };

  const handleUpdateExpDoc = async (tipoDocumento: string, estatus: string) => {
    if (!expRelId) return;
    try {
      await apiRequest(`/api/v1/rh/personal/plantilla/${expRelId}/expediente`, {
        method: "PUT",
        token: session.access_token,
        body: { tipo_documento: tipoDocumento, estatus },
      });
      await loadExpediente(expRelId);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error actualizando documento.");
    }
  };

  return (
    <div className="space-y-4">
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" /> {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">
          {err}
        </div>
      )}

      {mode === "aumentos" && (
        <div className="space-y-4">
          {/* Políticas de Aumento */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {politicas.map((p) => (
              <div key={p.id} className="bg-white rounded-xl border border-slate-200 p-3.5 text-xs space-y-1">
                <div className="flex justify-between items-center gap-2">
                  <strong className="text-slate-900">{p.nombre}</strong>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-[10px] font-extrabold">
                    {p.porcentaje_min_pct}% – {p.porcentaje_max_pct}%
                  </span>
                </div>
                <p className="text-slate-600 text-[11px]">{p.criterios}</p>
                <div className="text-[10px] text-slate-500">
                  Antigüedad mín.: {p.antiguedad_minima_meses} meses ·{" "}
                  {p.requiere_aprobacion_direccion ? "Requiere aprobación Dirección" : "Aprobación automática RH"}
                </div>
              </div>
            ))}
          </div>

          {/* Calculadora y Registro de Incremento */}
          <form onSubmit={handleRegistrarIncremento} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs">
            <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-emerald-700" />
              Calcular y Registrar Incremento Salarial
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <select value={incRelId} onChange={(e) => setIncRelId(e.target.value)} className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-2 bg-white">
                {trabajadores.map((t) => (
                  <option key={t.relacion_id} value={t.relacion_id}>
                    {t.numero_empleado} — {t.nombre_completo}
                  </option>
                ))}
              </select>
              <select value={incPolId} onChange={(e) => setIncPolId(e.target.value)} className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-2 bg-white">
                {politicas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre} ({p.porcentaje_min_pct}–{p.porcentaje_max_pct}%)
                  </option>
                ))}
              </select>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Salario Diario Actual</label>
                <input type="number" step="0.01" value={incSalAnt} onChange={(e) => setIncSalAnt(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5" />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">% Incremento</label>
                <input type="number" step="0.1" value={incPct} onChange={(e) => setIncPct(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5" />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-600 mb-1">Motivo / Justificación</label>
                <input value={incMotivo} onChange={(e) => setIncMotivo(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5" />
              </div>
            </div>
            <div className="flex flex-wrap justify-between items-center gap-2 pt-1">
              <span className="text-slate-600">
                Nuevo salario estimado:{" "}
                <strong className="text-emerald-800">
                  ${(Number(incSalAnt || 0) * (1 + Number(incPct || 0) / 100)).toFixed(2)} MXN/día
                </strong>
              </span>
              <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-800 text-white font-bold">
                Registrar Incremento
              </button>
            </div>
          </form>

          {incrementos.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden text-xs">
              <div className="px-4 py-2.5 bg-slate-50 border-b font-bold text-slate-700">
                Historial de Incrementos ({incrementos.length})
              </div>
              <div className="divide-y divide-slate-100">
                {incrementos.map((i) => (
                  <div key={i.id} className="p-3 flex flex-wrap justify-between gap-2">
                    <div>
                      <strong>{i.nombre_completo}</strong> ({i.numero_empleado}) · {i.politica_nombre}
                      <div className="text-[11px] text-slate-500">
                        ${i.salario_diario_anterior} → <strong>${i.salario_diario_nuevo} MXN/día</strong> (+{i.porcentaje_aplicado}%) · Impacto +${i.impacto_mensual_estimado}/mes
                      </div>
                    </div>
                    <span className="self-start px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-[10px] font-bold">
                      {i.estatus}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {mode === "finiquito" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs">
          <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Calculator className="w-4 h-4 text-emerald-700" />
            Calculadora de Finiquito y Liquidación LFT México (Vacaciones Dignas 2026)
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">Trabajador</label>
              <select value={finRelId} onChange={(e) => setFinRelId(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 bg-white">
                {trabajadores.map((t) => (
                  <option key={t.relacion_id} value={t.relacion_id}>
                    {t.numero_empleado} — {t.nombre_completo}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Salario Diario</label>
              <input type="number" step="0.01" value={finSal} onChange={(e) => setFinSal(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Fecha de Baja</label>
              <input type="date" value={finFecha} onChange={(e) => setFinFecha(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Días Pendientes</label>
              <input type="number" step="0.5" value={finDiasPend} onChange={(e) => setFinDiasPend(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
            </div>
          </div>
          <div className="flex flex-wrap gap-3 items-center">
            <select value={finCausa} onChange={(e) => setFinCausa(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 bg-white font-bold">
              <option value="RENUNCIA_VOLUNTARIA">Renuncia Voluntaria</option>
              <option value="TERMINO_TEMPORADA">Término de Temporada</option>
              <option value="DESPIDO_JUSTIFICADO">Despido Justificado (Art. 47 LFT)</option>
              <option value="DESPIDO_INJUSTIFICADO">Despido Injustificado (90d + Prima Antigüedad)</option>
            </select>
            <button onClick={() => void handleCalcularFiniquito(false)} className="px-4 py-2 rounded-xl bg-emerald-800 text-white font-bold">
              Calcular Desglose LFT
            </button>
            <button onClick={() => void handleCalcularFiniquito(true)} className="px-4 py-2 rounded-xl bg-rose-700 text-white font-bold inline-flex items-center gap-1.5">
              <Download className="w-3.5 h-3.5" /> Descargar PDF
            </button>
          </div>

          {finRes && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-2">
              <div className="font-extrabold text-emerald-950">
                {finRes.nombre_completo} ({finRes.numero_empleado}) · Antigüedad: {finRes.dias_antiguedad} días
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div>Días pendientes: <strong>${finRes.desglose.dias_trabajados_pendientes.toLocaleString("es-MX")}</strong></div>
                <div>Aguinaldo prop. (15d): <strong>${finRes.desglose.aguinaldo_proporcional_15d.toLocaleString("es-MX")}</strong></div>
                <div>Vacaciones dignas: <strong>${finRes.desglose.vacaciones_proporcionales_lft.toLocaleString("es-MX")}</strong></div>
                <div>Prima vacacional 25%: <strong>${finRes.desglose.prima_vacacional_25_pct.toLocaleString("es-MX")}</strong></div>
                <div>Indemnización 90d: <strong>${finRes.desglose.indemnizacion_90_dias.toLocaleString("es-MX")}</strong></div>
                <div>Prima antigüedad: <strong>${finRes.desglose.prima_antiguedad_12d_anio.toLocaleString("es-MX")}</strong></div>
              </div>
              <div className="pt-2 border-t border-emerald-200 text-base font-black text-emerald-950">
                TOTAL FINIQUITO LFT: ${finRes.total_finiquito_mxn.toLocaleString("es-MX", { minimumFractionDigits: 2 })} MXN
              </div>
            </div>
          )}
        </div>
      )}

      {mode === "expedientes" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <FolderCheck className="w-4 h-4 text-emerald-700" />
              Expediente Digital por Trabajador Activo
            </h4>
            <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-900 font-extrabold">
              Cumplimiento: {expPct}%
            </span>
          </div>

          <select
            value={expRelId}
            onChange={(e) => setExpRelId(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white font-bold"
          >
            {trabajadores.map((t) => (
              <option key={t.relacion_id} value={t.relacion_id}>
                {t.numero_empleado} — {t.nombre_completo} ({t.empresa_clave} · {t.curp})
              </option>
            ))}
          </select>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {expDocs.map((d) => (
              <div
                key={d.id}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200"
              >
                <span className="font-bold text-slate-800 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-emerald-700" />
                  {d.tipo_documento}
                </span>
                <select
                  value={d.estatus}
                  onChange={(e) => void handleUpdateExpDoc(d.tipo_documento, e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1 text-[11px] font-bold bg-white"
                >
                  <option value="PENDIENTE">PENDIENTE</option>
                  <option value="RECIBIDO">RECIBIDO</option>
                  <option value="VALIDADO">VALIDADO</option>
                  <option value="NO_APLICA">NO_APLICA</option>
                </select>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
