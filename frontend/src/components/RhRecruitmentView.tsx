import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BadgeDollarSign,
  Brain,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FileSignature,
  FileText,
  Filter,
  GraduationCap,
  History,
  MessageCircle,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  ShieldCheck,
  Upload,
  UserCheck,
  UserPlus,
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
import { RhQrLinkGenerator } from "./RhQrLinkGenerator";
import { RhAtsBitacoraCandidato, RhAtsResumenBar } from "./RhAtsPanel";
import { RhBancoVipVillas2027Panel } from "./RhBancoVipVillas2027Panel";
import { RhPlaneacionCosechaPanel } from "./RhPlaneacionCosechaPanel";
import { RhRankingCosechadores2026Panel } from "./RhRankingCosechadores2026Panel";
import { RhSeguimientoOperativoPanel } from "./RhSeguimientoOperativoPanel";
import { RhVacacionesSaldosPanel } from "./RhVacacionesSaldosPanel";
import { CurpVisualGuide } from "./ui/CurpVisualGuide";
import { SectionGuide } from "./ui/UxHelpers";
import { validarCurpVisual } from "../utils/curpValidator";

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
  criterios_evaluacion?: string | null;
  calificacion: number | null;
  resultado: string;
  observaciones: string | null;
}

interface BuzonStatus {
  configurado: boolean;
  buzon_url?: string | null;
  ultimo_intento_en?: string | null;
  ultima_sincronizacion_ok_en?: string | null;
  ultimo_error?: string | null;
  intervalo_segundos?: number;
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
  estatus_firma?: string;
  fecha_firma?: string | null;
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

type SubView = "pipeline" | "vip2027" | "planeacion" | "ranking2026" | "vacaciones" | "importar" | "psicometria" | "entrevistas" | "perfiles" | "personal" | "capacitacion" | "presupuestos" | "plantillas" | "seguimiento";

type RhGroupId = "reclutamiento" | "cosecha2027" | "personal" | "formatos";

const RH_GROUPS: Array<{
  id: RhGroupId;
  label: string;
  subTabs: Array<{ id: SubView; label: string }>;
}> = [
  {
    id: "reclutamiento",
    label: "1. Reclutamiento",
    subTabs: [
      { id: "pipeline", label: "Reclutamiento & QR" },
      { id: "entrevistas", label: "Entrevistas" },
      { id: "psicometria", label: "Exámenes Psicométricos" },
      { id: "perfiles", label: "Perfiles de Puesto" },
    ],
  },
  {
    id: "cosecha2027",
    label: "2. Cosecha 2027 y Villas",
    subTabs: [
      { id: "planeacion", label: "Demanda de Personal (desde Producción)" },
      { id: "vip2027", label: "Banco VIP 2027 & Villas (160)" },
      { id: "ranking2026", label: "Ranking Cosechadores 2026" },
    ],
  },
  {
    id: "personal",
    label: "3. Personal y Vacaciones",
    subTabs: [
      { id: "personal", label: "Personal Activo (1 a 1)" },
      { id: "vacaciones", label: "Vacaciones IMSS / Especial" },
      { id: "capacitacion", label: "Capacitación" },
    ],
  },
  {
    id: "formatos",
    label: "4. Formatos y Costos",
    subTabs: [
      { id: "plantillas", label: "Contratos y Formatos" },
      { id: "seguimiento", label: "Seguimiento, Requisiciones y Préstamos" },
      { id: "presupuestos", label: "Presupuestos y Sueldos" },
      { id: "importar", label: "Importar Excel / Merqry" },
    ],
  },
];

function getGroupForSubView(sv: SubView): RhGroupId {
  for (const g of RH_GROUPS) {
    if (g.subTabs.some((t) => t.id === sv)) return g.id;
  }
  return "reclutamiento";
}

const DOC_STATUSES = ["PENDIENTE", "RECIBIDO", "VALIDADO", "NO_APLICA"] as const;
const ESTADOS = [
  "NUEVO",
  "EN_SELECCION",
  "PRUEBAS_APROBADAS",
  "DOCUMENTACION",
  "CONTRATADO",
  "DESCARTADO",
] as const;

const STEPPER_ESTADOS = [
  { key: "NUEVO", label: "1. Nuevo" },
  { key: "EN_SELECCION", label: "2. Selección" },
  { key: "PRUEBAS_APROBADAS", label: "3. Pruebas OK" },
  { key: "DOCUMENTACION", label: "4. Expediente" },
  { key: "CONTRATADO", label: "5. Contratado" },
] as const;

const ESTADO_LABEL: Record<string, string> = {
  NUEVO: "Nuevo",
  EN_SELECCION: "En selección",
  PRUEBAS_APROBADAS: "Pruebas aprobadas",
  DOCUMENTACION: "En documentación",
  CONTRATADO: "Contratado",
  DESCARTADO: "Descartado",
};

const DOC_STATUS_LABEL: Record<string, string> = {
  PENDIENTE: "Pendiente",
  RECIBIDO: "Recibido",
  VALIDADO: "Validado ✓",
  NO_APLICA: "No aplica",
};

const DOC_TYPE_LABEL: Record<string, string> = {
  INE: "INE / Identificación oficial",
  CURP: "CURP",
  CSF_RFC: "Constancia Fiscal (RFC)",
  NSS_IMSS: "Seguro Social (NSS / IMSS)",
  COMPROBANTE_DOMICILIO: "Comprobante de domicilio",
  ACTA_NACIMIENTO: "Acta de nacimiento",
  CERTIFICADO_MEDICO: "Certificado médico",
  LICENCIA_CONDUCIR: "Licencia de conducir",
};

const ESQUEMA_LABEL: Record<string, string> = {
  JORNAL: "Jornal diario (IMSS)",
  DESTAJO: "Destajo por caja (IMSS)",
  SUELDO_FIJO: "Sueldo fijo (IMSS)",
  ESPECIAL_EFECTIVO: "Efectivo Especial (Contabilidad)",
};

const ESTADO_STYLE: Record<string, string> = {
  NUEVO: "bg-sky-100 text-sky-900 border-sky-300",
  EN_SELECCION: "bg-indigo-100 text-indigo-900 border-indigo-300",
  PRUEBAS_APROBADAS: "bg-amber-100 text-amber-900 border-amber-300",
  DOCUMENTACION: "bg-violet-100 text-violet-900 border-violet-300",
  CONTRATADO: "bg-emerald-100 text-emerald-900 border-emerald-300",
  DESCARTADO: "bg-rose-100 text-rose-900 border-rose-300",
};

const PAGE_SIZE = 50;

export function RhRecruitmentView({ session, requestedSubTab, navNonce }: Props) {
  const [subView, setSubView] = useState<SubView>("pipeline");

  useEffect(() => {
    if (
      requestedSubTab &&
      ([
        "pipeline",
        "vip2027",
        "planeacion",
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
        "seguimiento",
      ] as const).includes(requestedSubTab as SubView)
    ) {
      setSubView(requestedSubTab as SubView);
    }
  }, [requestedSubTab, navNonce]);
  const [canales, setCanales] = useState<CanalMetrica[]>([]);
  const [resumenEstados, setResumenEstados] = useState<Record<string, number>>({});
  const [totalGlobalSolicitudes, setTotalGlobalSolicitudes] = useState(0);
  const [totalQrWeb, setTotalQrWeb] = useState(0);
  const [totalReingresos, setTotalReingresos] = useState(0);
  const [totalNuevos, setTotalNuevos] = useState(0);
  const [tipoCarril, setTipoCarril] = useState<"REINGRESO" | "NUEVO" | "TODOS">("NUEVO");
  const [solicitudes, setSolicitudes] = useState<SolicitudItem[]>([]);
  const [listTotal, setListTotal] = useState(0);
  const [pageOffset, setPageOffset] = useState(0);
  const [filterArea, setFilterArea] = useState("");
  const [filterEstado, setFilterEstado] = useState("");
  const [filterCanal, setFilterCanal] = useState("");
  const [soloQrWeb, setSoloQrWeb] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [showQrGen, setShowQrGen] = useState(false);
  const [showManualForm, setShowManualForm] = useState(false);
  const [puestosCat, setPuestosCat] = useState<
    Array<{ id: number; codigo: string; nombre: string; area_funcional: string }>
  >([]);
  const [manNombre, setManNombre] = useState("");
  const [manApPat, setManApPat] = useState("");
  const [manApMat, setManApMat] = useState("");
  const [manCurp, setManCurp] = useState("");
  const [manTel, setManTel] = useState("");
  const [manEmpresa, setManEmpresa] = useState<"AMBAS" | "NFA" | "BIO">("AMBAS");
  const [manArea, setManArea] = useState<"COSECHA" | "PRODUCCION" | "MANTENIMIENTO" | "ADMINISTRATIVO">("COSECHA");
  const [manPuestoId, setManPuestoId] = useState<number | "">("");
  const [savingManual, setSavingManual] = useState(false);
  const [dupCheck, setDupCheck] = useState<{
    curp_duplicada: boolean;
    duplicado_curp: {
      solicitud_id: string | null;
      folio: string | null;
      estado_solicitud: string | null;
      numero_empleado: string | null;
      estatus_laboral: string | null;
      nombre_completo: string;
    } | null;
    homonimos: Array<{
      solicitud_id: string;
      folio: string;
      nombre_completo: string;
      curp: string | null;
      estado: string;
      motivo: string;
    }>;
  } | null>(null);
  const [confirmHomonimo, setConfirmHomonimo] = useState(false);
  const [buzonStatus, setBuzonStatus] = useState<BuzonStatus | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [atsRefreshKey, setAtsRefreshKey] = useState(0);
  const [detalle, setDetalle] = useState<SolicitudDetalle | null>(null);
  const [scores, setScores] = useState<Record<string, string>>({});
  const [scoreObs, setScoreObs] = useState<Record<string, string>>({});
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [validatingDocs, setValidatingDocs] = useState(false);
  const [uploadingDocType, setUploadingDocType] = useState<string | null>(null);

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
  const [hireNumEmp, setHireNumEmp] = useState(() => `EMP-${new Date().getFullYear()}-`);
  const [hireFechaIngreso, setHireFechaIngreso] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [reingresoExpress, setReingresoExpress] = useState(true);
  const [confirmingHire, setConfirmingHire] = useState(false);

  // Plantillas legales
  const [plantillas, setPlantillas] = useState<PlantillaRh[]>([]);
  const [tplSearch, setTplSearch] = useState("");
  const [tplCatFilter, setTplCatFilter] = useState<string>("TODOS");
  const [showNewTpl, setShowNewTpl] = useState(false);
  const [newTplCodigo, setNewTplCodigo] = useState("");
  const [newTplNombre, setNewTplNombre] = useState("");
  const [newTplCat, setNewTplCat] = useState("ADENDUM");
  const [newTplEmp, setNewTplEmp] = useState("AMBAS");
  const [newTplEsq, setNewTplEsq] = useState("TODOS");
  const [newTplBody, setNewTplBody] = useState(
    "En la localidad de Tuxcueca, Jalisco, a {{FECHA_HOY}}, se hace constar entre {{EMPRESA_NOMBRE}} y {{NOMBRE_COMPLETO}} (CURP {{CURP}}), puesto {{PUESTO}}, lo siguiente:\n\n1. ...\n\nFirma del Trabajador: ___________________________\nFirma de RH / Administración: ___________________"
  );
  const [markers, setMarkers] = useState<string[]>([]);
  const [activeTpl, setActiveTpl] = useState<PlantillaRh | null>(null);
  const [editBody, setEditBody] = useState("");
  const [editMotivo, setEditMotivo] = useState("");
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [tplHistory, setTplHistory] = useState<PlantillaRh[]>([]);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQ(searchQ.trim());
      setPageOffset(0);
    }, 280);
    return () => clearTimeout(t);
  }, [searchQ]);

  // Verificación en vivo de CURP duplicada y posibles homónimos al capturar manualmente
  useEffect(() => {
    if (!showManualForm) {
      setDupCheck(null);
      setConfirmHomonimo(false);
      return;
    }
    const cClean = manCurp.trim().toUpperCase();
    const nClean = manNombre.trim();
    const aClean = manApPat.trim();
    const tClean = manTel.trim();
    if (cClean.length < 18 && !(nClean.length >= 2 && aClean.length >= 2) && tClean.replace(/\D/g, "").length < 10) {
      setDupCheck(null);
      return;
    }
    const timer = setTimeout(() => {
      const qs = new URLSearchParams();
      if (cClean.length === 18) qs.set("curp", cClean);
      if (nClean.length >= 2) qs.set("nombre", nClean);
      if (aClean.length >= 2) qs.set("apellido_paterno", aClean);
      if (tClean.replace(/\D/g, "").length >= 10) qs.set("telefono", tClean);
      void apiRequest<NonNullable<typeof dupCheck>>(
        `/api/v1/rh/ats/verificar-duplicado?${qs.toString()}`,
        { token: session.access_token }
      )
        .then((res) => {
          setDupCheck(res);
          setConfirmHomonimo(false);
        })
        .catch(() => {});
    }, 350);
    return () => clearTimeout(timer);
  }, [showManualForm, manCurp, manNombre, manApPat, manTel, session.access_token]);

  const loadBuzonStatus = useCallback(async () => {
    try {
      const st = await apiRequest<BuzonStatus>("/api/v1/rh/buzon/estado", {
        token: session.access_token,
      });
      setBuzonStatus(st);
    } catch {
      // ignore optional status badge error
    }
  }, [session.access_token]);

  const loadPipeline = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (filterArea) params.set("area", filterArea);
      if (filterEstado) params.set("estado", filterEstado);
      if (filterCanal) params.set("canal_origen", filterCanal);
      if (tipoCarril !== "TODOS") params.set("tipo_candidato", tipoCarril);
      if (soloQrWeb) params.set("solo_qr_web", "true");
      if (debouncedQ) params.set("q", debouncedQ);
      params.set("limit", String(PAGE_SIZE));
      params.set("offset", String(pageOffset));

      const metQs = tipoCarril !== "TODOS" ? `?tipo_candidato=${tipoCarril}` : "";
      const [met, sols] = await Promise.all([
        apiRequest<{
          total_solicitudes?: number;
          total_qr_web?: number;
          total_reingresos?: number;
          total_nuevos?: number;
          resumen_estados?: Record<string, number>;
          canales: CanalMetrica[];
        }>(`/api/v1/rh/metricas-canales${metQs}`, {
          token: session.access_token,
        }),
        apiRequest<{ total?: number; count?: number; items: SolicitudItem[] }>(
          `/api/v1/rh/solicitudes?${params.toString()}`,
          {
            token: session.access_token,
          }
        ),
      ]);
      setCanales(met.canales ?? []);
      setResumenEstados(met.resumen_estados ?? {});
      setTotalGlobalSolicitudes(met.total_solicitudes ?? 0);
      setTotalQrWeb(met.total_qr_web ?? 0);
      setTotalReingresos(met.total_reingresos ?? 0);
      setTotalNuevos(met.total_nuevos ?? 0);
      setSolicitudes(sols.items ?? []);
      setListTotal(sols.total ?? sols.items?.length ?? 0);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando solicitudes RH.");
    }
  }, [
    session.access_token,
    filterArea,
    filterEstado,
    filterCanal,
    tipoCarril,
    soloQrWeb,
    debouncedQ,
    pageOffset,
  ]);

  const loadDetalle = useCallback(
    async (id: string) => {
      try {
        const res = await apiRequest<SolicitudDetalle>(`/api/v1/rh/solicitudes/${id}`, {
          token: session.access_token,
        });
        setDetalle(res);
        setConfirmingHire(false);
        const initialScores: Record<string, string> = {};
        const initialObs: Record<string, string> = {};
        for (const p of res.bateria_evaluacion.pruebas) {
          initialScores[p.codigo] = p.calificacion !== null ? String(p.calificacion) : "";
          initialObs[p.codigo] = p.observaciones ?? "";
        }
        setScores(initialScores);
        setScoreObs(initialObs);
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
    void loadBuzonStatus();
    apiRequest<{ items?: Array<{ id: number; codigo: string; nombre: string; area_funcional: string }> }>(
      "/api/v1/rh/puestos",
      { token: session.access_token }
    )
      .then((res) => {
        const list = res.items ?? [];
        setPuestosCat(list);
        const firstCos = list.find((p) => p.area_funcional === "COSECHA") ?? list[0];
        if (firstCos) setManPuestoId((prev) => prev || firstCos.id);
      })
      .catch(() => {
        // ignore
      });
  }, [loadPipeline, loadPlantillas, loadBuzonStatus, session.access_token]);

  const handleRegistrarManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    const curpClean = manCurp.replace(/\s+/g, "").toUpperCase();
    if (!/^[A-Z]{4}\d{6}[HM][A-Z]{5}[0-9A-Z]\d$/.test(curpClean)) {
      setErr("La CURP debe tener 18 caracteres válidos (ej. PELJ950510HHGRZN01).");
      return;
    }
    if (!manPuestoId) {
      setErr("Elige un puesto para el candidato.");
      return;
    }
    setSavingManual(true);
    try {
      const res = await apiRequest<{
        id: string;
        folio: string;
        es_reingreso?: boolean;
        mensaje: string;
      }>("/api/v1/public/rh/solicitud-empleo?origen=CASETA_OFICINA", {
        method: "POST",
        body: {
          nombre: manNombre.trim().toUpperCase(),
          apellido_paterno: manApPat.trim().toUpperCase(),
          apellido_materno: manApMat.trim().toUpperCase() || undefined,
          telefono: manTel.trim(),
          curp: curpClean,
          empresa_preferida: manEmpresa,
          area_interes: manArea,
          puesto_id: Number(manPuestoId),
        },
      });
      setMsg(res.mensaje);
      setShowManualForm(false);
      setManNombre("");
      setManApPat("");
      setManApMat("");
      setManCurp("");
      setManTel("");
      setTipoCarril(res.es_reingreso ? "REINGRESO" : "NUEVO");
      setFilterEstado("");
      setFilterCanal("");
      setSelectedId(res.id);
      await loadPipeline();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "No se pudo registrar el candidato manual.");
    } finally {
      setSavingManual(false);
    }
  };

  useEffect(() => {
    if (selectedId) void loadDetalle(selectedId);
  }, [selectedId, loadDetalle]);

  const handleCopyQuick = async (field: string, value?: string | null) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSaveEvaluaciones = async () => {
    if (!detalle) return;
    setErr(null);
    setMsg(null);
    const payload = detalle.bateria_evaluacion.pruebas
      .filter((p) => scores[p.codigo] !== "" && scores[p.codigo] !== undefined)
      .map((p) => ({
        prueba_codigo: p.codigo,
        calificacion: Number(scores[p.codigo]),
        observaciones: scoreObs[p.codigo]?.trim() || undefined,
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

  const handleUploadCandDoc = async (tipoDocumento: string, file: File) => {
    if (!detalle) return;
    setUploadingDocType(tipoDocumento);
    setErr(null);
    setMsg(null);
    try {
      const fd = new FormData();
      fd.append("tipo_documento", tipoDocumento);
      fd.append("file", file);
      const resp = await fetch(
        `/api/v1/rh/candidatos/${detalle.solicitud.id}/documentos/subir`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${session.access_token}` },
          body: fd,
        }
      );
      if (!resp.ok) {
        const txt = await resp.text();
        throw new Error(txt || "Error subiendo archivo al expediente.");
      }
      setMsg(
        `Archivo "${file.name}" guardado y cifrado en el expediente (${DOC_TYPE_LABEL[tipoDocumento] || tipoDocumento}).`
      );
      await loadDetalle(detalle.solicitud.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error subiendo documento.");
    } finally {
      setUploadingDocType(null);
    }
  };

  const handleViewCandDoc = async (doc: ExpedienteDoc) => {
    if (!detalle) return;
    setErr(null);
    try {
      const resp = await fetch(
        `/api/v1/rh/candidatos/${detalle.solicitud.id}/documentos/${doc.id}/descargar`,
        { headers: { Authorization: `Bearer ${session.access_token}` } }
      );
      if (!resp.ok) throw new Error("No se pudo abrir el archivo del expediente.");
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener,noreferrer");
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error abriendo documento.");
    }
  };

  const handleValidarObligatoriosPendientes = async () => {
    if (!detalle) return;
    const pendientes = detalle.expediente_documentos.filter(
      (d) => d.obligatorio_segun_esquema && d.estatus !== "VALIDADO"
    );
    if (!pendientes.length) return;
    setValidatingDocs(true);
    setErr(null);
    setMsg(null);
    try {
      await Promise.all(
        pendientes.map((d) =>
          apiRequest(`/api/v1/rh/candidatos/${detalle.solicitud.id}/documentos`, {
            method: "PUT",
            token: session.access_token,
            body: { tipo_documento: d.tipo_documento, estatus: "VALIDADO" },
          })
        )
      );
      setMsg(`${pendientes.length} documento(s) obligatorio(s) marcados como VALIDADO.`);
      await loadDetalle(detalle.solicitud.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error validando documentos obligatorios.");
    } finally {
      setValidatingDocs(false);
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
            fecha_ingreso: hireFechaIngreso || undefined,
            reingreso_express:
              Boolean(detalle.solicitud.es_reingreso) &&
              detalle.solicitud.estado !== "DESCARTADO" &&
              reingresoExpress,
          },
        }
      );
      setConfirmingHire(false);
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

  const handleUpdateFirmaEmitido = async (docId: string, estatus_firma: string) => {
    if (!detalle) return;
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/rh/documentos-emitidos/${docId}/seguimiento`, {
        method: "PATCH",
        token: session.access_token,
        body: { estatus_firma },
      });
      setMsg("Estatus de firma del documento actualizado.");
      await loadDetalle(detalle.solicitud.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error actualizando firma.");
    }
  };

  const handleCrearNuevaPlantilla = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTplCodigo.trim() || !newTplNombre.trim() || newTplBody.trim().length < 20) {
      setErr("Completa clave, nombre y texto (mínimo 20 caracteres) para crear el formato.");
      return;
    }
    setErr(null);
    setMsg(null);
    try {
      const created = await apiRequest<PlantillaRh>("/api/v1/rh/plantillas", {
        method: "POST",
        token: session.access_token,
        body: {
          codigo_plantilla: newTplCodigo.trim().toUpperCase().replace(/\s+/g, "_"),
          nombre: newTplNombre.trim(),
          categoria: newTplCat,
          empresa_aplicable: newTplEmp,
          esquema_aplicable: newTplEsq,
          contenido_texto: newTplBody,
          motivo_cambio: "Alta de nuevo formato desde Configuración RH",
        },
      });
      setMsg(`Formato ${created.codigo_plantilla} creado (v1) y listo para emitir.`);
      setShowNewTpl(false);
      setNewTplCodigo("");
      setNewTplNombre("");
      await loadPlantillas();
      handleSelectPlantilla(created);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error creando nuevo formato.");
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
      await loadBuzonStatus();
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
          <p className="text-xs text-slate-500 flex flex-wrap items-center gap-2 mt-1">
            <span>
              Portal 24/7:{" "}
              <a
                href="https://nfamexico.com/reclutamiento/"
                target="_blank"
                rel="noreferrer"
                className="text-emerald-700 font-bold underline"
              >
                nfamexico.com
              </a>
              {" · "}
              <a
                href="https://bosmexico.com/reclutamiento/"
                target="_blank"
                rel="noreferrer"
                className="text-emerald-700 font-bold underline"
              >
                bosmexico.com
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
            {buzonStatus && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  buzonStatus.configurado
                    ? buzonStatus.ultimo_error
                      ? "bg-amber-50 text-amber-900 border-amber-300"
                      : "bg-emerald-50 text-emerald-800 border-emerald-200"
                    : "bg-slate-100 text-slate-600 border-slate-200"
                }`}
                title={
                  buzonStatus.ultimo_error
                    ? `Último aviso: ${buzonStatus.ultimo_error}`
                    : buzonStatus.ultima_sincronizacion_ok_en
                    ? `Última sync OK: ${buzonStatus.ultima_sincronizacion_ok_en}`
                    : "Buzón 24/7"
                }
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    buzonStatus.configurado
                      ? buzonStatus.ultimo_error
                        ? "bg-amber-500"
                        : "bg-emerald-500"
                      : "bg-slate-400"
                  }`}
                />
                {buzonStatus.configurado
                  ? buzonStatus.ultima_sincronizacion_ok_en
                    ? `Buzón activo · ${new Date(buzonStatus.ultima_sincronizacion_ok_en).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}`
                    : "Buzón activo"
                  : "Buzón sin configurar"}
              </span>
            )}
            {subView === "pipeline" && (
              <button
                type="button"
                onClick={() => setShowQrGen((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-bold text-[11px] transition ${
                  showQrGen
                    ? "bg-emerald-800 text-white border-emerald-800"
                    : "bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100"
                }`}
              >
                <QrCode className="w-3.5 h-3.5" />
                {showQrGen ? "Ocultar Generador QR" : "Generar Enlace / QR"}
              </button>
            )}
          </p>
        </div>

        {/* Navegación organizada en 4 grupos claros para administrativos */}
        <div className="w-full pt-2 border-t border-slate-100 space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {RH_GROUPS.map((g) => {
              const isGroupActive = getGroupForSubView(subView) === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => {
                    if (!isGroupActive) setSubView(g.subTabs[0].id);
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition ${
                    isGroupActive
                      ? "bg-emerald-900 text-white shadow-sm"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {g.label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-1.5 bg-slate-50 p-1.5 rounded-xl border border-slate-200">
            {(
              RH_GROUPS.find((g) => g.id === getGroupForSubView(subView))?.subTabs ?? []
            ).map((t) => {
              const isActive = subView === t.id;
              const Icon =
                t.id === "pipeline"
                  ? QrCode
                  : t.id === "vip2027" || t.id === "ranking2026"
                  ? Award
                  : t.id === "vacaciones"
                  ? History
                  : t.id === "importar"
                  ? Upload
                  : t.id === "psicometria"
                  ? Brain
                  : t.id === "entrevistas"
                  ? UserCheck
                  : t.id === "perfiles"
                  ? Briefcase
                  : t.id === "personal"
                  ? Users
                  : t.id === "capacitacion"
                  ? GraduationCap
                  : t.id === "presupuestos"
                  ? BadgeDollarSign
                  : FileSignature;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubView(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                    isActive
                      ? "bg-white text-emerald-950 shadow-xs border border-emerald-300"
                      : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 text-emerald-700" />
                  {t.id === "plantillas"
                    ? `${t.label} (${plantillas.length})`
                    : t.label}
                </button>
              );
            })}
          </div>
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
      ) : subView === "planeacion" ? (
        <RhPlaneacionCosechaPanel
          session={session}
          initialTab="CONSOLIDADO"
          onGoToRequisiciones={() => setSubView("seguimiento")}
        />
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
        <RhEntrevistasPerfilesPanel session={session} initialSolicitudId={selectedId} />
      ) : subView === "perfiles" ? (
        <RhPerfilesPuestoPanel session={session} />
      ) : subView === "seguimiento" ? (
        <RhSeguimientoOperativoPanel session={session} />
      ) : subView === "pipeline" ? (
        <div className="space-y-4">
          {/* 2 Carriles principales: Reingresos vs Nuevos + Botón Registro Manual */}
          <div className="bg-white rounded-2xl p-3 border-2 border-emerald-200 shadow-sm flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setTipoCarril("REINGRESO");
                  setFilterCanal("");
                  setSoloQrWeb(false);
                  setPageOffset(0);
                }}
                className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-black border-2 transition flex items-center gap-2 ${
                  tipoCarril === "REINGRESO"
                    ? "bg-amber-600 text-white border-amber-800 shadow-sm"
                    : "bg-amber-50 text-amber-950 border-amber-300 hover:bg-amber-100"
                }`}
              >
                1. Reingresos (Ex-trabajadores)
                <span className="px-2 py-0.5 rounded-full bg-white/90 text-amber-950 text-xs font-mono">
                  {totalReingresos.toLocaleString("es-MX")}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTipoCarril("NUEVO");
                  setFilterCanal("");
                  setSoloQrWeb(false);
                  setPageOffset(0);
                }}
                className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-black border-2 transition flex items-center gap-2 ${
                  tipoCarril === "NUEVO"
                    ? "bg-emerald-800 text-white border-emerald-950 shadow-sm"
                    : "bg-emerald-50 text-emerald-950 border-emerald-300 hover:bg-emerald-100"
                }`}
              >
                2. Nuevos (Primera Vez · QR / Web)
                <span className="px-2 py-0.5 rounded-full bg-white/90 text-emerald-950 text-xs font-mono">
                  {totalNuevos.toLocaleString("es-MX")}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTipoCarril("TODOS");
                  setPageOffset(0);
                }}
                className={`px-3 py-2 rounded-xl text-xs font-bold border ${
                  tipoCarril === "TODOS"
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                }`}
              >
                Ver ambos ({(totalReingresos + totalNuevos).toLocaleString("es-MX")})
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowManualForm((v) => !v)}
              className="px-3.5 py-2.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-xs"
            >
              <UserPlus className="w-4 h-4" />
              {showManualForm ? "Cerrar registro manual" : "+ Registrar Candidato Manual"}
            </button>
          </div>

          {showManualForm && (
            <form
              onSubmit={handleRegistrarManual}
              className="bg-sky-50 border-2 border-sky-300 rounded-2xl p-4 space-y-3 text-xs shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-sky-950">
                    Registro Manual en Oficina / Caseta (sin celular)
                  </h3>
                  <p className="text-[11px] text-sky-800">
                    El sistema revisa la CURP automáticamente: si ya trabajó aquí lo marca como <strong>Reingreso</strong>; si es primera vez entra en <strong>Nuevos</strong>.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 gap-2">
                <input
                  required
                  value={manNombre}
                  onChange={(e) => setManNombre(e.target.value)}
                  placeholder="Nombre(s) *"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold"
                />
                <input
                  required
                  value={manApPat}
                  onChange={(e) => setManApPat(e.target.value)}
                  placeholder="Apellido paterno *"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold"
                />
                <input
                  value={manApMat}
                  onChange={(e) => setManApMat(e.target.value)}
                  placeholder="Apellido materno"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2"
                />
                <input
                  required
                  maxLength={18}
                  value={manCurp}
                  onChange={(e) => setManCurp(e.target.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase())}
                  placeholder="CURP (18 caracteres) *"
                  className={`rounded-xl border bg-white px-3 py-2 font-mono uppercase font-bold ${
                    manCurp.length > 0 && !validarCurpVisual(manCurp).valido
                      ? "border-rose-400 ring-1 ring-rose-300"
                      : manCurp.length === 18
                      ? "border-emerald-500 ring-1 ring-emerald-300"
                      : "border-slate-300"
                  }`}
                />
                <input
                  required
                  value={manTel}
                  onChange={(e) => setManTel(e.target.value)}
                  placeholder="Teléfono / WhatsApp (10 dígitos) *"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2"
                />
                <select
                  value={manEmpresa}
                  onChange={(e) => setManEmpresa(e.target.value as "AMBAS" | "NFA" | "BIO")}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold"
                >
                  <option value="AMBAS">Ambas empresas</option>
                  <option value="NFA">NFA</option>
                  <option value="BIO">BIO</option>
                </select>
                <select
                  value={manArea}
                  onChange={(e) => {
                    const a = e.target.value as "COSECHA" | "PRODUCCION" | "MANTENIMIENTO" | "ADMINISTRATIVO";
                    setManArea(a);
                    const firstP = puestosCat.find((p) => p.area_funcional === a);
                    if (firstP) setManPuestoId(firstP.id);
                  }}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold"
                >
                  <option value="COSECHA">Cosecha</option>
                  <option value="PRODUCCION">Producción</option>
                  <option value="MANTENIMIENTO">Mantenimiento</option>
                  <option value="ADMINISTRATIVO">Administrativo</option>
                </select>
                <select
                  value={manPuestoId}
                  onChange={(e) => setManPuestoId(Number(e.target.value))}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold"
                >
                  {puestosCat
                    .filter((p) => p.area_funcional === manArea)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre}
                      </option>
                    ))}
                </select>
              </div>
              {/* Guía visual en vivo de los 6 bloques RENAPO de la CURP */}
              <div className="bg-white rounded-xl border border-sky-200 px-3 py-2">
                <div className="text-[10px] font-extrabold text-slate-600 uppercase">
                  Validación visual de CURP (bloque por bloque)
                </div>
                <CurpVisualGuide value={manCurp} />
              </div>

              {/* Alerta roja: CURP duplicada */}
              {dupCheck?.curp_duplicada && dupCheck.duplicado_curp && (
                <div className="p-3 rounded-xl bg-rose-50 border-2 border-rose-400 text-rose-950 flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="font-black">
                      ⚠ Esta CURP ya existe en el sistema: {dupCheck.duplicado_curp.nombre_completo}
                    </div>
                    <div className="text-[11px]">
                      {dupCheck.duplicado_curp.numero_empleado
                        ? `Empleado ${dupCheck.duplicado_curp.numero_empleado} (${dupCheck.duplicado_curp.estatus_laboral || "Histórico"})`
                        : `Solicitud ${dupCheck.duplicado_curp.folio} (${dupCheck.duplicado_curp.estado_solicitud})`}
                      {" — "}No es necesario duplicarlo; abre su ficha para continuar su proceso o reingreso.
                    </div>
                  </div>
                  {dupCheck.duplicado_curp.solicitud_id && (
                    <button
                      type="button"
                      onClick={() => {
                        const sid = dupCheck.duplicado_curp!.solicitud_id!;
                        setShowManualForm(false);
                        setSelectedId(sid);
                        void loadDetalle(sid);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-black text-xs"
                    >
                      Abrir ficha existente →
                    </button>
                  )}
                </div>
              )}

              {/* Alerta amarilla: Filtro de Homónimos */}
              {dupCheck && dupCheck.homonimos.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 border-2 border-amber-400 text-amber-950 space-y-2">
                  <div className="font-black">
                    ⚠ Filtro de Homónimos ({dupCheck.homonimos.length} coincidencia(s) por nombre o teléfono)
                  </div>
                  <div className="space-y-1">
                    {dupCheck.homonimos.map((h) => (
                      <div
                        key={h.solicitud_id}
                        className="bg-white rounded-lg px-2.5 py-1.5 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                      >
                        <div>
                          <strong>{h.nombre_completo}</strong> ({h.folio} · {h.estado}) ·{" "}
                          <span className="font-mono">{h.curp || "sin CURP"}</span> —{" "}
                          <span className="text-amber-900">{h.motivo}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setShowManualForm(false);
                            setSelectedId(h.solicitud_id);
                            void loadDetalle(h.solicitud_id);
                          }}
                          className="px-2 py-0.5 rounded bg-amber-700 text-white font-bold text-[10px]"
                        >
                          Ver ficha
                        </button>
                      </div>
                    ))}
                  </div>
                  <label className="flex items-center gap-2 font-bold text-[11px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmHomonimo}
                      onChange={(e) => setConfirmHomonimo(e.target.checked)}
                      className="w-4 h-4 accent-amber-700"
                    />
                    Confirmé que NO es la misma persona (es un homónimo distinto o su CURP es correcta)
                  </label>
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowManualForm(false)}
                  className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 font-bold text-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={
                    savingManual ||
                    !validarCurpVisual(manCurp).valido ||
                    Boolean(dupCheck && dupCheck.homonimos.length > 0 && !confirmHomonimo)
                  }
                  className="px-4 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 disabled:bg-slate-300 disabled:text-slate-500 text-white font-black"
                >
                  {savingManual ? "Registrando..." : "Guardar Candidato y Abrir Ficha"}
                </button>
              </div>
            </form>
          )}

          {showQrGen && <RhQrLinkGenerator />}

          {/* CRM de Reclutamiento (ATS): Avance contra vacantes + Actividad + Agenda */}
          <RhAtsResumenBar
            session={session}
            refreshKey={atsRefreshKey}
            onSelectCandidato={(cid) => {
              setSelectedId(cid);
              void loadDetalle(cid);
            }}
          />

          {/* Embudo clicable por estado */}
          <div className="bg-white rounded-2xl p-3.5 border border-slate-200 shadow-sm space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-emerald-700" />
                Embudo de Reclutamiento ({totalGlobalSolicitudes.toLocaleString("es-MX")} totales)
              </div>
              <button
                type="button"
                onClick={() => {
                  setSoloQrWeb((v) => !v);
                  setFilterCanal("");
                  setPageOffset(0);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                  soloQrWeb
                    ? "bg-emerald-700 text-white border-emerald-700 shadow-sm"
                    : "bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100"
                }`}
              >
                {soloQrWeb
                  ? `✓ Mostrando solo QR / Web (${totalQrWeb})`
                  : `Solo Portal QR / Web (${totalQrWeb})`}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setFilterEstado("");
                  setPageOffset(0);
                }}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                  filterEstado === ""
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                }`}
              >
                Todos ({totalGlobalSolicitudes.toLocaleString("es-MX")})
              </button>
              {ESTADOS.map((es) => {
                const cnt = resumenEstados[es] ?? 0;
                const active = filterEstado === es;
                return (
                  <button
                    key={es}
                    type="button"
                    onClick={() => {
                      setFilterEstado(active ? "" : es);
                      setPageOffset(0);
                    }}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                      active
                        ? "ring-2 ring-emerald-600 ring-offset-1 " + (ESTADO_STYLE[es] || "bg-slate-100")
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {ESTADO_LABEL[es] || es}{" "}
                    <span className="font-mono ml-0.5 opacity-80">
                      ({cnt.toLocaleString("es-MX")})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* KPIs por canal QR (clicables) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {canales.length === 0 ? (
              <div className="col-span-full bg-white rounded-xl p-4 border border-slate-200 text-xs text-slate-500">
                Aún no hay solicitudes registradas. Usa el botón{" "}
                <strong>Generar Enlace / QR</strong> para medir canales de reclutamiento.
              </div>
            ) : (
              canales.map((c) => {
                const isSelected = filterCanal === c.canal_origen;
                return (
                  <button
                    key={c.canal_origen}
                    type="button"
                    onClick={() => {
                      setSoloQrWeb(false);
                      setFilterCanal(isSelected ? "" : c.canal_origen);
                      setPageOffset(0);
                    }}
                    className={`text-left rounded-xl p-3.5 border shadow-sm transition ${
                      isSelected
                        ? "bg-emerald-50 border-emerald-500 ring-2 ring-emerald-400"
                        : "bg-white border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/30"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-bold text-emerald-700 uppercase truncate">
                        {c.canal_origen}
                      </span>
                      {isSelected && (
                        <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-700 text-white">
                          FILTRO
                        </span>
                      )}
                    </div>
                    <div className="text-2xl font-black text-slate-900">
                      {c.total_solicitudes.toLocaleString("es-MX")}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Nuevos: <strong>{c.nuevos}</strong> · Contratados:{" "}
                      <strong>{c.contratados}</strong> ({c.tasa_contratacion_pct}%)
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Filtros */}
          <div className="bg-white rounded-xl p-3 border border-slate-200 flex flex-wrap gap-2 items-center">
            <select
              value={filterArea}
              onChange={(e) => {
                setFilterArea(e.target.value);
                setPageOffset(0);
              }}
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
              onChange={(e) => {
                setFilterEstado(e.target.value);
                setPageOffset(0);
              }}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
            >
              <option value="">Todos los estados</option>
              {ESTADOS.map((es) => (
                <option key={es} value={es}>
                  {ESTADO_LABEL[es] || es}
                </option>
              ))}
            </select>
            <select
              value={filterCanal}
              onChange={(e) => {
                setFilterCanal(e.target.value);
                if (e.target.value) setSoloQrWeb(false);
                setPageOffset(0);
              }}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white max-w-[210px]"
            >
              <option value="">Todos los canales</option>
              {canales.map((c) => (
                <option key={c.canal_origen} value={c.canal_origen}>
                  {c.canal_origen} ({c.total_solicitudes})
                </option>
              ))}
            </select>
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Buscar nombre, CURP, folio o tel..."
              className="flex-1 min-w-[180px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            {(filterArea || filterEstado || filterCanal || soloQrWeb || searchQ) && (
              <button
                type="button"
                onClick={() => {
                  setFilterArea("");
                  setFilterEstado("");
                  setFilterCanal("");
                  setSoloQrWeb(false);
                  setSearchQ("");
                  setPageOffset(0);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
              >
                Limpiar
              </button>
            )}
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
                    { key: "curp", label: "CURP" },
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
            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col">
              <div className="px-4 py-2.5 bg-slate-50 border-b text-xs font-bold text-slate-700 flex items-center justify-between">
                <span>
                  Solicitudes ({listTotal.toLocaleString("es-MX")})
                </span>
                <span className="text-[11px] font-normal text-slate-500">
                  {listTotal === 0
                    ? "Sin resultados"
                    : `Mostrando ${pageOffset + 1}–${Math.min(
                        pageOffset + solicitudes.length,
                        listTotal
                      )}`}
                </span>
              </div>
              <div className="divide-y max-h-[600px] overflow-y-auto flex-1">
                {solicitudes.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No hay solicitudes que coincidan con los filtros actuales.
                  </div>
                ) : (
                  solicitudes.map((s) => (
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
                          <span
                            className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                              ESTADO_STYLE[s.estado] || "bg-slate-100 text-slate-800 border-slate-200"
                            }`}
                          >
                            {ESTADO_LABEL[s.estado] || s.estado}
                          </span>
                        </div>
                      </div>
                      <div className="font-bold text-sm text-slate-900 mt-0.5">{s.nombre_completo}</div>
                      <div className="text-[11px] text-slate-600">
                        {s.puesto_nombre} · {s.area_interes}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5 flex flex-wrap justify-between gap-1">
                        <span>
                          Canal: <strong>{s.canal_origen}</strong> · Tel: {s.telefono}
                        </span>
                        {s.curp && <span className="font-mono">{s.curp}</span>}
                      </div>
                    </button>
                  ))
                )}
              </div>
              {listTotal > PAGE_SIZE && (
                <div className="px-3 py-2 bg-slate-50 border-t flex items-center justify-between text-xs">
                  <button
                    type="button"
                    disabled={pageOffset === 0}
                    onClick={() => setPageOffset((o) => Math.max(0, o - PAGE_SIZE))}
                    className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 font-bold inline-flex items-center gap-1"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Anterior
                  </button>
                  <span className="text-[11px] text-slate-600 font-semibold">
                    Página {Math.floor(pageOffset / PAGE_SIZE) + 1} de{" "}
                    {Math.ceil(listTotal / PAGE_SIZE)}
                  </span>
                  <button
                    type="button"
                    disabled={pageOffset + PAGE_SIZE >= listTotal}
                    onClick={() => setPageOffset((o) => o + PAGE_SIZE)}
                    className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 font-bold inline-flex items-center gap-1"
                  >
                    Siguiente
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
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
                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono text-emerald-800 font-bold">
                        <span>{detalle.solicitud.folio}</span>
                        <button
                          type="button"
                          onClick={() => void handleCopyQuick("folio", detalle.solicitud.folio)}
                          className="p-0.5 rounded hover:bg-emerald-100 text-emerald-700"
                          title="Copiar folio"
                        >
                          {copiedField === "folio" ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <span className="text-slate-400">·</span>
                        <span>Canal {detalle.solicitud.canal_origen}</span>
                      </div>
                      <h3 className="text-base font-extrabold text-slate-900">
                        {detalle.solicitud.nombre_completo}
                      </h3>
                      <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2 mt-0.5">
                        <span>
                          {detalle.solicitud.puesto_nombre} ({detalle.solicitud.area_interes}) · Tel:{" "}
                          <strong>{detalle.solicitud.telefono}</strong>
                        </span>
                        {detalle.solicitud.telefono &&
                          detalle.solicitud.telefono.replace(/\D/g, "").length >= 10 && (
                            <a
                              href={`https://wa.me/52${detalle.solicitud.telefono
                                .replace(/\D/g, "")
                                .slice(-10)}?text=${encodeURIComponent(
                                `Hola ${detalle.solicitud.nombre_completo}, te contactamos de Recursos Humanos (NFA / BIO) respecto a tu solicitud ${detalle.solicitud.folio}.`
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-[10px] font-bold"
                            >
                              <MessageCircle className="w-3 h-3" />
                              WhatsApp
                            </a>
                          )}
                      </div>
                      {detalle.solicitud.es_reingreso && detalle.solicitud.alerta_reingreso && (
                        <div className="mt-2 p-2 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 text-[11px] font-semibold">
                          {detalle.solicitud.alerta_reingreso}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          document
                            .getElementById("expediente-candidato")
                            ?.scrollIntoView({ behavior: "smooth", block: "start" });
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1"
                        title="Ir directo a subir o revisar documentos del candidato"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Expediente (
                        {detalle.expediente_documentos.filter((d) => Boolean(d.ruta_archivo)).length}/
                        {detalle.expediente_documentos.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubView("entrevistas")}
                        className="px-2.5 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <UserCheck className="w-3.5 h-3.5" /> Entrevista
                      </button>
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

                  {/* Stepper visual de progreso */}
                  {detalle.solicitud.estado === "DESCARTADO" ? (
                    <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-center justify-between">
                      <span>Solicitud marcada como DESCARTADA</span>
                      <button
                        type="button"
                        onClick={() => void handleChangeEstado("EN_SELECCION")}
                        className="px-2.5 py-1 rounded-lg bg-white border border-rose-300 hover:bg-rose-100 text-[11px] font-bold"
                      >
                        Reactivar proceso
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-5 gap-1">
                      {STEPPER_ESTADOS.map((st, idx) => {
                        const currentIdx = STEPPER_ESTADOS.findIndex(
                          (x) => x.key === detalle.solicitud.estado
                        );
                        const done = currentIdx >= idx;
                        const isCurrent = currentIdx === idx;
                        return (
                          <div
                            key={st.key}
                            className={`text-center py-1.5 px-1 rounded-lg text-[10px] font-bold border transition ${
                              isCurrent
                                ? "bg-emerald-700 text-white border-emerald-700 shadow-sm"
                                : done
                                ? "bg-emerald-100 text-emerald-900 border-emerald-300"
                                : "bg-slate-50 text-slate-400 border-slate-200"
                            }`}
                          >
                            {st.label}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Bitácora rápida de llamadas / WhatsApp (ATS) */}
                  <RhAtsBitacoraCandidato
                    session={session}
                    solicitudId={detalle.solicitud.id}
                    onContactoGuardado={() => {
                      setAtsRefreshKey((k) => k + 1);
                      void loadDetalle(detalle.solicitud.id);
                      void loadPipeline();
                    }}
                  />

                  {/* Perfil Completo de Evaluación del Prospecto */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-[11px] grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <div>
                      <span className="text-slate-500 block">CURP</span>
                      <div className="flex items-center gap-1">
                        <strong className="font-mono text-slate-900">
                          {detalle.solicitud.curp || "—"}
                        </strong>
                        {detalle.solicitud.curp && (
                          <button
                            type="button"
                            onClick={() => void handleCopyQuick("curp", detalle.solicitud.curp)}
                            className="p-0.5 rounded hover:bg-slate-200 text-slate-600"
                            title="Copiar CURP"
                          >
                            {copiedField === "curp" ? (
                              <Check className="w-3 h-3 text-emerald-700" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        )}
                      </div>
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
                        {detalle.solicitud.requiere_villas
                          ? "Villas"
                          : !detalle.solicitud.requiere_transporte
                          ? "Propio"
                          : ""}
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
                    <div className="flex flex-wrap items-center justify-between gap-2">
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
                        {detalle.bateria_evaluacion.bateria_aprobada ? "BATERÍA APROBADA" : "PENDIENTE"}
                      </span>
                    </div>

                    {/* Barra de puntaje global */}
                    <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          detalle.bateria_evaluacion.bateria_aprobada
                            ? "bg-emerald-600"
                            : "bg-amber-500"
                        }`}
                        style={{
                          width: `${Math.min(
                            100,
                            Math.max(0, detalle.bateria_evaluacion.puntaje_total)
                          )}%`,
                        }}
                      />
                    </div>

                    <div className="space-y-1.5">
                      {detalle.bateria_evaluacion.pruebas.map((p) => (
                        <div
                          key={p.codigo}
                          className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex-1 min-w-[200px]">
                              <span className="font-mono font-bold text-emerald-800">{p.codigo}</span>{" "}
                              <span className="font-semibold text-slate-900">{p.nombre}</span>
                              {p.obligatorio && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                                  OBLIGATORIA (mín {p.puntaje_minimo_aprobatorio}/{p.ponderacion_maxima})
                                </span>
                              )}
                              {p.criterios_evaluacion && (
                                <div className="text-[10px] text-slate-500 mt-0.5">
                                  {p.criterios_evaluacion}
                                </div>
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
                                className="w-20 rounded border border-slate-300 px-2 py-1 text-xs text-right font-mono bg-white"
                                placeholder={`0-${p.ponderacion_maxima}`}
                              />
                              <span
                                className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full w-20 text-center ${
                                  p.resultado === "APTO"
                                    ? "bg-emerald-100 text-emerald-800"
                                    : p.resultado === "NO_APTO"
                                    ? "bg-rose-100 text-rose-800"
                                    : "bg-slate-200 text-slate-600"
                                }`}
                              >
                                {p.resultado}
                              </span>
                            </div>
                          </div>
                          <input
                            type="text"
                            value={scoreObs[p.codigo] ?? ""}
                            onChange={(e) =>
                              setScoreObs((prev) => ({ ...prev, [p.codigo]: e.target.value }))
                            }
                            placeholder="Observaciones del evaluador (opcional)..."
                            className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => void handleSaveEvaluaciones()}
                        className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
                      >
                        Guardar Calificaciones
                      </button>
                      {detalle.bateria_evaluacion.bateria_aprobada &&
                        (detalle.solicitud.estado === "NUEVO" ||
                          detalle.solicitud.estado === "EN_SELECCION") && (
                          <button
                            type="button"
                            onClick={() => void handleChangeEstado("PRUEBAS_APROBADAS")}
                            className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1"
                          >
                            Pasar a Pruebas Aprobadas
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                    </div>
                  </div>

                  {/* Checklist digital + subida real de archivos cifrados */}
                  {(() => {
                    const obligDocs = detalle.expediente_documentos.filter(
                      (d) => d.obligatorio_segun_esquema
                    );
                    const obligValidados = obligDocs.filter((d) => d.estatus === "VALIDADO").length;
                    const faltanOblig = obligDocs.length - obligValidados;
                    const archivosAdjuntos = detalle.expediente_documentos.filter((d) =>
                      Boolean(d.ruta_archivo)
                    ).length;
                    return (
                      <div
                        id="expediente-candidato"
                        className="space-y-2.5 border-t pt-3 scroll-mt-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-xs font-extrabold text-slate-800 flex flex-wrap items-center gap-1.5">
                            <FileText className="w-4 h-4 text-emerald-700" />
                            Expediente Documental del Candidato
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                faltanOblig === 0
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-amber-100 text-amber-900"
                              }`}
                            >
                              {obligValidados}/{obligDocs.length} obligatorios validados
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-900 text-[10px] font-bold">
                              {archivosAdjuntos} archivo(s) adjunto(s)
                            </span>
                          </h4>
                          {faltanOblig > 0 && (
                            <button
                              type="button"
                              disabled={validatingDocs}
                              onClick={() => void handleValidarObligatoriosPendientes()}
                              className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-[11px] font-bold disabled:opacity-50"
                            >
                              {validatingDocs
                                ? "Validando..."
                                : `Validar ${faltanOblig} obligatorio(s)`}
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Sube la foto o PDF de cada documento (se guarda cifrado y pasa automáticamente al expediente del empleado al contratarlo).
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {detalle.expediente_documentos.map((d) => {
                            const isUploading = uploadingDocType === d.tipo_documento;
                            const hasFile = Boolean(d.ruta_archivo);
                            return (
                              <div
                                key={d.id}
                                className={`p-2.5 rounded-xl border text-[11px] space-y-1.5 ${
                                  d.estatus === "VALIDADO"
                                    ? "bg-emerald-50/70 border-emerald-200"
                                    : d.estatus === "RECIBIDO"
                                    ? "bg-sky-50/70 border-sky-200"
                                    : d.estatus === "NO_APLICA"
                                    ? "bg-slate-50 border-slate-200 opacity-75"
                                    : "bg-amber-50/40 border-amber-200"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <span className="font-bold text-slate-900 block truncate">
                                      {DOC_TYPE_LABEL[d.tipo_documento] ||
                                        d.tipo_documento.replace(/_/g, " ")}
                                    </span>
                                    <div className="flex items-center gap-1.5">
                                      <span
                                        className={`text-[9px] font-bold uppercase ${
                                          d.obligatorio_segun_esquema
                                            ? "text-rose-700"
                                            : "text-slate-400"
                                        }`}
                                      >
                                        {d.obligatorio_segun_esquema ? "Obligatorio" : "Opcional"}
                                      </span>
                                      {hasFile && (
                                        <span className="text-[9px] font-bold text-emerald-700">
                                          · Archivo cifrado ✓
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <select
                                    value={d.estatus}
                                    onChange={(e) =>
                                      void handleUpdateDoc(d.tipo_documento, e.target.value)
                                    }
                                    className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px] bg-white font-semibold"
                                  >
                                    {DOC_STATUSES.map((st) => (
                                      <option key={st} value={st}>
                                        {DOC_STATUS_LABEL[st] || st}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5">
                                  <label className="cursor-pointer inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold text-[10px]">
                                    <Upload className="w-3 h-3 text-emerald-700" />
                                    {isUploading
                                      ? "Subiendo..."
                                      : hasFile
                                      ? "Reemplazar PDF/Foto"
                                      : "Subir PDF / Foto"}
                                    <input
                                      type="file"
                                      accept=".pdf,image/*"
                                      className="hidden"
                                      disabled={isUploading}
                                      onChange={(e) => {
                                        const f = e.target.files?.[0];
                                        if (f) void handleUploadCandDoc(d.tipo_documento, f);
                                        e.target.value = "";
                                      }}
                                    />
                                  </label>
                                  {hasFile && (
                                    <button
                                      type="button"
                                      onClick={() => void handleViewCandDoc(d)}
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-bold text-[10px]"
                                    >
                                      <Eye className="w-3 h-3" />
                                      Ver archivo
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Emisión paquete documental */}
                  <div className="space-y-2 border-t pt-3">
                    <h4 className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                      <FileSignature className="w-4 h-4 text-emerald-700" />
                      Paquete de Documentos para Firma (Contrato y Cartas)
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
                        <option value="JORNAL">{ESQUEMA_LABEL.JORNAL}</option>
                        <option value="DESTAJO">{ESQUEMA_LABEL.DESTAJO}</option>
                        <option value="SUELDO_FIJO">{ESQUEMA_LABEL.SUELDO_FIJO}</option>
                        <option value="ESPECIAL_EFECTIVO">{ESQUEMA_LABEL.ESPECIAL_EFECTIVO}</option>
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
                            <div className="flex flex-wrap items-center gap-1.5">
                              <select
                                value={doc.estatus_firma || "GENERADO"}
                                onChange={(e) => void handleUpdateFirmaEmitido(doc.id, e.target.value)}
                                title="Seguimiento de firma"
                                className="rounded bg-white border border-emerald-400 px-1.5 py-0.5 text-[10px] font-bold text-slate-800"
                              >
                                <option value="GENERADO">Pendiente firma</option>
                                <option value="FIRMADO">Firmado ✓</option>
                                <option value="DEVUELTO_CERRADO">Devuelto / Cerrado</option>
                                <option value="OBSERVADO">Observado</option>
                              </select>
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

                  {/* Contratación final con separación explícita IMSS_MERQRY vs ESPECIAL_CONTABILIDAD */}
                  {detalle.solicitud.estado === "CONTRATADO" ? (
                    <div className="border-t pt-3">
                      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs text-emerald-950 font-bold">
                          <ShieldCheck className="w-4 h-4 text-emerald-700" />
                          Candidato contratado y dado de alta en Personal Activo.
                        </div>
                        <button
                          type="button"
                          onClick={() => setSubView("personal")}
                          className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1"
                        >
                          Ver en Administración de Personal
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="border-t pt-3 space-y-2.5">
                      <div
                        className={`p-2.5 rounded-xl border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                          genEsquema === "ESPECIAL_EFECTIVO"
                            ? "bg-amber-50 border-amber-300 text-amber-950"
                            : "bg-emerald-50 border-emerald-200 text-emerald-950"
                        }`}
                      >
                        <div>
                          <span className="font-extrabold">
                            Tipo de nómina:{" "}
                            {genEsquema === "ESPECIAL_EFECTIVO"
                              ? "Efectivo Especial (Contabilidad)"
                              : "Nómina Formal IMSS (Merqry)"}
                          </span>
                          <span className="block text-[10px] opacity-80">
                            {genEsquema === "ESPECIAL_EFECTIVO"
                              ? "Separado estrictamente de nómina formal IMSS / Merqry."
                              : "Alta para nómina formal IMSS (Merqry permanece en modo solo lectura)."}
                          </span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-white/80 border text-[10px] font-mono font-bold">
                          {genEmpresa} · {genEsquema}
                        </span>
                      </div>

                      {detalle.solicitud.es_reingreso && detalle.solicitud.estado !== "DESCARTADO" && (
                        <label className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-xs font-bold text-amber-950 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={reingresoExpress}
                            onChange={(e) => setReingresoExpress(e.target.checked)}
                            className="w-4 h-4 accent-amber-700"
                          />
                          <span>
                            Reingreso Rápido: ex-trabajador limpio (contratar sin repetir toda la batería P1–A3)
                          </span>
                        </label>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          value={hireNumEmp}
                          onChange={(e) => setHireNumEmp(e.target.value)}
                          placeholder="Número empleado (ej. EMP-2027-101)"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                        />
                        <input
                          type="date"
                          value={hireFechaIngreso}
                          onChange={(e) => setHireFechaIngreso(e.target.value)}
                          title="Fecha de ingreso"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                        {!confirmingHire ? (
                          <button
                            type="button"
                            disabled={
                              !detalle.bateria_evaluacion.bateria_aprobada &&
                              !(
                                detalle.solicitud.es_reingreso &&
                                detalle.solicitud.estado !== "DESCARTADO" &&
                                reingresoExpress
                              )
                            }
                            onClick={() => setConfirmingHire(true)}
                            title={
                              detalle.bateria_evaluacion.bateria_aprobada ||
                              (detalle.solicitud.es_reingreso &&
                                detalle.solicitud.estado !== "DESCARTADO" &&
                                reingresoExpress)
                                ? "Dar de alta como empleado activo"
                                : "Primero aprueba la batería P1–A3"
                            }
                            className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:text-slate-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                          >
                            <UserCheck className="w-4 h-4" />
                            Contratar a Empleado Activo
                          </button>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleContratar()}
                              className="px-3 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-extrabold"
                            >
                              Confirmar Alta ({genEmpresa})
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmingHire(false)}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                            >
                              Cancelar
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Sub-vista: Editor de Contratos y Formatos Legales */
        <div className="space-y-4">
          <SectionGuide
            title="Contratos y Formatos Legales (Versionados)"
            purpose="Edita contratos, adéndums, cartas compromiso, responsivas, actas administrativas y cartas de no adeudo. Al guardar un cambio se crea una nueva versión sin alterar los documentos que ya firmaron empleados anteriores."
            steps={[
              "Filtra por categoría o busca un formato en la lista izquierda, o crea uno nuevo con '+ Nuevo Formato / Adéndum'.",
              "Modifica el texto o da clic en los botones verdes de arriba para insertar automáticamente el nombre, CURP, puesto o salario.",
              "Escribe el motivo del cambio y presiona 'Guardar Nueva Versión'.",
            ]}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-2xl p-3 border border-slate-200 shadow-sm">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: "TODOS", label: "Todos" },
                { id: "CONTRATOS", label: "Contratos y Adéndum" },
                { id: "RESPONSIVA", label: "Responsivas" },
                { id: "ADMINISTRACION", label: "Administración" },
                { id: "ACTA_ADMIN", label: "Actas Admin." },
                { id: "BAJAS", label: "Baja / No Adeudo" },
              ].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setTplCatFilter(cat.id)}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                    tplCatFilter === cat.id
                      ? "bg-emerald-800 text-white border-emerald-900"
                      : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowNewTpl((v) => !v)}
              className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              {showNewTpl ? "Cerrar formulario" : "+ Nuevo Formato / Adéndum / Responsiva"}
            </button>
          </div>

          {showNewTpl && (
            <form
              onSubmit={handleCrearNuevaPlantilla}
              className="bg-emerald-50/70 border-2 border-emerald-300 rounded-2xl p-4 space-y-3 text-xs"
            >
              <h4 className="font-black text-emerald-950">
                Crear Nuevo Formato Legal / Adéndum / Responsiva
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2">
                <input
                  required
                  value={newTplCodigo}
                  onChange={(e) => setNewTplCodigo(e.target.value.toUpperCase())}
                  placeholder="Clave (ej. DOC_ADENDUM_2027) *"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono font-bold"
                />
                <input
                  required
                  value={newTplNombre}
                  onChange={(e) => setNewTplNombre(e.target.value)}
                  placeholder="Nombre visible del formato *"
                  className="md:col-span-2 rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold"
                />
                <select
                  value={newTplCat}
                  onChange={(e) => setNewTplCat(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-bold"
                >
                  <option value="ADENDUM">Adéndum al Contrato</option>
                  <option value="CONTRATO">Contrato</option>
                  <option value="CONDICIONES">Condiciones / Reglamento</option>
                  <option value="RESPONSIVA">Responsiva</option>
                  <option value="ADMINISTRACION">Administración (Permiso/Préstamo)</option>
                  <option value="ACTA_ADMIN">Acta Administrativa</option>
                  <option value="INDUCCION">Inducción / Capacitación</option>
                  <option value="BAJA">Baja / Finiquito</option>
                  <option value="NO_ADEUDO">Carta de No Adeudo</option>
                  <option value="CARTA_COMPROMISO">Carta Compromiso</option>
                  <option value="AVISO_PRIVACIDAD">Aviso de Privacidad</option>
                </select>
                <div className="flex gap-1.5">
                  <select
                    value={newTplEmp}
                    onChange={(e) => setNewTplEmp(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-2 py-2 font-bold"
                  >
                    <option value="AMBAS">Ambas</option>
                    <option value="NFA">NFA</option>
                    <option value="BIO">BIO</option>
                  </select>
                  <select
                    value={newTplEsq}
                    onChange={(e) => setNewTplEsq(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-2 py-2 font-bold"
                  >
                    <option value="TODOS">Todos</option>
                    <option value="DESTAJO">Destajo</option>
                    <option value="JORNAL">Jornal</option>
                    <option value="SUELDO_FIJO">Sueldo fijo</option>
                    <option value="ESPECIAL_EFECTIVO">Especial</option>
                  </select>
                </div>
              </div>
              <textarea
                rows={6}
                required
                value={newTplBody}
                onChange={(e) => setNewTplBody(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewTpl(false)}
                  className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-black"
                >
                  Guardar Nuevo Formato (v1)
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b space-y-2">
                <div className="text-xs font-bold text-slate-700">
                  Formatos Vigentes ({plantillas.length})
                </div>
                <input
                  type="text"
                  value={tplSearch}
                  onChange={(e) => setTplSearch(e.target.value)}
                  placeholder="Buscar formato o contrato..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="divide-y max-h-[540px] overflow-y-auto">
                {plantillas
                  .filter((pl) => {
                    if (tplCatFilter === "CONTRATOS" && !["CONTRATO", "ADENDUM", "CONDICIONES"].includes(pl.categoria)) return false;
                    if (tplCatFilter === "RESPONSIVA" && !["RESPONSIVA", "CARTA_COMPROMISO", "AVISO_PRIVACIDAD", "INDUCCION"].includes(pl.categoria)) return false;
                    if (tplCatFilter === "ADMINISTRACION" && pl.categoria !== "ADMINISTRACION") return false;
                    if (tplCatFilter === "ACTA_ADMIN" && pl.categoria !== "ACTA_ADMIN") return false;
                    if (tplCatFilter === "BAJAS" && !["BAJA", "NO_ADEUDO"].includes(pl.categoria)) return false;
                    const q = tplSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      pl.nombre.toLowerCase().includes(q) ||
                      pl.codigo_plantilla.toLowerCase().includes(q) ||
                      pl.categoria.toLowerCase().includes(q)
                    );
                  })
                  .map((pl) => (
                    <button
                      key={pl.id}
                      onClick={() => handleSelectPlantilla(pl)}
                      className={`w-full text-left p-3.5 hover:bg-emerald-50/70 transition ${
                        activeTpl?.id === pl.id ? "bg-emerald-50 border-l-4 border-emerald-700" : ""
                      }`}
                    >
                      <div className="flex justify-between items-center">
                        <span className="font-mono text-[11px] font-bold text-emerald-800">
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
                        {activeTpl.nombre} (Versión {activeTpl.version_num})
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Clave: {activeTpl.codigo_plantilla} · Vigente desde {activeTpl.vigente_desde}
                      </p>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => void handlePreviewTpl()}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Ver cómo queda
                      </button>
                      <button
                        onClick={() => void handleLoadHistory()}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1"
                      >
                        <History className="w-3.5 h-3.5" />
                        Versiones anteriores
                      </button>
                    </div>
                  </div>

                  {/* Chips de marcadores dinámicos */}
                  <div>
                    <div className="text-[11px] font-bold text-slate-600 mb-1">
                      Datos que se llenan solos (clic para insertar en el texto):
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
                      placeholder="¿Qué cambiaste? (ej. Actualización de salario mínimo 2027)..."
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
                        Vista previa con datos de ejemplo:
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
                            {h.activo ? "VIGENTE" : "ANTERIOR"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="text-xs text-slate-500 py-10 text-center">
                  Selecciona un formato de la lista para editarlo.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
