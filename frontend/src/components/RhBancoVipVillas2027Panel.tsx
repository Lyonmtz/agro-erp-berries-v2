import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BedDouble,
  Calculator,
  CheckCircle2,
  Download,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  UserPlus,
  Users,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import { exportObjectsToCsv } from "../utils/exportCsv";
import { SectionGuide } from "./ui/UxHelpers";

interface Props {
  session: AuthSession;
}

interface VipItem {
  id: number;
  id_cosechador_hist: string;
  nombre_completo: string;
  tipo_historico: string;
  semanas_totales: number;
  primera_semana: number | null;
  ultima_semana: number | null;
  cajas_totales: number;
  salario_total_mxn: number;
  promedio_semanal_general: number;
  semanas_pico_s9_s15: number;
  promedio_semanal_pico: number;
  salario_promedio_pico_mxn: number;
  segmento_recontratacion: string;
  estatus_confirmacion: string;
  alerta_auditoria: string | null;
  notas_rh: string | null;
  telefono: string | null;
  curp: string | null;
  ya_activo_nomina: boolean;
}

interface VillaEconomia {
  ocupantes_activos: number;
  capacidad_camas_villas: number;
  camas_disponibles: number;
  costo_fijo_villas_mensual: number;
  costo_fijo_mensual_por_ocupante: number | null;
  costo_semanal_villa_mas_comida: number | null;
  punto_equilibrio_villas: number;
  alerta_equilibrio: string;
  colchones_disponibles: number;
  colchones_pendientes: number;
  ocupantes_bajo_rendimiento: number;
  costo_comida_semanal: number;
}

interface VillaOcupante {
  id: string;
  numero_cama: number;
  villa_cuarto: string;
  tipo_colchon: string;
  nombre_ocupante: string;
  origen: string;
  fecha_entrada: string;
  recibio_comedor: boolean;
  kit_entregado: boolean;
  reglamento_firmado: boolean;
  promedio_cajas_dia_actual: number | null;
  revisar_cama_villa: boolean;
  dias_estancia: number;
}

const ESTATUS_OPCIONES = [
  "POR_CONTACTAR",
  "CONFIRMADO_ESCRITO",
  "ACTIVO",
  "NO_LOCALIZADO",
  "DESCARTADO",
];

const SEGMENTO_BADGE: Record<string, string> = {
  VIP_A_ELITE: "bg-emerald-100 text-emerald-900 border-emerald-300",
  VIP_B_SOLIDO: "bg-sky-100 text-sky-900 border-sky-300",
  REGULAR_EVALUAR: "bg-amber-100 text-amber-900 border-amber-300",
  ROTACION_TEMPRANA_1_2_SEM: "bg-slate-100 text-slate-700 border-slate-300",
};

export const RhBancoVipVillas2027Panel: React.FC<Props> = ({ session }) => {
  const [innerTab, setInnerTab] = useState<"vip" | "villas" | "antifraude" | "reglas">("vip");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  // Parámetros configurables de temporada (cero hardcoding)
  const [reglas, setReglas] = useState({
    salario_minimo_jornalero_dia: 393.56,
    piso_semanal_7_dias: 2754.92,
    carga_social_pct: 38.47,
    esquema_frambuesa: "RETROACTIVO" as "RETROACTIVO" | "ESCALONADO" | "PLANO",
    tarifa_frambuesa_base: 28.0,
    umbral_cajas_bono: 120,
    tarifa_frambuesa_bono: 30.0,
    factor_kg_caja_arandano: 2.16,
    capacidad_camas_villas: 160,
    costo_fijo_villas_mensual: 30579.76,
    costo_comida_semanal: 600.0,
    umbral_merma_candado_pct: 3.0,
    alerta_cajas_dia_amarilla: 40,
    alerta_cajas_dia_roja: 45,
    precio_venta_bruto_frambuesa_mxn: 380.0,
    comision_comercializadora_pct: 30.0,
    punto_equilibrio_villas: 21,
    rendimiento_minimo_villa_dia: 15.0,
  });

  // Banco VIP 146
  const [vipKpis, setVipKpis] = useState<Record<string, number>>({});
  const [vipItems, setVipItems] = useState<VipItem[]>([]);
  const [segFilter, setSegFilter] = useState("TODOS");
  const [estFilter, setEstFilter] = useState("TODOS");
  const [searchQ, setSearchQ] = useState("");
  const [soloAlertas, setSoloAlertas] = useState(false);

  // Villas 160 camas
  const [villaEco, setVillaEco] = useState<VillaEconomia | null>(null);
  const [ocupantes, setOcupantes] = useState<VillaOcupante[]>([]);
  const [camasLibres, setCamasLibres] = useState<Array<{ id: number; numero_cama: number; villa_cuarto: string; tipo_colchon: string }>>([]);
  const [newCama, setNewCama] = useState<number>(1);
  const [newNombre, setNewNombre] = useState("");
  const [newOrigen, setNewOrigen] = useState<"FORANEO" | "LOCAL">("FORANEO");
  const [newComedor, setNewComedor] = useState(true);
  const [newKit, setNewKit] = useState(true);
  const [newReglamento, setNewReglamento] = useState(true);

  // Antifraude + Simulador Prenómina 2027
  const [fuenteAud, setFuenteAud] = useState<"HISTORICO_25_26" | "VIVO">("HISTORICO_25_26");
  const [audReporte, setAudReporte] = useState<any>(null);
  const [simCajas, setSimCajas] = useState(120);
  const [simDias, setSimDias] = useState(6);
  const [simRechazo, setSimRechazo] = useState(2.0);
  const [simEsquema, setSimEsquema] = useState<"RETROACTIVO" | "ESCALONADO" | "PLANO">("RETROACTIVO");
  const [simRes, setSimRes] = useState<any>(null);

  const loadVip = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const qs = new URLSearchParams();
      if (segFilter !== "TODOS") qs.set("segmento", segFilter);
      if (estFilter !== "TODOS") qs.set("estatus", estFilter);
      if (searchQ.trim()) qs.set("q", searchQ.trim());
      if (soloAlertas) qs.set("solo_alertas", "true");
      const data = await apiRequest<{ kpis: Record<string, number>; items: VipItem[] }>(
        `/api/v1/cosecha-2027/banco-vip?${qs.toString()}`,
        { method: "GET", token: session.access_token }
      );
      setVipKpis(data.kpis || {});
      setVipItems(data.items || []);
    } catch (e: any) {
      setErr(e?.message || "No se pudo cargar el Banco VIP 2025-2026.");
    } finally {
      setLoading(false);
    }
  }, [session.access_token, segFilter, estFilter, searchQ, soloAlertas]);

  const loadVillas = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const data = await apiRequest<{
        economia: VillaEconomia;
        ocupantes: VillaOcupante[];
        camas_libres_muestra: Array<{ id: number; numero_cama: number; villa_cuarto: string; tipo_colchon: string }>;
      }>("/api/v1/cosecha-2027/villas/resumen", { method: "GET", token: session.access_token });
      setVillaEco(data.economia);
      setOcupantes(data.ocupantes || []);
      setCamasLibres(data.camas_libres_muestra || []);
      if (data.camas_libres_muestra?.length) {
        setNewCama(data.camas_libres_muestra[0].numero_cama);
      }
    } catch (e: any) {
      setErr(e?.message || "No se pudo cargar el monitor de Villas.");
    } finally {
      setLoading(false);
    }
  }, [session.access_token]);

  const loadAntifraude = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const data = await apiRequest<any>(
        `/api/v1/cosecha-2027/antifraude/auditoria?fuente=${fuenteAud}`,
        { method: "GET", token: session.access_token }
      );
      setAudReporte(data.reporte);
    } catch (e: any) {
      setErr(e?.message || "No se pudo ejecutar la auditoría antifraude.");
    } finally {
      setLoading(false);
    }
  }, [session.access_token, fuenteAud]);

  const loadParametros = useCallback(async () => {
    try {
      const data = await apiRequest<{ parametros: Record<string, any> }>(
        "/api/v1/cosecha-2027/parametros",
        { method: "GET", token: session.access_token }
      );
      const p = data.parametros || {};
      setReglas({
        salario_minimo_jornalero_dia: Number(p.salario_minimo_jornalero_dia ?? 393.56),
        piso_semanal_7_dias: Number(p.piso_semanal_7_dias ?? 2754.92),
        carga_social_pct: Number(((Number(p.carga_social_pct ?? 0.3847)) * 100).toFixed(2)),
        esquema_frambuesa: (p.esquema_frambuesa || "RETROACTIVO") as "RETROACTIVO" | "ESCALONADO" | "PLANO",
        tarifa_frambuesa_base: Number(p.tarifa_frambuesa_base ?? 28.0),
        umbral_cajas_bono: Number(p.umbral_cajas_bono ?? 120),
        tarifa_frambuesa_bono: Number(p.tarifa_frambuesa_bono ?? 30.0),
        factor_kg_caja_arandano: Number(p.factor_kg_caja_arandano ?? 2.16),
        capacidad_camas_villas: Number(p.capacidad_camas_villas ?? 160),
        costo_fijo_villas_mensual: Number(p.costo_fijo_villas_mensual ?? 30579.76),
        costo_comida_semanal: Number(p.costo_comida_semanal ?? 600.0),
        umbral_merma_candado_pct: Number(p.umbral_merma_candado_pct ?? 3.0),
        alerta_cajas_dia_amarilla: Number(p.alerta_cajas_dia_amarilla ?? 40),
        alerta_cajas_dia_roja: Number(p.alerta_cajas_dia_roja ?? 45),
        precio_venta_bruto_frambuesa_mxn: Number(p.precio_venta_bruto_frambuesa_mxn ?? 380.0),
        comision_comercializadora_pct: Number(p.comision_comercializadora_pct ?? 30.0),
        punto_equilibrio_villas: Number(p.punto_equilibrio_villas ?? 21),
        rendimiento_minimo_villa_dia: Number(p.rendimiento_minimo_villa_dia ?? 15.0),
      });
      setSimEsquema((p.esquema_frambuesa || "RETROACTIVO") as "RETROACTIVO" | "ESCALONADO" | "PLANO");
    } catch {
      // mantener valores actuales si aún no carga
    }
  }, [session.access_token]);

  const handleGuardarReglas = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErr(null);
    setMsg(null);
    try {
      await apiRequest("/api/v1/cosecha-2027/parametros", {
        method: "PUT",
        token: session.access_token,
        body: {
          ...reglas,
          carga_social_pct: Number((reglas.carga_social_pct / 100).toFixed(4)),
        },
      });
      setMsg("Reglas de temporada 2026-2027 actualizadas en base de datos. Todos los motores ya aplican los nuevos valores.");
      void loadParametros();
    } catch (e: any) {
      setErr(e?.message || "No se pudieron guardar las reglas de temporada.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadParametros();
  }, [loadParametros]);

  useEffect(() => {
    if (innerTab === "vip") void loadVip();
    else if (innerTab === "villas") void loadVillas();
    else if (innerTab === "antifraude") void loadAntifraude();
    else void loadParametros();
  }, [innerTab, loadVip, loadVillas, loadAntifraude, loadParametros]);

  const handleChangeEstatus = async (idHist: string, nuevoEstatus: string) => {
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/cosecha-2027/banco-vip/${idHist}`, {
        method: "PATCH",
        token: session.access_token,
        body: { estatus_confirmacion: nuevoEstatus },
      });
      setMsg(`Confirmación actualizada para ${idHist}: ${nuevoEstatus}`);
      void loadVip();
    } catch (e: any) {
      setErr(e?.message || "No se pudo actualizar el estatus.");
    }
  };

  const handleAsignarCama = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNombre.trim()) return;
    setErr(null);
    setMsg(null);
    try {
      await apiRequest("/api/v1/cosecha-2027/villas/asignar", {
        method: "POST",
        token: session.access_token,
        body: {
          numero_cama: Number(newCama),
          nombre_ocupante: newNombre.trim(),
          origen: newOrigen,
          recibio_comedor: newComedor,
          kit_entregado: newKit,
          reglamento_firmado: newReglamento,
        },
      });
      setMsg(`Cama #${newCama} asignada a ${newNombre.trim().toUpperCase()}.`);
      setNewNombre("");
      void loadVillas();
    } catch (e: any) {
      setErr(e?.message || "Error al asignar cama.");
    }
  };

  const handleCheckout = async (asignacionId: string, nombre: string) => {
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/cosecha-2027/villas/checkout/${asignacionId}`, {
        method: "POST",
        token: session.access_token,
      });
      setMsg(`Check-out registrado para ${nombre}. Cama liberada.`);
      void loadVillas();
    } catch (e: any) {
      setErr(e?.message || "No se pudo liberar la cama.");
    }
  };

  const handleSimularPrenomina = async () => {
    setErr(null);
    try {
      const res = await apiRequest<any>("/api/v1/cosecha-2027/simular-prenomina", {
        method: "POST",
        token: session.access_token,
        body: {
          cajas_semana: Number(simCajas),
          dias_asistidos: Number(simDias),
          pct_rechazo_calidad: Number(simRechazo),
          esquema_override: simEsquema,
          semana_iso: 10,
          bono_permanencia_semanal_mxn: 300,
        },
      });
      setSimRes(res);
    } catch (e: any) {
      setErr(e?.message || "Error al simular prenómina 2027.");
    }
  };

  const handleExportVip = () => {
    const rows = vipItems.map((it) => ({
      id_hist: it.id_cosechador_hist,
      nombre: it.nombre_completo,
      segmento: it.segmento_recontratacion,
      estatus: it.estatus_confirmacion,
      telefono: it.telefono || "",
      cajas_totales: it.cajas_totales,
      prom_pico: it.promedio_semanal_pico,
      alerta: it.alerta_auditoria || "",
    }));
    const headers: { key: keyof (typeof rows)[number]; label: string }[] = [
      { key: "id_hist", label: "ID Hist" },
      { key: "nombre", label: "Nombre Completo" },
      { key: "segmento", label: "Segmento" },
      { key: "estatus", label: "Estatus Confirmación" },
      { key: "telefono", label: "Teléfono" },
      { key: "cajas_totales", label: "Cajas 25-26" },
      { key: "prom_pico", label: "Prom. Pico S9-S15" },
      { key: "alerta", label: "Alerta Auditoría" },
    ];
    exportObjectsToCsv("banco_vip_cosechadores_2027.csv", headers, rows);
  };

  return (
    <div className="space-y-4">
      <SectionGuide
        title="Prospección VIP 2027, Villas (160 Camas) y Motor Antifraude"
        purpose="Gestiona los 146 cosechadores históricos (67 VIP que levantaron el 83.5% de la cosecha), controla la ocupación y punto de equilibrio (21) de las 160 camas de Villas, y valida alertas antifraude + prenómina 2027 ($393.56/día)."
        steps={[
          "Filtra en 'Banco VIP (146)' por VIP_A_ELITE y VIP_B_SOLIDO y actualiza su estatus a CONFIRMADO_ESCRITO conforme respondan.",
          "En 'Villas (160 camas)' registra check-in/check-out de foráneos y vigila el costo diluido vs. punto de equilibrio (21 ocupantes).",
          "En 'Antifraude y Prenómina 2027' audita los outliers >=45 cajas, correlación espejo y simula pagos con piso legal $2,754.92/sem.",
        ]}
      />

      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setInnerTab("vip")}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
            innerTab === "vip" ? "bg-emerald-800 text-white" : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          }`}
        >
          <Users className="w-4 h-4" />
          Banco VIP 2025-2026 ({vipKpis.total ?? 146})
        </button>
        <button
          onClick={() => setInnerTab("villas")}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
            innerTab === "villas" ? "bg-emerald-800 text-white" : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          }`}
        >
          <BedDouble className="w-4 h-4" />
          Control de Villas (160 Camas)
        </button>
        <button
          onClick={() => setInnerTab("antifraude")}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
            innerTab === "antifraude" ? "bg-emerald-800 text-white" : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          }`}
        >
          <ShieldAlert className="w-4 h-4" />
          Antifraude &amp; Simulador Prenómina 2027
        </button>
        <button
          onClick={() => setInnerTab("reglas")}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
            innerTab === "reglas" ? "bg-slate-900 text-white" : "bg-amber-50 border border-amber-300 text-amber-950 hover:bg-amber-100"
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
          Configurar Reglas (Cero Hardcoding)
        </button>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {err}
        </div>
      )}

      {innerTab === "vip" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="bg-white rounded-2xl p-3.5 border border-emerald-200 shadow-sm">
              <p className="text-[11px] font-bold text-emerald-700 uppercase">VIP A Élite</p>
              <p className="text-2xl font-black text-emerald-900">{vipKpis.vip_a_elite ?? 0}</p>
              <p className="text-[11px] text-slate-500">Prioridad #1 llamada</p>
            </div>
            <div className="bg-white rounded-2xl p-3.5 border border-sky-200 shadow-sm">
              <p className="text-[11px] font-bold text-sky-700 uppercase">VIP B Sólido</p>
              <p className="text-2xl font-black text-sky-900">{vipKpis.vip_b_solido ?? 0}</p>
              <p className="text-[11px] text-slate-500">83.5% cosecha con A+B</p>
            </div>
            <div className="bg-white rounded-2xl p-3.5 border border-slate-200 shadow-sm">
              <p className="text-[11px] font-bold text-slate-600 uppercase">Confirmados Escrito</p>
              <p className="text-2xl font-black text-slate-900">{vipKpis.confirmados_escrito ?? 0}</p>
              <p className="text-[11px] text-slate-500">Meta pico: 208–301</p>
            </div>
            <div className="bg-white rounded-2xl p-3.5 border border-slate-200 shadow-sm">
              <p className="text-[11px] font-bold text-slate-600 uppercase">Vinculados al ERP</p>
              <p className="text-2xl font-black text-slate-900">{vipKpis.vinculados_erp ?? 0}</p>
              <p className="text-[11px] text-slate-500">Match automático sin duplicar</p>
            </div>
            <div className="bg-white rounded-2xl p-3.5 border border-rose-200 shadow-sm">
              <p className="text-[11px] font-bold text-rose-700 uppercase">Alertas Auditoría</p>
              <p className="text-2xl font-black text-rose-900">{vipKpis.con_alerta_auditoria ?? 0}</p>
              <p className="text-[11px] text-slate-500">Revisar antes de reingreso</p>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Buscar por nombre o COS-001..."
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <select
                value={segFilter}
                onChange={(e) => setSegFilter(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl border border-slate-200 font-semibold"
              >
                <option value="TODOS">Todos los segmentos</option>
                <option value="VIP_A_ELITE">VIP A Élite</option>
                <option value="VIP_B_SOLIDO">VIP B Sólido</option>
                <option value="REGULAR_EVALUAR">Regular (Evaluar)</option>
                <option value="ROTACION_TEMPRANA_1_2_SEM">Rotación Temprana (1-2 sem)</option>
              </select>
              <select
                value={estFilter}
                onChange={(e) => setEstFilter(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl border border-slate-200 font-semibold"
              >
                <option value="TODOS">Todos los estatus</option>
                {ESTATUS_OPCIONES.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={soloAlertas}
                  onChange={(e) => setSoloAlertas(e.target.checked)}
                />
                Solo alertas
              </label>
              <button
                onClick={handleExportVip}
                className="px-3 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 hover:bg-slate-900"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar CSV
              </button>
              <button
                onClick={() => void loadVip()}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700"
                title="Recargar"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
              </button>
            </div>

            <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 sticky top-0 z-10 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-2 font-bold text-slate-600">ID</th>
                    <th className="py-2 px-2 font-bold text-slate-600">Nombre</th>
                    <th className="py-2 px-2 font-bold text-slate-600">Segmento</th>
                    <th className="py-2 px-2 font-bold text-slate-600 text-right">Cajas 25-26</th>
                    <th className="py-2 px-2 font-bold text-slate-600 text-right">Prom. Pico</th>
                    <th className="py-2 px-2 font-bold text-slate-600">Teléfono</th>
                    <th className="py-2 px-2 font-bold text-slate-600">Confirmación RH</th>
                    <th className="py-2 px-2 font-bold text-slate-600">Auditoría</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {vipItems.map((it) => (
                    <tr key={it.id_cosechador_hist} className="hover:bg-slate-50/80">
                      <td className="py-2 px-2 font-mono text-[11px] font-bold text-slate-500">
                        {it.id_cosechador_hist}
                      </td>
                      <td className="py-2 px-2 font-bold text-slate-800">
                        {it.nombre_completo}
                        {it.ya_activo_nomina && (
                          <span className="ml-1.5 px-1.5 py-0.5 text-[10px] rounded bg-emerald-100 text-emerald-800">
                            ACTIVO ERP
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2">
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                            SEGMENTO_BADGE[it.segmento_recontratacion] || "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {it.segmento_recontratacion}
                        </span>
                      </td>
                      <td className="py-2 px-2 text-right font-bold text-slate-800">
                        {Number(it.cajas_totales).toLocaleString("es-MX")}
                      </td>
                      <td className="py-2 px-2 text-right font-semibold text-emerald-800">
                        {Number(it.promedio_semanal_pico).toFixed(1)}/sem
                      </td>
                      <td className="py-2 px-2 font-mono text-[11px] text-slate-600">
                        {it.telefono || "—"}
                      </td>
                      <td className="py-2 px-2">
                        <select
                          value={it.estatus_confirmacion}
                          onChange={(e) => void handleChangeEstatus(it.id_cosechador_hist, e.target.value)}
                          className="px-2 py-1 text-[11px] rounded-lg border border-slate-200 bg-white font-semibold"
                        >
                          {ESTATUS_OPCIONES.map((st) => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-2">
                        {it.alerta_auditoria ? (
                          <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                            {it.alerta_auditoria}
                          </span>
                        ) : (
                          <span className="text-slate-400">OK</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {innerTab === "villas" && villaEco && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-white rounded-2xl p-3.5 border border-slate-200 shadow-sm">
              <p className="text-[11px] font-bold text-slate-600 uppercase">Ocupación Camas</p>
              <p className="text-2xl font-black text-slate-900">
                {villaEco.ocupantes_activos} / {villaEco.capacidad_camas_villas}
              </p>
              <p className="text-[11px] text-slate-500">
                Disponibles: {villaEco.camas_disponibles} · Colchones listos: {villaEco.colchones_disponibles}
              </p>
            </div>
            <div
              className={`rounded-2xl p-3.5 border shadow-sm ${
                villaEco.alerta_equilibrio === "OPERACION_RENTABLE"
                  ? "bg-emerald-50 border-emerald-300"
                  : "bg-amber-50 border-amber-300"
              }`}
            >
              <p className="text-[11px] font-bold uppercase text-slate-700">Punto Equilibrio ({villaEco.punto_equilibrio_villas} pers.)</p>
              <p className="text-sm font-black mt-1 text-slate-900">{villaEco.alerta_equilibrio}</p>
              <p className="text-[11px] text-slate-600">Fijo mensual: ${villaEco.costo_fijo_villas_mensual.toLocaleString("es-MX")}</p>
            </div>
            <div className="bg-white rounded-2xl p-3.5 border border-slate-200 shadow-sm">
              <p className="text-[11px] font-bold text-slate-600 uppercase">Costo / Ocupante</p>
              <p className="text-2xl font-black text-slate-900">
                {villaEco.costo_fijo_mensual_por_ocupante
                  ? `$${villaEco.costo_fijo_mensual_por_ocupante.toLocaleString("es-MX")}`
                  : "—"}
              </p>
              <p className="text-[11px] text-slate-500">
                Sem. + Comedor (${villaEco.costo_comida_semanal}):{" "}
                {villaEco.costo_semanal_villa_mas_comida ? `$${villaEco.costo_semanal_villa_mas_comida}` : "—"}
              </p>
            </div>
            <div className="bg-white rounded-2xl p-3.5 border border-rose-200 shadow-sm">
              <p className="text-[11px] font-bold text-rose-700 uppercase">Revisar Cama (&lt;15 cjs/día)</p>
              <p className="text-2xl font-black text-rose-900">{villaEco.ocupantes_bajo_rendimiento}</p>
              <p className="text-[11px] text-slate-500">Tras Semana 2 de estancia</p>
            </div>
          </div>

          <form onSubmit={handleAsignarCama} className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-3">
            <h3 className="text-xs font-black text-slate-800 uppercase flex items-center gap-1.5">
              <UserPlus className="w-4 h-4 text-emerald-700" />
              Check-in Nominal de Cama en Villas
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Cama Libre</label>
                <select
                  value={newCama}
                  onChange={(e) => setNewCama(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 font-semibold"
                >
                  {camasLibres.map((c) => (
                    <option key={c.id} value={c.numero_cama}>
                      Cama #{c.numero_cama} · {c.villa_cuarto} ({c.tipo_colchon})
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Nombre del Ocupante</label>
                <input
                  value={newNombre}
                  onChange={(e) => setNewNombre(e.target.value)}
                  placeholder="Ej. FEDERICO MEZA LEYVA"
                  required
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Origen</label>
                <select
                  value={newOrigen}
                  onChange={(e) => setNewOrigen(e.target.value as "FORANEO" | "LOCAL")}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 font-semibold"
                >
                  <option value="FORANEO">FORÁNEO</option>
                  <option value="LOCAL">LOCAL</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-4 text-xs font-semibold text-slate-700">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={newComedor} onChange={(e) => setNewComedor(e.target.checked)} />
                  Comedor (${villaEco.costo_comida_semanal}/sem)
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={newKit} onChange={(e) => setNewKit(e.target.checked)} />
                  Kit (colchón/cobija) entregado
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={newReglamento} onChange={(e) => setNewReglamento(e.target.checked)} />
                  Reglamento firmado
                </label>
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
              >
                Asignar Cama
              </button>
            </div>
          </form>

          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
            <h3 className="text-xs font-black text-slate-800 uppercase mb-3">
              Ocupantes Activos ({ocupantes.length})
            </h3>
            {ocupantes.length === 0 ? (
              <p className="text-xs text-slate-500">Sin ocupantes activos registrados todavía. Usa el formulario superior para asignar una cama.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-2">Cama</th>
                      <th className="py-2 px-2">Ocupante</th>
                      <th className="py-2 px-2">Ingreso</th>
                      <th className="py-2 px-2">Comedor / Kit</th>
                      <th className="py-2 px-2">Eficiencia</th>
                      <th className="py-2 px-2 text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ocupantes.map((oc) => (
                      <tr key={oc.id}>
                        <td className="py-2 px-2 font-bold">#{oc.numero_cama} ({oc.villa_cuarto})</td>
                        <td className="py-2 px-2 font-bold text-slate-800">{oc.nombre_ocupante}</td>
                        <td className="py-2 px-2">{oc.fecha_entrada} ({oc.dias_estancia}d)</td>
                        <td className="py-2 px-2">
                          {oc.recibio_comedor ? "Comedor ✓" : "Sin comedor"} · {oc.kit_entregado ? "Kit ✓" : "Sin kit"}
                        </td>
                        <td className="py-2 px-2">
                          {oc.revisar_cama_villa ? (
                            <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                              REVISAR_CAMA_VILLA
                            </span>
                          ) : (
                            <span className="text-emerald-700 font-semibold">OK</span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-right">
                          <button
                            onClick={() => void handleCheckout(oc.id, oc.nombre_ocupante)}
                            className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-bold text-[11px] hover:bg-rose-100"
                          >
                            Check-out
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {innerTab === "antifraude" && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-black text-slate-800 uppercase flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-rose-600" />
                Motor Antifraude y Descansos LFT
              </h3>
              <div className="flex gap-2">
                <button
                  onClick={() => setFuenteAud("HISTORICO_25_26")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                    fuenteAud === "HISTORICO_25_26" ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700"
                  }`}
                >
                  Histórico Real 2025-2026
                </button>
                <button
                  onClick={() => setFuenteAud("VIVO")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                    fuenteAud === "VIVO" ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700"
                  }`}
                >
                  Capturas En Vivo (Tablet)
                </button>
              </div>
            </div>

            {audReporte && (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                    <p className="text-[11px] font-bold text-rose-700 uppercase">Outliers Rojos (≥45 cjs)</p>
                    <p className="text-2xl font-black text-rose-900">{audReporte.total_outliers_rojos_45_mas}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                    <p className="text-[11px] font-bold text-amber-700 uppercase">Outliers Amarillos (40–44)</p>
                    <p className="text-2xl font-black text-amber-900">{audReporte.total_outliers_amarillos_40_44}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-purple-50 border border-purple-200">
                    <p className="text-[11px] font-bold text-purple-700 uppercase">Pares Correlación Espejo</p>
                    <p className="text-2xl font-black text-purple-900">{audReporte.total_pares_espejo}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-orange-50 border border-orange-200">
                    <p className="text-[11px] font-bold text-orange-700 uppercase">Sem-Persona 7d Sin Descanso</p>
                    <p className="text-2xl font-black text-orange-900">{audReporte.total_semanas_persona_7_dias}</p>
                  </div>
                </div>

                {audReporte.pares_espejo?.length > 0 && (
                  <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200 space-y-1.5">
                    <p className="text-xs font-black text-rose-900">Pares con Correlación Espejo Detectados (r ≥ 0.95):</p>
                    {audReporte.pares_espejo.map((par: any, idx: number) => (
                      <div key={idx} className="text-xs text-rose-900 font-semibold">
                        • {par.trabajador_a_nombre} ({par.trabajador_a_id}) ↔ {par.trabajador_b_nombre} ({par.trabajador_b_id}) —{" "}
                        <span className="font-black">r = {par.pearson_r}</span> ({par.dias_comunes} días comunes, dif. media {par.diferencia_media_cajas} cjs/día)
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-3">
            <h3 className="text-xs font-black text-slate-800 uppercase flex items-center gap-1.5">
              <Calculator className="w-4 h-4 text-emerald-700" />
              Simulador Prenómina 2027 (Piso Legal ${reglas.salario_minimo_jornalero_dia}/día = ${reglas.piso_semanal_7_dias}/sem · Candado {reglas.umbral_merma_candado_pct}%)
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 items-end">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Cajas Semana</label>
                <input type="number" value={simCajas} onChange={(e) => setSimCajas(Number(e.target.value))} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200" />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Días Asistidos</label>
                <input type="number" min={0} max={7} value={simDias} onChange={(e) => setSimDias(Number(e.target.value))} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200" />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">% Rechazo Calidad</label>
                <input type="number" step="0.1" value={simRechazo} onChange={(e) => setSimRechazo(Number(e.target.value))} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200" />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Esquema</label>
                <select value={simEsquema} onChange={(e) => setSimEsquema(e.target.value as any)} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 font-semibold">
                  <option value="RETROACTIVO">RETROACTIVO ($28 / $30)</option>
                  <option value="ESCALONADO">ESCALONADO</option>
                  <option value="PLANO">PLANO ($30)</option>
                </select>
              </div>
              <button
                onClick={() => void handleSimularPrenomina()}
                className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
              >
                Calcular
              </button>
            </div>
            {simRes && (
              <div className="grid grid-cols-2 md:grid-cols-6 gap-2 pt-2 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold text-slate-500 block">Destajo</span>
                  <span className="font-black text-slate-900">${simRes.pago_destajo_mxn.toLocaleString("es-MX")}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold text-slate-500 block">Piso Legal Prop.</span>
                  <span className="font-black text-slate-900">${simRes.piso_legal_proporcional_mxn.toLocaleString("es-MX")}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                  <span className="text-[10px] font-bold text-amber-700 block">Subsidio Piso</span>
                  <span className="font-black text-amber-900">${simRes.subsidio_piso_mxn.toLocaleString("es-MX")}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                  <span className="text-[10px] font-bold text-emerald-700 block">Bruto Semana</span>
                  <span className="font-black text-emerald-900">${simRes.salario_bruto_mxn.toLocaleString("es-MX")}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200">
                  <span className="text-[10px] font-bold text-sky-700 block">Carga Social ({reglas.carga_social_pct}%)</span>
                  <span className="font-black text-sky-900">${simRes.provision_carga_social_mxn.toLocaleString("es-MX")}</span>
                </div>
                <div className={`p-2.5 rounded-xl border ${simRes.candado_calidad_aplicado ? "bg-rose-50 border-rose-200" : "bg-slate-50 border-slate-200"}`}>
                  <span className="text-[10px] font-bold text-slate-500 block">Candado &gt;{reglas.umbral_merma_candado_pct}%</span>
                  <span className="font-black">{simRes.candado_calidad_aplicado ? `APLICADO (Sin $${reglas.tarifa_frambuesa_bono})` : "LIBRE"}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {innerTab === "reglas" && (
        <form onSubmit={handleGuardarReglas} className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-black text-slate-900">Parámetros Configurables de Temporada 2026–2027</h3>
              <p className="text-xs text-slate-500">
                Cualquier ajuste guardado aquí se aplica en tiempo real en Prenómina, Villas, Antifraude y Arándano (cero valores fijos en código).
              </p>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Save className="w-4 h-4" />
              {loading ? "Guardando..." : "Guardar Reglas"}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <p className="font-black text-emerald-900 uppercase text-[11px]">1. Prenómina y Marco Legal</p>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Esquema Destajo Frambuesa</label>
                <select
                  value={reglas.esquema_frambuesa}
                  onChange={(e) => setReglas({ ...reglas, esquema_frambuesa: e.target.value as any })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-semibold"
                >
                  <option value="RETROACTIVO">RETROACTIVO (todas a tarifa bono si ≥ umbral)</option>
                  <option value="ESCALONADO">ESCALONADO (solo excedentes a tarifa bono)</option>
                  <option value="PLANO">PLANO (tarifa fija desde caja 1)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Tarifa Base ($/caja)</label>
                  <input type="number" step="0.5" value={reglas.tarifa_frambuesa_base} onChange={(e) => setReglas({ ...reglas, tarifa_frambuesa_base: Number(e.target.value) })} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white" />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Tarifa Bono ($/caja)</label>
                  <input type="number" step="0.5" value={reglas.tarifa_frambuesa_bono} onChange={(e) => setReglas({ ...reglas, tarifa_frambuesa_bono: Number(e.target.value) })} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Umbral Cajas/Sem</label>
                  <input type="number" value={reglas.umbral_cajas_bono} onChange={(e) => setReglas({ ...reglas, umbral_cajas_bono: Number(e.target.value) })} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white" />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Candado Rechazo (%)</label>
                  <input type="number" step="0.1" value={reglas.umbral_merma_candado_pct} onChange={(e) => setReglas({ ...reglas, umbral_merma_candado_pct: Number(e.target.value) })} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Mín. Jornalero/Día ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={reglas.salario_minimo_jornalero_dia}
                    onChange={(e) => {
                      const d = Number(e.target.value);
                      setReglas({ ...reglas, salario_minimo_jornalero_dia: d, piso_semanal_7_dias: Number((d * 7).toFixed(2)) });
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Piso Semanal 7d ($)</label>
                  <input type="number" step="0.01" value={reglas.piso_semanal_7_dias} onChange={(e) => setReglas({ ...reglas, piso_semanal_7_dias: Number(e.target.value) })} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white" />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Carga Social Estimada (%)</label>
                <input type="number" step="0.01" value={reglas.carga_social_pct} onChange={(e) => setReglas({ ...reglas, carga_social_pct: Number(e.target.value) })} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white" />
              </div>
            </div>

            <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <p className="font-black text-sky-900 uppercase text-[11px]">2. Villas y Comedor</p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Capacidad Camas</label>
                  <input type="number" value={reglas.capacidad_camas_villas} onChange={(e) => setReglas({ ...reglas, capacidad_camas_villas: Number(e.target.value) })} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white" />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Punto Equilibrio (pers.)</label>
                  <input type="number" value={reglas.punto_equilibrio_villas} onChange={(e) => setReglas({ ...reglas, punto_equilibrio_villas: Number(e.target.value) })} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white" />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Costo Fijo Mensual Villas ($)</label>
                <input type="number" step="0.01" value={reglas.costo_fijo_villas_mensual} onChange={(e) => setReglas({ ...reglas, costo_fijo_villas_mensual: Number(e.target.value) })} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white" />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Comida Semanal Foráneo ($)</label>
                <input type="number" step="1" value={reglas.costo_comida_semanal} onChange={(e) => setReglas({ ...reglas, costo_comida_semanal: Number(e.target.value) })} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white" />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Mín. Cajas/Día para conservar Villa</label>
                <input type="number" step="0.5" value={reglas.rendimiento_minimo_villa_dia} onChange={(e) => setReglas({ ...reglas, rendimiento_minimo_villa_dia: Number(e.target.value) })} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white" />
              </div>
            </div>

            <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <p className="font-black text-rose-900 uppercase text-[11px]">3. Antifraude, Arándano y Venta</p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Alerta Amarilla (cjs/día)</label>
                  <input type="number" value={reglas.alerta_cajas_dia_amarilla} onChange={(e) => setReglas({ ...reglas, alerta_cajas_dia_amarilla: Number(e.target.value) })} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white" />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Alerta Roja (cjs/día)</label>
                  <input type="number" value={reglas.alerta_cajas_dia_roja} onChange={(e) => setReglas({ ...reglas, alerta_cajas_dia_roja: Number(e.target.value) })} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white" />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Factor Arándano (kg / caja)</label>
                <input type="number" step="0.01" value={reglas.factor_kg_caja_arandano} onChange={(e) => setReglas({ ...reglas, factor_kg_caja_arandano: Number(e.target.value) })} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Venta Bruta Framb. ($)</label>
                  <input type="number" step="1" value={reglas.precio_venta_bruto_frambuesa_mxn} onChange={(e) => setReglas({ ...reglas, precio_venta_bruto_frambuesa_mxn: Number(e.target.value) })} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white" />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Comisión Comerc. (%)</label>
                  <input type="number" step="0.5" value={reglas.comision_comercializadora_pct} onChange={(e) => setReglas({ ...reglas, comision_comercializadora_pct: Number(e.target.value) })} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white" />
                </div>
              </div>
            </div>
          </div>
        </form>
      )}
    </div>
  );
};
