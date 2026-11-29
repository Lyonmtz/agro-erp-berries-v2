import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Download,
  Lock,
  Plus,
  RefreshCw,
  Scale,
  Trash2,
} from "lucide-react";
import { apiRequest } from "../api/client";
import { exportObjectsToCsv } from "../utils/exportCsv";
import type { AuthSession } from "../types";

interface Props {
  session: AuthSession;
}

interface ClamItem {
  id: string;
  numero_clam: number;
  peso_neto_g: number;
  peso_meta_clam_g: number;
  estatus_clam: "OK" | "BAJO" | "ALTO";
  capturado_en: string;
}

interface CajaPesaje {
  id: string;
  folio_caja: string;
  fecha: string;
  cultivo_codigo: string;
  lote_id: number | null;
  codigo_lote: string | null;
  lado_modulo: string | null;
  presentacion_etiqueta: string;
  clams_esperados: number;
  peso_meta_neto_kg: number;
  tolerancia_min_kg: number;
  tolerancia_max_kg: number;
  sin_tara: boolean;
  clams_pesados: number;
  peso_neto_acumulado_kg: number;
  variacion_vs_meta_g: number;
  estatus: "EN_PESAJE" | "COMPLETA_OK" | "BAJO_PESO" | "SOBREPESO" | "CERRADA";
  peso_meta_clam_g: number;
  promedio_clam_g: number;
  nip_confirmado: boolean;
  observaciones: string | null;
  clams: ClamItem[];
}

interface RotacionDia {
  id: number;
  dia_semana: number;
  dia_nombre: string;
  lote_id: number;
  codigo_lote: string;
  lado_modulo: "NORTE" | "SUR" | "COMPLETO";
  activo: boolean;
  notas: string | null;
}

interface LoteArand {
  id: number;
  codigo_lote: string;
  estatus_fitosanitario: string;
}

interface CapturaDiaResumen {
  cultivo_codigo: string;
  cultivo_nombre: string;
  capturas: number;
  cajas_exportacion: number;
  cajas_nacional: number;
  cajas_merma_rezaga: number;
  clams_sueltos: number;
  cubetas_cantidad: number;
}

interface CapturaDiaItem {
  id: string;
  cultivo_codigo: string;
  codigo_lote: string;
  lado_modulo: string | null;
  numero_empleado: string;
  nombre_trabajador: string;
  unidad_campo: string;
  cajas_exportacion: number;
  clams_sueltos: number;
  cubetas_cantidad: number;
  nip_confirmado: boolean;
  codigo_trazabilidad_caja: string;
}

export const EmpaquePesajeClamsPanel: React.FC<Props> = ({ session }) => {
  const todayIso = new Date().toISOString().slice(0, 10);
  const [fecha, setFecha] = useState(todayIso);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Estado Pesaje Clams
  const [cajas, setCajas] = useState<CajaPesaje[]>([]);
  const [kpis, setKpis] = useState({
    total_cajas: 0,
    cajas_cerradas: 0,
    cajas_ok: 0,
    cajas_bajo_peso: 0,
    cajas_sobrepeso: 0,
    kg_netos_empacados: 0,
  });
  const [selectedCajaId, setSelectedCajaId] = useState<string>("");
  const [pesoClamInput, setPesoClamInput] = useState<string>("178.5");
  const [nuevaCultivo, setNuevaCultivo] = useState<"ARAND" | "FRAMB" | "FRESA">("ARAND");
  const [nuevaLoteId, setNuevaLoteId] = useState<string>("");
  const [nuevaLado, setNuevaLado] = useState<"NORTE" | "SUR" | "COMPLETO">("NORTE");
  const [nuevaMetaKg, setNuevaMetaKg] = useState<string>("2.140");
  const [nuevaClamsEsperados, setNuevaClamsEsperados] = useState<string>("12");

  // Estado Rotación Arándano
  const [rotacion, setRotacion] = useState<RotacionDia[]>([]);
  const [lotesArand, setLotesArand] = useState<LoteArand[]>([]);
  const [hoySugerido, setHoySugerido] = useState<RotacionDia | null>(null);

  // Estado Resumen Cosecha del Día (3 cultivos)
  const [totalesCultivo, setTotalesCultivo] = useState<CapturaDiaResumen[]>([]);
  const [capturasDia, setCapturasDia] = useState<CapturaDiaItem[]>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const [pesRes, rotRes, diaRes] = await Promise.all([
        apiRequest<{ kpis: typeof kpis; items: CajaPesaje[] }>(
          `/api/v1/empaque/pesaje-clams?fecha=${fecha}`,
          { token: session.access_token }
        ),
        apiRequest<{
          hoy_sugerido: RotacionDia | null;
          rotacion: RotacionDia[];
          lotes_arandano: LoteArand[];
        }>(`/api/v1/cosecha/arandano/rotacion?fecha=${fecha}`, { token: session.access_token }),
        apiRequest<{
          totales_por_cultivo: CapturaDiaResumen[];
          items: CapturaDiaItem[];
        }>(`/api/v1/cosecha/capturas-dia?fecha=${fecha}`, { token: session.access_token }),
      ]);
      setCajas(pesRes.items ?? []);
      setKpis(pesRes.kpis);
      if ((pesRes.items ?? []).length > 0 && !selectedCajaId) {
        setSelectedCajaId(pesRes.items[0].id);
      }
      setRotacion(rotRes.rotacion ?? []);
      setLotesArand(rotRes.lotes_arandano ?? []);
      setHoySugerido(rotRes.hoy_sugerido);
      if (!nuevaLoteId && rotRes.hoy_sugerido) {
        setNuevaLoteId(String(rotRes.hoy_sugerido.lote_id));
        setNuevaLado(rotRes.hoy_sugerido.lado_modulo);
      } else if (!nuevaLoteId && (rotRes.lotes_arandano ?? []).length > 0) {
        setNuevaLoteId(String(rotRes.lotes_arandano[0].id));
      }
      setTotalesCultivo(diaRes.totales_por_cultivo ?? []);
      setCapturasDia(diaRes.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando datos de pesaje y rotación.");
    } finally {
      setLoading(false);
    }
  }, [fecha, session.access_token, selectedCajaId, nuevaLoteId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeCaja = cajas.find((c) => c.id === selectedCajaId) ?? cajas[0] ?? null;

  const handleCrearCaja = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      const created = await apiRequest<CajaPesaje>("/api/v1/empaque/pesaje-clams/cajas", {
        method: "POST",
        token: session.access_token,
        body: {
          fecha,
          cultivo_codigo: nuevaCultivo,
          lote_id: nuevaLoteId ? Number(nuevaLoteId) : undefined,
          lado_modulo: nuevaCultivo === "ARAND" ? nuevaLado : undefined,
          presentacion_etiqueta: `${nuevaClamsEsperados}x6oz`,
          clams_esperados: Number(nuevaClamsEsperados),
          peso_meta_neto_kg: Number(nuevaMetaKg),
          tolerancia_min_kg: Number((Number(nuevaMetaKg) - 0.03).toFixed(3)),
          tolerancia_max_kg: Number((Number(nuevaMetaKg) + 0.08).toFixed(3)),
        },
      });
      setSelectedCajaId(created.id);
      setMsg(`Caja ${created.folio_caja} abierta (meta ${created.peso_meta_neto_kg.toFixed(3)} kg netos sin tara).`);
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error abriendo caja.");
    }
  };

  const handlePesarClam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCaja) return;
    setErr(null);
    setMsg(null);
    try {
      const updated = await apiRequest<CajaPesaje>(
        `/api/v1/empaque/pesaje-clams/cajas/${activeCaja.id}/clams`,
        {
          method: "POST",
          token: session.access_token,
          body: { peso_neto_g: Number(pesoClamInput) },
        }
      );
      setCajas((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setMsg(
        `Clam #${updated.clams_pesados} registrado (${pesoClamInput} g netos) · Acumulado: ${updated.peso_neto_acumulado_kg.toFixed(3)} kg.`
      );
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error registrando peso de clam.");
    }
  };

  const handleEliminarClam = async (numClam: number) => {
    if (!activeCaja) return;
    setErr(null);
    try {
      const updated = await apiRequest<CajaPesaje>(
        `/api/v1/empaque/pesaje-clams/cajas/${activeCaja.id}/clams/${numClam}`,
        { method: "DELETE", token: session.access_token }
      );
      setCajas((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error eliminando clam.");
    }
  };

  const handleCerrarCaja = async () => {
    if (!activeCaja) return;
    setErr(null);
    setMsg(null);
    try {
      const updated = await apiRequest<CajaPesaje>(
        `/api/v1/empaque/pesaje-clams/cajas/${activeCaja.id}/cerrar`,
        {
          method: "POST",
          token: session.access_token,
          body: { nip_confirmado: true },
        }
      );
      setCajas((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setMsg(`Caja ${updated.folio_caja} cerrada con ${updated.peso_neto_acumulado_kg.toFixed(3)} kg netos.`);
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error cerrando caja.");
    }
  };

  const handleGuardarRotacion = async (dia: RotacionDia, newLoteId: number, newLado: "NORTE" | "SUR" | "COMPLETO") => {
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/cosecha/arandano/rotacion/${dia.dia_semana}`, {
        method: "PUT",
        token: session.access_token,
        body: {
          lote_id: newLoteId,
          lado_modulo: newLado,
          activo: true,
          notas: dia.notas ?? undefined,
        },
      });
      setMsg(`Rotación del ${dia.dia_nombre} actualizada y sincronizada con Tablets.`);
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error actualizando rotación.");
    }
  };

  const progressPct = activeCaja
    ? Math.min(115, (activeCaja.peso_neto_acumulado_kg / Math.max(0.001, activeCaja.peso_meta_neto_kg)) * 100)
    : 0;

  return (
    <div className="space-y-5">
      {/* Cabecera y selector de fecha */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-black text-base text-slate-900 flex items-center gap-2">
            <Scale className="w-5 h-5 text-indigo-700" />
            Pesaje Individual de Clams (2.140 kg Netos Sin Tara) · Rotación Arándano · Cosecha 3 Cultivos
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Estándar Arándano 12×6 oz: <strong>2.140 kg netos de fruta por caja</strong> (~178.3 g/clam, báscula tarada a 0 sin plástico/cartón).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
          />
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Actualizar
          </button>
        </div>
      </div>

      {msg && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 px-4 py-2.5 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {msg}
        </div>
      )}
      {err && (
        <div className="rounded-xl bg-rose-50 border border-rose-300 text-rose-900 px-4 py-2.5 text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {err}
        </div>
      )}

      {/* KPIs Pesaje del Día */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <div className="text-[11px] font-bold text-slate-500 uppercase">Cajas en Jornada</div>
          <div className="text-2xl font-black text-slate-900">{kpis.total_cajas}</div>
        </div>
        <div className="bg-white rounded-xl border border-emerald-200 p-3">
          <div className="text-[11px] font-bold text-emerald-700 uppercase">Cajas OK (2.11–2.22 kg)</div>
          <div className="text-2xl font-black text-emerald-800">{kpis.cajas_ok}</div>
        </div>
        <div className="bg-white rounded-xl border border-rose-200 p-3">
          <div className="text-[11px] font-bold text-rose-700 uppercase">Bajo Peso (&lt;2.11 kg)</div>
          <div className="text-2xl font-black text-rose-700">{kpis.cajas_bajo_peso}</div>
        </div>
        <div className="bg-white rounded-xl border border-amber-200 p-3">
          <div className="text-[11px] font-bold text-amber-700 uppercase">Sobrepeso (&gt;2.22 kg)</div>
          <div className="text-2xl font-black text-amber-700">{kpis.cajas_sobrepeso}</div>
        </div>
        <div className="bg-indigo-50 rounded-xl border border-indigo-200 p-3">
          <div className="text-[11px] font-bold text-indigo-700 uppercase">Kg Netos Empacados</div>
          <div className="text-2xl font-black text-indigo-900">{kpis.kg_netos_empacados.toFixed(3)} kg</div>
        </div>
      </div>

      {/* ESTACIÓN DE PESAJE INDIVIDUAL POR CLAM */}
      <div className="grid lg:grid-cols-3 gap-4">
        {/* Columna izquierda: Abrir nueva caja + selector de cajas */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
          <form onSubmit={handleCrearCaja} className="space-y-3">
            <h3 className="font-black text-sm text-slate-900 flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-emerald-700" /> Abrir Nueva Caja de Pesaje
            </h3>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">Cultivo</label>
                <select
                  value={nuevaCultivo}
                  onChange={(e) => setNuevaCultivo(e.target.value as "ARAND" | "FRAMB" | "FRESA")}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-bold"
                >
                  <option value="ARAND">Arándano (12×6 oz)</option>
                  <option value="FRAMB">Frambuesa</option>
                  <option value="FRESA">Fresa</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Meta Neta (kg)</label>
                <input
                  type="number"
                  step="0.005"
                  value={nuevaMetaKg}
                  onChange={(e) => setNuevaMetaKg(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-black"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Módulo Arándano</label>
                <select
                  value={nuevaLoteId}
                  onChange={(e) => setNuevaLoteId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-bold"
                >
                  {lotesArand.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.codigo_lote}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Lado / Clams</label>
                <div className="flex gap-1">
                  <select
                    value={nuevaLado}
                    onChange={(e) => setNuevaLado(e.target.value as "NORTE" | "SUR" | "COMPLETO")}
                    className="w-full rounded-xl border border-slate-300 px-1.5 py-2 font-bold"
                  >
                    <option value="NORTE">NORTE</option>
                    <option value="SUR">SUR</option>
                    <option value="COMPLETO">COMPLETO</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={36}
                    value={nuevaClamsEsperados}
                    onChange={(e) => setNuevaClamsEsperados(e.target.value)}
                    className="w-16 rounded-xl border border-slate-300 px-2 py-2 font-black text-center"
                    title="Clams por caja"
                  />
                </div>
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-700 text-white text-xs font-black"
            >
              + Abrir Caja (Sin Tara · Meta {nuevaMetaKg} kg)
            </button>
          </form>

          <div className="border-t border-slate-200 pt-3 space-y-2">
            <div className="text-xs font-extrabold uppercase text-slate-500">Cajas del día ({cajas.length})</div>
            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
              {cajas.length === 0 && (
                <p className="text-xs text-slate-400">Aún no hay cajas en pesaje para {fecha}.</p>
              )}
              {cajas.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCajaId(c.id)}
                  className={`w-full text-left p-2.5 rounded-xl border transition text-xs ${
                    activeCaja?.id === c.id
                      ? "bg-indigo-50 border-indigo-500 ring-1 ring-indigo-300"
                      : "bg-slate-50 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  <div className="flex items-center justify-between font-black">
                    <span className="font-mono">{c.folio_caja}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] ${
                        c.estatus === "CERRADA" || c.estatus === "COMPLETA_OK"
                          ? "bg-emerald-100 text-emerald-800"
                          : c.estatus === "BAJO_PESO"
                          ? "bg-rose-100 text-rose-800"
                          : c.estatus === "SOBREPESO"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-indigo-100 text-indigo-800"
                      }`}
                    >
                      {c.estatus}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5 flex justify-between">
                    <span>
                      {c.clams_pesados}/{c.clams_esperados} clams · {c.codigo_lote ?? c.cultivo_codigo} {c.lado_modulo ?? ""}
                    </span>
                    <strong>{c.peso_neto_acumulado_kg.toFixed(3)} kg</strong>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Columna derecha (2 cols): Cuadrícula de los 12 clams + captura rápida */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
          {!activeCaja ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Abre una nueva caja a la izquierda para iniciar el pesaje individual de clams (sin tara).
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-black text-lg text-slate-900">{activeCaja.folio_caja}</span>
                    <span className="px-2 py-0.5 rounded-lg bg-indigo-100 text-indigo-900 text-xs font-black">
                      {activeCaja.presentacion_etiqueta} · SIN TARA
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    Meta: <strong>{activeCaja.peso_meta_neto_kg.toFixed(3)} kg</strong> ({activeCaja.peso_meta_clam_g} g/clam) ·
                    Promedio actual: <strong>{activeCaja.promedio_clam_g} g/clam</strong>
                  </p>
                </div>
                {activeCaja.estatus !== "CERRADA" ? (
                  <button
                    type="button"
                    onClick={() => void handleCerrarCaja()}
                    disabled={activeCaja.clams_pesados < activeCaja.clams_esperados}
                    className="px-4 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-black inline-flex items-center gap-1.5"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Cerrar Caja ({activeCaja.clams_pesados}/{activeCaja.clams_esperados})
                  </button>
                ) : (
                  <span className="px-3 py-1.5 rounded-xl bg-emerald-100 text-emerald-900 text-xs font-black inline-flex items-center gap-1">
                    <CheckCircle2 className="w-4 h-4" /> CERRADA · {activeCaja.peso_neto_acumulado_kg.toFixed(3)} kg netos
                  </span>
                )}
              </div>

              {/* Barra de progreso hacia 2.140 kg */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-black">
                  <span>
                    Acumulado neto: <span className="text-base">{activeCaja.peso_neto_acumulado_kg.toFixed(3)} kg</span> /{" "}
                    {activeCaja.peso_meta_neto_kg.toFixed(3)} kg
                  </span>
                  <span
                    className={
                      activeCaja.variacion_vs_meta_g < -30
                        ? "text-rose-700"
                        : activeCaja.variacion_vs_meta_g > 80
                        ? "text-amber-700"
                        : "text-emerald-700"
                    }
                  >
                    {activeCaja.variacion_vs_meta_g >= 0 ? "+" : ""}
                    {activeCaja.variacion_vs_meta_g.toFixed(1)} g vs meta
                  </span>
                </div>
                <div className="h-3.5 w-full rounded-full bg-slate-100 overflow-hidden border border-slate-200">
                  <div
                    className={`h-full transition-all ${
                      activeCaja.estatus === "BAJO_PESO"
                        ? "bg-rose-500"
                        : activeCaja.estatus === "SOBREPESO"
                        ? "bg-amber-500"
                        : "bg-emerald-600"
                    }`}
                    style={{ width: `${Math.min(100, progressPct)}%` }}
                  />
                </div>
              </div>

              {/* Formulario captura rápida de 1 clam (gramos netos sin tara) */}
              {activeCaja.estatus !== "CERRADA" && (
                <form
                  onSubmit={handlePesarClam}
                  className="flex flex-wrap items-end gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3"
                >
                  <div className="flex-1 min-w-[160px]">
                    <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                      Peso Neto Clam #{Math.min(activeCaja.clams_esperados, activeCaja.clams_pesados + 1)} (gramos, sin tara)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="20"
                      max="1000"
                      value={pesoClamInput}
                      onChange={(e) => setPesoClamInput(e.target.value)}
                      required
                      className="w-full rounded-xl border-2 border-indigo-400 bg-white px-3 py-2 text-lg font-black text-center"
                    />
                  </div>
                  <div className="flex gap-1.5">
                    {[176, 178.5, 180, 182].map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setPesoClamInput(String(g))}
                        className="px-2.5 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-indigo-50 text-xs font-black"
                      >
                        {g}g
                      </button>
                    ))}
                  </div>
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-xl bg-indigo-700 hover:bg-indigo-600 text-white text-sm font-black"
                  >
                    + Registrar Clam
                  </button>
                </form>
              )}

              {/* Cuadrícula de los 12 clams individuales */}
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2">
                {Array.from({ length: activeCaja.clams_esperados }, (_, idx) => {
                  const num = idx + 1;
                  const clam = activeCaja.clams.find((x) => x.numero_clam === num);
                  return (
                    <div
                      key={num}
                      className={`rounded-xl border-2 p-2.5 text-center relative ${
                        !clam
                          ? "border-dashed border-slate-300 bg-slate-50 text-slate-400"
                          : clam.estatus_clam === "OK"
                          ? "border-emerald-400 bg-emerald-50 text-emerald-950"
                          : clam.estatus_clam === "BAJO"
                          ? "border-rose-400 bg-rose-50 text-rose-950"
                          : "border-amber-400 bg-amber-50 text-amber-950"
                      }`}
                    >
                      <div className="text-[10px] font-black uppercase">Clam #{num}</div>
                      {clam ? (
                        <>
                          <div className="text-base font-black mt-0.5">{clam.peso_neto_g} g</div>
                          <div className="text-[10px] font-bold">{clam.estatus_clam}</div>
                          {activeCaja.estatus !== "CERRADA" && (
                            <button
                              type="button"
                              onClick={() => void handleEliminarClam(num)}
                              title="Quitar para repesar"
                              className="absolute top-1 right-1 text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      ) : (
                        <div className="text-xs font-bold mt-2">—</div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>

      {/* ROTACIÓN SEMANAL EDITABLE DE ARÁNDANO (6 MEDIOS MÓDULOS) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-black text-sm text-slate-900 flex items-center gap-1.5">
              <CalendarDays className="w-4 h-4 text-indigo-700" />
              Rotación Semanal Editable de Arándano (6 Medios Módulos · Lun–Sáb)
            </h3>
            <p className="text-xs text-slate-500">
              Cualquier cambio aquí se refleja automáticamente en el banner de las Tablets de Campo.
              {hoySugerido && (
                <span className="ml-2 font-bold text-indigo-800">
                  Hoy ({hoySugerido.dia_nombre}): {hoySugerido.codigo_lote} · {hoySugerido.lado_modulo}
                </span>
              )}
            </p>
          </div>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          {rotacion.map((dia) => {
            const esHoy = hoySugerido?.dia_semana === dia.dia_semana;
            return (
              <div
                key={dia.dia_semana}
                className={`rounded-xl border-2 p-3 space-y-2 text-xs ${
                  esHoy ? "border-indigo-500 bg-indigo-50/70" : "border-slate-200 bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between font-black">
                  <span>{dia.dia_nombre}</span>
                  {esHoy && <span className="px-1.5 py-0.5 rounded bg-indigo-700 text-white text-[10px]">HOY</span>}
                </div>
                <select
                  value={dia.lote_id}
                  onChange={(e) => void handleGuardarRotacion(dia, Number(e.target.value), dia.lado_modulo)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold text-xs"
                >
                  {lotesArand.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.codigo_lote}
                    </option>
                  ))}
                </select>
                <select
                  value={dia.lado_modulo}
                  onChange={(e) =>
                    void handleGuardarRotacion(dia, dia.lote_id, e.target.value as "NORTE" | "SUR" | "COMPLETO")
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-black text-xs"
                >
                  <option value="NORTE">Lado NORTE</option>
                  <option value="SUR">Lado SUR</option>
                  <option value="COMPLETO">COMPLETO</option>
                </select>
              </div>
            );
          })}
        </div>
      </div>

      {/* RESUMEN DIARIO DE COSECHA DIFERENCIADA POR CULTIVO */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-black text-sm text-slate-900">
            Resumen de Cosecha en Campo ({fecha}) · 3 Cultivos
          </h3>
          {capturasDia.length > 0 && (
            <button
              type="button"
              onClick={() =>
                exportObjectsToCsv(
                  `cosecha_3_cultivos_${fecha}.csv`,
                  [
                    { key: "cultivo_codigo", label: "Cultivo" },
                    { key: "codigo_lote", label: "Módulo" },
                    { key: "lado_modulo", label: "Lado" },
                    { key: "numero_empleado", label: "No. Empleado" },
                    { key: "nombre_trabajador", label: "Trabajador" },
                    { key: "unidad_campo", label: "Unidad" },
                    { key: "cajas_exportacion", label: "Cajas Exp" },
                    { key: "clams_sueltos", label: "Clams" },
                    { key: "cubetas_cantidad", label: "Cubetas" },
                    { key: "codigo_trazabilidad_caja", label: "Folio" },
                  ],
                  capturasDia as unknown as Record<string, unknown>[]
                )
              }
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> Exportar CSV
            </button>
          )}
        </div>
        {totalesCultivo.length === 0 ? (
          <p className="text-xs text-slate-400">Sin capturas de cosecha registradas para {fecha}.</p>
        ) : (
          <div className="grid md:grid-cols-3 gap-3">
            {totalesCultivo.map((t) => (
              <div key={t.cultivo_codigo} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                <div className="font-black text-sm text-slate-900 flex justify-between">
                  <span>{t.cultivo_nombre}</span>
                  <span className="text-slate-500">{t.capturas} capturas</span>
                </div>
                {t.cultivo_codigo === "ARAND" ? (
                  <div className="text-indigo-900 font-black text-base">{t.cubetas_cantidad} cubetas</div>
                ) : t.cultivo_codigo === "FRESA" ? (
                  <div className="text-rose-900 font-black text-base">
                    {t.clams_sueltos} clams ({t.cajas_exportacion} cjs eq.)
                  </div>
                ) : (
                  <div className="text-emerald-900 font-black text-base">
                    {t.cajas_exportacion} cjs Exp {t.clams_sueltos > 0 ? `+ ${t.clams_sueltos} clams` : ""}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
