import React, { useCallback, useEffect, useState } from "react";
import {
  BadgeDollarSign,
  CheckCircle2,
  Download,
  Edit3,
  RefreshCw,
  Save,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import { exportObjectsToCsv } from "../utils/exportCsv";
import { AumentosFiniquitoExpedientePanel } from "./AumentosFiniquitoExpedientePanel";
import { CicloVidaPersonalPanel } from "./CicloVidaPersonalPanel";
import { IndustriaMultiEmpresaPanel, type EmpresaTropicalizada } from "./IndustriaMultiEmpresaPanel";
import { RhFicha360Panel } from "./RhFicha360Panel";
import { RhPresupuestoFiniquitoPanel } from "./RhPresupuestoFiniquitoPanel";

interface TrabajadorRow {
  relacion_id: string;
  persona_id: string;
  numero_empleado: string;
  nombre_completo: string;
  curp: string;
  empresa_clave: string;
  circuito_pago: "IMSS_MERQRY" | "ESPECIAL_CONTABILIDAD";
  puesto_titulo: string;
  nivel_tabulador: string;
  fecha_ingreso: string;
  fecha_baja: string | null;
  estatus: string;
  clave_interna_qr: string | null;
}

interface TabuladorRow {
  id: number;
  nivel_numero: number;
  nombre_nivel: string;
  tipo_pago_default: "JORNAL" | "DESTAJO" | "MIXTO" | "FIJO_MENSUAL";
  salario_minimo_diario: number;
  salario_maximo_diario: number;
  aplica_bono_productividad: boolean;
  descripcion_reglas: string | null;
}

export function PersonalTabuladorPanel({
  session,
  scope = "personal_1a1",
}: {
  session: AuthSession;
  scope?: "personal_1a1" | "presupuestos_empresa";
}) {
  const [innerTab, setInnerTab] = useState<
    | "directorio"
    | "ficha_360"
    | "alta_induccion"
    | "movimientos"
    | "incidencias"
    | "baja_finiquito"
    | "presupuesto_finiquito"
    | "tabulador_sueldos"
    | "aumentos"
    | "industrias"
  >(scope === "presupuestos_empresa" ? "presupuesto_finiquito" : "directorio");
  const [empresas, setEmpresas] = useState<EmpresaTropicalizada[]>([]);

  useEffect(() => {
    setInnerTab(scope === "presupuestos_empresa" ? "presupuesto_finiquito" : "directorio");
  }, [scope]);
  const [trabajadores, setTrabajadores] = useState<TrabajadorRow[]>([]);
  const [resumen, setResumen] = useState({
    total_activos: 0,
    activos_imss_merqry: 0,
    activos_especial_contabilidad: 0,
    bajas_total: 0,
  });
  const [tabulador, setTabulador] = useState<TabuladorRow[]>([]);

  const [filtroEmp, setFiltroEmp] = useState("");
  const [filtroCircuito, setFiltroCircuito] = useState("");
  const [filtroEstatus, setFiltroEstatus] = useState("");
  const [searchQ, setSearchQ] = useState("");

  // Edición de nivel del tabulador
  const [editTab, setEditTab] = useState<TabuladorRow | null>(null);
  const [tabNombre, setTabNombre] = useState("");
  const [tabTipo, setTabTipo] = useState<"JORNAL" | "DESTAJO" | "MIXTO" | "FIJO_MENSUAL">("JORNAL");
  const [tabMin, setTabMin] = useState("");
  const [tabMax, setTabMax] = useState("");
  const [tabBono, setTabBono] = useState(false);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (filtroEmp) qs.set("empresa_clave", filtroEmp);
      if (filtroCircuito) qs.set("circuito_pago", filtroCircuito);
      if (filtroEstatus) qs.set("estatus", filtroEstatus);
      if (searchQ.trim()) qs.set("q", searchQ.trim());

      const [pRes, tRes, eRes] = await Promise.all([
        apiRequest<{
          resumen: typeof resumen;
          items: TrabajadorRow[];
        }>(`/api/v1/rh/personal/plantilla?${qs.toString()}`, {
          token: session.access_token,
        }),
        apiRequest<{ items: TabuladorRow[] }>("/api/v1/rh/personal/tabulador", {
          token: session.access_token,
        }),
        apiRequest<{ items: EmpresaTropicalizada[] }>("/api/v1/rh/industrias/empresas", {
          token: session.access_token,
        }),
      ]);
      setTrabajadores(pRes.items ?? []);
      if (pRes.resumen) setResumen(pRes.resumen);
      setTabulador(tRes.items ?? []);
      setEmpresas(eRes.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando plantilla y tabulador.");
    }
  }, [session.access_token, filtroEmp, filtroCircuito, filtroEstatus, searchQ]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleChangeEstatus = async (row: TrabajadorRow, nuevoEstatus: string) => {
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/rh/personal/plantilla/${row.relacion_id}/estatus`, {
        method: "PATCH",
        token: session.access_token,
        body: { estatus: nuevoEstatus },
      });
      setMsg(`Estatus de ${row.nombre_completo} actualizado a ${nuevoEstatus}.`);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error actualizando estatus.");
    }
  };

  const openEditTab = (t: TabuladorRow) => {
    setEditTab(t);
    setTabNombre(t.nombre_nivel);
    setTabTipo(t.tipo_pago_default);
    setTabMin(String(t.salario_minimo_diario));
    setTabMax(String(t.salario_maximo_diario));
    setTabBono(t.aplica_bono_productividad);
    setMsg(null);
    setErr(null);
  };

  const handleSaveTab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTab) return;
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/rh/personal/tabulador/${editTab.id}`, {
        method: "PUT",
        token: session.access_token,
        body: {
          nombre_nivel: tabNombre.trim(),
          tipo_pago_default: tabTipo,
          salario_minimo_diario: Number(tabMin),
          salario_maximo_diario: Number(tabMax),
          aplica_bono_productividad: tabBono,
        },
      });
      setMsg(`Nivel ${editTab.nivel_numero} del tabulador actualizado con auditoría.`);
      setEditTab(null);
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error actualizando tabulador.");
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

      {/* KPIs de Administración de Personal */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl p-3.5 border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-slate-500">Trabajadores Activos</div>
          <div className="text-2xl font-black text-emerald-950">{resumen.total_activos}</div>
        </div>
        <div className="bg-white rounded-xl p-3.5 border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-emerald-700">Circuito IMSS / Merqry</div>
          <div className="text-2xl font-black text-slate-900">{resumen.activos_imss_merqry}</div>
        </div>
        <div className="bg-white rounded-xl p-3.5 border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-amber-700">Circuito Especial / Efectivo</div>
          <div className="text-2xl font-black text-slate-900">
            {resumen.activos_especial_contabilidad}
          </div>
        </div>
        <div className="bg-white rounded-xl p-3.5 border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-rose-700">Bajas Registradas</div>
          <div className="text-2xl font-black text-slate-900">{resumen.bajas_total}</div>
        </div>
      </div>

      {/* Selector interno separado: 1-a-1 (Persona) vs Presupuestos/Proyecciones (Empresa) */}
      <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1.5 rounded-xl border border-slate-200 text-xs font-bold">
        {(scope === "presupuestos_empresa"
          ? [
              { id: "presupuesto_finiquito", label: "Plantilla Autorizada, CONASAMI y Proyector Finiquitos" },
              { id: "tabulador_sueldos", label: "Tabulador de Sueldos (10 niveles)" },
              { id: "aumentos", label: "Políticas y Cálculo de Aumentos" },
              { id: "industrias", label: "Multi-Empresa e Industrias" },
            ]
          : [
              { id: "directorio", label: "Directorio de Personal (IMSS / Efectivo)" },
              { id: "ficha_360", label: "Ficha 360° / Emergencia / Docs / Cursos" },
              { id: "alta_induccion", label: "1. Alta e Inducción" },
              { id: "movimientos", label: "2. Movimientos y Expediente" },
              { id: "incidencias", label: "3. Incidencias y Actas" },
              { id: "baja_finiquito", label: "4. Baja Formal y Finiquito" },
            ]
        ).map((t) => (
          <button
            key={t.id}
            onClick={() => setInnerTab(t.id as typeof innerTab)}
            className={`px-3 py-1.5 rounded-lg transition ${
              innerTab === t.id ? "bg-white text-emerald-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {innerTab === "ficha_360" ? (
        <RhFicha360Panel session={session} trabajadores={trabajadores} />
      ) : innerTab === "presupuesto_finiquito" ? (
        <RhPresupuestoFiniquitoPanel session={session} trabajadores={trabajadores} />
      ) : innerTab === "industrias" ? (
        <IndustriaMultiEmpresaPanel session={session} onCompaniesChanged={loadAll} />
      ) : innerTab === "alta_induccion" ? (
        <CicloVidaPersonalPanel
          session={session}
          trabajadores={trabajadores}
          empresas={empresas}
          mode="alta_induccion"
          onRefreshPlantilla={loadAll}
        />
      ) : innerTab === "movimientos" ? (
        <div className="space-y-5">
          <CicloVidaPersonalPanel
            session={session}
            trabajadores={trabajadores}
            mode="movimientos"
            onRefreshPlantilla={loadAll}
          />
          <AumentosFiniquitoExpedientePanel
            session={session}
            trabajadores={trabajadores}
            mode="expedientes"
          />
        </div>
      ) : innerTab === "incidencias" ? (
        <CicloVidaPersonalPanel
          session={session}
          trabajadores={trabajadores}
          mode="incidencias"
          onRefreshPlantilla={loadAll}
        />
      ) : innerTab === "aumentos" ? (
        <AumentosFiniquitoExpedientePanel
          session={session}
          trabajadores={trabajadores}
          mode="aumentos"
        />
      ) : innerTab === "baja_finiquito" ? (
        <div className="space-y-5">
          <CicloVidaPersonalPanel
            session={session}
            trabajadores={trabajadores}
            mode="baja_formal"
            onRefreshPlantilla={loadAll}
          />
          <AumentosFiniquitoExpedientePanel
            session={session}
            trabajadores={trabajadores}
            mode="finiquito"
          />
        </div>
      ) : (
        <>
      {/* Plantilla de Trabajadores (solo en vista 1-a-1 directorio) */}
      {innerTab === "directorio" && (
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-700" />
            Plantilla de Trabajadores ({trabajadores.length})
          </h3>
          <div className="flex flex-wrap gap-1.5 items-center text-xs">
            <select
              value={filtroEmp}
              onChange={(e) => setFiltroEmp(e.target.value)}
              className="rounded-lg border border-slate-300 px-2 py-1 bg-white"
            >
              <option value="">Todas empresas</option>
              {empresas.map((em) => (
                <option key={em.empresa_clave} value={em.empresa_clave}>
                  {em.empresa_clave} ({em.industria_codigo})
                </option>
              ))}
            </select>
            <select
              value={filtroCircuito}
              onChange={(e) => setFiltroCircuito(e.target.value)}
              className="rounded-lg border border-slate-300 px-2 py-1 bg-white"
            >
              <option value="">Todos circuitos</option>
              <option value="IMSS_MERQRY">IMSS / Merqry</option>
              <option value="ESPECIAL_CONTABILIDAD">Especial / Efectivo</option>
            </select>
            <select
              value={filtroEstatus}
              onChange={(e) => setFiltroEstatus(e.target.value)}
              className="rounded-lg border border-slate-300 px-2 py-1 bg-white"
            >
              <option value="">Todos estatus</option>
              <option value="ACTIVO">ACTIVO</option>
              <option value="INCAPACIDAD">INCAPACIDAD</option>
              <option value="SUSPENDIDO">SUSPENDIDO</option>
              <option value="BAJA">BAJA</option>
            </select>
            <input
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Nombre, CURP o # emp..."
              className="rounded-lg border border-slate-300 px-2.5 py-1 w-40"
            />
            <button
              onClick={() => void loadAll()}
              className="p-1.5 rounded-lg bg-slate-800 text-white"
              title="Actualizar"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() =>
                exportObjectsToCsv(
                  "Plantilla_Personal_NFA_BIO.csv",
                  [
                    { key: "numero_empleado", label: "No. Empleado" },
                    { key: "nombre_completo", label: "Nombre" },
                    { key: "curp", label: "CURP" },
                    { key: "empresa_clave", label: "Empresa" },
                    { key: "circuito_pago", label: "Circuito" },
                    { key: "puesto_titulo", label: "Puesto" },
                    { key: "fecha_ingreso", label: "Fecha Ingreso" },
                    { key: "estatus", label: "Estatus" },
                  ],
                  trabajadores as unknown as Record<string, unknown>[]
                )
              }
              className="px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold inline-flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
              <tr>
                <th className="px-4 py-2.5">No. Emp / QR</th>
                <th className="px-4 py-2.5">Trabajador y CURP</th>
                <th className="px-4 py-2.5">Empresa / Circuito</th>
                <th className="px-4 py-2.5">Puesto / Nivel</th>
                <th className="px-4 py-2.5">Ingreso</th>
                <th className="px-4 py-2.5 text-right">Estatus</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {trabajadores.map((w) => (
                <tr key={w.relacion_id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-mono font-bold text-emerald-800">
                    {w.numero_empleado}
                    {w.clave_interna_qr && (
                      <div className="text-[10px] text-slate-400">{w.clave_interna_qr}</div>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="font-bold text-slate-900">{w.nombre_completo}</div>
                    <div className="text-[10px] font-mono text-slate-500">{w.curp}</div>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="font-bold">{w.empresa_clave}</span>
                    <div className="text-[10px]">
                      <span
                        className={`px-1.5 py-0.5 rounded font-bold ${
                          w.circuito_pago === "IMSS_MERQRY"
                            ? "bg-emerald-100 text-emerald-900"
                            : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        {w.circuito_pago}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-slate-800">{w.puesto_titulo}</div>
                    <div className="text-[10px] text-slate-500">{w.nivel_tabulador}</div>
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{w.fecha_ingreso}</td>
                  <td className="px-4 py-2.5 text-right">
                    <select
                      value={w.estatus}
                      onChange={(e) => void handleChangeEstatus(w, e.target.value)}
                      className="rounded-lg border border-slate-300 px-2 py-1 text-[11px] font-bold bg-white"
                    >
                      <option value="ACTIVO">ACTIVO</option>
                      <option value="INCAPACIDAD">INCAPACIDAD</option>
                      <option value="SUSPENDIDO">SUSPENDIDO</option>
                      <option value="BAJA">BAJA</option>
                    </select>
                  </td>
                </tr>
              ))}
              {trabajadores.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    <UserCheck className="w-6 h-6 mx-auto mb-1 text-slate-400" />
                    No hay trabajadores registrados con los filtros seleccionados.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* Tabulador de Sueldos y Niveles Salariales (en vista Presupuestos) */}
      {innerTab === "tabulador_sueldos" && (
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b flex items-center justify-between">
          <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <BadgeDollarSign className="w-4 h-4 text-emerald-700" />
            Tabulador de Sueldos y Esquemas de Pago (Editable con Auditoría)
          </h3>
        </div>

        {editTab && (
          <form onSubmit={handleSaveTab} className="p-4 bg-emerald-50 border-b border-emerald-300 space-y-3">
            <div className="flex justify-between items-center">
              <strong className="text-xs text-emerald-950">
                Editar Nivel {editTab.nivel_numero} del Tabulador
              </strong>
              <button type="button" onClick={() => setEditTab(null)}>
                <X className="w-4 h-4 text-slate-600" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
              <input
                value={tabNombre}
                onChange={(e) => setTabNombre(e.target.value)}
                placeholder="Nombre nivel"
                className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
              />
              <select
                value={tabTipo}
                onChange={(e) => setTabTipo(e.target.value as TabuladorRow["tipo_pago_default"])}
                className="rounded-lg border border-slate-300 px-2 py-1.5 bg-white"
              >
                <option value="JORNAL">JORNAL</option>
                <option value="DESTAJO">DESTAJO</option>
                <option value="MIXTO">MIXTO</option>
                <option value="FIJO_MENSUAL">FIJO_MENSUAL</option>
              </select>
              <input
                type="number"
                step="0.01"
                value={tabMin}
                onChange={(e) => setTabMin(e.target.value)}
                placeholder="Mín. diario"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
              />
              <input
                type="number"
                step="0.01"
                value={tabMax}
                onChange={(e) => setTabMax(e.target.value)}
                placeholder="Máx. diario"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
              />
            </div>
            <div className="flex items-center justify-between">
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <input
                  type="checkbox"
                  checked={tabBono}
                  onChange={(e) => setTabBono(e.target.checked)}
                />
                Aplica bono de productividad
              </label>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1"
              >
                <Save className="w-3.5 h-3.5" /> Guardar Cambios
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
              <tr>
                <th className="px-4 py-2.5">Nivel</th>
                <th className="px-4 py-2.5">Esquema Base</th>
                <th className="px-4 py-2.5">Salario Mín. Diario</th>
                <th className="px-4 py-2.5">Salario Máx. Diario</th>
                <th className="px-4 py-2.5">Bono Prod.</th>
                <th className="px-4 py-2.5 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tabulador.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-bold text-slate-900">
                    Nivel {t.nivel_numero} — {t.nombre_nivel}
                  </td>
                  <td className="px-4 py-2.5 font-mono">{t.tipo_pago_default}</td>
                  <td className="px-4 py-2.5 font-mono">
                    ${t.salario_minimo_diario.toLocaleString("es-MX", { minimumFractionDigits: 2 })} MXN
                  </td>
                  <td className="px-4 py-2.5 font-mono font-bold text-emerald-800">
                    ${t.salario_maximo_diario.toLocaleString("es-MX", { minimumFractionDigits: 2 })} MXN
                  </td>
                  <td className="px-4 py-2.5">{t.aplica_bono_productividad ? "Sí" : "No"}</td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      onClick={() => openEditTab(t)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold inline-flex items-center gap-1"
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
      )}
        </>
      )}
    </div>
  );
}
