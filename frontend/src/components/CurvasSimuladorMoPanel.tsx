import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Calculator,
  CheckCircle2,
  Download,
  History,
  RefreshCw,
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

type CurveCode = "CONSOLIDADO" | "FRAMB_CL" | "FRAMB_PRIMO" | "ARAND" | "FRESA";
type SingleCurveCode = "FRAMB_CL" | "FRAMB_PRIMO" | "ARAND" | "FRESA";

const WEEK_MONTHS: Record<number, string> = {
  1: "Ene", 2: "Ene", 3: "Ene", 4: "Ene",
  5: "Feb", 6: "Feb", 7: "Feb", 8: "Feb",
  9: "Mar", 10: "Mar", 11: "Mar", 12: "Mar", 13: "Mar",
  14: "Abr", 15: "Abr", 16: "Abr", 17: "Abr",
  18: "May", 19: "May", 20: "May", 21: "May", 22: "May",
  23: "Jun", 24: "Jun", 25: "Jun", 26: "Jun",
  27: "Jul", 28: "Jul", 29: "Jul", 30: "Jul", 31: "Jul",
  32: "Ago", 33: "Ago", 34: "Ago", 35: "Ago",
  36: "Sep", 37: "Sep", 38: "Sep", 39: "Sep",
  40: "Oct", 41: "Oct", 42: "Oct", 43: "Oct", 44: "Oct",
  45: "Nov", 46: "Nov", 47: "Nov", 48: "Nov",
  49: "Dic", 50: "Dic", 51: "Dic", 52: "Dic", 53: "Dic",
};

const CYCLE_TIMELINE_WEEKS: number[] = [
  45, 46, 47, 48, 49, 50, 51, 52,
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
];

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

interface VentanaPrecioFijo {
  contrato_id: string;
  codigo_contrato: string;
  comercializador_nombre: string;
  cultivo_codigo: string;
  moneda: string;
  precio_fijo_caja: number;
  semanas_num: number[];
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
  SingleCurveCode,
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
    cultivoFilter === "ARAND"
      ? "ARAND"
      : cultivoFilter === "FRESA"
      ? "FRESA"
      : cultivoFilter === "FRAMB"
      ? "FRAMB_CL"
      : "CONSOLIDADO";

  const [cicloClave] = useState<string>("2026-2027");
  const [activeCode, setActiveCode] = useState<CurveCode>(initialCurve);
  const [curvasDb, setCurvasDb] = useState<Record<string, CurvaApi>>({});
  const [ventanasDb, setVentanasDb] = useState<VentanaPrecioFijo[]>([]);
  const [ventanaPrecioUsd, setVentanaPrecioUsd] = useState<number>(19.0);
  const [ventanaSemIni, setVentanaSemIni] = useState<number>(1);
  const [ventanaSemFin, setVentanaSemFin] = useState<number>(12);
  const [ventanaContratoCod, setVentanaContratoCod] = useState<string>("MPL-FRAMB-2026-2027");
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
  const [primoRatioPct, setPrimoRatioPct] = useState<number>(50);
  const [primoOffsetWeeks, setPrimoOffsetWeeks] = useState<number>(17);
  const [saving, setSaving] = useState(false);
  const [syncingCampo, setSyncingCampo] = useState(false);
  const [realesCampoDetectados, setRealesCampoDetectados] = useState<
    { curva_codigo: string; cajas_detectadas: number; kg_detectados: number; cubetas_campo: number; semanas_con_datos: number }[]
  >([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const derivarPrimocanaDesdeCanaLarga = () => {
    const cl = curvasDb.FRAMB_CL;
    if (!cl || !cl.semanas.length) {
      setErr("No hay curva de Caña Larga cargada para derivar Primocaña.");
      return;
    }
    const factor = Math.max(0.1, primoRatioPct / 100);
    const totalClCajas = cl.semanas.reduce((a, b) => a + b.cajas_proyectadas, 0) || 1;
    const targetPrimoCajas = totalClCajas * factor;
    const kgCaja = cl.kg_por_caja || 2.16;
    const merma = cl.merma_pct ?? 5.0;
    const plantas = cl.plantas_base || 138404;
    const factorNeto = Math.max(0.1, 1 - merma / 100);
    const kgNeto = targetPrimoCajas * kgCaja;
    const nuevoKgPlanta = Number((kgNeto / (plantas * factorNeto)).toFixed(4));

    const sems = cl.semanas.map((s) => shiftWeek(s.semana_num, primoOffsetWeeks));
    const weights = cl.semanas.map((s) => Number(((s.cajas_proyectadas / totalClCajas) * 100).toFixed(2)));
    setPlantasManual(plantas);
    setKgPorCaja(kgCaja);
    setMermaPct(merma);
    setDesfaseSem(0);
    setKgPorPlanta(nuevoKgPlanta);
    setSemanasBase(sems);
    setCurvaWeights(weights);
    setMsg(
      `Primocaña recalculada desde Caña Larga ${cicloClave} (${primoRatioPct}% = ${Math.round(
        targetPrimoCajas
      ).toLocaleString("es-MX")} cajas, desfasada +${primoOffsetWeeks} semanas). Haz clic en "Guardar Proyección" para fijarla en BD.`
    );
  };

  const applyCurveFromApi = useCallback((code: CurveCode, map: Record<string, CurvaApi>) => {
    setActiveCode(code);
    setSelectedModCodes(null);
    if (code === "CONSOLIDADO") return;
    const c = map[code];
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
      const res = await apiRequest<{
        curvas: CurvaApi[];
        ventanas_precio_fijo?: VentanaPrecioFijo[];
        resumen_reales_campo?: {
          curva_codigo: string;
          cajas_detectadas: number;
          kg_detectados: number;
          cubetas_campo: number;
          semanas_con_datos: number;
        }[];
        historico_2022_2026: HistoricoRow[];
      }>(
        "/api/v1/agronomia/curvas?ciclo_clave=2026-2027",
        { token: session.access_token }
      );
      const map: Record<string, CurvaApi> = {};
      res.curvas.forEach((c) => {
        map[c.cultivo_codigo] = c;
      });
      setCurvasDb(map);
      setRealesCampoDetectados(res.resumen_reales_campo || []);
      const vents = res.ventanas_precio_fijo || [];
      setVentanasDb(vents);
      const vFramb = vents.find((v) => v.cultivo_codigo === "FRAMB") || vents[0];
      if (vFramb && vFramb.semanas_num.length > 0) {
        setVentanaContratoCod(vFramb.codigo_contrato);
        setVentanaPrecioUsd(vFramb.precio_fijo_caja);
        setVentanaSemIni(Math.min(...vFramb.semanas_num));
        setVentanaSemFin(Math.max(...vFramb.semanas_num));
      }
      setHistorico(res.historico_2022_2026 || []);
      applyCurveFromApi(activeCode, map);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando curvas oficiales.");
    }
  }, [session.access_token, activeCode, applyCurveFromApi]);

  const isWeekInFixedWindow = useCallback(
    (sem: number) => {
      if (ventanaSemIni <= ventanaSemFin) {
        return sem >= ventanaSemIni && sem <= ventanaSemFin;
      }
      return sem >= ventanaSemIni || sem <= ventanaSemFin;
    },
    [ventanaSemIni, ventanaSemFin]
  );

  const handleSaveVentanaContrato = async () => {
    setErr(null);
    setMsg(null);
    const sems: number[] = [];
    if (ventanaSemIni <= ventanaSemFin) {
      for (let s = ventanaSemIni; s <= ventanaSemFin; s++) sems.push(s);
    } else {
      for (let s = ventanaSemIni; s <= 52; s++) sems.push(s);
      for (let s = 1; s <= ventanaSemFin; s++) sems.push(s);
    }
    try {
      await apiRequest("/api/v1/agronomia/curvas/ventana-precio-fijo", {
        method: "PATCH",
        token: session.access_token,
        body: {
          codigo_contrato: ventanaContratoCod,
          precio_fijo_caja: ventanaPrecioUsd,
          semanas_num: sems,
        },
      });
      setMsg(
        `Ventana de precio fijo guardada en contrato ${ventanaContratoCod}: S${String(ventanaSemIni).padStart(2, "0")}–S${String(ventanaSemFin).padStart(2, "0")} a $${ventanaPrecioUsd.toFixed(2)} USD/caja.`
      );
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error guardando ventana de precio fijo.");
    }
  };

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

  const singleCode: SingleCurveCode = activeCode === "CONSOLIDADO" ? "FRAMB_CL" : activeCode;
  const parentCrop = CURVE_META[singleCode].parentCrop;
  const modulosDelCultivo = useMemo(
    () => modulos.filter((m) => m.cultivo_codigo === parentCrop),
    [modulos, parentCrop]
  );

  // Consolidado multi-cultivo alineado al calendario del ciclo (S45 Nov -> S36 Sep)
  const consolidatedRows = useMemo(() => {
    const getWeekMap = (code: SingleCurveCode) => {
      const m: Record<number, number> = {};
      (curvasDb[code]?.semanas ?? []).forEach((s) => {
        m[s.semana_num] = s.cajas_proyectadas;
      });
      return m;
    };
    const mCl = getWeekMap("FRAMB_CL");
    const mPr = getWeekMap("FRAMB_PRIMO");
    const mAr = getWeekMap("ARAND");
    const mFr = getWeekMap("FRESA");

    const calcMo = (cajas: number, cjsDia: number) => {
      if (cajas <= 0) return 0;
      const cort = Math.ceil(cajas / Math.max(1, cjsDia * diasCorteSemana));
      const colch = Math.ceil((cort * ausentismoPct) / 100);
      const apoyo = ratioApoyo > 0 ? Math.ceil(cort / ratioApoyo) : 0;
      return cort + colch + apoyo;
    };

    return CYCLE_TIMELINE_WEEKS.map((sem) => {
      const frambCl = Math.round(mCl[sem] ?? 0);
      const frambPr = Math.round(mPr[sem] ?? 0);
      const arand = Math.round(mAr[sem] ?? 0);
      const fresa = Math.round(mFr[sem] ?? 0);
      const totalCajas = frambCl + frambPr + arand + fresa;
      const moCl = calcMo(frambCl, CURVE_META.FRAMB_CL.cajasPorCortadorDia);
      const moPr = calcMo(frambPr, CURVE_META.FRAMB_PRIMO.cajasPorCortadorDia);
      const moAr = calcMo(arand, CURVE_META.ARAND.cajasPorCortadorDia);
      const moFr = calcMo(fresa, CURVE_META.FRESA.cajasPorCortadorDia);
      const totalMo = moCl + moPr + moAr + moFr;
      const brecha = Math.max(0, totalMo - plantillaActiva);
      return {
        semanaNum: sem,
        semanaLabel: `S${String(sem).padStart(2, "0")}`,
        mes: WEEK_MONTHS[sem] ?? "",
        frambCl,
        frambPr,
        arand,
        fresa,
        totalCajas,
        moCl,
        moPr,
        moAr,
        moFr,
        totalMo,
        brecha,
      };
    }).filter((r) => r.totalCajas > 0);
  }, [curvasDb, diasCorteSemana, ausentismoPct, ratioApoyo, plantillaActiva]);

  const consSummary = useMemo(() => {
    const totalCajas = consolidatedRows.reduce((a, r) => a + r.totalCajas, 0);
    const totalCl = consolidatedRows.reduce((a, r) => a + r.frambCl, 0);
    const totalPr = consolidatedRows.reduce((a, r) => a + r.frambPr, 0);
    const totalAr = consolidatedRows.reduce((a, r) => a + r.arand, 0);
    const totalFr = consolidatedRows.reduce((a, r) => a + r.fresa, 0);
    const peakCajas = consolidatedRows.reduce((b, r) => (r.totalCajas > (b?.totalCajas ?? -1) ? r : b), consolidatedRows[0]);
    const peakMo = consolidatedRows.reduce((b, r) => (r.totalMo > (b?.totalMo ?? -1) ? r : b), consolidatedRows[0]);
    return { totalCajas, totalCl, totalPr, totalAr, totalFr, peakCajas, peakMo };
  }, [consolidatedRows]);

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
  const cajasPorTarima = CURVE_META[singleCode].cajasPorTarima;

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
        semanaLabel: `S${String(semShift).padStart(2, "0")} ${WEEK_MONTHS[semShift] ?? ""}`,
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
    const cajasEnVentana = rows
      .filter((r) => isWeekInFixedWindow(r.semanaNumDesfasada))
      .reduce((a, r) => a + r.cajasSemana, 0);
    const cajasFueraVentana = Math.max(0, totalCajas - cajasEnVentana);
    const pctEnVentana = totalCajas > 0 ? Number(((cajasEnVentana / totalCajas) * 100).toFixed(1)) : 0;
    const ingresoFijoUsd = Math.round(cajasEnVentana * ventanaPrecioUsd);
    return {
      totalCajas,
      totalReales,
      cumplGlobal,
      totalKg,
      totalTarimas: Math.round(totalTarimas),
      totalCostoMo,
      peakCajasRow,
      peakMoRow,
      cajasEnVentana,
      cajasFueraVentana,
      pctEnVentana,
      ingresoFijoUsd,
    };
  }, [rows, isWeekInFixedWindow, ventanaPrecioUsd]);

  const handleSaveProjection = async () => {
    if (activeCode === "CONSOLIDADO") return;
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      await apiRequest("/api/v1/agronomia/curvas/guardar", {
        method: "PUT",
        token: session.access_token,
        body: {
          ciclo_clave: cicloClave,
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

  const handleSincronizarRealesCampo = async () => {
    setSyncingCampo(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiRequest<{
        semanas_actualizadas: number;
        actualizadas: { curva_codigo: string; semana_num: number; cajas_reales: number; kg_reales: number }[];
        resumen_por_curva: { curva_codigo: string; cajas_detectadas: number; cubetas_campo: number }[];
      }>("/api/v1/agronomia/curvas/sincronizar-reales-campo", {
        method: "POST",
        token: session.access_token,
        body: { ciclo_clave: cicloClave },
      });
      await loadCurvas();
      const totalSync = res.actualizadas.reduce((a, b) => a + b.cajas_reales, 0);
      const arandCubetas = res.resumen_por_curva.find((x) => x.curva_codigo === "ARAND")?.cubetas_campo ?? 0;
      setMsg(
        res.semanas_actualizadas > 0
          ? `Sincronización completada: ${res.semanas_actualizadas} semana(s) actualizadas (${totalSync.toLocaleString("es-MX")} cajas reales desde Campo y Empaque${arandCubetas > 0 ? ` · ${arandCubetas} cubetas Arándano en campo` : ""}).`
          : `Sin nuevas cajas cerradas en Campo/Empaque para sincronizar aún${arandCubetas > 0 ? ` (${arandCubetas} cubetas de Arándano registradas en campo pendientes de pesaje en Empaque)` : ""}.`
      );
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error sincronizando reales desde Campo y Empaque.");
    } finally {
      setSyncingCampo(false);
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
            <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-950 text-xs font-black border border-amber-300">
              Ciclo {cicloClave}
            </span>
            <button
              type="button"
              onClick={() => applyCurveFromApi("CONSOLIDADO", curvasDb)}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition ${
                activeCode === "CONSOLIDADO"
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-amber-50 text-amber-950 border-amber-300 hover:bg-amber-100"
              }`}
            >
              CONSOLIDADO (Todos los Cultivos)
            </button>
            {(["FRAMB_CL", "FRAMB_PRIMO", "ARAND", "FRESA"] as SingleCurveCode[]).map((k) => (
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
              onClick={() => void handleSincronizarRealesCampo()}
              disabled={syncingCampo}
              className="px-3 py-1.5 rounded-xl text-xs font-extrabold bg-emerald-700 hover:bg-emerald-800 text-white inline-flex items-center gap-1.5 shadow-xs"
              title="Alimentar cajas y kg reales automáticamente desde capturas de Tablet (Frambuesa/Fresa) y Pesaje 2.140 kg en Empaque (Arándano)"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingCampo ? "animate-spin" : ""}`} />
              {syncingCampo ? "Sincronizando..." : "Sincronizar Campo/Empaque"}
              {realesCampoDetectados.reduce((a, b) => a + b.cajas_detectadas, 0) > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-950/60 text-[10px]">
                  {Math.round(realesCampoDetectados.reduce((a, b) => a + b.cajas_detectadas, 0)).toLocaleString("es-MX")} cjs
                </span>
              )}
            </button>
            {activeCode !== "CONSOLIDADO" && (
              <button
                type="button"
                onClick={handleSaveProjection}
                disabled={saving}
                className="px-3 py-1.5 rounded-xl text-xs font-extrabold bg-indigo-700 hover:bg-indigo-800 text-white inline-flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" /> {saving ? "Guardando..." : "Guardar Proyección"}
              </button>
            )}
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

        {/* Barra de Ventana de Precio Fijo Contrato ($19 USD Mastronardi) */}
        <div className="p-3 rounded-xl bg-amber-50 border-2 border-amber-300 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="text-amber-950">
            <strong>★ Ventana Precio Fijo Contrato ({ventanasDb.find((v) => v.codigo_contrato === ventanaContratoCod)?.comercializador_nombre || "Mastronardi"}):</strong>{" "}
            Semanas <strong>S{String(ventanaSemIni).padStart(2, "0")} ({WEEK_MONTHS[ventanaSemIni]})</strong> a{" "}
            <strong>S{String(ventanaSemFin).padStart(2, "0")} ({WEEK_MONTHS[ventanaSemFin]})</strong> a{" "}
            <strong>${ventanaPrecioUsd.toFixed(2)} USD/caja</strong>.{" "}
            {activeCode !== "CONSOLIDADO" && (
              <span className="ml-1 px-2 py-0.5 rounded-lg bg-amber-200/80 font-black">
                Dentro de ventana: {summary.cajasEnVentana.toLocaleString("es-MX")} cjs ({summary.pctEnVentana}%) ≈ ${summary.ingresoFijoUsd.toLocaleString("es-MX")} USD · Fuera: {summary.cajasFueraVentana.toLocaleString("es-MX")} cjs
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1 font-bold text-amber-950">
              <span>Sem. Ini:</span>
              <input
                type="number"
                min={1}
                max={52}
                value={ventanaSemIni}
                onChange={(e) => setVentanaSemIni(Math.max(1, Math.min(52, Number(e.target.value) || 1)))}
                className="w-14 rounded-lg border border-amber-400 px-1.5 py-1 bg-white font-mono"
              />
            </label>
            <label className="inline-flex items-center gap-1 font-bold text-amber-950">
              <span>Sem. Fin:</span>
              <input
                type="number"
                min={1}
                max={52}
                value={ventanaSemFin}
                onChange={(e) => setVentanaSemFin(Math.max(1, Math.min(52, Number(e.target.value) || 12)))}
                className="w-14 rounded-lg border border-amber-400 px-1.5 py-1 bg-white font-mono"
              />
            </label>
            <label className="inline-flex items-center gap-1 font-bold text-amber-950">
              <span>$ USD:</span>
              <input
                type="number"
                step="0.25"
                min={1}
                value={ventanaPrecioUsd}
                onChange={(e) => setVentanaPrecioUsd(Math.max(1, Number(e.target.value) || 19))}
                className="w-16 rounded-lg border border-amber-400 px-1.5 py-1 bg-white font-mono font-bold"
              />
            </label>
            <button
              type="button"
              onClick={handleSaveVentanaContrato}
              className="px-2.5 py-1 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-extrabold"
            >
              Guardar Ventana
            </button>
          </div>
        </div>

        {/* Barra especial de Primocaña derivada de Caña Larga del mismo ciclo */}
        {activeCode === "FRAMB_PRIMO" && (
          <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-purple-950">
              <strong>Proyección de Primocaña ligada a Caña Larga ({cicloClave}):</strong> calcula automáticamente el volumen y las semanas de Primocaña a partir de la curva actual de Caña Larga.
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1 font-bold text-purple-900">
                <span>% vs Caña Larga:</span>
                <input
                  type="number"
                  min={15}
                  max={80}
                  step={1}
                  value={primoRatioPct}
                  onChange={(e) => setPrimoRatioPct(Math.max(15, Math.min(80, Number(e.target.value) || 50)))}
                  className="w-16 rounded-lg border border-purple-300 px-2 py-1 bg-white font-mono"
                />
                <span>%</span>
              </label>
              <label className="inline-flex items-center gap-1 font-bold text-purple-900">
                <span>Desfase tras CL:</span>
                <input
                  type="number"
                  min={10}
                  max={26}
                  step={1}
                  value={primoOffsetWeeks}
                  onChange={(e) => setPrimoOffsetWeeks(Math.max(10, Math.min(26, Number(e.target.value) || 17)))}
                  className="w-16 rounded-lg border border-purple-300 px-2 py-1 bg-white font-mono"
                />
                <span>sem</span>
              </label>
              <button
                type="button"
                onClick={derivarPrimocanaDesdeCanaLarga}
                className="px-3 py-1.5 rounded-lg bg-purple-700 hover:bg-purple-800 text-white font-extrabold"
              >
                Recalcular desde Caña Larga {cicloClave}
              </button>
            </div>
          </div>
        )}

        {/* Selector de módulos del cultivo */}
        {activeCode !== "CONSOLIDADO" && modulosDelCultivo.length > 0 && (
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
        {activeCode !== "CONSOLIDADO" && (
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
        )}
      </div>

      {/* ====================================================================
          VISTA CONSOLIDADO 3 CULTIVOS (CAJAS + MANO DE OBRA SIMULTÁNEA)
      ==================================================================== */}
      {activeCode === "CONSOLIDADO" && (() => {
        const cMaxCajas = Math.max(...consolidatedRows.map((r) => r.totalCajas), 1);
        const cMaxMo = Math.max(...consolidatedRows.map((r) => r.totalMo), plantillaActiva, 1);
        const cStepX = consolidatedRows.length > 0 ? plotW / consolidatedRows.length : plotW;
        const cPlantillaY = padT + plotH - (Math.min(plantillaActiva, cMaxMo) / cMaxMo) * plotH;

        return (
          <div className="space-y-5">
            {/* KPIs Consolidados */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="bg-slate-900 text-white rounded-2xl p-4">
                <div className="text-[11px] font-bold text-slate-300">Total Rancho · Ciclo {cicloClave}</div>
                <div className="text-xl font-black font-mono">
                  {consSummary.totalCajas.toLocaleString("es-MX")} cajas
                </div>
                <div className="text-[10px] text-slate-300">
                  CL {consSummary.totalCl.toLocaleString("es-MX")} · Primo {consSummary.totalPr.toLocaleString("es-MX")} · Arand {consSummary.totalAr.toLocaleString("es-MX")} · Fresa {consSummary.totalFr.toLocaleString("es-MX")}
                </div>
              </div>
              <div className="bg-white rounded-2xl p-4 border border-amber-300">
                <div className="text-[11px] font-bold text-amber-800">Semana Pico Simultánea (Cajas)</div>
                <div className="text-xl font-black text-slate-900">
                  {consSummary.peakCajas?.semanaLabel} ({consSummary.peakCajas?.mes}): {(consSummary.peakCajas?.totalCajas ?? 0).toLocaleString("es-MX")}
                </div>
                <div className="text-[11px] text-slate-500">Todos los cultivos empalmados</div>
              </div>
              <div className="bg-white rounded-2xl p-4 border border-indigo-300">
                <div className="text-[11px] font-bold text-indigo-800">Pico Mano de Obra Simultánea</div>
                <div className="text-xl font-black text-indigo-950">
                  {consSummary.peakMo?.totalMo ?? 0} personas
                </div>
                <div className="text-[11px] text-slate-500">
                  En {consSummary.peakMo?.semanaLabel} ({consSummary.peakMo?.mes}) al mismo tiempo
                </div>
              </div>
              <div className="bg-white rounded-2xl p-4 border border-rose-300">
                <div className="text-[11px] font-bold text-rose-800">Brecha Máxima vs Plantilla RH</div>
                <div className="text-xl font-black text-rose-900">
                  +{consSummary.peakMo?.brecha ?? 0} por contratar
                </div>
                <div className="text-[11px] text-slate-500">Plantilla activa actual: {plantillaActiva}</div>
              </div>
              <div className="bg-white rounded-2xl p-4 border border-slate-200 flex flex-col justify-between">
                <div className="text-[11px] font-bold text-slate-600">Exportar Consolidado</div>
                <button
                  type="button"
                  onClick={() =>
                    exportObjectsToCsv(
                      `Consolidado_3_Cultivos_${cicloClave}.csv`,
                      [
                        { key: "semanaLabel", label: "Semana" },
                        { key: "mes", label: "Mes" },
                        { key: "fresa", label: "Fresa Cajas" },
                        { key: "arand", label: "Arandano Cajas" },
                        { key: "frambCl", label: "Frambuesa CL Cajas" },
                        { key: "frambPr", label: "Frambuesa Primo Cajas" },
                        { key: "totalCajas", label: "Total Cajas" },
                        { key: "totalMo", label: "Total MO Simultanea" },
                        { key: "brecha", label: "Brecha RH" },
                      ],
                      consolidatedRows as unknown as Record<string, unknown>[]
                    )
                  }
                  className="mt-2 px-3 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Descargar CSV Consolidado
                </button>
              </div>
            </div>

            {/* Gráfico Consolidado 1: Cajas Simultáneas por Cultivo */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <BarChart3 className="w-5 h-5 text-emerald-700" />
                  CONSOLIDADO Ciclo {cicloClave}: Producción Semanal Simultánea (Cajas — Todos los Cultivos)
                </h4>
                <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                  <span className="flex items-center gap-1 text-emerald-700"><span className="w-3 h-3 rounded-xs bg-emerald-600 inline-block" /> Framb. Caña Larga</span>
                  <span className="flex items-center gap-1 text-purple-700"><span className="w-3 h-3 rounded-xs bg-purple-600 inline-block" /> Framb. Primocaña</span>
                  <span className="flex items-center gap-1 text-sky-700"><span className="w-3 h-3 rounded-xs bg-sky-600 inline-block" /> Arándano</span>
                  <span className="flex items-center gap-1 text-rose-700"><span className="w-3 h-3 rounded-xs bg-rose-500 inline-block" /> Fresa</span>
                </div>
              </div>
              <div className="overflow-x-auto">
                <svg viewBox={`0 0 ${harvestChartW} ${harvestChartH}`} className="w-full min-w-[960px] h-80">
                  {[0.25, 0.5, 0.75, 1].map((frac) => {
                    const y = padT + plotH - frac * plotH;
                    return (
                      <g key={frac}>
                        <line x1={padL} y1={y} x2={harvestChartW - padR} y2={y} stroke="#e2e8f0" strokeDasharray="4 4" />
                        <text x={padL - 10} y={y + 5} textAnchor="end" fontSize="12" fontWeight="600" fill="#475569">
                          {Math.round(cMaxCajas * frac).toLocaleString("es-MX")}
                        </text>
                      </g>
                    );
                  })}
                  {consolidatedRows.map((r, i) => {
                    const barW = Math.max(10, cStepX * 0.65);
                    const x = padL + i * cStepX + (cStepX - barW) / 2;
                    const inWin = isWeekInFixedWindow(r.semanaNum);
                    const hFr = (r.fresa / cMaxCajas) * plotH;
                    const hAr = (r.arand / cMaxCajas) * plotH;
                    const hCl = (r.frambCl / cMaxCajas) * plotH;
                    const hPr = (r.frambPr / cMaxCajas) * plotH;
                    const yFr = padT + plotH - hFr;
                    const yAr = yFr - hAr;
                    const yCl = yAr - hCl;
                    const yPr = yCl - hPr;
                    return (
                      <g key={r.semanaLabel}>
                        {inWin && (
                          <rect
                            x={padL + i * cStepX}
                            y={padT - 12}
                            width={cStepX}
                            height={plotH + 12}
                            fill="rgba(251, 191, 36, 0.20)"
                          />
                        )}
                        {inWin && (
                          <text x={padL + i * cStepX + cStepX / 2} y={padT - 16} textAnchor="middle" fontSize="9" fontWeight="800" fill="#b45309">
                            ${ventanaPrecioUsd}
                          </text>
                        )}
                        {hFr > 0 && <rect x={x} y={yFr} width={barW} height={hFr} fill="#f43f5e" />}
                        {hAr > 0 && <rect x={x} y={yAr} width={barW} height={hAr} fill="#0284c7" />}
                        {hCl > 0 && <rect x={x} y={yCl} width={barW} height={hCl} fill="#059669" />}
                        {hPr > 0 && <rect x={x} y={yPr} width={barW} height={hPr} fill="#9333ea" />}
                        {r.totalCajas >= 1500 && (
                          <text x={padL + i * cStepX + cStepX / 2} y={Math.max(16, yPr - 6)} textAnchor="middle" fontSize="10" fontWeight="700" fill="#0f172a">
                            {(r.totalCajas / 1000).toFixed(1)}k
                          </text>
                        )}
                        <text x={padL + i * cStepX + cStepX / 2} y={harvestChartH - 22} textAnchor="middle" fontSize="10" fontWeight="700" fill="#334155">
                          {r.semanaLabel}
                        </text>
                        <text x={padL + i * cStepX + cStepX / 2} y={harvestChartH - 8} textAnchor="middle" fontSize="9" fill="#64748b">
                          {r.mes}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>

            {/* Gráfico Consolidado 2: Mano de Obra Simultánea Total */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <Users className="w-5 h-5 text-indigo-700" />
                  CONSOLIDADO Ciclo {cicloClave}: Mano de Obra Simultánea Total vs. Plantilla Activa ({plantillaActiva})
                </h4>
              </div>
              <div className="overflow-x-auto">
                <svg viewBox={`0 0 ${harvestChartW} ${harvestChartH}`} className="w-full min-w-[960px] h-80">
                  {[0.25, 0.5, 0.75, 1].map((frac) => {
                    const y = padT + plotH - frac * plotH;
                    return (
                      <g key={frac}>
                        <line x1={padL} y1={y} x2={harvestChartW - padR} y2={y} stroke="#e2e8f0" strokeDasharray="4 4" />
                        <text x={padL - 10} y={y + 5} textAnchor="end" fontSize="12" fontWeight="600" fill="#475569">
                          {Math.round(cMaxMo * frac)}
                        </text>
                      </g>
                    );
                  })}
                  {consolidatedRows.map((r, i) => {
                    const barW = Math.max(10, cStepX * 0.65);
                    const x = padL + i * cStepX + (cStepX - barW) / 2;
                    const hFr = (r.moFr / cMaxMo) * plotH;
                    const hAr = (r.moAr / cMaxMo) * plotH;
                    const hCl = (r.moCl / cMaxMo) * plotH;
                    const hPr = (r.moPr / cMaxMo) * plotH;
                    const yFr = padT + plotH - hFr;
                    const yAr = yFr - hAr;
                    const yCl = yAr - hCl;
                    const yPr = yCl - hPr;
                    return (
                      <g key={r.semanaLabel + "-cmo"}>
                        {hFr > 0 && <rect x={x} y={yFr} width={barW} height={hFr} fill="#f43f5e" />}
                        {hAr > 0 && <rect x={x} y={yAr} width={barW} height={hAr} fill="#0284c7" />}
                        {hCl > 0 && <rect x={x} y={yCl} width={barW} height={hCl} fill="#059669" />}
                        {hPr > 0 && <rect x={x} y={yPr} width={barW} height={hPr} fill="#9333ea" />}
                        <text x={padL + i * cStepX + cStepX / 2} y={Math.max(16, yPr - 6)} textAnchor="middle" fontSize="10" fontWeight="800" fill="#1e1b4b">
                          {r.totalMo}
                        </text>
                        <text x={padL + i * cStepX + cStepX / 2} y={harvestChartH - 22} textAnchor="middle" fontSize="10" fontWeight="700" fill="#334155">
                          {r.semanaLabel}
                        </text>
                        <text x={padL + i * cStepX + cStepX / 2} y={harvestChartH - 8} textAnchor="middle" fontSize="9" fill="#64748b">
                          {r.mes}
                        </text>
                      </g>
                    );
                  })}
                  <line x1={padL} y1={cPlantillaY} x2={harvestChartW - padR} y2={cPlantillaY} stroke="#e11d48" strokeWidth="2.5" strokeDasharray="8 5" />
                </svg>
              </div>
            </div>

            {/* Tabla Consolidada */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b text-xs font-extrabold text-slate-900">
                Calendario Consolidado Semanal — Ciclo {cicloClave} (Empalme de Cajas y Gente Requerida)
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                    <tr>
                      <th className="px-3 py-2">Semana (Mes)</th>
                      <th className="px-3 py-2 text-right">Fresa</th>
                      <th className="px-3 py-2 text-right">Arándano</th>
                      <th className="px-3 py-2 text-right">Framb. CL</th>
                      <th className="px-3 py-2 text-right">Primocaña</th>
                      <th className="px-3 py-2 text-right">TOTAL CAJAS</th>
                      <th className="px-3 py-2 text-right">MO Simultánea</th>
                      <th className="px-3 py-2 text-right">Brecha RH</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {consolidatedRows.map((r) => (
                      <tr key={r.semanaLabel} className="hover:bg-slate-50">
                        <td className="px-3 py-1.5 font-mono font-bold text-slate-900">{r.semanaLabel} ({r.mes})</td>
                        <td className="px-3 py-1.5 text-right font-mono text-rose-700">{r.fresa > 0 ? r.fresa.toLocaleString("es-MX") : "—"}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-sky-700">{r.arand > 0 ? r.arand.toLocaleString("es-MX") : "—"}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-emerald-700 font-bold">{r.frambCl > 0 ? r.frambCl.toLocaleString("es-MX") : "—"}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-purple-700 font-bold">{r.frambPr > 0 ? r.frambPr.toLocaleString("es-MX") : "—"}</td>
                        <td className="px-3 py-1.5 text-right font-mono font-black text-slate-900">{r.totalCajas.toLocaleString("es-MX")}</td>
                        <td className="px-3 py-1.5 text-right font-mono font-black text-indigo-900">{r.totalMo} pers.</td>
                        <td className="px-3 py-1.5 text-right">
                          {r.brecha > 0 ? (
                            <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-900 font-bold text-[10px]">+{r.brecha}</span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 font-bold text-[10px]">Cubierto</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* KPIs de Simulación Proyectado vs Real (Curva Individual) */}
      {activeCode !== "CONSOLIDADO" && (
      <>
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
              Curva Semanal Proyectada vs. Real (Cajas) — Ciclo {cicloClave} · {CURVE_META[singleCode].label}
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
                const inWin = isWeekInFixedWindow(r.semanaNumDesfasada);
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
                    {inWin && (
                      <rect
                        x={padL + i * stepX}
                        y={padT - 14}
                        width={stepX}
                        height={plotH + 14}
                        fill="rgba(251, 191, 36, 0.22)"
                        stroke="rgba(217, 119, 6, 0.35)"
                        strokeDasharray="3 3"
                      />
                    )}
                    {inWin && (
                      <text x={centerX} y={padT - 18} textAnchor="middle" fontSize="10" fontWeight="800" fill="#b45309">
                        ★${ventanaPrecioUsd}
                      </text>
                    )}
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
                <th className="px-3 py-2">Ventana Precio</th>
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
                    {isWeekInFixedWindow(r.semanaNumDesfasada) ? (
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-950 font-black text-[10px] border border-amber-300">
                        ★ ${ventanaPrecioUsd.toFixed(2)} USD FIJO
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-bold text-[10px]">
                        Mercado / Spot
                      </span>
                    )}
                  </td>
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
      </>
      )}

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
