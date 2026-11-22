import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Download, FileSpreadsheet, Landmark, PlusCircle } from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";

interface ContratoLite {
  id: string;
  empresa_clave: string;
  cultivo_codigo: string;
  comprador_nombre: string;
  codigo_contrato: string;
  moneda: string;
  precio_fijo_caja: number;
}

interface AdeudoItem {
  id: string;
  codigo_partida: string;
  acreedor_nombre: string;
  moneda: string;
  monto_original: number;
  monto_amortizado: number;
  saldo_pendiente: number;
  estatus: string;
}

interface LiquidacionRow {
  id: string;
  folio_liquidacion: string;
  empresa_clave: string;
  comprador_nombre: string;
  semana_numero: number;
  fecha_deposito_esperada: string | null;
  cajas_embarcadas: number;
  cajas_liquidadas: number;
  diferencia_cajas: number;
  moneda: string;
  ingreso_bruto: number;
  monto_neto_deposito: number;
  estatus: string;
  referencia_deposito: string | null;
}

interface Props {
  session: AuthSession;
  contratos: ContratoLite[];
  adeudos: AdeudoItem[];
  onRefreshParent: () => Promise<void>;
}

export function LiquidacionesPanel({ session, contratos, adeudos, onRefreshParent }: Props) {
  const [items, setItems] = useState<LiquidacionRow[]>([]);
  const [contratoId, setContratoId] = useState("");
  const [semana, setSemana] = useState("1");
  const [cajasEmb, setCajasEmb] = useState("1000");
  const [cajasLiq, setCajasLiq] = useState("1000");
  const [precioUnit, setPrecioUnit] = useState("19.00");

  // Amortización adeudo diferido
  const [amortMonto, setAmortMonto] = useState("2500");
  const [amortRef, setAmortRef] = useState("TRANSF-ADEUDO-01");

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    try {
      const res = await apiRequest<{ items: LiquidacionRow[] }>("/api/v1/liquidaciones", {
        token: session.access_token,
      });
      setItems(res.items ?? []);
    } catch {
      // Silencioso offline
    }
  }, [session.access_token]);

  useEffect(() => {
    void loadList();
    if (!contratoId && contratos.length > 0) setContratoId(contratos[0].id);
  }, [loadList, contratoId, contratos]);

  const handleCrear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contratoId) return;
    setMsg(null);
    setErr(null);
    const today = new Date().toISOString().slice(0, 10);
    try {
      const res = await apiRequest<{ folio_liquidacion: string; estatus: string; monto_neto_deposito: number }>(
        "/api/v1/liquidaciones",
        {
          method: "POST",
          token: session.access_token,
          body: {
            contrato_id: contratoId,
            semana_numero: Number(semana),
            fecha_inicio_semana: today,
            fecha_fin_semana: today,
            cajas_embarcadas: Number(cajasEmb),
            cajas_liquidadas: Number(cajasLiq),
            precio_unitario_liquidado: Number(precioUnit),
          },
        }
      );
      setMsg(`Liquidación ${res.folio_liquidacion} registrada (${res.estatus}) · Neto: $${res.monto_neto_deposito.toLocaleString("en-US")}.`);
      await loadList();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error registrando liquidación.");
    }
  };

  const handleMarcarPagada = async (liq: LiquidacionRow) => {
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/liquidaciones/${liq.id}/marcar-pagada`, {
        method: "PATCH",
        token: session.access_token,
        body: { referencia_deposito: `DEP-${liq.folio_liquidacion}` },
      });
      setMsg(`Liquidación ${liq.folio_liquidacion} marcada como PAGADA.`);
      await loadList();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error marcando pago.");
    }
  };

  const handleExportCsv = async () => {
    try {
      const resp = await fetch("/api/v1/liquidaciones/exportar-csv", {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!resp.ok) throw new Error("Error exportando CSV.");
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "Liquidaciones_NFA_BIO.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error descargando CSV.");
    }
  };

  const handleAmortizar = async (adeudoId: string) => {
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/config-operativa/adeudos-diferidos/${adeudoId}/amortizaciones`, {
        method: "POST",
        token: session.access_token,
        body: {
          monto_amortizacion: Number(amortMonto),
          referencia_pago: amortRef.trim(),
          origen_pago: "ACUERDO_DIFERIDO",
        },
      });
      setMsg("Amortización del adeudo diferido registrada (aislada de la retención semanal).");
      await onRefreshParent();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error registrando amortización.");
    }
  };

  return (
    <div className="space-y-5">
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" /> {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">
          {err}
        </div>
      )}

      {/* Registro rápido de liquidación semanal */}
      <form onSubmit={handleCrear} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            Registrar Liquidación Semanal Real (Cruce vs. Embarcado)
          </h3>
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="px-3 py-1.5 rounded-xl bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Exportar CSV / Excel
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <div className="sm:col-span-2">
            <label className="block font-bold text-slate-700 mb-1">Contrato / Comercializador</label>
            <select value={contratoId} onChange={(e) => setContratoId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2 bg-white">
              {contratos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.comprador_nombre} ({c.empresa_clave} · {c.cultivo_codigo})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Semana</label>
            <input type="number" min={1} max={53} value={semana} onChange={(e) => setSemana(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2" />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Cajas Embarcadas</label>
            <input type="number" min={0} value={cajasEmb} onChange={(e) => setCajasEmb(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2" />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Cajas Liquidadas</label>
            <input type="number" min={0} value={cajasLiq} onChange={(e) => setCajasLiq(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2" />
          </div>
        </div>
        <div className="flex flex-wrap gap-3 items-end text-xs">
          <div>
            <label className="block font-bold text-slate-700 mb-1">Precio Unitario Liquidado</label>
            <input type="number" step="0.01" value={precioUnit} onChange={(e) => setPrecioUnit(e.target.value)} className="w-40 rounded-xl border border-slate-300 px-2.5 py-2" />
          </div>
          <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-bold inline-flex items-center gap-1.5">
            <PlusCircle className="w-4 h-4" /> Registrar Liquidación
          </button>
        </div>
      </form>

      {/* Tabla de Liquidaciones */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3 bg-slate-50 border-b text-xs font-bold text-slate-700">
          Liquidaciones Registradas ({items.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
              <tr>
                <th className="px-4 py-2.5">Folio</th>
                <th className="px-4 py-2.5">Comercializador</th>
                <th className="px-4 py-2.5">Sem.</th>
                <th className="px-4 py-2.5">Cajas (Liq/Emb)</th>
                <th className="px-4 py-2.5">Neto Depósito</th>
                <th className="px-4 py-2.5">Estatus</th>
                <th className="px-4 py-2.5 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-mono font-bold text-emerald-800">{l.folio_liquidacion}</td>
                  <td className="px-4 py-2.5 font-bold">{l.comprador_nombre}</td>
                  <td className="px-4 py-2.5">S{l.semana_numero}</td>
                  <td className="px-4 py-2.5">
                    {l.cajas_liquidadas} / {l.cajas_embarcadas}
                    {l.diferencia_cajas !== 0 && (
                      <span className="ml-1 text-rose-700 font-bold">({l.diferencia_cajas})</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 font-mono font-bold">
                    ${l.monto_neto_deposito.toLocaleString("en-US", { minimumFractionDigits: 2 })} {l.moneda}
                  </td>
                  <td className="px-4 py-2.5">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      l.estatus === "PAGADA"
                        ? "bg-emerald-100 text-emerald-900"
                        : l.estatus === "CON_DISCREPANCIA"
                        ? "bg-amber-100 text-amber-900"
                        : "bg-slate-100 text-slate-800"
                    }`}>
                      {l.estatus}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {l.estatus !== "PAGADA" && (
                      <button
                        onClick={() => void handleMarcarPagada(l)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white font-bold text-[11px]"
                      >
                        Marcar Pagada
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                    Sin liquidaciones registradas aún.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Control de Adeudo Diferido Aislado */}
      {adeudos.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Landmark className="w-4 h-4 text-rose-700" />
            Control de Adeudo Diferido Aislado (Separado de Retención Semanal)
          </h3>
          {adeudos.map((a) => (
            <div key={a.id} className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3 text-xs">
              <div className="flex flex-wrap justify-between gap-2">
                <div>
                  <div className="font-extrabold text-slate-900">{a.acreedor_nombre} ({a.codigo_partida})</div>
                  <div className="text-slate-500">Original: ${a.monto_original.toLocaleString("en-US")} {a.moneda} · Amortizado: ${a.monto_amortizado.toLocaleString("en-US")} {a.moneda}</div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] uppercase text-slate-500 font-bold">Saldo Pendiente</div>
                  <div className="text-lg font-black text-rose-700">${a.saldo_pendiente.toLocaleString("en-US", { minimumFractionDigits: 2 })} {a.moneda}</div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 items-center">
                <input type="number" value={amortMonto} onChange={(e) => setAmortMonto(e.target.value)} className="w-32 rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white" placeholder="Monto" />
                <input type="text" value={amortRef} onChange={(e) => setAmortRef(e.target.value)} className="flex-1 min-w-[160px] rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white" placeholder="Referencia pago" />
                <button
                  type="button"
                  onClick={() => void handleAmortizar(a.id)}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-900 text-white font-bold"
                >
                  Registrar Amortización
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
