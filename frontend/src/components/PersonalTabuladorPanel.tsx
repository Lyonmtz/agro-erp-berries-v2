import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BadgeDollarSign,
  BookOpen,
  CheckCircle2,
  Download,
  Edit3,
  FileText,
  FolderOpen,
  GraduationCap,
  HeartPulse,
  History,
  PhoneCall,
  RefreshCw,
  Save,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import { exportObjectsToCsv } from "../utils/exportCsv";
import { AumentosFiniquitoExpedientePanel } from "./AumentosFiniquitoExpedientePanel";
import { CicloVidaPersonalPanel } from "./CicloVidaPersonalPanel";
import { IndustriaMultiEmpresaPanel, type EmpresaTropicalizada } from "./IndustriaMultiEmpresaPanel";
import { DOC_LABELS, DOC_TYPES, RhFicha360Panel, type Ficha360Data } from "./RhFicha360Panel";
import { RhOrganigramaCostosPanel } from "./RhOrganigramaCostosPanel";
import { RhPresupuestoFiniquitoPanel } from "./RhPresupuestoFiniquitoPanel";
import { TarifasDestajoPanel } from "./TarifasDestajoPanel";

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

type PersonSubTab =
  | "resumen"
  | "documentos"
  | "reclutamiento"
  | "induccion_cap"
  | "movimientos_actas"
  | "baja_finiquito";

type EnterpriseSubTab =
  | "presupuesto_finiquito"
  | "organigrama_costos"
  | "tarifas_destajo"
  | "tabulador_sueldos"
  | "aumentos"
  | "industrias";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "??";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function PersonalTabuladorPanel({
  session,
  scope = "personal_1a1",
}: {
  session: AuthSession;
  scope?: "personal_1a1" | "presupuestos_empresa";
}) {
  // Modo 1-a-1: "directorio" | "expediente" | "alta_directa"
  const [personalView, setPersonalView] = useState<"directorio" | "expediente" | "alta_directa">("directorio");
  const [personTab, setPersonTab] = useState<PersonSubTab>("resumen");
  const [selectedRelId, setSelectedRelId] = useState<string>("");
  const [selectedFicha, setSelectedFicha] = useState<Ficha360Data | null>(null);

  // Modo Presupuestos / Empresa
  const [enterpriseTab, setEnterpriseTab] = useState<EnterpriseSubTab>("presupuesto_finiquito");

  const [empresas, setEmpresas] = useState<EmpresaTropicalizada[]>([]);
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
  const [debouncedQ, setDebouncedQ] = useState("");
  const [pendingBaja, setPendingBaja] = useState<TrabajadorRow | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(searchQ.trim()), 280);
    return () => clearTimeout(t);
  }, [searchQ]);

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
      if (debouncedQ) qs.set("q", debouncedQ);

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
      const list = pRes.items ?? [];
      setTrabajadores(list);
      if (pRes.resumen) setResumen(pRes.resumen);
      setTabulador(tRes.items ?? []);
      setEmpresas(eRes.items ?? []);
      if (!selectedRelId && list.length > 0) {
        setSelectedRelId(list[0].relacion_id);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando plantilla y tabulador.");
    }
  }, [session.access_token, filtroEmp, filtroCircuito, filtroEstatus, debouncedQ, selectedRelId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Cargar resumen 360° de la persona seleccionada para el semáforo de completitud en el encabezado maestro
  useEffect(() => {
    if (scope !== "personal_1a1" || !selectedRelId) return;
    let active = true;
    apiRequest<Ficha360Data>(`/api/v1/rh/integral/ficha-360/${selectedRelId}`, {
      token: session.access_token,
    })
      .then((res) => {
        if (active) setSelectedFicha(res);
      })
      .catch(() => {
        // ignore
      });
    return () => {
      active = false;
    };
  }, [scope, selectedRelId, session.access_token]);

  const selectedWorker = useMemo(
    () => trabajadores.find((w) => w.relacion_id === selectedRelId) || null,
    [trabajadores, selectedRelId]
  );

  const completeness = useMemo(() => {
    if (!selectedFicha || selectedFicha.persona.relacion_id !== selectedRelId) return null;
    const uploadedTypes = new Set(
      selectedFicha.documentos.filter((d) => Boolean(d.nombre_archivo)).map((d) => d.tipo_documento)
    );
    const missingDocs = DOC_TYPES.filter((t) => !uploadedTypes.has(t));
    const hasEmergency = Boolean(selectedFicha.persona.contacto_emergencia_telefono);
    return {
      docsDone: DOC_TYPES.length - missingDocs.length,
      docsTotal: DOC_TYPES.length,
      missingDocs,
      hasEmergency,
      capsCount: selectedFicha.capacitaciones.length,
      examsCount: selectedFicha.examenes_resultados.length,
      entrevistasCount: selectedFicha.entrevistas.length,
      actasCount: selectedFicha.incidencias_actas.length,
    };
  }, [selectedFicha, selectedRelId]);

  const handleOpenExpediente = (relId: string, tab: PersonSubTab = "resumen") => {
    setSelectedRelId(relId);
    setPersonTab(tab);
    setPersonalView("expediente");
  };

  const handleChangeEstatus = async (row: TrabajadorRow, nuevoEstatus: string, confirmed = false) => {
    if (nuevoEstatus === "BAJA" && !confirmed) {
      setPendingBaja(row);
      return;
    }
    setPendingBaja(null);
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

  // =========================================================================
  // VISTA 1: PRESUPUESTOS Y PROYECCIONES (NIVEL EMPRESA)
  // =========================================================================
  if (scope === "presupuestos_empresa") {
    return (
      <div className="space-y-5">
        {msg && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" /> {msg}
          </div>
        )}
        {err && <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">{err}</div>}

        <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1.5 rounded-xl border border-slate-200 text-xs font-bold">
          {(
            [
              { id: "presupuesto_finiquito", label: "Plantilla Autorizada, CONASAMI y Proyector Finiquitos (Individual y Lote)" },
              { id: "organigrama_costos", label: "Organigrama con Costos (IMSS ×1.31 / Efectivo ×1.07)" },
              { id: "tarifas_destajo", label: "Tarifas de Destajo por Caja (Ciclo / Semanas y Simulador)" },
              { id: "tabulador_sueldos", label: "Tabulador de Sueldos (10 niveles)" },
              { id: "aumentos", label: "Políticas y Cálculo de Aumentos" },
              { id: "industrias", label: "Multi-Empresa e Industrias" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setEnterpriseTab(t.id)}
              className={`px-3 py-1.5 rounded-lg transition ${
                enterpriseTab === t.id ? "bg-white text-emerald-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {enterpriseTab === "presupuesto_finiquito" && (
          <RhPresupuestoFiniquitoPanel session={session} trabajadores={trabajadores} />
        )}
        {enterpriseTab === "organigrama_costos" && (
          <RhOrganigramaCostosPanel session={session} />
        )}
        {enterpriseTab === "tarifas_destajo" && (
          <TarifasDestajoPanel session={session} />
        )}
        {enterpriseTab === "industrias" && (
          <IndustriaMultiEmpresaPanel session={session} onCompaniesChanged={loadAll} />
        )}
        {enterpriseTab === "aumentos" && (
          <AumentosFiniquitoExpedientePanel session={session} trabajadores={trabajadores} mode="aumentos" />
        )}
        {enterpriseTab === "tabulador_sueldos" && (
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
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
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
      </div>
    );
  }

  // =========================================================================
  // VISTA 2: ADMINISTRACIÓN DE PERSONAL (1 A 1 — CENTRADO EN LA PERSONA)
  // =========================================================================
  return (
    <div className="space-y-4">
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {msg}
        </div>
      )}
      {err && <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">{err}</div>}

      {/* KPIs rápidos clicables + Confirmación de Baja accidental */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setFiltroCircuito("");
            setFiltroEstatus(filtroEstatus === "ACTIVO" ? "" : "ACTIVO");
          }}
          className={`text-left bg-white rounded-xl p-3 border shadow-xs transition ${
            filtroEstatus === "ACTIVO" && !filtroCircuito
              ? "border-emerald-500 ring-2 ring-emerald-400 bg-emerald-50/40"
              : "border-slate-200 hover:border-emerald-300"
          }`}
        >
          <div className="text-[11px] font-bold text-slate-500">Trabajadores Activos</div>
          <div className="text-2xl font-black text-emerald-950">{resumen.total_activos}</div>
          <div className="text-[10px] text-slate-400">Clic para ver todos los activos</div>
        </button>
        <button
          type="button"
          onClick={() => {
            setFiltroEstatus("ACTIVO");
            setFiltroCircuito(filtroCircuito === "IMSS_MERQRY" ? "" : "IMSS_MERQRY");
          }}
          className={`text-left bg-white rounded-xl p-3 border shadow-xs transition ${
            filtroCircuito === "IMSS_MERQRY"
              ? "border-emerald-500 ring-2 ring-emerald-400 bg-emerald-50/40"
              : "border-slate-200 hover:border-emerald-300"
          }`}
        >
          <div className="text-[11px] font-bold text-emerald-700">Nómina IMSS (Merqry)</div>
          <div className="text-2xl font-black text-slate-900">{resumen.activos_imss_merqry}</div>
          <div className="text-[10px] text-slate-400">Solo nómina formal IMSS</div>
        </button>
        <button
          type="button"
          onClick={() => {
            setFiltroEstatus("ACTIVO");
            setFiltroCircuito(
              filtroCircuito === "ESPECIAL_CONTABILIDAD" ? "" : "ESPECIAL_CONTABILIDAD"
            );
          }}
          className={`text-left bg-white rounded-xl p-3 border shadow-xs transition ${
            filtroCircuito === "ESPECIAL_CONTABILIDAD"
              ? "border-amber-500 ring-2 ring-amber-400 bg-amber-50/40"
              : "border-slate-200 hover:border-amber-300"
          }`}
        >
          <div className="text-[11px] font-bold text-amber-700">Efectivo Especial (Contabilidad)</div>
          <div className="text-2xl font-black text-slate-900">{resumen.activos_especial_contabilidad}</div>
          <div className="text-[10px] text-slate-400">Separado de IMSS</div>
        </button>
        <button
          type="button"
          onClick={() => {
            setFiltroCircuito("");
            setFiltroEstatus(filtroEstatus === "BAJA" ? "" : "BAJA");
          }}
          className={`text-left bg-white rounded-xl p-3 border shadow-xs transition ${
            filtroEstatus === "BAJA"
              ? "border-rose-500 ring-2 ring-rose-400 bg-rose-50/40"
              : "border-slate-200 hover:border-rose-300"
          }`}
        >
          <div className="text-[11px] font-bold text-rose-700">Bajas Registradas</div>
          <div className="text-2xl font-black text-slate-900">{resumen.bajas_total}</div>
          <div className="text-[10px] text-slate-400">Histórico de salidas</div>
        </button>
      </div>

      {pendingBaja && (
        <div className="p-3.5 rounded-xl bg-rose-50 border-2 border-rose-400 text-rose-950 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold">
            <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
            <span>
              ¿Seguro que deseas marcar como <strong>BAJA</strong> a{" "}
              <strong>{pendingBaja.nombre_completo}</strong>? Si necesitas calcular finiquito, usa{" "}
              <em>Ver Expediente → Baja Formal y Finiquito</em>.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleChangeEstatus(pendingBaja, "BAJA", true)}
              className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-extrabold"
            >
              Sí, confirmar Baja
            </button>
            <button
              type="button"
              onClick={() => {
                const id = pendingBaja.relacion_id;
                setPendingBaja(null);
                handleOpenExpediente(id, "baja_finiquito");
              }}
              className="px-3 py-1.5 rounded-lg bg-white border border-rose-300 text-rose-900 font-bold hover:bg-rose-100"
            >
              Ir a Baja y Finiquito
            </button>
            <button
              type="button"
              onClick={() => setPendingBaja(null)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* MODO A: DIRECTORIO PARA SELECCIONAR Y MARCAR A LA PERSONA */}
      {personalView === "directorio" && (
        <div className="space-y-3">
          {/* Barra de Persona Marcada actualmente */}
          {selectedWorker && (
            <div className="bg-emerald-900 text-white rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-emerald-700 border border-emerald-400 flex items-center justify-center font-black text-base">
                  {getInitials(selectedWorker.nombre_completo)}
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-emerald-200 font-bold">
                    Persona Seleccionada
                  </div>
                  <div className="text-base font-black leading-tight">{selectedWorker.nombre_completo}</div>
                  <div className="text-[11px] text-emerald-100 font-mono">
                    {selectedWorker.numero_empleado} · {selectedWorker.curp} · {selectedWorker.empresa_clave} (
                    {selectedWorker.circuito_pago === "IMSS_MERQRY" ? "IMSS" : "EFECTIVO"}) ·{" "}
                    {selectedWorker.puesto_titulo}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenExpediente(selectedWorker.relacion_id, "resumen")}
                  className="px-4 py-2 rounded-xl bg-white hover:bg-emerald-50 text-emerald-950 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs"
                >
                  <FolderOpen className="w-4 h-4" /> Abrir Expediente Completo 1 a 1
                </button>
                <button
                  type="button"
                  onClick={() => setPersonalView("alta_directa")}
                  className="px-3 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-700 border border-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <UserPlus className="w-4 h-4" /> + Alta Directa
                </button>
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-700" />
                Directorio de Personal ({trabajadores.length}) — Haz clic en una persona para seleccionarla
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
                  <option value="">Todos los tipos de nómina</option>
                  <option value="IMSS_MERQRY">Nómina IMSS (Merqry)</option>
                  <option value="ESPECIAL_CONTABILIDAD">Efectivo Especial (Contabilidad)</option>
                </select>
                <select
                  value={filtroEstatus}
                  onChange={(e) => setFiltroEstatus(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1 bg-white"
                >
                  <option value="">Todos los estatus</option>
                  <option value="ACTIVO">Activo</option>
                  <option value="INCAPACIDAD">Incapacidad</option>
                  <option value="SUSPENDIDO">Suspendido</option>
                  <option value="BAJA">Baja</option>
                </select>
                <input
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Nombre, CURP o # emp..."
                  className="rounded-lg border border-slate-300 px-2.5 py-1 w-44"
                />
                {(filtroEmp || filtroCircuito || filtroEstatus || searchQ) && (
                  <button
                    type="button"
                    onClick={() => {
                      setFiltroEmp("");
                      setFiltroCircuito("");
                      setFiltroEstatus("");
                      setSearchQ("");
                    }}
                    className="px-2 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold"
                  >
                    Limpiar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPersonalView("alta_directa")}
                  className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-1"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Alta
                </button>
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
                    <th className="px-3 py-2.5 w-10 text-center">Sel.</th>
                    <th className="px-3 py-2.5">No. Emp / QR</th>
                    <th className="px-3 py-2.5">Trabajador y CURP</th>
                    <th className="px-3 py-2.5">Empresa / Circuito</th>
                    <th className="px-3 py-2.5">Puesto / Nivel</th>
                    <th className="px-3 py-2.5">Ingreso</th>
                    <th className="px-3 py-2.5">Estatus</th>
                    <th className="px-3 py-2.5 text-right">Expediente 1 a 1</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {trabajadores.map((w) => {
                    const isSelected = w.relacion_id === selectedRelId;
                    return (
                      <tr
                        key={w.relacion_id}
                        onClick={() => setSelectedRelId(w.relacion_id)}
                        className={`cursor-pointer transition ${
                          isSelected ? "bg-emerald-50/90 ring-1 ring-inset ring-emerald-400" : "hover:bg-slate-50"
                        }`}
                      >
                        <td className="px-3 py-2.5 text-center">
                          <input
                            type="radio"
                            name="selectedWorker"
                            checked={isSelected}
                            onChange={() => setSelectedRelId(w.relacion_id)}
                            className="accent-emerald-700 w-4 h-4 cursor-pointer"
                          />
                        </td>
                        <td className="px-3 py-2.5 font-mono font-bold text-emerald-800">
                          {w.numero_empleado}
                          {w.clave_interna_qr && (
                            <div className="text-[10px] text-slate-400">{w.clave_interna_qr}</div>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
                            <span>{w.nombre_completo}</span>
                            {isSelected && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-700 text-white text-[9px] font-black">
                                MARCADA
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500">{w.curp}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="font-bold">{w.empresa_clave}</span>
                          <div className="text-[10px]">
                            <span
                              className={`px-1.5 py-0.5 rounded font-bold ${
                                w.circuito_pago === "IMSS_MERQRY"
                                  ? "bg-emerald-100 text-emerald-900"
                                  : "bg-amber-100 text-amber-900"
                              }`}
                            >
                              {w.circuito_pago === "IMSS_MERQRY" ? "IMSS / Merqry" : "Especial / Efectivo"}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-slate-800">{w.puesto_titulo}</div>
                          <div className="text-[10px] text-slate-500">{w.nivel_tabulador}</div>
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">{w.fecha_ingreso}</td>
                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          <select
                            value={w.estatus}
                            onChange={(e) => void handleChangeEstatus(w, e.target.value)}
                            className="rounded-lg border border-slate-300 px-2 py-1 text-[11px] font-bold bg-white"
                          >
                            <option value="ACTIVO">Activo</option>
                            <option value="INCAPACIDAD">Incapacidad</option>
                            <option value="SUSPENDIDO">Suspendido</option>
                            <option value="BAJA">Baja</option>
                          </select>
                        </td>
                        <td className="px-3 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => handleOpenExpediente(w.relacion_id, "resumen")}
                            className="px-3 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white font-bold inline-flex items-center gap-1"
                          >
                            <FolderOpen className="w-3.5 h-3.5" /> Ver Expediente
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {trabajadores.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        <UserCheck className="w-6 h-6 mx-auto mb-1 text-slate-400" />
                        No hay trabajadores registrados con los filtros seleccionados.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODO B: ALTA DIRECTA DE PERSONAL */}
      {personalView === "alta_directa" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between bg-white rounded-xl border border-slate-200 px-4 py-2.5">
            <span className="text-xs font-extrabold text-slate-900">Alta Directa e Inducción de Nuevo Personal</span>
            <button
              type="button"
              onClick={() => setPersonalView("directorio")}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Volver al Directorio
            </button>
          </div>
          <CicloVidaPersonalPanel
            session={session}
            trabajadores={trabajadores}
            empresas={empresas}
            mode="alta_induccion"
            selectedRelId={selectedRelId}
            onRefreshPlantilla={loadAll}
          />
        </div>
      )}

      {/* MODO C: EXPEDIENTE COMPLETO 1 A 1 DE LA PERSONA SELECCIONADA */}
      {personalView === "expediente" && selectedWorker && (
        <div className="space-y-4">
          {/* TARJETA MAESTRA PERSISTENTE DE LA PERSONA (SIEMPRE VISIBLE) */}
          <div className="bg-white rounded-2xl border-2 border-emerald-600 shadow-sm overflow-hidden">
            <div className="bg-emerald-900 text-white px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-emerald-700 border border-emerald-400 flex items-center justify-center font-black text-lg shrink-0">
                  {getInitials(selectedWorker.nombre_completo)}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base sm:text-lg font-black tracking-tight">
                      {selectedWorker.nombre_completo}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                        selectedWorker.estatus === "ACTIVO"
                          ? "bg-emerald-400 text-emerald-950"
                          : "bg-rose-400 text-rose-950"
                      }`}
                    >
                      {selectedWorker.estatus}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                        selectedWorker.circuito_pago === "IMSS_MERQRY"
                          ? "bg-white text-emerald-950"
                          : "bg-amber-300 text-amber-950"
                      }`}
                    >
                      {selectedWorker.circuito_pago === "IMSS_MERQRY" ? "IMSS / MERQRY" : "EFECTIVO / ESPECIAL"}
                    </span>
                  </div>
                  <div className="text-xs text-emerald-100 font-mono mt-0.5">
                    #{selectedWorker.numero_empleado} · CURP: {selectedWorker.curp} · {selectedWorker.empresa_clave} ·{" "}
                    {selectedWorker.puesto_titulo} · Ingreso: {selectedWorker.fecha_ingreso}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedRelId}
                  onChange={(e) => setSelectedRelId(e.target.value)}
                  className="rounded-lg border border-emerald-400 bg-emerald-950 text-white px-2.5 py-1.5 text-xs font-bold max-w-[230px]"
                  title="Cambiar rápidamente de persona"
                >
                  {trabajadores.map((t) => (
                    <option key={t.relacion_id} value={t.relacion_id}>
                      {t.numero_empleado} · {t.nombre_completo}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setPersonalView("directorio")}
                  className="px-3 py-1.5 rounded-lg bg-white hover:bg-emerald-50 text-emerald-950 text-xs font-extrabold inline-flex items-center gap-1"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Directorio
                </button>
              </div>
            </div>

            {/* SEMÁFORO DE COMPLETITUD (QUÉ TIENE Y QUÉ LE FALTA) */}
            {completeness && (
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2.5 py-1 rounded-lg font-bold inline-flex items-center gap-1 ${
                      completeness.missingDocs.length === 0
                        ? "bg-emerald-100 text-emerald-900"
                        : "bg-amber-100 text-amber-950"
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Docs: {completeness.docsDone}/{completeness.docsTotal}
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-lg font-bold inline-flex items-center gap-1 ${
                      completeness.hasEmergency ? "bg-emerald-100 text-emerald-900" : "bg-rose-100 text-rose-900"
                    }`}
                  >
                    <PhoneCall className="w-3.5 h-3.5" />
                    {completeness.hasEmergency ? "Emergencia: ✓" : "Falta Tel. Emergencia"}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-indigo-100 text-indigo-900 font-bold">
                    Cursos: {completeness.capsCount}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-slate-200 text-slate-800 font-bold">
                    Exámenes: {completeness.examsCount} · Entrevistas: {completeness.entrevistasCount}
                  </span>
                </div>

                {completeness.missingDocs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPersonTab("documentos")}
                    className="text-[11px] font-bold text-amber-900 hover:underline inline-flex items-center gap-1"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                    Faltan:{" "}
                    {completeness.missingDocs
                      .slice(0, 3)
                      .map((d) => DOC_LABELS[d] || d)
                      .join(", ")}
                    {completeness.missingDocs.length > 3 ? ` (+${completeness.missingDocs.length - 3} más)` : ""}
                  </button>
                )}
              </div>
            )}

            {/* BOTONES DE NAVEGACIÓN EXCLUSIVOS DE ESTA PERSONA */}
            <div className="p-2.5 bg-white flex flex-wrap gap-1.5 text-xs font-bold">
              {(
                [
                  { id: "resumen", label: "Resumen, Salud y Multicultivo", icon: HeartPulse },
                  { id: "documentos", label: "Documentos Digitales", icon: FileText },
                  { id: "reclutamiento", label: "Reclutamiento, Exámenes y Entrevista", icon: BookOpen },
                  { id: "induccion_cap", label: "Inducción y Capacitación", icon: GraduationCap },
                  { id: "movimientos_actas", label: "Movimientos, Incidencias y Actas", icon: History },
                  { id: "baja_finiquito", label: "Baja Formal y Finiquito", icon: UserMinus },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setPersonTab(t.id)}
                    className={`px-3 py-2 rounded-xl inline-flex items-center gap-1.5 transition ${
                      personTab === t.id
                        ? "bg-emerald-800 text-white shadow-xs"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* CONTENIDO DE LA SUB-SECCIÓN DE ESTA PERSONA */}
          {personTab === "resumen" && (
            <RhFicha360Panel
              session={session}
              trabajadores={trabajadores}
              selectedRelId={selectedRelId}
              section="resumen"
              hidePersonSelector
              onDataLoaded={setSelectedFicha}
            />
          )}

          {personTab === "documentos" && (
            <RhFicha360Panel
              session={session}
              trabajadores={trabajadores}
              selectedRelId={selectedRelId}
              section="documentos"
              hidePersonSelector
              onDataLoaded={setSelectedFicha}
            />
          )}

          {personTab === "reclutamiento" && (
            <RhFicha360Panel
              session={session}
              trabajadores={trabajadores}
              selectedRelId={selectedRelId}
              section="reclutamiento"
              hidePersonSelector
              onDataLoaded={setSelectedFicha}
            />
          )}

          {personTab === "induccion_cap" && (
            <div className="space-y-4">
              <RhFicha360Panel
                session={session}
                trabajadores={trabajadores}
                selectedRelId={selectedRelId}
                section="capacitacion"
                hidePersonSelector
                onDataLoaded={setSelectedFicha}
              />
              <CicloVidaPersonalPanel
                session={session}
                trabajadores={trabajadores}
                empresas={empresas}
                mode="alta_induccion"
                selectedRelId={selectedRelId}
                onRefreshPlantilla={loadAll}
              />
            </div>
          )}

          {personTab === "movimientos_actas" && (
            <div className="space-y-4">
              <CicloVidaPersonalPanel
                session={session}
                trabajadores={trabajadores}
                mode="movimientos"
                selectedRelId={selectedRelId}
                onRefreshPlantilla={loadAll}
              />
              <CicloVidaPersonalPanel
                session={session}
                trabajadores={trabajadores}
                mode="incidencias"
                selectedRelId={selectedRelId}
                onRefreshPlantilla={loadAll}
              />
            </div>
          )}

          {personTab === "baja_finiquito" && (
            <div className="space-y-4">
              <CicloVidaPersonalPanel
                session={session}
                trabajadores={trabajadores}
                mode="baja_formal"
                selectedRelId={selectedRelId}
                onRefreshPlantilla={loadAll}
              />
              <AumentosFiniquitoExpedientePanel
                session={session}
                trabajadores={trabajadores}
                mode="finiquito"
                selectedRelId={selectedRelId}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
