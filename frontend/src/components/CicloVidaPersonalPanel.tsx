import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileWarning,
  UserMinus,
  UserPlus,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import type { TrabajadorLite } from "./AumentosFiniquitoExpedientePanel";
import type { EmpresaTropicalizada } from "./IndustriaMultiEmpresaPanel";

interface PuestoCatalogo {
  id: number;
  codigo: string;
  titulo: string;
  nombre_nivel: string;
  salario_minimo_diario: number;
  salario_maximo_diario: number;
}

interface OnboardingEtapa {
  id: string;
  etapa_codigo: string;
  etapa_nombre: string;
  completado: boolean;
  fecha_completado: string | null;
  observaciones: string | null;
}

interface MovimientoRow {
  id: string;
  tipo_movimiento: string;
  fecha_efectiva: string;
  valor_anterior: string | null;
  valor_nuevo: string;
  motivo: string;
}

interface IncidenciaRow {
  id: string;
  tipo_evento: string;
  fecha_inicio: string;
  fecha_fin: string | null;
  dias_afectados: number;
  folio_referencia: string | null;
  articulo_lft_o_reglamento: string | null;
  motivo_detalle: string;
  estatus: string;
}

interface ProcesoBaja {
  id: string;
  causa_baja: string;
  fecha_baja_efectiva: string;
  estatus_proceso: string;
  entrega_herramienta_epp: boolean;
  entrega_gafete_qr: boolean;
  no_adeudo_almacen_villas: boolean;
  baja_imss_o_cierre_circuito: boolean;
  entrevista_salida_realizada: boolean;
  firma_carta_renuncia_o_convenio: boolean;
  monto_finiquito_mxn: number | null;
  motivo_salida_entrevista: string | null;
  observaciones: string | null;
  cerrado_en: string | null;
}

interface ResumenCicloVida {
  trabajador: {
    relacion_id: string;
    numero_empleado: string;
    nombre_completo: string;
    curp: string;
    empresa_clave: string;
    circuito_pago: string;
    puesto_titulo: string;
    fecha_ingreso: string;
    fecha_baja: string | null;
    estatus: string;
    dias_antiguedad: number;
  };
  onboarding: {
    avance_pct: number;
    completadas: number;
    total: number;
    etapas: OnboardingEtapa[];
  };
  vacaciones_resumen: {
    derecho_anual_lft: number;
    dias_tomados: number;
    saldo_estimado: number;
  };
  movimientos: MovimientoRow[];
  incidencias_actas: IncidenciaRow[];
  proceso_baja: ProcesoBaja | null;
}

interface Props {
  session: AuthSession;
  trabajadores: TrabajadorLite[];
  empresas?: EmpresaTropicalizada[];
  mode: "alta_induccion" | "movimientos" | "incidencias" | "baja_formal";
  selectedRelId?: string;
  onRefreshPlantilla: () => Promise<void>;
}

export function CicloVidaPersonalPanel({
  session,
  trabajadores,
  empresas = [],
  mode,
  selectedRelId: controlledRelId,
  onRefreshPlantilla,
}: Props) {
  const [selectedRelId, setSelectedRelId] = useState(controlledRelId || "");
  const [puestos, setPuestos] = useState<PuestoCatalogo[]>([]);
  const [kardex, setKardex] = useState<ResumenCicloVida | null>(null);

  // Alta directa
  const [empClave, setEmpClave] = useState("NFA");
  const [circuito, setCircuito] = useState("IMSS_MERQRY");
  const [numEmp, setNumEmp] = useState("");
  const [curp, setCurp] = useState("");
  const [nombre, setNombre] = useState("");
  const [apPat, setApPat] = useState("");
  const [apMat, setApMat] = useState("");
  const [puestoAlta, setPuestoAlta] = useState("");
  const [moduloAlta, setModuloAlta] = useState("Módulo 1.1");

  // Movimiento
  const [movTipo, setMovTipo] = useState("CAMBIO_PUESTO");
  const [movValorAnt, setMovValorAnt] = useState("");
  const [movValorNvo, setMovValorNvo] = useState("");
  const [movPuestoId, setMovPuestoId] = useState("");
  const [movMotivo, setMovMotivo] = useState("");

  // Incidencia / Acta
  const [incTipo, setIncTipo] = useState("VACACIONES");
  const [incInicio, setIncInicio] = useState(new Date().toISOString().slice(0, 10));
  const [incFin, setIncFin] = useState(new Date().toISOString().slice(0, 10));
  const [incDias, setIncDias] = useState("1");
  const [incFolio, setIncFolio] = useState("");
  const [incArt, setIncArt] = useState("Reglamento Interior / Art. 47 LFT");
  const [incMotivo, setIncMotivo] = useState("");
  const [incTestigos, setIncTestigos] = useState("");
  const [incSyncEst, setIncSyncEst] = useState(false);

  // Proceso Baja
  const [bajaCausa, setBajaCausa] = useState("RENUNCIA_VOLUNTARIA");
  const [bajaFecha, setBajaFecha] = useState(new Date().toISOString().slice(0, 10));
  const [bajaEpp, setBajaEpp] = useState(false);
  const [bajaQr, setBajaQr] = useState(false);
  const [bajaNoAd, setBajaNoAd] = useState(false);
  const [bajaImss, setBajaImss] = useState(false);
  const [bajaEntr, setBajaEntr] = useState(false);
  const [bajaFirma, setBajaFirma] = useState(false);
  const [bajaMonto, setBajaMonto] = useState("");
  const [bajaMotivoEntr, setBajaMotivoEntr] = useState("");

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (controlledRelId) {
      setSelectedRelId(controlledRelId);
    } else if (!selectedRelId && trabajadores.length > 0) {
      setSelectedRelId(trabajadores[0].relacion_id);
    }
  }, [controlledRelId, trabajadores, selectedRelId]);

  const loadCatalogo = useCallback(async () => {
    try {
      const res = await apiRequest<{ items: PuestoCatalogo[] }>("/api/v1/rh/ciclo-vida/puestos-catalogo", {
        token: session.access_token,
      });
      setPuestos(res.items ?? []);
      if (!puestoAlta && res.items?.length) setPuestoAlta(String(res.items[0].id));
    } catch {
      // ignore
    }
  }, [session.access_token, puestoAlta]);

  const loadKardex = useCallback(
    async (rid: string) => {
      if (!rid) return;
      try {
        const data = await apiRequest<ResumenCicloVida>(`/api/v1/rh/ciclo-vida/${rid}/resumen`, {
          token: session.access_token,
        });
        setKardex(data);
        if (data.proceso_baja) {
          const b = data.proceso_baja;
          setBajaCausa(b.causa_baja);
          setBajaFecha(b.fecha_baja_efectiva);
          setBajaEpp(b.entrega_herramienta_epp);
          setBajaQr(b.entrega_gafete_qr);
          setBajaNoAd(b.no_adeudo_almacen_villas);
          setBajaImss(b.baja_imss_o_cierre_circuito);
          setBajaEntr(b.entrevista_salida_realizada);
          setBajaFirma(b.firma_carta_renuncia_o_convenio);
          setBajaMonto(b.monto_finiquito_mxn != null ? String(b.monto_finiquito_mxn) : "");
          setBajaMotivoEntr(b.motivo_salida_entrevista || "");
        } else {
          setBajaEpp(false);
          setBajaQr(false);
          setBajaNoAd(false);
          setBajaImss(false);
          setBajaEntr(false);
          setBajaFirma(false);
          setBajaMonto("");
          setBajaMotivoEntr("");
        }
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Error cargando expediente de ciclo de vida.");
      }
    },
    [session.access_token]
  );

  useEffect(() => {
    void loadCatalogo();
  }, [loadCatalogo]);

  useEffect(() => {
    if (selectedRelId) void loadKardex(selectedRelId);
  }, [selectedRelId, loadKardex]);

  const handleAltaDirecta = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<{ relacion_laboral_id: string; numero_empleado: string; clave_interna_qr: string }>(
        "/api/v1/rh/ciclo-vida/alta-directa",
        {
          method: "POST",
          token: session.access_token,
          body: {
            empresa_clave: empClave,
            circuito_pago: circuito,
            numero_empleado: numEmp.trim().toUpperCase(),
            curp: curp.trim().toUpperCase(),
            nombre: nombre.trim(),
            apellido_paterno: apPat.trim(),
            apellido_materno: apMat.trim() || null,
            puesto_nominal_id: puestoAlta ? Number(puestoAlta) : null,
            modulo_asignado: moduloAlta.trim() || "Módulo 1.1",
          },
        }
      );
      setMsg(`Trabajador ${res.numero_empleado} dado de alta (${res.clave_interna_qr}) con checklist de inducción inicializado.`);
      setNumEmp("");
      setCurp("");
      setNombre("");
      setApPat("");
      setApMat("");
      await onRefreshPlantilla();
      setSelectedRelId(res.relacion_laboral_id);
      await loadKardex(res.relacion_laboral_id);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error registrando alta de personal.");
    }
  };

  const handleToggleOnboarding = async (etapa: OnboardingEtapa) => {
    if (!selectedRelId) return;
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/rh/ciclo-vida/${selectedRelId}/onboarding`, {
        method: "PUT",
        token: session.access_token,
        body: { etapa_codigo: etapa.etapa_codigo, completado: !etapa.completado },
      });
      await loadKardex(selectedRelId);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error actualizando inducción.");
    }
  };

  const handleMovimiento = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRelId) return;
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/rh/ciclo-vida/${selectedRelId}/movimientos`, {
        method: "POST",
        token: session.access_token,
        body: {
          tipo_movimiento: movTipo,
          valor_anterior: movValorAnt.trim() || kardex?.trabajador.puesto_titulo || null,
          valor_nuevo: movValorNvo.trim(),
          puesto_nuevo_id: movPuestoId ? Number(movPuestoId) : null,
          motivo: movMotivo.trim(),
        },
      });
      setMsg("Movimiento de personal registrado en el Kardex con auditoría.");
      setMovValorAnt("");
      setMovValorNvo("");
      setMovPuestoId("");
      setMovMotivo("");
      await onRefreshPlantilla();
      await loadKardex(selectedRelId);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error registrando movimiento.");
    }
  };

  const handleIncidencia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRelId) return;
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/rh/ciclo-vida/${selectedRelId}/incidencias`, {
        method: "POST",
        token: session.access_token,
        body: {
          tipo_evento: incTipo,
          fecha_inicio: incInicio,
          fecha_fin: incFin || null,
          dias_afectados: Number(incDias),
          folio_referencia: incFolio.trim() || null,
          articulo_lft_o_reglamento: incArt.trim() || null,
          motivo_detalle: incMotivo.trim(),
          testigos: incTestigos.trim() || null,
          actualizar_estatus_trabajador: incSyncEst,
        },
      });
      setMsg(`Evento ${incTipo} registrado en el historial laboral.`);
      setIncFolio("");
      setIncMotivo("");
      setIncTestigos("");
      await onRefreshPlantilla();
      await loadKardex(selectedRelId);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error registrando incidencia/acta.");
    }
  };

  const downloadPdf = async (url: string, filename: string) => {
    try {
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!resp.ok) throw new Error("No se pudo generar el PDF.");
      const blob = await resp.blob();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = filename;
      link.click();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error descargando PDF.");
    }
  };

  const handleGuardarBaja = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRelId) return;
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/rh/ciclo-vida/${selectedRelId}/baja`, {
        method: "POST",
        token: session.access_token,
        body: {
          causa_baja: bajaCausa,
          fecha_baja_efectiva: bajaFecha,
          entrega_herramienta_epp: bajaEpp,
          entrega_gafete_qr: bajaQr,
          no_adeudo_almacen_villas: bajaNoAd,
          baja_imss_o_cierre_circuito: bajaImss,
          entrevista_salida_realizada: bajaEntr,
          firma_carta_renuncia_o_convenio: bajaFirma,
          monto_finiquito_mxn: bajaMonto ? Number(bajaMonto) : null,
          motivo_salida_entrevista: bajaMotivoEntr.trim() || null,
        },
      });
      setMsg("Checklist de liberación y proceso de baja guardado.");
      await loadKardex(selectedRelId);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error guardando proceso de baja.");
    }
  };

  const handleEjecutarBaja = async () => {
    if (!selectedRelId) return;
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<{ numero_empleado: string; fecha_baja: string }>(
        `/api/v1/rh/ciclo-vida/${selectedRelId}/baja/ejecutar`,
        { method: "POST", token: session.access_token }
      );
      setMsg(`Baja formal ejecutada para ${res.numero_empleado} con fecha ${res.fecha_baja}.`);
      await onRefreshPlantilla();
      await loadKardex(selectedRelId);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error ejecutando baja definitiva.");
    }
  };

  return (
    <div className="space-y-4">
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

      {/* Selector global del trabajador + Kardex 360° */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-extrabold text-slate-800">Trabajador en procedimiento:</label>
          <select
            value={selectedRelId}
            onChange={(e) => setSelectedRelId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold bg-white min-w-[260px]"
          >
            {trabajadores.map((t) => (
              <option key={t.relacion_id} value={t.relacion_id}>
                {t.numero_empleado} · {t.nombre_completo} ({t.empresa_clave})
              </option>
            ))}
          </select>
        </div>

        {kardex && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] bg-slate-50 rounded-xl p-3 border border-slate-200">
            <div>
              <span className="text-slate-500 block">Estatus / Circuito</span>
              <strong className="text-slate-900">{kardex.trabajador.estatus}</strong>{" "}
              <span className="text-emerald-700 font-bold">({kardex.trabajador.circuito_pago})</span>
            </div>
            <div>
              <span className="text-slate-500 block">Puesto Actual</span>
              <strong className="text-slate-900">{kardex.trabajador.puesto_titulo}</strong>
            </div>
            <div>
              <span className="text-slate-500 block">Antigüedad</span>
              <strong className="text-slate-900">
                {kardex.trabajador.dias_antiguedad} días (desde {kardex.trabajador.fecha_ingreso})
              </strong>
            </div>
            <div>
              <span className="text-slate-500 block">Inducción / Alta</span>
              <strong className="text-emerald-800">
                {kardex.onboarding.avance_pct}% ({kardex.onboarding.completadas}/{kardex.onboarding.total})
              </strong>
            </div>
            <div>
              <span className="text-slate-500 block">Vacaciones LFT</span>
              <strong className="text-slate-900">
                Saldo: {kardex.vacaciones_resumen.saldo_estimado} / {kardex.vacaciones_resumen.derecho_anual_lft} d
              </strong>
            </div>
          </div>
        )}
      </div>

      {/* MODO 1: ALTA DIRECTA + CHECKLIST DE INDUCCION / ONBOARDING */}
      {mode === "alta_induccion" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form onSubmit={handleAltaDirecta} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-emerald-700" />
              Contratación / Alta Directa de Personal
            </h3>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <select value={empClave} onChange={(e) => setEmpClave(e.target.value)} className="rounded-lg border px-2.5 py-1.5 bg-white">
                {empresas.length > 0 ? (
                  empresas.map((em) => (
                    <option key={em.empresa_clave} value={em.empresa_clave}>
                      {em.empresa_clave} · {em.industria_codigo}
                    </option>
                  ))
                ) : (
                  <>
                    <option value="NFA">NFA (Natura Farms)</option>
                    <option value="BIO">BIO (Bioberries)</option>
                  </>
                )}
              </select>
              <select value={circuito} onChange={(e) => setCircuito(e.target.value)} className="rounded-lg border px-2.5 py-1.5 bg-white">
                <option value="IMSS_MERQRY">IMSS / Merqry</option>
                <option value="ESPECIAL_CONTABILIDAD">Especial / Efectivo</option>
              </select>
              <input value={numEmp} onChange={(e) => setNumEmp(e.target.value)} placeholder="No. Empleado (ej. NFA-2026-099)" required className="rounded-lg border px-2.5 py-1.5" />
              <input value={curp} onChange={(e) => setCurp(e.target.value.toUpperCase())} maxLength={18} placeholder="CURP 18 caracteres" required className="rounded-lg border px-2.5 py-1.5 font-mono" />
              <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre(s)" required className="rounded-lg border px-2.5 py-1.5" />
              <input value={apPat} onChange={(e) => setApPat(e.target.value)} placeholder="Apellido Paterno" required className="rounded-lg border px-2.5 py-1.5" />
              <input value={apMat} onChange={(e) => setApMat(e.target.value)} placeholder="Apellido Materno" className="rounded-lg border px-2.5 py-1.5" />
              <input
                value={moduloAlta}
                onChange={(e) => setModuloAlta(e.target.value)}
                placeholder={
                  empresas.find((em) => em.empresa_clave === empClave)?.etiqueta_unidad_efectiva ||
                  "Unidad Operativa / Área"
                }
                className="rounded-lg border px-2.5 py-1.5"
              />
              <select value={puestoAlta} onChange={(e) => setPuestoAlta(e.target.value)} className="col-span-2 rounded-lg border px-2.5 py-1.5 bg-white">
                {puestos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.titulo} ({p.nombre_nivel} · ${p.salario_minimo_diario}–${p.salario_maximo_diario}/día)
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="w-full py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold">
              Registrar Alta, Generar Gafete QR e Iniciar Inducción
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-emerald-700" />
                Checklist de Inducción y Onboarding ({kardex?.onboarding.avance_pct ?? 0}%)
              </h3>
            </div>
            <div className="space-y-1.5">
              {(kardex?.onboarding.etapas ?? []).map((et) => (
                <label
                  key={et.etapa_codigo}
                  className={`flex items-center justify-between p-2 rounded-xl border text-xs cursor-pointer transition ${
                    et.completado ? "bg-emerald-50 border-emerald-200" : "bg-slate-50 border-slate-200"
                  }`}
                >
                  <span className="flex items-center gap-2 font-semibold text-slate-800">
                    <input
                      type="checkbox"
                      checked={et.completado}
                      onChange={() => void handleToggleOnboarding(et)}
                      className="rounded accent-emerald-700"
                    />
                    {et.etapa_nombre}
                  </span>
                  <span className="text-[10px] font-bold text-slate-500">
                    {et.completado ? "COMPLETADO" : "PENDIENTE"}
                  </span>
                </label>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODO 2: MOVIMIENTOS DE PERSONAL */}
      {mode === "movimientos" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form onSubmit={handleMovimiento} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4 text-emerald-700" />
              Registrar Movimiento / Promoción / Renovación
            </h3>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <select value={movTipo} onChange={(e) => setMovTipo(e.target.value)} className="col-span-2 rounded-lg border px-2.5 py-1.5 bg-white">
                <option value="CAMBIO_PUESTO">Cambio de Puesto</option>
                <option value="PROMOCION">Promoción / Ascenso</option>
                <option value="TRANSFERENCIA_MODULO">Transferencia de Módulo / Invernadero</option>
                <option value="RENOVACION_CONTRATO">Renovación de Contrato de Temporada</option>
                <option value="REINGRESO_TEMPORADA">Reingreso de Temporada</option>
                <option value="CAMBIO_CIRCUITO">Cambio de Circuito de Pago</option>
              </select>
              <input value={movValorAnt} onChange={(e) => setMovValorAnt(e.target.value)} placeholder="Situación anterior (opcional)" className="rounded-lg border px-2.5 py-1.5" />
              <input value={movValorNvo} onChange={(e) => setMovValorNvo(e.target.value)} placeholder="Nuevo puesto / módulo / vigencia" required className="rounded-lg border px-2.5 py-1.5" />
              <select value={movPuestoId} onChange={(e) => setMovPuestoId(e.target.value)} className="col-span-2 rounded-lg border px-2.5 py-1.5 bg-white">
                <option value="">-- Mantener puesto nominal actual --</option>
                {puestos.map((p) => (
                  <option key={p.id} value={p.id}>
                    Actualizar puesto a: {p.titulo} ({p.nombre_nivel})
                  </option>
                ))}
              </select>
              <input value={movMotivo} onChange={(e) => setMovMotivo(e.target.value)} placeholder="Motivo / justificación del movimiento" required className="col-span-2 rounded-lg border px-2.5 py-1.5" />
            </div>
            <button type="submit" className="w-full py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold">
              Guardar Movimiento en Kardex
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900">Historial de Movimientos</h3>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {(kardex?.movimientos ?? []).map((m) => (
                <div key={m.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                  <div className="flex justify-between font-bold text-slate-900">
                    <span>{m.tipo_movimiento}</span>
                    <span className="text-slate-500">{m.fecha_efectiva}</span>
                  </div>
                  <div className="text-emerald-800 font-semibold">
                    {m.valor_anterior ? `${m.valor_anterior} → ` : ""}
                    {m.valor_nuevo}
                  </div>
                  <div className="text-[11px] text-slate-600">{m.motivo}</div>
                </div>
              ))}
              {(kardex?.movimientos ?? []).length === 0 && (
                <p className="text-xs text-slate-500 py-4 text-center">Sin movimientos registrados aún.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODO 3: INCIDENCIAS, VACACIONES, INCAPACIDADES IMSS Y ACTAS ADMINISTRATIVAS */}
      {mode === "incidencias" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form onSubmit={handleIncidencia} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <FileWarning className="w-4 h-4 text-amber-600" />
              Registrar Vacaciones, Incapacidad IMSS, Permiso o Acta Administrativa
            </h3>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <select value={incTipo} onChange={(e) => setIncTipo(e.target.value)} className="col-span-2 rounded-lg border px-2.5 py-1.5 bg-white">
                <option value="VACACIONES">Vacaciones (LFT Vacaciones Dignas)</option>
                <option value="INCAPACIDAD_IMSS">Incapacidad IMSS (ST-7 / Enfermedad / Riesgo)</option>
                <option value="PERMISO_CON_GOCE">Permiso con Goce de Sueldo</option>
                <option value="PERMISO_SIN_GOCE">Permiso sin Goce de Sueldo</option>
                <option value="FALTA_INJUSTIFICADA">Falta Injustificada</option>
                <option value="AMONESTACION_VERBAL">Amonestación Verbal / Escrita</option>
                <option value="ACTA_ADMINISTRATIVA">Acta Administrativa Formal</option>
                <option value="SUSPENSION_DISCIPLINARIA">Suspensión Disciplinaria (Art. 423 LFT)</option>
              </select>
              <input type="date" value={incInicio} onChange={(e) => setIncInicio(e.target.value)} className="rounded-lg border px-2.5 py-1.5" />
              <input type="date" value={incFin} onChange={(e) => setIncFin(e.target.value)} className="rounded-lg border px-2.5 py-1.5" />
              <input type="number" step="0.5" value={incDias} onChange={(e) => setIncDias(e.target.value)} placeholder="Días" className="rounded-lg border px-2.5 py-1.5" />
              <input value={incFolio} onChange={(e) => setIncFolio(e.target.value)} placeholder="Folio IMSS / Acta (opcional)" className="rounded-lg border px-2.5 py-1.5" />
              <input value={incArt} onChange={(e) => setIncArt(e.target.value)} placeholder="Fundamento LFT / Reglamento" className="col-span-2 rounded-lg border px-2.5 py-1.5" />
              <textarea value={incMotivo} onChange={(e) => setIncMotivo(e.target.value)} rows={2} required placeholder="Descripción detallada de hechos o motivo..." className="col-span-2 rounded-lg border px-2.5 py-1.5" />
              <input value={incTestigos} onChange={(e) => setIncTestigos(e.target.value)} placeholder="Testigos (si es Acta Administrativa)" className="col-span-2 rounded-lg border px-2.5 py-1.5" />
              <label className="col-span-2 flex items-center gap-2 text-[11px] font-semibold text-slate-700">
                <input type="checkbox" checked={incSyncEst} onChange={(e) => setIncSyncEst(e.target.checked)} />
                Actualizar automáticamente estatus del trabajador (INCAPACIDAD / SUSPENDIDO)
              </label>
            </div>
            <button type="submit" className="w-full py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold">
              Registrar Incidencia / Acta en Expediente
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900">Historial de Incidencias y Actas (+ PDF)</h3>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {(kardex?.incidencias_actas ?? []).map((i) => (
                <div key={i.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900">
                      {i.tipo_evento} · {i.dias_afectados} d ({i.fecha_inicio})
                    </div>
                    <div className="text-[11px] text-slate-600">{i.motivo_detalle}</div>
                    {i.folio_referencia && <div className="text-[10px] font-mono text-slate-500">Folio: {i.folio_referencia}</div>}
                  </div>
                  <button
                    onClick={() =>
                      void downloadPdf(
                        `/api/v1/rh/ciclo-vida/incidencias/${i.id}/pdf`,
                        `${i.tipo_evento}_${kardex?.trabajador.numero_empleado}.pdf`
                      )
                    }
                    className="px-2 py-1 rounded-lg bg-slate-800 text-white text-[10px] font-bold inline-flex items-center gap-1 shrink-0"
                  >
                    <Download className="w-3 h-3" /> PDF
                  </button>
                </div>
              ))}
              {(kardex?.incidencias_actas ?? []).length === 0 && (
                <p className="text-xs text-slate-500 py-4 text-center">Sin incidencias ni actas registradas.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODO 4: PROCESO FORMAL DE BAJA, NO ADEUDO Y EJECUCION */}
      {mode === "baja_formal" && (
        <form onSubmit={handleGuardarBaja} className="bg-white rounded-2xl border border-rose-200 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs sm:text-sm font-extrabold text-rose-950 flex items-center gap-2">
              <UserMinus className="w-4 h-4 text-rose-700" />
              Procedimiento Formal de Baja, Liberación (No Adeudo) y Entrevista de Salida
            </h3>
            {kardex?.proceso_baja && (
              <span className="px-2.5 py-1 rounded-full text-[11px] font-black bg-rose-100 text-rose-900">
                ESTATUS PROCESO: {kardex.proceso_baja.estatus_proceso}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <select value={bajaCausa} onChange={(e) => setBajaCausa(e.target.value)} className="rounded-lg border px-2.5 py-1.5 bg-white">
              <option value="RENUNCIA_VOLUNTARIA">Renuncia Voluntaria</option>
              <option value="TERMINO_TEMPORADA">Término de Temporada / Obra</option>
              <option value="DESPIDO_JUSTIFICADO">Rescisión Justificada (Art. 47 LFT)</option>
              <option value="DESPIDO_INJUSTIFICADO">Despido Injustificado</option>
              <option value="ABANDONO_EMPLEO">Abandono de Empleo</option>
              <option value="MUTUO_ACUERDO">Convenio de Mutuo Acuerdo</option>
            </select>
            <input type="date" value={bajaFecha} onChange={(e) => setBajaFecha(e.target.value)} className="rounded-lg border px-2.5 py-1.5" />
            <input type="number" step="0.01" value={bajaMonto} onChange={(e) => setBajaMonto(e.target.value)} placeholder="Monto Finiquito LFT (MXN)" className="rounded-lg border px-2.5 py-1.5" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
            {[
              { label: "Entrega de Herramienta, Tijeras y EPP", val: bajaEpp, set: setBajaEpp },
              { label: "Entrega de Gafete QR de Asistencia", val: bajaQr, set: setBajaQr },
              { label: "Carta No Adeudo Almacén / Comedor / Villas", val: bajaNoAd, set: setBajaNoAd },
              { label: "Baja IMSS (IDSE/Merqry) o Cierre Especial", val: bajaImss, set: setBajaImss },
              { label: "Entrevista de Salida Realizada", val: bajaEntr, set: setBajaEntr },
              { label: "Firma Carta Renuncia / Convenio (en fecha real)", val: bajaFirma, set: setBajaFirma },
            ].map((item) => (
              <label key={item.label} className="flex items-center gap-2 p-2.5 rounded-xl border bg-slate-50 font-semibold text-slate-800 cursor-pointer">
                <input type="checkbox" checked={item.val} onChange={(e) => item.set(e.target.checked)} className="accent-rose-700" />
                {item.label}
              </label>
            ))}
          </div>

          <input
            value={bajaMotivoEntr}
            onChange={(e) => setBajaMotivoEntr(e.target.value)}
            placeholder="Motivo real de salida / retroalimentación entrevista de salida..."
            className="w-full rounded-lg border px-3 py-2 text-xs"
          />

          <div className="flex flex-wrap gap-2">
            <button type="submit" className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-extrabold">
              1. Guardar Checklist de Liberación
            </button>
            <button
              type="button"
              onClick={() => void handleEjecutarBaja()}
              className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
            >
              <AlertTriangle className="w-3.5 h-3.5" /> 2. Confirmar y Ejecutar Baja Formal
            </button>
            {kardex?.proceso_baja && (
              <button
                type="button"
                onClick={() =>
                  void downloadPdf(
                    `/api/v1/rh/ciclo-vida/${selectedRelId}/baja/constancia-pdf`,
                    `Constancia_Baja_NoAdeudo_${kardex.trabajador.numero_empleado}.pdf`
                  )
                }
                className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Descargar Constancia No Adeudo PDF
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
