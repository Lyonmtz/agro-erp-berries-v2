import React, { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Calculator,
  Download,
  RotateCcw,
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

interface CropPreset {
  label: string;
  kgPorPlanta: number;
  kgPorCaja: number;
  cajasPorCortadorDia: number;
  semanaInicio: number;
  curvaPct: number[]; // Suma = 100
}

const CROP_PRESETS: Record<string, CropPreset> = {
  FRAMB: {
    label: "Frambuesa Long Cane (16 sem)",
    kgPorPlanta: 0.95,
    kgPorCaja: 2.04,
    cajasPorCortadorDia: 16,
    semanaInicio: 42,
    curvaPct: [1.5, 3.0, 5.5, 8.0, 10.5, 12.5, 13.0, 11.5, 9.5, 7.5, 5.5, 4.0, 3.0, 2.2, 1.6, 1.2],
  },
  ARAND: {
    label: "Arándano Azra Blue (18 sem)",
    kgPorPlanta: 1.0,
    kgPorCaja: 2.04,
    cajasPorCortadorDia: 20,
    semanaInicio: 48,
    curvaPct: [1.0, 2.0, 3.5, 5.0, 7.0, 9.0, 10.5, 11.5, 11.0, 9.5, 8.0, 6.5, 5.0, 3.8, 2.7, 1.8, 1.2, 1.0],
  },
  FRESA: {
    label: "Fresa Victor (20 sem)",
    kgPorPlanta: 0.65,
    kgPorCaja: 3.63,
    cajasPorCortadorDia: 14,
    semanaInicio: 44,
    curvaPct: [1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.0, 8.5, 8.0, 7.5, 7.0, 6.5, 5.5, 4.5, 4.0, 3.0, 2.5, 2.0, 1.5],
  },
};

interface WeekRow {
  idx: number;
  semanaLabel: string;
  pctNormalizado: number;
  kgSemana: number;
  cajasSemana: number;
  tarimasSemana: number;
  cortadoresBase: number;
  colchonAusentismo: number;
  personalApoyo: number;
  totalManoObra: number;
  brechaPlantilla: number;
  costoMoMxn: number;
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
  const initialCrop = cultivoFilter && CROP_PRESETS[cultivoFilter] ? cultivoFilter : "FRAMB";
  const [presetKey, setPresetKey] = useState<string>(initialCrop);

  const [kgPorPlanta, setKgPorPlanta] = useState<number>(CROP_PRESETS[initialCrop].kgPorPlanta);
  const [kgPorCaja, setKgPorCaja] = useState<number>(CROP_PRESETS[initialCrop].kgPorCaja);
  const [cajasPorCortadorDia, setCajasPorCortadorDia] = useState<number>(
    CROP_PRESETS[initialCrop].cajasPorCortadorDia
  );
  const [diasCorteSemana, setDiasCorteSemana] = useState<number>(6);
  const [ausentismoPct, setAusentismoPct] = useState<number>(10);
  const [ratioApoyo, setRatioApoyo] = useState<number>(8);
  const [costoSemanalMo, setCostoSemanalMo] = useState<number>(2650);
  const [semanaInicio, setSemanaInicio] = useState<number>(CROP_PRESETS[initialCrop].semanaInicio);
  const [curvaWeights, setCurvaWeights] = useState<number[]>([...CROP_PRESETS[initialCrop].curvaPct]);
  const [plantillaActiva, setPlantillaActiva] = useState<number>(0);
  const [plazasAutorizadas, setPlazasAutorizadas] = useState<number>(0);
  const [costoSemanalFijoAutorizado, setCostoSemanalFijoAutorizado] = useState<number>(0);
  const [hoveredWeek, setHoveredWeek] = useState<number | null>(null);
  const [selectedModCodes, setSelectedModCodes] = useState<string[] | null>(null);

  // Filtrar estrictamente los módulos del cultivo activo (nunca mezclar plantas de los 3 cultivos)
  const modulosDelCultivo = useMemo(
    () => modulos.filter((m) => m.cultivo_codigo === presetKey),
    [modulos, presetKey]
  );

  const modulosActivos = useMemo(() => {
    if (!selectedModCodes) return modulosDelCultivo;
    return modulosDelCultivo.filter((m) => selectedModCodes.includes(m.modulo_codigo));
  }, [modulosDelCultivo, selectedModCodes]);

  // Sincronizar preset si cambia el filtro superior de cultivo
  useEffect(() => {
    if (cultivoFilter && CROP_PRESETS[cultivoFilter]) {
      applyPreset(cultivoFilter);
    }
  }, [cultivoFilter]);

  // Consultar plantilla activa real + plantilla autorizada presupuestada de RH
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
      .catch(() => {
        // silencioso offline
      });
    return () => {
      active = false;
    };
  }, [session.access_token]);

  const applyPreset = (key: string) => {
    const p = CROP_PRESETS[key] ?? CROP_PRESETS.FRAMB;
    setPresetKey(key);
    setSelectedModCodes(null);
    setKgPorPlanta(p.kgPorPlanta);
    setKgPorCaja(p.kgPorCaja);
    setCajasPorCortadorDia(p.cajasPorCortadorDia);
    setSemanaInicio(p.semanaInicio);
    setCurvaWeights([...p.curvaPct]);
  };

  const toggleModulo = (cod: string) => {
    const current = selectedModCodes ?? modulosDelCultivo.map((m) => m.modulo_codigo);
    if (current.includes(cod)) {
      if (current.length === 1) return; // dejar al menos 1 módulo
      setSelectedModCodes(current.filter((c) => c !== cod));
    } else {
      setSelectedModCodes([...current, cod]);
    }
  };

  const plantasBase = useMemo(() => {
    const sum = modulosActivos.reduce((acc, m) => acc + (m.plantas_totales ?? 0), 0);
    return sum > 0 ? sum : 66000;
  }, [modulosActivos]);

  const cajasPorTarima = useMemo(() => {
    const first = modulosActivos.find((m) => m.cajas_por_tarima > 0);
    return first?.cajas_por_tarima ?? 240;
  }, [modulosActivos]);

  const rows: WeekRow[] = useMemo(() => {
    const weightSum = curvaWeights.reduce((a, b) => a + Math.max(0, b), 0) || 1;
    const totalKgCiclo = plantasBase * kgPorPlanta;
    const cajasPorCortadorSem = Math.max(1, cajasPorCortadorDia * diasCorteSemana);

    return curvaWeights.map((w, idx) => {
      const semNum = ((semanaInicio - 1 + idx) % 52) + 1;
      const pctNorm = (Math.max(0, w) / weightSum) * 100;
      const kgSem = (totalKgCiclo * pctNorm) / 100;
      const cajasSem = kgPorCaja > 0 ? kgSem / kgPorCaja : 0;
      const tarimasSem = cajasPorTarima > 0 ? cajasSem / cajasPorTarima : 0;
      const cortBase = Math.ceil(cajasSem / cajasPorCortadorSem);
      const colchon = Math.ceil((cortBase * ausentismoPct) / 100);
      const apoyo = ratioApoyo > 0 ? Math.ceil(cortBase / ratioApoyo) : 0;
      const totalMo = cortBase + colchon + apoyo;
      const brecha = Math.max(0, totalMo - plantillaActiva);
      const costoMo = totalMo * costoSemanalMo;

      return {
        idx,
        semanaLabel: `S${String(semNum).padStart(2, "0")}`,
        pctNormalizado: Number(pctNorm.toFixed(1)),
        kgSemana: Math.round(kgSem),
        cajasSemana: Math.round(cajasSem),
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
    plantasBase,
    kgPorPlanta,
    kgPorCaja,
    cajasPorTarima,
    cajasPorCortadorDia,
    diasCorteSemana,
    ausentismoPct,
    ratioApoyo,
    plantillaActiva,
    costoSemanalMo,
    semanaInicio,
  ]);

  const summary = useMemo(() => {
    const totalCajas = rows.reduce((a, r) => a + r.cajasSemana, 0);
    const totalKg = rows.reduce((a, r) => a + r.kgSemana, 0);
    const totalTarimas = rows.reduce((a, r) => a + r.tarimasSemana, 0);
    const totalCostoMo = rows.reduce((a, r) => a + r.costoMoMxn, 0);
    const peakCajasRow = rows.reduce((best, r) => (r.cajasSemana > best.cajasSemana ? r : best), rows[0]);
    const peakMoRow = rows.reduce((best, r) => (r.totalManoObra > best.totalManoObra ? r : best), rows[0]);
    return {
      totalCajas,
      totalKg,
      totalTarimas: Math.round(totalTarimas),
      totalCostoMo,
      peakCajasRow,
      peakMoRow,
    };
  }, [rows]);

  const maxCajas = Math.max(...rows.map((r) => r.cajasSemana), 1);
  const maxMo = Math.max(...rows.map((r) => r.totalManoObra), plantillaActiva, 1);

  // Construir polilínea SVG para curva de cosecha (ancho completo, tipografía grande y legible)
  const harvestChartW = 1120;
  const harvestChartH = 320;
  const padL = 72;
  const padR = 24;
  const padT = 36;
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

  const areaPoints =
    rows.length > 0
      ? `${(padL + stepX / 2).toFixed(1)},${(padT + plotH).toFixed(1)} ${linePoints} ${(
          padL +
          (rows.length - 1) * stepX +
          stepX / 2
        ).toFixed(1)},${(padT + plotH).toFixed(1)}`
      : "";

  const plantillaLineY = padT + plotH - (Math.min(plantillaActiva, maxMo) / maxMo) * plotH;

  return (
    <div className="space-y-5">
      {/* Encabezado y Presets por Cultivo */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-700" />
              Curvas de Cosecha y Simulador de Mano de Obra por Semana
            </h3>
            <p className="text-xs text-slate-500">
              Calculado solo sobre <strong>{plantasBase.toLocaleString("es-MX")} plantas</strong> en{" "}
              <strong>{modulosActivos.length} de {modulosDelCultivo.length} módulos de {presetKey}</strong> · Total{" "}
              <strong>{Math.round(plantasBase * kgPorPlanta).toLocaleString("es-MX")} kg</strong> · Estiba {cajasPorTarima} cajas/tarima.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {Object.entries(CROP_PRESETS).map(([k, p]) => (
              <button
                key={k}
                type="button"
                onClick={() => applyPreset(k)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                  presetKey === k
                    ? "bg-emerald-800 text-white border-emerald-900"
                    : "bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100"
                }`}
              >
                {p.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => applyPreset(presetKey)}
              className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 inline-flex items-center gap-1"
              title="Restablecer curva"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
            <button
              type="button"
              onClick={() =>
                exportObjectsToCsv(
                  `Simulador_Cosecha_MO_${presetKey}.csv`,
                  [
                    { key: "semanaLabel", label: "Semana" },
                    { key: "pctNormalizado", label: "% Curva" },
                    { key: "kgSemana", label: "Kg Proyectados" },
                    { key: "cajasSemana", label: "Cajas Proyectadas" },
                    { key: "tarimasSemana", label: "Tarimas CHEP" },
                    { key: "cortadoresBase", label: "Cortadores Base" },
                    { key: "colchonAusentismo", label: "Colchon Ausentismo" },
                    { key: "personalApoyo", label: "Personal Apoyo" },
                    { key: "totalManoObra", label: "Total MO Requerida" },
                    { key: "brechaPlantilla", label: "Brecha vs Plantilla" },
                    { key: "costoMoMxn", label: "Costo MO Est MXN" },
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

        {/* Selector de módulos del cultivo activo */}
        {modulosDelCultivo.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-bold text-slate-600 mr-1">Módulos incluidos ({presetKey}):</span>
            <button
              type="button"
              onClick={() => setSelectedModCodes(null)}
              className={`px-2 py-0.5 rounded-lg font-bold border ${
                !selectedModCodes
                  ? "bg-emerald-800 text-white border-emerald-900"
                  : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
              }`}
            >
              Todos ({modulosDelCultivo.length})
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
                  {m.modulo_nombre} ({(m.plantas_totales ?? 0).toLocaleString("es-MX")} pl.)
                </button>
              );
            })}
          </div>
        )}

        {/* Parámetros del Simulador */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-2.5 text-xs bg-slate-50 p-3 rounded-xl border border-slate-200">
          <label className="space-y-1">
            <span className="font-bold text-emerald-800 block">Meta Total Kg</span>
            <input
              type="number"
              step="1000"
              min={1000}
              value={Math.round(plantasBase * kgPorPlanta)}
              onChange={(e) => {
                const kgTot = Math.max(1000, Number(e.target.value) || 1000);
                setKgPorPlanta(Number((kgTot / Math.max(1, plantasBase)).toFixed(4)));
              }}
              className="w-full rounded-lg border border-emerald-400 px-2 py-1.5 bg-white font-mono font-bold text-emerald-950"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600 block">Kg / Planta</span>
            <input
              type="number"
              step="0.05"
              min={0.1}
              value={kgPorPlanta}
              onChange={(e) => setKgPorPlanta(Math.max(0.05, Number(e.target.value) || 0.1))}
              className="w-full rounded-lg border px-2 py-1.5 bg-white font-bold"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600 block">Kg / Caja</span>
            <input
              type="number"
              step="0.01"
              min={0.5}
              value={kgPorCaja}
              onChange={(e) => setKgPorCaja(Math.max(0.5, Number(e.target.value) || 1))}
              className="w-full rounded-lg border px-2 py-1.5 bg-white font-bold"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600 block">Cajas / Cort. / Día</span>
            <input
              type="number"
              min={1}
              value={cajasPorCortadorDia}
              onChange={(e) => setCajasPorCortadorDia(Math.max(1, Number(e.target.value) || 1))}
              className="w-full rounded-lg border px-2 py-1.5 bg-white font-bold"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600 block">Días Corte / Sem</span>
            <input
              type="number"
              min={1}
              max={7}
              value={diasCorteSemana}
              onChange={(e) => setDiasCorteSemana(Math.min(7, Math.max(1, Number(e.target.value) || 6)))}
              className="w-full rounded-lg border px-2 py-1.5 bg-white font-bold"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600 block">Ausentismo (%)</span>
            <input
              type="number"
              min={0}
              max={50}
              value={ausentismoPct}
              onChange={(e) => setAusentismoPct(Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded-lg border px-2 py-1.5 bg-white font-bold"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600 block">1 Apoyo c/ N Cort.</span>
            <input
              type="number"
              min={1}
              max={30}
              value={ratioApoyo}
              onChange={(e) => setRatioApoyo(Math.max(1, Number(e.target.value) || 8))}
              className="w-full rounded-lg border px-2 py-1.5 bg-white font-bold"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600 block">Costo MO / Sem</span>
            <input
              type="number"
              step="50"
              min={500}
              value={costoSemanalMo}
              onChange={(e) => setCostoSemanalMo(Math.max(500, Number(e.target.value) || 2350))}
              className="w-full rounded-lg border px-2 py-1.5 bg-white font-bold"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600 block">Sem. Inicio (1–52)</span>
            <input
              type="number"
              min={1}
              max={52}
              value={semanaInicio}
              onChange={(e) => setSemanaInicio(Math.min(52, Math.max(1, Number(e.target.value) || 1)))}
              className="w-full rounded-lg border px-2 py-1.5 bg-white font-bold"
            />
          </label>
        </div>
      </div>

      {/* KPIs de Simulación */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-slate-500">Potencial Total Ciclo</div>
          <div className="text-xl font-black text-emerald-900">
            {summary.totalCajas.toLocaleString("es-MX")} cajas
          </div>
          <div className="text-[11px] text-slate-500">
            {(summary.totalKg / 1000).toFixed(1)} ton · {summary.totalTarimas.toLocaleString("es-MX")} tarimas
          </div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-amber-700">Semana Pico Cosecha</div>
          <div className="text-xl font-black text-slate-900">
            {summary.peakCajasRow?.semanaLabel}: {summary.peakCajasRow?.cajasSemana.toLocaleString("es-MX")}
          </div>
          <div className="text-[11px] text-slate-500">
            {summary.peakCajasRow?.tarimasSemana} tarimas CHEP ({summary.peakCajasRow?.pctNormalizado}%)
          </div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-indigo-700">Pico Mano de Obra</div>
          <div className="text-xl font-black text-indigo-950">
            {summary.peakMoRow?.totalManoObra} personas
          </div>
          <div className="text-[11px] text-slate-500">
            {summary.peakMoRow?.cortadoresBase} cort. + {summary.peakMoRow?.personalApoyo} apoyo + {summary.peakMoRow?.colchonAusentismo} colchón
          </div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-rose-700">Brecha vs Plantilla RH</div>
          <div className="text-xl font-black text-rose-900">
            +{summary.peakMoRow?.brechaPlantilla ?? 0} por contratar
          </div>
          <div className="text-[11px] text-slate-500">Plantilla activa actual: {plantillaActiva}</div>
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
        {/* Gráfico 1: Curva de Potencial de Cosecha */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-emerald-700" />
              Curva Semanal de Potencial de Cosecha (Cajas) — {CROP_PRESETS[presetKey]?.label ?? presetKey}
            </h4>
            {hoveredWeek !== null && rows[hoveredWeek] ? (
              <span className="text-xs font-bold px-3 py-1 rounded-lg bg-emerald-100 text-emerald-950">
                {rows[hoveredWeek].semanaLabel}: {rows[hoveredWeek].cajasSemana.toLocaleString("es-MX")} cajas ·{" "}
                {rows[hoveredWeek].kgSemana.toLocaleString("es-MX")} kg ({rows[hoveredWeek].tarimasSemana} tar.)
              </span>
            ) : (
              <span className="text-xs font-semibold text-slate-500">
                Total: {summary.totalKg.toLocaleString("es-MX")} kg ({summary.totalCajas.toLocaleString("es-MX")} cajas)
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <svg viewBox={`0 0 ${harvestChartW} ${harvestChartH}`} className="w-full min-w-[780px] h-80">
              {/* Líneas guía horizontales */}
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

              {/* Área sombreada */}
              <polygon points={areaPoints} fill="rgba(16, 185, 129, 0.14)" />

              {/* Barras + etiquetas de valor arriba de cada barra */}
              {rows.map((r, i) => {
                const barW = Math.max(18, stepX * 0.6);
                const x = padL + i * stepX + (stepX - barW) / 2;
                const h = (r.cajasSemana / maxCajas) * plotH;
                const y = padT + plotH - h;
                const isPeak = r.idx === summary.peakCajasRow?.idx;
                return (
                  <g
                    key={r.semanaLabel}
                    onMouseEnter={() => setHoveredWeek(i)}
                    onMouseLeave={() => setHoveredWeek(null)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={x}
                      y={y}
                      width={barW}
                      height={h}
                      rx={5}
                      fill={isPeak ? "#d97706" : hoveredWeek === i ? "#047857" : "#10b981"}
                      opacity={0.88}
                    />
                    <text
                      x={padL + i * stepX + stepX / 2}
                      y={Math.max(16, y - 8)}
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="700"
                      fill={isPeak ? "#b45309" : "#064e3b"}
                    >
                      {r.cajasSemana.toLocaleString("es-MX")}
                    </text>
                    <text
                      x={padL + i * stepX + stepX / 2}
                      y={harvestChartH - 12}
                      textAnchor="middle"
                      fontSize="13"
                      fontWeight="700"
                      fill={isPeak ? "#b45309" : "#334155"}
                    >
                      {r.semanaLabel}
                    </text>
                  </g>
                );
              })}

              {/* Línea de curva */}
              <polyline fill="none" stroke="#065f46" strokeWidth="3" points={linePoints} />
            </svg>
          </div>
        </div>

        {/* Gráfico 2: Demanda Semanal de Mano de Obra vs Plantilla Actual */}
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
            <svg viewBox={`0 0 ${harvestChartW} ${harvestChartH}`} className="w-full min-w-[780px] h-80">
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
                const barW = Math.max(18, stepX * 0.6);
                const x = padL + i * stepX + (stepX - barW) / 2;
                const hCort = (r.cortadoresBase / maxMo) * plotH;
                const hExtra = ((r.personalApoyo + r.colchonAusentismo) / maxMo) * plotH;
                const yCort = padT + plotH - hCort;
                const yExtra = yCort - hExtra;
                return (
                  <g key={r.semanaLabel}>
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
                      fontSize="13"
                      fontWeight="700"
                      fill="#334155"
                    >
                      {r.semanaLabel}
                    </text>
                  </g>
                );
              })}

              {/* Línea de plantilla activa actual */}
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

      {/* Tabla Semanal Editable (Ajuste fino de curva % + Brecha de Contratación) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b flex items-center justify-between">
          <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Calculator className="w-4 h-4 text-emerald-700" />
            Detalle Semanal (Edita el peso % de cualquier semana para simular escenarios)
          </h4>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
              <tr>
                <th className="px-3 py-2">Sem</th>
                <th className="px-3 py-2">Peso Curva (%)</th>
                <th className="px-3 py-2 text-right">Kg Est.</th>
                <th className="px-3 py-2 text-right">Cajas</th>
                <th className="px-3 py-2 text-right">Tarimas</th>
                <th className="px-3 py-2 text-right">Cortadores</th>
                <th className="px-3 py-2 text-right">Apoyo + Colchón</th>
                <th className="px-3 py-2 text-right">Total MO</th>
                <th className="px-3 py-2 text-right">Brecha RH</th>
                <th className="px-3 py-2 text-right">Costo MO Est.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.semanaLabel} className="hover:bg-slate-50">
                  <td className="px-3 py-1.5 font-mono font-bold text-slate-900">{r.semanaLabel}</td>
                  <td className="px-3 py-1.5">
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={100}
                      value={curvaWeights[r.idx]}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        setCurvaWeights((prev) => prev.map((x, idx) => (idx === r.idx ? val : x)));
                      }}
                      className="w-16 rounded border border-slate-300 px-1.5 py-0.5 text-xs font-mono bg-white"
                    />
                    <span className="text-[10px] text-slate-400 ml-1">({r.pctNormalizado}%)</span>
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono">{r.kgSemana.toLocaleString("es-MX")}</td>
                  <td className="px-3 py-1.5 text-right font-mono font-bold text-emerald-800">
                    {r.cajasSemana.toLocaleString("es-MX")}
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono">{r.tarimasSemana}</td>
                  <td className="px-3 py-1.5 text-right font-mono font-bold text-indigo-800">{r.cortadoresBase}</td>
                  <td className="px-3 py-1.5 text-right font-mono text-amber-700">
                    +{r.personalApoyo + r.colchonAusentismo}
                  </td>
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
                  <td className="px-3 py-1.5 text-right font-mono">
                    ${r.costoMoMxn.toLocaleString("es-MX")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
