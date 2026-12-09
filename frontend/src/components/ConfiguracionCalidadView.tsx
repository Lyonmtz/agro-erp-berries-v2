import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  ClipboardList,
  Database,
  Edit3,
  History,
  KeyRound,
  Landmark,
  Save,
  Settings,
  ShieldCheck,
  Sliders,
  Wrench,
  X,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import { AlmacenMantenimientoPanel } from "./AlmacenMantenimientoPanel";
import { ConfigMaestraPanel } from "./ConfigMaestraPanel";
import {
  ContenedoresSustratosPanel,
  type ContenedorItem,
  type SustratoItem,
} from "./ContenedoresSustratosPanel";
import { SectionGuide } from "./ui/UxHelpers";

interface Props {
  session: AuthSession;
  empresaFilter: "AMBAS" | "NFA" | "BIO";
  cultivoFilter: string;
  requestedSubTab?: string;
  navNonce?: number;
}

interface ModuloRow {
  id: string;
  empresa_clave: string;
  cultivo_codigo: string;
  modulo_codigo: string;
  modulo_nombre: string;
  ciclo_clave: string;
  tuneles: number | null;
  macetas_por_tramo: number | null;
  macetas_totales: number | null;
  slabs_totales: number | null;
  plantas_por_slab_objetivo: number | null;
  plantas_totales: number | null;
  merma_umbral_pct: number;
  cajas_por_tarima: number;
  tipo_contenedor_id: number | null;
  contenedor_nombre: string | null;
  unidad_conteo: string | null;
  sustrato_id: number | null;
  sustrato_nombre: string | null;
  sustrato_condicion: string | null;
  dimensiones_texto: string | null;
  superficie_m2: number | null;
  lineas_totales: number | null;
  largo_norte_m: number | null;
  largo_sur_m: number | null;
  orden_entrada_cosecha: number | null;
  version_num: number;
  vigente_desde: string;
  motivo_ajuste: string;
}

interface ContratoRow {
  id: string;
  empresa_clave: string;
  cultivo_codigo: string;
  codigo_contrato: string;
  comprador_nombre: string;
  moneda: string;
  precio_fijo_caja: number;
  precio_referencia_kg: number | null;
  cajas_por_tarima_estandar: number;
  semanas_gracia_planta_nueva: number;
  retencion_material_por_caja: number;
  tarifa_preenfrio_por_caja: number;
  adendum_num: number;
  vigente_desde: string;
}

interface AuditItem {
  id: string;
  modulo: string;
  accion: string;
  actor_username: string;
  tipo_entidad: string;
  creado_en: string;
}

type SubTab = "seguridad" | "rh_config" | "modulos" | "contratos" | "costos_merqry" | "soporte" | "calidad";

const PRIMUS_CHECKLIST = [
  "Lavado y desinfección de manos al ingreso de módulos y empaque (100% obligatorio C3)",
  "Cero joyería, esmalte de uñas, vidrio o alimentos dentro de invernaderos y empaque",
  "Validación de intervalos de seguridad fitosanitaria (PHI/REI) antes de liberar corte",
  "Etiqueta 2 líneas generada por fecha real de cosecha (MMDDAA+SS / PPPP+H+VVV)",
  "Despacho a cooler dentro de <= 3 días desde fecha de cosecha",
  "Registro de limpieza de unidades de transporte (3.5 ton) y cadena de frío",
];

export function ConfiguracionCalidadView({ session, empresaFilter, cultivoFilter, requestedSubTab, navNonce }: Props) {
  const [subTab, setSubTab] = useState<SubTab>("modulos");

  useEffect(() => {
    if (
      requestedSubTab &&
      (["seguridad", "rh_config", "modulos", "contratos", "costos_merqry", "soporte", "calidad"] as const).includes(
        requestedSubTab as SubTab
      )
    ) {
      setSubTab(requestedSubTab as SubTab);
    }
  }, [requestedSubTab, navNonce]);
  const [modulos, setModulos] = useState<ModuloRow[]>([]);
  const [contenedores, setContenedores] = useState<ContenedorItem[]>([]);
  const [sustratos, setSustratos] = useState<SustratoItem[]>([]);
  const [contratos, setContratos] = useState<ContratoRow[]>([]);
  const [auditoria, setAuditoria] = useState<AuditItem[]>([]);
  const [primusChecked, setPrimusChecked] = useState<Record<number, boolean>>({ 0: true, 1: true });

  // Editor de densidad de módulo
  const [editMod, setEditMod] = useState<ModuloRow | null>(null);
  const [modMacetasTramo, setModMacetasTramo] = useState("");
  const [modSlabsTot, setModSlabsTot] = useState("");
  const [modPlantasSlab, setModPlantasSlab] = useState("");
  const [modPlantasTot, setModPlantasTot] = useState("");
  const [modCajasTarima, setModCajasTarima] = useState("");
  const [modMerma, setModMerma] = useState("");
  const [modContenedorId, setModContenedorId] = useState("");
  const [modSustratoId, setModSustratoId] = useState("");
  const [modTuneles, setModTuneles] = useState("");
  const [modAnchoTunel, setModAnchoTunel] = useState("");
  const [modLargoTotal, setModLargoTotal] = useState("");
  const [modLargoNorte, setModLargoNorte] = useState("");
  const [modLargoSur, setModLargoSur] = useState("");
  const [modLineasTot, setModLineasTot] = useState("");
  const [modMotivo, setModMotivo] = useState("");

  // Historial de módulo
  const [histMod, setHistMod] = useState<ModuloRow[]>([]);

  // Editor de contrato comercial (Adéndum)
  const [editCon, setEditCon] = useState<ContratoRow | null>(null);
  const [conPrecioCaja, setConPrecioCaja] = useState("");
  const [conGracia, setConGracia] = useState("");
  const [conTarima, setConTarima] = useState("");
  const [conMotivo, setConMotivo] = useState("");

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [mRes, cRes, contRes, sustRes] = await Promise.all([
        apiRequest<{ items: ModuloRow[] }>("/api/v1/config-operativa/modulos", {
          token: session.access_token,
        }),
        apiRequest<{ contratos: ContratoRow[] }>(
          "/api/v1/config-operativa/contratos-comerciales",
          { token: session.access_token }
        ),
        apiRequest<{ items: ContenedorItem[] }>("/api/v1/config-maestra/contenedores", {
          token: session.access_token,
        }),
        apiRequest<{ items: SustratoItem[] }>("/api/v1/config-maestra/sustratos", {
          token: session.access_token,
        }),
      ]);
      setModulos(mRes.items ?? []);
      setContratos(cRes.contratos ?? []);
      setContenedores(contRes.items ?? []);
      setSustratos(sustRes.items ?? []);
    } catch {
      // Silencioso en modo offline
    }

    try {
      const aRes = await apiRequest<{ items?: AuditItem[]; eventos?: AuditItem[] }>(
        "/api/v1/finanzas/auditoria?limit=25",
        { token: session.access_token }
      );
      setAuditoria(aRes.items ?? aRes.eventos ?? []);
    } catch {
      // Sin permiso de auditoría financiera
    }
  }, [session.access_token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filteredModulos = modulos.filter((m) => {
    if (empresaFilter !== "AMBAS" && m.empresa_clave !== empresaFilter) return false;
    if (cultivoFilter && m.cultivo_codigo !== cultivoFilter) return false;
    return true;
  });

  const filteredContratos = contratos.filter((c) => {
    if (empresaFilter !== "AMBAS" && c.empresa_clave !== empresaFilter) return false;
    if (cultivoFilter && c.cultivo_codigo !== cultivoFilter) return false;
    return true;
  });

  const openEditModulo = (m: ModuloRow) => {
    setEditMod(m);
    setModMacetasTramo(m.macetas_por_tramo ? String(m.macetas_por_tramo) : "");
    setModSlabsTot(m.slabs_totales ? String(m.slabs_totales) : "");
    setModPlantasSlab(m.plantas_por_slab_objetivo ? String(m.plantas_por_slab_objetivo) : "");
    setModPlantasTot(m.plantas_totales ? String(m.plantas_totales) : "");
    setModCajasTarima(String(m.cajas_por_tarima));
    setModMerma(String(m.merma_umbral_pct));
    setModContenedorId(m.tipo_contenedor_id ? String(m.tipo_contenedor_id) : "");
    setModSustratoId(m.sustrato_id ? String(m.sustrato_id) : "");
    setModTuneles(m.tuneles ? String(m.tuneles) : "");
    setModLineasTot(m.lineas_totales ? String(m.lineas_totales) : "");
    setModLargoNorte(m.largo_norte_m ? String(m.largo_norte_m) : "");
    setModLargoSur(m.largo_sur_m ? String(m.largo_sur_m) : "");
    // Inferir ancho/túnel y largo total desde dimensiones_texto (ej. "149.5 m x 185 m")
    const matchDim = (m.dimensiones_texto || "").match(/([\d.]+)\s*m?\s*[xX×]\s*([\d.]+)/);
    if (matchDim) {
      const frente = Number(matchDim[1]);
      const largo = Number(matchDim[2]);
      setModLargoTotal(String(largo));
      setModAnchoTunel(m.tuneles && m.tuneles > 0 ? String(Number((frente / m.tuneles).toFixed(2))) : "");
    } else {
      setModLargoTotal("");
      setModAnchoTunel("");
    }
    setModMotivo("");
    setError(null);
    setFeedback(null);
  };

  const handleSaveModulo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editMod || modMotivo.trim().length < 4) {
      setError("Indica el motivo del ajuste (mínimo 4 caracteres) para conservar trazabilidad.");
      return;
    }
    setError(null);
    try {
      const body: Record<string, unknown> = {
        cajas_por_tarima: Number(modCajasTarima),
        merma_umbral_pct: Number(modMerma),
        motivo_ajuste: modMotivo.trim(),
      };
      if (modContenedorId) body.tipo_contenedor_id = Number(modContenedorId);
      if (modSustratoId) body.sustrato_id = Number(modSustratoId);
      const tNum = Number(modTuneles);
      const anchoNum = Number(modAnchoTunel);
      const largoNum = Number(modLargoTotal);
      if (tNum > 0) body.tuneles = tNum;
      if (Number(modLineasTot) > 0) body.lineas_totales = Number(modLineasTot);
      if (Number(modLargoNorte) > 0) body.largo_norte_m = Number(modLargoNorte);
      if (Number(modLargoSur) > 0) body.largo_sur_m = Number(modLargoSur);
      if (tNum > 0 && anchoNum > 0 && largoNum > 0) {
        const frenteCalc = Number((tNum * anchoNum).toFixed(2));
        const supCalc = Number((frenteCalc * largoNum).toFixed(2));
        if (Number(modLargoNorte) > 0 && Number(modLargoSur) > 0 && Number(modLargoNorte) + Number(modLargoSur) > largoNum) {
          setError("Descuadre geométrico: Largo Norte + Largo Sur no puede superar el Largo Total.");
          return;
        }
        body.dimensiones_texto = `${frenteCalc} m x ${largoNum} m`;
        body.superficie_m2 = supCalc;
      }
      const isSlabMod = editMod.cultivo_codigo === "FRESA" || (editMod.slabs_totales ?? 0) > 0;
      if (isSlabMod) {
        if (modSlabsTot) body.slabs_totales = Number(modSlabsTot);
        if (modPlantasSlab) body.plantas_por_slab_objetivo = Number(modPlantasSlab);
      } else if (modMacetasTramo) {
        body.macetas_por_tramo = Number(modMacetasTramo);
      } else if (modPlantasTot) {
        body.plantas_totales = Number(modPlantasTot);
      }

      await apiRequest(`/api/v1/config-operativa/modulos/${editMod.id}/ajustar-densidad`, {
        method: "PUT",
        token: session.access_token,
        body,
      });
      setFeedback(`Módulo ${editMod.modulo_nombre} actualizado a versión ${editMod.version_num + 1} con historial guardado.`);
      setEditMod(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el ajuste.");
    }
  };

  const handleVerHistorial = async (moduloCodigo: string) => {
    try {
      const res = await apiRequest<{ historial: ModuloRow[] }>(
        `/api/v1/config-operativa/modulos/${encodeURIComponent(moduloCodigo)}/historial`,
        { token: session.access_token }
      );
      setHistMod(res.historial ?? []);
    } catch {
      setHistMod([]);
    }
  };

  const openEditContrato = (c: ContratoRow) => {
    setEditCon(c);
    setConPrecioCaja(String(c.precio_fijo_caja));
    setConGracia(String(c.semanas_gracia_planta_nueva));
    setConTarima(String(c.cajas_por_tarima_estandar));
    setConMotivo("");
    setError(null);
    setFeedback(null);
  };

  const handleSaveContrato = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editCon || conMotivo.trim().length < 4) {
      setError("Indica el motivo del adéndum (mínimo 4 caracteres).");
      return;
    }
    setError(null);
    try {
      await apiRequest(`/api/v1/config-operativa/contratos-comerciales/${editCon.id}`, {
        method: "PATCH",
        token: session.access_token,
        body: {
          precio_fijo_caja: Number(conPrecioCaja),
          semanas_gracia_planta_nueva: Number(conGracia),
          cajas_por_tarima_estandar: Number(conTarima),
          motivo_cambio: conMotivo.trim(),
        },
      });
      setFeedback(`Adéndum #${editCon.adendum_num + 1} registrado para ${editCon.comprador_nombre}.`);
      setEditCon(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error registrando adéndum.");
    }
  };

  return (
    <div className="space-y-5">
      <SectionGuide
        title="Configuración Maestra y Calidad PrimusGFS"
        purpose="Administra usuarios/permisos RBAC, parámetros de nómina, módulos, contratos comerciales, almacén y checklist de inocuidad."
        steps={[
          "Empieza en 'Usuarios y Matriz RBAC' para crear o eliminar cuentas con su empresa y rol.",
          "Valida 'Módulos y Cultivos', 'Contratos Comerciales' y 'Presentaciones, Costos y Merqry'.",
          "Revisa el checklist PrimusGFS y la bitácora de auditoría antes de pasar a Producción.",
        ]}
        tip="Todo cambio en parámetros, contratos o usuarios queda registrado automáticamente en la bitácora de auditoría."
      />
      <div className="flex flex-wrap gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-sm">
        <button
          onClick={() => setSubTab("seguridad")}
          className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "seguridad" ? "bg-emerald-900 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <KeyRound className="w-4 h-4" />
          Usuarios y Matriz RBAC
        </button>
        <button
          onClick={() => setSubTab("rh_config")}
          className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "rh_config" ? "bg-emerald-900 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Sliders className="w-4 h-4" />
          RH, Horarios y Baterías
        </button>
        <button
          onClick={() => setSubTab("modulos")}
          className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "modulos" ? "bg-emerald-900 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Settings className="w-4 h-4" />
          Módulos y Cultivos
        </button>
        <button
          onClick={() => setSubTab("contratos")}
          className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "contratos" ? "bg-emerald-900 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Landmark className="w-4 h-4" />
          Contratos Comerciales
        </button>
        <button
          onClick={() => setSubTab("costos_merqry")}
          className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "costos_merqry" ? "bg-emerald-900 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Database className="w-4 h-4" />
          Presentaciones, Costos y Merqry
        </button>
        <button
          onClick={() => setSubTab("soporte")}
          className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "soporte" ? "bg-emerald-900 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Wrench className="w-4 h-4" />
          Almacén y 3.5t
        </button>
        <button
          onClick={() => setSubTab("calidad")}
          className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === "calidad" ? "bg-emerald-900 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          PrimusGFS y Auditoría
        </button>
      </div>

      {feedback && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          {feedback}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">
          {error}
        </div>
      )}

      {(subTab === "seguridad" || subTab === "rh_config" || subTab === "costos_merqry") && (
        <ConfigMaestraPanel session={session} mode={subTab} />
      )}

      {subTab === "modulos" && (
        <div className="space-y-4">
          {editMod && (
            <form
              onSubmit={handleSaveModulo}
              className="bg-emerald-50 border-2 border-emerald-400 rounded-2xl p-4 space-y-3"
            >
              <div className="flex justify-between items-center">
                <h4 className="text-xs font-extrabold text-emerald-950">
                  Ajustar parámetros de {editMod.modulo_nombre} (generará v{editMod.version_num + 1})
                </h4>
                <button type="button" onClick={() => setEditMod(null)}>
                  <X className="w-4 h-4 text-slate-600" />
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                {editMod.cultivo_codigo === "FRESA" || (editMod.slabs_totales ?? 0) > 0 ? (
                  <>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Slabs totales (Fresa)</label>
                      <input
                        type="number"
                        value={modSlabsTot}
                        onChange={(e) => setModSlabsTot(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Plantas / slab</label>
                      <input
                        type="number"
                        step="0.5"
                        value={modPlantasSlab}
                        onChange={(e) => setModPlantasSlab(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                      />
                    </div>
                  </>
                ) : editMod.macetas_por_tramo ? (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Macetas / tramo</label>
                    <input
                      type="number"
                      value={modMacetasTramo}
                      onChange={(e) => setModMacetasTramo(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Plantas totales</label>
                    <input
                      type="number"
                      value={modPlantasTot}
                      onChange={(e) => setModPlantasTot(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                    />
                  </div>
                )}
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Cajas / tarima CHEP</label>
                  <input
                    type="number"
                    value={modCajasTarima}
                    onChange={(e) => setModCajasTarima(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Umbral merma (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={modMerma}
                    onChange={(e) => setModMerma(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Contenedor / Unidad</label>
                  <select
                    value={modContenedorId}
                    onChange={(e) => setModContenedorId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                  >
                    <option value="">-- Mantener --</option>
                    {contenedores.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre} ({c.unidad_conteo})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Sustrato y Condición</label>
                  <select
                    value={modSustratoId}
                    onChange={(e) => setModSustratoId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                  >
                    <option value="">-- Mantener --</option>
                    {sustratos.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nombre} ({s.condicion_uso})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Túneles</label>
                  <input
                    type="number"
                    min={1}
                    value={modTuneles}
                    onChange={(e) => setModTuneles(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Ancho / túnel (m)</label>
                  <input
                    type="number"
                    step="0.1"
                    min={1}
                    value={modAnchoTunel}
                    onChange={(e) => setModAnchoTunel(e.target.value)}
                    placeholder="Ej. 11.5 o 10 o 9.6"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Largo total (m)</label>
                  <input
                    type="number"
                    step="0.5"
                    min={1}
                    value={modLargoTotal}
                    onChange={(e) => setModLargoTotal(e.target.value)}
                    placeholder="Ej. 185 o 80"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Líneas totales</label>
                  <input
                    type="number"
                    min={1}
                    value={modLineasTot}
                    onChange={(e) => setModLineasTot(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Largo Norte (m, opc.)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={modLargoNorte}
                    onChange={(e) => setModLargoNorte(e.target.value)}
                    placeholder="36"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Largo Sur (m, opc.)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={modLargoSur}
                    onChange={(e) => setModLargoSur(e.target.value)}
                    placeholder="40"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Motivo del ajuste *</label>
                  <input
                    type="text"
                    required
                    value={modMotivo}
                    onChange={(e) => setModMotivo(e.target.value)}
                    placeholder="Ej. Ajuste arribo lote planta"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                  />
                </div>
              </div>
              {Number(modTuneles) > 0 && Number(modAnchoTunel) > 0 && Number(modLargoTotal) > 0 && (() => {
                const frente = Number((Number(modTuneles) * Number(modAnchoTunel)).toFixed(2));
                const sup = Number((frente * Number(modLargoTotal)).toFixed(2));
                const prevSup = editMod.superficie_m2 ?? 0;
                const diff = Math.abs(sup - prevSup);
                return (
                  <div
                    className={`p-2.5 rounded-xl text-xs font-bold border ${
                      diff > 1
                        ? "bg-amber-50 border-amber-400 text-amber-950"
                        : "bg-white border-emerald-300 text-emerald-950"
                    }`}
                  >
                    Cuadre geométrico automático: {modTuneles} túneles × {modAnchoTunel} m ={" "}
                    <strong>{frente} m frente</strong> × {modLargoTotal} m largo ={" "}
                    <strong>{sup.toLocaleString("es-MX")} m²</strong> ({(sup / 10000).toFixed(2)} ha)
                    {diff > 1 && prevSup > 0 && (
                      <span className="block text-[11px] text-amber-800 mt-0.5">
                        Aviso: corrige descuadre previo ({prevSup.toLocaleString("es-MX")} m² → {sup.toLocaleString("es-MX")} m²).
                      </span>
                    )}
                  </div>
                );
              })()}
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                Guardar Nueva Versión
              </button>
            </form>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-2.5">Módulo / Dim.</th>
                    <th className="px-4 py-2.5">Empresa / Cultivo</th>
                    <th className="px-4 py-2.5">Contenedor / Sustrato</th>
                    <th className="px-4 py-2.5">Tún. / Lín.</th>
                    <th className="px-4 py-2.5">Unidades</th>
                    <th className="px-4 py-2.5">Plantas</th>
                    <th className="px-4 py-2.5">Tarima</th>
                    <th className="px-4 py-2.5">Ver.</th>
                    <th className="px-4 py-2.5 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredModulos.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <div className="font-bold text-slate-900">{m.modulo_nombre}</div>
                        {m.dimensiones_texto && (
                          <div className="text-[10px] text-slate-500">
                            {m.dimensiones_texto} ({m.superficie_m2?.toLocaleString("es-MX")} m²)
                          </div>
                        )}
                        {(m.largo_norte_m || m.largo_sur_m) && (
                          <div className="text-[10px] font-bold text-indigo-700">
                            N: {m.largo_norte_m}m · S: {m.largo_sur_m}m
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {m.empresa_clave} · {m.cultivo_codigo}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-800">{m.contenedor_nombre || "—"}</div>
                        <div className="text-[10px] text-slate-500">
                          {m.sustrato_nombre ? `${m.sustrato_nombre} (${m.sustrato_condicion})` : "Sin sustrato"}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono">
                        {m.tuneles ?? "—"} / {m.lineas_totales ?? "—"}
                      </td>
                      <td className="px-4 py-2.5 font-mono">
                        {m.cultivo_codigo === "FRESA" || (m.slabs_totales ?? 0) > 0
                          ? `${(m.slabs_totales ?? 0).toLocaleString("es-MX")} ${(m.unidad_conteo || "SLAB").toLowerCase()}s`
                          : `${(m.macetas_totales ?? 0).toLocaleString("es-MX")} ${(m.unidad_conteo || "MACETA").toLowerCase()}s`}
                      </td>
                      <td className="px-4 py-2.5 font-mono font-bold text-emerald-800">
                        {(m.plantas_totales ?? 0).toLocaleString("es-MX")}
                      </td>
                      <td className="px-4 py-2.5">{m.cajas_por_tarima}</td>
                      <td className="px-4 py-2.5">v{m.version_num}</td>
                      <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          onClick={() => openEditModulo(m)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3" /> Ajustar
                        </button>
                        <button
                          onClick={() => void handleVerHistorial(m.modulo_codigo)}
                          className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold inline-flex items-center gap-1"
                        >
                          <History className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {histMod.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <div className="flex justify-between items-center">
                <h4 className="text-xs font-extrabold text-slate-900">
                  Historial de Versiones ({histMod[0].modulo_nombre})
                </h4>
                <button onClick={() => setHistMod([])} className="text-xs text-slate-500 underline">
                  Cerrar
                </button>
              </div>
              {histMod.map((h) => (
                <div key={h.id} className="text-xs flex justify-between border-b border-slate-100 pb-1.5">
                  <span>
                    <strong>v{h.version_num}</strong> ({h.vigente_desde}) — {h.motivo_ajuste}
                  </span>
                  <span className="font-mono">
                    {(h.plantas_totales ?? 0).toLocaleString("es-MX")} plantas
                  </span>
                </div>
              ))}
            </div>
          )}
          <ContenedoresSustratosPanel
            session={session}
            contenedores={contenedores}
            sustratos={sustratos}
            onReload={loadAll}
          />
        </div>
      )}

      {subTab === "contratos" && (
        <div className="space-y-4">
          {editCon && (
            <form
              onSubmit={handleSaveContrato}
              className="bg-emerald-50 border-2 border-emerald-400 rounded-2xl p-4 space-y-3"
            >
              <div className="flex justify-between items-center">
                <h4 className="text-xs font-extrabold text-emerald-950">
                  Registrar Adéndum para {editCon.comprador_nombre} ({editCon.codigo_contrato})
                </h4>
                <button type="button" onClick={() => setEditCon(null)}>
                  <X className="w-4 h-4 text-slate-600" />
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Precio fijo/caja ({editCon.moneda})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={conPrecioCaja}
                    onChange={(e) => setConPrecioCaja(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Semanas gracia</label>
                  <input
                    type="number"
                    value={conGracia}
                    onChange={(e) => setConGracia(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Cajas / tarima</label>
                  <input
                    type="number"
                    value={conTarima}
                    onChange={(e) => setConTarima(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Motivo del adéndum *</label>
                  <input
                    type="text"
                    required
                    value={conMotivo}
                    onChange={(e) => setConMotivo(e.target.value)}
                    placeholder="Ej. Actualización tarifa temporada"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                Guardar Adéndum
              </button>
            </form>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-2.5">Cliente / Comercializador</th>
                    <th className="px-4 py-2.5">Empresa / Cultivo</th>
                    <th className="px-4 py-2.5">Precio Base</th>
                    <th className="px-4 py-2.5">Tarima</th>
                    <th className="px-4 py-2.5">Gracia</th>
                    <th className="px-4 py-2.5">Adéndum</th>
                    <th className="px-4 py-2.5 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredContratos.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-bold text-slate-900">
                        {c.comprador_nombre}
                        <div className="text-[10px] font-mono text-slate-500">{c.codigo_contrato}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        {c.empresa_clave} · {c.cultivo_codigo}
                      </td>
                      <td className="px-4 py-2.5 font-mono">
                        {c.precio_fijo_caja > 0
                          ? `$${c.precio_fijo_caja.toFixed(2)} ${c.moneda}/caja`
                          : c.precio_referencia_kg
                          ? `$${c.precio_referencia_kg.toFixed(2)} ${c.moneda}/kg`
                          : `Semanal (${c.moneda})`}
                      </td>
                      <td className="px-4 py-2.5">{c.cajas_por_tarima_estandar}</td>
                      <td className="px-4 py-2.5">{c.semanas_gracia_planta_nueva} sem.</td>
                      <td className="px-4 py-2.5">#{c.adendum_num}</td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          onClick={() => openEditContrato(c)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3" /> Adéndum
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === "soporte" && <AlmacenMantenimientoPanel session={session} />}

      {subTab === "calidad" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Checklist PrimusGFS */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
              Checklist Diario de Inocuidad y Calidad (PrimusGFS)
            </h3>
            <div className="space-y-2">
              {PRIMUS_CHECKLIST.map((item, idx) => (
                <label
                  key={idx}
                  className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs cursor-pointer hover:bg-emerald-50/50"
                >
                  <input
                    type="checkbox"
                    checked={!!primusChecked[idx]}
                    onChange={(e) =>
                      setPrimusChecked((prev) => ({ ...prev, [idx]: e.target.checked }))
                    }
                    className="mt-0.5 rounded text-emerald-700"
                  />
                  <span className={primusChecked[idx] ? "line-through text-slate-400" : "text-slate-800"}>
                    {item}
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* Bitácora de Auditoría */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-emerald-700" />
              Bitácora Reciente de Cambios y Auditoría
            </h3>
            {auditoria.length === 0 ? (
              <div className="text-xs text-slate-500 py-8 text-center">
                Los cambios en módulos, contratos, evaluaciones y plantillas quedan registrados automáticamente con usuario y fecha.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                {auditoria.map((a) => (
                  <div key={a.id} className="py-2 text-xs flex justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-900">{a.accion}</span>{" "}
                      <span className="text-slate-500">({a.modulo})</span>
                      <div className="text-[10px] text-slate-500">Por: {a.actor_username}</div>
                    </div>
                    <div className="text-[10px] text-slate-400 whitespace-nowrap">
                      {a.creado_en?.slice(0, 16).replace("T", " ")}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
