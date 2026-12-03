import React, { useCallback, useEffect, useState } from "react";
import { Award, Calculator, CheckCircle2, Download, Lock, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { ApiError, apiRequest } from "../api/client";
import { exportObjectsToCsv } from "../utils/exportCsv";
import type { AuthSession, CachedCatalogs, MerqryWriterStatus } from "../types";
import { SectionGuide } from "./ui/UxHelpers";

interface OfficePanelViewProps {
  session: AuthSession;
  catalogs: CachedCatalogs | null;
}

interface PrenominaDetalleRow {
  numero_empleado: string;
  nombre_trabajador?: string;
  circuito_pago: string;
  dias_trabajados?: number;
  cajas_ls: number;
  cajas_domingo: number;
  clams_sueltos?: number;
  cubetas_cantidad?: number;
  pago_ls: number;
  pago_domingo_base: number;
  pago_domingo_excedente: number;
  subtotal_destajo: number;
  ajuste_minimo_semanal: number;
  total_pagar: number;
  alerta_merma: boolean;
}

interface PrenominaResult {
  prenomina_id: string;
  estatus: string;
  hash_cierre_inmutable?: string;
  total_trabajadores: number;
  total_imss_merqry: number;
  total_especial_contabilidad: number;
  total_general: number;
  detalles: PrenominaDetalleRow[];
}

interface ResumenOperativoSemanal {
  pendientes_autorizar: number;
  capturas_autorizadas: number;
  por_cultivo: {
    cultivo_codigo: string;
    cultivo_nombre: string;
    capturas: number;
    trabajadores: number;
    cajas: number;
    clams_sueltos: number;
    cubetas: number;
  }[];
  culturales_pro: {
    persona_id: string;
    numero_empleado: string;
    nombre_trabajador: string;
    circuito_pago: string;
    dias_culturales: number;
    lineas_originales: number;
    lineas_retrabajo: number;
    minutos_pausa: number;
  }[];
}

export const OfficePanelView: React.FC<OfficePanelViewProps> = ({ session, catalogs }) => {
  const [writerStatus, setWriterStatus] = useState<MerqryWriterStatus | null>(null);
  const [merqryReadStatus, setMerqryReadStatus] = useState<Record<string, unknown> | null>(null);
  const [outboxCount, setOutboxCount] = useState<number>(0);
  const [honorRows, setHonorRows] = useState<Array<Record<string, unknown>>>([]);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Generador de prenómina semanal (default semana actual)
  const today = new Date();
  const dayOfWeek = today.getDay() === 0 ? 7 : today.getDay();
  const monday = new Date(today);
  monday.setDate(today.getDate() - (dayOfWeek - 1));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);

  const [empresaId, setEmpresaId] = useState<number>(catalogs?.empresas[0]?.id ?? 1);
  const [anio, setAnio] = useState<number>(today.getFullYear());
  const [semana, setSemana] = useState<number>(48);
  const [fechaInicio, setFechaInicio] = useState<string>(monday.toISOString().slice(0, 10));
  const [fechaFin, setFechaFin] = useState<string>(sunday.toISOString().slice(0, 10));
  const [resumenOp, setResumenOp] = useState<ResumenOperativoSemanal | null>(null);
  const [prenominaResult, setPrenominaResult] = useState<PrenominaResult | null>(null);
  const [prenominaMsg, setPrenominaMsg] = useState<string | null>(null);
  const [prenominaError, setPrenominaError] = useState<string | null>(null);

  const loadResumenOperativo = useCallback(async () => {
    try {
      const res = await apiRequest<ResumenOperativoSemanal>(
        `/api/v1/prenomina/semanal/resumen-operativo?empresa_id=${empresaId}&fecha_inicio=${fechaInicio}&fecha_fin=${fechaFin}`,
        { token: session.access_token }
      );
      setResumenOp(res);
    } catch {
      setResumenOp(null);
    }
  }, [empresaId, fechaInicio, fechaFin, session.access_token]);

  useEffect(() => {
    void loadResumenOperativo();
  }, [loadResumenOperativo]);

  const loadOfficeData = async () => {
    setStatusError(null);
    try {
      const [mw, mr, ob] = await Promise.all([
        apiRequest<MerqryWriterStatus>("/api/v1/merqry-writer/status", {
          token: session.access_token,
        }),
        apiRequest<Record<string, unknown>>("/api/v1/merqry/status", {
          token: session.access_token,
        }),
        apiRequest<{ count: number }>("/api/v1/merqry-writer/outbox?limit=20", {
          token: session.access_token,
        }),
      ]);
      setWriterStatus(mw);
      setMerqryReadStatus(mr);
      setOutboxCount(ob.count);
    } catch (err) {
      setStatusError(
        err instanceof ApiError
          ? `Acceso restringido / error: ${err.message}`
          : "Error consultando estado de oficina."
      );
    }

    try {
      const honor = await apiRequest<{ ranking?: Array<Record<string, unknown>> }>(
        `/api/v1/cosecha/cuadro-honor?empresa_id=${empresaId}`,
        { token: session.access_token }
      );
      setHonorRows(honor.ranking ?? []);
    } catch {
      setHonorRows([]);
    }
  };

  useEffect(() => {
    void loadOfficeData();
  }, [empresaId]);

  const handleAutorizarCapturasRango = async () => {
    setPrenominaError(null);
    setPrenominaMsg(null);
    try {
      const res = await apiRequest<{ capturas_autorizadas: number }>(
        "/api/v1/prenomina/semanal/autorizar-capturas-rango",
        {
          method: "POST",
          token: session.access_token,
          body: { empresa_id: empresaId, fecha_inicio: fechaInicio, fecha_fin: fechaFin },
        }
      );
      setPrenominaMsg(
        `${res.capturas_autorizadas} captura(s) de cosecha autorizadas para el rango ${fechaInicio} a ${fechaFin}.`
      );
      await loadResumenOperativo();
    } catch (err) {
      setPrenominaError(err instanceof ApiError ? err.message : "Error autorizando capturas.");
    }
  };

  const handleGenerarPrenomina = async (e: React.FormEvent) => {
    e.preventDefault();
    setPrenominaError(null);
    setPrenominaMsg(null);
    setPrenominaResult(null);
    try {
      const res = await apiRequest<PrenominaResult>("/api/v1/prenomina/semanal/generar", {
        method: "POST",
        token: session.access_token,
        body: {
          empresa_id: empresaId,
          anio,
          semana_seah: semana,
          fecha_inicio: fechaInicio,
          fecha_fin: fechaFin,
        },
      });
      setPrenominaResult(res);
      setPrenominaMsg(`Prenómina semana ${semana}/${anio} calculada (${res.total_trabajadores} trabajadores).`);
      await loadResumenOperativo();
    } catch (err) {
      setPrenominaError(err instanceof ApiError ? err.message : "Error generando prenómina semanal.");
    }
  };

  const handleDescargarRecibosPdf = async (numeroEmpleado?: string) => {
    if (!prenominaResult) return;
    setPrenominaError(null);
    try {
      const qs = numeroEmpleado ? `?numero_empleado=${encodeURIComponent(numeroEmpleado)}` : "";
      const resp = await fetch(`/api/v1/prenomina/semanal/${prenominaResult.prenomina_id}/recibos.pdf${qs}`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!resp.ok) throw new Error("Error generando recibos PDF.");
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = numeroEmpleado
        ? `Recibo_${numeroEmpleado}_S${semana}_${anio}.pdf`
        : `Recibos_Prenomina_S${semana}_${anio}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setPrenominaError(err instanceof Error ? err.message : "Error descargando recibo PDF.");
    }
  };

  const handleTransicionPrenomina = async (nuevoEstatus: "AUTORIZADA" | "PAGABLE") => {
    if (!prenominaResult) return;
    setPrenominaError(null);
    setPrenominaMsg(null);
    try {
      const res = await apiRequest<{ estatus: string; hash_cierre_inmutable?: string }>(
        `/api/v1/prenomina/semanal/${prenominaResult.prenomina_id}/transicion`,
        {
          method: "PATCH",
          token: session.access_token,
          body: { nuevo_estatus: nuevoEstatus },
        }
      );
      setPrenominaResult((prev) =>
        prev ? { ...prev, estatus: res.estatus, hash_cierre_inmutable: res.hash_cierre_inmutable } : prev
      );
      setPrenominaMsg(
        res.estatus === "PAGABLE"
          ? `Prenómina sellada como PAGABLE (inmutable SHA-256: ${res.hash_cierre_inmutable?.slice(0, 12)}…).`
          : `Prenómina avanzada a estatus ${res.estatus}.`
      );
    } catch (err) {
      setPrenominaError(err instanceof ApiError ? err.message : "Error cambiando estatus de prenómina.");
    }
  };

  return (
    <div className="space-y-5">
      <SectionGuide
        title="Prenómina Semanal y Control MerQry"
        purpose="Cálculo semanal inmutable de destajos (Frambuesa, Fresa, Arándano cubetas) y labores culturales, con separación estricta de circuitos."
        steps={[
          "Selecciona el rango semanal (Lunes a Domingo) y haz clic en 'Autorizar capturas' para validar campo.",
          "Genera la prenómina: el sistema separa automáticamente IMSS (MerQry) de Especial (Contabilidad).",
          "Revisa montos y mínimos garantizados ($2,350), avanza a PAGABLE y descarga Recibos PDF o CSV.",
        ]}
        tip="merqry_writer permanece APAGADO (solo lectura) para proteger tu base histórica de MerQry."
      />
      {/* 1. Panel Seguridad Merqry Read-Only & merqry_writer (Fail-Closed) */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-700" />
            <h2 className="font-bold text-slate-900">
              Seguridad Merqry: Solo Lectura &amp; Escritura Controlada (Fail-Closed)
            </h2>
          </div>
          <button
            onClick={loadOfficeData}
            className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 font-semibold"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refrescar
          </button>
        </div>

        {statusError && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 text-amber-900 px-3.5 py-2.5 text-xs font-medium">
            {statusError}
          </div>
        )}

        {writerStatus && (
          <div className="grid md:grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 space-y-1">
              <div className="font-bold text-emerald-900 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                merqry_writer
              </div>
              <div>
                Estado:{" "}
                <strong className="text-emerald-800">
                  {writerStatus.merqry_write_enabled ? "ACTIVO" : "APAGADO POR DEFECTO"}
                </strong>
              </div>
              <div>
                Modo: <strong>{writerStatus.merqry_write_mode}</strong> · Outbox PG:{" "}
                <strong>{outboxCount}</strong>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-1">
              <div className="font-bold text-slate-900">Firewall de Circuitos</div>
              <div>
                Único permitido:{" "}
                <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 font-bold">
                  {writerStatus.allowed_circuit}
                </span>
              </div>
              <div className="text-rose-700 font-semibold">
                Bloqueado: ESPECIAL_CONTABILIDAD · &apos;Nomina Especial&apos;
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-1">
              <div className="font-bold text-slate-900">Mapeo Empresas (Invertido)</div>
              <div>
                PG <strong>BIO</strong> → Merqry <strong>Emp 1 / Suc 1</strong>
              </div>
              <div>
                PG <strong>NFA</strong> → Merqry <strong>Emp 2 / Suc 2</strong>
              </div>
              <div className="text-[11px] text-slate-500">
                Respaldo congelado: {writerStatus.frozen_readonly_schemas.join(", ")}
              </div>
            </div>
          </div>
        )}

        {merqryReadStatus && (
          <div className="text-[11px] text-slate-600 flex flex-wrap gap-2 items-center">
            <ShieldAlert className="w-3.5 h-3.5 text-emerald-700" />
            <span>
              Espejo lectura: <strong>{String(merqryReadStatus.integration_mode)}</strong> ·
              Circuitos separados:{" "}
              <strong>
                {Array.isArray(merqryReadStatus.circuitos_separados)
                  ? merqryReadStatus.circuitos_separados.join(" | ")
                  : "IMSS_MERQRY vs ESPECIAL_CONTABILIDAD"}
              </strong>
            </span>
          </div>
        )}
      </div>

      {/* 2. Motor de Prenómina Semanal (L-S $28 + Domingo escalonado + Mínimo $2,350) */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex items-center gap-2">
          <Calculator className="w-5 h-5 text-emerald-700" />
          <h2 className="font-bold text-slate-900">
            Prenómina Semanal Configurable (Solo Capturas Autorizadas)
          </h2>
        </div>

        <form onSubmit={handleGenerarPrenomina} className="grid sm:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Empresa</label>
            <select
              value={empresaId}
              onChange={(e) => setEmpresaId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {(catalogs?.empresas ?? [{ id: 1, clave: "NFA", nombre_comercial: "NFA" }]).map(
                (emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.clave} — {emp.nombre_comercial}
                  </option>
                )
              )}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Año</label>
            <input
              type="number"
              value={anio}
              onChange={(e) => setAnio(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Semana SEAH</label>
            <input
              type="number"
              min={1}
              max={53}
              value={semana}
              onChange={(e) => setSemana(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Fecha Inicio</label>
            <input
              type="date"
              value={fechaInicio}
              onChange={(e) => setFechaInicio(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Fecha Fin</label>
            <input
              type="date"
              value={fechaFin}
              onChange={(e) => setFechaFin(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            className="sm:col-span-5 bg-emerald-800 hover:bg-emerald-700 text-white py-2.5 rounded-xl font-bold text-sm"
          >
            Calcular Prenómina Semanal (Separada IMSS_MERQRY vs ESPECIAL_CONTABILIDAD)
          </button>
        </form>

        {/* Resumen Operativo Semanal (3 cultivos + Culturales Pro + Autorización en 1 clic) */}
        {resumenOp && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span>
                  Capturas pendientes de autorizar:{" "}
                  <strong className={resumenOp.pendientes_autorizar > 0 ? "text-amber-700" : "text-slate-700"}>
                    {resumenOp.pendientes_autorizar}
                  </strong>
                </span>
                <span>
                  Autorizadas para prenómina:{" "}
                  <strong className="text-emerald-800">{resumenOp.capturas_autorizadas}</strong>
                </span>
                <span>
                  Personas con Culturales Pro:{" "}
                  <strong className="text-indigo-800">{resumenOp.culturales_pro.length}</strong>
                </span>
              </div>
              {resumenOp.pendientes_autorizar > 0 && (
                <button
                  type="button"
                  onClick={() => void handleAutorizarCapturasRango()}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold inline-flex items-center gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Autorizar {resumenOp.pendientes_autorizar} Captura(s) de esta Semana
                </button>
              )}
            </div>

            {resumenOp.por_cultivo.length > 0 && (
              <div className="grid sm:grid-cols-3 gap-2 text-xs">
                {resumenOp.por_cultivo.map((c) => (
                  <div key={c.cultivo_codigo} className="rounded-lg bg-white border border-slate-200 p-2.5">
                    <div className="font-black text-slate-900">{c.cultivo_nombre}</div>
                    <div className="text-slate-600">
                      {c.cajas} cjs · {c.clams_sueltos} clams · {c.cubetas} cubetas ({c.trabajadores} pers.)
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {prenominaMsg && (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {prenominaMsg}
          </div>
        )}

        {prenominaError && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 text-rose-900 px-3.5 py-2.5 text-xs font-semibold">
            {prenominaError}
          </div>
        )}

        {prenominaResult && (
          <div className="space-y-4">
            {/* Tarjetas de Circuitos Estrictamente Separados */}
            <div className="grid sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3">
                <div className="font-bold text-emerald-800 uppercase text-[10px]">Circuito IMSS / MerQry</div>
                <div className="text-xl font-black text-emerald-950">
                  ${prenominaResult.total_imss_merqry.toLocaleString("es-MX", { minimumFractionDigits: 2 })}
                </div>
              </div>
              <div className="rounded-xl border border-purple-300 bg-purple-50 p-3">
                <div className="font-bold text-purple-800 uppercase text-[10px]">Circuito Especial Contabilidad</div>
                <div className="text-xl font-black text-purple-950">
                  ${prenominaResult.total_especial_contabilidad.toLocaleString("es-MX", { minimumFractionDigits: 2 })}
                </div>
              </div>
              <div className="rounded-xl border border-slate-300 bg-slate-50 p-3">
                <div className="font-bold text-slate-600 uppercase text-[10px]">Total General Semanal</div>
                <div className="text-xl font-black text-slate-950">
                  ${prenominaResult.total_general.toLocaleString("es-MX", { minimumFractionDigits: 2 })}
                </div>
              </div>
              <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 flex flex-col justify-between">
                <div>
                  <div className="font-bold text-indigo-800 uppercase text-[10px]">Estatus Prenómina</div>
                  <div className="text-sm font-black text-indigo-950">{prenominaResult.estatus}</div>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {prenominaResult.estatus === "EN_REVISION" && (
                    <button
                      type="button"
                      onClick={() => void handleTransicionPrenomina("AUTORIZADA")}
                      className="px-2.5 py-1 rounded-lg bg-indigo-700 text-white text-[11px] font-black"
                    >
                      Autorizar
                    </button>
                  )}
                  {prenominaResult.estatus === "AUTORIZADA" && (
                    <button
                      type="button"
                      onClick={() => void handleTransicionPrenomina("PAGABLE")}
                      className="px-2.5 py-1 rounded-lg bg-emerald-800 text-white text-[11px] font-black"
                    >
                      Sellar PAGABLE
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDescargarRecibosPdf()}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <Download className="w-3 h-3" /> Recibos PDF
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      exportObjectsToCsv(
                        `prenomina_sem${semana}_${anio}.csv`,
                        [
                          { key: "numero_empleado", label: "No. Empleado" },
                          { key: "nombre_trabajador", label: "Trabajador" },
                          { key: "circuito_pago", label: "Circuito" },
                          { key: "dias_trabajados", label: "Días" },
                          { key: "cajas_ls", label: "Cajas L-S" },
                          { key: "clams_sueltos", label: "Clams" },
                          { key: "cubetas_cantidad", label: "Cubetas" },
                          { key: "cajas_domingo", label: "Cajas Dom" },
                          { key: "pago_ls", label: "Pago L-S" },
                          { key: "ajuste_minimo_semanal", label: "Ajuste Mín" },
                          { key: "total_pagar", label: "Total Pagar" },
                        ],
                        prenominaResult.detalles as unknown as Record<string, unknown>[]
                      )
                    }
                    className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <Download className="w-3 h-3" /> CSV
                  </button>
                </div>
              </div>
            </div>

            {/* Tabla detallada por trabajador */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px]">
                  <tr>
                    <th className="px-3 py-2">Empleado</th>
                    <th className="px-3 py-2">Circuito</th>
                    <th className="px-3 py-2 text-right">Días</th>
                    <th className="px-3 py-2 text-right">Cajas L-S</th>
                    <th className="px-3 py-2 text-right">Clams / Cub.</th>
                    <th className="px-3 py-2 text-right">Cajas Dom</th>
                    <th className="px-3 py-2 text-right">Destajo</th>
                    <th className="px-3 py-2 text-right">Aj. Mín.</th>
                    <th className="px-3 py-2 text-right">Total Pagar</th>
                    <th className="px-3 py-2 text-center">Recibo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {prenominaResult.detalles.map((d) => (
                    <tr key={`${d.numero_empleado}-${d.circuito_pago}`} className="hover:bg-slate-50">
                      <td className="px-3 py-2">
                        <div className="font-mono font-bold text-slate-900">{d.numero_empleado}</div>
                        <div className="text-[11px] text-slate-500">{d.nombre_trabajador || ""}</div>
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                            d.circuito_pago === "IMSS_MERQRY"
                              ? "bg-emerald-100 text-emerald-900"
                              : "bg-purple-100 text-purple-900"
                          }`}
                        >
                          {d.circuito_pago}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">{d.dias_trabajados ?? "—"}</td>
                      <td className="px-3 py-2 text-right font-bold">{d.cajas_ls.toFixed(2)}</td>
                      <td className="px-3 py-2 text-right text-slate-600">
                        {(d.clams_sueltos ?? 0) > 0 ? `${d.clams_sueltos} cl` : ""}
                        {(d.cubetas_cantidad ?? 0) > 0 ? ` ${d.cubetas_cantidad} cub` : ""}
                        {!(d.clams_sueltos ?? 0) && !(d.cubetas_cantidad ?? 0) ? "—" : ""}
                      </td>
                      <td className="px-3 py-2 text-right font-bold">{d.cajas_domingo.toFixed(2)}</td>
                      <td className="px-3 py-2 text-right">
                        ${d.subtotal_destajo.toLocaleString("es-MX", { minimumFractionDigits: 2 })}
                      </td>
                      <td className="px-3 py-2 text-right text-amber-800 font-semibold">
                        {d.ajuste_minimo_semanal > 0
                          ? `+$${d.ajuste_minimo_semanal.toLocaleString("es-MX", { minimumFractionDigits: 2 })}`
                          : "—"}
                      </td>
                      <td className="px-3 py-2 text-right font-black text-emerald-900">
                        ${d.total_pagar.toLocaleString("es-MX", { minimumFractionDigits: 2 })}
                        {d.alerta_merma && (
                          <span className="ml-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[9px]">
                            MERMA&gt;7%
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => void handleDescargarRecibosPdf(d.numero_empleado)}
                          className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10px] font-bold"
                        >
                          PDF
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Conciliación Semanal de Labores Culturales Pro */}
        {resumenOp && resumenOp.culturales_pro.length > 0 && (
          <div className="pt-2 space-y-2">
            <h3 className="text-xs font-black uppercase text-indigo-900">
              Conciliación de Labores Culturales Pro en el Rango ({resumenOp.culturales_pro.length} personas)
            </h3>
            <div className="overflow-x-auto border border-indigo-200 rounded-xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-indigo-50 text-indigo-950 font-bold uppercase text-[10px]">
                  <tr>
                    <th className="px-3 py-2">Empleado</th>
                    <th className="px-3 py-2">Circuito</th>
                    <th className="px-3 py-2 text-right">Días Culturales</th>
                    <th className="px-3 py-2 text-right">Líneas Orig.</th>
                    <th className="px-3 py-2 text-right">Retrabajo</th>
                    <th className="px-3 py-2 text-right">Pausas (min)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-indigo-100">
                  {resumenOp.culturales_pro.map((c) => (
                    <tr key={c.persona_id} className="hover:bg-indigo-50/40">
                      <td className="px-3 py-1.5 font-semibold">
                        <span className="font-mono text-slate-700 mr-1.5">{c.numero_empleado}</span>
                        {c.nombre_trabajador}
                      </td>
                      <td className="px-3 py-1.5">{c.circuito_pago}</td>
                      <td className="px-3 py-1.5 text-right font-bold">{c.dias_culturales}</td>
                      <td className="px-3 py-1.5 text-right font-bold text-emerald-800">{c.lineas_originales}</td>
                      <td className="px-3 py-1.5 text-right text-amber-800">{c.lineas_retrabajo}</td>
                      <td className="px-3 py-1.5 text-right text-slate-600">{c.minutos_pausa} min</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* 3. Cuadro de Honor */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
        <div className="flex items-center gap-2">
          <Award className="w-5 h-5 text-amber-600" />
          <h2 className="font-bold text-slate-900">Cuadro de Honor de Cosecha</h2>
        </div>
        {honorRows.length === 0 ? (
          <p className="text-xs text-slate-500">
            Sin capturas acumuladas para la empresa seleccionada en el periodo actual.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-600 uppercase">
                <tr>
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">Empleado</th>
                  <th className="px-3 py-2">Cajas Exportación</th>
                  <th className="px-3 py-2">Merma %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {honorRows.map((row, idx) => (
                  <tr key={idx}>
                    <td className="px-3 py-2 font-bold">{idx + 1}</td>
                    <td className="px-3 py-2">{String(row.nombre_completo ?? row.numero_empleado ?? "-")}</td>
                    <td className="px-3 py-2 font-bold text-emerald-800">
                      {String(row.total_cajas_exportacion ?? 0)}
                    </td>
                    <td className="px-3 py-2">{String(row.porcentaje_merma_promedio ?? 0)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
