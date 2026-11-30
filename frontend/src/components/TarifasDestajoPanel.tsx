import React, { useCallback, useEffect, useState } from "react";
import {
  Calculator,
  CalendarRange,
  CheckCircle2,
  Edit3,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";

interface ReglaDestajo {
  id: number;
  empresa_id: number;
  nombre: string;
  cultivo_codigo: string;
  vigente_desde: string | null;
  vigente_hasta: string | null;
  semana_inicio: number | null;
  semana_fin: number | null;
  tarifa_caja_ls: number;
  meta_cajas_ls: number;
  tarifa_caja_ls_meta: number;
  meta_aplica_todo: boolean;
  domingo_umbral_cajas: number;
  domingo_tarifa_base: number;
  domingo_tarifa_excedente: number;
  tarifa_cubeta_arandano?: number;
  minimo_semanal_garantizado: number;
  dias_minimos_para_garantia: number;
  alerta_merma_pct: number;
  activa: boolean;
  notas: string | null;
}

interface SimResult {
  meta_superada: boolean;
  pago_ls: number;
  pago_domingo_base: number;
  pago_domingo_excedente: number;
  subtotal_destajo: number;
  ajuste_minimo_semanal: number;
  total_pagar: number;
  porcentaje_merma_semanal: number;
  alerta_merma: boolean;
}

const fmtMxn = (n: number) =>
  `$${n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function TarifasDestajoPanel({ session }: { session: AuthSession }) {
  const [reglas, setReglas] = useState<ReglaDestajo[]>([]);
  const [editId, setEditId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);

  // Form fields
  const [nombre, setNombre] = useState("Tarifa Ciclo 2026-2027 (Base $28 / Meta $30 / Dom $40)");
  const [cultivo, setCultivo] = useState("FRAMB");
  const [semIni, setSemIni] = useState("");
  const [semFin, setSemFin] = useState("");
  const [vigDesde, setVigDesde] = useState("");
  const [vigHasta, setVigHasta] = useState("");
  const [tarifaLs, setTarifaLs] = useState("28");
  const [metaLs, setMetaLs] = useState("60");
  const [tarifaMeta, setTarifaMeta] = useState("30");
  const [metaTodo, setMetaTodo] = useState(false);
  const [domUmbral, setDomUmbral] = useState("10");
  const [domBase, setDomBase] = useState("28");
  const [domExtra, setDomExtra] = useState("40");
  const [tarifaCubeta, setTarifaCubeta] = useState("35");
  const [minSem, setMinSem] = useState("2350");
  const [diasMin, setDiasMin] = useState("5");
  const [mermaPct, setMermaPct] = useState("7");
  const [activa, setActiva] = useState(true);
  const [notas, setNotas] = useState("");

  // Simulator
  const [simReglaId, setSimReglaId] = useState<string>("");
  const [simCajasLs, setSimCajasLs] = useState("75");
  const [simCajasDom, setSimCajasDom] = useState("15");
  const [simCajasMerma, setSimCajasMerma] = useState("2");
  const [simDias, setSimDias] = useState("6");
  const [simRes, setSimRes] = useState<SimResult | null>(null);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadReglas = useCallback(async () => {
    try {
      const res = await apiRequest<{ reglas: ReglaDestajo[] }>("/api/v1/prenomina/reglas?empresa_id=1", {
        token: session.access_token,
      });
      setReglas(res.reglas);
      if (!simReglaId && res.reglas.length > 0) {
        setSimReglaId(String(res.reglas[0].id));
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando reglas de destajo.");
    }
  }, [session.access_token, simReglaId]);

  useEffect(() => {
    void loadReglas();
  }, [loadReglas]);

  const startEdit = (r: ReglaDestajo) => {
    setEditId(r.id);
    setNombre(r.nombre);
    setCultivo(r.cultivo_codigo || "TODOS");
    setSemIni(r.semana_inicio != null ? String(r.semana_inicio) : "");
    setSemFin(r.semana_fin != null ? String(r.semana_fin) : "");
    setVigDesde(r.vigente_desde || "");
    setVigHasta(r.vigente_hasta || "");
    setTarifaLs(String(r.tarifa_caja_ls));
    setMetaLs(String(r.meta_cajas_ls));
    setTarifaMeta(String(r.tarifa_caja_ls_meta));
    setMetaTodo(r.meta_aplica_todo);
    setDomUmbral(String(r.domingo_umbral_cajas));
    setDomBase(String(r.domingo_tarifa_base));
    setDomExtra(String(r.domingo_tarifa_excedente));
    setTarifaCubeta(String(r.tarifa_cubeta_arandano ?? 35));
    setMinSem(String(r.minimo_semanal_garantizado));
    setDiasMin(String(r.dias_minimos_para_garantia));
    setMermaPct(String(r.alerta_merma_pct));
    setActiva(r.activa);
    setNotas(r.notas || "");
    setShowForm(true);
  };

  const resetFormNew = () => {
    setEditId(null);
    setNombre("Tarifa Retención Pico 2 Semanas ($30 base / $32 meta / $42 dom)");
    setCultivo("FRAMB");
    setSemIni("48");
    setSemFin("49");
    setVigDesde("");
    setVigHasta("");
    setTarifaLs("30");
    setMetaLs("60");
    setTarifaMeta("32");
    setMetaTodo(true);
    setDomUmbral("10");
    setDomBase("30");
    setDomExtra("42");
    setMinSem("2350");
    setDiasMin("5");
    setMermaPct("7");
    setActiva(true);
    setNotas("Ajuste temporal para retener cosechadores en semanas pico.");
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    const body = {
      empresa_id: 1,
      nombre: nombre.trim(),
      cultivo_codigo: cultivo,
      vigente_desde: vigDesde || null,
      vigente_hasta: vigHasta || null,
      semana_inicio: semIni ? Number(semIni) : null,
      semana_fin: semFin ? Number(semFin) : null,
      tarifa_caja_ls: Number(tarifaLs),
      meta_cajas_ls: Number(metaLs) || 0,
      tarifa_caja_ls_meta: Number(tarifaMeta) || 30,
      meta_aplica_todo: metaTodo,
      domingo_umbral_cajas: Number(domUmbral) || 10,
      domingo_tarifa_base: Number(domBase) || 28,
      domingo_tarifa_excedente: Number(domExtra) || 40,
      tarifa_cubeta_arandano: Number(tarifaCubeta) || 0,
      minimo_semanal_garantizado: Number(minSem) || 0,
      dias_minimos_para_garantia: Number(diasMin) || 1,
      alerta_merma_pct: Number(mermaPct) || 7,
      activa,
      notas: notas.trim() || null,
    };
    try {
      if (editId) {
        await apiRequest(`/api/v1/prenomina/reglas/${editId}`, {
          method: "PUT",
          token: session.access_token,
          body,
        });
        setMsg("Regla de destajo actualizada con auditoría.");
      } else {
        await apiRequest("/api/v1/prenomina/reglas", {
          method: "POST",
          token: session.access_token,
          body,
        });
        setMsg("Nueva regla de destajo creada. Se aplicará automáticamente en su vigencia al generar prenómina.");
      }
      setShowForm(false);
      setEditId(null);
      await loadReglas();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error guardando regla de destajo.");
    }
  };

  const handleSimulate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      const res = await apiRequest<SimResult>("/api/v1/prenomina/reglas/simular", {
        method: "POST",
        token: session.access_token,
        body: {
          regla_id: simReglaId ? Number(simReglaId) : null,
          cajas_ls: Number(simCajasLs) || 0,
          cajas_domingo: Number(simCajasDom) || 0,
          cajas_merma: Number(simCajasMerma) || 0,
          dias_trabajados: Number(simDias) || 6,
        },
      });
      setSimRes(res);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error simulando pago semanal.");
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

      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <CalendarRange className="w-4 h-4 text-emerald-700" />
              Tarifas de Pago por Caja (Destajo) por Ciclo o Semanas Temporales
            </h3>
            <p className="text-[11px] text-slate-600">
              Configura tarifa base L–S (ej. $28), meta de cajas L–S (ej. $30 si supera meta), pago de domingo tras umbral (ej. +10 cajas a $40) y reglas temporales de 1–2 semanas para retención en pico.
            </p>
          </div>
          <button
            type="button"
            onClick={resetFormNew}
            className="px-3 py-1.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> Nueva Tarifa / Regla Temporal
          </button>
        </div>

        {showForm && (
          <form onSubmit={handleSave} className="p-4 rounded-xl bg-emerald-50/70 border-2 border-emerald-300 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <strong className="text-emerald-950">
                {editId ? `Editando Regla #${editId}` : "Crear Nueva Regla de Destajo"}
              </strong>
              <button type="button" onClick={() => setShowForm(false)}>
                <X className="w-4 h-4 text-slate-600" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
              <input
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Nombre de la regla"
                required
                className="col-span-2 sm:col-span-4 rounded-lg border px-2.5 py-1.5 bg-white font-bold"
              />
              <select
                value={cultivo}
                onChange={(e) => setCultivo(e.target.value)}
                className="col-span-2 rounded-lg border px-2.5 py-1.5 bg-white font-bold"
              >
                <option value="TODOS">Todos los cultivos</option>
                <option value="FRAMB">Frambuesa</option>
                <option value="FRESA">Fresa</option>
                <option value="ARAND">Arándano</option>
              </select>

              <label className="space-y-0.5">
                <span className="text-[10px] font-bold text-slate-600">Sem. Inicio (opc.)</span>
                <input type="number" min={1} max={53} value={semIni} onChange={(e) => setSemIni(e.target.value)} placeholder="Ej. 48" className="w-full rounded-lg border px-2 py-1.5 bg-white font-mono" />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] font-bold text-slate-600">Sem. Fin (opc.)</span>
                <input type="number" min={1} max={53} value={semFin} onChange={(e) => setSemFin(e.target.value)} placeholder="Ej. 49" className="w-full rounded-lg border px-2 py-1.5 bg-white font-mono" />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] font-bold text-slate-600">Vigente Desde</span>
                <input type="date" value={vigDesde} onChange={(e) => setVigDesde(e.target.value)} className="w-full rounded-lg border px-2 py-1.5 bg-white font-mono" />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] font-bold text-slate-600">Vigente Hasta</span>
                <input type="date" value={vigHasta} onChange={(e) => setVigHasta(e.target.value)} className="w-full rounded-lg border px-2 py-1.5 bg-white font-mono" />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] font-bold text-slate-600">Tarifa L–S Base ($)</span>
                <input type="number" step="0.5" value={tarifaLs} onChange={(e) => setTarifaLs(e.target.value)} required className="w-full rounded-lg border px-2 py-1.5 bg-white font-mono font-bold" />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] font-bold text-emerald-800">Meta Cajas L–S</span>
                <input type="number" step="1" value={metaLs} onChange={(e) => setMetaLs(e.target.value)} className="w-full rounded-lg border border-emerald-400 px-2 py-1.5 bg-white font-mono font-bold" />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] font-bold text-emerald-800">Tarifa Meta L–S ($)</span>
                <input type="number" step="0.5" value={tarifaMeta} onChange={(e) => setTarifaMeta(e.target.value)} className="w-full rounded-lg border border-emerald-400 px-2 py-1.5 bg-white font-mono font-bold" />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] font-bold text-amber-800">Umbral Dom (cajas)</span>
                <input type="number" step="1" value={domUmbral} onChange={(e) => setDomUmbral(e.target.value)} className="w-full rounded-lg border border-amber-400 px-2 py-1.5 bg-white font-mono" />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] font-bold text-amber-800">Dom Base ($)</span>
                <input type="number" step="0.5" value={domBase} onChange={(e) => setDomBase(e.target.value)} className="w-full rounded-lg border border-amber-400 px-2 py-1.5 bg-white font-mono" />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] font-bold text-amber-800">Dom Extra ($)</span>
                <input type="number" step="0.5" value={domExtra} onChange={(e) => setDomExtra(e.target.value)} className="w-full rounded-lg border border-amber-400 px-2 py-1.5 bg-white font-mono font-bold" />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] font-bold text-indigo-800">Tarifa Cubeta Arándano ($)</span>
                <input type="number" step="0.5" value={tarifaCubeta} onChange={(e) => setTarifaCubeta(e.target.value)} className="w-full rounded-lg border border-indigo-300 px-2 py-1.5 bg-white font-mono" />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] font-bold text-slate-600">Mínimo Garantizado ($)</span>
                <input type="number" step="10" value={minSem} onChange={(e) => setMinSem(e.target.value)} className="w-full rounded-lg border px-2 py-1.5 bg-white font-mono" />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] font-bold text-slate-600">Alerta Merma (%)</span>
                <input type="number" step="0.5" value={mermaPct} onChange={(e) => setMermaPct(e.target.value)} className="w-full rounded-lg border px-2 py-1.5 bg-white font-mono" />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-1.5 font-bold text-emerald-950">
                  <input type="checkbox" checked={metaTodo} onChange={(e) => setMetaTodo(e.target.checked)} />
                  Si pasa meta, pagar TODAS las cajas L–S a tarifa meta (si no, solo excedente)
                </label>
                <label className="inline-flex items-center gap-1.5 font-bold text-slate-700">
                  <input type="checkbox" checked={activa} onChange={(e) => setActiva(e.target.checked)} />
                  Regla Activa
                </label>
              </div>
              <button type="submit" className="px-4 py-1.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold">
                Guardar Regla
              </button>
            </div>
          </form>
        )}

        {/* Tabla de Reglas */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
              <tr>
                <th className="px-3 py-2">Regla / Vigencia</th>
                <th className="px-3 py-2">L–S Base</th>
                <th className="px-3 py-2">Meta L–S</th>
                <th className="px-3 py-2">Domingo</th>
                <th className="px-3 py-2">Mínimo Sem.</th>
                <th className="px-3 py-2">Estado</th>
                <th className="px-3 py-2 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reglas.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2">
                    <div className="font-bold text-slate-900">{r.nombre}</div>
                    <div className="text-[10px] text-slate-500">
                      Cultivo: <strong>{r.cultivo_codigo}</strong> ·{" "}
                      {r.semana_inicio && r.semana_fin
                        ? `Semanas S${r.semana_inicio}–S${r.semana_fin} (Temporal)`
                        : r.vigente_desde && r.vigente_hasta
                        ? `${r.vigente_desde} al ${r.vigente_hasta}`
                        : "Regla Base de Ciclo"}
                    </div>
                  </td>
                  <td className="px-3 py-2 font-mono font-bold">{fmtMxn(r.tarifa_caja_ls)}</td>
                  <td className="px-3 py-2 font-mono">
                    {r.meta_cajas_ls > 0 ? (
                      <span className="text-emerald-900 font-bold">
                        &gt;{r.meta_cajas_ls} cjs → {fmtMxn(r.tarifa_caja_ls_meta)}{" "}
                        <span className="text-[10px] font-normal">({r.meta_aplica_todo ? "todas" : "excedente"})</span>
                      </span>
                    ) : (
                      <span className="text-slate-400">Sin meta</span>
                    )}
                  </td>
                  <td className="px-3 py-2 font-mono">
                    ≤{r.domingo_umbral_cajas}: {fmtMxn(r.domingo_tarifa_base)} · &gt;{r.domingo_umbral_cajas}:{" "}
                    <strong className="text-amber-900">{fmtMxn(r.domingo_tarifa_excedente)}</strong>
                  </td>
                  <td className="px-3 py-2 font-mono">{fmtMxn(r.minimo_semanal_garantizado)}</td>
                  <td className="px-3 py-2">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${r.activa ? "bg-emerald-100 text-emerald-900" : "bg-slate-200 text-slate-600"}`}>
                      {r.activa ? "ACTIVA" : "INACTIVA"}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => startEdit(r)}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3 h-3" /> Editar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Simulador en vivo */}
      <form onSubmit={handleSimulate} className="bg-indigo-50/70 rounded-2xl border-2 border-indigo-200 p-4 space-y-3 text-xs">
        <div className="flex items-center justify-between">
          <h4 className="font-extrabold text-indigo-950 flex items-center gap-1.5 text-sm">
            <Calculator className="w-4 h-4 text-indigo-700" />
            Simulador de Prenómina Semanal por Cosechador
          </h4>
          <span className="text-[10px] font-bold text-indigo-700 inline-flex items-center gap-1">
            <Sparkles className="w-3 h-3" /> Prueba tarifas antes de cerrar semana
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
          <select
            value={simReglaId}
            onChange={(e) => setSimReglaId(e.target.value)}
            className="col-span-2 rounded-lg border px-2 py-1.5 bg-white font-bold"
          >
            {reglas.map((r) => (
              <option key={r.id} value={r.id}>
                #{r.id} · {r.nombre}
              </option>
            ))}
          </select>
          <input type="number" step="1" value={simCajasLs} onChange={(e) => setSimCajasLs(e.target.value)} placeholder="Cajas L–S" className="rounded-lg border px-2 py-1.5 bg-white font-mono font-bold" />
          <input type="number" step="1" value={simCajasDom} onChange={(e) => setSimCajasDom(e.target.value)} placeholder="Cajas Domingo" className="rounded-lg border px-2 py-1.5 bg-white font-mono font-bold" />
          <input type="number" step="1" value={simDias} onChange={(e) => setSimDias(e.target.value)} placeholder="Días trab." className="rounded-lg border px-2 py-1.5 bg-white font-mono" />
          <button type="submit" className="rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-extrabold">
            Simular Pago
          </button>
        </div>

        {simRes && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1">
            <div className="bg-white rounded-xl p-2.5 border border-indigo-100">
              <div className="text-[10px] text-slate-500 font-bold">Pago L–S {simRes.meta_superada && "🔥 META"}</div>
              <div className="text-sm font-black font-mono text-slate-900">{fmtMxn(simRes.pago_ls)}</div>
            </div>
            <div className="bg-white rounded-xl p-2.5 border border-indigo-100">
              <div className="text-[10px] text-slate-500 font-bold">Dom Base</div>
              <div className="text-sm font-black font-mono text-slate-900">{fmtMxn(simRes.pago_domingo_base)}</div>
            </div>
            <div className="bg-white rounded-xl p-2.5 border border-amber-200">
              <div className="text-[10px] text-amber-800 font-bold">Dom Extra (+umbral)</div>
              <div className="text-sm font-black font-mono text-amber-900">{fmtMxn(simRes.pago_domingo_excedente)}</div>
            </div>
            <div className="bg-white rounded-xl p-2.5 border border-indigo-100">
              <div className="text-[10px] text-slate-500 font-bold">Ajuste Mínimo</div>
              <div className="text-sm font-black font-mono text-slate-900">{fmtMxn(simRes.ajuste_minimo_semanal)}</div>
            </div>
            <div className="bg-emerald-900 text-white rounded-xl p-2.5">
              <div className="text-[10px] text-emerald-200 font-bold">TOTAL A PAGAR</div>
              <div className="text-base font-black font-mono">{fmtMxn(simRes.total_pagar)}</div>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
