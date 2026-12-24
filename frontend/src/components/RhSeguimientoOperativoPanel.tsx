import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  ClipboardCheck,
  FileSignature,
  Plus,
  RefreshCw,
  UserPlus,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import { SectionGuide } from "./ui/UxHelpers";

interface Props {
  session: AuthSession;
}

interface FirmaItem {
  id: string;
  codigo_plantilla: string;
  version_plantilla: number;
  titulo_documento: string;
  estatus_firma: string;
  fecha_firma: string | null;
  observaciones_seguimiento: string | null;
  emitido_en: string;
  folio_solicitud: string;
  nombre_completo: string;
  area_interes: string;
}

interface RequisicionItem {
  id: string;
  folio: string;
  empresa_clave: string;
  area_funcional: string;
  puesto_nombre: string;
  cantidad_vacantes: number;
  circuito_pago: string;
  esquema_pago: string;
  justificacion: string | null;
  solicitante_nombre: string;
  estatus: string;
  autorizado_por_nombre: string | null;
  autorizado_en: string | null;
  creado_en: string;
}

interface PrestamoItem {
  id: string;
  folio: string;
  relacion_laboral_id: string | null;
  trabajador_nombre: string;
  circuito_pago: string;
  monto_solicitado_mxn: number;
  plazo_semanas: number;
  descuento_semanal_mxn: number;
  saldo_pendiente_mxn: number;
  motivo: string | null;
  estatus: string;
  autorizado_por_nombre: string | null;
  creado_en: string;
}

const FIRMA_STYLE: Record<string, string> = {
  GENERADO: "bg-amber-100 text-amber-900 border-amber-300",
  FIRMADO: "bg-emerald-100 text-emerald-900 border-emerald-300",
  DEVUELTO_CERRADO: "bg-sky-100 text-sky-900 border-sky-300",
  OBSERVADO: "bg-rose-100 text-rose-900 border-rose-300",
};

const FIRMA_LABEL: Record<string, string> = {
  GENERADO: "Pendiente de firma",
  FIRMADO: "Firmado ✓",
  DEVUELTO_CERRADO: "Devuelto / Cerrado",
  OBSERVADO: "Con observación",
};

const REQ_LABEL: Record<string, string> = {
  PENDIENTE_AUTORIZACION: "Por autorizar",
  AUTORIZADA: "Autorizada ✓",
  EN_RECLUTAMIENTO: "En reclutamiento",
  CUBIERTA: "Cubierta",
  RECHAZADA: "Rechazada",
};

const REQ_STYLE: Record<string, string> = {
  PENDIENTE_AUTORIZACION: "bg-amber-100 text-amber-900 border-amber-300",
  AUTORIZADA: "bg-emerald-100 text-emerald-900 border-emerald-300",
  EN_RECLUTAMIENTO: "bg-sky-100 text-sky-900 border-sky-300",
  CUBIERTA: "bg-slate-100 text-slate-800 border-slate-300",
  RECHAZADA: "bg-rose-100 text-rose-900 border-rose-300",
};

const PRESTAMO_LABEL: Record<string, string> = {
  SOLICITADO: "Por autorizar",
  APROBADO: "Aprobado",
  ACTIVO_DESCONTANDO: "Descontando",
  LIQUIDADO: "Liquidado (No Adeudo ✓)",
  RECHAZADO: "Rechazado",
};

export function RhSeguimientoOperativoPanel({ session }: Props) {
  const [tab, setTab] = useState<"firmas" | "requisiciones" | "prestamos">("firmas");
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // 1. Firmas y Responsivas
  const [filtroFirma, setFiltroFirma] = useState("TODOS");
  const [firmas, setFirmas] = useState<FirmaItem[]>([]);
  const [resumenFirmas, setResumenFirmas] = useState<Record<string, number>>({});

  // 2. Requisiciones F01-F02
  const [reqs, setReqs] = useState<RequisicionItem[]>([]);
  const [showNewReq, setShowNewReq] = useState(false);
  const [reqEmp, setReqEmp] = useState<"NFA" | "BIO">("NFA");
  const [reqArea, setReqArea] = useState("COSECHA");
  const [reqPuesto, setReqPuesto] = useState("");
  const [reqCant, setReqCant] = useState(5);
  const [reqCircuito, setReqCircuito] = useState<"IMSS_MERQRY" | "ESPECIAL_CONTABILIDAD">("IMSS_MERQRY");
  const [reqEsquema, setReqEsquema] = useState("DESTAJO");
  const [reqJust, setReqJust] = useState("");

  // 3. Préstamos F15 y No Adeudo
  const [prestamos, setPrestamos] = useState<PrestamoItem[]>([]);
  const [resumenPrest, setResumenPrest] = useState<{
    total: number;
    pendientes_autorizar: number;
    activos_con_saldo: number;
    saldo_total_por_cobrar_mxn: number;
  }>({ total: 0, pendientes_autorizar: 0, activos_con_saldo: 0, saldo_total_por_cobrar_mxn: 0 });
  const [showNewPrest, setShowNewPrest] = useState(false);
  const [pNombre, setPNombre] = useState("");
  const [pCircuito, setPCircuito] = useState<"IMSS_MERQRY" | "ESPECIAL_CONTABILIDAD">("IMSS_MERQRY");
  const [pMonto, setPMonto] = useState(1500);
  const [pPlazo, setPPlazo] = useState(4);
  const [pMotivo, setPMotivo] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const [fRes, rRes, pRes] = await Promise.all([
        apiRequest<{ resumen: Record<string, number>; items: FirmaItem[] }>(
          `/api/v1/rh/documentos-emitidos/seguimiento?estatus_firma=${encodeURIComponent(filtroFirma)}`,
          { token: session.access_token }
        ),
        apiRequest<{ items: RequisicionItem[] }>("/api/v1/rh/requisiciones", {
          token: session.access_token,
        }),
        apiRequest<{
          resumen: {
            total: number;
            pendientes_autorizar: number;
            activos_con_saldo: number;
            saldo_total_por_cobrar_mxn: number;
          };
          items: PrestamoItem[];
        }>("/api/v1/rh/prestamos", { token: session.access_token }),
      ]);
      setFirmas(fRes.items ?? []);
      setResumenFirmas(fRes.resumen ?? {});
      setReqs(rRes.items ?? []);
      setPrestamos(pRes.items ?? []);
      if (pRes.resumen) setResumenPrest(pRes.resumen);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "No se pudo cargar el seguimiento operativo.");
    } finally {
      setLoading(false);
    }
  }, [session.access_token, filtroFirma]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleUpdateFirma = async (docId: string, estatus_firma: string) => {
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/rh/documentos-emitidos/${docId}/seguimiento`, {
        method: "PATCH",
        token: session.access_token,
        body: { estatus_firma },
      });
      setMsg(`Documento marcado como "${FIRMA_LABEL[estatus_firma] || estatus_firma}".`);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error actualizando firma.");
    }
  };

  const handleCreateReq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reqPuesto.trim()) return;
    setErr(null);
    setMsg(null);
    try {
      const res = await apiRequest<{ folio: string }>("/api/v1/rh/requisiciones", {
        method: "POST",
        token: session.access_token,
        body: {
          empresa_clave: reqEmp,
          area_funcional: reqArea,
          puesto_nombre: reqPuesto.trim(),
          cantidad_vacantes: reqCant,
          circuito_pago: reqCircuito,
          esquema_pago: reqCircuito === "ESPECIAL_CONTABILIDAD" ? "ESPECIAL_EFECTIVO" : reqEsquema,
          justificacion: reqJust.trim() || undefined,
        },
      });
      setMsg(`Requisición ${res.folio} creada y enviada a autorización.`);
      setShowNewReq(false);
      setReqPuesto("");
      setReqJust("");
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error creando requisición.");
    }
  };

  const handleReqEstatus = async (reqId: string, estatus: string) => {
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/rh/requisiciones/${reqId}/estatus`, {
        method: "PATCH",
        token: session.access_token,
        body: { estatus },
      });
      setMsg(`Requisición actualizada a "${REQ_LABEL[estatus] || estatus}".`);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error actualizando requisición.");
    }
  };

  const handleCreatePrestamo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pNombre.trim()) return;
    setErr(null);
    setMsg(null);
    try {
      const res = await apiRequest<{ folio: string }>("/api/v1/rh/prestamos", {
        method: "POST",
        token: session.access_token,
        body: {
          trabajador_nombre: pNombre.trim(),
          circuito_pago: pCircuito,
          monto_solicitado_mxn: pMonto,
          plazo_semanas: pPlazo,
          motivo: pMotivo.trim() || undefined,
        },
      });
      setMsg(`Solicitud de préstamo ${res.folio} registrada (pendiente de autorización).`);
      setShowNewPrest(false);
      setPNombre("");
      setPMotivo("");
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error registrando préstamo.");
    }
  };

  const handlePrestamoAccion = async (
    prestamoId: string,
    accion: "APROBAR" | "RECHAZAR" | "ABONAR" | "LIQUIDAR"
  ) => {
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/rh/prestamos/${prestamoId}/accion`, {
        method: "PATCH",
        token: session.access_token,
        body: { accion },
      });
      setMsg("Movimiento de préstamo registrado correctamente.");
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error aplicando movimiento al préstamo.");
    }
  };

  return (
    <div className="space-y-4">
      <SectionGuide
        title="Seguimiento de Firmas, Requisiciones (F01–F02) y Préstamos (F15)"
        purpose="Controla qué contratos, adéndums y responsivas ya regresaron firmados, autoriza vacantes antes de reclutar y lleva el saldo exacto de préstamos para emitir la Carta de No Adeudo al cierre."
        steps={[
          "En 'Firmas y Responsivas' marca con 1 clic los documentos que ya firmó el trabajador o devolvió (herramientas, EPP, villas).",
          "En 'Requisiciones' registra solicitudes de vacantes separando Nómina IMSS de Efectivo Especial.",
          "En 'Préstamos y No Adeudo' autoriza, descuenta abonos semanales o liquida para liberar la baja sin adeudos.",
        ]}
      />

      {/* Sub-tabs */}
      <div className="bg-white rounded-2xl p-2 border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setTab("firmas")}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition ${
              tab === "firmas"
                ? "bg-emerald-800 text-white shadow-sm"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <FileSignature className="w-4 h-4" />
            1. Seguimiento de Firmas y Responsivas
            <span className="px-1.5 py-0.5 rounded-full bg-white/90 text-amber-900 text-[10px] font-mono">
              {resumenFirmas.pendientes_firma ?? 0} pend.
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab("requisiciones")}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition ${
              tab === "requisiciones"
                ? "bg-emerald-800 text-white shadow-sm"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <UserPlus className="w-4 h-4" />
            2. Requisiciones de Personal (F01–F02)
            <span className="px-1.5 py-0.5 rounded-full bg-white/90 text-slate-900 text-[10px] font-mono">
              {reqs.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab("prestamos")}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition ${
              tab === "prestamos"
                ? "bg-emerald-800 text-white shadow-sm"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <Banknote className="w-4 h-4" />
            3. Préstamos y No Adeudo (F15)
            <span className="px-1.5 py-0.5 rounded-full bg-white/90 text-emerald-950 text-[10px] font-mono">
              ${resumenPrest.saldo_total_por_cobrar_mxn.toLocaleString("es-MX")}
            </span>
          </button>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Actualizar
        </button>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {err}
        </div>
      )}

      {/* TAB 1: FIRMAS Y RESPONSIVAS */}
      {tab === "firmas" && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { k: "GENERADO", label: "Pendientes de firma", val: resumenFirmas.pendientes_firma ?? 0, cls: "border-amber-300 bg-amber-50 text-amber-950" },
              { k: "FIRMADO", label: "Firmados ✓", val: resumenFirmas.firmados ?? 0, cls: "border-emerald-300 bg-emerald-50 text-emerald-950" },
              { k: "DEVUELTO_CERRADO", label: "Devueltos / Cerrados", val: resumenFirmas.devueltos_cerrados ?? 0, cls: "border-sky-300 bg-sky-50 text-sky-950" },
              { k: "OBSERVADO", label: "Con observación", val: resumenFirmas.observados ?? 0, cls: "border-rose-300 bg-rose-50 text-rose-950" },
            ].map((card) => (
              <button
                key={card.k}
                type="button"
                onClick={() => setFiltroFirma(filtroFirma === card.k ? "TODOS" : card.k)}
                className={`text-left rounded-xl p-3 border transition ${card.cls} ${
                  filtroFirma === card.k ? "ring-2 ring-emerald-700" : ""
                }`}
              >
                <div className="text-[11px] font-bold opacity-80">{card.label}</div>
                <div className="text-2xl font-black">{card.val}</div>
              </button>
            ))}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b flex items-center justify-between text-xs font-bold text-slate-700">
              <span className="inline-flex items-center gap-1.5">
                <ClipboardCheck className="w-4 h-4 text-emerald-700" />
                Documentos Emitidos ({firmas.length})
              </span>
              {filtroFirma !== "TODOS" && (
                <button
                  type="button"
                  onClick={() => setFiltroFirma("TODOS")}
                  className="text-emerald-700 underline text-[11px]"
                >
                  Ver todos
                </button>
              )}
            </div>
            {firmas.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No hay documentos emitidos con este filtro. Genera contratos o responsivas desde la ficha de cualquier candidato en <strong>Reclutamiento & QR</strong>.
              </div>
            ) : (
              <div className="divide-y">
                {firmas.map((f) => (
                  <div
                    key={f.id}
                    className="p-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70"
                  >
                    <div className="space-y-0.5 min-w-[220px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] font-black text-emerald-800">
                          {f.codigo_plantilla} v{f.version_plantilla}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                            FIRMA_STYLE[f.estatus_firma] || "bg-slate-100"
                          }`}
                        >
                          {FIRMA_LABEL[f.estatus_firma] || f.estatus_firma}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-slate-900">
                        {f.nombre_completo}{" "}
                        <span className="font-normal text-slate-500">({f.folio_solicitud} · {f.area_interes})</span>
                      </div>
                      <div className="text-[11px] text-slate-600">{f.titulo_documento}</div>
                      {f.fecha_firma && (
                        <div className="text-[10px] text-emerald-700 font-semibold">
                          Fecha firma / cierre: {f.fecha_firma}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {f.estatus_firma !== "FIRMADO" && (
                        <button
                          type="button"
                          onClick={() => void handleUpdateFirma(f.id, "FIRMADO")}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold"
                        >
                          Marcar Firmado ✓
                        </button>
                      )}
                      {f.estatus_firma !== "DEVUELTO_CERRADO" && (
                        <button
                          type="button"
                          onClick={() => void handleUpdateFirma(f.id, "DEVUELTO_CERRADO")}
                          className="px-2.5 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-[11px] font-bold"
                        >
                          Devuelto / Cerrado
                        </button>
                      )}
                      {f.estatus_firma !== "OBSERVADO" && (
                        <button
                          type="button"
                          onClick={() => void handleUpdateFirma(f.id, "OBSERVADO")}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-800 text-[11px] font-bold"
                        >
                          Observado
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: REQUISICIONES F01-F02 */}
      {tab === "requisiciones" && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowNewReq((v) => !v)}
              className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              {showNewReq ? "Cerrar formulario" : "Nueva Requisición de Personal (F01)"}
            </button>
          </div>

          {showNewReq && (
            <form
              onSubmit={handleCreateReq}
              className="bg-emerald-50/70 border-2 border-emerald-300 rounded-2xl p-4 space-y-3 text-xs"
            >
              <h4 className="font-black text-emerald-950">Solicitar Vacantes (Formato F01)</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-6 gap-2">
                <select
                  value={reqEmp}
                  onChange={(e) => setReqEmp(e.target.value as "NFA" | "BIO")}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-bold"
                >
                  <option value="NFA">NFA</option>
                  <option value="BIO">BIO</option>
                </select>
                <select
                  value={reqArea}
                  onChange={(e) => setReqArea(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-bold"
                >
                  <option value="COSECHA">Cosecha</option>
                  <option value="PRODUCCION">Producción</option>
                  <option value="MANTENIMIENTO">Mantenimiento</option>
                  <option value="ADMINISTRATIVO">Administrativo</option>
                </select>
                <input
                  required
                  value={reqPuesto}
                  onChange={(e) => setReqPuesto(e.target.value)}
                  placeholder="Puesto (ej. Cosechador Frambuesa) *"
                  className="sm:col-span-2 rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold"
                />
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={reqCant}
                  onChange={(e) => setReqCant(Number(e.target.value))}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold"
                  title="Cantidad de vacantes"
                />
                <select
                  value={reqCircuito}
                  onChange={(e) => setReqCircuito(e.target.value as "IMSS_MERQRY" | "ESPECIAL_CONTABILIDAD")}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-bold"
                >
                  <option value="IMSS_MERQRY">Nómina IMSS (Merqry)</option>
                  <option value="ESPECIAL_CONTABILIDAD">Efectivo Especial</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {reqCircuito === "IMSS_MERQRY" && (
                  <select
                    value={reqEsquema}
                    onChange={(e) => setReqEsquema(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-bold"
                  >
                    <option value="DESTAJO">Destajo por caja</option>
                    <option value="JORNAL">Jornal diario</option>
                    <option value="SUELDO_FIJO">Sueldo fijo</option>
                  </select>
                )}
                <input
                  value={reqJust}
                  onChange={(e) => setReqJust(e.target.value)}
                  placeholder="Justificación / módulo / cultivo (opcional)"
                  className="sm:col-span-2 rounded-xl border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewReq(false)}
                  className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-black"
                >
                  Enviar a Autorización
                </button>
              </div>
            </form>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y">
            {reqs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Aún no hay requisiciones registradas. Usa el botón verde de arriba para pedir vacantes.
              </div>
            ) : (
              reqs.map((r) => (
                <div key={r.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-black text-slate-900">{r.folio}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                          REQ_STYLE[r.estatus] || "bg-slate-100"
                        }`}
                      >
                        {REQ_LABEL[r.estatus] || r.estatus}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold">
                        {r.empresa_clave} · {r.circuito_pago === "ESPECIAL_CONTABILIDAD" ? "Efectivo Especial" : "IMSS"}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-slate-900">
                      {r.cantidad_vacantes} vacante(s) — {r.puesto_nombre} ({r.area_funcional})
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Solicitó: {r.solicitante_nombre}
                      {r.autorizado_por_nombre ? ` · Resolvió: ${r.autorizado_por_nombre}` : ""}
                      {r.justificacion ? ` · ${r.justificacion}` : ""}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {r.estatus === "PENDIENTE_AUTORIZACION" && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleReqEstatus(r.id, "AUTORIZADA")}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold"
                        >
                          Autorizar ✓
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReqEstatus(r.id, "RECHAZADA")}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-800 text-[11px] font-bold"
                        >
                          Rechazar
                        </button>
                      </>
                    )}
                    {r.estatus === "AUTORIZADA" && (
                      <button
                        type="button"
                        onClick={() => void handleReqEstatus(r.id, "EN_RECLUTAMIENTO")}
                        className="px-2.5 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-[11px] font-bold"
                      >
                        Pasar a Reclutamiento
                      </button>
                    )}
                    {(r.estatus === "AUTORIZADA" || r.estatus === "EN_RECLUTAMIENTO") && (
                      <button
                        type="button"
                        onClick={() => void handleReqEstatus(r.id, "CUBIERTA")}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-bold"
                      >
                        Marcar Cubierta
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PRÉSTAMOS F15 Y NO ADEUDO */}
      {tab === "prestamos" && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl p-3 border border-slate-200 bg-white">
              <div className="text-[11px] font-bold text-slate-500">Total préstamos</div>
              <div className="text-2xl font-black text-slate-900">{resumenPrest.total}</div>
            </div>
            <div className="rounded-xl p-3 border border-amber-300 bg-amber-50">
              <div className="text-[11px] font-bold text-amber-900">Por autorizar</div>
              <div className="text-2xl font-black text-amber-950">{resumenPrest.pendientes_autorizar}</div>
            </div>
            <div className="rounded-xl p-3 border border-sky-300 bg-sky-50">
              <div className="text-[11px] font-bold text-sky-900">Con saldo activo</div>
              <div className="text-2xl font-black text-sky-950">{resumenPrest.activos_con_saldo}</div>
            </div>
            <div className="rounded-xl p-3 border border-emerald-300 bg-emerald-50">
              <div className="text-[11px] font-bold text-emerald-900">Saldo total por cobrar</div>
              <div className="text-2xl font-black text-emerald-950">
                ${resumenPrest.saldo_total_por_cobrar_mxn.toLocaleString("es-MX")}
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowNewPrest((v) => !v)}
              className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              {showNewPrest ? "Cerrar formulario" : "Registrar Préstamo / Anticipo (F15)"}
            </button>
          </div>

          {showNewPrest && (
            <form
              onSubmit={handleCreatePrestamo}
              className="bg-amber-50/70 border-2 border-amber-300 rounded-2xl p-4 space-y-3 text-xs"
            >
              <h4 className="font-black text-amber-950">Nuevo Préstamo / Anticipo de Sueldo (Formato F15)</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2">
                <input
                  required
                  value={pNombre}
                  onChange={(e) => setPNombre(e.target.value)}
                  placeholder="Nombre completo del trabajador *"
                  className="md:col-span-2 rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold"
                />
                <select
                  value={pCircuito}
                  onChange={(e) => setPCircuito(e.target.value as "IMSS_MERQRY" | "ESPECIAL_CONTABILIDAD")}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-bold"
                >
                  <option value="IMSS_MERQRY">Nómina IMSS (Merqry)</option>
                  <option value="ESPECIAL_CONTABILIDAD">Efectivo Especial</option>
                </select>
                <input
                  type="number"
                  min={100}
                  step={50}
                  value={pMonto}
                  onChange={(e) => setPMonto(Number(e.target.value))}
                  placeholder="Monto MXN"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold"
                />
                <input
                  type="number"
                  min={1}
                  max={52}
                  value={pPlazo}
                  onChange={(e) => setPPlazo(Number(e.target.value))}
                  placeholder="Plazo semanas"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  value={pMotivo}
                  onChange={(e) => setPMotivo(e.target.value)}
                  placeholder="Motivo del préstamo (ej. Gasto médico familiar)"
                  className="flex-1 min-w-[220px] rounded-xl border border-slate-300 bg-white px-3 py-2"
                />
                <span className="text-[11px] font-bold text-amber-950">
                  Descuento estimado: ${(pMonto / Math.max(1, pPlazo)).toFixed(2)} / semana
                </span>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-black"
                >
                  Guardar Solicitud
                </button>
              </div>
            </form>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y">
            {prestamos.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Sin préstamos activos. Todos los trabajadores están libres para Carta de No Adeudo (F30).
              </div>
            ) : (
              prestamos.map((p) => (
                <div key={p.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-black text-slate-900">{p.folio}</span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-800 text-[10px] font-bold">
                        {PRESTAMO_LABEL[p.estatus] || p.estatus}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-bold">
                        {p.circuito_pago === "ESPECIAL_CONTABILIDAD" ? "Efectivo Especial" : "IMSS"}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-slate-900">{p.trabajador_nombre}</div>
                    <div className="text-[11px] text-slate-600">
                      Monto: <strong>${p.monto_solicitado_mxn.toLocaleString("es-MX")}</strong> · Desc. semanal:{" "}
                      <strong>${p.descuento_semanal_mxn.toLocaleString("es-MX")}</strong> · Saldo pendiente:{" "}
                      <strong className={p.saldo_pendiente_mxn > 0 ? "text-rose-700" : "text-emerald-700"}>
                        ${p.saldo_pendiente_mxn.toLocaleString("es-MX")}
                      </strong>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {p.estatus === "SOLICITADO" && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handlePrestamoAccion(p.id, "APROBAR")}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold"
                        >
                          Autorizar ✓
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePrestamoAccion(p.id, "RECHAZAR")}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-800 text-[11px] font-bold"
                        >
                          Rechazar
                        </button>
                      </>
                    )}
                    {(p.estatus === "APROBADO" || p.estatus === "ACTIVO_DESCONTANDO") && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handlePrestamoAccion(p.id, "ABONAR")}
                          className="px-2.5 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-[11px] font-bold"
                        >
                          Descontar 1 semana
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePrestamoAccion(p.id, "LIQUIDAR")}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white text-[11px] font-bold"
                        >
                          Liquidar (No Adeudo)
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
