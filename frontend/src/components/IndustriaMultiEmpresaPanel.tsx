import React, { useCallback, useEffect, useState } from "react";
import { Building2, CheckCircle2, Factory, Globe2, PlusCircle, Sliders } from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";

export interface PerfilIndustria {
  id: number;
  codigo: string;
  nombre: string;
  norma_certificacion_clave: string;
  etiqueta_unidad_operativa: string;
  esquemas_pago_habilitados: string[];
  etapas_induccion_json: string[];
  documentos_expediente_json: string[];
  checklist_baja_json: string[];
  descripcion: string | null;
}

export interface EmpresaTropicalizada {
  empresa_id: number;
  empresa_clave: string;
  razon_social: string;
  nombre_comercial: string | null;
  rfc: string | null;
  industria_codigo: string;
  industria_nombre: string;
  pais_codigo: string;
  moneda_codigo: string;
  norma_efectiva: string;
  etiqueta_unidad_efectiva: string;
  esquemas_efectivos: string[];
  etapas_induccion_efectivas: string[];
  documentos_efectivos: string[];
  checklist_baja_efectivo: string[];
}

export function IndustriaMultiEmpresaPanel({
  session,
  onCompaniesChanged,
}: {
  session: AuthSession;
  onCompaniesChanged?: () => Promise<void>;
}) {
  const [perfiles, setPerfiles] = useState<PerfilIndustria[]>([]);
  const [empresas, setEmpresas] = useState<EmpresaTropicalizada[]>([]);

  // Alta nueva empresa
  const [clave, setClave] = useState("");
  const [razonSocial, setRazonSocial] = useState("");
  const [rfc, setRfc] = useState("");
  const [industriaNew, setIndustriaNew] = useState("MANUFACTURA_INDUSTRIAL");
  const [paisNew, setPaisNew] = useState("MX");
  const [monedaNew, setMonedaNew] = useState("MXN");

  // Tropicalizar empresa existente
  const [selEmp, setSelEmp] = useState("");
  const [tropInd, setTropInd] = useState("AGROINDUSTRIA_BERRIES");
  const [tropNorma, setTropNorma] = useState("");
  const [tropUnidad, setTropUnidad] = useState("");

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [pRes, eRes] = await Promise.all([
        apiRequest<{ items: PerfilIndustria[] }>("/api/v1/rh/industrias/perfiles", {
          token: session.access_token,
        }),
        apiRequest<{ items: EmpresaTropicalizada[] }>("/api/v1/rh/industrias/empresas", {
          token: session.access_token,
        }),
      ]);
      setPerfiles(pRes.items ?? []);
      const eList = eRes.items ?? [];
      setEmpresas(eList);
      if (!selEmp && eList.length > 0) {
        setSelEmp(eList[0].empresa_clave);
        setTropInd(eList[0].industria_codigo);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando industrias y empresas.");
    }
  }, [session.access_token, selEmp]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCrearEmpresa = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<{ empresa_clave: string; industria_codigo: string }>(
        "/api/v1/rh/industrias/empresas",
        {
          method: "POST",
          token: session.access_token,
          body: {
            clave: clave.trim().toUpperCase(),
            razon_social: razonSocial.trim(),
            rfc: rfc.trim().toUpperCase() || null,
            industria_codigo: industriaNew,
            pais_codigo: paisNew,
            moneda_codigo: monedaNew,
          },
        }
      );
      setMsg(`Empresa ${res.empresa_clave} creada y tropicalizada al giro ${res.industria_codigo}.`);
      setClave("");
      setRazonSocial("");
      setRfc("");
      await loadAll();
      if (onCompaniesChanged) await onCompaniesChanged();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error creando empresa.");
    }
  };

  const handleTropicalizar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selEmp) return;
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/rh/industrias/empresas/${selEmp}/tropicalizar`, {
        method: "PUT",
        token: session.access_token,
        body: {
          industria_codigo: tropInd,
          norma_certificacion_personalizada: tropNorma.trim() || null,
          etiqueta_unidad_personalizada: tropUnidad.trim() || null,
        },
      });
      setMsg(`Empresa ${selEmp} tropicalizada a ${tropInd} con auditoría.`);
      setTropNorma("");
      setTropUnidad("");
      await loadAll();
      if (onCompaniesChanged) await onCompaniesChanged();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error tropicalizando empresa.");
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

      {/* Formularios: Alta de cualquier empresa + Tropicalización */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={handleCrearEmpresa} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <PlusCircle className="w-4 h-4 text-emerald-700" />
            Registrar Nueva Empresa en RH (Multi-Empresa)
          </h3>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <input
              value={clave}
              onChange={(e) => setClave(e.target.value.toUpperCase())}
              placeholder="Clave (ej. INDX, LOGI)"
              required
              className="rounded-lg border px-2.5 py-1.5 font-mono"
            />
            <input
              value={rfc}
              onChange={(e) => setRfc(e.target.value.toUpperCase())}
              placeholder="RFC (opcional)"
              maxLength={13}
              className="rounded-lg border px-2.5 py-1.5 font-mono"
            />
            <input
              value={razonSocial}
              onChange={(e) => setRazonSocial(e.target.value)}
              placeholder="Razón Social Completa"
              required
              className="col-span-2 rounded-lg border px-2.5 py-1.5"
            />
            <select
              value={industriaNew}
              onChange={(e) => setIndustriaNew(e.target.value)}
              className="col-span-2 rounded-lg border px-2.5 py-1.5 bg-white"
            >
              {perfiles.map((p) => (
                <option key={p.codigo} value={p.codigo}>
                  {p.nombre} ({p.etiqueta_unidad_operativa})
                </option>
              ))}
            </select>
            <input value={paisNew} onChange={(e) => setPaisNew(e.target.value.toUpperCase())} placeholder="País (MX)" className="rounded-lg border px-2.5 py-1.5" />
            <input value={monedaNew} onChange={(e) => setMonedaNew(e.target.value.toUpperCase())} placeholder="Moneda (MXN)" className="rounded-lg border px-2.5 py-1.5" />
          </div>
          <button type="submit" className="w-full py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold">
            Crear Empresa + Matriz + Plantilla de Industria
          </button>
        </form>

        <form onSubmit={handleTropicalizar} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Sliders className="w-4 h-4 text-indigo-700" />
            Tropicalizar Empresa Existente por Industria
          </h3>
          <div className="grid grid-cols-1 gap-2 text-xs">
            <select
              value={selEmp}
              onChange={(e) => {
                setSelEmp(e.target.value);
                const found = empresas.find((x) => x.empresa_clave === e.target.value);
                if (found) setTropInd(found.industria_codigo);
              }}
              className="rounded-lg border px-2.5 py-1.5 bg-white font-bold"
            >
              {empresas.map((e) => (
                <option key={e.empresa_clave} value={e.empresa_clave}>
                  {e.empresa_clave} · {e.razon_social} ({e.industria_codigo})
                </option>
              ))}
            </select>
            <select
              value={tropInd}
              onChange={(e) => setTropInd(e.target.value)}
              className="rounded-lg border px-2.5 py-1.5 bg-white"
            >
              {perfiles.map((p) => (
                <option key={p.codigo} value={p.codigo}>
                  Giro: {p.nombre}
                </option>
              ))}
            </select>
            <input
              value={tropNorma}
              onChange={(e) => setTropNorma(e.target.value)}
              placeholder="Norma / Certificación personalizada (opcional, ej. ISO 22000 / STPS)"
              className="rounded-lg border px-2.5 py-1.5"
            />
            <input
              value={tropUnidad}
              onChange={(e) => setTropUnidad(e.target.value)}
              placeholder="Etiqueta de Unidad Operativa (opcional, ej. Planta / Sucursal / Obra)"
              className="rounded-lg border px-2.5 py-1.5"
            />
          </div>
          <button type="submit" className="w-full py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-extrabold">
            Aplicar Tropicalización a Empresa
          </button>
        </form>
      </div>

      {/* Empresas Activas y su Configuración Tropicalizada */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b">
          <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-emerald-700" />
            Empresas Activas y Configuración Tropicalizada ({empresas.length})
          </h3>
        </div>
        <div className="divide-y divide-slate-100">
          {empresas.map((e) => (
            <div key={e.empresa_id} className="p-4 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-black text-emerald-800 mr-2">{e.empresa_clave}</span>
                  <strong className="text-slate-900">{e.razon_social}</strong>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-900 font-bold text-[11px]">
                  {e.industria_nombre} ({e.pais_codigo} · {e.moneda_codigo})
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] bg-slate-50 p-2.5 rounded-xl border">
                <div>
                  <span className="text-slate-500 block">Norma / Cumplimiento</span>
                  <strong className="text-slate-800">{e.norma_efectiva}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Unidad Operativa</span>
                  <strong className="text-slate-800">{e.etiqueta_unidad_efectiva}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Esquemas de Pago</span>
                  <strong className="text-slate-800">{(e.esquemas_efectivos ?? []).join(", ")}</strong>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Catálogo de Plantillas por Industria */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
          <Factory className="w-4 h-4 text-emerald-700" />
          Catálogo de Plantillas de Industria Listas para Usar ({perfiles.length})
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {perfiles.map((p) => (
            <div key={p.codigo} className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-1">
                <strong className="text-slate-900">{p.nombre}</strong>
                <Globe2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              </div>
              <div className="text-[11px] text-indigo-800 font-semibold">{p.norma_certificacion_clave}</div>
              <div className="text-[11px] text-slate-600">Unidad: {p.etiqueta_unidad_operativa}</div>
              <div className="text-[10px] text-slate-500">
                {(p.etapas_induccion_json ?? []).length} etapas inducción · {(p.documentos_expediente_json ?? []).length} docs expediente · {(p.checklist_baja_json ?? []).length} checks baja
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
