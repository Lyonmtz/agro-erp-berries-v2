import React, { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  Building2,
  Calculator,
  CheckCircle2,
  DollarSign,
  FileSpreadsheet,
  Landmark,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession, CachedCatalogs } from "../types";
import { CostosCiclo17Panel } from "./CostosCiclo17Panel";
import { ExecutiveFinanceView } from "./ExecutiveFinanceView";
import { LiquidacionesPanel } from "./LiquidacionesPanel";
import { OfficePanelView } from "./OfficePanelView";
import { SectionGuide } from "./ui/UxHelpers";

interface Props {
  session: AuthSession;
  catalogs: CachedCatalogs | null;
  empresaFilter: "AMBAS" | "NFA" | "BIO";
  cultivoFilter: string;
  requestedSubTab?: string;
  navNonce?: number;
  onQuickJump?: (dept: "direccion" | "produccion" | "cosecha" | "rh" | "config", subTab?: string) => void;
}

interface ContratoComercial {
  id: string;
  empresa_clave: string;
  cultivo_codigo: string;
  codigo_contrato: string;
  comprador_nombre: string;
  canal_tipo: string;
  moneda: string;
  precio_fijo_caja: number;
  precio_referencia_kg: number | null;
  cajas_por_tarima_estandar: number;
  semanas_gracia_planta_nueva: number;
  deduccion_planta_por_caja: number;
  preenfrio_facturado_aparte: boolean;
  tarifa_preenfrio_por_caja: number;
  moneda_preenfrio: string;
  material_en_consignacion: boolean;
  retencion_material_por_caja: number;
  moneda_retencion_material: string;
  participacion_objetivo_pct: number | null;
}

interface AdeudoDiferido {
  id: string;
  codigo_partida: string;
  acreedor_nombre: string;
  concepto: string;
  moneda: string;
  monto_original: number;
  monto_amortizado: number;
  saldo_pendiente: number;
  estatus: string;
}

interface SimulacionRes {
  ingreso_bruto: number;
  en_periodo_gracia: boolean;
  retencion_planta_aplicada: number;
  ingreso_neto_estimado: number;
  moneda: string;
}

type SubTab = "resumen" | "costos_17" | "liquidaciones" | "presupuesto" | "oficina";

export function DireccionFinanzasView({
  session,
  catalogs,
  empresaFilter,
  cultivoFilter,
  requestedSubTab,
  navNonce,
  onQuickJump,
}: Props) {
  const [subTab, setSubTab] = useState<SubTab>("resumen");

  useEffect(() => {
    if (
      requestedSubTab &&
      (["resumen", "costos_17", "liquidaciones", "presupuesto", "oficina"] as const).includes(
        requestedSubTab as SubTab
      )
    ) {
      setSubTab(requestedSubTab as SubTab);
    }
  }, [requestedSubTab, navNonce]);
  const [contratos, setContratos] = useState<ContratoComercial[]>([]);
  const [adeudos, setAdeudos] = useState<AdeudoDiferido[]>([]);
  const [totalPlantas, setTotalPlantas] = useState(0);
  const [totalMacetas, setTotalMacetas] = useState(0);

  // Simulador rápido de liquidación
  const [simContratoId, setSimContratoId] = useState("");
  const [simCajas, setSimCajas] = useState("1200");
  const [simSemana, setSimSemana] = useState("2");
  const [simResult, setSimResult] = useState<SimulacionRes | null>(null);
  const [simError, setSimError] = useState<string | null>(null);

  const loadExecutiveData = useCallback(async () => {
    try {
      const [cRes, mRes] = await Promise.all([
        apiRequest<{ contratos: ContratoComercial[]; adeudos_diferidos?: AdeudoDiferido[] }>(
          "/api/v1/config-operativa/contratos-comerciales",
          { token: session.access_token }
        ),
        apiRequest<{
          resumen_totales: { total_macetas: number; total_plantas: number };
        }>("/api/v1/config-operativa/modulos", { token: session.access_token }),
      ]);
      const list = cRes.contratos ?? [];
      setContratos(list);
      setAdeudos(cRes.adeudos_diferidos ?? []);
      setTotalMacetas(mRes.resumen_totales?.total_macetas ?? 0);
      setTotalPlantas(mRes.resumen_totales?.total_plantas ?? 0);
      if (!simContratoId && list.length > 0) {
        setSimContratoId(list[0].id);
      }
    } catch {
      // Silencioso en modo offline o sin permisos
    }
  }, [session.access_token, simContratoId]);

  useEffect(() => {
    void loadExecutiveData();
  }, [loadExecutiveData]);

  const filteredContratos = contratos.filter((c) => {
    if (empresaFilter !== "AMBAS" && c.empresa_clave !== empresaFilter) return false;
    if (cultivoFilter && c.cultivo_codigo !== cultivoFilter) return false;
    return true;
  });

  const handleSimular = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!simContratoId) return;
    setSimError(null);
    setSimResult(null);
    try {
      const res = await apiRequest<SimulacionRes>(
        `/api/v1/config-operativa/contratos-comerciales/${simContratoId}/simular-liquidacion-semanal`,
        {
          method: "POST",
          token: session.access_token,
          body: {
            cajas_vendidas: Number(simCajas),
            semana_cosecha: Number(simSemana),
          },
        }
      );
      setSimResult(res);
    } catch (err) {
      setSimError(err instanceof Error ? err.message : "No fue posible calcular la simulación.");
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-navegación limpia del departamento */}
      <div className="flex flex-wrap gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-sm">
        <button
          onClick={() => setSubTab("resumen")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "resumen"
              ? "bg-emerald-900 text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <TrendingUp className="w-4 h-4" />
          Resumen Ejecutivo
        </button>
        <button
          onClick={() => setSubTab("costos_17")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "costos_17"
              ? "bg-emerald-900 text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Calculator className="w-4 h-4" />
          Costos 17 Capítulos y Utilidad
        </button>
        <button
          onClick={() => setSubTab("liquidaciones")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "liquidaciones"
              ? "bg-emerald-900 text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          Liquidaciones Reales y Adeudo
        </button>
        <button
          onClick={() => setSubTab("presupuesto")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "presupuesto"
              ? "bg-emerald-900 text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          Presupuestos y Conciliación
        </button>
        <button
          onClick={() => setSubTab("oficina")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "oficina"
              ? "bg-emerald-900 text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Building2 className="w-4 h-4" />
          Prenómina y Oficina
        </button>
      </div>

      {subTab === "resumen" && (
        <div className="space-y-5">
          <SectionGuide
            title="Dirección y Finanzas"
            purpose="Tablero ejecutivo por empresa (NFA / BIO) con contratos comerciales, adeudos y simulador de liquidación."
            steps={[
              "Usa los filtros superiores (Ambas / NFA / BIO y Cultivo) para enfocar una empresa o cultivo.",
              "Revisa los contratos vigentes, semanas de gracia y retenciones de material consignado.",
              "Utiliza el Simulador de Liquidación para estimar ingreso neto antes de embarcar o facturar.",
            ]}
            tip="La pestaña 'Prenómina y Oficina' concentra el cierre semanal de destajos separado en IMSS vs Especial."
          />

          {/* Accesos Rápidos Operativos */}
          {onQuickJump && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                {
                  title: "Capturar Cosecha en Tablet",
                  sub: "Frambuesa, Fresa 1lb/2lb y Arándano",
                  dept: "cosecha" as const,
                  tab: "campo",
                  accent: "from-emerald-700 to-emerald-600",
                },
                {
                  title: "Ranking Cosechadores 2026",
                  sub: "Score 0–100, domingos y llamadas RH",
                  dept: "rh" as const,
                  tab: "ranking2026",
                  accent: "from-amber-600 to-orange-500",
                },
                {
                  title: "Prenómina Semanal y PDF",
                  sub: "IMSS vs Especial y Recibos PDF",
                  dept: "direccion" as const,
                  tab: "oficina",
                  accent: "from-sky-700 to-indigo-600",
                },
                {
                  title: "Usuarios, Tarifas y Calidad",
                  sub: "Accesos RBAC, destajos y PrimusGFS",
                  dept: "config" as const,
                  tab: "seguridad",
                  accent: "from-slate-800 to-slate-700",
                },
              ].map((card) => (
                <button
                  key={card.title}
                  type="button"
                  onClick={() => onQuickJump(card.dept, card.tab)}
                  className={`text-left rounded-2xl p-3.5 text-white bg-gradient-to-br ${card.accent} shadow-sm hover:shadow-md active:scale-[0.98] transition`}
                >
                  <div className="text-xs font-extrabold leading-tight">{card.title}</div>
                  <div className="text-[11px] text-white/80 mt-1">{card.sub}</div>
                </button>
              ))}
            </div>
          )}
          {/* KPIs Ejecutivos */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">Capacidad Activa en Invernaderos</div>
              <div className="text-2xl font-black text-emerald-950 mt-1">
                {totalPlantas.toLocaleString("es-MX")} <span className="text-xs font-bold text-slate-500">plantas</span>
              </div>
              <div className="text-[11px] text-emerald-700 font-semibold mt-1">
                {totalMacetas.toLocaleString("es-MX")} macetas registradas
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">Contratos Comerciales Activos</div>
              <div className="text-2xl font-black text-slate-900 mt-1">{filteredContratos.length}</div>
              <div className="text-[11px] text-slate-500 mt-1">
                Mastronardi · Hortifrut · Mercado Nacional
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">Retención Material Consignado</div>
              <div className="text-2xl font-black text-amber-700 mt-1">$1.00 <span className="text-xs font-bold">MXN/caja</span></div>
              <div className="text-[11px] text-slate-500 mt-1">
                Hortifrut · Conciliación al cierre de temporada
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">Adeudo Diferido Aislado</div>
              <div className="text-2xl font-black text-rose-700 mt-1">
                ${(adeudos[0]?.saldo_pendiente ?? 58505.35).toLocaleString("en-US", { minimumFractionDigits: 2 })}{" "}
                <span className="text-xs font-bold">USD</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Separado de la retención semanal de planta nueva
              </div>
            </div>
          </div>

          {/* Tarjetas de Esquemas Comerciales */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Landmark className="w-4 h-4 text-emerald-700" />
                Esquemas Comerciales y Condiciones de Liquidación
              </h3>
              <span className="text-[11px] text-slate-500">Valores vigentes sin datos fijos en código</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-5">
              {filteredContratos.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl border border-slate-200 p-4 hover:border-emerald-300 transition space-y-2 bg-slate-50/50"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-900 mr-1.5">
                        {c.empresa_clave} · {c.cultivo_codigo}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">{c.codigo_contrato}</span>
                      <h4 className="font-extrabold text-slate-900 text-sm mt-1">{c.comprador_nombre}</h4>
                    </div>
                    <span className="text-xs font-extrabold text-emerald-800 bg-white border border-emerald-200 px-2.5 py-1 rounded-lg">
                      {c.precio_fijo_caja > 0
                        ? `$${c.precio_fijo_caja.toFixed(2)} ${c.moneda}/caja`
                        : c.precio_referencia_kg
                        ? `$${c.precio_referencia_kg.toFixed(2)} ${c.moneda}/kg`
                        : `Precio semanal (${c.moneda})`}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 pt-1">
                    <div>Tarima estándar: <strong>{c.cajas_por_tarima_estandar} cajas</strong></div>
                    <div>Semanas de gracia: <strong>{c.semanas_gracia_planta_nueva}</strong></div>
                    <div>
                      Preenfrío aparte:{" "}
                      <strong>
                        {c.preenfrio_facturado_aparte
                          ? `Sí ($${c.tarifa_preenfrio_por_caja.toFixed(2)} ${c.moneda_preenfrio})`
                          : "Incluido / N/A"}
                      </strong>
                    </div>
                    <div>
                      Material consignado:{" "}
                      <strong>
                        {c.material_en_consignacion
                          ? `$${c.retencion_material_por_caja.toFixed(2)} ${c.moneda_retencion_material}/caja`
                          : "No"}
                      </strong>
                    </div>
                  </div>
                </div>
              ))}
              {filteredContratos.length === 0 && (
                <div className="col-span-full text-center py-8 text-xs text-slate-500">
                  No hay contratos activos para el filtro seleccionado.
                </div>
              )}
            </div>
          </div>

          {/* Simulador Rápido de Liquidación Semanal */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Calculator className="w-4 h-4 text-emerald-700" />
              <h3 className="text-sm font-extrabold text-slate-900">
                Simulador de Liquidación Semanal (Gracia y Deducciones)
              </h3>
            </div>
            <form onSubmit={handleSimular} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">Contrato comercial</label>
                <select
                  value={simContratoId}
                  onChange={(e) => setSimContratoId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                >
                  {contratos.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.comprador_nombre} ({c.empresa_clave} · {c.cultivo_codigo})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Cajas embarcadas</label>
                <input
                  type="number"
                  min={1}
                  value={simCajas}
                  onChange={(e) => setSimCajas(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="flex gap-2 items-end">
                <div className="flex-1">
                  <label className="block text-xs font-bold text-slate-700 mb-1">Semana</label>
                  <input
                    type="number"
                    min={1}
                    max={53}
                    value={simSemana}
                    onChange={(e) => setSimSemana(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-bold whitespace-nowrap"
                >
                  Calcular
                </button>
              </div>
            </form>
            {simError && (
              <div className="text-xs text-rose-700 font-semibold flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4" />
                {simError}
              </div>
            )}
            {simResult && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-xs">
                <div>
                  <span className="text-slate-600 block">Ingreso Bruto</span>
                  <strong className="text-base text-slate-900">
                    ${simResult.ingreso_bruto.toLocaleString("en-US", { minimumFractionDigits: 2 })} {simResult.moneda}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-600 block">Retención Planta Nueva</span>
                  <strong className="text-base text-amber-800">
                    ${simResult.retencion_planta_aplicada.toLocaleString("en-US", { minimumFractionDigits: 2 })} {simResult.moneda}
                  </strong>
                  {simResult.en_periodo_gracia && (
                    <span className="ml-1.5 inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-800">
                      <CheckCircle2 className="w-3 h-3" /> En gracia (0%)
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-slate-600 block">Ingreso Neto Estimado</span>
                  <strong className="text-base text-emerald-900 flex items-center gap-1">
                    <DollarSign className="w-4 h-4" />
                    {simResult.ingreso_neto_estimado.toLocaleString("en-US", { minimumFractionDigits: 2 })} {simResult.moneda}
                  </strong>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === "costos_17" && <CostosCiclo17Panel session={session} />}
      {subTab === "liquidaciones" && (
        <LiquidacionesPanel
          session={session}
          contratos={contratos}
          adeudos={adeudos}
          onRefreshParent={loadExecutiveData}
        />
      )}
      {subTab === "presupuesto" && <ExecutiveFinanceView session={session} catalogs={catalogs} />}
      {subTab === "oficina" && <OfficePanelView session={session} catalogs={catalogs} />}
    </div>
  );
}
