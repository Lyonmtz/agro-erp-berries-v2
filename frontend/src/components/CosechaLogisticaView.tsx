import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Download,
  FileSpreadsheet,
  Package,
  Scale,
  Smartphone,
  Snowflake,
  Tag,
  Truck,
} from "lucide-react";
import { apiRequest } from "../api/client";
import { exportObjectsToCsv } from "../utils/exportCsv";
import type {
  AuthSession,
  CachedCatalogs,
  EligibilitySnapshot,
  OutboxCommand,
} from "../types";
import { CamaraFriaFlujoPanel } from "./CamaraFriaFlujoPanel";
import { EmpaquesComercializadorasPanel } from "./EmpaquesComercializadorasPanel";
import { FieldTabletView } from "./FieldTabletView";
import { OutboxMonitorView } from "./OutboxMonitorView";
import { EmpaquePesajeClamsPanel } from "./EmpaquePesajeClamsPanel";
import { SectionGuide } from "./ui/UxHelpers";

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
  requestedSubTab?: string;
  navNonce?: number;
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

interface EmbarqueRow {
  id: string;
  folio_embarque: string;
  comprador_nombre: string;
  fecha_embarque: string;
  fecha_recepcion_cooler: string;
  destino_cooler: string;
  total_tarimas: number;
  total_cajas: number;
  peso_neto_total_kg: number;
  monto_preenfrio_separado: number;
  retencion_material_consignado: number;
  estatus: string;
}

interface TarimaRow {
  id: string;
  folio_tarima: string;
  nombre_presentacion: string;
  fecha_cosecha: string;
  cajas_totales: number;
  peso_neto_kg: number;
  etiqueta_linea_1: string;
  etiqueta_linea_2: string;
  estatus: string;
}

interface KardexSaldo {
  codigo_contrato: string;
  material_tipo: string;
  saldo_actual: number;
}

type SubTab = "campo" | "camara_fria" | "empaques_compras" | "pesaje_clams" | "embarques" | "etiqueta" | "tarimas" | "pendientes";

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
  requestedSubTab,
  navNonce,
}: Props) {
  const [subTab, setSubTab] = useState<SubTab>("campo");

  useEffect(() => {
    if (
      requestedSubTab &&
      (["campo", "camara_fria", "empaques_compras", "pesaje_clams", "embarques", "etiqueta", "tarimas", "pendientes"] as const).includes(
        requestedSubTab as SubTab
      )
    ) {
      setSubTab(requestedSubTab as SubTab);
    }
  }, [requestedSubTab, navNonce]);
  const [contratos, setContratos] = useState<ContratoLite[]>([]);
  const [presentaciones, setPresentaciones] = useState<PresentacionItem[]>([]);
  const [tarimas, setTarimas] = useState<TarimaRow[]>([]);
  const [embarques, setEmbarques] = useState<EmbarqueRow[]>([]);
  const [kardexSaldos, setKardexSaldos] = useState<KardexSaldo[]>([]);

  // Form rápido armar tarima + embarque
  const [tarPresId, setTarPresId] = useState("");
  const [tarCajas, setTarCajas] = useState("200");
  const [tarTemp, setTarTemp] = useState("2.0");
  const [embChofer, setEmbChofer] = useState("Operador Unidad 3.5t");
  const [embPlacas, setEmbPlacas] = useState("HGO-350-A");
  const [embMsg, setEmbMsg] = useState<string | null>(null);
  const [embErr, setEmbErr] = useState<string | null>(null);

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
      const [cRes, pRes, tRes, eRes, kRes] = await Promise.all([
        apiRequest<{ contratos: ContratoLite[] }>(
          "/api/v1/config-operativa/contratos-comerciales",
          { token: session.access_token }
        ),
        apiRequest<{ items: PresentacionItem[] }>(
          "/api/v1/config-operativa/presentaciones",
          { token: session.access_token }
        ),
        apiRequest<{ items: TarimaRow[] }>("/api/v1/empaque/tarimas", {
          token: session.access_token,
        }),
        apiRequest<{ items: EmbarqueRow[] }>("/api/v1/empaque/embarques", {
          token: session.access_token,
        }),
        apiRequest<{ saldos: KardexSaldo[] }>("/api/v1/empaque/kardex-consignado", {
          token: session.access_token,
        }),
      ]);
      const cList = cRes.contratos ?? [];
      const pList = pRes.items ?? [];
      setContratos(cList);
      setPresentaciones(pList);
      setTarimas(tRes.items ?? []);
      setEmbarques(eRes.items ?? []);
      setKardexSaldos(kRes.saldos ?? []);
      const hf = cList.find((c) => c.codigo_contrato.startsWith("HF-")) ?? cList[0];
      if (!contratoEtqId && hf) setContratoEtqId(hf.id);
      if (!tarPresId && pList.length > 0) setTarPresId(pList[0].id);
    } catch {
      // Modo offline silencioso
    }
  }, [session.access_token, contratoEtqId, tarPresId]);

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

  const handleCrearTarima = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contratoEtqId || !tarPresId) return;
    setEmbErr(null);
    setEmbMsg(null);
    try {
      const res = await apiRequest<{ folio_tarima: string; etiqueta_linea_1: string; etiqueta_linea_2: string }>(
        "/api/v1/empaque/tarimas",
        {
          method: "POST",
          token: session.access_token,
          body: {
            contrato_id: contratoEtqId,
            presentacion_id: tarPresId,
            fecha_cosecha: fechaCosecha,
            cajas_totales: Number(tarCajas),
            sector_codigo: sectorCod,
            productor_codigo: productorCod,
            huerto_codigo: huertoCod,
            variedad_codigo: variedadCod,
            temp_preenfrio_c: tarTemp ? Number(tarTemp) : undefined,
          },
        }
      );
      setEmbMsg(`Tarima ${res.folio_tarima} armada · Etiqueta ${res.etiqueta_linea_1} / ${res.etiqueta_linea_2}.`);
      await loadLogistica();
    } catch (err) {
      setEmbErr(err instanceof Error ? err.message : "Error armando tarima.");
    }
  };

  const handleCrearEmbarque = async () => {
    const disponibles = tarimas.filter((t) => t.estatus !== "EMBARCADA");
    if (!contratoEtqId || disponibles.length === 0) {
      setEmbErr("No hay tarimas disponibles para embarcar.");
      return;
    }
    setEmbErr(null);
    setEmbMsg(null);
    try {
      const res = await apiRequest<{ folio_embarque: string; total_cajas: number }>(
        "/api/v1/empaque/embarques",
        {
          method: "POST",
          token: session.access_token,
          body: {
            contrato_id: contratoEtqId,
            tarima_ids: disponibles.map((t) => t.id),
            fecha_embarque: fechaCooler,
            fecha_recepcion_cooler: fechaCooler,
            chofer_nombre: embChofer,
            placas_unidad: embPlacas,
          },
        }
      );
      setEmbMsg(`Embarque ${res.folio_embarque} generado (${res.total_cajas} cajas) con Manifiesto listo para descarga.`);
      await loadLogistica();
    } catch (err) {
      setEmbErr(err instanceof Error ? err.message : "Error creando embarque.");
    }
  };

  const handleDownloadManifiesto = async (emb: EmbarqueRow, formato: "PDF" | "CSV") => {
    try {
      const resp = await fetch(
        `/api/v1/empaque/embarques/${emb.id}/manifiesto?formato=${formato}`,
        { headers: { Authorization: `Bearer ${session.access_token}` } }
      );
      if (!resp.ok) throw new Error("Error descargando Manifiesto.");
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `PackingList_${emb.folio_embarque}.${formato.toLowerCase()}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setEmbErr(err instanceof Error ? err.message : "Error descargando archivo.");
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
          onClick={() => setSubTab("camara_fria")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "camara_fria"
              ? "bg-sky-800 text-white shadow-sm"
              : "bg-sky-50 text-sky-900 border border-sky-200 hover:bg-sky-100"
          }`}
        >
          <Snowflake className="w-4 h-4" />
          Cámara Fría (Camionetas y Stock)
        </button>
        <button
          onClick={() => setSubTab("empaques_compras")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "empaques_compras"
              ? "bg-indigo-800 text-white shadow-sm"
              : "bg-indigo-50 text-indigo-900 border border-indigo-200 hover:bg-indigo-100"
          }`}
        >
          <Package className="w-4 h-4" />
          Empaques y Compras
        </button>
        <button
          onClick={() => setSubTab("pesaje_clams")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "pesaje_clams"
              ? "bg-indigo-900 text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Scale className="w-4 h-4" />
          Pesaje Clams (2.140 kg) y Rotación Arándano
        </button>
        <button
          onClick={() => setSubTab("embarques")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "embarques"
              ? "bg-emerald-900 text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          Embarques y Packing List ({embarques.length})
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
        <div className="space-y-4">
          <SectionGuide
            title="Operación Campo (Tablet Offline-First)"
            purpose="Captura rápida de cosecha y labores culturales con firma NIP, incluso sin señal Wi-Fi."
            steps={[
              "Elige el cultivo y lote/módulo (el sistema bloquea automáticamente lotes en PHI).",
              "Selecciona al trabajador elegible y captura cajas, clams sueltos o cubetas de arándano.",
              "Confirma con firma NIP; si estás sin señal se guarda en cola local y sincroniza sola.",
            ]}
            tip="Usa 'Limpiar a 0' para corregir un toque equivocado antes de pedir el NIP al trabajador."
          />
          <FieldTabletView
            session={session}
            snapshot={snapshot}
            catalogs={catalogs}
            simulatedOffline={simulatedOffline}
            onRefreshSnapshot={onRefreshSnapshot}
            onOutboxUpdated={onOutboxUpdated}
          />
        </div>
      )}

      {subTab === "camara_fria" && (
        <div className="space-y-4">
          <SectionGuide
            title="Entregas a Camioneta, Recepción y Almacén de Cámara Fría"
            purpose="Controla cada caja desde que sale del invernadero en camioneta, se recibe en Cámara Fría, se acumula en inventario exacto y se descuenta al salir embarcada."
            steps={[
              "En campo: registra cuántas cajas suben a la camioneta en '1. Entregar a Camioneta'.",
              "En Cámara Fría: recibe el viaje en '2. Recibir en Cámara Fría' (en 1 toque si llegó completo, o reporta diferencia).",
              "En '3. Almacén Frío y Salidas' consulta el stock exacto dentro de cámara y descuenta cada salida.",
            ]}
          />
          <CamaraFriaFlujoPanel session={session} catalogs={catalogs} defaultTab="recibir" />
        </div>
      )}

      {subTab === "empaques_compras" && (
        <EmpaquesComercializadorasPanel session={session} />
      )}

      {subTab === "pesaje_clams" && (
        <div className="space-y-4">
          <SectionGuide
            title="Pesaje de Empaque y Clams (2.140 kg sin tara)"
            purpose="Registra el peso real en empaque por caja o clam para conciliar campo vs empaque y alimentar las curvas reales."
            steps={[
              "Selecciona el cultivo y presentación (el estándar de Frambuesa 6oz es 2.140 kg netos sin tara).",
              "Captura peso bruto o neto de cajas/clams y detecta desviaciones de peso en tiempo real.",
              "Sincroniza los reales hacia Agronomía → Curvas para comparar Proyectado vs Real.",
            ]}
          />
          <EmpaquePesajeClamsPanel session={session} />
        </div>
      )}

      {subTab === "embarques" && (
        <div className="space-y-5">
          {embMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold">
              {embMsg}
            </div>
          )}
          {embErr && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">
              {embErr}
            </div>
          )}

          {/* Armar tarima CHEP */}
          <form onSubmit={handleCrearTarima} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Package className="w-4 h-4 text-emerald-700" />
              1. Armar Tarima CHEP (Etiqueta 2 Líneas + Sobrepeso +3%)
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Presentación de Empaque</label>
                <select value={tarPresId} onChange={(e) => setTarPresId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2 bg-white">
                  {presentaciones.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre_presentacion} ({p.kg_netos_por_caja} kg · máx {p.estiba_max_cajas_tarima ?? 240})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Cajas en Tarima</label>
                <input type="number" min={1} value={tarCajas} onChange={(e) => setTarCajas(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Temp. Preenfrío (°C)</label>
                <input type="number" step="0.1" value={tarTemp} onChange={(e) => setTarTemp(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2" />
              </div>
            </div>
            <div className="flex flex-wrap gap-2 items-center pt-1">
              <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-bold">
                Armar Tarima
              </button>
              <input value={embChofer} onChange={(e) => setEmbChofer(e.target.value)} placeholder="Chofer" className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs" />
              <input value={embPlacas} onChange={(e) => setEmbPlacas(e.target.value)} placeholder="Placas" className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs w-28 uppercase" />
              <button
                type="button"
                onClick={() => void handleCrearEmbarque()}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
              >
                2. Despachar Tarimas Disponibles ({tarimas.filter((t) => t.estatus !== "EMBARCADA").length})
              </button>
            </div>
          </form>

          {/* Saldos Kardex Consignado */}
          {kardexSaldos.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {kardexSaldos.map((k, idx) => (
                <div key={idx} className="bg-white rounded-xl border border-slate-200 p-3 shadow-xs">
                  <div className="text-[10px] font-bold text-slate-500">{k.codigo_contrato} · {k.material_tipo}</div>
                  <div className="text-xl font-black text-slate-900">{k.saldo_actual}</div>
                </div>
              ))}
            </div>
          )}

          {/* Lista de Embarques con descarga PDF / CSV */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3 bg-slate-50 border-b text-xs font-bold text-slate-700 flex items-center justify-between">
              <span>Embarques y Packing Lists ({embarques.length})</span>
              <button
                onClick={() =>
                  exportObjectsToCsv(
                    "Embarques_NFA_BIO.csv",
                    [
                      { key: "folio_embarque", label: "Folio" },
                      { key: "comprador_nombre", label: "Comercializador" },
                      { key: "fecha_embarque", label: "Fecha Embarque" },
                      { key: "destino_cooler", label: "Destino Cooler" },
                      { key: "total_tarimas", label: "Tarimas" },
                      { key: "total_cajas", label: "Cajas" },
                      { key: "peso_neto_total_kg", label: "Peso Neto kg" },
                      { key: "monto_preenfrio_separado", label: "Preenfrío" },
                      { key: "retencion_material_consignado", label: "Retención Material" },
                      { key: "estatus", label: "Estatus" },
                    ],
                    embarques as unknown as Record<string, unknown>[]
                  )
                }
                className="px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" /> Exportar CSV
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {embarques.map((em) => (
                <div key={em.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-extrabold text-slate-900">
                      {em.folio_embarque} · {em.comprador_nombre} ({em.estatus})
                    </div>
                    <div className="text-slate-600">
                      {em.total_tarimas} tarimas · {em.total_cajas} cajas · {em.peso_neto_total_kg} kg netos · Cooler: {em.destino_cooler}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Preenfrío: ${em.monto_preenfrio_separado} · Retención material: ${em.retencion_material_consignado}
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => void handleDownloadManifiesto(em, "PDF")}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-700 text-white font-bold inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" /> PDF
                    </button>
                    <button
                      onClick={() => void handleDownloadManifiesto(em, "CSV")}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white font-bold inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" /> CSV
                    </button>
                  </div>
                </div>
              ))}
              {embarques.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500">
                  Aún no hay embarques despachados. Arma una tarima arriba y genera tu primer Packing List.
                </div>
              )}
            </div>
          </div>
        </div>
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
