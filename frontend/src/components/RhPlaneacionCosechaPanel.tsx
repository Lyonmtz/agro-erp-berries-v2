import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Edit3,
  Package,
  Plus,
  RefreshCw,
  Save,
  Settings,
  Upload,
  UserPlus,
  Users,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import { SectionGuide } from "./ui/UxHelpers";

interface Props {
  session: AuthSession;
  onGoToRequisiciones?: () => void;
}

interface CropConfig {
  id: string;
  ciclo_clave: string;
  cultivo_clave: "FRAMB" | "ARAND" | "FRESA";
  cultivo_nombre: string;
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
  cajas_framb: number;
  cajas_arand: number;
  cajas_fresa: number;
  cajas_total: number;
  personal_framb: number;
  personal_arand: number;
  personal_fresa: number;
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
  resumen_rancho: {
    personal_activo_actual: number;
    pico_rancho_personal: number;
    pico_rancho_semana: number | null;
    pico_rancho_cajas: number;
    villas_capacidad_max: number;
    semanas_villas_excedidas: number;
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

export function RhPlaneacionCosechaPanel({ session, onGoToRequisiciones }: Props) {
  const [tab, setTab] = useState<"CONSOLIDADO" | "FRAMB" | "ARAND" | "FRESA">("CONSOLIDADO");
  const [data, setData] = useState<TableroData | null>(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Config editor state
  const [showConfig, setShowConfig] = useState(false);
  const [cfgForm, setCfgForm] = useState<CropConfig | null>(null);

  // Add/Edit cell form
  const [showCeldaForm, setShowCeldaForm] = useState(false);
  const [celdaMod, setCeldaMod] = useState("Módulo 1");
  const [celdaSem, setCeldaSem] = useState(10);
  const [celdaCajas, setCeldaCajas] = useState(500);

  // Override week modal/inline
  const [editOvSem, setEditOvSem] = useState<SemanaCalc | null>(null);
  const [ovCos, setOvCos] = useState("");
  const [ovPes, setOvPes] = useState("");
  const [ovSup, setOvSup] = useState("");
  const [ovStaff, setOvStaff] = useState("");
  const [ovNota, setOvNota] = useState("");

  // Generar F01
  const [f01Empresa, setF01Empresa] = useState<"NFA" | "BIO">("NFA");
  const [f01Circuito, setF01Circuito] = useState<"IMSS_MERQRY" | "ESPECIAL_CONTABILIDAD">("IMSS_MERQRY");
  const [uploadingExcel, setUploadingExcel] = useState(false);

  const loadTablero = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await apiRequest<TableroData>(
        "/api/v1/rh/planeacion-cosecha/tablero?ciclo_clave=2026-2027",
        { token: session.access_token }
      );
      setData(res);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "No se pudo cargar la planeación de cosecha.");
    } finally {
      setLoading(false);
    }
  }, [session.access_token]);

  useEffect(() => {
    void loadTablero();
  }, [loadTablero]);

  const activeCrop: CropBlock | null =
    data && tab !== "CONSOLIDADO" ? data.por_cultivo[tab] ?? null : null;

  useEffect(() => {
    if (activeCrop) {
      setCfgForm({ ...activeCrop.config });
    } else {
      setCfgForm(null);
    }
    setShowConfig(false);
    setShowCeldaForm(false);
    setEditOvSem(null);
  }, [tab, data]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfgForm || tab === "CONSOLIDADO") return;
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/rh/planeacion-cosecha/config/${tab}`, {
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
      setMsg(`Reglas de ${cfgForm.cultivo_nombre} actualizadas y recalculadas.`);
      setShowConfig(false);
      await loadTablero();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error guardando reglas del cultivo.");
    }
  };

  const handleSaveCelda = async (e: React.FormEvent) => {
    e.preventDefault();
    if (tab === "CONSOLIDADO" || !celdaMod.trim()) return;
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/rh/planeacion-cosecha/curva/${tab}/celda`, {
        method: "POST",
        token: session.access_token,
        body: {
          ciclo_clave: "2026-2027",
          modulo_etiqueta: celdaMod.trim(),
          semana_num: Number(celdaSem),
          cajas_proyectadas: Number(celdaCajas),
        },
      });
      setMsg(`Curva actualizada: ${celdaMod.trim()} · Semana ${celdaSem} = ${celdaCajas} cajas.`);
      await loadTablero();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error guardando celda de curva.");
    }
  };

  const handleUploadExcel = async (file: File) => {
    if (tab === "CONSOLIDADO") return;
    setUploadingExcel(true);
    setErr(null);
    setMsg(null);
    try {
      const form = new FormData();
      form.append("archivo", file);
      const resp = await fetch(
        `/api/v1/rh/planeacion-cosecha/curva/${tab}/importar-excel?ciclo_clave=2026-2027&reemplazar=true`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${session.access_token}` },
          body: form,
        }
      );
      const body = await resp.json();
      if (!resp.ok) throw new Error(body.detail || "No se pudo importar el Excel.");
      setMsg(`Excel importado en ${tab}: ${body.celdas_importadas} celdas de módulos cargadas.`);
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
    if (!editOvSem || tab === "CONSOLIDADO") return;
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/rh/planeacion-cosecha/override/${tab}/${editOvSem.semana_num}`, {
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
      });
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

  const handleGenerarF01 = async (cultivo: "FRAMB" | "ARAND" | "FRESA", semana: number) => {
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
        `Se crearon ${res.total} Requisiciones de Personal (F01) para Semana ${semana} (${f01Empresa} · ${
          f01Circuito === "ESPECIAL_CONTABILIDAD" ? "Efectivo Especial" : "Nómina IMSS"
        }).`
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error generando requisiciones F01.");
    }
  };

  return (
    <div className="space-y-4">
      <SectionGuide
        title="Planeación Semanal de Cosecha, Personal y Villas (3 Cultivos)"
        purpose="Convierte tu proyección semanal de cajas por módulo (Frambuesa, Arándano y Fresa) en personal exacto requerido por puesto, alerta sobre el tope de 160 camas en Villas, genera Requisiciones F01 con anticipación y valida cobertura de Empaque."
        steps={[
          "En 'Consolidado del Rancho' revisa el empalme de los 3 cultivos por semana contra tus 160 camas en Villas y tu personal activo actual.",
          "Entra a Frambuesa, Arándano o Fresa para ajustar parámetros (cajas/cosechador, pesadores, supervisoras), subir un Excel o editar cualquier semana a mano.",
          "Usa 'Pedir vacantes (F01)' en la semana que necesites para mandar la solicitud de personal directo a RH.",
        ]}
      />

      {/* Resumen Consolidado del Rancho */}
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl p-3.5 border border-slate-200 shadow-sm">
            <div className="text-[11px] font-bold text-slate-500">Pico Total del Rancho (3 Cultivos)</div>
            <div className="text-2xl font-black text-slate-900">
              {data.resumen_rancho.pico_rancho_personal.toLocaleString("es-MX")} personas
            </div>
            <div className="text-[11px] text-emerald-700 font-semibold">
              Semana pico: {data.resumen_rancho.pico_rancho_semana ?? "—"} ·{" "}
              {data.resumen_rancho.pico_rancho_cajas.toLocaleString("es-MX")} cajas/sem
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
            <div className="text-[11px] font-bold text-slate-700">Capacidad de Villas (Foráneos)</div>
            <div className="text-2xl font-black text-slate-900">
              {data.resumen_rancho.villas_capacidad_max} camas
            </div>
            <div className="text-[11px] font-bold">
              {data.resumen_rancho.semanas_villas_excedidas > 0 ? (
                <span className="text-rose-800">
                  ⚠ {data.resumen_rancho.semanas_villas_excedidas} sem. rebasan 160 foráneos (subir % Local)
                </span>
              ) : (
                <span className="text-emerald-800">✓ Ninguna semana rebasa 160 camas</span>
              )}
            </div>
          </div>
          <div className="bg-white rounded-2xl p-3.5 border border-slate-200 shadow-sm">
            <div className="text-[11px] font-bold text-slate-500">Alertas de Contratación Anticipada</div>
            <div className="text-2xl font-black text-slate-900">
              {data.alertas_contratacion.length} saltos fuertes
            </div>
            <div className="text-[11px] text-slate-500">
              Regla: contratar 1–2 semanas antes
            </div>
          </div>
        </div>
      )}

      {/* Pestañas: Consolidado + 3 Cultivos */}
      <div className="bg-white rounded-2xl p-2 border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "CONSOLIDADO" as const, label: "Consolidado del Rancho (3 Cultivos)" },
            { id: "FRAMB" as const, label: "Frambuesa" },
            { id: "ARAND" as const, label: "Arándano" },
            { id: "FRESA" as const, label: "Fresa" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition ${
                tab === t.id
                  ? "bg-emerald-800 text-white shadow-sm"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {t.label}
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

      {/* TAB CONSOLIDADO */}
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
                      onClick={() =>
                        void handleGenerarF01(
                          a.cultivo_clave as "FRAMB" | "ARAND" | "FRESA",
                          a.semana_objetivo
                        )
                      }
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
              Consolidado Semanal: Cajas + Personal + Tope Villas (160)
            </div>
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-[11px] font-bold text-slate-700">
                <tr>
                  <th className="px-3 py-2">Sem</th>
                  <th className="px-3 py-2 text-right">Cajas Framb.</th>
                  <th className="px-3 py-2 text-right">Cajas Aránd.</th>
                  <th className="px-3 py-2 text-right">Cajas Fresa</th>
                  <th className="px-3 py-2 text-right">Total Cajas</th>
                  <th className="px-3 py-2 text-right">Pers. Framb.</th>
                  <th className="px-3 py-2 text-right">Pers. Aránd.</th>
                  <th className="px-3 py-2 text-right">Pers. Fresa</th>
                  <th className="px-3 py-2 text-right">Total Pers.</th>
                  <th className="px-3 py-2 text-right">Local / Foráneo</th>
                  <th className="px-3 py-2">Villas (160)</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.consolidado.map((r) => (
                  <tr key={r.semana_num} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono font-black text-slate-900">S{r.semana_num}</td>
                    <td className="px-3 py-2 text-right">{r.cajas_framb.toLocaleString("es-MX")}</td>
                    <td className="px-3 py-2 text-right">{r.cajas_arand.toLocaleString("es-MX")}</td>
                    <td className="px-3 py-2 text-right">{r.cajas_fresa.toLocaleString("es-MX")}</td>
                    <td className="px-3 py-2 text-right font-bold text-emerald-900">
                      {r.cajas_total.toLocaleString("es-MX")}
                    </td>
                    <td className="px-3 py-2 text-right">{r.personal_framb}</td>
                    <td className="px-3 py-2 text-right">{r.personal_arand}</td>
                    <td className="px-3 py-2 text-right">{r.personal_fresa}</td>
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
                        {r.foraneos_total}/160 ({r.villas_estado})
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB CULTIVO INDIVIDUAL */}
      {tab !== "CONSOLIDADO" && activeCrop && (
        <div className="space-y-4">
          {/* KPIs del cultivo + botones de accion */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-2xl p-3 border border-slate-200">
              <div className="text-[11px] font-bold text-slate-500">Cajas Proyectadas ({activeCrop.config.cultivo_nombre})</div>
              <div className="text-2xl font-black text-slate-900">
                {activeCrop.totales.cajas_totales.toLocaleString("es-MX")}
              </div>
              <div className="text-[11px] text-slate-500">{activeCrop.modulos.length} módulos activos</div>
            </div>
            <div className="bg-white rounded-2xl p-3 border border-slate-200">
              <div className="text-[11px] font-bold text-slate-500">Semana Pico</div>
              <div className="text-2xl font-black text-emerald-900">
                {activeCrop.totales.pico_semana ? `Semana ${activeCrop.totales.pico_semana}` : "Sin curva"}
              </div>
              <div className="text-[11px] text-slate-500">
                {activeCrop.totales.pico_cajas.toLocaleString("es-MX")} cajas/semana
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

          {/* Barra de acciones del cultivo */}
          <div className="bg-white rounded-2xl p-3 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowConfig((v) => !v)}
                className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold inline-flex items-center gap-1.5"
              >
                <Settings className="w-4 h-4" />
                {showConfig ? "Cerrar Reglas" : "Configurar Reglas del Cultivo"}
              </button>
              <button
                type="button"
                onClick={() => setShowCeldaForm((v) => !v)}
                className="px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                Capturar / Editar Módulo-Semana
              </button>
              <label className="px-3 py-2 rounded-xl bg-sky-700 hover:bg-sky-800 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-4 h-4" />
                {uploadingExcel ? "Importando..." : "Subir Excel (.xlsx)"}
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
                  <span className="font-bold text-[11px] text-slate-600">Cajas/sem cos. (arranque)</span>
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
                  <span className="font-bold text-[11px] text-slate-600">Cajas/sem cos. (pico)</span>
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
                  <span className="font-bold text-[11px] text-slate-600">Cajas/sem pesador</span>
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
                  Guardar y Recalcular
                </button>
              </div>
            </form>
          )}

          {/* Captura rapida de celda modulo-semana */}
          {showCeldaForm && (
            <form
              onSubmit={handleSaveCelda}
              className="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-3.5 flex flex-wrap items-end gap-2 text-xs"
            >
              <label className="space-y-1">
                <span className="font-bold text-[11px] text-emerald-950">Módulo / Bloque</span>
                <input
                  required
                  value={celdaMod}
                  onChange={(e) => setCeldaMod(e.target.value)}
                  placeholder="Ej. Módulo 1"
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
                <span className="font-bold text-[11px] text-emerald-950">Cajas proyectadas (0 = borrar)</span>
                <input
                  type="number"
                  min={0}
                  step="0.1"
                  value={celdaCajas}
                  onChange={(e) => setCeldaCajas(Number(e.target.value))}
                  className="w-36 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                />
              </label>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-black"
              >
                Guardar Celda
              </button>
            </form>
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

          {/* Tabla semanal del cultivo */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            {activeCrop.semanas.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 space-y-2">
                <div className="font-bold text-slate-700">
                  Aún no hay curva de cajas cargada para {activeCrop.config.cultivo_nombre}.
                </div>
                <div>
                  Usa el botón azul <strong>Subir Excel (.xlsx)</strong> o el botón verde{" "}
                  <strong>Capturar / Editar Módulo-Semana</strong> para cargar su proyección y calcular personal automáticamente.
                </div>
              </div>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-100 text-[11px] font-bold text-slate-700">
                  <tr>
                    <th className="px-3 py-2">Sem</th>
                    <th className="px-3 py-2 text-right">Cajas</th>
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
                            onClick={() => void handleGenerarF01(tab, s.semana_num)}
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

          {/* Observaciones y perfiles de puestos (guia de contratacion) */}
          {activeCrop.config.notas_puestos_json &&
            Object.keys(activeCrop.config.notas_puestos_json).length > 0 && (
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
                <div className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-emerald-700" />
                  Guía de Contratación y Perfil por Puesto
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11px]">
                  {Object.entries(activeCrop.config.notas_puestos_json).map(([puesto, info]) => (
                    <div key={puesto} className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1">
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
