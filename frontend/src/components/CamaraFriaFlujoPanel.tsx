import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Download,
  Minus,
  PackageCheck,
  Plus,
  RefreshCw,
  Snowflake,
  Truck,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession, CachedCatalogs } from "../types";
import { exportObjectsToCsv } from "../utils/exportCsv";
import type { EmpaqueCatalogoItem } from "./EmpaquesComercializadorasPanel";

interface Props {
  session: AuthSession;
  catalogs?: CachedCatalogs | null;
  defaultTab?: "entregar" | "recibir" | "almacen";
  compactTablet?: boolean;
}

interface EntregaRow {
  id: string;
  folio_viaje: string;
  fecha: string;
  lote_id: number | null;
  lote_codigo: string | null;
  cultivo_codigo: "FRAMB" | "FRESA" | "ARAND";
  camioneta: string;
  chofer_nombre: string;
  entregado_por_nombre: string;
  entregado_en: string;
  cajas_exp_enviadas: number;
  cajas_nac_enviadas: number;
  cajas_merma_enviadas: number;
  cubetas_enviadas: number;
  estatus: "EN_TRANSITO" | "RECIBIDO" | "RECIBIDO_CON_DIFERENCIA" | "CANCELADO";
  recibido_por_nombre: string | null;
  recibido_en: string | null;
  cajas_exp_recibidas: number | null;
  cajas_nac_recibidas: number | null;
  cajas_merma_recibidas: number | null;
  cubetas_recibidas: number | null;
  temp_llegada_c: number | null;
  observaciones_entrega: string | null;
  observaciones_recepcion: string | null;
}

interface SaldoRow {
  cultivo_codigo: string;
  calidad: string;
  entradas_total: number;
  salidas_total: number;
  existencia_actual: number;
  entradas_hoy: number;
  salidas_hoy: number;
}

interface MovimientoRow {
  id: string;
  fecha: string;
  tipo_movimiento: string;
  cultivo_codigo: string;
  calidad: string;
  cantidad: number;
  referencia_folio: string | null;
  destino_o_cliente: string | null;
  chofer_o_unidad: string | null;
  registrado_por_nombre: string | null;
  observaciones: string | null;
  creado_en: string;
}

const CULTIVO_LABEL: Record<string, string> = {
  FRAMB: "Frambuesa",
  FRESA: "Fresa",
  ARAND: "Arándano",
};

const CALIDAD_LABEL: Record<string, string> = {
  EXPORTACION: "Exportación",
  NACIONAL: "Nacional",
  MERMA: "Merma",
  CUBETAS: "Cubetas",
};

const CAMIONETAS_PRESET = [
  "Camioneta 1 (Blanca)",
  "Camioneta 2 (Pickup)",
  "Camioneta 3.5t Fría",
];

export const CamaraFriaFlujoPanel: React.FC<Props> = ({
  session,
  catalogs,
  defaultTab = "entregar",
  compactTablet = false,
}) => {
  const [tab, setTab] = useState<"entregar" | "recibir" | "almacen">(defaultTab);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Datos vivos
  const [entregas, setEntregas] = useState<EntregaRow[]>([]);
  const [resumenEnt, setResumenEnt] = useState({
    en_transito: 0,
    recibidos_hoy: 0,
    con_diferencia_hoy: 0,
  });
  const [saldos, setSaldos] = useState<SaldoRow[]>([]);
  const [movimientos, setMovimientos] = useState<MovimientoRow[]>([]);
  const [invResumen, setInvResumen] = useState({
    total_en_camara_cajas: 0,
    total_en_camara_cubetas: 0,
    entradas_hoy_cajas: 0,
    salidas_hoy_cajas: 0,
  });

  // Form 1: Entregar a camioneta
  const [cultivo, setCultivo] = useState<"FRAMB" | "FRESA" | "ARAND">("FRAMB");
  const [loteId, setLoteId] = useState<string>("");
  const [camioneta, setCamioneta] = useState(CAMIONETAS_PRESET[0]);
  const [chofer, setChofer] = useState("");
  const [expEnv, setExpEnv] = useState(20);
  const [nacEnv, setNacEnv] = useState(0);
  const [mermaEnv, setMermaEnv] = useState(0);
  const [cubEnv, setCubEnv] = useState(10);
  const [showNacMerma, setShowNacMerma] = useState(false);
  const [obsEntrega, setObsEntrega] = useState("");

  // Form 2: Recibir con ajuste
  const [recibiendoId, setRecibiendoId] = useState<string | null>(null);
  const [recExp, setRecExp] = useState(0);
  const [recNac, setRecNac] = useState(0);
  const [recMerma, setRecMerma] = useState(0);
  const [recCub, setRecCub] = useState(0);
  const [recTemp, setRecTemp] = useState("");
  const [recObs, setRecObs] = useState("");

  // Form 3: Salida de Cámara Fría
  const [salCultivo, setSalCultivo] = useState<"FRAMB" | "FRESA" | "ARAND">("FRAMB");
  const [salCalidad, setSalCalidad] = useState<"EXPORTACION" | "NACIONAL" | "MERMA" | "CUBETAS">(
    "EXPORTACION"
  );
  const [salTipo, setSalTipo] = useState<
    "SALIDA_EMBARQUE" | "SALIDA_VENTA_LOCAL" | "MERMA_CAMARA"
  >("SALIDA_EMBARQUE");
  const [salCantidad, setSalCantidad] = useState(20);
  const [salDestino, setSalDestino] = useState("");
  const [salChoferUnidad, setSalChoferUnidad] = useState("");
  const [salEmpaqueId, setSalEmpaqueId] = useState("");
  const [salObs, setSalObs] = useState("");
  const [empaquesCatalogo, setEmpaquesCatalogo] = useState<EmpaqueCatalogoItem[]>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [eRes, iRes, empRes] = await Promise.all([
        apiRequest<{
          resumen: typeof resumenEnt;
          items: EntregaRow[];
        }>("/api/v1/empaque/camara-fria/entregas", { token: session.access_token }),
        apiRequest<{
          resumen: typeof invResumen;
          saldos: SaldoRow[];
          movimientos: MovimientoRow[];
        }>("/api/v1/empaque/camara-fria/inventario", { token: session.access_token }),
        apiRequest<{ items: EmpaqueCatalogoItem[] }>("/api/v1/empaque/materiales/catalogo", {
          token: session.access_token,
        }).catch(() => ({ items: [] })),
      ]);
      setEntregas(eRes.items ?? []);
      if (eRes.resumen) setResumenEnt(eRes.resumen);
      setSaldos(iRes.saldos ?? []);
      setMovimientos(iRes.movimientos ?? []);
      if (iRes.resumen) setInvResumen(iRes.resumen);
      setEmpaquesCatalogo(empRes.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando datos de Cámara Fría.");
    } finally {
      setLoading(false);
    }
  }, [session.access_token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filteredLotesCultivo = (catalogs?.lotes ?? []).filter((l) => {
    const raw = `${l.codigo_lote} ${l.cultivo}`.toUpperCase();
    if (cultivo === "ARAND") return raw.includes("ARAND");
    if (cultivo === "FRESA") return raw.includes("FRESA");
    return raw.includes("FRAMB");
  });

  const handleEntregar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    if (!chofer.trim()) {
      setErr("Escribe el nombre del chofer que se lleva la fruta.");
      return;
    }
    setSaving(true);
    try {
      const loteObj = catalogs?.lotes.find((l) => String(l.id) === loteId);
      const res = await apiRequest<EntregaRow>("/api/v1/empaque/camara-fria/entregas", {
        method: "POST",
        token: session.access_token,
        body: {
          lote_id: loteId ? Number(loteId) : null,
          lote_codigo: loteObj?.codigo_lote ?? null,
          cultivo_codigo: cultivo,
          camioneta: camioneta.trim(),
          chofer_nombre: chofer.trim(),
          cajas_exp_enviadas: cultivo === "ARAND" ? (showNacMerma ? expEnv : 0) : expEnv,
          cajas_nac_enviadas: cultivo === "ARAND" ? 0 : nacEnv,
          cajas_merma_enviadas: cultivo === "ARAND" ? 0 : mermaEnv,
          cubetas_enviadas: cultivo === "ARAND" ? cubEnv : 0,
          observaciones_entrega: obsEntrega.trim() || null,
        },
      });
      setMsg(
        `¡Entrega registrada! Viaje ${res.folio_viaje} en camino a Cámara Fría (${res.camioneta}).`
      );
      setObsEntrega("");
      setNacEnv(0);
      setMermaEnv(0);
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "No se pudo registrar la entrega.");
    } finally {
      setSaving(false);
    }
  };

  const handleRecibirDirecto = async (ent: EntregaRow) => {
    setErr(null);
    setMsg(null);
    setSaving(true);
    try {
      await apiRequest(`/api/v1/empaque/camara-fria/entregas/${ent.id}/recibir`, {
        method: "POST",
        token: session.access_token,
        body: {
          cajas_exp_recibidas: ent.cajas_exp_enviadas,
          cajas_nac_recibidas: ent.cajas_nac_enviadas,
          cajas_merma_recibidas: ent.cajas_merma_enviadas,
          cubetas_recibidas: ent.cubetas_enviadas,
        },
      });
      setMsg(
        `¡Recibido completo! Viaje ${ent.folio_viaje} ya quedó sumado al inventario de Cámara Fría.`
      );
      setRecibiendoId(null);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "No se pudo recibir la entrega.");
    } finally {
      setSaving(false);
    }
  };

  const openRecibirConAjuste = (ent: EntregaRow) => {
    setRecibiendoId(ent.id);
    setRecExp(ent.cajas_exp_enviadas);
    setRecNac(ent.cajas_nac_enviadas);
    setRecMerma(ent.cajas_merma_enviadas);
    setRecCub(ent.cubetas_enviadas);
    setRecTemp("");
    setRecObs("");
  };

  const handleConfirmarRecepcionAjuste = async (ent: EntregaRow) => {
    setErr(null);
    setMsg(null);
    setSaving(true);
    try {
      const res = await apiRequest<EntregaRow>(
        `/api/v1/empaque/camara-fria/entregas/${ent.id}/recibir`,
        {
          method: "POST",
          token: session.access_token,
          body: {
            cajas_exp_recibidas: recExp,
            cajas_nac_recibidas: recNac,
            cajas_merma_recibidas: recMerma,
            cubetas_recibidas: recCub,
            temp_llegada_c: recTemp.trim() ? Number(recTemp) : null,
            observaciones_recepcion: recObs.trim() || null,
          },
        }
      );
      setMsg(
        res.estatus === "RECIBIDO_CON_DIFERENCIA"
          ? `Viaje ${ent.folio_viaje} recibido CON DIFERENCIA registrada y sumado al inventario de Cámara Fría.`
          : `Viaje ${ent.folio_viaje} recibido completo y sumado a Cámara Fría.`
      );
      setRecibiendoId(null);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error recibiendo el viaje.");
    } finally {
      setSaving(false);
    }
  };

  const handleRegistrarSalida = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    if (!salDestino.trim()) {
      setErr("Escribe el destino o cliente hacia donde sale la fruta.");
      return;
    }
    setSaving(true);
    try {
      const res = await apiRequest<{ referencia_folio: string; nuevo_saldo: number }>(
        "/api/v1/empaque/camara-fria/salidas",
        {
          method: "POST",
          token: session.access_token,
          body: {
            tipo_movimiento: salTipo,
            cultivo_codigo: salCultivo,
            calidad: salCalidad,
            cantidad: Number(salCantidad),
            destino_o_cliente: salDestino.trim(),
            chofer_o_unidad: salChoferUnidad.trim() || null,
            empaque_id: salEmpaqueId || null,
            observaciones: salObs.trim() || null,
          },
        }
      );
      setMsg(
        `¡Salida ${res.referencia_folio} registrada! Quedan ${res.nuevo_saldo} de ${
          CULTIVO_LABEL[salCultivo]
        } (${CALIDAD_LABEL[salCalidad]}) en Cámara Fría.`
      );
      setSalDestino("");
      setSalChoferUnidad("");
      setSalObs("");
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "No se pudo registrar la salida.");
    } finally {
      setSaving(false);
    }
  };

  const enTransito = entregas.filter((e) => e.estatus === "EN_TRANSITO");
  const yaRecibidos = entregas.filter((e) => e.estatus !== "EN_TRANSITO").slice(0, 15);

  const saldoDisponibleSalida =
    saldos.find((s) => s.cultivo_codigo === salCultivo && s.calidad === salCalidad)
      ?.existencia_actual ?? 0;

  return (
    <div className="space-y-4">
      {/* Selector grande de 3 pasos: Entregar -> Recibir -> Almacén Cámara Fría */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => setTab("entregar")}
          className={`min-h-[54px] px-4 rounded-2xl text-sm font-black border-2 flex items-center justify-center gap-2 touch-manipulation transition ${
            tab === "entregar"
              ? "bg-emerald-800 text-white border-emerald-950 shadow-md"
              : "bg-white text-slate-800 border-slate-200 hover:bg-slate-50"
          }`}
        >
          <Truck className="w-5 h-5" />
          1. Entregar a Camioneta
        </button>
        <button
          type="button"
          onClick={() => setTab("recibir")}
          className={`min-h-[54px] px-4 rounded-2xl text-sm font-black border-2 flex items-center justify-center gap-2 touch-manipulation transition ${
            tab === "recibir"
              ? "bg-sky-800 text-white border-sky-950 shadow-md"
              : "bg-white text-slate-800 border-slate-200 hover:bg-slate-50"
          }`}
        >
          <PackageCheck className="w-5 h-5" />
          2. Recibir en Cámara Fría
          {resumenEnt.en_transito > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-xs font-black">
              {resumenEnt.en_transito}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setTab("almacen")}
          className={`min-h-[54px] px-4 rounded-2xl text-sm font-black border-2 flex items-center justify-center gap-2 touch-manipulation transition ${
            tab === "almacen"
              ? "bg-indigo-800 text-white border-indigo-950 shadow-md"
              : "bg-white text-slate-800 border-slate-200 hover:bg-slate-50"
          }`}
        >
          <Snowflake className="w-5 h-5" />
          3. Almacén Frío y Salidas ({invResumen.total_en_camara_cajas} cjs)
        </button>
      </div>

      {msg && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border-2 border-emerald-500 text-emerald-950 text-sm font-extrabold flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-700" />
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3.5 rounded-2xl bg-rose-50 border-2 border-rose-500 text-rose-950 text-sm font-extrabold flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 shrink-0 text-rose-700" />
          {err}
        </div>
      )}

      {/* PASO 1: ENTREGAR FRUTA A CAMIONETA */}
      {tab === "entregar" && (
        <form
          onSubmit={handleEntregar}
          className="bg-white rounded-2xl border-2 border-slate-200 p-4 sm:p-5 space-y-4 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-black text-slate-900">
                Entregar Fruta del Campo a la Camioneta
              </h3>
              <p className="text-xs text-slate-500">
                Al guardar, la fruta aparecerá automáticamente en la pantalla de Cámara Fría lista para recibirse.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700"
              title="Actualizar"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>

          {/* Cultivo 1 toque */}
          <div className="space-y-1.5">
            <label className="text-xs font-extrabold uppercase text-slate-600 block">
              1. ¿Qué fruta entregas?
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(["FRAMB", "FRESA", "ARAND"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setCultivo(c);
                    setLoteId("");
                    setShowNacMerma(false);
                    if (c === "ARAND") setExpEnv(0);
                    else if (expEnv === 0) setExpEnv(20);
                  }}
                  className={`min-h-[48px] rounded-xl font-black text-sm border-2 touch-manipulation ${
                    cultivo === c
                      ? "bg-emerald-800 text-white border-emerald-950"
                      : "bg-slate-50 text-slate-800 border-slate-300"
                  }`}
                >
                  {CULTIVO_LABEL[c]}
                </button>
              ))}
            </div>
          </div>

          {/* Camioneta y Chofer */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                2. Camioneta
              </label>
              <div className="flex flex-wrap gap-1 mb-1.5">
                {CAMIONETAS_PRESET.map((cam) => (
                  <button
                    key={cam}
                    type="button"
                    onClick={() => setCamioneta(cam)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold border ${
                      camioneta === cam
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-slate-50 text-slate-700 border-slate-300"
                    }`}
                  >
                    {cam}
                  </button>
                ))}
              </div>
              <input
                value={camioneta}
                onChange={(e) => setCamioneta(e.target.value)}
                required
                placeholder="Nombre o placas de camioneta"
                className="w-full min-h-[44px] rounded-xl border-2 border-slate-300 px-3 text-sm font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                3. Nombre del Chofer
              </label>
              <input
                value={chofer}
                onChange={(e) => setChofer(e.target.value)}
                required
                placeholder="Ej. Carlos Hernández"
                className="w-full min-h-[44px] rounded-xl border-2 border-slate-300 px-3 text-sm font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Lote / Invernadero (opcional)
              </label>
              <select
                value={loteId}
                onChange={(e) => setLoteId(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border-2 border-slate-300 px-3 text-sm font-bold bg-white"
              >
                <option value="">Varios / General ({CULTIVO_LABEL[cultivo]})</option>
                {filteredLotesCultivo.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.codigo_lote} · {l.cultivo}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Cantidades táctiles grandes */}
          {cultivo === "ARAND" ? (
            <div className="space-y-3">
              <div className="rounded-2xl border-2 border-blue-400 bg-blue-50/70 p-4 space-y-2">
                <div className="text-xs font-extrabold uppercase text-blue-950">
                  4. ¿Cuántas cubetas de Arándano subes a la camioneta?
                </div>
                <div className="flex items-center gap-2 max-w-md">
                  <button
                    type="button"
                    onClick={() => setCubEnv((v) => Math.max(0, v - 1))}
                    className="min-w-[52px] min-h-[52px] rounded-xl bg-white border-2 border-slate-300 flex items-center justify-center font-black"
                  >
                    <Minus className="w-5 h-5" />
                  </button>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={cubEnv}
                    onChange={(e) => setCubEnv(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full min-h-[52px] rounded-xl border-2 border-slate-300 bg-white text-center text-2xl font-black"
                  />
                  <button
                    type="button"
                    onClick={() => setCubEnv((v) => v + 1)}
                    className="min-w-[52px] min-h-[52px] rounded-xl bg-slate-900 text-white flex items-center justify-center font-black"
                  >
                    <Plus className="w-5 h-5" />
                  </button>
                </div>
                <div className="flex gap-2">
                  {[5, 10, 20].map((inc) => (
                    <button
                      key={inc}
                      type="button"
                      onClick={() => setCubEnv((v) => v + inc)}
                      className="min-h-[40px] px-4 rounded-xl bg-white border border-blue-300 font-black text-sm"
                    >
                      +{inc}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowNacMerma((v) => !v)}
                className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-extrabold text-slate-800"
              >
                {showNacMerma
                  ? "▲ Ocultar cajas empacadas de Arándano"
                  : `▼ ¿También entregas cajas ya empacadas de Arándano?${expEnv > 0 ? ` (${expEnv} cjs)` : ""}`}
              </button>
              {showNacMerma && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 max-w-md">
                  <span className="text-xs font-extrabold text-emerald-950">
                    Cajas Exportación de Arándano
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={expEnv}
                    onChange={(e) => setExpEnv(Math.max(0, Number(e.target.value) || 0))}
                    className="w-24 min-h-[42px] rounded-lg border border-emerald-300 bg-white text-center text-lg font-black"
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-2xl border-2 border-emerald-400 bg-emerald-50/70 p-4 space-y-2">
                <div className="text-xs font-extrabold uppercase text-emerald-950">
                  4. ¿Cuántas cajas de Exportación subes a la camioneta?
                </div>
                <div className="flex items-center gap-2 max-w-md">
                  <button
                    type="button"
                    onClick={() => setExpEnv((v) => Math.max(0, v - 1))}
                    className="min-w-[52px] min-h-[52px] rounded-xl bg-white border-2 border-slate-300 flex items-center justify-center font-black"
                  >
                    <Minus className="w-5 h-5" />
                  </button>
                  <input
                    type="number"
                    min={0}
                    value={expEnv}
                    onChange={(e) => setExpEnv(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full min-h-[52px] rounded-xl border-2 border-slate-300 bg-white text-center text-2xl font-black"
                  />
                  <button
                    type="button"
                    onClick={() => setExpEnv((v) => v + 1)}
                    className="min-w-[52px] min-h-[52px] rounded-xl bg-slate-900 text-white flex items-center justify-center font-black"
                  >
                    <Plus className="w-5 h-5" />
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {[5, 10, 20, 50].map((inc) => (
                    <button
                      key={inc}
                      type="button"
                      onClick={() => setExpEnv((v) => v + inc)}
                      className="min-h-[40px] px-4 rounded-xl bg-white border border-emerald-300 font-black text-sm"
                    >
                      +{inc}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowNacMerma((v) => !v)}
                className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-extrabold text-slate-800"
              >
                {showNacMerma
                  ? "▲ Ocultar Nacional / Merma"
                  : `▼ ¿También subes Nacional o Merma?${nacEnv + mermaEnv > 0 ? ` (${nacEnv} Nac · ${mermaEnv} Merma)` : ""}`}
              </button>

              {showNacMerma && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-blue-950">Cajas Nacional</span>
                    <input
                      type="number"
                      min={0}
                      value={nacEnv}
                      onChange={(e) => setNacEnv(Math.max(0, Number(e.target.value) || 0))}
                      className="w-24 min-h-[42px] rounded-lg border border-blue-300 bg-white text-center text-lg font-black"
                    />
                  </div>
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-rose-950">Cajas Merma</span>
                    <input
                      type="number"
                      min={0}
                      value={mermaEnv}
                      onChange={(e) => setMermaEnv(Math.max(0, Number(e.target.value) || 0))}
                      className="w-24 min-h-[42px] rounded-lg border border-rose-300 bg-white text-center text-lg font-black"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <input
            value={obsEntrega}
            onChange={(e) => setObsEntrega(e.target.value)}
            placeholder="Nota opcional (ej. 2 tarimas chicas, fruta muy fría)..."
            className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs"
          />

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[60px] rounded-2xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-400 text-white font-black text-base shadow-md touch-manipulation"
          >
            {saving
              ? "Registrando entrega..."
              : cultivo === "ARAND"
              ? `ENTREGAR ${cubEnv} CUBETAS DE ARÁNDANO A CAMIONETA →`
              : `ENTREGAR ${expEnv + nacEnv + mermaEnv} CAJAS DE ${CULTIVO_LABEL[cultivo].toUpperCase()} A CAMIONETA →`}
          </button>
        </form>
      )}

      {/* PASO 2: RECIBIR CAMIONETA EN CÁMARA FRÍA */}
      {tab === "recibir" && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border-2 border-sky-200 p-4 space-y-3 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-black text-sky-950">
                  Camionetas en Camino a Cámara Fría ({enTransito.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Cuenta las cajas al bajarlas. Si coincide, toca <strong>Recibir Completo ✓</strong> y se suman al almacén frío al instante.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadAll()}
                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold inline-flex items-center gap-1"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
                Actualizar
              </button>
            </div>

            {enTransito.length === 0 ? (
              <div className="p-8 text-center rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-500 font-semibold">
                No hay camionetas en camino ahorita. Cuando en campo entreguen un viaje, aparecerá aquí automáticamente.
              </div>
            ) : (
              <div className="space-y-3">
                {enTransito.map((ent) => {
                  const isAdjusting = recibiendoId === ent.id;
                  const resumenCant =
                    ent.cultivo_codigo === "ARAND"
                      ? `${ent.cubetas_enviadas} cubetas`
                      : `${ent.cajas_exp_enviadas} cjs Exp${
                          ent.cajas_nac_enviadas > 0 ? ` · ${ent.cajas_nac_enviadas} Nac` : ""
                        }${ent.cajas_merma_enviadas > 0 ? ` · ${ent.cajas_merma_enviadas} Merma` : ""}`;
                  return (
                    <div
                      key={ent.id}
                      className="rounded-2xl border-2 border-amber-300 bg-amber-50/50 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-black text-sky-900">
                              {ent.folio_viaje}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-amber-200 text-amber-950 text-[10px] font-black">
                              EN CAMINO
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-[10px] font-black">
                              {CULTIVO_LABEL[ent.cultivo_codigo]}
                            </span>
                          </div>
                          <div className="text-lg font-black text-slate-900 mt-1">
                            {resumenCant}
                          </div>
                          <div className="text-xs text-slate-600">
                            {ent.camioneta} · Chofer: <strong>{ent.chofer_nombre}</strong> · Entregó:{" "}
                            {ent.entregado_por_nombre}
                            {ent.lote_codigo ? ` · Lote ${ent.lote_codigo}` : ""}
                          </div>
                        </div>

                        {!isAdjusting && (
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleRecibirDirecto(ent)}
                              className="min-h-[48px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-black shadow-sm touch-manipulation"
                            >
                              Recibir Completo ✓
                            </button>
                            <button
                              type="button"
                              onClick={() => openRecibirConAjuste(ent)}
                              className="min-h-[48px] px-3.5 rounded-xl bg-white hover:bg-slate-100 border-2 border-slate-300 text-slate-800 text-xs font-extrabold touch-manipulation"
                            >
                              Reportar diferencia / Temp.
                            </button>
                          </div>
                        )}
                      </div>

                      {isAdjusting && (
                        <div className="bg-white rounded-xl border border-sky-300 p-3 space-y-3 text-xs">
                          <div className="font-extrabold text-sky-950">
                            Captura lo que realmente bajó de la camioneta:
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {ent.cultivo_codigo === "ARAND" ? (
                              <div>
                                <label className="block font-bold text-slate-600 mb-1">
                                  Cubetas recibidas
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  step="0.5"
                                  value={recCub}
                                  onChange={(e) => setRecCub(Math.max(0, Number(e.target.value) || 0))}
                                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2 text-center font-black text-base"
                                />
                              </div>
                            ) : (
                              <>
                                <div>
                                  <label className="block font-bold text-slate-600 mb-1">
                                    Cajas Exportación
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    value={recExp}
                                    onChange={(e) => setRecExp(Math.max(0, Number(e.target.value) || 0))}
                                    className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2 text-center font-black text-base"
                                  />
                                </div>
                                <div>
                                  <label className="block font-bold text-slate-600 mb-1">
                                    Cajas Nacional
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    value={recNac}
                                    onChange={(e) => setRecNac(Math.max(0, Number(e.target.value) || 0))}
                                    className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2 text-center font-black text-base"
                                  />
                                </div>
                                <div>
                                  <label className="block font-bold text-slate-600 mb-1">
                                    Cajas Merma
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    value={recMerma}
                                    onChange={(e) => setRecMerma(Math.max(0, Number(e.target.value) || 0))}
                                    className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2 text-center font-black text-base"
                                  />
                                </div>
                              </>
                            )}
                            <div>
                              <label className="block font-bold text-slate-600 mb-1">
                                Temp. llegada °C (opc.)
                              </label>
                              <input
                                type="number"
                                step="0.1"
                                value={recTemp}
                                onChange={(e) => setRecTemp(e.target.value)}
                                placeholder="Ej. 14.5"
                                className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2 text-center font-bold"
                              />
                            </div>
                          </div>
                          <input
                            value={recObs}
                            onChange={(e) => setRecObs(e.target.value)}
                            placeholder="Explica si faltó/sobró alguna caja o daño en traslado..."
                            className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3"
                          />
                          <div className="flex gap-2 justify-end">
                            <button
                              type="button"
                              onClick={() => setRecibiendoId(null)}
                              className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleConfirmarRecepcionAjuste(ent)}
                              className="px-4 py-2 rounded-xl bg-sky-700 hover:bg-sky-800 text-white font-black"
                            >
                              Confirmar Recepción y Sumar a Cámara Fría
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {yaRecibidos.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <h4 className="text-xs font-black uppercase text-slate-700">
                Últimos viajes recibidos en Cámara Fría
              </h4>
              <div className="divide-y text-xs">
                {yaRecibidos.map((ent) => (
                  <div key={ent.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-slate-700">{ent.folio_viaje}</span>{" "}
                      · <strong>{CULTIVO_LABEL[ent.cultivo_codigo]}</strong> · {ent.camioneta} (
                      {ent.chofer_nombre})
                      <div className="text-[11px] text-slate-500">
                        Recibió: {ent.recibido_por_nombre || "—"}
                        {ent.temp_llegada_c !== null ? ` · ${ent.temp_llegada_c}°C` : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-black text-slate-900">
                        {ent.cultivo_codigo === "ARAND"
                          ? `${ent.cubetas_recibidas ?? 0} cubetas`
                          : `${(ent.cajas_exp_recibidas ?? 0) + (ent.cajas_nac_recibidas ?? 0) + (ent.cajas_merma_recibidas ?? 0)} cajas`}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                          ent.estatus === "RECIBIDO_CON_DIFERENCIA"
                            ? "bg-rose-100 text-rose-800"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {ent.estatus === "RECIBIDO_CON_DIFERENCIA" ? "Con diferencia" : "Completo ✓"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* PASO 3: ALMACÉN CÁMARA FRÍA EN VIVO Y SALIDAS */}
      {tab === "almacen" && (
        <div className="space-y-4">
          {/* 3 Tarjetas Independientes por Cultivo + Total del Rancho */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(
              [
                {
                  code: "FRAMB",
                  title: "Frambuesa",
                  tone: "border-rose-300 bg-rose-50/70 text-rose-950",
                  badge: "bg-rose-700 text-white",
                },
                {
                  code: "FRESA",
                  title: "Fresa",
                  tone: "border-red-300 bg-red-50/70 text-red-950",
                  badge: "bg-red-700 text-white",
                },
                {
                  code: "ARAND",
                  title: "Arándano",
                  tone: "border-indigo-300 bg-indigo-50/70 text-indigo-950",
                  badge: "bg-indigo-700 text-white",
                },
              ] as const
            ).map((crop) => {
              const rowsCrop = saldos.filter((s) => s.cultivo_codigo === crop.code);
              const exp = rowsCrop.find((s) => s.calidad === "EXPORTACION")?.existencia_actual ?? 0;
              const nac = rowsCrop.find((s) => s.calidad === "NACIONAL")?.existencia_actual ?? 0;
              const mer = rowsCrop.find((s) => s.calidad === "MERMA")?.existencia_actual ?? 0;
              const cub = rowsCrop.find((s) => s.calidad === "CUBETAS")?.existencia_actual ?? 0;
              const totalCajasCrop = exp + nac + mer;
              return (
                <button
                  key={crop.code}
                  type="button"
                  onClick={() => {
                    setSalCultivo(crop.code);
                    setSalCalidad(crop.code === "ARAND" && exp === 0 ? "CUBETAS" : "EXPORTACION");
                  }}
                  className={`text-left rounded-2xl p-3.5 border-2 shadow-sm transition hover:shadow-md ${crop.tone} ${
                    salCultivo === crop.code ? "ring-2 ring-slate-900" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black uppercase">{crop.title}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${crop.badge}`}>
                      {crop.code === "ARAND"
                        ? `${cub} cubetas · ${totalCajasCrop} cjs`
                        : `${totalCajasCrop} cajas`}
                    </span>
                  </div>
                  <div className="text-2xl font-black mt-1">
                    {crop.code === "ARAND"
                      ? `${cub.toLocaleString("es-MX")} cub.`
                      : `${exp.toLocaleString("es-MX")} Exp.`}
                  </div>
                  <div className="text-[11px] opacity-80 mt-0.5">
                    {crop.code === "ARAND"
                      ? `Empacadas Exp: ${exp} cjs`
                      : `Nacional: ${nac} · Merma: ${mer}`}
                  </div>
                </button>
              );
            })}
          </div>

          {/* KPIs Consolidados del Rancho */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-slate-900 text-white rounded-2xl p-3.5 border border-slate-800 shadow-sm">
              <div className="text-[11px] font-bold text-slate-300 uppercase">
                Total Rancho en Frío
              </div>
              <div className="text-3xl font-black">
                {invResumen.total_en_camara_cajas.toLocaleString("es-MX")} cjs
              </div>
              <div className="text-[11px] text-slate-300">Suma de los 3 cultivos</div>
            </div>
            <div className="bg-sky-50 rounded-2xl p-3.5 border border-sky-200 shadow-sm">
              <div className="text-[11px] font-bold text-sky-800 uppercase">
                Cubetas en Cámara Fría
              </div>
              <div className="text-3xl font-black text-sky-950">
                {invResumen.total_en_camara_cubetas.toLocaleString("es-MX")}
              </div>
              <div className="text-[11px] text-sky-700">Arándano listo para empaque</div>
            </div>
            <div className="bg-emerald-50 rounded-2xl p-3.5 border border-emerald-200 shadow-sm">
              <div className="text-[11px] font-bold text-emerald-800 uppercase">Entraron Hoy</div>
              <div className="text-3xl font-black text-emerald-950">
                +{invResumen.entradas_hoy_cajas.toLocaleString("es-MX")}
              </div>
              <div className="text-[11px] text-emerald-700">Recibidas de camionetas</div>
            </div>
            <div className="bg-amber-50 rounded-2xl p-3.5 border border-amber-300 shadow-sm">
              <div className="text-[11px] font-bold text-amber-800 uppercase">Salieron Hoy</div>
              <div className="text-3xl font-black text-amber-950">
                -{invResumen.salidas_hoy_cajas.toLocaleString("es-MX")}
              </div>
              <div className="text-[11px] text-amber-700">Embarques y despachos</div>
            </div>
          </div>

          {/* Tabla de Existencia por Cultivo y Calidad */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2 shadow-sm">
            <h3 className="text-xs font-black uppercase text-slate-800">
              Inventario Exacto Dentro de Cámara Fría
            </h3>
            {saldos.length === 0 ? (
              <p className="text-xs text-slate-500">
                Aún no hay fruta recibida en Cámara Fría. Cuando recibas una camioneta, el inventario aparecerá aquí.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 border-b text-[11px] text-slate-600 uppercase">
                    <tr>
                      <th className="py-2 px-3">Fruta</th>
                      <th className="py-2 px-3">Calidad</th>
                      <th className="py-2 px-3 text-right">Entró Total</th>
                      <th className="py-2 px-3 text-right">Salió Total</th>
                      <th className="py-2 px-3 text-right">Queda en Cámara Fría</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {saldos.map((s) => (
                      <tr key={`${s.cultivo_codigo}-${s.calidad}`}>
                        <td className="py-2 px-3 font-bold text-slate-900">
                          {CULTIVO_LABEL[s.cultivo_codigo] || s.cultivo_codigo}
                        </td>
                        <td className="py-2 px-3 font-semibold text-slate-700">
                          {CALIDAD_LABEL[s.calidad] || s.calidad}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-emerald-800">
                          +{s.entradas_total}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-amber-800">
                          -{s.salidas_total}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-950 font-black text-sm">
                            {s.existencia_actual}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Form de Salida de Cámara Fría */}
          <form
            onSubmit={handleRegistrarSalida}
            className="bg-white rounded-2xl border-2 border-amber-300 p-4 space-y-3 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
                <ArrowUpRight className="w-4 h-4 text-amber-700" />
                Registrar Salida de Cámara Fría (Embarque o Venta)
              </h3>
              <span className="text-xs font-bold text-indigo-900 bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-200">
                Disponible ({CULTIVO_LABEL[salCultivo]} · {CALIDAD_LABEL[salCalidad]}):{" "}
                <strong>{saldoDisponibleSalida}</strong>
              </span>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">Fruta</label>
                <select
                  value={salCultivo}
                  onChange={(e) => setSalCultivo(e.target.value as "FRAMB" | "FRESA" | "ARAND")}
                  className="w-full min-h-[42px] rounded-xl border border-slate-300 px-2.5 bg-white font-bold"
                >
                  <option value="FRAMB">Frambuesa</option>
                  <option value="FRESA">Fresa</option>
                  <option value="ARAND">Arándano</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Calidad</label>
                <select
                  value={salCalidad}
                  onChange={(e) =>
                    setSalCalidad(
                      e.target.value as "EXPORTACION" | "NACIONAL" | "MERMA" | "CUBETAS"
                    )
                  }
                  className="w-full min-h-[42px] rounded-xl border border-slate-300 px-2.5 bg-white font-bold"
                >
                  <option value="EXPORTACION">Exportación</option>
                  <option value="NACIONAL">Nacional</option>
                  <option value="MERMA">Merma</option>
                  <option value="CUBETAS">Cubetas</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Motivo de Salida</label>
                <select
                  value={salTipo}
                  onChange={(e) =>
                    setSalTipo(
                      e.target.value as "SALIDA_EMBARQUE" | "SALIDA_VENTA_LOCAL" | "MERMA_CAMARA"
                    )
                  }
                  className="w-full min-h-[42px] rounded-xl border border-slate-300 px-2.5 bg-white font-bold"
                >
                  <option value="SALIDA_EMBARQUE">Embarque a Cooler / Cliente</option>
                  <option value="SALIDA_VENTA_LOCAL">Venta Local / Nacional</option>
                  <option value="MERMA_CAMARA">Baja por Merma en Frío</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Cantidad que sale</label>
                <input
                  type="number"
                  min={1}
                  step="0.5"
                  value={salCantidad}
                  onChange={(e) => setSalCantidad(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full min-h-[42px] rounded-xl border border-slate-300 px-2.5 text-center font-black text-base"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Destino / Cliente</label>
                <input
                  value={salDestino}
                  onChange={(e) => setSalDestino(e.target.value)}
                  required
                  placeholder="Ej. Cooler Irapuato / Hortifrut"
                  className="w-full min-h-[42px] rounded-xl border border-slate-300 px-2.5 font-semibold"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={salEmpaqueId}
                onChange={(e) => setSalEmpaqueId(e.target.value)}
                className="min-w-[220px] min-h-[42px] rounded-xl border border-indigo-300 bg-indigo-50/60 px-2.5 text-xs font-bold text-indigo-950"
                title="Si eliges empaque, se descuenta automáticamente de tu bodega o saldo a consignación"
              >
                <option value="">Empaque usado (opcional — descuenta bodega)</option>
                {empaquesCatalogo
                  .filter((e) => e.cultivo_codigo === salCultivo)
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.comercializadora} · {e.modalidad === "CONSIGNACION" ? "Consignación" : "Compra Propia"} (Stock: {e.stock_carton})
                    </option>
                  ))}
              </select>
              <input
                value={salChoferUnidad}
                onChange={(e) => setSalChoferUnidad(e.target.value)}
                placeholder="Chofer y placas (ej. Juan · HGO-350-A)"
                className="flex-1 min-w-[180px] min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs"
              />
              <input
                value={salObs}
                onChange={(e) => setSalObs(e.target.value)}
                placeholder="Nota opcional (ej. 2 tarimas completas)..."
                className="flex-1 min-w-[160px] min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs"
              />
              <button
                type="submit"
                disabled={saving}
                className="min-h-[46px] px-5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:bg-slate-400 text-white text-xs font-black touch-manipulation"
              >
                {saving ? "Descontando..." : `Registrar Salida (-${salCantidad})`}
              </button>
            </div>
          </form>

          {/* Historial de Movimientos */}
          {!compactTablet && movimientos.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-black uppercase text-slate-700">
                  Movimientos de Cámara Fría ({movimientos.length})
                </h4>
                <button
                  type="button"
                  onClick={() =>
                    exportObjectsToCsv(
                      "Movimientos_Camara_Fria.csv",
                      [
                        { key: "fecha", label: "Fecha" },
                        { key: "tipo_movimiento", label: "Tipo" },
                        { key: "cultivo_codigo", label: "Cultivo" },
                        { key: "calidad", label: "Calidad" },
                        { key: "cantidad", label: "Cantidad" },
                        { key: "referencia_folio", label: "Folio" },
                        { key: "destino_o_cliente", label: "Destino / Cliente" },
                        { key: "chofer_o_unidad", label: "Camioneta / Chofer" },
                        { key: "registrado_por_nombre", label: "Registró" },
                      ],
                      movimientos as unknown as Record<string, unknown>[]
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" /> Descargar Excel/CSV
                </button>
              </div>
              <div className="overflow-x-auto max-h-72 overflow-y-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 sticky top-0 border-b text-[10px] uppercase text-slate-600">
                    <tr>
                      <th className="py-2 px-2">Fecha</th>
                      <th className="py-2 px-2">Folio</th>
                      <th className="py-2 px-2">Fruta / Calidad</th>
                      <th className="py-2 px-2">Destino / Unidad</th>
                      <th className="py-2 px-2 text-right">Cantidad</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {movimientos.map((m) => (
                      <tr key={m.id}>
                        <td className="py-1.5 px-2 whitespace-nowrap">{m.fecha}</td>
                        <td className="py-1.5 px-2 font-mono text-[11px]">
                          {m.referencia_folio || "—"}
                        </td>
                        <td className="py-1.5 px-2 font-semibold">
                          {CULTIVO_LABEL[m.cultivo_codigo] || m.cultivo_codigo} ·{" "}
                          {CALIDAD_LABEL[m.calidad] || m.calidad}
                        </td>
                        <td className="py-1.5 px-2 text-slate-600">
                          {m.destino_o_cliente || "—"}
                          {m.chofer_o_unidad ? ` (${m.chofer_o_unidad})` : ""}
                        </td>
                        <td
                          className={`py-1.5 px-2 text-right font-black ${
                            m.cantidad >= 0 ? "text-emerald-700" : "text-amber-700"
                          }`}
                        >
                          {m.cantidad >= 0 ? `+${m.cantidad}` : m.cantidad}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
