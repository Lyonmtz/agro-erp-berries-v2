import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Box,
  Calculator,
  CheckCircle2,
  Download,
  MinusCircle,
  Plus,
  PlusCircle,
  RefreshCw,
  ShoppingCart,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import { exportObjectsToCsv } from "../utils/exportCsv";
import { SectionGuide } from "./ui/UxHelpers";

interface Props {
  session: AuthSession;
}

export interface EmpaqueCatalogoItem {
  id: string;
  codigo: string;
  comercializadora: string;
  cultivo_codigo: "FRAMB" | "FRESA" | "ARAND";
  modalidad: "COMPRA_PROPIA" | "CONSIGNACION";
  tipo_destino: "EXPORTACION" | "NACIONAL";
  nombre_empaque: string;
  clams_por_caja: number;
  cajas_por_tarima: number;
  costo_unitario_caja_mxn: number;
  stock_minimo_cajas: number;
  stock_carton: number;
  stock_clamshells: number;
  stock_tarimas: number;
  total_recibido_cajas: number;
  total_usado_cajas: number;
  bajo_minimo: boolean;
}

interface PlanRow {
  empaque_id: string;
  codigo: string;
  comercializadora: string;
  cultivo_codigo: string;
  tipo_destino: string;
  nombre_empaque: string;
  modalidad: string;
  cajas_proyectadas: number;
  stock_actual_cajas: number;
  faltante_cajas_pedir: number;
  faltante_clamshells_pedir: number;
  tarimas_estimadas: number;
  costo_unitario_mxn: number;
  costo_estimado_mxn: number;
}

const CULTIVO_LABEL: Record<string, string> = {
  FRAMB: "Frambuesa",
  FRESA: "Fresa",
  ARAND: "Arándano",
};

export const EmpaquesComercializadorasPanel: React.FC<Props> = ({ session }) => {
  const [innerTab, setInnerTab] = useState<"bodega" | "planeador" | "nuevo">("bodega");
  const [items, setItems] = useState<EmpaqueCatalogoItem[]>([]);
  const [resumen, setResumen] = useState({
    total_empaques: 0,
    compra_propia_count: 0,
    consignacion_count: 0,
    stock_carton_compra_propia: 0,
    stock_carton_consignacion: 0,
    alertas_bajo_minimo: 0,
  });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Movimiento rápido (+ Entrada o - Consumo)
  const [movTarget, setMovTarget] = useState<{
    item: EmpaqueCatalogoItem;
    modo: "ENTRADA" | "SALIDA";
  } | null>(null);
  const [movCajas, setMovCajas] = useState(500);
  const [movTarimas, setMovTarimas] = useState(0);
  const [movTipoSalida, setMovTipoSalida] = useState<
    "USO_EMPAQUE" | "MERMA_DANO" | "DEVOLUCION_CONSIGNACION"
  >("USO_EMPAQUE");
  const [movFolio, setMovFolio] = useState("");
  const [movObs, setMovObs] = useState("");

  // Planeador de compras
  const [horizonte, setHorizonte] = useState("Próxima Semana");
  const [proyecciones, setProyecciones] = useState<Record<string, string>>({});
  const [planResult, setPlanResult] = useState<{
    horizonte: string;
    costo_total_compras_propias_mxn: number;
    compras_propias: PlanRow[];
    reposiciones_consignacion: PlanRow[];
  } | null>(null);

  // Nuevo empaque / comercializadora
  const [newCodigo, setNewCodigo] = useState("");
  const [newComercializadora, setNewComercializadora] = useState("");
  const [newCultivo, setNewCultivo] = useState<"FRAMB" | "FRESA" | "ARAND">("FRAMB");
  const [newModalidad, setNewModalidad] = useState<"COMPRA_PROPIA" | "CONSIGNACION">(
    "CONSIGNACION"
  );
  const [newDestino, setNewDestino] = useState<"EXPORTACION" | "NACIONAL">("EXPORTACION");
  const [newNombre, setNewNombre] = useState("");
  const [newClams, setNewClams] = useState(12);
  const [newPorTarima, setNewPorTarima] = useState(240);
  const [newCosto, setNewCosto] = useState(0);
  const [newMinimo, setNewMinimo] = useState(500);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        resumen: typeof resumen;
        items: EmpaqueCatalogoItem[];
      }>("/api/v1/empaque/materiales/catalogo", { token: session.access_token });
      setItems(res.items ?? []);
      if (res.resumen) setResumen(res.resumen);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando catálogo de empaques.");
    } finally {
      setLoading(false);
    }
  }, [session.access_token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleRegistrarMovimiento = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movTarget) return;
    setSaving(true);
    setErr(null);
    setMsg(null);
    try {
      const tipo =
        movTarget.modo === "ENTRADA"
          ? movTarget.item.modalidad === "CONSIGNACION"
            ? "CONSIGNACION_RECIBIDA"
            : "COMPRA_INGRESO"
          : movTipoSalida;
      await apiRequest("/api/v1/empaque/materiales/movimientos", {
        method: "POST",
        token: session.access_token,
        body: {
          empaque_id: movTarget.item.id,
          tipo_movimiento: tipo,
          cajas_carton: Math.abs(Number(movCajas) || 0),
          tarimas: Math.abs(Number(movTarimas) || 0),
          referencia_folio: movFolio.trim() || null,
          observaciones: movObs.trim() || null,
        },
      });
      setMsg(
        movTarget.modo === "ENTRADA"
          ? `¡Entrada registrada! +${movCajas} cajas de ${movTarget.item.nombre_empaque}.`
          : `¡Consumo registrado! -${movCajas} cajas de ${movTarget.item.nombre_empaque}.`
      );
      setMovTarget(null);
      setMovFolio("");
      setMovObs("");
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error registrando movimiento de empaque.");
    } finally {
      setSaving(false);
    }
  };

  const handleCalcularPlan = async () => {
    setErr(null);
    setMsg(null);
    const payloadItems = items
      .map((it) => ({
        empaque_id: it.id,
        cajas_proyectadas: Math.max(0, Number(proyecciones[it.id] || 0)),
      }))
      .filter((x) => x.cajas_proyectadas > 0);
    if (!payloadItems.length) {
      setErr("Escribe cuántas cajas proyectas empacar en al menos un empaque.");
      return;
    }
    setSaving(true);
    try {
      const res = await apiRequest<{
        horizonte: string;
        costo_total_compras_propias_mxn: number;
        compras_propias: PlanRow[];
        reposiciones_consignacion: PlanRow[];
      }>("/api/v1/empaque/materiales/planear-compras", {
        method: "POST",
        token: session.access_token,
        body: { horizonte_label: horizonte, items: payloadItems },
      });
      setPlanResult(res);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "No se pudo calcular la planeación.");
    } finally {
      setSaving(false);
    }
  };

  const handleCrearEmpaque = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr(null);
    setMsg(null);
    try {
      await apiRequest("/api/v1/empaque/materiales/catalogo", {
        method: "POST",
        token: session.access_token,
        body: {
          codigo: newCodigo.trim().toUpperCase(),
          comercializadora: newComercializadora.trim(),
          cultivo_codigo: newCultivo,
          modalidad: newModalidad,
          tipo_destino: newDestino,
          nombre_empaque: newNombre.trim(),
          clams_por_caja: Number(newClams) || 12,
          cajas_por_tarima: Number(newPorTarima) || 240,
          costo_unitario_caja_mxn: newModalidad === "CONSIGNACION" ? 0 : Number(newCosto) || 0,
          stock_minimo_cajas: Number(newMinimo) || 500,
        },
      });
      setMsg(`¡Empaque "${newNombre.trim()}" agregado correctamente!`);
      setNewCodigo("");
      setNewComercializadora("");
      setNewNombre("");
      setInnerTab("bodega");
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "No se pudo crear el empaque.");
    } finally {
      setSaving(false);
    }
  };

  const compraPropiaItems = items.filter((i) => i.modalidad === "COMPRA_PROPIA");
  const consignacionItems = items.filter((i) => i.modalidad === "CONSIGNACION");

  const renderTable = (
    list: EmpaqueCatalogoItem[],
    titulo: string,
    subtitulo: string,
    tone: "emerald" | "indigo"
  ) => (
    <div
      className={`bg-white rounded-2xl border-2 shadow-sm overflow-hidden ${
        tone === "emerald" ? "border-emerald-200" : "border-indigo-200"
      }`}
    >
      <div
        className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${
          tone === "emerald" ? "bg-emerald-50/70" : "bg-indigo-50/70"
        }`}
      >
        <div>
          <h3 className="text-xs sm:text-sm font-black text-slate-900">{titulo}</h3>
          <p className="text-[11px] text-slate-600">{subtitulo}</p>
        </div>
        <span className="text-xs font-extrabold px-2.5 py-1 rounded-full bg-white border border-slate-200">
          {list.length} empaque(s)
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left border-collapse">
          <thead className="bg-slate-50 border-b text-[10px] uppercase text-slate-600">
            <tr>
              <th className="py-2.5 px-3">Comercializadora / Empaque</th>
              <th className="py-2.5 px-3">Fruta / Destino</th>
              <th className="py-2.5 px-3 text-right">Recibido</th>
              <th className="py-2.5 px-3 text-right">Usado</th>
              <th className="py-2.5 px-3 text-right">Saldo en Bodega</th>
              <th className="py-2.5 px-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((it) => (
              <tr key={it.id} className="hover:bg-slate-50/70">
                <td className="py-2.5 px-3">
                  <div className="font-extrabold text-slate-900">{it.comercializadora}</div>
                  <div className="text-[11px] text-slate-600">{it.nombre_empaque}</div>
                  <div className="text-[10px] font-mono text-slate-400">
                    {it.codigo} · {it.clams_por_caja} clams/caja
                    {it.modalidad === "COMPRA_PROPIA" && it.costo_unitario_caja_mxn > 0
                      ? ` · $${it.costo_unitario_caja_mxn.toFixed(2)}/caja`
                      : ""}
                  </div>
                </td>
                <td className="py-2.5 px-3">
                  <span className="font-bold text-slate-800 block">
                    {CULTIVO_LABEL[it.cultivo_codigo]}
                  </span>
                  <span
                    className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      it.tipo_destino === "NACIONAL"
                        ? "bg-amber-100 text-amber-900"
                        : "bg-sky-100 text-sky-900"
                    }`}
                  >
                    {it.tipo_destino === "NACIONAL" ? "Nacional" : "Exportación"}
                  </span>
                </td>
                <td className="py-2.5 px-3 text-right font-mono text-emerald-800">
                  +{it.total_recibido_cajas.toLocaleString("es-MX")}
                </td>
                <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                  -{it.total_usado_cajas.toLocaleString("es-MX")}
                </td>
                <td className="py-2.5 px-3 text-right">
                  <span
                    className={`px-2.5 py-0.5 rounded-full font-black text-xs ${
                      it.bajo_minimo
                        ? "bg-rose-100 text-rose-900"
                        : "bg-emerald-100 text-emerald-900"
                    }`}
                  >
                    {it.stock_carton.toLocaleString("es-MX")} cjs
                  </span>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    {it.stock_clamshells.toLocaleString("es-MX")} clams · mín {it.stock_minimo_cajas}
                  </div>
                </td>
                <td className="py-2.5 px-3 text-right whitespace-nowrap">
                  <div className="inline-flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMovTarget({ item: it, modo: "ENTRADA" });
                        setMovCajas(500);
                        setMovTarimas(0);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11px] inline-flex items-center gap-1"
                    >
                      <PlusCircle className="w-3.5 h-3.5" />
                      {it.modalidad === "CONSIGNACION" ? "Recibir" : "Compra"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMovTarget({ item: it, modo: "SALIDA" });
                        setMovCajas(50);
                        setMovTipoSalida("USO_EMPAQUE");
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 font-bold text-[11px] inline-flex items-center gap-1"
                    >
                      <MinusCircle className="w-3.5 h-3.5" />
                      Usar
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <SectionGuide
        title="Empaques Multi-Comercializadora (Compra Propia vs Consignación)"
        purpose="Separa los empaques que compramos (Nacional de los 3 cultivos y Mastronardi) de los que recibimos a consignación (Hortifrut, Crystal Farms y nuevas comercializadoras) para descontarlos poco a poco y planear compras exactas."
        steps={[
          "En 'Bodega de Empaques' registra las entradas de compra o consignación y descuenta lo que se va usando (o automáticamente al registrar Salida en Cámara Fría).",
          "En 'Planeador de Compras' escribe cuántas cajas estimas cortar y el sistema separa qué tienes que COMPRAR vs qué tienes que PEDIR a consignación.",
          "En '+ Nueva Comercializadora' agrega tu 3ª, 4ª o 5ª comercializadora en 30 segundos.",
        ]}
      />

      {/* Navegación interna */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setInnerTab("bodega")}
            className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 ${
              innerTab === "bodega"
                ? "bg-emerald-900 text-white"
                : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Box className="w-4 h-4" />
            1. Bodega de Empaques ({resumen.total_empaques})
          </button>
          <button
            type="button"
            onClick={() => setInnerTab("planeador")}
            className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 ${
              innerTab === "planeador"
                ? "bg-amber-600 text-white"
                : "bg-amber-50 border border-amber-300 text-amber-950 hover:bg-amber-100"
            }`}
          >
            <ShoppingCart className="w-4 h-4" />
            2. Planeador de Compras y Pedidos
          </button>
          <button
            type="button"
            onClick={() => setInnerTab("nuevo")}
            className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 ${
              innerTab === "nuevo"
                ? "bg-slate-900 text-white"
                : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Plus className="w-4 h-4" />
            3. Agregar Comercializadora / Empaque
          </button>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="p-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700"
          title="Actualizar"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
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

      {/* Modal/panel inline de movimiento */}
      {movTarget && (
        <form
          onSubmit={handleRegistrarMovimiento}
          className="bg-sky-50 border-2 border-sky-400 rounded-2xl p-4 space-y-3 text-xs shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-black text-sky-950 text-sm">
              {movTarget.modo === "ENTRADA"
                ? movTarget.item.modalidad === "CONSIGNACION"
                  ? `Recibir Empaque a Consignación: ${movTarget.item.comercializadora}`
                  : `Registrar Compra Propia: ${movTarget.item.comercializadora}`
                : `Descontar Uso / Merma: ${movTarget.item.comercializadora}`}
            </h4>
            <button
              type="button"
              onClick={() => setMovTarget(null)}
              className="font-bold text-slate-500 hover:text-slate-800"
            >
              Cerrar
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div>
              <label className="block font-bold text-slate-600 mb-1">Cajas de cartón</label>
              <input
                type="number"
                min={1}
                value={movCajas}
                onChange={(e) => setMovCajas(Math.max(1, Number(e.target.value) || 0))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-black text-sm"
              />
              <span className="text-[10px] text-slate-500">
                Clams automáticos: {(movCajas * movTarget.item.clams_por_caja).toLocaleString("es-MX")}
              </span>
            </div>
            {movTarget.modo === "SALIDA" ? (
              <div>
                <label className="block font-bold text-slate-600 mb-1">Motivo</label>
                <select
                  value={movTipoSalida}
                  onChange={(e) =>
                    setMovTipoSalida(
                      e.target.value as "USO_EMPAQUE" | "MERMA_DANO" | "DEVOLUCION_CONSIGNACION"
                    )
                  }
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-bold"
                >
                  <option value="USO_EMPAQUE">Uso en empaque / cosecha</option>
                  <option value="MERMA_DANO">Cartón dañado / merma</option>
                  {movTarget.item.modalidad === "CONSIGNACION" && (
                    <option value="DEVOLUCION_CONSIGNACION">Devolución a comercializadora</option>
                  )}
                </select>
              </div>
            ) : (
              <div>
                <label className="block font-bold text-slate-600 mb-1">Tarimas (opcional)</label>
                <input
                  type="number"
                  min={0}
                  value={movTarimas}
                  onChange={(e) => setMovTarimas(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold"
                />
              </div>
            )}
            <div>
              <label className="block font-bold text-slate-600 mb-1">Folio / Remisión</label>
              <input
                value={movFolio}
                onChange={(e) => setMovFolio(e.target.value)}
                placeholder="Ej. REM-2026-014"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-600 mb-1">Notas</label>
              <input
                value={movObs}
                onChange={(e) => setMovObs(e.target.value)}
                placeholder="Observaciones..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setMovTarget(null)}
              className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 font-bold text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white font-black"
            >
              {saving ? "Guardando..." : "Guardar Movimiento"}
            </button>
          </div>
        </form>
      )}

      {/* SUB-VISTA 1: BODEGA DE EMPAQUES */}
      {innerTab === "bodega" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-emerald-50 rounded-2xl p-3.5 border border-emerald-200">
              <div className="text-[11px] font-bold text-emerald-800 uppercase">
                Stock Compra Propia
              </div>
              <div className="text-2xl font-black text-emerald-950">
                {resumen.stock_carton_compra_propia.toLocaleString("es-MX")} cjs
              </div>
              <div className="text-[11px] text-emerald-700">
                Nacional + Mastronardi ({resumen.compra_propia_count} formatos)
              </div>
            </div>
            <div className="bg-indigo-50 rounded-2xl p-3.5 border border-indigo-200">
              <div className="text-[11px] font-bold text-indigo-800 uppercase">
                Stock a Consignación
              </div>
              <div className="text-2xl font-black text-indigo-950">
                {resumen.stock_carton_consignacion.toLocaleString("es-MX")} cjs
              </div>
              <div className="text-[11px] text-indigo-700">
                Hortifrut, Crystal Farms… ({resumen.consignacion_count} formatos)
              </div>
            </div>
            <div className="bg-amber-50 rounded-2xl p-3.5 border border-amber-300">
              <div className="text-[11px] font-bold text-amber-800 uppercase">Bajo Mínimo</div>
              <div className="text-2xl font-black text-amber-950">
                {resumen.alertas_bajo_minimo}
              </div>
              <div className="text-[11px] text-amber-700">Empaques por resurtir</div>
            </div>
            <div className="bg-white rounded-2xl p-3.5 border border-slate-200">
              <div className="text-[11px] font-bold text-slate-600 uppercase">
                Consumo Automático
              </div>
              <div className="text-xs font-black text-slate-900 mt-1">Conectado a Cámara Fría</div>
              <div className="text-[11px] text-slate-500">
                Al sacar fruta en frío se descuenta poco a poco
              </div>
            </div>
          </div>

          {renderTable(
            compraPropiaItems,
            "Empaques de COMPRA PROPIA (Nacional y Mastronardi)",
            "Nosotros compramos este cartón y clamshells. Úsalo para planear presupuesto de compras.",
            "emerald"
          )}

          {renderTable(
            consignacionItems,
            "Empaques a CONSIGNACIÓN (Hortifrut, Crystal Farms y otras)",
            "Nos los entrega la comercializadora a consignación y se van descontando poco a poco.",
            "indigo"
          )}
        </div>
      )}

      {/* SUB-VISTA 2: PLANEADOR DE COMPRAS Y CONSIGNACIÓN */}
      {innerTab === "planeador" && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
                  <Calculator className="w-4 h-4 text-amber-600" />
                  Planeador de Compras de Empaque (Proyección vs Bodega)
                </h3>
                <p className="text-xs text-slate-500">
                  Escribe cuántas cajas proyectas empacar por comercializadora y Nacional. El sistema resta tu stock actual y separa <strong>Compras Propias</strong> de <strong>Pedidos a Consignación</strong>.
                </p>
              </div>
              <input
                value={horizonte}
                onChange={(e) => setHorizonte(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold w-44"
                placeholder="Ej. Semana 10"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 border-b text-[10px] uppercase text-slate-600">
                  <tr>
                    <th className="py-2 px-3">Comercializadora / Empaque</th>
                    <th className="py-2 px-3">Modalidad</th>
                    <th className="py-2 px-3 text-right">Stock Hoy</th>
                    <th className="py-2 px-3 text-right">Cajas Proyectadas</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {items.map((it) => (
                    <tr key={it.id}>
                      <td className="py-2 px-3">
                        <span className="font-bold text-slate-900">{it.comercializadora}</span> —{" "}
                        {it.nombre_empaque} ({CULTIVO_LABEL[it.cultivo_codigo]})
                      </td>
                      <td className="py-2 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                            it.modalidad === "COMPRA_PROPIA"
                              ? "bg-emerald-100 text-emerald-900"
                              : "bg-indigo-100 text-indigo-900"
                          }`}
                        >
                          {it.modalidad === "COMPRA_PROPIA" ? "Compra Propia" : "Consignación"}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold">
                        {it.stock_carton.toLocaleString("es-MX")} cjs
                      </td>
                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          min={0}
                          value={proyecciones[it.id] ?? ""}
                          onChange={(e) =>
                            setProyecciones((prev) => ({ ...prev, [it.id]: e.target.value }))
                          }
                          placeholder="0"
                          className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-300 text-right font-mono font-bold"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleCalcularPlan()}
              className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black"
            >
              {saving ? "Calculando..." : "Calcular Compras y Pedidos a Consignación"}
            </button>
          </div>

          {planResult && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Lista A: Compras Propias */}
              <div className="bg-white rounded-2xl border-2 border-emerald-400 p-4 space-y-3 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-black text-emerald-950">
                      1. COMPRAS PROPIAS ({planResult.horizonte})
                    </h4>
                    <p className="text-xs text-emerald-800 font-bold">
                      Presupuesto estimado: $
                      {planResult.costo_total_compras_propias_mxn.toLocaleString("es-MX", {
                        minimumFractionDigits: 2,
                      })}{" "}
                      MXN
                    </p>
                  </div>
                  {planResult.compras_propias.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        exportObjectsToCsv(
                          "Orden_Compras_Empaque_Propio.csv",
                          [
                            { key: "comercializadora", label: "Comercializadora" },
                            { key: "nombre_empaque", label: "Empaque" },
                            { key: "cajas_proyectadas", label: "Proyectado" },
                            { key: "stock_actual_cajas", label: "Stock Hoy" },
                            { key: "faltante_cajas_pedir", label: "Cartones a Comprar" },
                            { key: "faltante_clamshells_pedir", label: "Clamshells a Comprar" },
                            { key: "costo_estimado_mxn", label: "Costo Est. MXN" },
                          ],
                          planResult.compras_propias as unknown as Record<string, unknown>[]
                        )
                      }
                      className="px-3 py-1.5 rounded-lg bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" /> CSV
                    </button>
                  )}
                </div>
                {planResult.compras_propias.length === 0 ? (
                  <p className="text-xs text-slate-500">Sin compras propias requeridas.</p>
                ) : (
                  <div className="divide-y text-xs">
                    {planResult.compras_propias.map((r) => (
                      <div key={r.empaque_id} className="py-2 flex justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900">
                            {r.comercializadora} · {r.nombre_empaque}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Proyectado: {r.cajas_proyectadas} · Stock hoy: {r.stock_actual_cajas}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-black text-emerald-900">
                            Comprar: {r.faltante_cajas_pedir.toLocaleString("es-MX")} cjs
                          </div>
                          <div className="text-[11px] text-slate-600">
                            {r.faltante_clamshells_pedir.toLocaleString("es-MX")} clams · $
                            {r.costo_estimado_mxn.toLocaleString("es-MX")}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Lista B: Pedidos a Consignación */}
              <div className="bg-white rounded-2xl border-2 border-indigo-400 p-4 space-y-3 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-black text-indigo-950">
                      2. SOLICITAR A CONSIGNACIÓN ({planResult.horizonte})
                    </h4>
                    <p className="text-xs text-indigo-700 font-semibold">
                      Sin compra directa — solicitar envío a cada comercializadora
                    </p>
                  </div>
                  {planResult.reposiciones_consignacion.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        exportObjectsToCsv(
                          "Solicitud_Empaque_Consignacion.csv",
                          [
                            { key: "comercializadora", label: "Comercializadora" },
                            { key: "nombre_empaque", label: "Empaque" },
                            { key: "cajas_proyectadas", label: "Proyectado" },
                            { key: "stock_actual_cajas", label: "Saldo Consignación" },
                            { key: "faltante_cajas_pedir", label: "Cartones a Pedir" },
                            { key: "faltante_clamshells_pedir", label: "Clamshells a Pedir" },
                            { key: "tarimas_estimadas", label: "Tarimas Est." },
                          ],
                          planResult.reposiciones_consignacion as unknown as Record<string, unknown>[]
                        )
                      }
                      className="px-3 py-1.5 rounded-lg bg-indigo-800 text-white text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" /> CSV
                    </button>
                  )}
                </div>
                {planResult.reposiciones_consignacion.length === 0 ? (
                  <p className="text-xs text-slate-500">Sin pedidos a consignación requeridos.</p>
                ) : (
                  <div className="divide-y text-xs">
                    {planResult.reposiciones_consignacion.map((r) => (
                      <div key={r.empaque_id} className="py-2 flex justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900">
                            {r.comercializadora} · {r.nombre_empaque}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Proyectado: {r.cajas_proyectadas} · Saldo hoy: {r.stock_actual_cajas}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-black text-indigo-900">
                            Pedir: {r.faltante_cajas_pedir.toLocaleString("es-MX")} cjs
                          </div>
                          <div className="text-[11px] text-slate-600">
                            {r.faltante_clamshells_pedir.toLocaleString("es-MX")} clams ·{" "}
                            {r.tarimas_estimadas} tarimas
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-VISTA 3: AGREGAR COMERCIALIZADORA / EMPAQUE */}
      {innerTab === "nuevo" && (
        <form
          onSubmit={handleCrearEmpaque}
          className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs shadow-sm"
        >
          <h3 className="text-sm font-black text-slate-900">
            Agregar Nueva Comercializadora o Formato de Empaque
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block font-bold text-slate-600 mb-1">Comercializadora</label>
              <input
                value={newComercializadora}
                onChange={(e) => setNewComercializadora(e.target.value)}
                required
                placeholder="Ej. Driscoll's, BerryMex, Mercado Nacional..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-600 mb-1">Nombre del Empaque</label>
              <input
                value={newNombre}
                onChange={(e) => setNewNombre(e.target.value)}
                required
                placeholder="Ej. Caja Exportación 12x6 oz Driscoll's"
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-600 mb-1">Clave corta única</label>
              <input
                value={newCodigo}
                onChange={(e) => setNewCodigo(e.target.value.toUpperCase())}
                required
                placeholder="Ej. EMP-DRISC-FRAMB"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono uppercase"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-600 mb-1">Fruta</label>
              <select
                value={newCultivo}
                onChange={(e) => setNewCultivo(e.target.value as "FRAMB" | "FRESA" | "ARAND")}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold"
              >
                <option value="FRAMB">Frambuesa</option>
                <option value="FRESA">Fresa</option>
                <option value="ARAND">Arándano</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-600 mb-1">¿Cómo se consigue el empaque?</label>
              <select
                value={newModalidad}
                onChange={(e) =>
                  setNewModalidad(e.target.value as "COMPRA_PROPIA" | "CONSIGNACION")
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold"
              >
                <option value="CONSIGNACION">A Consignación (nos lo entrega la comercializadora)</option>
                <option value="COMPRA_PROPIA">Compra Propia (lo compramos nosotros)</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-600 mb-1">Destino</label>
              <select
                value={newDestino}
                onChange={(e) => setNewDestino(e.target.value as "EXPORTACION" | "NACIONAL")}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold"
              >
                <option value="EXPORTACION">Exportación</option>
                <option value="NACIONAL">Nacional</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-600 mb-1">Clamshells por caja</label>
              <input
                type="number"
                min={1}
                value={newClams}
                onChange={(e) => setNewClams(Number(e.target.value) || 12)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-600 mb-1">Cajas por tarima</label>
              <input
                type="number"
                min={1}
                value={newPorTarima}
                onChange={(e) => setNewPorTarima(Number(e.target.value) || 240)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-600 mb-1">
                {newModalidad === "CONSIGNACION"
                  ? "Stock mínimo de aviso (cajas)"
                  : "Costo estimado por caja (MXN)"}
              </label>
              {newModalidad === "CONSIGNACION" ? (
                <input
                  type="number"
                  min={0}
                  value={newMinimo}
                  onChange={(e) => setNewMinimo(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              ) : (
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={newCosto}
                  onChange={(e) => setNewCosto(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-black"
          >
            {saving ? "Guardando..." : "Guardar Comercializadora / Empaque"}
          </button>
        </form>
      )}
    </div>
  );
};
