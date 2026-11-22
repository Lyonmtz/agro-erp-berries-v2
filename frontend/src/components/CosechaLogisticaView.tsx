import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Package,
  Smartphone,
  Tag,
  Truck,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type {
  AuthSession,
  CachedCatalogs,
  EligibilitySnapshot,
  OutboxCommand,
} from "../types";
import { FieldTabletView } from "./FieldTabletView";
import { OutboxMonitorView } from "./OutboxMonitorView";

interface Props {
  session: AuthSession;
  snapshot: EligibilitySnapshot | null;
  catalogs: CachedCatalogs | null;
  outbox: OutboxCommand[];
  simulatedOffline: boolean;
  onRefreshSnapshot: () => Promise<void>;
  onOutboxUpdated: () => Promise<void>;
  empresaFilter: "AMBAS" | "NFA" | "BIO";
  cultivoFilter: string;
}

interface ContratoLite {
  id: string;
  empresa_clave: string;
  cultivo_codigo: string;
  codigo_contrato: string;
  comprador_nombre: string;
  material_en_consignacion: boolean;
  retencion_material_por_caja: number;
  moneda_retencion_material: string;
}

interface PresentacionItem {
  id: string;
  empresa_clave: string;
  cultivo_codigo: string;
  codigo_presentacion: string;
  nombre_presentacion: string;
  categoria_calibre: string;
  formato_envase: string;
  kg_netos_por_caja: number;
  sobrepeso_deshidratacion_pct: number;
  estiba_max_cajas_tarima: number | null;
  tipo_tarima: string;
  etiqueta_marca_base: string | null;
  tope_operativo_transporte_ton: number | null;
  tope_operativo_cajas_min: number | null;
  tope_operativo_cajas_max: number | null;
}

interface EtiquetaRes {
  etiqueta_linea_1: string;
  etiqueta_linea_2: string;
  dias_folio_cosecha_a_cooler: number;
  max_dias_permitidos: number;
  estatus_cooler: string;
  bloqueado: boolean;
  mensaje: string;
}

type SubTab = "campo" | "etiqueta" | "tarimas" | "pendientes";

export function CosechaLogisticaView({
  session,
  snapshot,
  catalogs,
  outbox,
  simulatedOffline,
  onRefreshSnapshot,
  onOutboxUpdated,
  empresaFilter,
  cultivoFilter,
}: Props) {
  const [subTab, setSubTab] = useState<SubTab>("campo");
  const [contratos, setContratos] = useState<ContratoLite[]>([]);
  const [presentaciones, setPresentaciones] = useState<PresentacionItem[]>([]);

  // Validador Etiqueta 2 Líneas y Días Folio (<= 3 días cooler Irapuato)
  const [contratoEtqId, setContratoEtqId] = useState("");
  const todayIso = new Date().toISOString().slice(0, 10);
  const [fechaCosecha, setFechaCosecha] = useState(todayIso);
  const [fechaCooler, setFechaCooler] = useState(todayIso);
  const [sectorCod, setSectorCod] = useState("01");
  const [productorCod, setProductorCod] = useState("1042");
  const [huertoCod, setHuertoCod] = useState("2");
  const [variedadCod, setVariedadCod] = useState("AZR");
  const [etqRes, setEtqRes] = useState<EtiquetaRes | null>(null);
  const [etqErr, setEtqErr] = useState<string | null>(null);

  // Kardex / Conciliación Material Consignado ($1.00 MXN/caja)
  const [cajasLiq, setCajasLiq] = useState("10000");
  const [valorDif, setValorDif] = useState("3500");
  const [concilMsg, setConcilMsg] = useState<string | null>(null);

  const loadLogistica = useCallback(async () => {
    try {
      const [cRes, pRes] = await Promise.all([
        apiRequest<{ contratos: ContratoLite[] }>(
          "/api/v1/config-operativa/contratos-comerciales",
          { token: session.access_token }
        ),
        apiRequest<{ items: PresentacionItem[] }>(
          "/api/v1/config-operativa/presentaciones",
          { token: session.access_token }
        ),
      ]);
      const cList = cRes.contratos ?? [];
      setContratos(cList);
      setPresentaciones(pRes.items ?? []);
      const hf = cList.find((c) => c.codigo_contrato.startsWith("HF-")) ?? cList[0];
      if (!contratoEtqId && hf) setContratoEtqId(hf.id);
    } catch {
      // Modo offline silencioso
    }
  }, [session.access_token, contratoEtqId]);

  useEffect(() => {
    void loadLogistica();
  }, [loadLogistica]);

  const pendingOutbox = outbox.filter(
    (c) => c.status === "QUEUED" || c.status === "RETRY_WAIT"
  ).length;

  const filteredPres = presentaciones.filter((p) => {
    if (empresaFilter !== "AMBAS" && p.empresa_clave !== empresaFilter) return false;
    if (cultivoFilter && p.cultivo_codigo !== cultivoFilter) return false;
    return true;
  });

  const handleEvaluarEtiqueta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contratoEtqId) return;
    setEtqErr(null);
    setEtqRes(null);
    try {
      const res = await apiRequest<EtiquetaRes>(
        "/api/v1/config-operativa/trazabilidad/evaluar-etiqueta-folio",
        {
          method: "POST",
          token: session.access_token,
          body: {
            contrato_id: contratoEtqId,
            fecha_cosecha: fechaCosecha,
            fecha_recepcion_cooler: fechaCooler,
            sector_codigo: sectorCod.trim().toUpperCase(),
            productor_codigo: productorCod.trim().toUpperCase(),
            huerto_codigo: huertoCod.trim().toUpperCase(),
            variedad_codigo: variedadCod.trim().toUpperCase(),
          },
        }
      );
      setEtqRes(res);
    } catch (err) {
      setEtqErr(err instanceof Error ? err.message : "No se pudo validar la etiqueta.");
    }
  };

  const handleConciliarConsignacion = async (e: React.FormEvent) => {
    e.preventDefault();
    const hf = contratos.find((c) => c.material_en_consignacion);
    if (!hf) return;
    setConcilMsg(null);
    try {
      const res = await apiRequest<{
        retencion_acumulada_total: number;
        saldo_neto_cierre: number;
      }>(
        `/api/v1/config-operativa/contratos-comerciales/${hf.id}/conciliar-material-consignado`,
        {
          method: "POST",
          token: session.access_token,
          body: {
            cajas_liquidadas_temporada: Number(cajasLiq),
            valor_diferencias_reales: Number(valorDif),
            observaciones: "Conciliación registrada desde módulo Cosecha y Logística",
          },
        }
      );
      setConcilMsg(
        `Conciliación guardada: Retención acumulada $${res.retencion_acumulada_total.toLocaleString("es-MX")} MXN · Saldo neto de cierre $${res.saldo_neto_cierre.toLocaleString("es-MX")} MXN.`
      );
    } catch (err) {
      setConcilMsg(err instanceof Error ? err.message : "Error registrando conciliación.");
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-navegación rápida */}
      <div className="flex flex-wrap gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-sm">
        <button
          onClick={() => setSubTab("campo")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "campo"
              ? "bg-emerald-900 text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Smartphone className="w-4 h-4" />
          Captura en Campo (Modo Táctil)
        </button>
        <button
          onClick={() => setSubTab("etiqueta")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "etiqueta"
              ? "bg-emerald-900 text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Tag className="w-4 h-4" />
          Etiqueta 2 Líneas y Alerta Cooler
        </button>
        <button
          onClick={() => setSubTab("tarimas")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "tarimas"
              ? "bg-emerald-900 text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Package className="w-4 h-4" />
          Tarimas y Material Consignado
        </button>
        <button
          onClick={() => setSubTab("pendientes")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "pendientes"
              ? "bg-emerald-900 text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Database className="w-4 h-4" />
          Sincronización Pendiente
          {pendingOutbox > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold">
              {pendingOutbox}
            </span>
          )}
        </button>
      </div>

      {subTab === "campo" && (
        <FieldTabletView
          session={session}
          snapshot={snapshot}
          catalogs={catalogs}
          simulatedOffline={simulatedOffline}
          onRefreshSnapshot={onRefreshSnapshot}
          onOutboxUpdated={onOutboxUpdated}
        />
      )}

      {subTab === "etiqueta" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Truck className="w-4 h-4 text-emerald-700" />
              Validador de Etiqueta 2 Líneas y Control de Días Folio (Cooler Irapuato)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              La etiqueta se genera estrictamente con la fecha de cosecha (Línea 1: MMDDAA+SS · Línea 2: PPPP+H+VVV) y bloquea envíos con más de 3 días a cooler.
            </p>
          </div>

          <form onSubmit={handleEvaluarEtiqueta} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-3">
              <label className="block text-xs font-bold text-slate-700 mb-1">Comercializador / Contrato</label>
              <select
                value={contratoEtqId}
                onChange={(e) => setContratoEtqId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                {contratos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.comprador_nombre} ({c.codigo_contrato})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Fecha de Cosecha *</label>
              <input
                type="date"
                value={fechaCosecha}
                onChange={(e) => setFechaCosecha(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Fecha Recepción Cooler *</label>
              <input
                type="date"
                value={fechaCooler}
                onChange={(e) => setFechaCooler(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">SS</label>
                <input
                  maxLength={2}
                  value={sectorCod}
                  onChange={(e) => setSectorCod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs font-mono text-center"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">PPPP</label>
                <input
                  maxLength={4}
                  value={productorCod}
                  onChange={(e) => setProductorCod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs font-mono text-center"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">H</label>
                <input
                  maxLength={1}
                  value={huertoCod}
                  onChange={(e) => setHuertoCod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs font-mono text-center"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">VVV</label>
                <input
                  maxLength={3}
                  value={variedadCod}
                  onChange={(e) => setVariedadCod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs font-mono text-center"
                />
              </div>
            </div>
            <div className="sm:col-span-3">
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-extrabold"
              >
                Generar Etiqueta y Validar Días Folio
              </button>
            </div>
          </form>

          {etqErr && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
              {etqErr}
            </div>
          )}

          {etqRes && (
            <div
              className={`rounded-2xl p-4 border-2 flex flex-wrap items-center justify-between gap-4 ${
                etqRes.bloqueado
                  ? "bg-rose-50 border-rose-400 text-rose-950"
                  : "bg-emerald-50 border-emerald-400 text-emerald-950"
              }`}
            >
              <div className="space-y-1">
                <div className="text-xs font-extrabold flex items-center gap-1.5">
                  {etqRes.bloqueado ? (
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  )}
                  {etqRes.estatus_cooler} ({etqRes.dias_folio_cosecha_a_cooler} días / máx {etqRes.max_dias_permitidos})
                </div>
                <p className="text-xs">{etqRes.mensaje}</p>
              </div>
              <div className="bg-white border border-slate-300 rounded-xl px-4 py-2.5 font-mono text-center shadow-sm">
                <div className="text-[10px] text-slate-500 uppercase">Etiqueta 2 Líneas</div>
                <div className="text-base font-black tracking-widest text-slate-900">
                  {etqRes.etiqueta_linea_1}
                </div>
                <div className="text-base font-black tracking-widest text-emerald-800">
                  {etqRes.etiqueta_linea_2}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === "tarimas" && (
        <div className="space-y-5">
          {/* Presentaciones y Estiba */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Box className="w-4 h-4 text-emerald-700" />
                Estándares de Empaque, Sobrepeso (+3%) y Estiba por Tarima CHEP
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-2.5">Presentación</th>
                    <th className="px-4 py-2.5">Cultivo</th>
                    <th className="px-4 py-2.5">Peso Neto</th>
                    <th className="px-4 py-2.5">Sobrepeso</th>
                    <th className="px-4 py-2.5">Estiba Máx.</th>
                    <th className="px-4 py-2.5">Tope Unidad 3.5t</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPres.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-bold text-slate-900">
                        {p.nombre_presentacion}
                        {p.etiqueta_marca_base && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px]">
                            {p.etiqueta_marca_base}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {p.empresa_clave} · {p.cultivo_codigo}
                      </td>
                      <td className="px-4 py-2.5 font-mono">{p.kg_netos_por_caja.toFixed(2)} kg</td>
                      <td className="px-4 py-2.5 font-mono">+{p.sobrepeso_deshidratacion_pct}%</td>
                      <td className="px-4 py-2.5 font-bold">
                        {p.estiba_max_cajas_tarima ?? "—"} cajas ({p.tipo_tarima})
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {p.tope_operativo_cajas_min && p.tope_operativo_cajas_max
                          ? `${p.tope_operativo_cajas_min}–${p.tope_operativo_cajas_max} cajas`
                          : "Estándar"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Conciliación Material Consignado */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-emerald-700" />
              Kardex y Conciliación de Material Consignado ($1.00 MXN/caja)
            </h3>
            <form onSubmit={handleConciliarConsignacion} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Cajas liquidadas temporada
                </label>
                <input
                  type="number"
                  min={0}
                  value={cajasLiq}
                  onChange={(e) => setCajasLiq(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Valor diferencias reales (MXN)
                </label>
                <input
                  type="number"
                  min={0}
                  value={valorDif}
                  onChange={(e) => setValorDif(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-bold"
              >
                Registrar Conciliación de Cierre
              </button>
            </form>
            {concilMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold">
                {concilMsg}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === "pendientes" && (
        <OutboxMonitorView
          session={session}
          items={outbox}
          simulatedOffline={simulatedOffline}
          onRefresh={onOutboxUpdated}
        />
      )}
    </div>
  );
}
