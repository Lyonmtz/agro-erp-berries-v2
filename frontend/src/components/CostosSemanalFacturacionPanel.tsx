import React, { useCallback, useEffect, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  CreditCard,
  FileSpreadsheet,
  Plus,
  Receipt,
  Upload,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";

interface SerieSemanalRow {
  anio: number;
  semana_num: number;
  cajas_facturadas: number;
  ingresos_facturados_mxn: number;
  cobrado_mxn: number;
  costos_merqry_mxn: number;
  costos_efectivo_erp_mxn: number;
  costos_totales_mxn: number;
  utilidad_semanal_mxn: number;
  cajas_acumuladas_ytd: number;
  ingresos_acumulados_ytd_mxn: number;
  costos_acumulados_ytd_mxn: number;
  utilidad_acumulada_ytd_mxn: number;
  margen_ytd_pct: number;
}

interface MovSemanalRow {
  id: string;
  anio: number;
  semana_num: number;
  codigo_capitulo: string;
  fuente: string;
  modulo_clave: string | null;
  concepto: string;
  cuenta_merqry: string | null;
  cantidad: number;
  unidad: string;
  precio_unitario_mxn: number;
  monto_mxn: number;
}

interface FacturaRow {
  id: string;
  anio: number;
  semana_num: number;
  canal: "EXPORTACION" | "NACIONAL";
  cliente: string;
  folio_factura: string;
  fecha_emision: string;
  cajas_facturadas: number;
  precio_unitario_origen: number;
  moneda: "USD" | "MXN";
  tipo_cambio: number;
  importe_neto_mxn: number;
  monto_pagado_mxn: number;
  saldo_por_cobrar_mxn: number;
  estatus_pago: "PENDIENTE" | "PARCIAL" | "PAGADA";
  referencia_pago: string | null;
  presentacion_empaque?: string;
  costo_empaque_generado_mxn?: number;
}

interface RecetaEmpaque {
  id: number;
  codigo: string;
  nombre: string;
  canal: "EXPORTACION" | "NACIONAL";
  cajas_por_pallet: number;
  clams_por_caja: number;
  costo_caja_mxn: number;
  desglose_notas: string | null;
}

interface SemanalResp {
  resumen_cobranza: {
    total_facturas: number;
    cajas_facturadas_total: number;
    total_facturado_mxn: number;
    total_cobrado_mxn: number;
    saldo_por_cobrar_mxn: number;
  };
  serie_semanal: SerieSemanalRow[];
  movimientos: MovSemanalRow[];
  facturas: FacturaRow[];
}

const CAPITULOS_OPCIONES = [
  { cod: "PLANTA", label: "1. Planta" },
  { cod: "MACETAS", label: "2. Macetas / Bolis / Bolsas" },
  { cod: "SUSTRATO", label: "3. Sustrato (Fibra de Coco)" },
  { cod: "EMPAQUE", label: "4. Empaque (Cajas/Clamshells)" },
  { cod: "AGROQUIMICOS", label: "5. Agroquímicos" },
  { cod: "FERTILIZANTES", label: "6. Fertilizantes" },
  { cod: "AGUA_TRATADA", label: "7. Agua Tratada" },
  { cod: "POLINIZACION", label: "8. Polinización" },
  { cod: "MO_COSECHA", label: "9. M.O. Cosecha (Destajo)" },
  { cod: "LABORES_CULTURALES", label: "10. Labores Culturales" },
  { cod: "PERSONAL_ADMIN", label: "11. Personal Administrativo" },
  { cod: "ALIMENTACION", label: "12. Alimentación Cosechadores" },
  { cod: "CAMARA_FRIA", label: "13. Cámara Fría / Preenfrío" },
  { cod: "GASTOS_INDIRECTOS", label: "14. Gastos Indirectos" },
  { cod: "DESC_DIF_PRECIO", label: "15. Descuento Dif. Precio" },
  { cod: "GASTOS_CONSOLIDACION", label: "16. Gastos Consolidación" },
  { cod: "GASTOS_FLETE_CLIENTE", label: "17. Gastos Flete Cliente" },
];

const fmtMxn = (n: number) =>
  `$${n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function CostosSemanalFacturacionPanel({
  session,
  cicloId,
  mode,
  onChanged,
}: {
  session: AuthSession;
  cicloId: number;
  mode: "semanal" | "facturacion";
  onChanged: () => Promise<void>;
}) {
  const [data, setData] = useState<SemanalResp | null>(null);
  const [recetas, setRecetas] = useState<RecetaEmpaque[]>([]);

  // Form captura semanal
  const [anio, setAnio] = useState(String(new Date().getFullYear()));
  const [semana, setSemana] = useState("48");
  const [capCod, setCapCod] = useState("EMPAQUE");
  const [fuente, setFuente] = useState<"CAPTURA_MANUAL" | "ERP_EFECTIVO" | "CAMPO_ERP" | "MERQRY_IMPORT">(
    "ERP_EFECTIVO"
  );
  const [concepto, setConcepto] = useState("");
  const [cantidad, setCantidad] = useState("1");
  const [unidad, setUnidad] = useState("CAJA");
  const [precioUnit, setPrecioUnit] = useState("");
  const [montoDirecto, setMontoDirecto] = useState("");
  const [csvFile, setCsvFile] = useState<File | null>(null);

  // Form factura cajas
  const [fCanal, setFCanal] = useState<"EXPORTACION" | "NACIONAL">("EXPORTACION");
  const [fCliente, setFCliente] = useState("");
  const [fFolio, setFFolio] = useState("");
  const [fSemana, setFSemana] = useState("48");
  const [fCajas, setFCajas] = useState("240");
  const [fPrecio, setFPrecio] = useState("19.50");
  const [fMoneda, setFMoneda] = useState<"USD" | "MXN">("USD");
  const [fTc, setFTc] = useState("18.50");
  const [fComision, setFComision] = useState("0");
  const [fPresentacion, setFPresentacion] = useState("EXP_12OZ");
  const [fAutoEmpaque, setFAutoEmpaque] = useState(true);
  const [fAutoCamaraFria, setFAutoCamaraFria] = useState(false);

  // Pago rápido
  const [payFactId, setPayFactId] = useState<string | null>(null);
  const [payMonto, setPayMonto] = useState("");
  const [payRef, setPayRef] = useState("");

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [res, recRes] = await Promise.all([
        apiRequest<SemanalResp>(`/api/v1/costos-org/ciclos/${cicloId}/semanal`, {
          token: session.access_token,
        }),
        apiRequest<{ recetas: RecetaEmpaque[] }>("/api/v1/costos-org/recetas-empaque", {
          token: session.access_token,
        }),
      ]);
      setData(res);
      setRecetas(recRes.recetas);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando control semanal.");
    }
  }, [session.access_token, cicloId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveMov = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/costos-org/ciclos/${cicloId}/movimiento-semanal`, {
        method: "POST",
        token: session.access_token,
        body: {
          anio: Number(anio),
          semana_num: Number(semana),
          codigo_capitulo: capCod,
          fuente,
          concepto: concepto.trim(),
          cantidad: Number(cantidad) || 1,
          unidad: unidad.trim() || "PZA",
          precio_unitario_mxn: precioUnit ? Number(precioUnit) : null,
          monto_mxn: montoDirecto ? Number(montoDirecto) : null,
        },
      });
      setMsg(`Costo semanal registrado en Semana ${semana} y acumulado automáticamente al ciclo.`);
      setConcepto("");
      setPrecioUnit("");
      setMontoDirecto("");
      await loadData();
      await onChanged();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error guardando costo semanal.");
    }
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!csvFile) return;
    setMsg(null);
    setErr(null);
    try {
      const fd = new FormData();
      fd.append("file", csvFile);
      const resp = await fetch(`/api/v1/costos-org/ciclos/${cicloId}/importar-merqry-csv`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: fd,
      });
      if (!resp.ok) throw new Error("Error importando CSV de Merqry.");
      const res = (await resp.json()) as {
        movimientos_costos_importados: number;
        facturas_ingresos_importadas: number;
        total_costos_mxn: number;
        total_ingresos_mxn: number;
      };
      setMsg(
        `CSV Merqry importado: ${res.movimientos_costos_importados} costos (${fmtMxn(
          res.total_costos_mxn
        )}) y ${res.facturas_ingresos_importadas} facturas (${fmtMxn(res.total_ingresos_mxn)}).`
      );
      setCsvFile(null);
      await loadData();
      await onChanged();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error importando CSV.");
    }
  };

  const handleSaveFactura = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      const resFact = await apiRequest<{
        folio_factura: string;
        costo_empaque_generado_mxn: number;
        costo_camara_fria_generado_mxn: number;
      }>(`/api/v1/costos-org/ciclos/${cicloId}/facturas-cajas`, {
        method: "POST",
        token: session.access_token,
        body: {
          anio: Number(anio),
          semana_num: Number(fSemana),
          canal: fCanal,
          cliente: fCliente.trim(),
          folio_factura: fFolio.trim().toUpperCase(),
          cajas_facturadas: Number(fCajas),
          precio_unitario_origen: Number(fPrecio),
          moneda: fMoneda,
          tipo_cambio: Number(fTc),
          comision_pct: Number(fComision) || 0,
          presentacion_empaque: fPresentacion,
          generar_costos_empaque_auto: fAutoEmpaque,
          incluir_camara_fria_auto: fAutoCamaraFria,
        },
      });
      const extraCostos = [
        resFact.costo_empaque_generado_mxn > 0 ? `Empaque Cap. 4: ${fmtMxn(resFact.costo_empaque_generado_mxn)}` : null,
        resFact.costo_camara_fria_generado_mxn > 0 ? `Cámara Fría Cap. 13: ${fmtMxn(resFact.costo_camara_fria_generado_mxn)}` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      setMsg(
        `Factura ${resFact.folio_factura} registrada.${extraCostos ? ` Costos generados automáticamente → ${extraCostos}.` : ""}`
      );
      setFFolio("");
      await loadData();
      await onChanged();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error registrando factura.");
    }
  };

  const handleSavePago = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payFactId) return;
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/costos-org/ciclos/${cicloId}/facturas-cajas/${payFactId}/pago`, {
        method: "PATCH",
        token: session.access_token,
        body: {
          monto_abono_mxn: Number(payMonto),
          referencia_pago: payRef.trim() || null,
        },
      });
      setMsg("Pago / cobranza aplicado a la factura en tiempo real.");
      setPayFactId(null);
      setPayMonto("");
      setPayRef("");
      await loadData();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error registrando pago.");
    }
  };

  return (
    <div className="space-y-4">
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {msg}
        </div>
      )}
      {err && <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">{err}</div>}

      {mode === "semanal" && (
        <>
          {/* Capturador Semanal + Importador CSV Merqry lado a lado */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
            <form
              onSubmit={handleSaveMov}
              className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5"
            >
              <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5 text-sm">
                <Calendar className="w-4 h-4 text-emerald-700" />
                Capturar Costo / Gasto de la Semana (Precios Reales Variables)
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <input
                  type="number"
                  value={anio}
                  onChange={(e) => setAnio(e.target.value)}
                  placeholder="Año"
                  className="rounded-lg border px-2 py-1.5 font-mono"
                />
                <input
                  type="number"
                  min={1}
                  max={53}
                  value={semana}
                  onChange={(e) => setSemana(e.target.value)}
                  placeholder="Semana ISO"
                  className="rounded-lg border px-2 py-1.5 font-mono font-bold"
                />
                <select
                  value={capCod}
                  onChange={(e) => setCapCod(e.target.value)}
                  className="col-span-2 rounded-lg border px-2 py-1.5 bg-white font-bold"
                >
                  {CAPITULOS_OPCIONES.map((c) => (
                    <option key={c.cod} value={c.cod}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <select
                  value={fuente}
                  onChange={(e) => setFuente(e.target.value as typeof fuente)}
                  className="col-span-2 rounded-lg border px-2 py-1.5 bg-white font-bold"
                >
                  <option value="ERP_EFECTIVO">ERP / Nómina Efectivo (Aislado)</option>
                  <option value="CAMPO_ERP">Campo / Empaque ERP</option>
                  <option value="MERQRY_IMPORT">Contabilidad Merqry</option>
                  <option value="CAPTURA_MANUAL">Ajuste / Captura Manual</option>
                </select>
                <input
                  value={concepto}
                  onChange={(e) => setConcepto(e.target.value)}
                  placeholder="Concepto (ej. Clamshell 6oz Sem 48)"
                  required
                  className="col-span-2 rounded-lg border px-2 py-1.5"
                />
                <input
                  type="number"
                  step="0.01"
                  value={cantidad}
                  onChange={(e) => setCantidad(e.target.value)}
                  placeholder="Cantidad"
                  className="rounded-lg border px-2 py-1.5 font-mono"
                />
                <input
                  value={unidad}
                  onChange={(e) => setUnidad(e.target.value)}
                  placeholder="Unidad (CAJA/L/KG)"
                  className="rounded-lg border px-2 py-1.5"
                />
                <input
                  type="number"
                  step="0.0001"
                  value={precioUnit}
                  onChange={(e) => setPrecioUnit(e.target.value)}
                  placeholder="Precio unit. MXN"
                  className="rounded-lg border px-2 py-1.5 font-mono"
                />
                <input
                  type="number"
                  step="0.01"
                  value={montoDirecto}
                  onChange={(e) => setMontoDirecto(e.target.value)}
                  placeholder="O monto total MXN"
                  className="rounded-lg border px-2 py-1.5 font-mono font-bold"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold inline-flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> Registrar en Semana {semana} y Actualizar Utilidad YTD
              </button>
            </form>

            <form
              onSubmit={handleImportCsv}
              className="lg:col-span-5 bg-indigo-50/70 rounded-2xl border-2 border-indigo-200 p-4 space-y-2.5 flex flex-col justify-between"
            >
              <div className="space-y-2">
                <h4 className="font-extrabold text-indigo-950 flex items-center gap-1.5 text-sm">
                  <Upload className="w-4 h-4 text-indigo-700" />
                  Importador Semanal de Reporte CSV Merqry
                </h4>
                <p className="text-[11px] text-indigo-900">
                  Sube el CSV exportado de Merqry con columnas{" "}
                  <code className="bg-white px-1 rounded">CUENTA, FECHAEMISION, REFERENCIA, CARGO, ABONO, DESCRIPCION</code>.
                  El sistema detecta automáticamente la <strong>semana ISO</strong> y clasifica cada cuenta en los 17 capítulos o en Facturación.
                </p>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
                  required
                  className="w-full text-[11px] bg-white p-2 rounded-lg border border-indigo-200"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-extrabold inline-flex items-center justify-center gap-1.5"
              >
                <FileSpreadsheet className="w-4 h-4" /> Importar y Clasificar CSV Merqry
              </button>
            </form>
          </div>

          {/* Tabla Utilidad Real Semana a Semana y Acumulada YTD */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b text-xs font-extrabold text-slate-900">
              Evolución Real Semana a Semana y Utilidad Acumulada YTD ({data?.serie_semanal.length ?? 0} semanas con movimientos)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                  <tr>
                    <th className="px-3 py-2">Semana</th>
                    <th className="px-3 py-2 text-right">Cajas</th>
                    <th className="px-3 py-2 text-right">Facturado Sem.</th>
                    <th className="px-3 py-2 text-right">Costo Merqry</th>
                    <th className="px-3 py-2 text-right">Costo Efec/ERP</th>
                    <th className="px-3 py-2 text-right">Utilidad Sem.</th>
                    <th className="px-3 py-2 text-right">Utilidad Acum. YTD</th>
                    <th className="px-3 py-2 text-right">Margen YTD</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.serie_semanal ?? []).map((s) => (
                    <tr key={`${s.anio}-${s.semana_num}`} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-mono font-bold text-emerald-900">
                        {s.anio}-S{String(s.semana_num).padStart(2, "0")}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">{s.cajas_facturadas.toLocaleString("es-MX")}</td>
                      <td className="px-3 py-2 text-right font-mono">{fmtMxn(s.ingresos_facturados_mxn)}</td>
                      <td className="px-3 py-2 text-right font-mono">{fmtMxn(s.costos_merqry_mxn)}</td>
                      <td className="px-3 py-2 text-right font-mono text-amber-900">{fmtMxn(s.costos_efectivo_erp_mxn)}</td>
                      <td className={`px-3 py-2 text-right font-mono font-bold ${s.utilidad_semanal_mxn >= 0 ? "text-emerald-800" : "text-rose-700"}`}>
                        {fmtMxn(s.utilidad_semanal_mxn)}
                      </td>
                      <td className={`px-3 py-2 text-right font-mono font-black ${s.utilidad_acumulada_ytd_mxn >= 0 ? "text-emerald-900" : "text-rose-700"}`}>
                        {fmtMxn(s.utilidad_acumulada_ytd_mxn)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold">{s.margen_ytd_pct}%</td>
                    </tr>
                  ))}
                  {(data?.serie_semanal.length ?? 0) === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-6 text-center text-slate-400">
                        Aún no hay movimientos semanales capturados en este ciclo. Registra un gasto semanal o importa un CSV de Merqry arriba.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {mode === "facturacion" && (
        <>
          {/* KPIs Facturación y Cobranza */}
          {data && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="bg-white rounded-xl p-3 border border-slate-200">
                <div className="text-[10px] font-bold text-slate-500 uppercase">Cajas Facturadas</div>
                <div className="text-xl font-black text-slate-900 font-mono">
                  {data.resumen_cobranza.cajas_facturadas_total.toLocaleString("es-MX")}
                </div>
                <div className="text-[10px] text-slate-500">{data.resumen_cobranza.total_facturas} facturas</div>
              </div>
              <div className="bg-white rounded-xl p-3 border border-emerald-200">
                <div className="text-[10px] font-bold text-emerald-700 uppercase">Total Facturado Neto</div>
                <div className="text-lg font-black text-emerald-900 font-mono">
                  {fmtMxn(data.resumen_cobranza.total_facturado_mxn)}
                </div>
              </div>
              <div className="bg-emerald-900 text-white rounded-xl p-3">
                <div className="text-[10px] font-bold text-emerald-200 uppercase">Total Cobrado (Banco)</div>
                <div className="text-lg font-black font-mono">
                  {fmtMxn(data.resumen_cobranza.total_cobrado_mxn)}
                </div>
              </div>
              <div className="bg-white rounded-xl p-3 border border-amber-300">
                <div className="text-[10px] font-bold text-amber-800 uppercase">Saldo por Cobrar</div>
                <div className="text-lg font-black text-amber-900 font-mono">
                  {fmtMxn(data.resumen_cobranza.saldo_por_cobrar_mxn)}
                </div>
              </div>
            </div>
          )}

          {/* Form Nueva Factura en Cajas */}
          <form onSubmit={handleSaveFactura} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5 text-xs">
            <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5 text-sm">
              <Receipt className="w-4 h-4 text-emerald-700" />
              Registrar Factura de Cajas (Exportación USD o Nacional MXN con Comisión)
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <select
                value={fCanal}
                onChange={(e) => {
                  const v = e.target.value as typeof fCanal;
                  setFCanal(v);
                  if (v === "NACIONAL") {
                    setFMoneda("MXN");
                    setFTc("1.0");
                    setFComision("5");
                    setFPresentacion("NAC_6OZ");
                    setFAutoCamaraFria(false);
                  } else {
                    setFMoneda("USD");
                    setFTc("18.50");
                    setFComision("0");
                    setFPresentacion("EXP_12OZ");
                  }
                }}
                className="rounded-lg border px-2 py-1.5 bg-white font-bold"
              >
                <option value="EXPORTACION">EXPORTACIÓN (USD)</option>
                <option value="NACIONAL">NACIONAL (MXN · Com. 5%)</option>
              </select>
              <input value={fCliente} onChange={(e) => setFCliente(e.target.value)} placeholder="Cliente (ej. Mastronardi / Patricia Vega)" required className="sm:col-span-2 rounded-lg border px-2 py-1.5" />
              <input value={fFolio} onChange={(e) => setFFolio(e.target.value.toUpperCase())} placeholder="Folio (ej. NX280 / F00540)" required className="rounded-lg border px-2 py-1.5 font-mono font-bold" />
              <input type="number" min={1} max={53} value={fSemana} onChange={(e) => setFSemana(e.target.value)} placeholder="Semana ISO" className="rounded-lg border px-2 py-1.5 font-mono" />
              <input type="number" step="0.01" value={fCajas} onChange={(e) => setFCajas(e.target.value)} placeholder="Cajas facturadas" required className="rounded-lg border px-2 py-1.5 font-mono font-bold" />
              <input type="number" step="0.01" value={fPrecio} onChange={(e) => setFPrecio(e.target.value)} placeholder={`Precio/caja (${fMoneda})`} required className="rounded-lg border px-2 py-1.5 font-mono" />
              <input type="number" step="0.0001" value={fTc} onChange={(e) => setFTc(e.target.value)} placeholder="TC" className="rounded-lg border px-2 py-1.5 font-mono" />
              <input type="number" step="0.1" value={fComision} onChange={(e) => setFComision(e.target.value)} placeholder="Comisión %" className="rounded-lg border px-2 py-1.5 font-mono" />
              <button type="submit" className="rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold">
                + Guardar Factura
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1.5 border-t border-slate-100">
              <label className="inline-flex items-center gap-1.5 font-bold text-slate-700">
                <span>Presentación / Empaque:</span>
                <select
                  value={fPresentacion}
                  onChange={(e) => setFPresentacion(e.target.value)}
                  className="rounded-lg border px-2 py-1 bg-white font-bold text-emerald-900"
                >
                  {recetas.map((r) => (
                    <option key={r.codigo} value={r.codigo}>
                      {r.codigo} ({fmtMxn(r.costo_caja_mxn)}/caja)
                    </option>
                  ))}
                  {recetas.length === 0 && (
                    <>
                      <option value="EXP_12OZ">EXP_12OZ ($30.1972/caja)</option>
                      <option value="EXP_6OZ">EXP_6OZ ($27.4370/caja)</option>
                      <option value="NAC_6OZ">NAC_6OZ ($33.4644/caja)</option>
                    </>
                  )}
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5 font-bold text-emerald-900">
                <input type="checkbox" checked={fAutoEmpaque} onChange={(e) => setFAutoEmpaque(e.target.checked)} />
                Auto-cargar Costo Cap. 4 Empaque al guardar
              </label>
              {fCanal === "EXPORTACION" && (
                <label className="inline-flex items-center gap-1.5 font-bold text-indigo-900">
                  <input type="checkbox" checked={fAutoCamaraFria} onChange={(e) => setFAutoCamaraFria(e.target.checked)} />
                  Auto-cargar Cámara Fría ($0.77 USD/caja × TC)
                </label>
              )}
            </div>
          </form>

          {/* Modal / barra inline de Registro de Pago */}
          {payFactId && (
            <form onSubmit={handleSavePago} className="bg-emerald-50 border-2 border-emerald-500 rounded-2xl p-3.5 flex flex-wrap items-center gap-2 text-xs">
              <strong className="text-emerald-950">Registrar Pago / Abono a Factura:</strong>
              <input type="number" step="0.01" value={payMonto} onChange={(e) => setPayMonto(e.target.value)} placeholder="Monto cobrado MXN" required className="rounded-lg border px-2.5 py-1.5 bg-white font-mono font-bold w-40" />
              <input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Referencia transferencia / SPEI" className="rounded-lg border px-2.5 py-1.5 bg-white flex-1 min-w-[180px]" />
              <button type="submit" className="px-3.5 py-1.5 rounded-lg bg-emerald-800 text-white font-bold">
                Aplicar Pago
              </button>
              <button type="button" onClick={() => setPayFactId(null)} className="px-3 py-1.5 rounded-lg bg-white border font-bold">
                Cancelar
              </button>
            </form>
          )}

          {/* Tabla de Facturas y Estatus de Pago */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                  <tr>
                    <th className="px-3 py-2">Sem / Folio</th>
                    <th className="px-3 py-2">Canal / Cliente</th>
                    <th className="px-3 py-2 text-right">Cajas</th>
                    <th className="px-3 py-2 text-right">Neto MXN</th>
                    <th className="px-3 py-2 text-right">Cobrado</th>
                    <th className="px-3 py-2 text-right">Por Cobrar</th>
                    <th className="px-3 py-2">Estatus</th>
                    <th className="px-3 py-2 text-right">Pago</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.facturas ?? []).map((f) => (
                    <tr key={f.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-mono">
                        <strong className="text-emerald-900">{f.folio_factura}</strong>
                        <div className="text-[10px] text-slate-500">S{f.semana_num} · {f.fecha_emision}</div>
                      </td>
                      <td className="px-3 py-2">
                        <span className="font-bold text-slate-900">{f.cliente}</span>
                        <div className="text-[10px] text-slate-500">
                          {f.canal} · {f.precio_unitario_origen} {f.moneda}/caja
                          {f.presentacion_empaque && (
                            <span className="ml-1 text-emerald-800 font-bold">
                              · {f.presentacion_empaque}
                              {(f.costo_empaque_generado_mxn ?? 0) > 0
                                ? ` (Empaque ${fmtMxn(f.costo_empaque_generado_mxn ?? 0)})`
                                : ""}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold">{f.cajas_facturadas.toLocaleString("es-MX")}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold">{fmtMxn(f.importe_neto_mxn)}</td>
                      <td className="px-3 py-2 text-right font-mono text-emerald-800">{fmtMxn(f.monto_pagado_mxn)}</td>
                      <td className="px-3 py-2 text-right font-mono text-amber-900 font-bold">{fmtMxn(f.saldo_por_cobrar_mxn)}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                            f.estatus_pago === "PAGADA"
                              ? "bg-emerald-100 text-emerald-900"
                              : f.estatus_pago === "PARCIAL"
                              ? "bg-amber-100 text-amber-900"
                              : "bg-rose-100 text-rose-900"
                          }`}
                        >
                          {f.estatus_pago}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {f.estatus_pago !== "PAGADA" && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayFactId(f.id);
                              setPayMonto(String(f.saldo_por_cobrar_mxn));
                              setPayRef("");
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white font-bold inline-flex items-center gap-1"
                          >
                            <CreditCard className="w-3 h-3" /> Pago
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {(data?.facturas.length ?? 0) === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-6 text-center text-slate-400">
                        Sin facturas en cajas registradas en este ciclo todavía.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
