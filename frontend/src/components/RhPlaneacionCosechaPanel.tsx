import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CheckCircle2,
  Edit3,
  Grid,
  Layers,
  Package,
  Plus,
  RefreshCw,
  Save,
  Settings,
  Sprout,
  Upload,
  UserPlus,
  Users,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import { RanchoPlanoPoligonosMap } from "./RanchoPlanoPoligonosMap";
import { SectionGuide } from "./ui/UxHelpers";

interface Props {
  session: AuthSession;
  onGoToRequisiciones?: () => void;
  initialTab?: string;
}

interface CultivoMeta {
  cultivo_clave: string;
  cultivo_nombre: string;
  color_hex: string;
  unidad_cosecha: string;
}

interface CropConfig extends CultivoMeta {
  id: string;
  ciclo_clave: string;
  cajas_sem_cosechador_arranque: number;
  cajas_sem_cosechador_pico: number;
  semana_inicio_pico: number;
  semana_fin_pico: number;
  cajas_sem_pesador: number;
  cosechadores_por_supervisora: number;
  supervisoras_minimo: number;
  staff_base: number;
  encargada_mano_obra: number;
  aux_mano_obra_umbral_personas: number;
  semanas_anticipacion_contratacion: number;
  pct_foraneo_objetivo: number;
  notas_puestos_json: Record<
    string,
    { momento: string; caracteristicas: string; local: boolean; foraneo: boolean }
  >;
}

interface PlanogramaBloque {
  id: string;
  rancho_clave: string;
  ciclo_clave: string;
  modulo_etiqueta: string;
  tipo_estructura: "INVERNADERO" | "MACROTUNEL" | "MALLA_SOMBRA" | "CAMPO_ABIERTO";
  cultivo_clave: string;
  cultivo_nombre: string;
  color_hex: string;
  unidad_cosecha: string;
  variedad: string | null;
  superficie_ha: number;
  plantas_totales: number;
  tuneles: number;
  estatus: "ACTIVO" | "PREPARACION" | "DESCANSO";
  orden_visual: number;
  notas: string | null;
  total_cajas: number;
  semanas_activas: number;
  pico_cajas_bloque: number;
  pico_semana_bloque: number | null;
  mini_curva: Array<{ semana_num: number; cajas: number }>;
  cajas_por_planta: number;
  densidad_plantas_ha: number;
  poligono_json?: number[][] | null;
}

interface SemanaCalc {
  semana_num: number;
  orden_semana: number;
  es_pico: boolean;
  cajas: number;
  cosechadores: number;
  pesadores: number;
  supervisoras: number;
  staff: number;
  encargada: number;
  aux: number;
  total_personal: number;
  foraneos_estimados: number;
  locales_estimados: number;
  tiene_override: boolean;
  nota_override: string | null;
}

interface CropBlock {
  config: CropConfig;
  semanas_ordenadas: number[];
  modulos: Array<{
    modulo_etiqueta: string;
    cajas_por_semana: Record<string, number>;
    total_cajas: number;
  }>;
  semanas: SemanaCalc[];
  totales: {
    cajas_totales: number;
    pico_cajas: number;
    pico_semana: number | null;
    pico_personal: number;
    pico_cosechadores: number;
    stock_empaque_cajas: number;
    cobertura_pico_semanas: number;
  };
}

interface ConsolidadoRow {
  semana_num: number;
  orden_semana: number;
  cajas_por_cultivo: Record<string, number>;
  personal_por_cultivo: Record<string, number>;
  cajas_total: number;
  personal_total: number;
  foraneos_total: number;
  locales_total: number;
  villas_capacidad: number;
  villas_estado: "OK" | "ALERTA" | "EXCEDIDO";
  personal_activo_actual: number;
  deficit_superavit: number;
}

interface TableroData {
  ciclo_clave: string;
  rancho: {
    rancho_clave: string;
    rancho_nombre: string;
    ciclo_clave: string;
    villas_capacidad_max: number;
    plano_imagen_url?: string | null;
    notas: string | null;
  };
  cultivos: CultivoMeta[];
  planograma: PlanogramaBloque[];
  resumen_rancho: {
    personal_activo_actual: number;
    pico_rancho_personal: number;
    pico_rancho_semana: number | null;
    pico_rancho_cajas: number;
    villas_capacidad_max: number;
    semanas_villas_excedidas: number;
    total_plantas_rancho: number;
    total_hectareas_rancho: number;
  };
  por_cultivo: Record<string, CropBlock>;
  consolidado: ConsolidadoRow[];
  alertas_contratacion: Array<{
    cultivo_clave: string;
    cultivo_nombre: string;
    semana_objetivo: number;
    semana_iniciar_contratacion: number;
    personas_adicionales: number;
    total_semana_objetivo: number;
    mensaje: string;
  }>;
}

const ESTRUCTURA_LABEL: Record<string, string> = {
  INVERNADERO: "Invernaderos",
  MACROTUNEL: "Macrotúneles",
  MALLA_SOMBRA: "Malla Sombra",
  CAMPO_ABIERTO: "Campo Abierto",
};

function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, "es", { numeric: true, sensitivity: "base" });
}

export function RhPlaneacionCosechaPanel({
  session,
  onGoToRequisiciones,
  initialTab = "PLANOGRAMA",
}: Props) {
  const [tab, setTab] = useState<string>(initialTab);
  const [data, setData] = useState<TableroData | null>(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Planograma forms: Nuevo Bloque, Nuevo Cultivo, Config Rancho/Villas + modo visual
  const [planoModo, setPlanoModo] = useState<"MAPA" | "COSECHA" | "PLANTAS">("MAPA");
  const [showNewBloque, setShowNewBloque] = useState(false);
  const [blMod, setBlMod] = useState("");
  const [blEst, setBlEst] = useState<"INVERNADERO" | "MACROTUNEL" | "MALLA_SOMBRA" | "CAMPO_ABIERTO">("MACROTUNEL");
  const [blCult, setBlCult] = useState("ARAND");
  const [blVar, setBlVar] = useState("");
  const [blHa, setBlHa] = useState(1.0);
  const [blPlantas, setBlPlantas] = useState(14000);
  const [blTuneles, setBlTuneles] = useState(10);

  const [showNewCultivo, setShowNewCultivo] = useState(false);
  const [ncClave, setNcClave] = useState("");
  const [ncNombre, setNcNombre] = useState("");
  const [ncColor, setNcColor] = useState("#ea580c");
  const [ncUnidad, setNcUnidad] = useState("Cajas");

  const [showRanchoCfg, setShowRanchoCfg] = useState(false);
  const [rcNombre, setRcNombre] = useState("");
  const [rcVillas, setRcVillas] = useState(160);

  // Crop config editor
  const [showConfig, setShowConfig] = useState(false);
  const [cfgForm, setCfgForm] = useState<CropConfig | null>(null);

  // Add/Edit cell form + inline matrix editing
  const [showCeldaForm, setShowCeldaForm] = useState(false);
  const [celdaMod, setCeldaMod] = useState("Módulo 1");
  const [celdaSem, setCeldaSem] = useState(10);
  const [celdaCajas, setCeldaCajas] = useState(500);
  const [editingCell, setEditingCell] = useState<{ mod: string; sem: number; val: string } | null>(null);

  // Flexible Excel import: TODOS vs MODULO
  const [importModo, setImportModo] = useState<"TODOS" | "MODULO">("TODOS");
  const [importModDestino, setImportModDestino] = useState("");
  const [uploadingExcel, setUploadingExcel] = useState(false);

  // Override week inline
  const [editOvSem, setEditOvSem] = useState<SemanaCalc | null>(null);
  const [ovCos, setOvCos] = useState("");
  const [ovPes, setOvPes] = useState("");
  const [ovSup, setOvSup] = useState("");
  const [ovStaff, setOvStaff] = useState("");
  const [ovNota, setOvNota] = useState("");

  // Generar F01
  const [f01Empresa, setF01Empresa] = useState<"NFA" | "BIO">("NFA");
  const [f01Circuito, setF01Circuito] = useState<"IMSS_MERQRY" | "ESPECIAL_CONTABILIDAD">("IMSS_MERQRY");

  const loadTablero = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await apiRequest<TableroData>(
        "/api/v1/rh/planeacion-cosecha/tablero?ciclo_clave=2026-2027",
        { token: session.access_token }
      );
      setData(res);
      setRcNombre(res.rancho.rancho_nombre);
      setRcVillas(res.rancho.villas_capacidad_max);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "No se pudo cargar el planograma de cosecha.");
    } finally {
      setLoading(false);
    }
  }, [session.access_token]);

  useEffect(() => {
    void loadTablero();
  }, [loadTablero]);

  const activeCrop: CropBlock | null =
    data && tab !== "CONSOLIDADO" && tab !== "PLANOGRAMA"
      ? data.por_cultivo[tab] ?? null
      : null;

  useEffect(() => {
    if (activeCrop) {
      setCfgForm({ ...activeCrop.config });
      if (activeCrop.modulos.length > 0 && !importModDestino) {
        setImportModDestino(activeCrop.modulos[0].modulo_etiqueta);
      }
    } else {
      setCfgForm(null);
    }
    setShowConfig(false);
    setShowCeldaForm(false);
    setEditOvSem(null);
    setEditingCell(null);
  }, [tab, data]);

  const handleCreateCultivo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ncClave.trim() || !ncNombre.trim()) return;
    setErr(null);
    setMsg(null);
    try {
      const created = await apiRequest<CultivoMeta>("/api/v1/rh/planeacion-cosecha/cultivos", {
        method: "POST",
        token: session.access_token,
        body: {
          ciclo_clave: "2026-2027",
          cultivo_clave: ncClave.trim().toUpperCase(),
          cultivo_nombre: ncNombre.trim(),
          color_hex: ncColor,
          unidad_cosecha: ncUnidad,
        },
      });
      setMsg(`Cultivo "${created.cultivo_nombre}" agregado al catálogo y listo para asignar al Planograma.`);
      setShowNewCultivo(false);
      setNcClave("");
      setNcNombre("");
      setBlCult(created.cultivo_clave);
      await loadTablero();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error creando cultivo.");
    }
  };

  const handleSaveBloque = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blMod.trim()) return;
    setErr(null);
    setMsg(null);
    try {
      await apiRequest("/api/v1/rh/planeacion-cosecha/planograma/bloque", {
        method: "POST",
        token: session.access_token,
        body: {
          rancho_clave: "RANCHO_PRINCIPAL",
          ciclo_clave: "2026-2027",
          modulo_etiqueta: blMod.trim(),
          tipo_estructura: blEst,
          cultivo_clave: blCult,
          variedad: blVar.trim() || null,
          superficie_ha: Number(blHa),
          plantas_totales: Number(blPlantas),
          tuneles: Number(blTuneles),
          estatus: "ACTIVO",
        },
      });
      setMsg(`Bloque "${blMod.trim()}" (${ESTRUCTURA_LABEL[blEst]}) guardado en el Planograma.`);
      setShowNewBloque(false);
      setBlMod("");
      setBlVar("");
      await loadTablero();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error guardando bloque en planograma.");
    }
  };

  const handleSaveRanchoCfg = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      await apiRequest("/api/v1/rh/planeacion-cosecha/rancho-config", {
        method: "PUT",
        token: session.access_token,
        body: {
          rancho_clave: "RANCHO_PRINCIPAL",
          ciclo_clave: "2026-2027",
          rancho_nombre: rcNombre.trim(),
          villas_capacidad_max: Number(rcVillas),
        },
      });
      setMsg(`Configuración del rancho actualizada (Villas: ${rcVillas} camas).`);
      setShowRanchoCfg(false);
      await loadTablero();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error actualizando configuración del rancho.");
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfgForm || !activeCrop) return;
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/rh/planeacion-cosecha/config/${cfgForm.cultivo_clave}`, {
        method: "PUT",
        token: session.access_token,
        body: {
          ciclo_clave: "2026-2027",
          cajas_sem_cosechador_arranque: Number(cfgForm.cajas_sem_cosechador_arranque),
          cajas_sem_cosechador_pico: Number(cfgForm.cajas_sem_cosechador_pico),
          semana_inicio_pico: Number(cfgForm.semana_inicio_pico),
          semana_fin_pico: Number(cfgForm.semana_fin_pico),
          cajas_sem_pesador: Number(cfgForm.cajas_sem_pesador),
          cosechadores_por_supervisora: Number(cfgForm.cosechadores_por_supervisora),
          supervisoras_minimo: Number(cfgForm.supervisoras_minimo),
          staff_base: Number(cfgForm.staff_base),
          encargada_mano_obra: Number(cfgForm.encargada_mano_obra),
          aux_mano_obra_umbral_personas: Number(cfgForm.aux_mano_obra_umbral_personas),
          semanas_anticipacion_contratacion: Number(cfgForm.semanas_anticipacion_contratacion),
          pct_foraneo_objetivo: Number(cfgForm.pct_foraneo_objetivo),
        },
      });
      setMsg(`Reglas de ${cfgForm.cultivo_nombre} actualizadas y recalculadas en cascada.`);
      setShowConfig(false);
      await loadTablero();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error guardando reglas del cultivo.");
    }
  };

  const persistCelda = async (cultivo: string, mod: string, sem: number, cajas: number) => {
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/rh/planeacion-cosecha/curva/${cultivo}/celda`, {
        method: "POST",
        token: session.access_token,
        body: {
          ciclo_clave: "2026-2027",
          modulo_etiqueta: mod,
          semana_num: sem,
          cajas_proyectadas: cajas,
        },
      });
      setMsg(`Curva actualizada en cascada: ${mod} · Semana ${sem} = ${cajas}.`);
      setEditingCell(null);
      await loadTablero();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error guardando celda de curva.");
    }
  };

  const handleSaveCeldaForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCrop || !celdaMod.trim()) return;
    await persistCelda(activeCrop.config.cultivo_clave, celdaMod.trim(), Number(celdaSem), Number(celdaCajas));
  };

  const handleUploadExcel = async (file: File) => {
    if (!activeCrop) return;
    if (importModo === "MODULO" && !importModDestino.trim()) {
      setErr("Escribe el nombre del módulo que quieres actualizar antes de subir el Excel.");
      return;
    }
    setUploadingExcel(true);
    setErr(null);
    setMsg(null);
    try {
      const form = new FormData();
      form.append("archivo", file);
      const qs = new URLSearchParams({
        ciclo_clave: "2026-2027",
        modo: importModo,
      });
      if (importModo === "MODULO") qs.set("modulo_destino", importModDestino.trim());
      const resp = await fetch(
        `/api/v1/rh/planeacion-cosecha/curva/${activeCrop.config.cultivo_clave}/importar-excel?${qs.toString()}`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${session.access_token}` },
          body: form,
        }
      );
      const body = await resp.json();
      if (!resp.ok) throw new Error(body.detail || "No se pudo importar el Excel.");
      setMsg(
        `Excel importado (${importModo === "MODULO" ? `solo ${importModDestino}` : "todos los módulos"}): ${body.celdas_importadas} celdas actualizadas en cascada.`
      );
      await loadTablero();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error importando Excel.");
    } finally {
      setUploadingExcel(false);
    }
  };

  const handleOpenOverride = (sem: SemanaCalc) => {
    setEditOvSem(sem);
    setOvCos(String(sem.cosechadores));
    setOvPes(String(sem.pesadores));
    setOvSup(String(sem.supervisoras));
    setOvStaff(String(sem.staff));
    setOvNota(sem.nota_override || "");
  };

  const handleSaveOverride = async (clear: boolean) => {
    if (!editOvSem || !activeCrop) return;
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(
        `/api/v1/rh/planeacion-cosecha/override/${activeCrop.config.cultivo_clave}/${editOvSem.semana_num}`,
        {
          method: "PUT",
          token: session.access_token,
          body: clear
            ? { ciclo_clave: "2026-2027" }
            : {
                ciclo_clave: "2026-2027",
                cosechadores_override: ovCos !== "" ? Number(ovCos) : null,
                pesadores_override: ovPes !== "" ? Number(ovPes) : null,
                supervisoras_override: ovSup !== "" ? Number(ovSup) : null,
                staff_override: ovStaff !== "" ? Number(ovStaff) : null,
                nota: ovNota.trim() || "Ajuste manual por semana",
              },
        }
      );
      setMsg(
        clear
          ? `Semana ${editOvSem.semana_num} restaurada a cálculo automático.`
          : `Ajuste manual guardado en Semana ${editOvSem.semana_num}.`
      );
      setEditOvSem(null);
      await loadTablero();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error guardando ajuste manual.");
    }
  };

  const handleGenerarF01 = async (cultivo: string, semana: number) => {
    setErr(null);
    setMsg(null);
    try {
      const res = await apiRequest<{ total: number }>(
        "/api/v1/rh/planeacion-cosecha/generar-requisiciones",
        {
          method: "POST",
          token: session.access_token,
          body: {
            ciclo_clave: "2026-2027",
            cultivo_clave: cultivo,
            semana_objetivo: semana,
            empresa_clave: f01Empresa,
            circuito_pago: f01Circuito,
          },
        }
      );
      setMsg(
        `Se crearon ${res.total} Solicitudes de Vacantes (F01) para Semana ${semana} (${f01Empresa} · ${
          f01Circuito === "ESPECIAL_CONTABILIDAD" ? "Efectivo Especial" : "Nómina IMSS"
        }).`
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error generando solicitudes F01.");
    }
  };

  const estructurasPresentes = data
    ? (["INVERNADERO", "MACROTUNEL", "MALLA_SOMBRA", "CAMPO_ABIERTO"] as const).filter((est) =>
        data.planograma.some((b) => b.tipo_estructura === est)
      )
    : [];

  return (
    <div className="space-y-4">
      <SectionGuide
        title="Planograma Visual del Rancho y Planeación en Cascada (Multi-Cultivo)"
        purpose="Define visualmente qué cultivo y estructura hay en cada módulo (Invernaderos, Macrotúneles, Malla Sombra o Campo Abierto), edita sus curvas módulo por módulo sin depender de Excel y recalcula automáticamente Personal, Villas, Vacantes (F01) y Empaque."
        steps={[
          "En 'Planograma Visual' da de alta módulos, macrotúneles o nuevos cultivos (ej. Tomate, Zarzamora) y ajusta la capacidad de Villas del rancho.",
          "Haz clic en cualquier bloque del mapa o entra a su cultivo para editar celdas directo en la Matriz Módulo × Semana o subir Excel (todos los módulos o solo 1).",
          "En 'Consolidado del Rancho' revisa el cruce total contra Villas y usa 'Pedir vacantes (F01)' con anticipación.",
        ]}
      />

      {/* Resumen Consolidado del Rancho */}
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl p-3.5 border border-slate-200 shadow-sm">
            <div className="text-[11px] font-bold text-slate-500">
              Pico Total ({data.rancho.rancho_nombre})
            </div>
            <div className="text-2xl font-black text-slate-900">
              {data.resumen_rancho.pico_rancho_personal.toLocaleString("es-MX")} personas
            </div>
            <div className="text-[11px] text-emerald-700 font-semibold">
              Semana pico: {data.resumen_rancho.pico_rancho_semana ?? "—"} ·{" "}
              {data.resumen_rancho.pico_rancho_cajas.toLocaleString("es-MX")} uds/sem
            </div>
          </div>
          <div className="bg-white rounded-2xl p-3.5 border border-slate-200 shadow-sm">
            <div className="text-[11px] font-bold text-slate-500">Personal Activo Hoy vs Pico</div>
            <div className="text-2xl font-black text-slate-900">
              {data.resumen_rancho.personal_activo_actual.toLocaleString("es-MX")} activos
            </div>
            <div
              className={`text-[11px] font-bold ${
                data.resumen_rancho.personal_activo_actual >= data.resumen_rancho.pico_rancho_personal
                  ? "text-emerald-700"
                  : "text-amber-700"
              }`}
            >
              {data.resumen_rancho.personal_activo_actual >= data.resumen_rancho.pico_rancho_personal
                ? "Cobertura suficiente para el pico"
                : `Faltan ${(
                    data.resumen_rancho.pico_rancho_personal - data.resumen_rancho.personal_activo_actual
                  ).toLocaleString("es-MX")} personas para el pico`}
            </div>
          </div>
          <div
            className={`rounded-2xl p-3.5 border shadow-sm ${
              data.resumen_rancho.semanas_villas_excedidas > 0
                ? "bg-rose-50 border-rose-300"
                : "bg-emerald-50 border-emerald-300"
            }`}
          >
            <div className="text-[11px] font-bold text-slate-700">Capacidad de Villas (Configurable)</div>
            <div className="text-2xl font-black text-slate-900">
              {data.resumen_rancho.villas_capacidad_max} camas
            </div>
            <div className="text-[11px] font-bold">
              {data.resumen_rancho.semanas_villas_excedidas > 0 ? (
                <span className="text-rose-800">
                  ⚠ {data.resumen_rancho.semanas_villas_excedidas} sem. rebasan tope (subir % Local)
                </span>
              ) : (
                <span className="text-emerald-800">
                  ✓ Ninguna semana rebasa {data.resumen_rancho.villas_capacidad_max} camas
                </span>
              )}
            </div>
          </div>
          <div className="bg-white rounded-2xl p-3.5 border border-slate-200 shadow-sm">
            <div className="text-[11px] font-bold text-slate-500">Plantas y Bloques del Rancho</div>
            <div className="text-2xl font-black text-slate-900">
              {(data.resumen_rancho.total_plantas_rancho ?? 0).toLocaleString("es-MX")} plantas
            </div>
            <div className="text-[11px] text-slate-500">
              {data.planograma.length} bloques · {data.resumen_rancho.total_hectareas_rancho ?? 0} ha · {data.cultivos.length} cultivos
            </div>
          </div>
        </div>
      )}

      {/* Barra de pestañas dinámicas */}
      <div className="bg-white rounded-2xl p-2 border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setTab("PLANOGRAMA")}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition ${
              tab === "PLANOGRAMA"
                ? "bg-emerald-800 text-white shadow-sm"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
            Planograma Visual
          </button>
          <button
            type="button"
            onClick={() => setTab("CONSOLIDADO")}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition ${
              tab === "CONSOLIDADO"
                ? "bg-emerald-800 text-white shadow-sm"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Consolidado del Rancho
          </button>
          {(data?.cultivos ?? []).map((c) => (
            <button
              key={c.cultivo_clave}
              type="button"
              onClick={() => setTab(c.cultivo_clave)}
              className={`px-3 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition ${
                tab === c.cultivo_clave
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: c.color_hex }}
              />
              {c.cultivo_nombre}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {onGoToRequisiciones && (
            <button
              type="button"
              onClick={onGoToRequisiciones}
              className="px-3 py-1.5 rounded-xl bg-sky-50 border border-sky-300 text-sky-900 text-xs font-bold"
            >
              Ver Solicitudes de Vacantes (F01)
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadTablero()}
            disabled={loading}
            className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Actualizar
          </button>
        </div>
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

      {/* ================================================================== */}
      {/* TAB 1: PLANOGRAMA VISUAL DEL RANCHO                                */}
      {/* ================================================================== */}
      {tab === "PLANOGRAMA" && data && (
        <div className="space-y-4">
          {/* Acciones del Planograma + Selector Visual Cosecha vs Plantas */}
          <div className="bg-white rounded-2xl p-3 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
                <button
                  type="button"
                  onClick={() => setPlanoModo("MAPA")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition ${
                    planoModo === "MAPA"
                      ? "bg-emerald-800 text-white shadow-xs"
                      : "text-slate-700 hover:bg-white"
                  }`}
                >
                  Plano con Polígonos
                </button>
                <button
                  type="button"
                  onClick={() => setPlanoModo("COSECHA")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition ${
                    planoModo === "COSECHA"
                      ? "bg-emerald-800 text-white shadow-xs"
                      : "text-slate-700 hover:bg-white"
                  }`}
                >
                  Tarjetas Cosecha
                </button>
                <button
                  type="button"
                  onClick={() => setPlanoModo("PLANTAS")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition ${
                    planoModo === "PLANTAS"
                      ? "bg-emerald-800 text-white shadow-xs"
                      : "text-slate-700 hover:bg-white"
                  }`}
                >
                  Tarjetas Plantas
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowNewBloque((v) => !v);
                  setShowNewCultivo(false);
                  setShowRanchoCfg(false);
                }}
                className="px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                + Nuevo Módulo / Macrotúnel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowNewCultivo((v) => !v);
                  setShowNewBloque(false);
                  setShowRanchoCfg(false);
                }}
                className="px-3 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-extrabold inline-flex items-center gap-1.5"
              >
                <Sprout className="w-4 h-4" />
                + Nuevo Cultivo (Tomate, Zarza...)
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowRanchoCfg((v) => !v);
                  setShowNewBloque(false);
                  setShowNewCultivo(false);
                }}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold inline-flex items-center gap-1.5"
              >
                <Building2 className="w-4 h-4" />
                Rancho y Villas
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {data.cultivos.map((c) => (
                <span
                  key={c.cultivo_clave}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 font-bold text-slate-700"
                >
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.color_hex }} />
                  {c.cultivo_nombre}
                </span>
              ))}
            </div>
          </div>

          {/* Form: Nuevo / Editar Bloque / Macrotunel */}
          {showNewBloque && (
            <form
              onSubmit={handleSaveBloque}
              className="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-4 space-y-3 text-xs"
            >
              <h4 className="font-black text-emerald-950">
                Agregar o Editar Bloque en el Planograma ({data.ciclo_clave})
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2">
                <input
                  required
                  value={blMod}
                  onChange={(e) => setBlMod(e.target.value)}
                  placeholder="Nombre (ej. Macrotúnel 1) *"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold"
                />
                <select
                  value={blEst}
                  onChange={(e) =>
                    setBlEst(
                      e.target.value as "INVERNADERO" | "MACROTUNEL" | "MALLA_SOMBRA" | "CAMPO_ABIERTO"
                    )
                  }
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-bold"
                >
                  <option value="INVERNADERO">Invernadero</option>
                  <option value="MACROTUNEL">Macrotúnel</option>
                  <option value="MALLA_SOMBRA">Malla Sombra</option>
                  <option value="CAMPO_ABIERTO">Campo Abierto</option>
                </select>
                <select
                  value={blCult}
                  onChange={(e) => setBlCult(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-bold"
                >
                  {data.cultivos.map((c) => (
                    <option key={c.cultivo_clave} value={c.cultivo_clave}>
                      {c.cultivo_nombre}
                    </option>
                  ))}
                </select>
                <input
                  value={blVar}
                  onChange={(e) => setBlVar(e.target.value)}
                  placeholder="Variedad (ej. Azra Blue)"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2"
                />
                <input
                  type="number"
                  min={0}
                  value={blPlantas}
                  onChange={(e) => setBlPlantas(Number(e.target.value))}
                  placeholder="Plantas totales"
                  title="Plantas totales en este bloque"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold"
                />
                <input
                  type="number"
                  min={0}
                  value={blTuneles}
                  onChange={(e) => setBlTuneles(Number(e.target.value))}
                  placeholder="Túneles"
                  title="Número de túneles"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold"
                />
                <input
                  type="number"
                  step="0.01"
                  min={0.05}
                  value={blHa}
                  onChange={(e) => setBlHa(Number(e.target.value))}
                  placeholder="Hectáreas"
                  title="Superficie en hectáreas"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewBloque(false)}
                  className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-black"
                >
                  Guardar en Planograma
                </button>
              </div>
            </form>
          )}

          {/* Form: Nuevo Cultivo */}
          {showNewCultivo && (
            <form
              onSubmit={handleCreateCultivo}
              className="bg-indigo-50 border-2 border-indigo-300 rounded-2xl p-4 space-y-3 text-xs"
            >
              <h4 className="font-black text-indigo-950">
                Dar de Alta Nuevo Cultivo (disponible al instante en Planograma y Planeación)
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  required
                  value={ncClave}
                  onChange={(e) => setNcClave(e.target.value.toUpperCase())}
                  placeholder="Clave corta (ej. TOMATE, ZARZA) *"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono font-bold"
                />
                <input
                  required
                  value={ncNombre}
                  onChange={(e) => setNcNombre(e.target.value)}
                  placeholder="Nombre visible (ej. Tomate Saladette) *"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold"
                />
                <select
                  value={ncUnidad}
                  onChange={(e) => setNcUnidad(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-bold"
                >
                  <option value="Cajas">Cajas</option>
                  <option value="Cubetas">Cubetas</option>
                  <option value="Kg">Kilogramos (Kg)</option>
                </select>
                <label className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-bold">
                  <span>Color mapa:</span>
                  <input
                    type="color"
                    value={ncColor}
                    onChange={(e) => setNcColor(e.target.value)}
                    className="w-8 h-6 border-0 bg-transparent cursor-pointer"
                  />
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewCultivo(false)}
                  className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-black"
                >
                  Crear Cultivo
                </button>
              </div>
            </form>
          )}

          {/* Form: Config Rancho y Villas */}
          {showRanchoCfg && (
            <form
              onSubmit={handleSaveRanchoCfg}
              className="bg-slate-50 border-2 border-slate-300 rounded-2xl p-4 flex flex-wrap items-end gap-3 text-xs"
            >
              <label className="flex-1 min-w-[200px] space-y-1">
                <span className="font-bold text-slate-700">Nombre del Rancho / Sitio</span>
                <input
                  required
                  value={rcNombre}
                  onChange={(e) => setRcNombre(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold"
                />
              </label>
              <label className="w-48 space-y-1">
                <span className="font-bold text-slate-700">Capacidad Villas (camas)</span>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={rcVillas}
                  onChange={(e) => setRcVillas(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold"
                />
              </label>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black"
              >
                Guardar Rancho
              </button>
            </form>
          )}

          {/* Vista 1: Plano Arquitectonico Interactivo con Poligonos por Cultivo */}
          {planoModo === "MAPA" && (
            <RanchoPlanoPoligonosMap
              session={session}
              planoImagenUrl={data.rancho.plano_imagen_url || "/planos/plano-rancho-principal.png"}
              bloques={data.planograma}
              onSelectBloque={(b) => {
                setTab(b.cultivo_clave);
                setCeldaMod(b.modulo_etiqueta);
                setImportModDestino(b.modulo_etiqueta);
              }}
              onEditBloque={(b) => {
                setBlMod(b.modulo_etiqueta);
                setBlEst(b.tipo_estructura as "INVERNADERO" | "MACROTUNEL" | "MALLA_SOMBRA" | "CAMPO_ABIERTO");
                setBlCult(b.cultivo_clave);
                setBlVar(b.variedad || "");
                setBlHa(b.superficie_ha || 1);
                setBlPlantas(b.plantas_totales || 0);
                setBlTuneles(b.tuneles || 0);
                setShowNewBloque(true);
                setShowNewCultivo(false);
                setShowRanchoCfg(false);
              }}
              onRefresh={loadTablero}
            />
          )}

          {/* Mapa visual en tarjetas agrupado por estructura y ordenado por cultivo */}
          {planoModo !== "MAPA" && estructurasPresentes.map((est) => {
            const bloquesEst = data.planograma.filter((b) => b.tipo_estructura === est);
            const cultivosEnEst = data.cultivos.filter((c) =>
              bloquesEst.some((b) => b.cultivo_clave === c.cultivo_clave)
            );
            return (
              <div key={est} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                  <h4 className="text-xs font-black text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-emerald-700" />
                    {ESTRUCTURA_LABEL[est]} ({bloquesEst.length} bloques)
                  </h4>
                  <span className="text-[11px] text-slate-500">
                    Ordenados por cultivo · Haz clic en un bloque para abrir su matriz editable
                  </span>
                </div>
                {cultivosEnEst.map((cult) => {
                  const bloquesCult = bloquesEst
                    .filter((b) => b.cultivo_clave === cult.cultivo_clave)
                    .sort((a, b) => naturalCompare(a.modulo_etiqueta, b.modulo_etiqueta));
                  const totalCult = bloquesCult.reduce((acc, b) => acc + b.total_cajas, 0);
                  const totalPlantasCult = bloquesCult.reduce((acc, b) => acc + (b.plantas_totales || 0), 0);
                  const maxPlantasCult = Math.max(1, ...bloquesCult.map((b) => b.plantas_totales || 0));
                  return (
                    <div key={cult.cultivo_clave} className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span
                          className="inline-flex items-center gap-1.5 font-black"
                          style={{ color: cult.color_hex }}
                        >
                          <span
                            className="w-3 h-3 rounded-full"
                            style={{ backgroundColor: cult.color_hex }}
                          />
                          {cult.cultivo_nombre} ({bloquesCult.length} bloques)
                        </span>
                        <span className="text-[11px] font-bold text-slate-600">
                          {totalPlantasCult.toLocaleString("es-MX")} plantas · {totalCult.toLocaleString("es-MX")} {cult.unidad_cosecha}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
                        {bloquesCult.map((b) => {
                          const maxCurva = Math.max(1, ...(b.mini_curva ?? []).map((x) => x.cajas));
                          const pctPlantas = Math.round(((b.plantas_totales || 0) / maxPlantasCult) * 100);
                          return (
                            <div
                              key={b.id}
                              className="rounded-xl border-2 p-3 hover:shadow-md transition bg-white flex flex-col justify-between gap-1.5"
                              style={{ borderColor: b.color_hex }}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTab(b.cultivo_clave);
                                    setCeldaMod(b.modulo_etiqueta);
                                    setImportModDestino(b.modulo_etiqueta);
                                  }}
                                  className="text-left text-xs font-black text-slate-900 truncate hover:underline"
                                >
                                  {b.modulo_etiqueta}
                                </button>
                                <button
                                  type="button"
                                  title="Editar plantas, túneles o variedad"
                                  onClick={() => {
                                    setBlMod(b.modulo_etiqueta);
                                    setBlEst(b.tipo_estructura);
                                    setBlCult(b.cultivo_clave);
                                    setBlVar(b.variedad || "");
                                    setBlHa(b.superficie_ha || 1);
                                    setBlPlantas(b.plantas_totales || 0);
                                    setBlTuneles(b.tuneles || 0);
                                    setShowNewBloque(true);
                                    setShowNewCultivo(false);
                                    setShowRanchoCfg(false);
                                  }}
                                  className="p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-700"
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>
                              </div>

                              <div className="text-[10px] font-extrabold truncate" style={{ color: b.color_hex }}>
                                {b.cultivo_nombre}
                                {b.variedad ? ` · ${b.variedad}` : ""}
                              </div>

                              {planoModo === "COSECHA" ? (
                                <>
                                  {/* Mini-curva visual de cosecha semanal */}
                                  <div
                                    onClick={() => {
                                      setTab(b.cultivo_clave);
                                      setCeldaMod(b.modulo_etiqueta);
                                      setImportModDestino(b.modulo_etiqueta);
                                    }}
                                    className="h-9 flex items-end gap-[2px] pt-1 cursor-pointer"
                                    title="Clic para abrir la matriz editable"
                                  >
                                    {(b.mini_curva ?? []).length === 0 ? (
                                      <span className="text-[10px] text-slate-400 italic self-center">
                                        Sin curva cargada
                                      </span>
                                    ) : (
                                      b.mini_curva.map((pt) => {
                                        const hPct = Math.max(12, Math.round((pt.cajas / maxCurva) * 100));
                                        const isPico = pt.semana_num === b.pico_semana_bloque;
                                        return (
                                          <div
                                            key={pt.semana_num}
                                            title={`S${pt.semana_num}: ${pt.cajas.toLocaleString("es-MX")} ${b.unidad_cosecha}`}
                                            className="flex-1 rounded-t-xs transition-all"
                                            style={{
                                              height: `${hPct}%`,
                                              backgroundColor: b.color_hex,
                                              opacity: isPico ? 1 : 0.45,
                                            }}
                                          />
                                        );
                                      })
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-900 font-black">
                                    {b.total_cajas.toLocaleString("es-MX")} {b.unidad_cosecha}
                                  </div>
                                  <div className="text-[10px] text-slate-500 flex justify-between">
                                    <span>{b.pico_semana_bloque ? `Pico S${b.pico_semana_bloque}` : "Sin pico"}</span>
                                    <span>{(b.plantas_totales || 0).toLocaleString("es-MX")} plt</span>
                                  </div>
                                </>
                              ) : (
                                <>
                                  {/* Vista visual de Plantas por Invernadero */}
                                  <div className="text-sm font-black text-slate-900">
                                    {(b.plantas_totales || 0).toLocaleString("es-MX")}{" "}
                                    <span className="text-[10px] font-bold text-slate-500">plantas</span>
                                  </div>
                                  <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                                    <div
                                      className="h-full rounded-full"
                                      style={{
                                        width: `${Math.max(6, pctPlantas)}%`,
                                        backgroundColor: b.color_hex,
                                      }}
                                    />
                                  </div>
                                  <div className="text-[10px] text-slate-700 font-semibold flex justify-between">
                                    <span>{b.tuneles || 0} túneles</span>
                                    <span>{b.superficie_ha} ha</span>
                                  </div>
                                  <div className="text-[10px] text-emerald-800 font-bold">
                                    {b.cajas_por_planta > 0
                                      ? `${b.cajas_por_planta} ${b.unidad_cosecha.toLowerCase()}/planta`
                                      : "Sin curva de cosecha"}
                                  </div>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 2: CONSOLIDADO DEL RANCHO (DINÁMICO TODOS LOS CULTIVOS)        */}
      {/* ================================================================== */}
      {tab === "CONSOLIDADO" && data && (
        <div className="space-y-4">
          {data.alertas_contratacion.length > 0 && (
            <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3.5 space-y-2">
              <div className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                <UserPlus className="w-4 h-4 text-amber-700" />
                Calendario de Saltos Fuertes de Contratación (Anticipación 1–2 semanas)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {data.alertas_contratacion.slice(0, 6).map((a, idx) => (
                  <div
                    key={idx}
                    className="bg-white rounded-xl p-2.5 border border-amber-200 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="text-slate-800 font-semibold">{a.mensaje}</span>
                    <button
                      type="button"
                      onClick={() => void handleGenerarF01(a.cultivo_clave, a.semana_objetivo)}
                      className="shrink-0 px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold"
                    >
                      Pedir vacantes (F01)
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <div className="px-4 py-2.5 bg-slate-50 border-b text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
              <BarChart3 className="w-4 h-4 text-emerald-700" />
              Consolidado Semanal: Todos los Cultivos Activos + Villas ({data.rancho.villas_capacidad_max})
            </div>
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-[11px] font-bold text-slate-700">
                <tr>
                  <th className="px-3 py-2">Sem</th>
                  {data.cultivos.map((c) => (
                    <th key={`c-${c.cultivo_clave}`} className="px-3 py-2 text-right">
                      {c.cultivo_nombre} (uds)
                    </th>
                  ))}
                  <th className="px-3 py-2 text-right">Total Uds</th>
                  <th className="px-3 py-2 text-right">Total Pers.</th>
                  <th className="px-3 py-2 text-right">Local / Foráneo</th>
                  <th className="px-3 py-2">Villas ({data.rancho.villas_capacidad_max})</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.consolidado.map((r) => (
                  <tr key={r.semana_num} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono font-black text-slate-900">S{r.semana_num}</td>
                    {data.cultivos.map((c) => (
                      <td key={`v-${c.cultivo_clave}`} className="px-3 py-2 text-right">
                        {(r.cajas_por_cultivo[c.cultivo_clave] ?? 0).toLocaleString("es-MX")}
                      </td>
                    ))}
                    <td className="px-3 py-2 text-right font-bold text-emerald-900">
                      {r.cajas_total.toLocaleString("es-MX")}
                    </td>
                    <td className="px-3 py-2 text-right font-black text-slate-900">{r.personal_total}</td>
                    <td className="px-3 py-2 text-right text-[11px]">
                      {r.locales_total} L / <strong>{r.foraneos_total} F</strong>
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          r.villas_estado === "EXCEDIDO"
                            ? "bg-rose-100 text-rose-900"
                            : r.villas_estado === "ALERTA"
                            ? "bg-amber-100 text-amber-900"
                            : "bg-emerald-100 text-emerald-900"
                        }`}
                      >
                        {r.foraneos_total}/{r.villas_capacidad} ({r.villas_estado})
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 3+: CULTIVO INDIVIDUAL (MATRIZ MODULO x SEMANA + PERSONAL)     */}
      {/* ================================================================== */}
      {activeCrop && (
        <div className="space-y-4">
          {/* KPIs del cultivo */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-2xl p-3 border border-slate-200">
              <div className="text-[11px] font-bold text-slate-500">
                {activeCrop.config.unidad_cosecha} Proyectadas ({activeCrop.config.cultivo_nombre})
              </div>
              <div className="text-2xl font-black text-slate-900">
                {activeCrop.totales.cajas_totales.toLocaleString("es-MX")}
              </div>
              <div className="text-[11px] text-slate-500">{activeCrop.modulos.length} módulos / bloques</div>
            </div>
            <div className="bg-white rounded-2xl p-3 border border-slate-200">
              <div className="text-[11px] font-bold text-slate-500">Semana Pico</div>
              <div className="text-2xl font-black text-emerald-900">
                {activeCrop.totales.pico_semana ? `Semana ${activeCrop.totales.pico_semana}` : "Sin curva"}
              </div>
              <div className="text-[11px] text-slate-500">
                {activeCrop.totales.pico_cajas.toLocaleString("es-MX")} {activeCrop.config.unidad_cosecha}/sem
              </div>
            </div>
            <div className="bg-white rounded-2xl p-3 border border-slate-200">
              <div className="text-[11px] font-bold text-slate-500">Personal Máximo</div>
              <div className="text-2xl font-black text-slate-900">
                {activeCrop.totales.pico_personal} personas
              </div>
              <div className="text-[11px] text-slate-500">
                Hasta {activeCrop.totales.pico_cosechadores} cosechadores
              </div>
            </div>
            <div className="bg-white rounded-2xl p-3 border border-slate-200">
              <div className="text-[11px] font-bold text-slate-500 inline-flex items-center gap-1">
                <Package className="w-3.5 h-3.5 text-emerald-700" /> Stock Empaque vs Pico
              </div>
              <div className="text-2xl font-black text-slate-900">
                {activeCrop.totales.stock_empaque_cajas.toLocaleString("es-MX")} cajas
              </div>
              <div className="text-[11px] text-slate-500">
                Cubre {activeCrop.totales.cobertura_pico_semanas} sem. de pico
              </div>
            </div>
          </div>

          {/* Barra de herramientas + Importador Flexible (Todos o Solo 1 Modulo) */}
          <div className="bg-white rounded-2xl p-3 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowConfig((v) => !v)}
                className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold inline-flex items-center gap-1.5"
              >
                <Settings className="w-4 h-4" />
                {showConfig ? "Cerrar Reglas" : "Configurar Reglas"}
              </button>
              <button
                type="button"
                onClick={() => setShowCeldaForm((v) => !v)}
                className="px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                + Agregar Módulo / Semana
              </button>

              {/* Importador Excel flexible */}
              <div className="flex flex-wrap items-center gap-1.5 bg-sky-50 border border-sky-200 rounded-xl px-2.5 py-1">
                <select
                  value={importModo}
                  onChange={(e) => setImportModo(e.target.value as "TODOS" | "MODULO")}
                  className="rounded-lg border border-sky-300 bg-white px-2 py-1 font-bold text-[11px]"
                >
                  <option value="TODOS">Excel: Todos los módulos</option>
                  <option value="MODULO">Excel: Solo 1 módulo</option>
                </select>
                {importModo === "MODULO" && (
                  <input
                    value={importModDestino}
                    onChange={(e) => setImportModDestino(e.target.value)}
                    placeholder="Nombre del módulo"
                    className="w-36 rounded-lg border border-sky-300 bg-white px-2 py-1 font-bold text-[11px]"
                  />
                )}
                <label className="px-2.5 py-1 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-bold inline-flex items-center gap-1 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingExcel ? "Importando..." : "Subir .xlsx"}
                  <input
                    type="file"
                    accept=".xlsx"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadExcel(f);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-600">Destino de vacantes:</span>
              <select
                value={f01Empresa}
                onChange={(e) => setF01Empresa(e.target.value as "NFA" | "BIO")}
                className="rounded-lg border border-slate-300 px-2 py-1 font-bold bg-white"
              >
                <option value="NFA">NFA</option>
                <option value="BIO">BIO</option>
              </select>
              <select
                value={f01Circuito}
                onChange={(e) =>
                  setF01Circuito(e.target.value as "IMSS_MERQRY" | "ESPECIAL_CONTABILIDAD")
                }
                className="rounded-lg border border-slate-300 px-2 py-1 font-bold bg-white"
              >
                <option value="IMSS_MERQRY">Nómina IMSS (Merqry)</option>
                <option value="ESPECIAL_CONTABILIDAD">Efectivo Especial</option>
              </select>
            </div>
          </div>

          {/* Formulario de reglas configurables */}
          {showConfig && cfgForm && (
            <form
              onSubmit={handleSaveConfig}
              className="bg-slate-50 border-2 border-slate-300 rounded-2xl p-4 space-y-3 text-xs"
            >
              <h4 className="font-black text-slate-900">
                Parámetros de Cálculo — {cfgForm.cultivo_nombre}
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                <label className="space-y-1">
                  <span className="font-bold text-[11px] text-slate-600">Uds/sem cos. (arranque)</span>
                  <input
                    type="number"
                    step="0.1"
                    value={cfgForm.cajas_sem_cosechador_arranque}
                    onChange={(e) =>
                      setCfgForm({ ...cfgForm, cajas_sem_cosechador_arranque: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[11px] text-slate-600">Uds/sem cos. (pico)</span>
                  <input
                    type="number"
                    step="0.1"
                    value={cfgForm.cajas_sem_cosechador_pico}
                    onChange={(e) =>
                      setCfgForm({ ...cfgForm, cajas_sem_cosechador_pico: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[11px] text-slate-600">Sem. inicio pico</span>
                  <input
                    type="number"
                    min={1}
                    max={53}
                    value={cfgForm.semana_inicio_pico}
                    onChange={(e) =>
                      setCfgForm({ ...cfgForm, semana_inicio_pico: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[11px] text-slate-600">Sem. fin pico</span>
                  <input
                    type="number"
                    min={1}
                    max={53}
                    value={cfgForm.semana_fin_pico}
                    onChange={(e) =>
                      setCfgForm({ ...cfgForm, semana_fin_pico: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[11px] text-slate-600">Uds/sem pesador</span>
                  <input
                    type="number"
                    step="1"
                    value={cfgForm.cajas_sem_pesador}
                    onChange={(e) =>
                      setCfgForm({ ...cfgForm, cajas_sem_pesador: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[11px] text-slate-600">Cos. por supervisora</span>
                  <input
                    type="number"
                    min={1}
                    value={cfgForm.cosechadores_por_supervisora}
                    onChange={(e) =>
                      setCfgForm({ ...cfgForm, cosechadores_por_supervisora: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[11px] text-slate-600">Mín. supervisoras</span>
                  <input
                    type="number"
                    min={0}
                    value={cfgForm.supervisoras_minimo}
                    onChange={(e) =>
                      setCfgForm({ ...cfgForm, supervisoras_minimo: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[11px] text-slate-600">Staff base</span>
                  <input
                    type="number"
                    min={0}
                    value={cfgForm.staff_base}
                    onChange={(e) => setCfgForm({ ...cfgForm, staff_base: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[11px] text-slate-600">Encargada MO</span>
                  <input
                    type="number"
                    min={0}
                    value={cfgForm.encargada_mano_obra}
                    onChange={(e) =>
                      setCfgForm({ ...cfgForm, encargada_mano_obra: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[11px] text-slate-600">Umbral Aux. MO (pers.)</span>
                  <input
                    type="number"
                    min={0}
                    value={cfgForm.aux_mano_obra_umbral_personas}
                    onChange={(e) =>
                      setCfgForm({
                        ...cfgForm,
                        aux_mano_obra_umbral_personas: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[11px] text-slate-600">Anticipación (sem.)</span>
                  <input
                    type="number"
                    min={0}
                    max={8}
                    value={cfgForm.semanas_anticipacion_contratacion}
                    onChange={(e) =>
                      setCfgForm({
                        ...cfgForm,
                        semanas_anticipacion_contratacion: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[11px] text-slate-600">% Foráneo (Villas)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={cfgForm.pct_foraneo_objetivo}
                    onChange={(e) =>
                      setCfgForm({ ...cfgForm, pct_foraneo_objetivo: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                  />
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowConfig(false)}
                  className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-black inline-flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" />
                  Guardar y Recalcular en Cascada
                </button>
              </div>
            </form>
          )}

          {/* Captura rapida de celda modulo-semana */}
          {showCeldaForm && (
            <form
              onSubmit={handleSaveCeldaForm}
              className="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-3.5 flex flex-wrap items-end gap-2 text-xs"
            >
              <label className="space-y-1">
                <span className="font-bold text-[11px] text-emerald-950">Módulo / Macrotúnel</span>
                <input
                  required
                  value={celdaMod}
                  onChange={(e) => setCeldaMod(e.target.value)}
                  placeholder="Ej. Módulo 1 / Macrotúnel 1"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-[11px] text-emerald-950">Semana (1–53)</span>
                <input
                  type="number"
                  min={1}
                  max={53}
                  value={celdaSem}
                  onChange={(e) => setCeldaSem(Number(e.target.value))}
                  className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-[11px] text-emerald-950">
                  {activeCrop.config.unidad_cosecha} (0 = borrar)
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.1"
                  value={celdaCajas}
                  onChange={(e) => setCeldaCajas(Number(e.target.value))}
                  className="w-32 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                />
              </label>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-black"
              >
                Guardar y Recalcular
              </button>
            </form>
          )}

          {/* MATRIZ EDITABLE DE CURVAS POR MODULO x SEMANA (sin depender de Excel) */}
          {activeCrop.modulos.length > 0 && activeCrop.semanas_ordenadas.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-extrabold text-slate-800 inline-flex items-center gap-1.5">
                  <Grid className="w-4 h-4 text-emerald-700" />
                  Matriz Editable de Curvas por Módulo × Semana ({activeCrop.config.unidad_cosecha})
                </span>
                <span className="text-[11px] text-slate-500">
                  Haz clic en cualquier número para editarlo; al guardar se recalcula todo en cascada.
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] text-right border-collapse">
                  <thead className="bg-slate-100 text-slate-700 font-bold">
                    <tr>
                      <th className="px-3 py-2 text-left sticky left-0 bg-slate-100 z-10 border-r">
                        Módulo / Bloque
                      </th>
                      {activeCrop.semanas_ordenadas.map((s) => (
                        <th key={s} className="px-2 py-2 font-mono">
                          S{s}
                        </th>
                      ))}
                      <th className="px-3 py-2 bg-slate-200 text-slate-900">TOTAL</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {[...activeCrop.modulos]
                      .sort((a, b) => naturalCompare(a.modulo_etiqueta, b.modulo_etiqueta))
                      .map((m) => (
                      <tr key={m.modulo_etiqueta} className="hover:bg-emerald-50/40">
                        <td className="px-3 py-1.5 text-left font-bold text-slate-900 sticky left-0 bg-white border-r whitespace-nowrap">
                          {m.modulo_etiqueta}
                        </td>
                        {activeCrop.semanas_ordenadas.map((s) => {
                          const val = m.cajas_por_semana[String(s)] ?? 0;
                          const isEditing =
                            editingCell?.mod === m.modulo_etiqueta && editingCell?.sem === s;
                          return (
                            <td key={s} className="px-1.5 py-1 border-r border-slate-100">
                              {isEditing ? (
                                <input
                                  autoFocus
                                  type="number"
                                  step="0.1"
                                  min={0}
                                  value={editingCell.val}
                                  onChange={(e) =>
                                    setEditingCell({ ...editingCell, val: e.target.value })
                                  }
                                  onBlur={() =>
                                    void persistCelda(
                                      activeCrop.config.cultivo_clave,
                                      m.modulo_etiqueta,
                                      s,
                                      Number(editingCell.val || 0)
                                    )
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      void persistCelda(
                                        activeCrop.config.cultivo_clave,
                                        m.modulo_etiqueta,
                                        s,
                                        Number(editingCell.val || 0)
                                      );
                                    } else if (e.key === "Escape") {
                                      setEditingCell(null);
                                    }
                                  }}
                                  className="w-16 rounded border-2 border-emerald-600 bg-white px-1 py-0.5 text-right font-mono font-bold text-slate-900"
                                />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingCell({
                                      mod: m.modulo_etiqueta,
                                      sem: s,
                                      val: String(val),
                                    })
                                  }
                                  className={`w-full px-1 py-0.5 rounded hover:bg-emerald-100 font-mono ${
                                    val > 0 ? "text-slate-900 font-semibold" : "text-slate-300"
                                  }`}
                                >
                                  {val > 0 ? val.toLocaleString("es-MX") : "·"}
                                </button>
                              )}
                            </td>
                          );
                        })}
                        <td className="px-3 py-1.5 font-mono font-black bg-slate-50 text-emerald-950">
                          {m.total_cajas.toLocaleString("es-MX")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-emerald-50 font-black text-emerald-950 border-t-2 border-emerald-200">
                    <tr>
                      <td className="px-3 py-2 text-left sticky left-0 bg-emerald-50 border-r">
                        TOTAL SEMANAL
                      </td>
                      {activeCrop.semanas_ordenadas.map((s) => {
                        const sRow = activeCrop.semanas.find((x) => x.semana_num === s);
                        return (
                          <td key={s} className="px-2 py-2 font-mono">
                            {(sRow?.cajas ?? 0).toLocaleString("es-MX")}
                          </td>
                        );
                      })}
                      <td className="px-3 py-2 font-mono bg-emerald-100">
                        {activeCrop.totales.cajas_totales.toLocaleString("es-MX")}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {/* Editor de ajuste manual (override) de semana */}
          {editOvSem && (
            <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 space-y-2.5 text-xs">
              <div className="font-black text-amber-950">
                Ajuste Manual — {activeCrop.config.cultivo_nombre} · Semana {editOvSem.semana_num}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <label className="space-y-1">
                  <span className="font-bold text-[11px]">Cosechadores</span>
                  <input
                    type="number"
                    min={0}
                    value={ovCos}
                    onChange={(e) => setOvCos(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[11px]">Pesadores</span>
                  <input
                    type="number"
                    min={0}
                    value={ovPes}
                    onChange={(e) => setOvPes(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[11px]">Supervisoras</span>
                  <input
                    type="number"
                    min={0}
                    value={ovSup}
                    onChange={(e) => setOvSup(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[11px]">Staff</span>
                  <input
                    type="number"
                    min={0}
                    value={ovStaff}
                    onChange={(e) => setOvStaff(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[11px]">Motivo / Nota</span>
                  <input
                    value={ovNota}
                    onChange={(e) => setOvNota(e.target.value)}
                    placeholder="Ej. Cierre poda"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                  />
                </label>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditOvSem(null)}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 font-bold"
                >
                  Cancelar
                </button>
                {editOvSem.tiene_override && (
                  <button
                    type="button"
                    onClick={() => void handleSaveOverride(true)}
                    className="px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-800 font-bold"
                  >
                    Restaurar Automático
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleSaveOverride(false)}
                  className="px-4 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-black"
                >
                  Guardar Ajuste Manual
                </button>
              </div>
            </div>
          )}

          {/* Tabla semanal de personal calculado en cascada */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            {activeCrop.semanas.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 space-y-2">
                <div className="font-bold text-slate-700">
                  Aún no hay curva cargada para {activeCrop.config.cultivo_nombre}.
                </div>
                <div>
                  Usa <strong>Subir .xlsx</strong> (todos los módulos o solo 1 módulo) o{" "}
                  <strong>+ Agregar Módulo / Semana</strong> para iniciar su planeación en cascada.
                </div>
              </div>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-100 text-[11px] font-bold text-slate-700">
                  <tr>
                    <th className="px-3 py-2">Sem</th>
                    <th className="px-3 py-2 text-right">{activeCrop.config.unidad_cosecha}</th>
                    <th className="px-3 py-2 text-right">Cosech.</th>
                    <th className="px-3 py-2 text-right">Pesad.</th>
                    <th className="px-3 py-2 text-right">Superv.</th>
                    <th className="px-3 py-2 text-right">Staff</th>
                    <th className="px-3 py-2 text-right">Enc/Aux</th>
                    <th className="px-3 py-2 text-right">Total Pers.</th>
                    <th className="px-3 py-2 text-right">Local / Forán.</th>
                    <th className="px-3 py-2 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {activeCrop.semanas.map((s) => (
                    <tr
                      key={s.semana_num}
                      className={s.tiene_override ? "bg-amber-50/60" : "hover:bg-slate-50"}
                    >
                      <td className="px-3 py-2 font-mono font-black text-slate-900">
                        S{s.semana_num}
                        {s.es_pico && (
                          <span className="ml-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[9px]">
                            PICO
                          </span>
                        )}
                        {s.tiene_override && (
                          <span
                            title={s.nota_override || "Ajuste manual"}
                            className="ml-1 px-1.5 py-0.5 rounded bg-amber-200 text-amber-950 text-[9px]"
                          >
                            MANUAL
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">
                        {s.cajas.toLocaleString("es-MX")}
                      </td>
                      <td className="px-3 py-2 text-right font-bold">{s.cosechadores}</td>
                      <td className="px-3 py-2 text-right">{s.pesadores}</td>
                      <td className="px-3 py-2 text-right">{s.supervisoras}</td>
                      <td className="px-3 py-2 text-right">{s.staff}</td>
                      <td className="px-3 py-2 text-right">{s.encargada + s.aux}</td>
                      <td className="px-3 py-2 text-right font-black text-emerald-900">
                        {s.total_personal}
                      </td>
                      <td className="px-3 py-2 text-right text-[11px]">
                        {s.locales_estimados} L / {s.foraneos_estimados} F
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenOverride(s)}
                            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10px] font-bold inline-flex items-center gap-0.5"
                          >
                            <Edit3 className="w-3 h-3" /> Ajustar
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleGenerarF01(activeCrop.config.cultivo_clave, s.semana_num)
                            }
                            className="px-2 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-bold"
                          >
                            Pedir vacantes (F01)
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Guía de contratación por puesto */}
          {activeCrop.config.notas_puestos_json &&
            Object.keys(activeCrop.config.notas_puestos_json).length > 0 && (
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
                <div className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-emerald-700" />
                  Guía de Contratación y Perfil por Puesto
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11px]">
                  {Object.entries(activeCrop.config.notas_puestos_json).map(([puesto, info]) => (
                    <div
                      key={puesto}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <strong className="text-slate-900">{puesto}</strong>
                        <span className="text-[10px] font-bold text-emerald-800">
                          {info.local ? "Local ✓" : ""} {info.foraneo ? "· Foráneo ✓" : ""}
                        </span>
                      </div>
                      <div className="text-slate-700">
                        <strong>Cuándo contratar:</strong> {info.momento}
                      </div>
                      <div className="text-slate-600">{info.caracteristicas}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
        </div>
      )}
    </div>
  );
}
