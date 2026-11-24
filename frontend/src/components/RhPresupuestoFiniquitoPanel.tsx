import React, { useCallback, useEffect, useState } from "react";
import { BadgeDollarSign, Building, Calculator, CheckCircle2, Download, PlusCircle, Users } from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import { exportObjectsToCsv } from "../utils/exportCsv";
import type { TrabajadorLite } from "./AumentosFiniquitoExpedientePanel";

interface PlazaRow {
  id: number;
  empresa_clave: string;
  departamento: string;
  puesto_nombre: string;
  circuito_pago: string;
  plazas_autorizadas: number;
  salario_diario_base: number;
  factor_carga_social: number;
  costo_semanal_mxn: number;
  costo_mensual_mxn: number;
}

interface SalarioMinRow {
  id: number;
  anio: number;
  zona: string;
  salario_minimo_general: number;
  salario_minimo_jornalero_agricola: number;
  vigente_desde: string;
  notas: string | null;
}

interface ProyeccionRes {
  nombre_completo: string;
  dias_antiguedad: number;
  percepciones: Record<string, number>;
  deducciones: Record<string, number>;
  neto_a_pagar_mxn: number;
  escenarios_negociacion: Array<{
    dias_compensacion: number;
    etiqueta: string;
    monto_compensacion_mxn: number;
    neto_estimado_mxn: number;
  }>;
}

export function RhPresupuestoFiniquitoPanel({
  session,
  trabajadores,
}: {
  session: AuthSession;
  trabajadores: TrabajadorLite[];
}) {
  const [plazas, setPlazas] = useState<PlazaRow[]>([]);
  const [resumenPlazas, setResumenPlazas] = useState({
    total_plazas_autorizadas: 0,
    costo_semanal_total_mxn: 0,
    costo_mensual_total_mxn: 0,
  });
  const [salariosMin, setSalariosMin] = useState<SalarioMinRow[]>([]);

  // Form nueva plaza autorizada
  const [pEmp, setPEmp] = useState("NFA");
  const [pDepto, setPDepto] = useState("MANTENIMIENTO");
  const [pPuesto, setPPuesto] = useState("");
  const [pPlazas, setPPlazas] = useState("2");
  const [pSd, setPSd] = useState("520");

  // Form salario minimo CONASAMI
  const [smAnio, setSmAnio] = useState("2027");
  const [smGen, setSmGen] = useState("312.00");
  const [smJorn, setSmJorn] = useState("352.84");

  // Proyector / Negociador de Finiquito
  const [fRelId, setFRelId] = useState("");
  const [fSd, setFSd] = useState("353.10");
  const [fDiasPend, setFDiasPend] = useState("5");
  const [fDiasComp, setFDiasComp] = useState("30");
  const [fPrimaAnt, setFPrimaAnt] = useState(false);
  const [fIsr, setFIsr] = useState("250");
  const [fImss, setFImss] = useState("120");
  const [fAdeudo, setFAdeudo] = useState("0");
  const [proy, setProy] = useState<ProyeccionRes | null>(null);

  // Proyector de Finiquitos por Lote (2, 3, 5+ personas para cierre de cosecha)
  const [loteIds, setLoteIds] = useState<string[]>([]);
  const [loteEtiqueta, setLoteEtiqueta] = useState("Cierre Cosecha Semana Actual");
  const [loteFecha, setLoteFecha] = useState(new Date().toISOString().slice(0, 10));
  const [loteComp, setLoteComp] = useState("0");
  const [loteRes, setLoteRes] = useState<{
    total_personas: number;
    totales: {
      subtotal_imss_merqry_mxn: number;
      subtotal_especial_efectivo_mxn: number;
      gran_total_presupuesto_mxn: number;
    };
    detalle: Array<{
      numero_empleado: string;
      nombre_completo: string;
      empresa_clave: string;
      circuito_pago: string;
      salario_diario: number;
      percepciones_mxn: number;
      deducciones_mxn: number;
      neto_a_pagar_mxn: number;
    }>;
  } | null>(null);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [pRes, sRes] = await Promise.all([
        apiRequest<{ resumen: typeof resumenPlazas; items: PlazaRow[] }>("/api/v1/rh/integral/plantilla-autorizada", {
          token: session.access_token,
        }),
        apiRequest<{ items: SalarioMinRow[] }>("/api/v1/rh/integral/salarios-minimos", {
          token: session.access_token,
        }),
      ]);
      setPlazas(pRes.items ?? []);
      if (pRes.resumen) setResumenPlazas(pRes.resumen);
      setSalariosMin(sRes.items ?? []);
    } catch {
      // ignore
    }
  }, [session.access_token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleAddPlaza = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      await apiRequest("/api/v1/rh/integral/plantilla-autorizada", {
        method: "POST",
        token: session.access_token,
        body: {
          empresa_clave: pEmp,
          departamento: pDepto,
          puesto_nombre: pPuesto.trim(),
          plazas_autorizadas: Number(pPlazas),
          salario_diario_base: Number(pSd),
          factor_carga_social: 1.32,
        },
      });
      setMsg("Plantilla autorizada actualizada con cálculo de costo semanal y mensual.");
      setPPuesto("");
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error guardando plaza.");
    }
  };

  const handleSaveSalarioMin = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      await apiRequest("/api/v1/rh/integral/salarios-minimos", {
        method: "POST",
        token: session.access_token,
        body: {
          anio: Number(smAnio),
          zona: "RESTO_DEL_PAIS",
          salario_minimo_general: Number(smGen),
          salario_minimo_jornalero_agricola: Number(smJorn),
          vigente_desde: `${smAnio}-01-01`,
          notas: `Actualización CONASAMI ${smAnio}`,
        },
      });
      setMsg(`Salario mínimo CONASAMI ${smAnio} guardado.`);
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error guardando salario mínimo.");
    }
  };

  const handleProyectar = async (pdf = false) => {
    setErr(null);
    const body = {
      relacion_laboral_id: fRelId || null,
      salario_diario: Number(fSd),
      dias_trabajados_pendientes: Number(fDiasPend),
      dias_compensacion_negociada: Number(fDiasComp),
      incluir_prima_antiguedad: fPrimaAnt,
      deduccion_isr_mxn: Number(fIsr),
      deduccion_imss_mxn: Number(fImss),
      deduccion_prestamos_adeudos_mxn: Number(fAdeudo),
      descargar_pdf: pdf,
    };
    if (pdf) {
      const resp = await fetch("/api/v1/rh/integral/finiquito-proyector", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      if (!resp.ok) return;
      const blob = await resp.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "Proyeccion_Finiquito_Negociacion.pdf";
      a.click();
      return;
    }
    try {
      const res = await apiRequest<ProyeccionRes>("/api/v1/rh/integral/finiquito-proyector", {
        method: "POST",
        token: session.access_token,
        body,
      });
      setProy(res);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error proyectando finiquito.");
    }
  };

  const toggleLoteWorker = (id: string) => {
    setLoteIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleProyectarLote = async (pdf = false) => {
    if (loteIds.length === 0) {
      setErr("Selecciona al menos 1 trabajador para proyectar el lote de finiquitos.");
      return;
    }
    setErr(null);
    const body = {
      relaciones_laborales_ids: loteIds,
      fecha_baja: loteFecha,
      salario_diario_default: Number(fSd) || 353.1,
      dias_trabajados_pendientes: Number(fDiasPend) || 0,
      dias_compensacion_negociada: Number(loteComp) || 0,
      etiqueta_lote: loteEtiqueta.trim() || "Lote Finiquitos",
      descargar_pdf: pdf,
    };
    if (pdf) {
      const resp = await fetch("/api/v1/rh/integral/finiquito-proyector-lote", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      if (!resp.ok) return;
      const blob = await resp.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "Presupuesto_Finiquitos_Lote.pdf";
      a.click();
      return;
    }
    try {
      const res = await apiRequest<NonNullable<typeof loteRes>>("/api/v1/rh/integral/finiquito-proyector-lote", {
        method: "POST",
        token: session.access_token,
        body,
      });
      setLoteRes(res);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error proyectando lote de finiquitos.");
    }
  };

  return (
    <div className="space-y-5">
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" /> {msg}
        </div>
      )}
      {err && <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">{err}</div>}

      {/* 1. Plantilla Autorizada por Departamento y Presupuesto de Gente */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Building className="w-4 h-4 text-emerald-700" />
            Plantilla Autorizada por Departamento y Presupuesto de Nómina (con Carga Social 1.32×)
          </h4>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-950 font-black">
              {resumenPlazas.total_plazas_autorizadas} plazas autorizadas
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-indigo-100 text-indigo-950 font-black">
              Semanal: ${resumenPlazas.costo_semanal_total_mxn.toLocaleString("es-MX")}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-black">
              Mensual: ${resumenPlazas.costo_mensual_total_mxn.toLocaleString("es-MX")}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
              <tr>
                <th className="px-3 py-2">Emp.</th>
                <th className="px-3 py-2">Departamento</th>
                <th className="px-3 py-2">Puesto</th>
                <th className="px-3 py-2 text-right">Plazas</th>
                <th className="px-3 py-2 text-right">Salario Diario</th>
                <th className="px-3 py-2 text-right">Costo Semanal</th>
                <th className="px-3 py-2 text-right">Costo Mensual</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {plazas.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="px-3 py-1.5 font-bold">{p.empresa_clave}</td>
                  <td className="px-3 py-1.5 font-semibold text-emerald-900">{p.departamento}</td>
                  <td className="px-3 py-1.5">{p.puesto_nombre}</td>
                  <td className="px-3 py-1.5 text-right font-mono font-bold">{p.plazas_autorizadas}</td>
                  <td className="px-3 py-1.5 text-right font-mono">${p.salario_diario_base.toFixed(2)}</td>
                  <td className="px-3 py-1.5 text-right font-mono font-bold text-indigo-900">
                    ${p.costo_semanal_mxn.toLocaleString("es-MX")}
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono font-bold">
                    ${p.costo_mensual_mxn.toLocaleString("es-MX")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form onSubmit={handleAddPlaza} className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs bg-slate-50 p-3 rounded-xl border">
          <select value={pEmp} onChange={(e) => setPEmp(e.target.value)} className="rounded-lg border px-2 py-1.5 bg-white font-bold">
            <option value="NFA">NFA</option>
            <option value="BIO">BIO</option>
          </select>
          <select value={pDepto} onChange={(e) => setPDepto(e.target.value)} className="rounded-lg border px-2 py-1.5 bg-white">
            <option value="PRODUCCION">PRODUCCIÓN</option>
            <option value="COSECHA">COSECHA</option>
            <option value="EMPAQUE_LOGISTICA">EMPAQUE / LOGÍSTICA</option>
            <option value="MANTENIMIENTO">MANTENIMIENTO</option>
            <option value="NORMATIVIDAD_INOCUIDAD">NORMATIVIDAD / INOCUIDAD</option>
            <option value="ALMACEN">ALMACÉN</option>
            <option value="ADMIN_RH">ADMIN / RH</option>
          </select>
          <input value={pPuesto} onChange={(e) => setPPuesto(e.target.value)} placeholder="Puesto autorizado" required className="rounded-lg border px-2 py-1.5 bg-white" />
          <input type="number" min={0} value={pPlazas} onChange={(e) => setPPlazas(e.target.value)} placeholder="Plazas" className="rounded-lg border px-2 py-1.5 bg-white" />
          <input type="number" step="0.01" value={pSd} onChange={(e) => setPSd(e.target.value)} placeholder="Salario diario" className="rounded-lg border px-2 py-1.5 bg-white" />
          <button type="submit" className="rounded-lg bg-emerald-800 text-white font-bold inline-flex items-center justify-center gap-1">
            <PlusCircle className="w-3.5 h-3.5" /> Autorizar
          </button>
        </form>
      </div>

      {/* 2. Proyector / Negociador de Finiquito (Percepciones - Deducciones + 15/30/45/90d) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 shadow-xs text-xs">
        <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
          <Calculator className="w-4 h-4 text-rose-700" />
          Proyector de Finiquito y Simulador de Negociación de Baja (15 / 30 / 45 / 90 días)
        </h4>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <select value={fRelId} onChange={(e) => setFRelId(e.target.value)} className="col-span-2 rounded-lg border px-2.5 py-1.5 bg-white font-bold">
            <option value="">-- Proyección presupuestal genérica (sin empleado) --</option>
            {trabajadores.map((t) => (
              <option key={t.relacion_id} value={t.relacion_id}>
                {t.numero_empleado} · {t.nombre_completo}
              </option>
            ))}
          </select>
          <label className="space-y-0.5">
            <span className="font-bold text-slate-600">Salario Diario</span>
            <input type="number" step="0.01" value={fSd} onChange={(e) => setFSd(e.target.value)} className="w-full rounded-lg border px-2 py-1.5" />
          </label>
          <label className="space-y-0.5">
            <span className="font-bold text-slate-600">Días Pendientes</span>
            <input type="number" step="0.5" value={fDiasPend} onChange={(e) => setFDiasPend(e.target.value)} className="w-full rounded-lg border px-2 py-1.5" />
          </label>
          <label className="space-y-0.5">
            <span className="font-bold text-rose-700">Días Compensación Negociada</span>
            <div className="flex gap-1">
              {[0, 15, 30, 45, 90].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setFDiasComp(String(d))}
                  className={`px-2 py-1 rounded font-bold border ${
                    Number(fDiasComp) === d ? "bg-rose-700 text-white border-rose-800" : "bg-slate-50"
                  }`}
                >
                  {d}d
                </button>
              ))}
            </div>
          </label>
          <label className="space-y-0.5">
            <span className="font-bold text-slate-600">Deducción ISR (MXN)</span>
            <input type="number" step="10" value={fIsr} onChange={(e) => setFIsr(e.target.value)} className="w-full rounded-lg border px-2 py-1.5" />
          </label>
          <label className="space-y-0.5">
            <span className="font-bold text-slate-600">Deducción IMSS (MXN)</span>
            <input type="number" step="10" value={fImss} onChange={(e) => setFImss(e.target.value)} className="w-full rounded-lg border px-2 py-1.5" />
          </label>
          <label className="space-y-0.5">
            <span className="font-bold text-slate-600">Préstamos / Adeudos</span>
            <input type="number" step="10" value={fAdeudo} onChange={(e) => setFAdeudo(e.target.value)} className="w-full rounded-lg border px-2 py-1.5" />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5 font-bold">
            <input type="checkbox" checked={fPrimaAnt} onChange={(e) => setFPrimaAnt(e.target.checked)} />
            Incluir Prima de Antigüedad (12 d/año)
          </label>
          <button type="button" onClick={() => void handleProyectar(false)} className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-extrabold">
            Calcular Proyección y Escenarios
          </button>
          <button type="button" onClick={() => void handleProyectar(true)} className="px-4 py-2 rounded-xl bg-slate-800 text-white font-extrabold inline-flex items-center gap-1.5">
            <Download className="w-3.5 h-3.5" /> Descargar Recibo PDF
          </button>
        </div>

        {proy && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 pt-2">
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1">
              <strong className="text-emerald-950 block">PERCEPCIONES (+)</strong>
              <div>Días pendientes: <strong>${proy.percepciones.dias_trabajados_pendientes.toLocaleString("es-MX")}</strong></div>
              <div>Aguinaldo prop.: <strong>${proy.percepciones.aguinaldo_proporcional_15d.toLocaleString("es-MX")}</strong></div>
              <div>Vacaciones prop.: <strong>${proy.percepciones.vacaciones_proporcionales.toLocaleString("es-MX")}</strong></div>
              <div>Prima vac. 25%: <strong>${proy.percepciones.prima_vacacional_25_pct.toLocaleString("es-MX")}</strong></div>
              <div>Compensación ({fDiasComp}d): <strong>${proy.percepciones.compensacion_negociada.toLocaleString("es-MX")}</strong></div>
              <div className="pt-1 border-t font-black text-emerald-900">
                Total Percepciones: ${proy.percepciones.total_percepciones_mxn.toLocaleString("es-MX")}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-1">
              <strong className="text-rose-950 block">DEDUCCIONES (−)</strong>
              <div>ISR retenido: <strong>${proy.deducciones.isr_retenido.toLocaleString("es-MX")}</strong></div>
              <div>Cuota IMSS: <strong>${proy.deducciones.cuota_imss.toLocaleString("es-MX")}</strong></div>
              <div>Préstamos/Adeudos: <strong>${proy.deducciones.prestamos_o_adeudos.toLocaleString("es-MX")}</strong></div>
              <div className="pt-1 border-t font-black text-rose-900">
                Total Deducciones: ${proy.deducciones.total_deducciones_mxn.toLocaleString("es-MX")}
              </div>
              <div className="mt-2 p-2 rounded-lg bg-slate-900 text-white text-center font-black text-sm">
                NETO A PAGAR: ${proy.neto_a_pagar_mxn.toLocaleString("es-MX")} MXN
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border space-y-1">
              <strong className="text-slate-900 block">TABLA DE NEGOCIACIÓN (PRESUPUESTO)</strong>
              {proy.escenarios_negociacion.map((esc) => (
                <div key={esc.dias_compensacion} className="flex justify-between border-b border-slate-200 py-0.5">
                  <span>{esc.etiqueta}</span>
                  <strong className="font-mono">${esc.neto_estimado_mxn.toLocaleString("es-MX")}</strong>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 2B. Proyección de Finiquitos por Lote (2, 3, 5+ personas para cierre de cosecha / tesorería) */}
      <div className="bg-white rounded-2xl border border-indigo-200 p-4 space-y-3 shadow-xs text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-extrabold text-indigo-950 flex items-center gap-2">
            <Users className="w-4 h-4 text-indigo-700" />
            Proyección Presupuestal de Finiquitos por Lote (2, 3, 5+ personas)
          </h4>
          <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-900 font-bold">
            Seleccionados: {loteIds.length}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input value={loteEtiqueta} onChange={(e) => setLoteEtiqueta(e.target.value)} placeholder="Etiqueta (ej. Cierre Cosecha Sem 18)" className="rounded-lg border px-2.5 py-1.5" />
          <input type="date" value={loteFecha} onChange={(e) => setLoteFecha(e.target.value)} className="rounded-lg border px-2.5 py-1.5" />
          <div className="flex items-center gap-1">
            <span className="font-bold text-slate-600 mr-1">Comp.:</span>
            {[0, 15, 30, 45, 90].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setLoteComp(String(d))}
                className={`px-2 py-1 rounded font-bold border ${
                  Number(loteComp) === d ? "bg-indigo-700 text-white border-indigo-800" : "bg-slate-50"
                }`}
              >
                {d}d
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 bg-slate-50 rounded-xl border">
          {trabajadores.map((t) => {
            const active = loteIds.includes(t.relacion_id);
            return (
              <button
                key={t.relacion_id}
                type="button"
                onClick={() => toggleLoteWorker(t.relacion_id)}
                className={`px-2.5 py-1 rounded-lg border font-bold text-[11px] ${
                  active ? "bg-indigo-700 text-white border-indigo-800" : "bg-white text-slate-700 border-slate-300"
                }`}
              >
                {t.numero_empleado} · {t.nombre_completo}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void handleProyectarLote(false)} className="px-4 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-extrabold">
            Calcular Presupuesto del Lote ({loteIds.length})
          </button>
          <button type="button" onClick={() => void handleProyectarLote(true)} className="px-4 py-2 rounded-xl bg-slate-900 text-white font-extrabold inline-flex items-center gap-1.5">
            <Download className="w-3.5 h-3.5" /> Descargar Solicitud PDF
          </button>
          {loteRes && (
            <button
              type="button"
              onClick={() =>
                exportObjectsToCsv(
                  "Presupuesto_Finiquitos_Lote.csv",
                  [
                    { key: "numero_empleado", label: "No. Emp" },
                    { key: "nombre_completo", label: "Trabajador" },
                    { key: "empresa_clave", label: "Empresa" },
                    { key: "circuito_pago", label: "Circuito" },
                    { key: "salario_diario", label: "Salario Diario" },
                    { key: "percepciones_mxn", label: "Percepciones" },
                    { key: "deducciones_mxn", label: "Deducciones" },
                    { key: "neto_a_pagar_mxn", label: "Neto a Pagar" },
                  ],
                  loteRes.detalle as unknown as Record<string, unknown>[]
                )
              }
              className="px-3 py-2 rounded-xl bg-emerald-100 text-emerald-900 font-bold inline-flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
          )}
        </div>

        {loteRes && (
          <div className="space-y-2 pt-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                <span className="text-[10px] font-bold text-emerald-800 block">Subtotal IMSS / Merqry</span>
                <strong className="text-base font-black text-emerald-950">
                  ${loteRes.totales.subtotal_imss_merqry_mxn.toLocaleString("es-MX")}
                </strong>
              </div>
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                <span className="text-[10px] font-bold text-amber-800 block">Subtotal Especial / Efectivo</span>
                <strong className="text-base font-black text-amber-950">
                  ${loteRes.totales.subtotal_especial_efectivo_mxn.toLocaleString("es-MX")}
                </strong>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-900 text-white">
                <span className="text-[10px] font-bold text-slate-300 block">GRAN TOTAL A SOLICITAR ({loteRes.total_personas} pers.)</span>
                <strong className="text-base font-black">
                  ${loteRes.totales.gran_total_presupuesto_mxn.toLocaleString("es-MX")} MXN
                </strong>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                  <tr>
                    <th className="px-2 py-1.5">Trabajador</th>
                    <th className="px-2 py-1.5">Circuito</th>
                    <th className="px-2 py-1.5 text-right">Percepciones</th>
                    <th className="px-2 py-1.5 text-right">Deducciones</th>
                    <th className="px-2 py-1.5 text-right">Neto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loteRes.detalle.map((d) => (
                    <tr key={d.numero_empleado}>
                      <td className="px-2 py-1.5 font-bold">{d.numero_empleado} · {d.nombre_completo}</td>
                      <td className="px-2 py-1.5">{d.empresa_clave} · {d.circuito_pago}</td>
                      <td className="px-2 py-1.5 text-right font-mono">${d.percepciones_mxn.toLocaleString("es-MX")}</td>
                      <td className="px-2 py-1.5 text-right font-mono">${d.deducciones_mxn.toLocaleString("es-MX")}</td>
                      <td className="px-2 py-1.5 text-right font-mono font-black text-indigo-950">${d.neto_a_pagar_mxn.toLocaleString("es-MX")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* 3. Salario Mínimo Vigente CONASAMI (Actualizable cada Enero) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs">
        <h4 className="font-extrabold text-slate-900 flex items-center gap-2">
          <BadgeDollarSign className="w-4 h-4 text-emerald-700" />
          Salario Mínimo Vigente CONASAMI (General y Jornalero Agrícola — Configurable para Enero)
        </h4>
        <div className="flex flex-wrap gap-2">
          {salariosMin.map((s) => (
            <div key={s.id} className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
              <strong className="text-emerald-950">Año {s.anio} ({s.zona})</strong>
              <div>General: <strong>${s.salario_minimo_general.toFixed(2)}</strong> · Jornalero Agrícola: <strong>${s.salario_minimo_jornalero_agricola.toFixed(2)}</strong></div>
            </div>
          ))}
        </div>
        <form onSubmit={handleSaveSalarioMin} className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <input type="number" value={smAnio} onChange={(e) => setSmAnio(e.target.value)} placeholder="Año (2027)" className="rounded-lg border px-2 py-1.5" />
          <input type="number" step="0.01" value={smGen} onChange={(e) => setSmGen(e.target.value)} placeholder="SM General" className="rounded-lg border px-2 py-1.5" />
          <input type="number" step="0.01" value={smJorn} onChange={(e) => setSmJorn(e.target.value)} placeholder="SM Jornalero Agrícola" className="rounded-lg border px-2 py-1.5" />
          <button type="submit" className="rounded-lg bg-slate-800 text-white font-bold">Guardar Vigencia Enero</button>
        </form>
      </div>
    </div>
  );
}
