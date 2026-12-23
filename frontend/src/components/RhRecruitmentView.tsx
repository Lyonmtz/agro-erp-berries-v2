import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Award,
  BadgeDollarSign,
  Brain,
  Briefcase,
  CheckCircle2,
  Download,
  Eye,
  FileSignature,
  FileText,
  GraduationCap,
  History,
  QrCode,
  RefreshCw,
  Save,
  Upload,
  UserCheck,
  Users,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import { exportObjectsToCsv } from "../utils/exportCsv";
import { PersonalTabuladorPanel } from "./PersonalTabuladorPanel";
import { RhCapacitacionPanel } from "./RhCapacitacionPanel";
import { RhEntrevistasPerfilesPanel } from "./RhEntrevistasPerfilesPanel";
import { RhImportadoresPanel } from "./RhImportadoresPanel";
import { RhPerfilesPuestoPanel } from "./RhPerfilesPuestoPanel";
import { RhPsicometriaPanel } from "./RhPsicometriaPanel";
import { RhBancoVipVillas2027Panel } from "./RhBancoVipVillas2027Panel";
import { RhRankingCosechadores2026Panel } from "./RhRankingCosechadores2026Panel";
import { RhVacacionesSaldosPanel } from "./RhVacacionesSaldosPanel";
import { SectionGuide } from "./ui/UxHelpers";

interface Props {
  session: AuthSession;
  requestedSubTab?: string;
  navNonce?: number;
}

interface CanalMetrica {
  canal_origen: string;
  total_solicitudes: number;
  nuevos: number;
  en_seleccion: number;
  aprobados_proceso: number;
  contratados: number;
  descartados: number;
  tasa_contratacion_pct: number;
}

interface SolicitudItem {
  id: string;
  folio: string;
  empresa_preferida: string;
  nombre_completo: string;
  telefono: string;
  area_interes: string;
  puesto_codigo: string;
  puesto_nombre: string;
  canal_origen: string;
  esquema_pago_propuesto: string;
  estado: string;
  curp?: string | null;
  escolaridad?: string | null;
  requiere_transporte?: boolean;
  requiere_villas?: boolean;
  disponibilidad?: string | null;
  experiencia_berries?: string | null;
  perfil_evaluacion_json?: Record<string, unknown>;
  es_reingreso?: boolean;
  alerta_reingreso?: string | null;
  periodo_clave?: string;
  creado_en: string;
}

interface PruebaEval {
  prueba_id: number;
  codigo: string;
  nombre: string;
  ponderacion_maxima: number;
  puntaje_minimo_aprobatorio: number;
  obligatorio: boolean;
  puntaje_global_minimo_area: number;
  calificacion: number | null;
  resultado: string;
  observaciones: string | null;
}

interface ExpedienteDoc {
  id: string;
  tipo_documento: string;
  estatus: string;
  obligatorio_segun_esquema: boolean;
  ruta_archivo: string | null;
  observaciones: string | null;
}

interface DocEmitido {
  id: string;
  codigo_plantilla: string;
  version_plantilla: number;
  titulo_documento: string;
  formato_descarga: string;
  sha256_snapshot: string;
  emitido_en: string;
}

interface SolicitudDetalle {
  solicitud: SolicitudItem;
  bateria_evaluacion: {
    area_funcional: string;
    puntaje_total: number;
    puntaje_global_minimo_area: number;
    obligatorias_faltantes_o_reprobadas: string[];
    bateria_aprobada: boolean;
    pruebas: PruebaEval[];
  };
  expediente_documentos: ExpedienteDoc[];
  documentos_emitidos: DocEmitido[];
}

interface PlantillaRh {
  id: string;
  codigo_plantilla: string;
  nombre: string;
  categoria: string;
  empresa_aplicable: string;
  esquema_aplicable: string;
  contenido_texto: string;
  version_num: number;
  vigente_desde: string;
  vigente_hasta: string | null;
  activo: boolean;
  motivo_cambio: string;
  fuente_documento: string | null;
}

type SubView = "pipeline" | "vip2027" | "ranking2026" | "vacaciones" | "importar" | "psicometria" | "entrevistas" | "perfiles" | "personal" | "capacitacion" | "presupuestos" | "plantillas";

const DOC_STATUSES = ["PENDIENTE", "RECIBIDO", "VALIDADO", "NO_APLICA"] as const;
const ESTADOS = [
  "NUEVO",
  "EN_SELECCION",
  "PRUEBAS_APROBADAS",
  "DOCUMENTACION",
  "CONTRATADO",
  "DESCARTADO",
] as const;

export function RhRecruitmentView({ session, requestedSubTab, navNonce }: Props) {
  const [subView, setSubView] = useState<SubView>("pipeline");

  useEffect(() => {
    if (
      requestedSubTab &&
      ([
        "pipeline",
        "vip2027",
        "ranking2026",
        "vacaciones",
        "importar",
        "psicometria",
        "entrevistas",
        "perfiles",
        "personal",
        "capacitacion",
        "presupuestos",
        "plantillas",
      ] as const).includes(requestedSubTab as SubView)
    ) {
      setSubView(requestedSubTab as SubView);
    }
  }, [requestedSubTab, navNonce]);
  const [canales, setCanales] = useState<CanalMetrica[]>([]);
  const [solicitudes, setSolicitudes] = useState<SolicitudItem[]>([]);
  const [filterArea, setFilterArea] = useState("");
  const [filterEstado, setFilterEstado] = useState("");
  const [filterCanal, setFilterCanal] = useState("");
  const [searchQ, setSearchQ] = useState("");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<SolicitudDetalle | null>(null);
  const [scores, setScores] = useState<Record<string, string>>({});

  // Paquete documental y contratacion
  const [selectedDocCodes, setSelectedDocCodes] = useState<string[]>([
    "DOC_CARTA_COMPROMISO",
    "DOC_RESP_INOCUIDAD",
    "DOC_RESP_EPP_HERR",
    "DOC_AVISO_PRIVACIDAD",
  ]);
  const [genEmpresa, setGenEmpresa] = useState<"NFA" | "BIO">("NFA");
  const [genModulo, setGenModulo] = useState("Módulo 1.1");
  const [genEsquema, setGenEsquema] = useState("DESTAJO");
  const [genTarifa, setGenTarifa] = useState("$28.00 MXN/caja (mínimo semanal $2,350.00)");
  const [hireNumEmp, setHireNumEmp] = useState("EMP-2026-");

  // Plantillas legales
  const [plantillas, setPlantillas] = useState<PlantillaRh[]>([]);
  const [markers, setMarkers] = useState<string[]>([]);
  const [activeTpl, setActiveTpl] = useState<PlantillaRh | null>(null);
  const [editBody, setEditBody] = useState("");
  const [editMotivo, setEditMotivo] = useState("");
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [tplHistory, setTplHistory] = useState<PlantillaRh[]>([]);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadPipeline = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (filterArea) params.set("area", filterArea);
      if (filterEstado) params.set("estado", filterEstado);
      if (filterCanal) params.set("canal_origen", filterCanal);
      if (searchQ.trim()) params.set("q", searchQ.trim());

      const [met, sols] = await Promise.all([
        apiRequest<{ canales: CanalMetrica[] }>("/api/v1/rh/metricas-canales", {
          token: session.access_token,
        }),
        apiRequest<{ items: SolicitudItem[] }>(`/api/v1/rh/solicitudes?${params.toString()}`, {
          token: session.access_token,
        }),
      ]);
      setCanales(met.canales ?? []);
      setSolicitudes(sols.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando solicitudes RH.");
    }
  }, [session.access_token, filterArea, filterEstado, filterCanal, searchQ]);

  const loadDetalle = useCallback(
    async (id: string) => {
      try {
        const res = await apiRequest<SolicitudDetalle>(`/api/v1/rh/solicitudes/${id}`, {
          token: session.access_token,
        });
        setDetalle(res);
        const initialScores: Record<string, string> = {};
        for (const p of res.bateria_evaluacion.pruebas) {
          initialScores[p.codigo] = p.calificacion !== null ? String(p.calificacion) : "";
        }
        setScores(initialScores);
        setGenEsquema(res.solicitud.esquema_pago_propuesto || "JORNAL");
        if (res.solicitud.empresa_preferida === "BIO") setGenEmpresa("BIO");
        else setGenEmpresa("NFA");
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Error cargando detalle de candidato.");
      }
    },
    [session.access_token]
  );

  const loadPlantillas = useCallback(async () => {
    try {
      const res = await apiRequest<{
        marcadores_soportados: string[];
        items: PlantillaRh[];
      }>("/api/v1/rh/plantillas", { token: session.access_token });
      setPlantillas(res.items ?? []);
      setMarkers(res.marcadores_soportados ?? []);
      if (!activeTpl && res.items?.length) {
        setActiveTpl(res.items[0]);
        setEditBody(res.items[0].contenido_texto);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando plantillas legales.");
    }
  }, [session.access_token, activeTpl]);

  useEffect(() => {
    void loadPipeline();
    void loadPlantillas();
  }, [loadPipeline, loadPlantillas]);

  useEffect(() => {
    if (selectedId) void loadDetalle(selectedId);
  }, [selectedId, loadDetalle]);

  const handleSaveEvaluaciones = async () => {
    if (!detalle) return;
    setErr(null);
    setMsg(null);
    const payload = detalle.bateria_evaluacion.pruebas
      .filter((p) => scores[p.codigo] !== "" && scores[p.codigo] !== undefined)
      .map((p) => ({
        prueba_codigo: p.codigo,
        calificacion: Number(scores[p.codigo]),
      }));
    if (!payload.length) return;
    try {
      await apiRequest(`/api/v1/rh/candidatos/${detalle.solicitud.id}/evaluaciones`, {
        method: "POST",
        token: session.access_token,
        body: { evaluaciones: payload },
      });
      setMsg("Evaluaciones P1–A3 guardadas correctamente.");
      await loadDetalle(detalle.solicitud.id);
      await loadPipeline();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error guardando evaluaciones.");
    }
  };

  const handleChangeEstado = async (nuevoEstado: string) => {
    if (!detalle) return;
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/rh/candidatos/${detalle.solicitud.id}/estado`, {
        method: "PATCH",
        token: session.access_token,
        body: { nuevo_estado: nuevoEstado },
      });
      setMsg(`Estado actualizado a ${nuevoEstado}.`);
      await loadDetalle(detalle.solicitud.id);
      await loadPipeline();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "No fue posible cambiar el estado.");
    }
  };

  const handleUpdateDoc = async (tipoDocumento: string, estatus: string) => {
    if (!detalle) return;
    setErr(null);
    try {
      await apiRequest(`/api/v1/rh/candidatos/${detalle.solicitud.id}/documentos`, {
        method: "PUT",
        token: session.access_token,
        body: { tipo_documento: tipoDocumento, estatus },
      });
      await loadDetalle(detalle.solicitud.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error actualizando documento.");
    }
  };

  const handleGenerarPaquete = async () => {
    if (!detalle || !selectedDocCodes.length) return;
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/rh/candidatos/${detalle.solicitud.id}/generar-documentos`, {
        method: "POST",
        token: session.access_token,
        body: {
          codigos_plantilla: selectedDocCodes,
          empresa_clave: genEmpresa,
          modulo_asignado: genModulo,
          esquema_pago: genEsquema,
          salario_o_tarifa: genTarifa,
          formato_descarga: "DOCX",
        },
      });
      setMsg(`Paquete documental (${selectedDocCodes.length} archivos) generado con snapshot inmutable.`);
      await loadDetalle(detalle.solicitud.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error generando paquete documental.");
    }
  };

  const handleDownloadEmitido = async (doc: DocEmitido, formato: "DOCX" | "PDF") => {
    try {
      const resp = await fetch(
        `/api/v1/rh/documentos-emitidos/${doc.id}/descargar?formato=${formato}`,
        { headers: { Authorization: `Bearer ${session.access_token}` } }
      );
      if (!resp.ok) throw new Error("Error descargando documento.");
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${doc.codigo_plantilla}_v${doc.version_plantilla}.${formato.toLowerCase()}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error en descarga.");
    }
  };

  const handleContratar = async () => {
    if (!detalle || !hireNumEmp.trim()) return;
    setErr(null);
    setMsg(null);
    try {
      const res = await apiRequest<{ numero_empleado: string; circuito_pago: string }>(
        `/api/v1/rh/candidatos/${detalle.solicitud.id}/contratar`,
        {
          method: "POST",
          token: session.access_token,
          body: {
            empresa_clave: genEmpresa,
            numero_empleado: hireNumEmp.trim(),
            esquema_pago: genEsquema,
          },
        }
      );
      setMsg(
        `Candidato contratado como ${res.numero_empleado} (circuito ${res.circuito_pago}).`
      );
      await loadDetalle(detalle.solicitud.id);
      await loadPipeline();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error al contratar candidato.");
    }
  };

  const handleSelectPlantilla = (pl: PlantillaRh) => {
    setActiveTpl(pl);
    setEditBody(pl.contenido_texto);
    setEditMotivo("");
    setPreviewText(null);
    setTplHistory([]);
  };

  const handleInsertMarker = (marker: string) => {
    setEditBody((prev) => `${prev}{{${marker}}}`);
  };

  const handlePreviewTpl = async () => {
    if (!activeTpl) return;
    try {
      const res = await apiRequest<{ contenido_renderizado: string }>(
        `/api/v1/rh/plantillas/${activeTpl.id}/vista-previa`,
        { method: "POST", token: session.access_token, body: { variables: {} } }
      );
      setPreviewText(res.contenido_renderizado);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error en vista previa.");
    }
  };

  const handleLoadHistory = async () => {
    if (!activeTpl) return;
    try {
      const res = await apiRequest<{ historial: PlantillaRh[] }>(
        `/api/v1/rh/plantillas/${activeTpl.codigo_plantilla}/historial`,
        { token: session.access_token }
      );
      setTplHistory(res.historial ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando historial.");
    }
  };

  const handleSaveNewVersion = async () => {
    if (!activeTpl || editMotivo.trim().length < 4) {
      setErr("Indica el motivo del cambio (mínimo 4 caracteres) para generar una nueva versión.");
      return;
    }
    setErr(null);
    setMsg(null);
    try {
      const res = await apiRequest<{ nueva_version: PlantillaRh }>(
        `/api/v1/rh/plantillas/${activeTpl.id}/nueva-version`,
        {
          method: "PUT",
          token: session.access_token,
          body: {
            contenido_texto: editBody,
            motivo_cambio: editMotivo.trim(),
          },
        }
      );
      setMsg(
        `Plantilla ${res.nueva_version.codigo_plantilla} actualizada a v${res.nueva_version.version_num} (documentos previos intactos).`
      );
      setActiveTpl(res.nueva_version);
      setEditMotivo("");
      await loadPlantillas();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error versionando plantilla.");
    }
  };

  const [syncingBuzon, setSyncingBuzon] = useState(false);

  const handleSyncBuzonWeb = async () => {
    setSyncingBuzon(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiRequest<{
        descargadas: number;
        pendientes_restantes: number;
        mensaje: string;
        errores?: string[];
      }>("/api/v1/rh/buzon/sincronizar", {
        method: "POST",
        token: session.access_token,
      });
      if (res.errores && res.errores.length > 0 && res.descargadas === 0) {
        setErr(res.mensaje);
      } else {
        setMsg(res.mensaje);
      }
      if (res.descargadas > 0) {
        await loadPipeline();
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error sincronizando Buzón Web 24/7.");
    } finally {
      setSyncingBuzon(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-2xl p-4 shadow-sm border border-slate-200">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-emerald-950 flex items-center gap-2">
            <Users className="w-5 h-5 text-emerald-700" />
            RH, Reclutamiento QR y Plantillas Documentales
          </h2>
          <p className="text-xs text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
            <span>
              Portal 24/7:{" "}
              <a
                href="https://nfamexico.com/reclutamiento/"
                target="_blank"
                rel="noreferrer"
                className="text-emerald-700 font-bold underline"
              >
                nfamexico.com/reclutamiento
              </a>
            </span>
            <button
              type="button"
              onClick={() => void handleSyncBuzonWeb()}
              disabled={syncingBuzon}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 text-sky-800 border border-sky-200 hover:bg-sky-100 font-bold text-[11px] disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingBuzon ? "animate-spin" : ""}`} />
              {syncingBuzon ? "Sincronizando..." : "Sincronizar Buzón 24/7"}
            </button>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setSubView("pipeline")}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subView === "pipeline"
                ? "bg-emerald-800 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <QrCode className="w-4 h-4" />
            Reclutamiento &amp; QR
          </button>
          <button
            onClick={() => setSubView("vip2027")}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subView === "vip2027"
                ? "bg-emerald-900 text-white"
                : "bg-emerald-50 text-emerald-900 border border-emerald-300 hover:bg-emerald-100"
            }`}
          >
            <Award className="w-4 h-4" />
            Banco VIP 2027 &amp; Villas (160)
          </button>
          <button
            onClick={() => setSubView("ranking2026")}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subView === "ranking2026"
                ? "bg-amber-600 text-white"
                : "bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100"
            }`}
          >
            <Award className="w-4 h-4" />
            Ranking Cosechadores 2026
          </button>
          <button
            onClick={() => setSubView("vacaciones")}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subView === "vacaciones"
                ? "bg-emerald-800 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <History className="w-4 h-4" />
            Vacaciones IMSS / Especial
          </button>
          <button
            onClick={() => setSubView("importar")}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subView === "importar"
                ? "bg-emerald-800 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <Upload className="w-4 h-4" />
            Importar Excel / Merqry
          </button>
          <button
            onClick={() => setSubView("psicometria")}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subView === "psicometria"
                ? "bg-emerald-800 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <Brain className="w-4 h-4" />
            Exámenes Psicométricos
          </button>
          <button
            onClick={() => setSubView("entrevistas")}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subView === "entrevistas"
                ? "bg-emerald-800 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <UserCheck className="w-4 h-4" />
            Entrevistas
          </button>
          <button
            onClick={() => setSubView("perfiles")}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subView === "perfiles"
                ? "bg-emerald-800 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <Briefcase className="w-4 h-4" />
            Perfiles de Puesto
          </button>
          <button
            onClick={() => setSubView("personal")}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subView === "personal"
                ? "bg-emerald-800 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <Users className="w-4 h-4" />
            Administración de Personal (1 a 1)
          </button>
          <button
            onClick={() => setSubView("capacitacion")}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subView === "capacitacion"
                ? "bg-emerald-800 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <GraduationCap className="w-4 h-4" />
            Capacitación
          </button>
          <button
            onClick={() => setSubView("presupuestos")}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subView === "presupuestos"
                ? "bg-emerald-800 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <BadgeDollarSign className="w-4 h-4" />
            Presupuestos y Proyecciones
          </button>
          <button
            onClick={() => setSubView("plantillas")}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subView === "plantillas"
                ? "bg-emerald-800 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <FileSignature className="w-4 h-4" />
            Plantillas Legales ({plantillas.length})
          </button>
        </div>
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

      {subView === "pipeline" && (
        <SectionGuide
          title="Reclutamiento QR, Expedientes y Contratación"
          purpose="Administra solicitudes desde la landing pública QR, aplica baterías P1–A3, cifra documentos y contrata sin duplicar CURPs."
          steps={[
            "Comparte el enlace /reclutamiento?origen=... por WhatsApp o QR para captar candidatos.",
            "Haz clic en un candidato para evaluar pruebas P1–A3 y validar sus documentos (cifrados AES/Fernet).",
            "Emite el paquete documental (DOCX/PDF) y promueve a CONTRATADO con su empresa y esquema.",
          ]}
          tip="Usa 'Ranking Cosechadores 2026' para priorizar llamadas a los ex-cosechadores con mejor Score y domingos trabajados."
        />
      )}

      {subView === "personal" ? (
        <PersonalTabuladorPanel session={session} scope="personal_1a1" />
      ) : subView === "vip2027" ? (
        <RhBancoVipVillas2027Panel session={session} />
      ) : subView === "ranking2026" ? (
        <RhRankingCosechadores2026Panel
          session={session}
          onOpenSolicitud={(solId) => {
            setSelectedId(solId);
            setSubView("pipeline");
            void loadPipeline();
          }}
        />
      ) : subView === "vacaciones" ? (
        <RhVacacionesSaldosPanel session={session} />
      ) : subView === "presupuestos" ? (
        <PersonalTabuladorPanel session={session} scope="presupuestos_empresa" />
      ) : subView === "capacitacion" ? (
        <RhCapacitacionPanel session={session} />
      ) : subView === "importar" ? (
        <RhImportadoresPanel
          session={session}
          onGoToPipeline={() => {
            void loadPipeline();
            setSubView("pipeline");
          }}
          onGoToPersonal={() => setSubView("personal")}
        />
      ) : subView === "psicometria" ? (
        <RhPsicometriaPanel session={session} initialSolicitudId={selectedId} />
      ) : subView === "entrevistas" ? (
        <RhEntrevistasPerfilesPanel session={session} />
      ) : subView === "perfiles" ? (
        <RhPerfilesPuestoPanel session={session} />
      ) : subView === "pipeline" ? (
        <div className="space-y-4">
          {/* KPIs por canal QR */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {canales.length === 0 ? (
              <div className="col-span-full bg-white rounded-xl p-4 border border-slate-200 text-xs text-slate-500">
                Aún no hay solicitudes registradas. Comparte el enlace{" "}
                <code>/reclutamiento?origen=LONA_ACTOPAN</code> para medir canales QR.
              </div>
            ) : (
              canales.map((c) => (
                <div
                  key={c.canal_origen}
                  className="bg-white rounded-xl p-3.5 border border-slate-200 shadow-sm"
                >
                  <div className="text-[11px] font-bold text-emerald-700 uppercase truncate">
                    {c.canal_origen}
                  </div>
                  <div className="text-2xl font-black text-slate-900">{c.total_solicitudes}</div>
                  <div className="text-[11px] text-slate-500">
                    Contratados: <strong>{c.contratados}</strong> ({c.tasa_contratacion_pct}%)
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Filtros */}
          <div className="bg-white rounded-xl p-3 border border-slate-200 flex flex-wrap gap-2 items-center">
            <select
              value={filterArea}
              onChange={(e) => setFilterArea(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
            >
              <option value="">Todas las áreas</option>
              <option value="PRODUCCION">PRODUCCIÓN</option>
              <option value="COSECHA">COSECHA</option>
              <option value="MANTENIMIENTO">MANTENIMIENTO</option>
              <option value="ADMINISTRATIVO">ADMINISTRATIVO</option>
            </select>
            <select
              value={filterEstado}
              onChange={(e) => setFilterEstado(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
            >
              <option value="">Todos los estados</option>
              {ESTADOS.map((es) => (
                <option key={es} value={es}>
                  {es}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={filterCanal}
              onChange={(e) => setFilterCanal(e.target.value)}
              placeholder="Canal (ej. LONA_ACTOPAN)"
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Buscar nombre, folio o tel..."
              className="flex-1 min-w-[160px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <button
              onClick={() => void loadPipeline()}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-bold flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Actualizar
            </button>
            <button
              onClick={() =>
                exportObjectsToCsv(
                  "Candidatos_RH_NFA_BIO.csv",
                  [
                    { key: "folio", label: "Folio" },
                    { key: "nombre_completo", label: "Nombre" },
                    { key: "telefono", label: "Teléfono" },
                    { key: "area_interes", label: "Área" },
                    { key: "puesto_nombre", label: "Puesto" },
                    { key: "canal_origen", label: "Canal QR" },
                    { key: "estado", label: "Estado" },
                    { key: "creado_en", label: "Fecha" },
                  ],
                  solicitudes as unknown as Record<string, unknown>[]
                )
              }
              className="px-3 py-1.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-xs font-bold flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar CSV
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Tabla de solicitudes */}
            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b text-xs font-bold text-slate-700">
                Solicitudes ({solicitudes.length})
              </div>
              <div className="divide-y max-h-[600px] overflow-y-auto">
                {solicitudes.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => setSelectedId(s.id)}
                    className={`w-full text-left p-3.5 hover:bg-emerald-50/70 transition ${
                      selectedId === s.id ? "bg-emerald-50 border-l-4 border-emerald-700" : ""
                    }`}
                  >
                    <div className="flex justify-between items-center gap-2">
                      <span className="font-mono text-xs font-bold text-emerald-800">{s.folio}</span>
                      <div className="flex items-center gap-1">
                        {s.es_reingreso && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                            REINGRESO
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-800 text-[10px] font-bold">
                          {s.estado}
                        </span>
                      </div>
                    </div>
                    <div className="font-bold text-sm text-slate-900 mt-0.5">{s.nombre_completo}</div>
                    <div className="text-[11px] text-slate-600">
                      {s.puesto_nombre} · {s.area_interes}
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      Canal: <strong>{s.canal_origen}</strong> · Tel: {s.telefono}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Detalle del candidato */}
            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
              {!detalle ? (
                <div className="text-center py-16 text-xs text-slate-500">
                  Selecciona un candidato de la lista para evaluar pruebas P1–A3, revisar expediente,
                  emitir paquete documental o contratar.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap justify-between items-start gap-2 border-b pb-3">
                    <div>
                      <div className="text-xs font-mono text-emerald-800 font-bold">
                        {detalle.solicitud.folio} · Canal {detalle.solicitud.canal_origen}
                      </div>
                      <h3 className="text-base font-extrabold text-slate-900">
                        {detalle.solicitud.nombre_completo}
                      </h3>
                      <div className="text-xs text-slate-600">
                        {detalle.solicitud.puesto_nombre} ({detalle.solicitud.area_interes}) · Tel:{" "}
                        {detalle.solicitud.telefono}
                      </div>
                      {detalle.solicitud.es_reingreso && detalle.solicitud.alerta_reingreso && (
                        <div className="mt-2 p-2 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 text-[11px] font-semibold">
                          {detalle.solicitud.alerta_reingreso}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSubView("psicometria")}
                        className="px-2.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Brain className="w-3.5 h-3.5" /> Psicométricos
                      </button>
                      <select
                        value={detalle.solicitud.estado}
                        onChange={(e) => void handleChangeEstado(e.target.value)}
                        className="rounded-lg border border-emerald-400 px-2.5 py-1.5 text-xs font-bold bg-emerald-50 text-emerald-950"
                      >
                        {ESTADOS.map((es) => (
                          <option key={es} value={es}>
                            {es}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Perfil Completo de Evaluación del Prospecto */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-[11px] grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <div>
                      <span className="text-slate-500 block">CURP</span>
                      <strong className="font-mono text-slate-900">{detalle.solicitud.curp || "—"}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Escolaridad</span>
                      <strong>{detalle.solicitud.escolaridad || "—"}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Disponibilidad</span>
                      <strong>{detalle.solicitud.disponibilidad || "—"}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Logística</span>
                      <strong>
                        {detalle.solicitud.requiere_transporte ? "Transporte · " : ""}
                        {detalle.solicitud.requiere_villas ? "Villas" : !detalle.solicitud.requiere_transporte ? "Propio" : ""}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">IMSS / RFC</span>
                      <strong>{String(detalle.solicitud.perfil_evaluacion_json?.tiene_imss_rfc ?? "—")}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Último Empleo</span>
                      <strong>{String(detalle.solicitud.perfil_evaluacion_json?.ultimo_empleo ?? "—")}</strong>
                    </div>
                    <div className="col-span-2 sm:col-span-3">
                      <span className="text-slate-500">Experiencia / Referencia: </span>
                      <strong>{detalle.solicitud.experiencia_berries || "—"}</strong>
                      {detalle.solicitud.perfil_evaluacion_json?.referencia_nombre ? (
                        <span>
                          {" "}
                          · Ref: {String(detalle.solicitud.perfil_evaluacion_json.referencia_nombre)} (
                          {String(detalle.solicitud.perfil_evaluacion_json.referencia_telefono ?? "")})
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* Batería P1-A3 */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                        <Award className="w-4 h-4 text-amber-600" />
                        Batería {detalle.bateria_evaluacion.area_funcional} (Puntaje:{" "}
                        {detalle.bateria_evaluacion.puntaje_total} / mín{" "}
                        {detalle.bateria_evaluacion.puntaje_global_minimo_area})
                      </h4>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          detalle.bateria_evaluacion.bateria_aprobada
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        {detalle.bateria_evaluacion.bateria_aprobada ? "APROBADA" : "PENDIENTE"}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {detalle.bateria_evaluacion.pruebas.map((p) => (
                        <div
                          key={p.codigo}
                          className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                        >
                          <div className="flex-1 min-w-[200px]">
                            <span className="font-mono font-bold text-emerald-800">{p.codigo}</span>{" "}
                            {p.nombre}{" "}
                            {p.obligatorio && (
                              <span className="ml-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                                OBLIGATORIA (mín {p.puntaje_minimo_aprobatorio}/{p.ponderacion_maxima})
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min={0}
                              max={p.ponderacion_maxima}
                              step="0.5"
                              value={scores[p.codigo] ?? ""}
                              onChange={(e) =>
                                setScores((prev) => ({ ...prev, [p.codigo]: e.target.value }))
                              }
                              className="w-20 rounded border border-slate-300 px-2 py-1 text-xs text-right font-mono"
                              placeholder={`0-${p.ponderacion_maxima}`}
                            />
                            <span className="text-[10px] font-bold w-16 text-center">
                              {p.resultado}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                    <button
                      onClick={() => void handleSaveEvaluaciones()}
                      className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
                    >
                      Guardar Calificaciones
                    </button>
                  </div>

                  {/* Checklist digital de expediente */}
                  <div className="space-y-2 border-t pt-3">
                    <h4 className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                      <FileText className="w-4 h-4 text-emerald-700" />
                      Expediente Digital de Documentos
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {detalle.expediente_documentos.map((d) => (
                        <div
                          key={d.id}
                          className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px]"
                        >
                          <span className="font-semibold text-slate-800">{d.tipo_documento}</span>
                          <select
                            value={d.estatus}
                            onChange={(e) => void handleUpdateDoc(d.tipo_documento, e.target.value)}
                            className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px] bg-white"
                          >
                            {DOC_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Emisión paquete documental */}
                  <div className="space-y-2 border-t pt-3">
                    <h4 className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                      <FileSignature className="w-4 h-4 text-emerald-700" />
                      Emisión de Paquete Documental (Snapshot Inmutable)
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <select
                        value={genEmpresa}
                        onChange={(e) => setGenEmpresa(e.target.value as "NFA" | "BIO")}
                        className="rounded-lg border border-slate-300 px-2 py-1.5 bg-white"
                      >
                        <option value="NFA">NFA</option>
                        <option value="BIO">BIO</option>
                      </select>
                      <select
                        value={genEsquema}
                        onChange={(e) => setGenEsquema(e.target.value)}
                        className="rounded-lg border border-slate-300 px-2 py-1.5 bg-white"
                      >
                        <option value="JORNAL">JORNAL</option>
                        <option value="DESTAJO">DESTAJO</option>
                        <option value="SUELDO_FIJO">SUELDO_FIJO</option>
                        <option value="ESPECIAL_EFECTIVO">ESPECIAL_EFECTIVO</option>
                      </select>
                      <input
                        value={genModulo}
                        onChange={(e) => setGenModulo(e.target.value)}
                        placeholder="Módulo"
                        className="rounded-lg border border-slate-300 px-2 py-1.5"
                      />
                      <input
                        value={genTarifa}
                        onChange={(e) => setGenTarifa(e.target.value)}
                        placeholder="Salario / tarifa"
                        className="rounded-lg border border-slate-300 px-2 py-1.5"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {plantillas.map((pl) => {
                        const checked = selectedDocCodes.includes(pl.codigo_plantilla);
                        return (
                          <label
                            key={pl.id}
                            className={`px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                              checked
                                ? "bg-emerald-100 border-emerald-500 text-emerald-950"
                                : "bg-white border-slate-300 text-slate-600"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setSelectedDocCodes((prev) =>
                                  e.target.checked
                                    ? [...prev, pl.codigo_plantilla]
                                    : prev.filter((c) => c !== pl.codigo_plantilla)
                                )
                              }
                              className="mr-1"
                            />
                            {pl.codigo_plantilla} (v{pl.version_num})
                          </label>
                        );
                      })}
                    </div>
                    <button
                      onClick={() => void handleGenerarPaquete()}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                    >
                      Generar Paquete Documental
                    </button>

                    {detalle.documentos_emitidos.length > 0 && (
                      <div className="space-y-1 pt-1">
                        {detalle.documentos_emitidos.map((doc) => (
                          <div
                            key={doc.id}
                            className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-emerald-50/70 border border-emerald-200 text-[11px]"
                          >
                            <div>
                              <strong>{doc.codigo_plantilla}</strong> v{doc.version_plantilla} —{" "}
                              {doc.titulo_documento}
                            </div>
                            <div className="flex gap-1.5">
                              <button
                                onClick={() => void handleDownloadEmitido(doc, "DOCX")}
                                className="px-2 py-1 rounded bg-emerald-700 text-white font-bold inline-flex items-center gap-1"
                              >
                                <Download className="w-3 h-3" /> DOCX
                              </button>
                              <button
                                onClick={() => void handleDownloadEmitido(doc, "PDF")}
                                className="px-2 py-1 rounded bg-rose-700 text-white font-bold inline-flex items-center gap-1"
                              >
                                <Download className="w-3 h-3" /> PDF
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Contratación final */}
                  {detalle.solicitud.estado !== "CONTRATADO" && (
                    <div className="border-t pt-3 flex flex-wrap items-center gap-2">
                      <input
                        value={hireNumEmp}
                        onChange={(e) => setHireNumEmp(e.target.value)}
                        placeholder="Número empleado (ej. EMP-2026-101)"
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                      />
                      <button
                        onClick={() => void handleContratar()}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                      >
                        <UserCheck className="w-4 h-4" />
                        Contratar a Empleado Activo
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Sub-vista 2: Editor de Plantillas Legales y Formatos */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b text-xs font-bold text-slate-700">
              Plantillas Activas ({plantillas.length})
            </div>
            <div className="divide-y">
              {plantillas.map((pl) => (
                <button
                  key={pl.id}
                  onClick={() => handleSelectPlantilla(pl)}
                  className={`w-full text-left p-3.5 hover:bg-emerald-50/70 transition ${
                    activeTpl?.id === pl.id ? "bg-emerald-50 border-l-4 border-emerald-700" : ""
                  }`}
                >
                  <div className="flex justify-between items-center">
                    <span className="font-mono text-xs font-bold text-emerald-800">
                      {pl.codigo_plantilla}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-[10px] font-bold">
                      v{pl.version_num}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-slate-900 mt-0.5">{pl.nombre}</div>
                  <div className="text-[10px] text-slate-500">
                    {pl.categoria} · {pl.empresa_aplicable} · {pl.esquema_aplicable}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            {activeTpl ? (
              <>
                <div className="flex flex-wrap justify-between items-center gap-2 border-b pb-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      {activeTpl.nombre} ({activeTpl.codigo_plantilla} · v{activeTpl.version_num})
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Fuente: {activeTpl.fuente_documento || "Estándar NFA/BIO"} · Vigente desde{" "}
                      {activeTpl.vigente_desde}
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => void handlePreviewTpl()}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Vista Previa
                    </button>
                    <button
                      onClick={() => void handleLoadHistory()}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1"
                    >
                      <History className="w-3.5 h-3.5" />
                      Historial
                    </button>
                  </div>
                </div>

                {/* Chips de marcadores dinámicos */}
                <div>
                  <div className="text-[11px] font-bold text-slate-600 mb-1">
                    Insertar variable dinámica (clic para agregar):
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {markers.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => handleInsertMarker(m)}
                        className="px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-[10px] font-mono font-bold"
                      >
                        {`{{${m}}}`}
                      </button>
                    ))}
                  </div>
                </div>

                <textarea
                  rows={14}
                  value={editBody}
                  onChange={(e) => setEditBody(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 p-3 text-xs font-mono leading-relaxed"
                />

                <div className="flex flex-wrap gap-2 items-center">
                  <input
                    type="text"
                    value={editMotivo}
                    onChange={(e) => setEditMotivo(e.target.value)}
                    placeholder="Motivo del cambio para crear nueva versión (obligatorio)..."
                    className="flex-1 min-w-[220px] rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                  <button
                    onClick={() => void handleSaveNewVersion()}
                    className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                  >
                    <Save className="w-4 h-4" />
                    Guardar Nueva Versión (v{activeTpl.version_num + 1})
                  </button>
                </div>

                {previewText && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
                    <div className="text-[11px] font-bold text-emerald-800">
                      Vista Previa Renderizada (datos demo):
                    </div>
                    <pre className="text-xs whitespace-pre-wrap font-sans text-slate-800 max-h-64 overflow-y-auto">
                      {previewText}
                    </pre>
                  </div>
                )}

                {tplHistory.length > 0 && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-800">
                      Historial de Versiones ({tplHistory.length}):
                    </div>
                    {tplHistory.map((h) => (
                      <div
                        key={h.id}
                        className="text-[11px] flex justify-between border-b border-slate-200 pb-1"
                      >
                        <span>
                          <strong>v{h.version_num}</strong> ({h.vigente_desde}
                          {h.vigente_hasta ? ` → ${h.vigente_hasta}` : " → vigente"}) —{" "}
                          {h.motivo_cambio}
                        </span>
                        <span className="font-bold text-emerald-700">
                          {h.activo ? "ACTIVA" : "HISTÓRICA"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="text-xs text-slate-500 py-10 text-center">
                Selecciona una plantilla para editar o versionar.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
