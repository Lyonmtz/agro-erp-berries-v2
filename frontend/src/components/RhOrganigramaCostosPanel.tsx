import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Download, Edit3, Network, Plus, Save, X } from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import { exportObjectsToCsv } from "../utils/exportCsv";

interface OrgNodo {
  id: number;
  codigo: string;
  empresa_clave: string;
  departamento: string;
  puesto_nombre: string;
  nivel_jerarquico: number;
  parent_id: number | null;
  circuito_pago: "IMSS_MERQRY" | "ESPECIAL_CONTABILIDAD";
  plazas_autorizadas: number;
  plazas_ocupadas: number;
  salario_diario_base: number;
  factor_carga_social: number;
  capitulo_costo_nomina: "LABORES_CULTURALES" | "MO_COSECHA" | "PERSONAL_ADMIN";
  notas: string | null;
  costo_semanal_directo_mxn: number;
  costo_mensual_directo_mxn: number;
  costo_anual_directo_mxn: number;
  plazas_acumuladas_rama: number;
  ocupadas_acumuladas_rama: number;
  costo_semanal_rama_mxn: number;
  costo_mensual_rama_mxn: number;
  costo_anual_rama_mxn: number;
}

interface OrgResp {
  resumen: {
    total_nodos: number;
    total_plazas_autorizadas: number;
    total_plazas_ocupadas: number;
    costo_semanal_imss_mxn: number;
    costo_semanal_efectivo_mxn: number;
    costo_semanal_total_mxn: number;
    costo_mensual_total_mxn: number;
    costo_anual_total_mxn: number;
  };
  por_capitulo_nomina: Array<{
    capitulo: string;
    plazas_autorizadas: number;
    costo_semanal_mxn: number;
    costo_mensual_mxn: number;
  }>;
  nodos: OrgNodo[];
}

const NIVEL_TITULOS: Record<number, string> = {
  1: "Nivel 1 · Dirección",
  2: "Nivel 2 · Gerencias y Jefaturas de Área",
  3: "Nivel 3 · Supervisión, Técnicos y Auxiliares Administrativos",
  4: "Nivel 4 · Operativos de Campo, Cosecha y Empaque",
};

const fmtMxn = (n: number) =>
  `$${n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function RhOrganigramaCostosPanel({ session }: { session: AuthSession }) {
  const [data, setData] = useState<OrgResp | null>(null);
  const [editing, setEditing] = useState<OrgNodo | null>(null);
  const [creating, setCreating] = useState(false);

  // Form
  const [codigo, setCodigo] = useState("");
  const [depto, setDepto] = useState("PRODUCCION");
  const [puesto, setPuesto] = useState("");
  const [nivel, setNivel] = useState("3");
  const [parentId, setParentId] = useState("");
  const [circuito, setCircuito] = useState<"IMSS_MERQRY" | "ESPECIAL_CONTABILIDAD">("IMSS_MERQRY");
  const [plAut, setPlAut] = useState("1");
  const [plOc, setPlOc] = useState("0");
  const [salDiario, setSalDiario] = useState("450");
  const [factor, setFactor] = useState("1.31");
  const [capNom, setCapNom] = useState<"LABORES_CULTURALES" | "MO_COSECHA" | "PERSONAL_ADMIN">(
    "LABORES_CULTURALES"
  );
  const [notas, setNotas] = useState("");

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadOrg = useCallback(async () => {
    try {
      const res = await apiRequest<OrgResp>("/api/v1/costos-org/organigrama", {
        token: session.access_token,
      });
      setData(res);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando organigrama con costos.");
    }
  }, [session.access_token]);

  useEffect(() => {
    void loadOrg();
  }, [loadOrg]);

  const byId = useMemo(() => {
    const m = new Map<number, OrgNodo>();
    for (const n of data?.nodos ?? []) m.set(n.id, n);
    return m;
  }, [data]);

  const openNew = () => {
    setEditing(null);
    setCreating(true);
    setCodigo("");
    setDepto("ADMINISTRACION_RH");
    setPuesto("");
    setNivel("3");
    setParentId(data?.nodos[0] ? String(data.nodos[0].id) : "");
    setCircuito("IMSS_MERQRY");
    setPlAut("1");
    setPlOc("0");
    setSalDiario("450");
    setFactor("1.31");
    setCapNom("PERSONAL_ADMIN");
    setNotas("");
    setMsg(null);
    setErr(null);
  };

  const openEdit = (n: OrgNodo) => {
    setCreating(false);
    setEditing(n);
    setCodigo(n.codigo);
    setDepto(n.departamento);
    setPuesto(n.puesto_nombre);
    setNivel(String(n.nivel_jerarquico));
    setParentId(n.parent_id ? String(n.parent_id) : "");
    setCircuito(n.circuito_pago);
    setPlAut(String(n.plazas_autorizadas));
    setPlOc(String(n.plazas_ocupadas));
    setSalDiario(String(n.salario_diario_base));
    setFactor(String(n.factor_carga_social));
    setCapNom(n.capitulo_costo_nomina);
    setNotas(n.notas || "");
    setMsg(null);
    setErr(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      const payload = {
        codigo: codigo.trim().toUpperCase(),
        empresa_clave: "NFA",
        departamento: depto.trim().toUpperCase(),
        puesto_nombre: puesto.trim(),
        nivel_jerarquico: Number(nivel),
        parent_id: parentId ? Number(parentId) : null,
        circuito_pago: circuito,
        plazas_autorizadas: Number(plAut),
        plazas_ocupadas: Number(plOc),
        salario_diario_base: Number(salDiario),
        factor_carga_social: Number(factor),
        capitulo_costo_nomina: capNom,
        notas: notas.trim() || null,
      };
      if (editing) {
        await apiRequest(`/api/v1/costos-org/organigrama/nodo/${editing.id}`, {
          method: "PUT",
          token: session.access_token,
          body: payload,
        });
        setMsg(`Nodo "${puesto}" actualizado y costos de rama recalculados.`);
      } else {
        await apiRequest("/api/v1/costos-org/organigrama/nodo", {
          method: "POST",
          token: session.access_token,
          body: payload,
        });
        setMsg(`Nuevo nodo "${puesto}" agregado al organigrama con costos.`);
      }
      setEditing(null);
      setCreating(false);
      await loadOrg();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error guardando nodo de organigrama.");
    }
  };

  const niveles = [1, 2, 3, 4];

  return (
    <div className="space-y-4">
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {msg}
        </div>
      )}
      {err && <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">{err}</div>}

      {/* KPIs del Organigrama con Costos Reales (1.31 IMSS vs 1.07 Efectivo) */}
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div className="bg-white rounded-xl p-3 border border-slate-200">
            <div className="text-[10px] font-bold text-slate-500 uppercase">Plazas Organigrama</div>
            <div className="text-xl font-black text-slate-900">
              {data.resumen.total_plazas_ocupadas} / {data.resumen.total_plazas_autorizadas}
            </div>
            <div className="text-[10px] text-slate-500">Ocupadas / Autorizadas</div>
          </div>
          <div className="bg-white rounded-xl p-3 border border-emerald-200">
            <div className="text-[10px] font-bold text-emerald-700 uppercase">Semanal IMSS (×1.31)</div>
            <div className="text-lg font-black text-emerald-900 font-mono">
              {fmtMxn(data.resumen.costo_semanal_imss_mxn)}
            </div>
          </div>
          <div className="bg-white rounded-xl p-3 border border-amber-200">
            <div className="text-[10px] font-bold text-amber-700 uppercase">Semanal Efectivo (×1.07)</div>
            <div className="text-lg font-black text-amber-900 font-mono">
              {fmtMxn(data.resumen.costo_semanal_efectivo_mxn)}
            </div>
          </div>
          <div className="bg-emerald-900 text-white rounded-xl p-3">
            <div className="text-[10px] font-bold text-emerald-200 uppercase">Costo Mensual Total</div>
            <div className="text-lg font-black font-mono">{fmtMxn(data.resumen.costo_mensual_total_mxn)}</div>
          </div>
          <div className="bg-slate-900 text-white rounded-xl p-3">
            <div className="text-[10px] font-bold text-slate-300 uppercase">Proyección Anual (365d)</div>
            <div className="text-lg font-black font-mono">{fmtMxn(data.resumen.costo_anual_total_mxn)}</div>
          </div>
        </div>
      )}

      {/* Cruce por Capítulo de Costo (17 Capítulos) */}
      {data && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5 text-sm">
              <Network className="w-4 h-4 text-emerald-700" />
              Organigrama Jerárquico y Costo por Capítulo de Nómina (Factores Reales: 1.31 IMSS / 1.07 Efectivo)
            </h4>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={openNew}
                className="px-3 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white font-bold inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Nuevo Nodo
              </button>
              <button
                type="button"
                onClick={() =>
                  exportObjectsToCsv(
                    "Organigrama_Costos_NFA.csv",
                    [
                      { key: "nivel_jerarquico", label: "Nivel" },
                      { key: "codigo", label: "Código" },
                      { key: "departamento", label: "Departamento" },
                      { key: "puesto_nombre", label: "Puesto" },
                      { key: "circuito_pago", label: "Circuito" },
                      { key: "plazas_autorizadas", label: "Plazas Aut." },
                      { key: "salario_diario_base", label: "Salario Diario" },
                      { key: "factor_carga_social", label: "Factor" },
                      { key: "costo_semanal_directo_mxn", label: "Costo Semanal Directo" },
                      { key: "costo_mensual_directo_mxn", label: "Costo Mensual Directo" },
                      { key: "costo_mensual_rama_mxn", label: "Costo Mensual Rama" },
                      { key: "capitulo_costo_nomina", label: "Capítulo Costo" },
                    ],
                    data.nodos as unknown as Record<string, unknown>[]
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {data.por_capitulo_nomina.map((c) => (
              <div key={c.capitulo} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[10px] font-black uppercase text-emerald-800">{c.capitulo}</div>
                <div className="font-bold text-slate-900">
                  {c.plazas_autorizadas} plazas · Semanal: <span className="font-mono">{fmtMxn(c.costo_semanal_mxn)}</span>
                </div>
                <div className="text-[11px] text-slate-600 font-mono">
                  Mensual: {fmtMxn(c.costo_mensual_mxn)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Formulario Crear / Editar Nodo */}
      {(creating || editing) && (
        <form
          onSubmit={handleSave}
          className="bg-emerald-50/70 rounded-2xl border-2 border-emerald-500 p-4 space-y-3 text-xs"
        >
          <div className="flex justify-between items-center">
            <strong className="text-emerald-950 text-sm">
              {editing ? `Editar Nodo: ${editing.puesto_nombre}` : "Agregar Nuevo Puesto / Nodo al Organigrama"}
            </strong>
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setCreating(false);
              }}
            >
              <X className="w-4 h-4 text-slate-600" />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <input
              value={codigo}
              onChange={(e) => setCodigo(e.target.value.toUpperCase())}
              placeholder="Código (ej. SUP-FRESA)"
              required
              disabled={Boolean(editing)}
              className="rounded-lg border px-2.5 py-1.5 bg-white font-mono"
            />
            <input
              value={puesto}
              onChange={(e) => setPuesto(e.target.value)}
              placeholder="Nombre del puesto / cuadrilla"
              required
              className="col-span-2 rounded-lg border px-2.5 py-1.5 bg-white font-bold"
            />
            <input
              value={depto}
              onChange={(e) => setDepto(e.target.value.toUpperCase())}
              placeholder="Departamento"
              required
              className="rounded-lg border px-2.5 py-1.5 bg-white"
            />
            <select
              value={nivel}
              onChange={(e) => setNivel(e.target.value)}
              className="rounded-lg border px-2.5 py-1.5 bg-white"
            >
              <option value="1">Nivel 1 · Dirección</option>
              <option value="2">Nivel 2 · Gerencia / Jefatura</option>
              <option value="3">Nivel 3 · Supervisión / Técnico</option>
              <option value="4">Nivel 4 · Operativo</option>
            </select>
            <select
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="rounded-lg border px-2.5 py-1.5 bg-white"
            >
              <option value="">Sin jefe directo (Raíz)</option>
              {(data?.nodos ?? []).map((n) => (
                <option key={n.id} value={n.id}>
                  Reporta a: {n.puesto_nombre}
                </option>
              ))}
            </select>
            <select
              value={circuito}
              onChange={(e) => {
                const v = e.target.value as typeof circuito;
                setCircuito(v);
                setFactor(v === "IMSS_MERQRY" ? "1.31" : "1.07");
              }}
              className="rounded-lg border px-2.5 py-1.5 bg-white font-bold"
            >
              <option value="IMSS_MERQRY">IMSS / Merqry (×1.31)</option>
              <option value="ESPECIAL_CONTABILIDAD">Efectivo / Especial (×1.07)</option>
            </select>
            <select
              value={capNom}
              onChange={(e) => setCapNom(e.target.value as typeof capNom)}
              className="rounded-lg border px-2.5 py-1.5 bg-white"
            >
              <option value="LABORES_CULTURALES">Cap. 10 Labores Culturales</option>
              <option value="MO_COSECHA">Cap. 9 M.O. Cosecha</option>
              <option value="PERSONAL_ADMIN">Cap. 11 Personal Admin</option>
            </select>
            <input
              type="number"
              value={plAut}
              onChange={(e) => setPlAut(e.target.value)}
              placeholder="Plazas autorizadas"
              required
              className="rounded-lg border px-2.5 py-1.5 bg-white"
            />
            <input
              type="number"
              value={plOc}
              onChange={(e) => setPlOc(e.target.value)}
              placeholder="Plazas ocupadas"
              required
              className="rounded-lg border px-2.5 py-1.5 bg-white"
            />
            <input
              type="number"
              step="0.01"
              value={salDiario}
              onChange={(e) => setSalDiario(e.target.value)}
              placeholder="Salario diario MXN"
              required
              className="rounded-lg border px-2.5 py-1.5 bg-white font-mono"
            />
            <input
              type="number"
              step="0.01"
              value={factor}
              onChange={(e) => setFactor(e.target.value)}
              placeholder="Factor (1.31 / 1.07)"
              required
              className="rounded-lg border px-2.5 py-1.5 bg-white font-mono"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold inline-flex items-center gap-1"
            >
              <Save className="w-3.5 h-3.5" /> Guardar Nodo
            </button>
          </div>
        </form>
      )}

      {/* Árbol visual por Niveles Jerárquicos */}
      {data &&
        niveles.map((niv) => {
          const items = data.nodos.filter((n) => n.nivel_jerarquico === niv);
          if (items.length === 0) return null;
          return (
            <div key={niv} className="space-y-2">
              <div className="text-[11px] font-black uppercase tracking-wider text-emerald-900 px-1">
                {NIVEL_TITULOS[niv] || `Nivel ${niv}`}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                {items.map((n) => {
                  const parent = n.parent_id ? byId.get(n.parent_id) : null;
                  return (
                    <div
                      key={n.id}
                      className={`rounded-2xl border p-3.5 space-y-2 shadow-xs ${
                        niv === 1
                          ? "bg-emerald-900 text-white border-emerald-950 md:col-span-2 lg:col-span-3"
                          : "bg-white border-slate-200"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                n.circuito_pago === "IMSS_MERQRY"
                                  ? "bg-emerald-100 text-emerald-900"
                                  : "bg-amber-100 text-amber-950"
                              }`}
                            >
                              {n.circuito_pago === "IMSS_MERQRY" ? `IMSS ×${n.factor_carga_social}` : `EFECTIVO ×${n.factor_carga_social}`}
                            </span>
                            <span className={`text-[10px] font-mono ${niv === 1 ? "text-emerald-200" : "text-slate-500"}`}>
                              {n.departamento}
                            </span>
                          </div>
                          <h5 className={`font-black text-sm mt-1 ${niv === 1 ? "text-white" : "text-slate-900"}`}>
                            {n.puesto_nombre}
                          </h5>
                          {parent && (
                            <div className="text-[10px] text-slate-500">
                              ↳ Reporta a: <strong>{parent.puesto_nombre}</strong>
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => openEdit(n)}
                          className={`p-1.5 rounded-lg ${
                            niv === 1
                              ? "bg-emerald-800 hover:bg-emerald-700 text-white"
                              : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                          }`}
                          title="Editar plazas, salario o jerarquía"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div
                        className={`grid grid-cols-2 gap-2 p-2 rounded-xl text-[11px] ${
                          niv === 1 ? "bg-white/10" : "bg-slate-50 border border-slate-100"
                        }`}
                      >
                        <div>
                          <span className="opacity-70 block text-[10px]">Plazas (Oc./Aut.)</span>
                          <strong>
                            {n.plazas_ocupadas} / {n.plazas_autorizadas}
                          </strong>{" "}
                          <span className="font-mono text-[10px]">(${n.salario_diario_base}/d)</span>
                        </div>
                        <div>
                          <span className="opacity-70 block text-[10px]">Costo Directo Mes</span>
                          <strong className="font-mono">{fmtMxn(n.costo_mensual_directo_mxn)}</strong>
                        </div>
                        <div>
                          <span className="opacity-70 block text-[10px]">Total Rama (Plazas)</span>
                          <strong>{n.plazas_acumuladas_rama} personas</strong>
                        </div>
                        <div>
                          <span className="opacity-70 block text-[10px]">Costo Total Rama / Mes</span>
                          <strong className={`font-mono ${niv === 1 ? "text-emerald-300" : "text-emerald-800"}`}>
                            {fmtMxn(n.costo_mensual_rama_mxn)}
                          </strong>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
    </div>
  );
}
