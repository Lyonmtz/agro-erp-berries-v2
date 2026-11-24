import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Calculator,
  CheckCircle2,
  Download,
  History,
  RotateCcw,
  Save,
  TrendingUp,
  Users,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import { exportObjectsToCsv } from "../utils/exportCsv";

export interface ModuloSimulacion {
  modulo_codigo: string;
  modulo_nombre: string;
  empresa_clave: string;
  cultivo_codigo: string;
  plantas_totales: number | null;
  cajas_por_tarima: number;
}

type CurveCode = "FRAMB_CL" | "FRAMB_PRIMO" | "ARAND" | "FRESA";

interface CurvaSemanaApi {
  id: number;
  semana_num: number;
  orden_semana: number;
  cajas_proyectadas: number;
  kg_proyectados: number;
  cajas_reales: number;
  kg_reales: number;
}

interface CurvaApi {
  cultivo_codigo: CurveCode;
  etiqueta_curva: string;
  plantas_base: number;
  kg_por_planta: number;
  kg_por_caja: number;
  merma_pct: number;
  desfase_semanas: number;
  total_cajas_proyectadas: number;
  total_kg_proyectados: number;
  total_cajas_reales: number;
  total_kg_reales: number;
  cumplimiento_pct: number;
  semanas: CurvaSemanaApi[];
}

interface HistoricoRow {
  ciclo: string;
  plantas_frambuesa: number;
  precio_planta_usd: number;
  cajas_cana_larga_proy?: number;
  cajas_cana_larga_real: number;
  cajas_primocana_proy?: number;
  cajas_primocana_real: number;
  notas: string;
}

interface WeekRow {
  idx: number;
  semanaNumOriginal: number;
  semanaNumDesfasada: number;
  semanaLabel: string;
  pctNormalizado: number;
  kgSemana: number;
  cajasSemana: number;
  cajasReales: number;
  desviacionCajas: number;
  cumplimientoPct: number;
  tarimasSemana: number;
  cortadoresBase: number;
  colchonAusentismo: number;
  personalApoyo: number;
  totalManoObra: number;
  brechaPlantilla: number;
  costoMoMxn: number;
}

const CURVE_META: Record<
  CurveCode,
  { label: string; short: string; parentCrop: string; cajasPorCortadorDia: number; cajasPorTarima: number }
> = {
  FRAMB_CL: {
    label: "Frambuesa Caña Larga (Long Cane)",
    short: "Frambuesa Caña Larga",
    parentCrop: "FRAMB",
    cajasPorCortadorDia: 16,
    cajasPorTarima: 240,
  },
  FRAMB_PRIMO: {
    label: "Frambuesa Primocaña (Verano)",
    short: "Frambuesa Primocaña",
    parentCrop: "FRAMB",
    cajasPorCortadorDia: 14,
    cajasPorTarima: 240,
  },
  ARAND: {
    label: "Arándano Azra Blue (BIO)",
    short: "Arándano Azra Blue",
    parentCrop: "ARAND",
    cajasPorCortadorDia: 20,
    cajasPorTarima: 240,
  },
  FRESA: {
    label: "Fresa Victor (NFA)",
    short: "Fresa Victor",
    parentCrop: "FRESA",
    cajasPorCortadorDia: 14,
    cajasPorTarima: 120,
  },
};

function shiftWeek(week: number, delta: number): number {
  return (((week - 1 + delta) % 52) + 52) % 52 + 1;
}

export function CurvasSimuladorMoPanel({
  session,
  modulos,
  cultivoFilter,
}: {
  session: AuthSession;
  modulos: ModuloSimulacion[];
  cultivoFilter: string;
}) {
  const initialCurve: CurveCode =
    cultivoFilter === "ARAND" ? "ARAND" : cultivoFilter === "FRESA" ? "FRESA" : "FRAMB_CL";

  const [activeCode, setActiveCode] = useState<CurveCode>(initialCurve);
  const [curvasDb, setCurvasDb] = useState<Record<string, CurvaApi>>({});
  const [historico, setHistorico] = useState<HistoricoRow[]>([]);
  const [selectedModCodes, setSelectedModCodes] = useState<string[] | null>(null);

  // Parámetros editables de proyección
  const [plantasManual, setPlantasManual] = useState<number>(138404);
  const [kgPorPlanta, setKgPorPlanta] = useState<number>(1.88);
  const [kgPorCaja, setKgPorCaja] = useState<number>(2.16);
  const [mermaPct, setMermaPct] = useState<number>(5.0);
  const [desfaseSem, setDesfaseSem] = useState<number>(0);
  const [cajasPorCortadorDia, setCajasPorCortadorDia] = useState<number>(16);
  const [diasCorteSemana, setDiasCorteSemana] = useState<number>(6);
  const [ausentismoPct, setAusentismoPct] = useState<number>(10);
  const [ratioApoyo, setRatioApoyo] = useState<number>(8);
  const [costoSemanalMo, setCostoSemanalMo] = useState<number>(2650);

  // Pesos semanales + reales capturados
  const [semanasBase, setSemanasBase] = useState<number[]>([]);
  const [curvaWeights, setCurvaWeights] = useState<number[]>([]);
  const [realesByWeek, setRealesByWeek] = useState<Record<number, number>>({});

  // RH plantilla
  const [plantillaActiva, setPlantillaActiva] = useState<number>(0);
  const [plazasAutorizadas, setPlazasAutorizadas] = useState<number>(0);
  const [costoSemanalFijoAutorizado, setCostoSemanalFijoAutorizado] = useState<number>(0);

  const [hoveredWeek, setHoveredWeek] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const applyCurveFromApi = useCallback((code: CurveCode, map: Record<string, CurvaApi>) => {
    const c = map[code];
    setActiveCode(code);
    setSelectedModCodes(null);
    setCajasPorCortadorDia(CURVE_META[code].cajasPorCortadorDia);
    if (!c) return;
    setPlantasManual(c.plantas_base || 66000);
    setKgPorPlanta(c.kg_por_planta || 1.0);
    setKgPorCaja(c.kg_por_caja || 2.04);
    setMermaPct(c.merma_pct ?? 5.0);
    setDesfaseSem(c.desfase_semanas ?? 0);
    const sems = c.semanas.map((s) => s.semana_num);
    const totalC = c.semanas.reduce((a, b) => a + b.cajas_proyectadas, 0) || 1;
    const weights = c.semanas.map((s) => Number(((s.cajas_proyectadas / totalC) * 100).toFixed(2)));
    const rMap: Record<number, number> = {};
    c.semanas.forEach((s) => {
      rMap[s.semana_num] = s.cajas_reales || 0;
    });
    setSemanasBase(sems);
    setCurvaWeights(weights);
    setRealesByWeek(rMap);
  }, []);

  const loadCurvas = useCallback(async () => {
    try {
      const res = await apiRequest<{ curvas: CurvaApi[]; historico_2022_2026: HistoricoRow[] }>(
        "/api/v1/agronomia/curvas?ciclo_clave=2026-2027",
        { token: session.access_token }
      );
      const map: Record<string, CurvaApi> = {};
      res.curvas.forEach((c) => {
        map[c.cultivo_codigo] = c;
      });
      setCurvasDb(map);
      setHistorico(res.historico_2022_2026 || []);
      applyCurveFromApi(activeCode, map);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando curvas oficiales.");
    }
  }, [session.access_token, activeCode, applyCurveFromApi]);

  useEffect(() => {
    void loadCurvas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.access_token]);

  useEffect(() => {
    if (cultivoFilter === "ARAND" && activeCode !== "ARAND") {
      applyCurveFromApi("ARAND", curvasDb);
    } else if (cultivoFilter === "FRESA" && activeCode !== "FRESA") {
      applyCurveFromApi("FRESA", curvasDb);
    } else if (cultivoFilter === "FRAMB" && !activeCode.startsWith("FRAMB")) {
      applyCurveFromApi("FRAMB_CL", curvasDb);
    }
  }, [cultivoFilter, activeCode, curvasDb, applyCurveFromApi]);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest<{ resumen?: { total_activos?: number } }>("/api/v1/rh/personal/plantilla", {
        token: session.access_token,
      }),
      apiRequest<{
        resumen?: { total_plazas_autorizadas?: number; costo_semanal_total_mxn?: number };
      }>("/api/v1/rh/integral/plantilla-autorizada", {
        token: session.access_token,
      }),
    ])
      .then(([resAct, resAut]) => {
        if (!active) return;
        if (resAct.resumen?.total_activos != null) setPlantillaActiva(resAct.resumen.total_activos);
        if (resAut.resumen?.total_plazas_autorizadas != null) {
          setPlazasAutorizadas(resAut.resumen.total_plazas_autorizadas);
        }
        if (resAut.resumen?.costo_semanal_total_mxn != null) {
          setCostoSemanalFijoAutorizado(resAut.resumen.costo_semanal_total_mxn);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [session.access_token]);

  const parentCrop = CURVE_META[activeCode].parentCrop;
  const modulosDelCultivo = useMemo(
    () => modulos.filter((m) => m.cultivo_codigo === parentCrop),
    [modulos, parentCrop]
  );

  const modulosActivos = useMemo(() => {
    if (!selectedModCodes) return modulosDelCultivo;
    return modulosDelCultivo.filter((m) => selectedModCodes.includes(m.modulo_codigo));
  }, [modulosDelCultivo, selectedModCodes]);

  const toggleModulo = (cod: string) => {
    const current = selectedModCodes ?? modulosDelCultivo.map((m) => m.modulo_codigo);
    const next = current.includes(cod)
      ? current.length === 1
        ? current
        : current.filter((c) => c !== cod)
      : [...current, cod];
    setSelectedModCodes(next);
    const sumPl = modulosDelCultivo
      .filter((m) => next.includes(m.modulo_codigo))
      .reduce((acc, m) => acc + (m.plantas_totales ?? 0), 0);
    if (sumPl > 0) setPlantasManual(sumPl);
  };

  const plantasBase = Math.max(1, plantasManual);
  const cajasPorTarima = CURVE_META[activeCode].cajasPorTarima;

  const rows: WeekRow[] = useMemo(() => {
    const weightSum = curvaWeights.reduce((a, b) => a + Math.max(0, b), 0) || 1;
    // Total neto aprovechable tras merma
    const factorNeto = Math.max(0.1, 1 - mermaPct / 100);
    const totalKgCiclo = plantasBase * kgPorPlanta * factorNeto;
    const cajasPorCortadorSem = Math.max(1, cajasPorCortadorDia * diasCorteSemana);

    return curvaWeights.map((w, idx) => {
      const semOrig = semanasBase[idx] ?? idx + 1;
      const semShift = shiftWeek(semOrig, desfaseSem);
      const pctNorm = (Math.max(0, w) / weightSum) * 100;
      const kgSem = (totalKgCiclo * pctNorm) / 100;
      const cajasSem = kgPorCaja > 0 ? kgSem / kgPorCaja : 0;
      const cajasReal = realesByWeek[semOrig] ?? 0;
      const desvio = Math.round(cajasReal - cajasSem);
      const cumpl = cajasSem > 0 ? Number(((cajasReal / cajasSem) * 100).toFixed(1)) : 0;
      const tarimasSem = cajasPorTarima > 0 ? cajasSem / cajasPorTarima : 0;
      const cortBase = Math.ceil(cajasSem / cajasPorCortadorSem);
      const colchon = Math.ceil((cortBase * ausentismoPct) / 100);
      const apoyo = ratioApoyo > 0 ? Math.ceil(cortBase / ratioApoyo) : 0;
      const totalMo = cortBase + colchon + apoyo;
      const brecha = Math.max(0, totalMo - plantillaActiva);
      const costoMo = totalMo * costoSemanalMo;

      return {
        idx,
        semanaNumOriginal: semOrig,
        semanaNumDesfasada: semShift,
        semanaLabel: `S${String(semShift).padStart(2, "0")}`,
        pctNormalizado: Number(pctNorm.toFixed(1)),
        kgSemana: Math.round(kgSem),
        cajasSemana: Math.round(cajasSem),
        cajasReales: Math.round(cajasReal),
        desviacionCajas: desvio,
        cumplimientoPct: cumpl,
        tarimasSemana: Number(tarimasSem.toFixed(1)),
        cortadoresBase: cortBase,
        colchonAusentismo: colchon,
        personalApoyo: apoyo,
        totalManoObra: totalMo,
        brechaPlantilla: brecha,
        costoMoMxn: Math.round(costoMo),
      };
    });
  }, [
    curvaWeights,
    semanasBase,
    desfaseSem,
    plantasBase,
    kgPorPlanta,
    mermaPct,
    kgPorCaja,
    realesByWeek,
    cajasPorTarima,
    cajasPorCortadorDia,
    diasCorteSemana,
    ausentismoPct,
    ratioApoyo,
    plantillaActiva,
    costoSemanalMo,
  ]);

  const summary = useMemo(() => {
    const totalCajas = rows.reduce((a, r) => a + r.cajasSemana, 0);
    const totalReales = rows.reduce((a, r) => a + r.cajasReales, 0);
    const totalKg = rows.reduce((a, r) => a + r.kgSemana, 0);
    const totalTarimas = rows.reduce((a, r) => a + r.tarimasSemana, 0);
    const totalCostoMo = rows.reduce((a, r) => a + r.costoMoMxn, 0);
    const peakCajasRow = rows.reduce((best, r) => (r.cajasSemana > (best?.cajasSemana ?? -1) ? r : best), rows[0]);
    const peakMoRow = rows.reduce((best, r) => (r.totalManoObra > (best?.totalManoObra ?? -1) ? r : best), rows[0]);
    const cumplGlobal = totalCajas > 0 ? Number(((totalReales / totalCajas) * 100).toFixed(1)) : 0;
    return {
      totalCajas,
      totalReales,
      cumplGlobal,
      totalKg,
      totalTarimas: Math.round(totalTarimas),
      totalCostoMo,
      peakCajasRow,
      peakMoRow,
    };
  }, [rows]);

  const handleSaveProjection = async () => {
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      await apiRequest("/api/v1/agronomia/curvas/guardar", {
        method: "PUT",
        token: session.access_token,
        body: {
          ciclo_clave: "2026-2027",
          cultivo_codigo: activeCode,
          etiqueta_curva: CURVE_META[activeCode].label,
          plantas_base: plantasBase,
          kg_por_planta: kgPorPlanta,
          kg_por_caja: kgPorCaja,
          merma_pct: mermaPct,
          desfase_semanas: desfaseSem,
          semanas: rows.map((r, i) => ({
            semana_num: r.semanaNumOriginal,
            orden_semana: i + 1,
            cajas_proyectadas: r.cajasSemana,
            kg_proyectados: r.kgSemana,
            cajas_reales: r.cajasReales,
          })),
        },
      });
      setMsg(`Proyección oficial de ${CURVE_META[activeCode].label} guardada en base de datos.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error guardando proyección.");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRealWeek = async (semOrig: number, cajasRealesVal: number) => {
    setErr(null);
    try {
      await apiRequest("/api/v1/agronomia/curvas/real", {
        method: "PATCH",
        token: session.access_token,
        body: {
          ciclo_clave: "2026-2027",
          cultivo_codigo: activeCode,
          semana_num: semOrig,
          cajas_reales: cajasRealesVal,
        },
      });
      setMsg(`Cajas reales de semana S${String(semOrig).padStart(2, "0")} guardadas (${cajasRealesVal.toLocaleString("es-MX")} cajas).`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error guardando cosecha real.");
    }
  };

  const maxCajas = Math.max(...rows.map((r) => Math.max(r.cajasSemana, r.cajasReales)), 1);
  const maxMo = Math.max(...rows.map((r) => r.totalManoObra), plantillaActiva, 1);

  const harvestChartW = 1160;
  const harvestChartH = 330;
  const padL = 74;
  const padR = 24;
  const padT = 38;
  const padB = 42;
  const plotW = harvestChartW - padL - padR;
  const plotH = harvestChartH - padT - padB;
  const stepX = rows.length > 0 ? plotW / rows.length : plotW;

  const linePoints = rows
    .map((r, i) => {
      const cx = padL + i * stepX + stepX / 2;
      const cy = padT + plotH - (r.cajasSemana / maxCajas) * plotH;
      return `${cx.toFixed(1)},${cy.toFixed(1)}`;
    })
    .join(" ");

  const plantillaLineY = padT + plotH - (Math.min(plantillaActiva, maxMo) / maxMo) * plotH;

  return (
    <div className="space-y-5">
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {msg}
        </div>
      )}
      {err && <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">{err}</div>}

      {/* Encabezado y 4 Curvas (incluyendo Primocaña) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-700" />
              Curvas de Proyección vs. Real y Simulador de Mano de Obra (Ciclo 2026-2027)
            </h3>
            <p className="text-xs text-slate-500">
              Base: <strong>{plantasBase.toLocaleString("es-MX")} plantas</strong> · Neto post-merma ({mermaPct}%):{" "}
              <strong>{summary.totalKg.toLocaleString("es-MX")} kg</strong> ({summary.totalCajas.toLocaleString("es-MX")} cajas) · Estiba {cajasPorTarima} cajas/tarima.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(["FRAMB_CL", "FRAMB_PRIMO", "ARAND", "FRESA"] as CurveCode[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => applyCurveFromApi(k, curvasDb)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                  activeCode === k
                    ? "bg-emerald-800 text-white border-emerald-900"
                    : "bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100"
                }`}
              >
                {CURVE_META[k].short}
              </button>
            ))}
            <button
              type="button"
              onClick={handleSaveProjection}
              disabled={saving}
              className="px-3 py-1.5 rounded-xl text-xs font-extrabold bg-indigo-700 hover:bg-indigo-800 text-white inline-flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" /> {saving ? "Guardando..." : "Guardar Proyección"}
            </button>
            <button
              type="button"
              onClick={() => applyCurveFromApi(activeCode, curvasDb)}
              className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 inline-flex items-center gap-1"
              title="Restablecer desde BD"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
            <button
              type="button"
              onClick={() =>
                exportObjectsToCsv(
                  `Curva_Proy_vs_Real_${activeCode}.csv`,
                  [
                    { key: "semanaLabel", label: "Semana" },
                    { key: "pctNormalizado", label: "% Curva" },
                    { key: "kgSemana", label: "Kg Proy" },
                    { key: "cajasSemana", label: "Cajas Proy" },
                    { key: "cajasReales", label: "Cajas Reales" },
                    { key: "desviacionCajas", label: "Desviacion Cajas" },
                    { key: "cumplimientoPct", label: "% Cumplimiento" },
                    { key: "tarimasSemana", label: "Tarimas CHEP" },
                    { key: "totalManoObra", label: "Total MO Requerida" },
                  ],
                  rows as unknown as Record<string, unknown>[]
                )
              }
              className="px-3 py-1.5 rounded-xl bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-xs font-bold inline-flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
          </div>
        </div>

        {/* Selector de módulos del cultivo */}
        {modulosDelCultivo.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-bold text-slate-600 mr-1">Módulos ({parentCrop}):</span>
            <button
              type="button"
              onClick={() => {
                setSelectedModCodes(null);
                const c = curvasDb[activeCode];
                if (c?.plantas_base) setPlantasManual(c.plantas_base);
              }}
              className={`px-2 py-0.5 rounded-lg font-bold border ${
                !selectedModCodes
                  ? "bg-emerald-800 text-white border-emerald-900"
                  : "bg-white text-slate-700 border-slate-300"
              }`}
            >
              Base Oficial ({(curvasDb[activeCode]?.plantas_base ?? plantasBase).toLocaleString("es-MX")} pl.)
            </button>
            {modulosDelCultivo.map((m) => {
              const active = !selectedModCodes || selectedModCodes.includes(m.modulo_codigo);
              return (
                <button
                  key={m.modulo_codigo}
                  type="button"
                  onClick={() => toggleModulo(m.modulo_codigo)}
                  className={`px-2 py-0.5 rounded-lg font-bold border transition ${
                    active
                      ? "bg-emerald-50 text-emerald-900 border-emerald-400"
                      : "bg-slate-100 text-slate-400 border-slate-200 line-through"
                  }`}
                >
                  {m.modulo_nombre} ({(m.plantas_totales ?? 0).toLocaleString("es-MX")})
                </button>
              );
            })}
          </div>
        )}

        {/* Variables completas de proyección */}
        <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2 text-xs bg-slate-50 p-3 rounded-xl border border-slate-200">
          <label className="space-y-1">
            <span className="font-bold text-slate-600 block">Plantas</span>
            <input
              type="number"
              step="1000"
              min={1000}
              value={plantasBase}
              onChange={(e) => setPlantasManual(Math.max(1000, Number(e.target.value) || 1000))}
              className="w-full rounded-lg border px-2 py-1.5 bg-white font-mono font-bold"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-emerald-800 block">Meta Kg Neto</span>
            <input
              type="number"
              step="1000"
              min={1000}
              value={Math.round(plantasBase * kgPorPlanta * Math.max(0.1, 1 - mermaPct / 100))}
              onChange={(e) => {
                const kgNet = Math.max(1000, Number(e.target.value) || 1000);
                const factorNeto = Math.max(0.1, 1 - mermaPct / 100);
                setKgPorPlanta(Number((kgNet / (plantasBase * factorNeto)).toFixed(4)));
              }}
              className="w-full rounded-lg border border-emerald-400 px-2 py-1.5 bg-white font-mono font-bold text-emerald-950"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600 block">Kg / Planta</span>
            <input
              type="number"
              step="0.05"
              min={0.05}
              value={kgPorPlanta}
              onChange={(e) => setKgPorPlanta(Math.max(0.05, Number(e.target.value) || 0.1))}
              className="w-full rounded-lg border px-2 py-1.5 bg-white font-mono font-bold"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600 block">Kg / Caja</span>
            <input
              type="number"
              step="0.01"
              min={0.5}
              value={kgPorCaja}
              onChange={(e) => setKgPorCaja(Math.max(0.5, Number(e.target.value) || 2.04))}
              className="w-full rounded-lg border px-2 py-1.5 bg-white font-mono font-bold"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-amber-800 block">Merma (%)</span>
            <input
              type="number"
              step="0.5"
              min={0}
              max={40}
              value={mermaPct}
              onChange={(e) => setMermaPct(Math.max(0, Math.min(40, Number(e.target.value) || 0)))}
              className="w-full rounded-lg border border-amber-300 px-2 py-1.5 bg-white font-mono font-bold"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-indigo-800 block">Desfase (sem)</span>
            <input
              type="number"
              step="1"
              min={-8}
              max={8}
              value={desfaseSem}
              onChange={(e) => setDesfaseSem(Math.max(-8, Math.min(8, Number(e.target.value) || 0)))}
              className="w-full rounded-lg border border-indigo-300 px-2 py-1.5 bg-white font-mono font-bold"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600 block">Cjs/Cort/Día</span>
            <input
              type="number"
              min={1}
              value={cajasPorCortadorDia}
              onChange={(e) => setCajasPorCortadorDia(Math.max(1, Number(e.target.value) || 1))}
              className="w-full rounded-lg border px-2 py-1.5 bg-white font-mono font-bold"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600 block">Días/Sem</span>
            <input
              type="number"
              min={1}
              max={7}
              value={diasCorteSemana}
              onChange={(e) => setDiasCorteSemana(Math.min(7, Math.max(1, Number(e.target.value) || 6)))}
              className="w-full rounded-lg border px-2 py-1.5 bg-white font-mono font-bold"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600 block">Ausent. (%)</span>
            <input
              type="number"
              min={0}
              max={50}
              value={ausentismoPct}
              onChange={(e) => setAusentismoPct(Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded-lg border px-2 py-1.5 bg-white font-mono font-bold"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600 block">Costo MO/Sem</span>
            <input
              type="number"
              step="50"
              min={500}
              value={costoSemanalMo}
              onChange={(e) => setCostoSemanalMo(Math.max(500, Number(e.target.value) || 2350))}
              className="w-full rounded-lg border px-2 py-1.5 bg-white font-mono font-bold"
            />
          </label>
        </div>
      </div>

      {/* KPIs de Simulación Proyectado vs Real */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-slate-500">Proyección Total Ciclo</div>
          <div className="text-xl font-black text-emerald-900">
            {summary.totalCajas.toLocaleString("es-MX")} cajas
          </div>
          <div className="text-[11px] text-slate-500">
            {summary.totalKg.toLocaleString("es-MX")} kg · {summary.totalTarimas.toLocaleString("es-MX")} tarimas
          </div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-sky-200 shadow-xs">
          <div className="text-[11px] font-bold text-sky-700">Cosecha Real Acumulada</div>
          <div className="text-xl font-black text-sky-950">
            {summary.totalReales.toLocaleString("es-MX")} cajas
          </div>
          <div className="text-[11px] text-slate-500">
            Avance vs proyección: <strong>{summary.cumplGlobal}%</strong>
          </div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-amber-700">Semana Pico Cosecha</div>
          <div className="text-xl font-black text-slate-900">
            {summary.peakCajasRow?.semanaLabel}: {(summary.peakCajasRow?.cajasSemana ?? 0).toLocaleString("es-MX")}
          </div>
          <div className="text-[11px] text-slate-500">
            {summary.peakCajasRow?.tarimasSemana ?? 0} tarimas ({summary.peakCajasRow?.pctNormalizado ?? 0}%)
          </div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-indigo-700">Pico Mano de Obra</div>
          <div className="text-xl font-black text-indigo-950">
            {summary.peakMoRow?.totalManoObra ?? 0} personas
          </div>
          <div className="text-[11px] text-slate-500">
            Brecha RH: +{summary.peakMoRow?.brechaPlantilla ?? 0} (Activos: {plantillaActiva})
          </div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-slate-600">Flujo Nómina (Curva + Fija)</div>
          <div className="text-xl font-black text-slate-900">
            ${((summary.totalCostoMo + costoSemanalFijoAutorizado * rows.length) / 1_000_000).toFixed(2)}M
          </div>
          <div className="text-[11px] text-slate-500">
            Fija aut. ({plazasAutorizadas} plz): ${costoSemanalFijoAutorizado.toLocaleString("es-MX")}/sem
          </div>
        </div>
      </div>

      {/* GRÁFICOS APILADOS VERTICALMENTE (UNO ARRIBA DEL OTRO, ANCHO COMPLETO Y NÚMEROS GRANDES) */}
      <div className="space-y-5">
        {/* Gráfico 1: Proyectado vs Real */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-emerald-700" />
              Curva Semanal Proyectada vs. Real (Cajas) — {CURVE_META[activeCode].label}
            </h4>
            <div className="flex items-center gap-3 text-xs font-bold">
              <span className="flex items-center gap-1.5 text-emerald-700">
                <span className="w-3 h-3 rounded-xs bg-emerald-500 inline-block" /> Proyectado
              </span>
              <span className="flex items-center gap-1.5 text-sky-700">
                <span className="w-3 h-3 rounded-xs bg-sky-600 inline-block" /> Real Capturado
              </span>
              {hoveredWeek !== null && rows[hoveredWeek] && (
                <span className="px-2.5 py-0.5 rounded-lg bg-emerald-100 text-emerald-950">
                  {rows[hoveredWeek].semanaLabel}: Proy {rows[hoveredWeek].cajasSemana.toLocaleString("es-MX")} · Real{" "}
                  {rows[hoveredWeek].cajasReales.toLocaleString("es-MX")}
                </span>
              )}
            </div>
          </div>
          <div className="overflow-x-auto">
            <svg viewBox={`0 0 ${harvestChartW} ${harvestChartH}`} className="w-full min-w-[820px] h-80">
              {[0.25, 0.5, 0.75, 1].map((frac) => {
                const y = padT + plotH - frac * plotH;
                return (
                  <g key={frac}>
                    <line x1={padL} y1={y} x2={harvestChartW - padR} y2={y} stroke="#e2e8f0" strokeDasharray="4 4" />
                    <text x={padL - 10} y={y + 5} textAnchor="end" fontSize="13" fontWeight="600" fill="#475569">
                      {Math.round(maxCajas * frac).toLocaleString("es-MX")}
                    </text>
                  </g>
                );
              })}

              {rows.map((r, i) => {
                const hasReal = r.cajasReales > 0;
                const barW = Math.max(12, stepX * (hasReal ? 0.38 : 0.58));
                const centerX = padL + i * stepX + stepX / 2;
                const xProy = hasReal ? centerX - barW - 1 : centerX - barW / 2;
                const hProy = (r.cajasSemana / maxCajas) * plotH;
                const yProy = padT + plotH - hProy;
                const hReal = (r.cajasReales / maxCajas) * plotH;
                const yReal = padT + plotH - hReal;
                const isPeak = r.idx === summary.peakCajasRow?.idx;
                return (
                  <g
                    key={r.semanaLabel + "-" + i}
                    onMouseEnter={() => setHoveredWeek(i)}
                    onMouseLeave={() => setHoveredWeek(null)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={xProy}
                      y={yProy}
                      width={barW}
                      height={hProy}
                      rx={4}
                      fill={isPeak ? "#d97706" : "#10b981"}
                      opacity={0.88}
                    />
                    {hasReal && (
                      <rect
                        x={centerX + 1}
                        y={yReal}
                        width={barW}
                        height={hReal}
                        rx={4}
                        fill="#0284c7"
                      />
                    )}
                    <text
                      x={centerX}
                      y={Math.max(16, Math.min(yProy, hasReal ? yReal : yProy) - 8)}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="700"
                      fill={isPeak ? "#b45309" : "#064e3b"}
                    >
                      {r.cajasSemana >= 1000
                        ? `${(r.cajasSemana / 1000).toFixed(1)}k`
                        : r.cajasSemana.toLocaleString("es-MX")}
                    </text>
                    <text
                      x={centerX}
                      y={harvestChartH - 12}
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="700"
                      fill={isPeak ? "#b45309" : "#334155"}
                    >
                      {r.semanaLabel}
                    </text>
                  </g>
                );
              })}

              <polyline fill="none" stroke="#065f46" strokeWidth="2.5" points={linePoints} />
            </svg>
          </div>
        </div>

        {/* Gráfico 2: Demanda Semanal de Mano de Obra */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Users className="w-5 h-5 text-indigo-700" />
              Demanda Semanal de Mano de Obra vs Plantilla Activa ({plantillaActiva})
            </h4>
            <div className="flex items-center gap-3 text-xs font-bold">
              <span className="flex items-center gap-1.5 text-indigo-700">
                <span className="w-3 h-3 rounded-xs bg-indigo-600 inline-block" /> Cortadores
              </span>
              <span className="flex items-center gap-1.5 text-amber-700">
                <span className="w-3 h-3 rounded-xs bg-amber-500 inline-block" /> Apoyo + Colchón
              </span>
              <span className="flex items-center gap-1.5 text-rose-700">
                <span className="w-4 h-0.5 bg-rose-600 inline-block" /> Plantilla RH ({plantillaActiva})
              </span>
            </div>
          </div>
          <div className="overflow-x-auto">
            <svg viewBox={`0 0 ${harvestChartW} ${harvestChartH}`} className="w-full min-w-[820px] h-80">
              {[0.25, 0.5, 0.75, 1].map((frac) => {
                const y = padT + plotH - frac * plotH;
                return (
                  <g key={frac}>
                    <line x1={padL} y1={y} x2={harvestChartW - padR} y2={y} stroke="#e2e8f0" strokeDasharray="4 4" />
                    <text x={padL - 10} y={y + 5} textAnchor="end" fontSize="13" fontWeight="600" fill="#475569">
                      {Math.round(maxMo * frac)}
                    </text>
                  </g>
                );
              })}

              {rows.map((r, i) => {
                const barW = Math.max(14, stepX * 0.56);
                const x = padL + i * stepX + (stepX - barW) / 2;
                const hCort = (r.cortadoresBase / maxMo) * plotH;
                const hExtra = ((r.personalApoyo + r.colchonAusentismo) / maxMo) * plotH;
                const yCort = padT + plotH - hCort;
                const yExtra = yCort - hExtra;
                return (
                  <g key={r.semanaLabel + "-mo-" + i}>
                    <rect x={x} y={yCort} width={barW} height={hCort} rx={3} fill="#4f46e5" />
                    <rect x={x} y={yExtra} width={barW} height={hExtra} rx={3} fill="#f59e0b" />
                    <text
                      x={padL + i * stepX + stepX / 2}
                      y={Math.max(16, yExtra - 8)}
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="800"
                      fill="#1e1b4b"
                    >
                      {r.totalManoObra}
                    </text>
                    <text
                      x={padL + i * stepX + stepX / 2}
                      y={harvestChartH - 12}
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="700"
                      fill="#334155"
                    >
                      {r.semanaLabel}
                    </text>
                  </g>
                );
              })}

              <line
                x1={padL}
                y1={plantillaLineY}
                x2={harvestChartW - padR}
                y2={plantillaLineY}
                stroke="#e11d48"
                strokeWidth="2.5"
                strokeDasharray="8 5"
              />
            </svg>
          </div>
        </div>
      </div>

      {/* Tabla Semanal Editable: Proyección vs Real */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b flex items-center justify-between">
          <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Calculator className="w-4 h-4 text-emerald-700" />
            Detalle Semanal — Proyectado vs. Real (Edita % de curva o captura Cajas Reales semana a semana)
          </h4>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
              <tr>
                <th className="px-3 py-2">Sem</th>
                <th className="px-3 py-2">Peso (%)</th>
                <th className="px-3 py-2 text-right">Kg Proy</th>
                <th className="px-3 py-2 text-right">Cajas Proy</th>
                <th className="px-3 py-2 text-right">Cajas Reales</th>
                <th className="px-3 py-2 text-right">Desviación</th>
                <th className="px-3 py-2 text-right">Tarimas</th>
                <th className="px-3 py-2 text-right">Total MO</th>
                <th className="px-3 py-2 text-right">Brecha RH</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.semanaLabel + "-" + r.idx} className="hover:bg-slate-50">
                  <td className="px-3 py-1.5 font-mono font-bold text-slate-900">{r.semanaLabel}</td>
                  <td className="px-3 py-1.5">
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={100}
                      value={curvaWeights[r.idx] ?? 0}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        setCurvaWeights((prev) => prev.map((x, idx) => (idx === r.idx ? val : x)));
                      }}
                      className="w-16 rounded border border-slate-300 px-1.5 py-0.5 text-xs font-mono bg-white"
                    />
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono">{r.kgSemana.toLocaleString("es-MX")}</td>
                  <td className="px-3 py-1.5 text-right font-mono font-bold text-emerald-800">
                    {r.cajasSemana.toLocaleString("es-MX")}
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <input
                      type="number"
                      step="1"
                      min={0}
                      value={realesByWeek[r.semanaNumOriginal] ?? 0}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        setRealesByWeek((prev) => ({ ...prev, [r.semanaNumOriginal]: val }));
                      }}
                      onBlur={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        void handleSaveRealWeek(r.semanaNumOriginal, val);
                      }}
                      className="w-20 rounded border border-sky-300 px-1.5 py-0.5 text-xs font-mono font-bold text-sky-900 bg-sky-50/40 text-right"
                    />
                  </td>
                  <td
                    className={`px-3 py-1.5 text-right font-mono font-bold ${
                      r.cajasReales === 0
                        ? "text-slate-400"
                        : r.desviacionCajas >= 0
                        ? "text-emerald-700"
                        : "text-rose-700"
                    }`}
                  >
                    {r.cajasReales === 0
                      ? "—"
                      : `${r.desviacionCajas >= 0 ? "+" : ""}${r.desviacionCajas.toLocaleString("es-MX")} (${r.cumplimientoPct}%)`}
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono">{r.tarimasSemana}</td>
                  <td className="px-3 py-1.5 text-right font-mono font-black text-slate-900">{r.totalManoObra}</td>
                  <td className="px-3 py-1.5 text-right">
                    {r.brechaPlantilla > 0 ? (
                      <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-900 font-bold text-[10px]">
                        +{r.brechaPlantilla}
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 font-bold text-[10px]">
                        Cubierto
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Referencia Histórica 2022–2026 (PLANTA GLOBAL) */}
      {historico.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b flex items-center justify-between">
            <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <History className="w-4 h-4 text-emerald-700" />
              Referencia Histórica Ciclos 2022–2026 (PLANTA GLOBAL — Caña Larga + Primocaña)
            </h4>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                <tr>
                  <th className="px-3 py-2">Ciclo</th>
                  <th className="px-3 py-2 text-right">Plantas</th>
                  <th className="px-3 py-2 text-right">Precio Pl. USD</th>
                  <th className="px-3 py-2 text-right">Caña Larga Real</th>
                  <th className="px-3 py-2 text-right">Primocaña Real</th>
                  <th className="px-3 py-2 text-right">Total Cajas</th>
                  <th className="px-3 py-2">Notas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {historico.map((h) => (
                  <tr key={h.ciclo} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono font-bold text-emerald-900">{h.ciclo}</td>
                    <td className="px-3 py-2 text-right font-mono">{h.plantas_frambuesa.toLocaleString("es-MX")}</td>
                    <td className="px-3 py-2 text-right font-mono">${h.precio_planta_usd.toFixed(2)}</td>
                    <td className="px-3 py-2 text-right font-mono font-bold">{h.cajas_cana_larga_real.toLocaleString("es-MX")}</td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-indigo-800">{h.cajas_primocana_real.toLocaleString("es-MX")}</td>
                    <td className="px-3 py-2 text-right font-mono font-black text-slate-900">
                      {(h.cajas_cana_larga_real + h.cajas_primocana_real).toLocaleString("es-MX")}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{h.notas}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
