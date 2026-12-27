import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  Download,
  Droplets,
  Layers,
  ShieldAlert,
  Sprout,
  ThermometerSun,
  TrendingUp,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import { exportObjectsToCsv } from "../utils/exportCsv";
import { CulturalesJefaturaPanel } from "./CulturalesJefaturaPanel";
import { CurvasSimuladorMoPanel } from "./CurvasSimuladorMoPanel";
import { RhPlaneacionCosechaPanel } from "./RhPlaneacionCosechaPanel";
import { SectionGuide } from "./ui/UxHelpers";

interface Props {
  session: AuthSession;
  empresaFilter: "AMBAS" | "NFA" | "BIO";
  cultivoFilter: string;
  requestedSubTab?: string;
  navNonce?: number;
}

interface ModuloConfig {
  id: string;
  empresa_clave: string;
  cultivo_codigo: string;
  cultivo_nombre: string;
  modulo_codigo: string;
  modulo_nombre: string;
  ciclo_clave: string;
  variedad_nombre: string;
  sistema_cultivo: string;
  contenedor_especificacion: string | null;
  orden_entrada_cosecha: number | null;
  tuneles: number | null;
  macetas_totales: number | null;
  slabs_totales: number | null;
  plantas_por_slab_objetivo: number | null;
  plantas_totales: number | null;
  merma_recepcion_min_pct: number | null;
  merma_recepcion_max_pct: number | null;
  merma_umbral_pct: number;
  cajas_por_tarima: number;
  tipo_tarima: string;
  contenedor_nombre: string | null;
  unidad_conteo: string | null;
  sustrato_nombre: string | null;
  sustrato_condicion: string | null;
  dimensiones_texto: string | null;
  superficie_m2: number | null;
  lineas_totales: number | null;
  largo_norte_m: number | null;
  largo_sur_m: number | null;
  espaciamiento_m: number | null;
  contenedores_linea_norte: number | null;
  contenedores_linea_sur: number | null;
  version_num: number;
}

interface FertiItem {
  id: string;
  empresa_clave: string;
  cultivo_codigo: string;
  modulo_codigo: string;
  fecha_lectura: string;
  turno: string;
  ph_entrada: number;
  ce_entrada_ms: number;
  ph_drenaje: number;
  ce_drenaje_ms: number;
  porcentaje_drenaje: number;
  alerta_ph: boolean;
  alerta_ce_drenaje: boolean;
  diagnostico_automatico: string;
}

interface PlagaItem {
  id: string;
  empresa_clave: string;
  cultivo_codigo: string;
  modulo_codigo: string;
  fecha_monitoreo: string;
  plaga_o_enfermedad: string;
  incidencia_pct: number;
  severidad: string;
  umbral_superado: boolean;
  requiere_bloqueo_phi: boolean;
  accion_recomendada: string;
}

const AGRONOMIC_GUIDES = [
  {
    cultivo: "FRAMB",
    titulo: "Frambuesa — Diamond Jubilee (NFA)",
    ph: "pH 5.6 – 6.0",
    sustrato: "Maceta 7L fibra de coco · 2 plantas/maceta · espaciamiento 55 cm",
    merma: "Merma recepción/trasplante 3.0% – 5.0% · Estiba 240 cajas/tarima CHEP",
    fenologia: "Manejo long cane (poda, desbrote y tutoreo) en Módulos 1–11 y Módulo 1.1.",
  },
  {
    cultivo: "ARAND",
    titulo: "Arándano — 100% Azra Blue (BIO)",
    ph: "pH 5.2 – 5.6",
    sustrato: "Maceta 35L fibra de coco · 66,000 plantas totales (M2.1 → M1.2 → M2.2)",
    merma: "Umbral merma 1.0% · Ventana clave exportación feb–abr",
    fenologia: "Entrada escalonada a cosecha: Módulo 2.1 → Módulo 1.2 → Módulo 2.2.",
  },
  {
    cultivo: "FRESA",
    titulo: "Fresa — 100% Victor (NFA)",
    ph: "pH 5.6 – 6.0",
    sustrato: "Canaleta elevada con slab fibra de coco · 8 a 9 plantas/slab",
    merma: "Umbral merma 5.0% · Presentaciones Media Libra (0.5 lb) y Una Libra (1.0 lb)",
    fenologia: "Módulos 21 y 22 orientados a mercado nacional directo.",
  },
];

type SubTab = "planograma" | "modulos" | "curvas_mo" | "culturales_pro" | "fertirrigacion" | "sanidad";

export function ProduccionInvernaderosView({ session, empresaFilter, cultivoFilter, requestedSubTab, navNonce }: Props) {
  const [subTab, setSubTab] = useState<SubTab>("planograma");

  useEffect(() => {
    if (
      requestedSubTab &&
      (["planograma", "modulos", "curvas_mo", "culturales_pro", "fertirrigacion", "sanidad"] as const).includes(
        requestedSubTab as SubTab
      )
    ) {
      setSubTab(requestedSubTab as SubTab);
    }
  }, [requestedSubTab, navNonce]);
  const [modulos, setModulos] = useState<ModuloConfig[]>([]);
  const [ferti, setFerti] = useState<FertiItem[]>([]);
  const [plagas, setPlagas] = useState<PlagaItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Form fertirrigación Priva
  const [fEmpresa, setFEmpresa] = useState<"NFA" | "BIO">("NFA");
  const [fCultivo, setFCultivo] = useState<"FRAMB" | "ARAND" | "FRESA">("FRAMB");
  const [fModulo, setFModulo] = useState("NFA-M1.1");
  const [fPhEnt, setFPhEnt] = useState("5.8");
  const [fCeEnt, setFCeEnt] = useState("1.6");
  const [fPhDren, setFPhDren] = useState("5.9");
  const [fCeDren, setFCeDren] = useState("2.1");
  const [fPctDren, setFPctDren] = useState("25");

  // Form monitoreo plagas
  const [pEmpresa, setPEmpresa] = useState<"NFA" | "BIO">("NFA");
  const [pCultivo, setPCultivo] = useState<"FRAMB" | "ARAND" | "FRESA">("FRAMB");
  const [pModulo, setPModulo] = useState("NFA-M1.1");
  const [pPlaga, setPPlaga] = useState("DROSOPHILA_SUZUKII");
  const [pIncidencia, setPIncidencia] = useState("3.5");
  const [pSeveridad, setPSeveridad] = useState("MEDIA");
  const [pAccion, setPAccion] = useState("Reforzar trampeo masivo y monitoreo 48h");
  const [pBloqueoPhi, setPBloqueoPhi] = useState(false);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [mRes, fRes, pRes] = await Promise.all([
        apiRequest<{ items: ModuloConfig[] }>("/api/v1/config-operativa/modulos", {
          token: session.access_token,
        }),
        apiRequest<{ items: FertiItem[] }>("/api/v1/agronomia/fertirrigacion", {
          token: session.access_token,
        }),
        apiRequest<{ items: PlagaItem[] }>("/api/v1/agronomia/monitoreo-plagas", {
          token: session.access_token,
        }),
      ]);
      setModulos(mRes.items ?? []);
      setFerti(fRes.items ?? []);
      setPlagas(pRes.items ?? []);
    } catch {
      // Silencioso en modo offline
    } finally {
      setLoading(false);
    }
  }, [session.access_token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filtered = useMemo(
    () =>
      modulos.filter((m) => {
        if (empresaFilter !== "AMBAS" && m.empresa_clave !== empresaFilter) return false;
        if (cultivoFilter && m.cultivo_codigo !== cultivoFilter) return false;
        return true;
      }),
    [modulos, empresaFilter, cultivoFilter]
  );

  const totals = useMemo(() => {
    const macetas = filtered.reduce((acc, m) => acc + (m.macetas_totales ?? 0), 0);
    const slabs = filtered.reduce((acc, m) => acc + (m.slabs_totales ?? 0), 0);
    const plantas = filtered.reduce((acc, m) => acc + (m.plantas_totales ?? 0), 0);
    const tuneles = filtered.reduce((acc, m) => acc + (m.tuneles ?? 0), 0);
    const superficieM2 = filtered.reduce((acc, m) => acc + (m.superficie_m2 ?? 0), 0);
    return { macetas, slabs, plantas, tuneles, superficieM2 };
  }, [filtered]);

  const guides = AGRONOMIC_GUIDES.filter(
    (g) => !cultivoFilter || g.cultivo === cultivoFilter
  );

  const handleSaveFerti = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<{ diagnostico_automatico: string }>(
        "/api/v1/agronomia/fertirrigacion",
        {
          method: "POST",
          token: session.access_token,
          body: {
            empresa_clave: fEmpresa,
            cultivo_codigo: fCultivo,
            modulo_codigo: fModulo,
            ph_entrada: Number(fPhEnt),
            ce_entrada_ms: Number(fCeEnt),
            ph_drenaje: Number(fPhDren),
            ce_drenaje_ms: Number(fCeDren),
            porcentaje_drenaje: Number(fPctDren),
          },
        }
      );
      setMsg(res.diagnostico_automatico);
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error guardando lectura Priva.");
    }
  };

  const handleSavePlaga = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      await apiRequest("/api/v1/agronomia/monitoreo-plagas", {
        method: "POST",
        token: session.access_token,
        body: {
          empresa_clave: pEmpresa,
          cultivo_codigo: pCultivo,
          modulo_codigo: pModulo,
          plaga_o_enfermedad: pPlaga,
          incidencia_pct: Number(pIncidencia),
          severidad: pSeveridad,
          accion_recomendada: pAccion,
          requiere_bloqueo_phi: pBloqueoPhi,
        },
      });
      setMsg("Monitoreo fitosanitario registrado con trazabilidad en auditoría.");
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error guardando monitoreo de plaga.");
    }
  };

  return (
    <div className="space-y-5">
      <SectionGuide
        title="Producción e Invernaderos"
        purpose="Control técnico de módulos, curvas de cosecha 2026–2027, labores culturales en parejas, fertirrigación Priva y sanidad PHI."
        steps={[
          "Revisa el Mapa de Módulos y sincroniza reales desde Campo/Empaque en 'Curvas y Simulador MO'.",
          "En 'Labores Culturales', el Grower genera encargos, Jefatura de Mano de Obra arma parejas y Campo captura avance.",
          "Registra lecturas Priva (pH/CE) y monitoreo de plagas; si marcas bloqueo PHI se detiene el corte en Tablet.",
        ]}
        tip="Rangos de referencia: Frambuesa/Fresa pH 5.6–6.0 · Arándano pH 5.2–5.6."
      />
      {/* Sub-navegación Producción e Invernaderos */}
      <div className="flex flex-wrap gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-sm">
        <button
          onClick={() => setSubTab("planograma")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "planograma"
              ? "bg-emerald-900 text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Layers className="w-4 h-4" />
          Planograma y Curvas del Rancho
        </button>
        <button
          onClick={() => setSubTab("modulos")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "modulos"
              ? "bg-emerald-900 text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Layers className="w-4 h-4" />
          Mapa de Módulos y Densidad
        </button>
        <button
          onClick={() => setSubTab("curvas_mo")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "curvas_mo"
              ? "bg-emerald-900 text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <TrendingUp className="w-4 h-4" />
          Curvas y Simulador MO
        </button>
        <button
          onClick={() => setSubTab("culturales_pro")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "culturales_pro"
              ? "bg-emerald-900 text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Sprout className="w-4 h-4" />
          Labores Culturales (Grower · Jefatura · Tablero)
        </button>
        <button
          onClick={() => setSubTab("fertirrigacion")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "fertirrigacion"
              ? "bg-emerald-900 text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Droplets className="w-4 h-4" />
          Fertirrigación Priva (CE / pH)
        </button>
        <button
          onClick={() => setSubTab("sanidad")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "sanidad"
              ? "bg-emerald-900 text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Bug className="w-4 h-4" />
          Sanidad Vegetal y Plagas (PHI/REI)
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
          <ShieldAlert className="w-4 h-4 shrink-0" />
          {err}
        </div>
      )}

      {subTab === "planograma" && (
        <RhPlaneacionCosechaPanel session={session} initialTab="PLANOGRAMA" />
      )}

      {subTab === "curvas_mo" && (
        <CurvasSimuladorMoPanel
          session={session}
          modulos={filtered}
          cultivoFilter={cultivoFilter}
        />
      )}

      {subTab === "culturales_pro" && (
        <CulturalesJefaturaPanel session={session} />
      )}

      {subTab === "modulos" && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">Módulos Activos en Pantalla</div>
              <div className="text-2xl font-black text-emerald-950 mt-1">{filtered.length}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {totals.tuneles} túneles · {totals.superficieM2.toLocaleString("es-MX")} m² ({(totals.superficieM2 / 10000).toFixed(2)} ha)
              </div>
            </div>
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">
                {totals.slabs > 0 && totals.macetas === 0
                  ? "Total Slabs (Fresa)"
                  : totals.slabs > 0
                  ? "Total Macetas / Slabs"
                  : "Total Macetas"}
              </div>
              <div className="text-2xl font-black text-slate-900 mt-1">
                {totals.slabs > 0 && totals.macetas === 0
                  ? `${totals.slabs.toLocaleString("es-MX")} slabs`
                  : totals.slabs > 0
                  ? `${totals.macetas.toLocaleString("es-MX")} mac. · ${totals.slabs.toLocaleString("es-MX")} slabs`
                  : totals.macetas.toLocaleString("es-MX")}
              </div>
              <div className="text-[11px] text-emerald-700 font-semibold mt-0.5">
                Calculado dinámicamente por vigencia
              </div>
            </div>
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">Población Total de Plantas</div>
              <div className="text-2xl font-black text-emerald-800 mt-1">
                {totals.plantas.toLocaleString("es-MX")}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">Ciclo activo 2026-2027</div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {guides.map((g) => (
              <div key={g.cultivo} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-extrabold text-emerald-950 flex items-center gap-1.5">
                    <Sprout className="w-4 h-4 text-emerald-700" />
                    {g.titulo}
                  </h3>
                  <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-900 text-[10px] font-bold flex items-center gap-1">
                    <Droplets className="w-3 h-3" />
                    {g.ph}
                  </span>
                </div>
                <p className="text-xs text-slate-600">{g.sustrato}</p>
                <p className="text-[11px] text-amber-800 font-semibold">{g.merma}</p>
                <p className="text-[11px] text-slate-500 flex items-start gap-1">
                  <ThermometerSun className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-700" />
                  {g.fenologia}
                </p>
              </div>
            ))}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Layers className="w-4 h-4 text-emerald-700" />
                Módulos e Invernaderos (Densidad y Secuencia de Cosecha)
              </h3>
            </div>
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-500">Cargando módulos...</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-4">
                {filtered.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/60 hover:bg-white hover:shadow-sm transition space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-900">
                        {m.empresa_clave} · {m.cultivo_nombre}
                      </span>
                      {m.orden_entrada_cosecha && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900">
                          Orden cosecha #{m.orden_entrada_cosecha}
                        </span>
                      )}
                    </div>
                    <div>
                      <div className="font-extrabold text-sm text-slate-900">{m.modulo_nombre}</div>
                      <div className="text-[11px] text-slate-500">
                        {m.variedad_nombre} · {m.contenedor_nombre || m.contenedor_especificacion || m.sistema_cultivo}
                      </div>
                      {m.sustrato_nombre && (
                        <div className="text-[10px] font-semibold text-amber-800">
                          Sustrato: {m.sustrato_nombre} ({m.sustrato_condicion})
                        </div>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 text-[11px] pt-1 border-t border-slate-200/70">
                      <div>
                        Dimensiones: <strong>{m.dimensiones_texto || "—"}</strong>
                      </div>
                      <div>
                        Superficie: <strong>{m.superficie_m2 ? `${m.superficie_m2.toLocaleString("es-MX")} m²` : "—"}</strong>
                      </div>
                      <div>
                        Túneles / Líneas: <strong>{m.tuneles ?? "—"} / {m.lineas_totales ?? "—"}</strong>
                      </div>
                      <div>Tarima: <strong>{m.cajas_por_tarima} {m.tipo_tarima}</strong></div>
                      {m.cultivo_codigo === "FRESA" || (m.slabs_totales ?? 0) > 0 ? (
                        <div>
                          {(m.unidad_conteo || "BOLI")}s:{" "}
                          <strong>{(m.slabs_totales ?? 0).toLocaleString("es-MX")}</strong>
                          {m.plantas_por_slab_objetivo ? ` (${m.plantas_por_slab_objetivo} pl)` : ""}
                        </div>
                      ) : (
                        <div>
                          {(m.unidad_conteo || "MACETA")}s:{" "}
                          <strong>{(m.macetas_totales ?? 0).toLocaleString("es-MX")}</strong>
                        </div>
                      )}
                      <div>Plantas: <strong>{(m.plantas_totales ?? 0).toLocaleString("es-MX")}</strong></div>
                      {m.espaciamiento_m && (
                        <div>Distancia: <strong>{Math.round(m.espaciamiento_m * 100)} cm</strong></div>
                      )}
                      {(m.contenedores_linea_norte || m.contenedores_linea_sur) && (
                        <div>
                          Línea N/S: <strong>{m.contenedores_linea_norte} / {m.contenedores_linea_sur}</strong>
                        </div>
                      )}
                      {(m.largo_norte_m || m.largo_sur_m) && (
                        <div className="col-span-2 text-[10px] font-bold text-indigo-800 bg-indigo-50 px-2 py-0.5 rounded-md">
                          Largo diferenciado: Norte {m.largo_norte_m} m · Sur {m.largo_sur_m} m
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {subTab === "fertirrigacion" && (
        <div className="space-y-4">
          <form onSubmit={handleSaveFerti} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Droplets className="w-4 h-4 text-sky-600" />
              Registrar Lectura Diaria de Fertirrigación (Priva)
            </h3>
            <p className="text-xs text-slate-500">
              Alerta automática si pH sale de 5.2–5.6 (Arándano) o 5.6–6.0 (Frambuesa/Fresa), o si delta CE drenaje supera +0.8 mS/cm.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Empresa</label>
                <select value={fEmpresa} onChange={(e) => setFEmpresa(e.target.value as "NFA" | "BIO")} className="w-full rounded-xl border border-slate-300 px-2.5 py-2 bg-white">
                  <option value="NFA">NFA</option>
                  <option value="BIO">BIO</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Cultivo</label>
                <select value={fCultivo} onChange={(e) => setFCultivo(e.target.value as "FRAMB" | "ARAND" | "FRESA")} className="w-full rounded-xl border border-slate-300 px-2.5 py-2 bg-white">
                  <option value="FRAMB">Frambuesa</option>
                  <option value="ARAND">Arándano</option>
                  <option value="FRESA">Fresa</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Módulo</label>
                <input value={fModulo} onChange={(e) => setFModulo(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">% Drenaje</label>
                <input type="number" step="0.1" value={fPctDren} onChange={(e) => setFPctDren(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">pH Entrada</label>
                <input type="number" step="0.1" value={fPhEnt} onChange={(e) => setFPhEnt(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">CE Entrada (mS/cm)</label>
                <input type="number" step="0.1" value={fCeEnt} onChange={(e) => setFCeEnt(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">pH Drenaje</label>
                <input type="number" step="0.1" value={fPhDren} onChange={(e) => setFPhDren(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">CE Drenaje (mS/cm)</label>
                <input type="number" step="0.1" value={fCeDren} onChange={(e) => setFCeDren(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2" />
              </div>
            </div>
            <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-bold">
              Guardar Lectura y Evaluar Alertas
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3 bg-slate-50 border-b text-xs font-bold text-slate-700 flex items-center justify-between">
              <span>Bitácora Reciente ({ferti.length})</span>
              <button
                onClick={() =>
                  exportObjectsToCsv(
                    "Fertirrigacion_Priva_NFA_BIO.csv",
                    [
                      { key: "fecha_lectura", label: "Fecha" },
                      { key: "empresa_clave", label: "Empresa" },
                      { key: "cultivo_codigo", label: "Cultivo" },
                      { key: "modulo_codigo", label: "Módulo" },
                      { key: "ph_entrada", label: "pH Entrada" },
                      { key: "ce_entrada_ms", label: "CE Entrada" },
                      { key: "ph_drenaje", label: "pH Drenaje" },
                      { key: "ce_drenaje_ms", label: "CE Drenaje" },
                      { key: "porcentaje_drenaje", label: "% Drenaje" },
                      { key: "diagnostico_automatico", label: "Diagnóstico" },
                    ],
                    ferti as unknown as Record<string, unknown>[]
                  )
                }
                className="px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" /> Exportar CSV
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {ferti.map((f) => (
                <div key={f.id} className="p-3.5 flex flex-wrap justify-between gap-2 text-xs">
                  <div>
                    <div className="font-bold text-slate-900">
                      {f.modulo_codigo} ({f.empresa_clave} · {f.cultivo_codigo}) — {f.fecha_lectura}
                    </div>
                    <div className="text-slate-600">
                      pH {f.ph_entrada} → {f.ph_drenaje} | CE {f.ce_entrada_ms} → {f.ce_drenaje_ms} mS/cm | Drenaje {f.porcentaje_drenaje}%
                    </div>
                    <div className={`text-[11px] font-semibold mt-0.5 ${f.alerta_ph || f.alerta_ce_drenaje ? "text-rose-700" : "text-emerald-700"}`}>
                      {f.diagnostico_automatico}
                    </div>
                  </div>
                  {(f.alerta_ph || f.alerta_ce_drenaje) && (
                    <span className="self-start px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 text-[10px] font-extrabold flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" /> ALERTA
                    </span>
                  )}
                </div>
              ))}
              {ferti.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500">Sin lecturas registradas todavía.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === "sanidad" && (
        <div className="space-y-4">
          <form onSubmit={handleSavePlaga} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Bug className="w-4 h-4 text-rose-600" />
              Registrar Monitoreo Fitosanitario y Bloqueo PHI/REI
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Empresa</label>
                <select value={pEmpresa} onChange={(e) => setPEmpresa(e.target.value as "NFA" | "BIO")} className="w-full rounded-xl border border-slate-300 px-2.5 py-2 bg-white">
                  <option value="NFA">NFA</option>
                  <option value="BIO">BIO</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Cultivo</label>
                <select value={pCultivo} onChange={(e) => setPCultivo(e.target.value as "FRAMB" | "ARAND" | "FRESA")} className="w-full rounded-xl border border-slate-300 px-2.5 py-2 bg-white">
                  <option value="FRAMB">Frambuesa</option>
                  <option value="ARAND">Arándano</option>
                  <option value="FRESA">Fresa</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Módulo</label>
                <input value={pModulo} onChange={(e) => setPModulo(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Plaga / Enfermedad</label>
                <select value={pPlaga} onChange={(e) => setPPlaga(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2 bg-white">
                  <option value="DROSOPHILA_SUZUKII">Drosophila suzukii</option>
                  <option value="ARANA_ROJA">Araña roja</option>
                  <option value="TRIPS">Trips</option>
                  <option value="BOTRYTIS">Botrytis</option>
                  <option value="ROYA">Roya</option>
                  <option value="PULGON">Pulgón</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Incidencia (%)</label>
                <input type="number" step="0.1" value={pIncidencia} onChange={(e) => setPIncidencia(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Severidad</label>
                <select value={pSeveridad} onChange={(e) => setPSeveridad(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2 bg-white">
                  <option value="BAJA">BAJA</option>
                  <option value="MEDIA">MEDIA</option>
                  <option value="ALTA">ALTA</option>
                  <option value="CRITICA">CRÍTICA</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Acción recomendada</label>
                <input value={pAccion} onChange={(e) => setPAccion(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2" />
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-rose-800 cursor-pointer">
              <input type="checkbox" checked={pBloqueoPhi} onChange={(e) => setPBloqueoPhi(e.target.checked)} />
              Requiere bloqueo fitosanitario inmediato (PHI/REI)
            </label>
            <div>
              <button type="submit" className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold">
                Registrar Monitoreo
              </button>
            </div>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3 bg-slate-50 border-b text-xs font-bold text-slate-700">
              Reportes Fitosanitarios ({plagas.length})
            </div>
            <div className="divide-y divide-slate-100">
              {plagas.map((p) => (
                <div key={p.id} className="p-3.5 flex flex-wrap justify-between gap-2 text-xs">
                  <div>
                    <div className="font-bold text-slate-900">
                      {p.plaga_o_enfermedad} — {p.modulo_codigo} ({p.fecha_monitoreo})
                    </div>
                    <div className="text-slate-600">
                      Incidencia: <strong>{p.incidencia_pct}%</strong> · Severidad: <strong>{p.severidad}</strong> · {p.accion_recomendada}
                    </div>
                  </div>
                  {p.umbral_superado && (
                    <span className="self-start px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 text-[10px] font-extrabold">
                      {p.requiere_bloqueo_phi ? "BLOQUEO PHI" : "UMBRAL SUPERADO"}
                    </span>
                  )}
                </div>
              ))}
              {plagas.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500">Sin monitoreos registrados todavía.</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
