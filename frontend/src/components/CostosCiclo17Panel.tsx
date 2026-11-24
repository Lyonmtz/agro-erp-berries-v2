import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  FileSpreadsheet,
  Save,
  TrendingUp,
  X,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import { exportObjectsToCsv } from "../utils/exportCsv";
import { CostosSemanalFacturacionPanel } from "./CostosSemanalFacturacionPanel";

interface CicloLite {
  id: number;
  codigo_ciclo: string;
  cultivo_codigo: "FRAMB" | "FRESA" | "ARAND";
  nombre_ciclo: string;
  plantas_totales: number;
  cajas_totales: number;
  ingresos_totales_mxn: number;
  costo_total_mxn: number;
  utilidad_neta_mxn: number;
  margen_pct: number;
  capitulos_mapeados: number;
  capitulos_por_confirmar: number;
  capitulos_solo_erp: number;
}

interface CapituloRow {
  id: number;
  orden: number;
  codigo_capitulo: string;
  nombre_capitulo: string;
  fuente_datos: string;
  cuentas_merqry: string | null;
  monto_merqry_mxn: number;
  monto_erp_efectivo_mxn: number;
  monto_ajuste_manual_mxn: number;
  costo_total_mxn: number;
  costo_por_caja_mxn: number;
  participacion_pct: number;
  estatus_mapeo_merqry: "MAPEADO" | "POR_CONFIRMAR_REPORTE" | "SOLO_ERP";
  reporte_merqry_requerido: string | null;
  observaciones: string | null;
}

interface EscenarioSensibilidad {
  nombre: string;
  cajas_proyectadas: number;
  costo_total_mxn: number;
  costo_usd_caja: number;
  utilidad_precio_1_mxn: number;
  margen_precio_1_pct: number;
  margen_precio_2_pct: number;
  precio_objetivo_15_usd: number;
  precio_objetivo_20_usd: number;
  precio_objetivo_25_usd: number;
  precio_objetivo_20_con_bio_usd: number;
}

interface CicloDetalle {
  cabecera: {
    id: number;
    codigo_ciclo: string;
    cultivo_codigo: string;
    nombre_ciclo: string;
    fecha_inicio: string;
    fecha_fin: string;
    plantas_totales: number;
    cajas_exportacion: number;
    cajas_nacional: number;
    ingresos_exportacion_mxn: number;
    ingresos_nacional_neto_mxn: number;
    tipo_cambio_usd: number;
    factor_imss: number;
    factor_efectivo: number;
    apoyo_bio_pct: number;
    notas: string | null;
  };
  resumen: {
    cajas_totales: number;
    ingresos_totales_mxn: number;
    precio_promedio_caja_mxn: number;
    costo_total_mxn: number;
    costo_merqry_mxn: number;
    costo_erp_efectivo_mxn: number;
    costo_por_caja_mxn: number;
    costo_por_caja_usd: number;
    utilidad_neta_mxn: number;
    utilidad_por_caja_mxn: number;
    margen_utilidad_pct: number;
  };
  capitulos: CapituloRow[];
  sensibilidad: EscenarioSensibilidad[];
  checklist_merqry_pendiente: Array<{
    orden: number;
    capitulo: string;
    estatus: string;
    cuentas_merqry: string | null;
    reporte_requerido: string | null;
  }>;
}

const fmtMxn = (n: number) =>
  `$${n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function CostosCiclo17Panel({ session }: { session: AuthSession }) {
  const [ciclos, setCiclos] = useState<CicloLite[]>([]);
  const [selCicloId, setSelCicloId] = useState<number | null>(null);
  const [det, setDet] = useState<CicloDetalle | null>(null);
  const [viewMode, setViewMode] = useState<"resumen_17" | "semanal" | "facturacion">("resumen_17");

  // Edición de capítulo
  const [editCap, setEditCap] = useState<CapituloRow | null>(null);
  const [eMerqry, setEMerqry] = useState("0");
  const [eErp, setEErp] = useState("0");
  const [eAjuste, setEAjuste] = useState("0");
  const [eCuenta, setECuenta] = useState("");
  const [eEstatus, setEEstatus] = useState<"MAPEADO" | "POR_CONFIRMAR_REPORTE" | "SOLO_ERP">("MAPEADO");
  const [eObs, setEObs] = useState("");

  // Edición rápida de ingresos / cajas (útil para Fresa y Arándano)
  const [editCab, setEditCab] = useState(false);
  const [cExp, setCExp] = useState("0");
  const [cNac, setCNac] = useState("0");
  const [iExp, setIExp] = useState("0");
  const [iNac, setINac] = useState("0");

  // Simulador sensibilidad
  const [simTc, setSimTc] = useState("18.0");
  const [simP1, setSimP1] = useState("19.0");
  const [simP2, setSimP2] = useState("20.5");
  const [simBio, setSimBio] = useState("13.0");
  const [escenarios, setEscenarios] = useState<EscenarioSensibilidad[]>([]);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadCiclos = useCallback(async () => {
    try {
      const res = await apiRequest<{ ciclos: CicloLite[] }>("/api/v1/costos-org/ciclos", {
        token: session.access_token,
      });
      const list = res.ciclos ?? [];
      setCiclos(list);
      if (selCicloId === null && list.length > 0) setSelCicloId(list[0].id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando ciclos de costos.");
    }
  }, [session.access_token, selCicloId]);

  const loadDetalle = useCallback(
    async (cid: number) => {
      try {
        const res = await apiRequest<CicloDetalle>(`/api/v1/costos-org/ciclos/${cid}`, {
          token: session.access_token,
        });
        setDet(res);
        setEscenarios(res.sensibilidad ?? []);
        setSimTc(String(res.cabecera.tipo_cambio_usd));
        setSimBio(String(res.cabecera.apoyo_bio_pct));
        setCExp(String(res.cabecera.cajas_exportacion));
        setCNac(String(res.cabecera.cajas_nacional));
        setIExp(String(res.cabecera.ingresos_exportacion_mxn));
        setINac(String(res.cabecera.ingresos_nacional_neto_mxn));
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Error cargando detalle de 17 capítulos.");
      }
    },
    [session.access_token]
  );

  useEffect(() => {
    void loadCiclos();
  }, [loadCiclos]);

  useEffect(() => {
    if (selCicloId !== null) void loadDetalle(selCicloId);
  }, [selCicloId, loadDetalle]);

  const openEditCap = (k: CapituloRow) => {
    setEditCap(k);
    setEMerqry(String(k.monto_merqry_mxn));
    setEErp(String(k.monto_erp_efectivo_mxn));
    setEAjuste(String(k.monto_ajuste_manual_mxn));
    setECuenta(k.cuentas_merqry || "");
    setEEstatus(k.estatus_mapeo_merqry);
    setEObs(k.observaciones || "");
    setMsg(null);
    setErr(null);
  };

  const handleSaveCap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editCap || selCicloId === null) return;
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/costos-org/ciclos/${selCicloId}/capitulos/${editCap.id}`, {
        method: "PUT",
        token: session.access_token,
        body: {
          monto_merqry_mxn: Number(eMerqry),
          monto_erp_efectivo_mxn: Number(eErp),
          monto_ajuste_manual_mxn: Number(eAjuste),
          cuentas_merqry: eCuenta.trim() || null,
          estatus_mapeo_merqry: eEstatus,
          observaciones: eObs.trim() || null,
        },
      });
      setMsg(`Capítulo "${editCap.nombre_capitulo}" actualizado.`);
      setEditCap(null);
      await loadDetalle(selCicloId);
      await loadCiclos();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error guardando capítulo.");
    }
  };

  const handleSaveCab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selCicloId === null) return;
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/costos-org/ciclos/${selCicloId}/cabecera`, {
        method: "PUT",
        token: session.access_token,
        body: {
          cajas_exportacion: Number(cExp),
          cajas_nacional: Number(cNac),
          ingresos_exportacion_mxn: Number(iExp),
          ingresos_nacional_neto_mxn: Number(iNac),
        },
      });
      setMsg("Ingresos y cajas del ciclo actualizados.");
      setEditCab(false);
      await loadDetalle(selCicloId);
      await loadCiclos();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error guardando cabecera.");
    }
  };

  const handleSimular = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selCicloId === null) return;
    setErr(null);
    try {
      const res = await apiRequest<{ escenarios: EscenarioSensibilidad[] }>(
        `/api/v1/costos-org/ciclos/${selCicloId}/simular-sensibilidad`,
        {
          method: "POST",
          token: session.access_token,
          body: {
            tipo_cambio_usd: Number(simTc),
            precio_1_usd: Number(simP1),
            precio_2_usd: Number(simP2),
            apoyo_bio_pct: Number(simBio),
          },
        }
      );
      setEscenarios(res.escenarios ?? []);
      setMsg("Escenarios de sensibilidad y precios objetivo 15% / 20% / 25% recalculados.");
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error simulando sensibilidad.");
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

      {/* Selector de Cultivo / Ciclo */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {ciclos.map((c) => {
          const active = c.id === selCicloId;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setSelCicloId(c.id);
                setEditCap(null);
                setEditCab(false);
              }}
              className={`text-left p-3.5 rounded-2xl border-2 transition text-xs space-y-1 ${
                active
                  ? "bg-emerald-900 text-white border-emerald-950 shadow-sm"
                  : "bg-white text-slate-900 border-slate-200 hover:border-emerald-400"
              }`}
            >
              <div className="flex justify-between items-center">
                <span className={`font-mono text-[10px] font-black ${active ? "text-emerald-300" : "text-emerald-700"}`}>
                  {c.cultivo_codigo} · {c.plantas_totales.toLocaleString("es-MX")} plantas
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                    c.margen_pct > 0
                      ? active
                        ? "bg-emerald-400 text-emerald-950"
                        : "bg-emerald-100 text-emerald-900"
                      : "bg-amber-100 text-amber-900"
                  }`}
                >
                  Margen: {c.margen_pct}%
                </span>
              </div>
              <div className="font-extrabold text-sm">{c.nombre_ciclo}</div>
              <div className={`text-[11px] font-mono ${active ? "text-emerald-100" : "text-slate-600"}`}>
                Utilidad: {fmtMxn(c.utilidad_neta_mxn)} · {c.capitulos_por_confirmar} por mapear Merqry
              </div>
            </button>
          );
        })}
      </div>

      {det && (
        <>
          {/* Sub-pestañas de operación en tiempo real */}
          <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1.5 rounded-xl border border-slate-200 text-xs font-bold">
            {(
              [
                { id: "resumen_17", label: "1. Resumen 17 Capítulos, Sensibilidad y Checklist Merqry" },
                { id: "semanal", label: "2. Captura Semanal e Importador CSV Merqry (Tiempo Real)" },
                { id: "facturacion", label: "3. Facturación en Cajas y Pagos (Cobranza)" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setViewMode(t.id)}
                className={`px-3.5 py-1.5 rounded-lg transition ${
                  viewMode === t.id ? "bg-white text-emerald-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {viewMode === "semanal" && (
            <CostosSemanalFacturacionPanel
              session={session}
              cicloId={det.cabecera.id}
              mode="semanal"
              onChanged={async () => {
                await loadDetalle(det.cabecera.id);
                await loadCiclos();
              }}
            />
          )}

          {viewMode === "facturacion" && (
            <CostosSemanalFacturacionPanel
              session={session}
              cicloId={det.cabecera.id}
              mode="facturacion"
              onChanged={async () => {
                await loadDetalle(det.cabecera.id);
                await loadCiclos();
              }}
            />
          )}

          {viewMode === "resumen_17" && (
            <>
          {/* KPIs Ejecutivos del Estado de Resultados del Ciclo */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <div className="bg-white rounded-xl p-3.5 border border-slate-200">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Cajas Totales</div>
              <div className="text-xl font-black text-slate-900 font-mono">
                {det.resumen.cajas_totales.toLocaleString("es-MX", { maximumFractionDigits: 2 })}
              </div>
              <div className="text-[10px] text-slate-500">
                Exp: {det.cabecera.cajas_exportacion.toLocaleString("es-MX")} · Nac:{" "}
                {det.cabecera.cajas_nacional.toLocaleString("es-MX")}
              </div>
            </div>
            <div className="bg-white rounded-xl p-3.5 border border-emerald-200">
              <div className="text-[10px] font-bold text-emerald-700 uppercase">Ingresos Totales</div>
              <div className="text-lg font-black text-emerald-900 font-mono">
                {fmtMxn(det.resumen.ingresos_totales_mxn)}
              </div>
              <div className="text-[10px] text-slate-500">
                {fmtMxn(det.resumen.precio_promedio_caja_mxn)} / caja
              </div>
            </div>
            <div className="bg-white rounded-xl p-3.5 border border-slate-200">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Costo Total (17 Cap.)</div>
              <div className="text-lg font-black text-slate-900 font-mono">
                {fmtMxn(det.resumen.costo_total_mxn)}
              </div>
              <div className="text-[10px] text-slate-500">
                {fmtMxn(det.resumen.costo_por_caja_mxn)} / caja (${det.resumen.costo_por_caja_usd} USD)
              </div>
            </div>
            <div className="bg-white rounded-xl p-3.5 border border-amber-200">
              <div className="text-[10px] font-bold text-amber-800 uppercase">Merqry vs ERP Efectivo</div>
              <div className="text-[11px] font-mono font-bold text-slate-900 mt-0.5">
                Merqry: {fmtMxn(det.resumen.costo_merqry_mxn)}
              </div>
              <div className="text-[11px] font-mono font-bold text-amber-900">
                ERP/Efec: {fmtMxn(det.resumen.costo_erp_efectivo_mxn)}
              </div>
            </div>
            <div className="bg-emerald-900 text-white rounded-xl p-3.5">
              <div className="text-[10px] font-bold text-emerald-200 uppercase">Utilidad Neta del Ciclo</div>
              <div className="text-lg font-black font-mono">{fmtMxn(det.resumen.utilidad_neta_mxn)}</div>
              <div className="text-[10px] text-emerald-200">
                {fmtMxn(det.resumen.utilidad_por_caja_mxn)}/caja · <strong>{det.resumen.margen_utilidad_pct}%</strong>
              </div>
            </div>
          </div>

          {/* Tabla de los 17 Capítulos Oficiales */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                Estado de Costos — 17 Capítulos ({det.cabecera.nombre_ciclo})
              </h4>
              <div className="flex flex-wrap gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setEditCab((v) => !v)}
                  className="px-3 py-1 rounded-lg bg-slate-800 text-white font-bold inline-flex items-center gap-1"
                >
                  <Edit3 className="w-3.5 h-3.5" /> Editar Ingresos / Cajas
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportObjectsToCsv(
                      `Costos_17_Capitulos_${det.cabecera.codigo_ciclo}.csv`,
                      [
                        { key: "orden", label: "#" },
                        { key: "nombre_capitulo", label: "Capítulo" },
                        { key: "fuente_datos", label: "Fuente" },
                        { key: "cuentas_merqry", label: "Cuentas Merqry" },
                        { key: "monto_merqry_mxn", label: "Monto Merqry MXN" },
                        { key: "monto_erp_efectivo_mxn", label: "Monto ERP/Efectivo MXN" },
                        { key: "costo_total_mxn", label: "Costo Total MXN" },
                        { key: "costo_por_caja_mxn", label: "Costo / Caja MXN" },
                        { key: "participacion_pct", label: "% Costo" },
                        { key: "estatus_mapeo_merqry", label: "Estatus Mapeo" },
                      ],
                      det.capitulos as unknown as Record<string, unknown>[]
                    )
                  }
                  className="px-3 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </button>
              </div>
            </div>

            {editCab && (
              <form onSubmit={handleSaveCab} className="p-4 bg-slate-100 border-b grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                <label>
                  <span className="text-[10px] font-bold text-slate-600">Cajas Exportación</span>
                  <input type="number" step="0.01" value={cExp} onChange={(e) => setCExp(e.target.value)} className="w-full mt-0.5 rounded border px-2 py-1 bg-white font-mono" />
                </label>
                <label>
                  <span className="text-[10px] font-bold text-slate-600">Cajas Nacional</span>
                  <input type="number" step="0.01" value={cNac} onChange={(e) => setCNac(e.target.value)} className="w-full mt-0.5 rounded border px-2 py-1 bg-white font-mono" />
                </label>
                <label>
                  <span className="text-[10px] font-bold text-slate-600">Ingresos Exp. MXN</span>
                  <input type="number" step="0.01" value={iExp} onChange={(e) => setIExp(e.target.value)} className="w-full mt-0.5 rounded border px-2 py-1 bg-white font-mono" />
                </label>
                <label>
                  <span className="text-[10px] font-bold text-slate-600">Ingresos Nac. Neto MXN</span>
                  <input type="number" step="0.01" value={iNac} onChange={(e) => setINac(e.target.value)} className="w-full mt-0.5 rounded border px-2 py-1 bg-white font-mono" />
                </label>
                <div className="flex items-end">
                  <button type="submit" className="w-full py-1.5 rounded-lg bg-emerald-800 text-white font-bold">
                    Guardar Ingresos
                  </button>
                </div>
              </form>
            )}

            {editCap && (
              <form onSubmit={handleSaveCap} className="p-4 bg-emerald-50 border-b border-emerald-300 space-y-2.5 text-xs">
                <div className="flex justify-between items-center">
                  <strong className="text-emerald-950">Editando: {editCap.nombre_capitulo}</strong>
                  <button type="button" onClick={() => setEditCap(null)}>
                    <X className="w-4 h-4 text-slate-600" />
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <label>
                    <span className="text-[10px] font-bold text-slate-600">Monto Merqry MXN</span>
                    <input type="number" step="0.01" value={eMerqry} onChange={(e) => setEMerqry(e.target.value)} className="w-full mt-0.5 rounded border px-2 py-1 bg-white font-mono" />
                  </label>
                  <label>
                    <span className="text-[10px] font-bold text-slate-600">Monto ERP / Efectivo MXN</span>
                    <input type="number" step="0.01" value={eErp} onChange={(e) => setEErp(e.target.value)} className="w-full mt-0.5 rounded border px-2 py-1 bg-white font-mono" />
                  </label>
                  <label>
                    <span className="text-[10px] font-bold text-slate-600">Ajuste Manual MXN</span>
                    <input type="number" step="0.01" value={eAjuste} onChange={(e) => setEAjuste(e.target.value)} className="w-full mt-0.5 rounded border px-2 py-1 bg-white font-mono" />
                  </label>
                  <label>
                    <span className="text-[10px] font-bold text-slate-600">Estatus Mapeo Merqry</span>
                    <select value={eEstatus} onChange={(e) => setEEstatus(e.target.value as typeof eEstatus)} className="w-full mt-0.5 rounded border px-2 py-1 bg-white font-bold">
                      <option value="MAPEADO">MAPEADO</option>
                      <option value="POR_CONFIRMAR_REPORTE">POR CONFIRMAR REPORTE</option>
                      <option value="SOLO_ERP">SOLO ERP</option>
                    </select>
                  </label>
                  <label>
                    <span className="text-[10px] font-bold text-slate-600">Cuenta(s) Merqry</span>
                    <input value={eCuenta} onChange={(e) => setECuenta(e.target.value)} className="w-full mt-0.5 rounded border px-2 py-1 bg-white font-mono" />
                  </label>
                </div>
                <div className="flex gap-2">
                  <input value={eObs} onChange={(e) => setEObs(e.target.value)} placeholder="Observaciones / reporte exacto..." className="flex-1 rounded border px-2 py-1 bg-white" />
                  <button type="submit" className="px-4 py-1.5 rounded-lg bg-emerald-800 text-white font-bold inline-flex items-center gap-1">
                    <Save className="w-3.5 h-3.5" /> Guardar
                  </button>
                </div>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                  <tr>
                    <th className="px-3 py-2">Capítulo</th>
                    <th className="px-3 py-2">Merqry (Solo Lectura)</th>
                    <th className="px-3 py-2">ERP / Efectivo</th>
                    <th className="px-3 py-2 text-right">Costo Total</th>
                    <th className="px-3 py-2 text-right">$/Caja</th>
                    <th className="px-3 py-2 text-right">%</th>
                    <th className="px-3 py-2">Mapeo Merqry</th>
                    <th className="px-3 py-2 text-right">Editar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {det.capitulos.map((k) => (
                    <tr key={k.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2">
                        <div className="font-bold text-slate-900">{k.nombre_capitulo}</div>
                        <div className="text-[10px] text-slate-500 font-mono">{k.cuentas_merqry}</div>
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-700">{fmtMxn(k.monto_merqry_mxn)}</td>
                      <td className="px-3 py-2 font-mono text-amber-900 font-semibold">
                        {fmtMxn(k.monto_erp_efectivo_mxn)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-black text-slate-900">
                        {fmtMxn(k.costo_total_mxn)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-slate-700">
                        {fmtMxn(k.costo_por_caja_mxn)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-slate-600">{k.participacion_pct}%</td>
                      <td className="px-3 py-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                            k.estatus_mapeo_merqry === "MAPEADO"
                              ? "bg-emerald-100 text-emerald-900"
                              : k.estatus_mapeo_merqry === "SOLO_ERP"
                              ? "bg-indigo-100 text-indigo-900"
                              : "bg-amber-100 text-amber-950"
                          }`}
                        >
                          {k.estatus_mapeo_merqry}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => openEditCap(k)}
                          className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold"
                        >
                          Editar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Simulador de Sensibilidad y Precio Objetivo (tipo Base y Puente 2027) */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5 text-sm">
                <TrendingUp className="w-4 h-4 text-emerald-700" />
                Simulador de Sensibilidad y Precio Objetivo USD/Caja (15% / 20% / 25% Margen + Apoyo BIO)
              </h4>
              <form onSubmit={handleSimular} className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1">
                  <span className="font-bold text-slate-600">TC:</span>
                  <input type="number" step="0.01" value={simTc} onChange={(e) => setSimTc(e.target.value)} className="w-16 rounded border px-1.5 py-1 font-mono" />
                </label>
                <label className="flex items-center gap-1">
                  <span className="font-bold text-slate-600">P1 USD:</span>
                  <input type="number" step="0.1" value={simP1} onChange={(e) => setSimP1(e.target.value)} className="w-16 rounded border px-1.5 py-1 font-mono" />
                </label>
                <label className="flex items-center gap-1">
                  <span className="font-bold text-slate-600">P2 USD:</span>
                  <input type="number" step="0.1" value={simP2} onChange={(e) => setSimP2(e.target.value)} className="w-16 rounded border px-1.5 py-1 font-mono" />
                </label>
                <label className="flex items-center gap-1">
                  <span className="font-bold text-slate-600">BIO %:</span>
                  <input type="number" step="0.5" value={simBio} onChange={(e) => setSimBio(e.target.value)} className="w-14 rounded border px-1.5 py-1 font-mono" />
                </label>
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-emerald-800 text-white font-bold inline-flex items-center gap-1">
                  <Calculator className="w-3.5 h-3.5" /> Simular
                </button>
              </form>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                  <tr>
                    <th className="px-3 py-2">Escenario</th>
                    <th className="px-3 py-2 text-right">Cajas</th>
                    <th className="px-3 py-2 text-right">Costo Total MXN</th>
                    <th className="px-3 py-2 text-right">Costo USD/Caja</th>
                    <th className="px-3 py-2 text-right">Margen P1 / P2</th>
                    <th className="px-3 py-2 text-right">Precio 15%</th>
                    <th className="px-3 py-2 text-right">Precio 20%</th>
                    <th className="px-3 py-2 text-right">Precio 25%</th>
                    <th className="px-3 py-2 text-right">P. 20% (c/BIO)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {escenarios.map((sc) => (
                    <tr key={sc.nombre} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-bold text-slate-900">{sc.nombre}</td>
                      <td className="px-3 py-2 text-right font-mono">{sc.cajas_proyectadas.toLocaleString("es-MX")}</td>
                      <td className="px-3 py-2 text-right font-mono">{fmtMxn(sc.costo_total_mxn)}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold">${sc.costo_usd_caja} USD</td>
                      <td className="px-3 py-2 text-right font-mono">
                        {sc.margen_precio_1_pct}% / <strong>{sc.margen_precio_2_pct}%</strong>
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-emerald-800 font-bold">${sc.precio_objetivo_15_usd}</td>
                      <td className="px-3 py-2 text-right font-mono text-emerald-900 font-black">${sc.precio_objetivo_20_usd}</td>
                      <td className="px-3 py-2 text-right font-mono text-indigo-800 font-bold">${sc.precio_objetivo_25_usd}</td>
                      <td className="px-3 py-2 text-right font-mono text-amber-900 font-bold">${sc.precio_objetivo_20_con_bio_usd}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Checklist de Reportes Merqry por Confirmar Mañana */}
          <div className="bg-amber-50/70 rounded-2xl border-2 border-amber-300 p-4 space-y-2.5 text-xs">
            <h4 className="font-extrabold text-amber-950 flex items-center gap-1.5 text-sm">
              <ClipboardList className="w-4 h-4 text-amber-700" />
              Checklist de Extracción Merqry para tu Junta de Mañana ({det.checklist_merqry_pendiente.length} capítulos por confirmar reporte/cuenta)
            </h4>
            <p className="text-[11px] text-amber-900">
              Pide a tu persona de Merqry el nombre del reporte y/o rango de cuentas exacto para estos rubros y así automatizar el llenado en tiempo real (solo lectura):
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {det.checklist_merqry_pendiente.map((item) => (
                <div key={item.orden} className="p-2.5 rounded-xl bg-white border border-amber-200 space-y-0.5">
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    {item.capitulo}
                  </div>
                  <div className="text-[11px] text-slate-700">{item.reporte_requerido}</div>
                </div>
              ))}
            </div>
          </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
