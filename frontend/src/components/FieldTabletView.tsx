import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  Delete,
  History,
  KeyRound,
  Minus,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Scissors,
  Search,
  ShieldCheck,
  Snowflake,
  Sun,
  Truck,
  Volume2,
  VolumeX,
} from "lucide-react";
import { apiRequest } from "../api/client";
import { CamaraFriaFlujoPanel } from "./CamaraFriaFlujoPanel";
import { TabletCulturalesProgramadas } from "./TabletCulturalesProgramadas";
import type {
  AuthSession,
  CachedCatalogs,
  DailyEligibleWorker,
  EligibilitySnapshot,
  OutboxCommand,
} from "../types";
import { enqueueOfflineCommand, syncSingleCommand } from "../offline/syncEngine";

interface FieldTabletViewProps {
  session: AuthSession;
  snapshot: EligibilitySnapshot | null;
  catalogs: CachedCatalogs | null;
  simulatedOffline: boolean;
  onRefreshSnapshot: () => Promise<void>;
  onOutboxUpdated: () => Promise<void>;
}

type FieldTab = "cosecha" | "camioneta" | "culturales" | "trasplante";

interface SessionCaptureLog {
  id: string;
  hora: string;
  resumen: string;
  status: string;
  cajas?: number;
}

const LABORES_PRESET = [
  { codigo: "PODA_BROTES", label: "Poda Brotes", unidad: "SURCO", meta: 12 },
  { codigo: "TUTOREO", label: "Tutoreo", unidad: "SURCO", meta: 14 },
  { codigo: "DESHIERBE", label: "Deshierbe", unidad: "SURCO", meta: 10 },
  { codigo: "DESHOJE", label: "Deshoje", unidad: "SURCO", meta: 12 },
  { codigo: "LIMPIEZA_SURCO", label: "Limpieza Surco", unidad: "SURCO", meta: 15 },
  { codigo: "POLINIZACION", label: "Polinización", unidad: "PLANTA", meta: 200 },
  { codigo: "RIEGO_MANUAL", label: "Riego Manual", unidad: "HORA", meta: 8 },
];

function playFeedbackTone(kind: "ok" | "warn" | "err") {
  try {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate(kind === "err" ? [80, 40, 80] : kind === "warn" ? [50] : [30]);
    }
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = kind === "err" ? "sawtooth" : "sine";
    osc.frequency.value = kind === "ok" ? 880 : kind === "warn" ? 540 : 240;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (kind === "err" ? 0.22 : 0.1));
  } catch {
    // AudioContext opcional en dispositivos restringidos
  }
}

export const FieldTabletView: React.FC<FieldTabletViewProps> = ({
  session,
  snapshot,
  catalogs,
  simulatedOffline,
  onRefreshSnapshot,
  onOutboxUpdated,
}) => {
  const [subTab, setSubTab] = useState<FieldTab>("cosecha");
  const [workerSearch, setWorkerSearch] = useState("");
  const [selectedWorkerId, setSelectedWorkerId] = useState<string>("");
  const [recentWorkerIds, setRecentWorkerIds] = useState<string[]>([]);
  const [syncingSnap, setSyncingSnap] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmCierre, setConfirmCierre] = useState(false);
  const [showExtrasCosecha, setShowExtrasCosecha] = useState(false);
  const [sunMode, setSunMode] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [sessionLogs, setSessionLogs] = useState<SessionCaptureLog[]>([]);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(
    null
  );

  // Modal de Firma Electrónica con NIP (obligatoria para Cosecha, Culturales y Cierre)
  const [nipModal, setNipModal] = useState<{
    title: string;
    summary: string;
    worker: DailyEligibleWorker;
    onAuthorized: () => Promise<void>;
  } | null>(null);
  const [nipDigits, setNipDigits] = useState("");
  const [nipError, setNipError] = useState<string | null>(null);
  const [nipChecking, setNipChecking] = useState(false);

  const openNipModal = (
    title: string,
    summary: string,
    worker: DailyEligibleWorker,
    onAuthorized: () => Promise<void>
  ) => {
    setNipDigits("");
    setNipError(null);
    setNipModal({ title, summary, worker, onAuthorized });
  };

  const handleConfirmNip = async () => {
    if (!nipModal) return;
    if (nipDigits.length < 4) {
      setNipError("Ingresa los 4 dígitos de tu NIP.");
      if (soundEnabled) playFeedbackTone("err");
      return;
    }
    setNipError(null);
    setNipChecking(true);
    try {
      if (!simulatedOffline) {
        const res = await apiRequest<{
          valido: boolean;
          intentos_fallidos?: number;
          bloqueado?: boolean;
        }>("/api/v1/auth/nips/verificar", {
          method: "POST",
          token: session.access_token,
          body: { persona_id: nipModal.worker.person_id, nip: nipDigits },
        });
        if (!res.valido) {
          if (soundEnabled) playFeedbackTone("err");
          setNipDigits("");
          setNipError(
            res.bloqueado
              ? "NIP bloqueado 15 minutos por 5 intentos fallidos."
              : `NIP incorrecto (intento ${res.intentos_fallidos ?? 1} de 5). Intenta de nuevo.`
          );
          return;
        }
      }
      const action = nipModal.onAuthorized;
      setNipModal(null);
      setNipDigits("");
      await action();
    } catch (err2) {
      if (soundEnabled) playFeedbackTone("err");
      setNipDigits("");
      setNipError(err2 instanceof Error ? err2.message : "Error validando NIP.");
    } finally {
      setNipChecking(false);
    }
  };

  const searchInputRef = useRef<HTMLInputElement>(null);
  const todayIso = new Date().toISOString().slice(0, 10);

  // Estado formulario Cosecha (Diferenciada 3 Cultivos: Frambuesa / Fresa / Arándano)
  const [cultivoChipFilter, setCultivoChipFilter] = useState<"TODOS" | "FRAMB" | "FRESA" | "ARAND">("TODOS");
  const [loteId, setLoteId] = useState<number>(catalogs?.lotes[0]?.id ?? 1);
  const [cajasExp, setCajasExp] = useState<number>(10);
  const [cajasNac, setCajasNac] = useState<number>(0);
  const [cajasMerma, setCajasMerma] = useState<number>(0);
  const [clamsSueltos, setClamsSueltos] = useState<number>(0);
  const [clamsPorCaja, setClamsPorCaja] = useState<number>(12);
  const [cubetasCantidad, setCubetasCantidad] = useState<number>(4);
  const [ladoModulo, setLadoModulo] = useState<"NORTE" | "SUR" | "COMPLETO">("NORTE");
  const [rotacionHoy, setRotacionHoy] = useState<{
    dia_nombre: string;
    lote_id: number;
    codigo_lote: string;
    lado_modulo: "NORTE" | "SUR" | "COMPLETO";
  } | null>(null);
  const [codigoCaja, setCodigoCaja] = useState<string>(
    () => `CAJA-${todayIso.replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 9000)}`
  );

  useEffect(() => {
    if (simulatedOffline) return;
    let cancelled = false;
    apiRequest<{
      hoy_sugerido: {
        dia_nombre: string;
        lote_id: number;
        codigo_lote: string;
        lado_modulo: "NORTE" | "SUR" | "COMPLETO";
      } | null;
    }>(`/api/v1/cosecha/arandano/rotacion?fecha=${todayIso}`, { token: session.access_token })
      .then((res) => {
        if (!cancelled && res.hoy_sugerido) {
          setRotacionHoy(res.hoy_sugerido);
        }
      })
      .catch(() => {
        // Silencioso si está offline
      });
    return () => {
      cancelled = true;
    };
  }, [session.access_token, simulatedOffline, todayIso]);

  // Estado formulario Culturales
  const [laborCodigo, setLaborCodigo] = useState("PODA_BROTES");
  const [unidadMedida, setUnidadMedida] = useState("SURCO");
  const [metaDiaria, setMetaDiaria] = useState(12);
  const [cantidadRealizada, setCantidadRealizada] = useState(12);
  const [minutosTrabajados, setMinutosTrabajados] = useState(480);
  const [minutosPausa, setMinutosPausa] = useState(30);

  // Estado formulario Trasplante Multi-Camión
  const [codigoCamion, setCodigoCamion] = useState(
    () => `CAM-${todayIso.replace(/-/g, "")}-${Math.floor(10 + Math.random() * 89)}`
  );
  const [proveedor, setProveedor] = useState("Mastronardi Produce Limited");
  const [cajasPlasticas, setCajasPlasticas] = useState(26);
  const [selectedUnidadId, setSelectedUnidadId] = useState<number>(
    catalogs?.unidades[0]?.id ?? 3
  );

  const snapshotExpired = useMemo(() => {
    if (!snapshot) return true;
    return Date.now() > new Date(snapshot.expires_at).getTime();
  }, [snapshot]);

  const filteredWorkers = useMemo(() => {
    const list = snapshot?.workers ?? [];
    const q = workerSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (w) =>
        w.nombre_operativo.toLowerCase().includes(q) ||
        w.numero_empleado.toLowerCase().includes(q) ||
        w.clave_interna_qr.toLowerCase().includes(q)
    );
  }, [snapshot, workerSearch]);

  const activeWorker: DailyEligibleWorker | undefined = useMemo(() => {
    const list = snapshot?.workers ?? [];
    return list.find((w) => w.person_id === selectedWorkerId) ?? list[0];
  }, [snapshot, selectedWorkerId]);

  const recentWorkers = useMemo(() => {
    const list = snapshot?.workers ?? [];
    return recentWorkerIds
      .map((id) => list.find((w) => w.person_id === id))
      .filter((w): w is DailyEligibleWorker => Boolean(w));
  }, [snapshot, recentWorkerIds]);

  const activeLote = useMemo(() => {
    return catalogs?.lotes.find((l) => l.id === loteId) ?? catalogs?.lotes[0];
  }, [catalogs, loteId]);

  const activeCultivoModo: "FRAMB" | "FRESA" | "ARAND" = useMemo(() => {
    const raw = `${activeLote?.codigo_lote ?? ""} ${activeLote?.cultivo ?? ""}`.toUpperCase();
    if (raw.includes("ARAND")) return "ARAND";
    if (raw.includes("FRESA")) return "FRESA";
    return "FRAMB";
  }, [activeLote]);

  const filteredLotes = useMemo(() => {
    const list = catalogs?.lotes ?? [];
    if (cultivoChipFilter === "TODOS") return list;
    return list.filter((l) => {
      const raw = `${l.codigo_lote} ${l.cultivo}`.toUpperCase();
      if (cultivoChipFilter === "ARAND") return raw.includes("ARAND");
      if (cultivoChipFilter === "FRESA") return raw.includes("FRESA");
      return raw.includes("FRAMB");
    });
  }, [catalogs, cultivoChipFilter]);

  const loteBloqueadoPhi = Boolean(activeLote && activeLote.estatus_fitosanitario !== "LIBRE_CORTE");
  const totalCajas =
    activeCultivoModo === "FRESA"
      ? Number((clamsSueltos / Math.max(1, clamsPorCaja)).toFixed(2)) + cajasNac + cajasMerma
      : activeCultivoModo === "ARAND"
      ? 0
      : cajasExp + cajasNac + cajasMerma;
  const pctMerma = totalCajas > 0 ? (cajasMerma / totalCajas) * 100 : 0;
  const sessionTotalCajas = useMemo(
    () => sessionLogs.reduce((acc, item) => acc + (item.cajas ?? 0), 0),
    [sessionLogs]
  );

  const selectWorker = (worker: DailyEligibleWorker) => {
    setSelectedWorkerId(worker.person_id);
    setRecentWorkerIds((prev) => [worker.person_id, ...prev.filter((id) => id !== worker.person_id)].slice(0, 6));
    if (soundEnabled) playFeedbackTone("ok");
  };

  // Soporte directo para pistola escáner QR Bluetooth/USB (envía código + Enter)
  const handleQrSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const q = workerSearch.trim().toLowerCase();
    if (!q) return;
    const exact = (snapshot?.workers ?? []).find(
      (w) =>
        w.clave_interna_qr.toLowerCase() === q ||
        w.numero_empleado.toLowerCase() === q
    );
    const match = exact ?? filteredWorkers[0];
    if (match) {
      selectWorker(match);
      setWorkerSearch("");
      setFeedback({
        kind: "ok",
        text: `QR detectado: ${match.numero_empleado} — ${match.nombre_operativo}`,
      });
    } else {
      if (soundEnabled) playFeedbackTone("err");
      setFeedback({
        kind: "err",
        text: `No se encontró trabajador elegible para "${workerSearch}".`,
      });
    }
  };

  const dispatchViaOutbox = async (
    kind: OutboxCommand["command_kind"],
    endpoint: string,
    label: string,
    payload: Record<string, unknown>,
    cajasCount?: number
  ) => {
    setSubmitting(true);
    try {
      const queued = await enqueueOfflineCommand({
        command_kind: kind,
        endpoint,
        label,
        payload,
      });
      const finalCmd = await syncSingleCommand(queued, session.access_token, simulatedOffline);
      await onOutboxUpdated();

      const hora = new Date().toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      setSessionLogs((prev) => [
        { id: finalCmd.client_command_id, hora, resumen: label, status: finalCmd.status, cajas: cajasCount },
        ...prev.slice(0, 7),
      ]);

      if (finalCmd.status === "COMMITTED") {
        if (soundEnabled) playFeedbackTone("ok");
        setFeedback({
          kind: "ok",
          text: `¡Listo! Guardado correctamente — ${label}`,
        });
        setWorkerSearch("");
      } else if (finalCmd.status === "QUEUED" || finalCmd.status === "RETRY_WAIT") {
        if (soundEnabled) playFeedbackTone("warn");
        setFeedback({
          kind: "warn",
          text: `Guardado en la tablet (sin señal). Se enviará solo cuando vuelva el internet — ${label}`,
        });
        setWorkerSearch("");
      } else {
        if (soundEnabled) playFeedbackTone("err");
        setFeedback({
          kind: "err",
          text: `No se pudo guardar: ${finalCmd.last_error}`,
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCaptureCosecha = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (snapshotExpired) {
      if (soundEnabled) playFeedbackTone("err");
      setFeedback({
        kind: "err",
        text: "La lista del día venció. Toca 'Actualizar Lista' arriba antes de capturar.",
      });
      return;
    }
    if (!activeWorker || !activeLote) {
      if (soundEnabled) playFeedbackTone("err");
      setFeedback({ kind: "err", text: "Seleccione un trabajador elegible y un lote válido." });
      return;
    }
    if (loteBloqueadoPhi) {
      if (soundEnabled) playFeedbackTone("err");
      setFeedback({
        kind: "err",
        text: `Lote ${activeLote.codigo_lote} bloqueado por intervalo de seguridad (${activeLote.estatus_fitosanitario}).`,
      });
      return;
    }
    const tieneVolumen =
      activeCultivoModo === "ARAND"
        ? cubetasCantidad > 0
        : activeCultivoModo === "FRESA"
        ? cajasExp > 0 || clamsSueltos > 0 || cajasNac > 0 || cajasMerma > 0
        : totalCajas > 0 || clamsSueltos > 0;

    if (!tieneVolumen) {
      if (soundEnabled) playFeedbackTone("err");
      setFeedback({
        kind: "err",
        text:
          activeCultivoModo === "ARAND"
            ? "Capture al menos 0.5 cubetas antes de guardar."
            : activeCultivoModo === "FRESA"
            ? "Capture al menos 1 caja o 1 clam de Fresa antes de guardar."
            : "Capture al menos 1 caja o clam suelto antes de guardar.",
      });
      return;
    }

    const unidadCampo = activeCultivoModo === "ARAND" ? "CUBETA" : activeCultivoModo === "FRESA" ? (cajasExp > 0 ? "CAJA" : "CLAM") : "CAJA";
    const fresaPresLabel = clamsPorCaja === 4 ? "Caja 2 lb (4×2 lb)" : "Caja 1 lb (8×1 lb)";
    const resumenTexto =
      activeCultivoModo === "ARAND"
        ? `${cubetasCantidad} cubetas · ${activeLote.codigo_lote} (${ladoModulo})`
        : activeCultivoModo === "FRESA"
        ? `${fresaPresLabel}: ${cajasExp} cjs Exp + ${clamsSueltos} clams (${(cajasExp + clamsSueltos / Math.max(1, clamsPorCaja)).toFixed(2)} cjs eq.) · ${cajasNac} Nac · ${activeLote.codigo_lote}`
        : `${cajasExp} cjs Exp + ${clamsSueltos} clams sueltos · ${cajasNac} Nac · ${cajasMerma} Merma (${activeLote.codigo_lote})`;

    selectWorker(activeWorker);
    openNipModal(
      `Firma Electrónica · Cosecha ${activeCultivoModo}`,
      resumenTexto,
      activeWorker,
      async () => {
        await dispatchViaOutbox(
          "COSECHA_CAPTURA",
          "/api/v1/cosecha/capturas",
          `✓ NIP · ${activeCultivoModo} ${activeWorker.numero_empleado} · ${resumenTexto}`,
          {
            fecha: todayIso,
            lote_id: activeLote.id,
            persona_id: activeWorker.person_id,
            relacion_laboral_id: activeWorker.relacion_laboral_id,
            modo_captura: "VIVO",
            codigo_trazabilidad_caja: codigoCaja.trim(),
            unidad_campo: unidadCampo,
            cajas_exportacion: activeCultivoModo === "ARAND" ? 0 : cajasExp,
            cajas_nacional: activeCultivoModo === "ARAND" ? 0 : cajasNac,
            cajas_merma_rezaga: activeCultivoModo === "ARAND" ? 0 : cajasMerma,
            clams_sueltos: activeCultivoModo === "ARAND" ? 0 : clamsSueltos,
            clams_por_caja: clamsPorCaja,
            cubetas_cantidad: activeCultivoModo === "ARAND" ? cubetasCantidad : 0,
            lado_modulo: activeCultivoModo === "ARAND" ? ladoModulo : undefined,
            nip_confirmado: true,
          },
          activeCultivoModo === "ARAND" ? cubetasCantidad : totalCajas
        );
        setCodigoCaja(`${activeCultivoModo}-${todayIso.replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 9000)}`);
      }
    );
  };

  const handleCaptureCultural = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (snapshotExpired || !activeWorker || !activeLote) {
      if (soundEnabled) playFeedbackTone("err");
      setFeedback({
        kind: "err",
        text: "Requiere snapshot vigente, trabajador elegible y lote válido.",
      });
      return;
    }
    selectWorker(activeWorker);
    openNipModal(
      "Firma Electrónica de Labor Cultural / Llegada",
      `${laborCodigo} · ${cantidadRealizada} ${unidadMedida} en ${activeLote.codigo_lote}`,
      activeWorker,
      async () => {
        await dispatchViaOutbox(
          "CULTURAL_DIARIO",
          "/api/v1/cosecha/culturales",
          `✓ NIP · Cultural ${laborCodigo} · ${activeWorker.numero_empleado} (${cantidadRealizada} ${unidadMedida})`,
          {
            fecha: todayIso,
            lote_id: activeLote.id,
            persona_id: activeWorker.person_id,
            relacion_laboral_id: activeWorker.relacion_laboral_id,
            labor_codigo: laborCodigo.trim().toUpperCase(),
            unidad_medida: unidadMedida,
            meta_diaria: metaDiaria,
            cantidad_realizada: cantidadRealizada,
            minutos_trabajados: minutosTrabajados,
            minutos_pausa: minutosPausa,
          }
        );
      }
    );
  };

  const handleDeclareTruck = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const unidad =
      catalogs?.unidades.find((u) => u.id === selectedUnidadId) ?? catalogs?.unidades[0];
    if (!unidad) {
      setFeedback({ kind: "err", text: "Sincronice catálogos para cargar unidades operativas." });
      return;
    }
    await dispatchViaOutbox(
      "TRASPLANTE_CAMION",
      "/api/v1/trasplante/camiones/declare",
      `Camión ${codigoCamion} · ${cajasPlasticas} cajas (${unidad.clave})`,
      {
        empresa_id: unidad.empresa_id,
        sucursal_id: unidad.sucursal_id,
        unidad_operativa_id: unidad.id,
        codigo_camion: codigoCamion.trim().toUpperCase(),
        proveedor: proveedor.trim(),
        cajas_plasticas_recibidas: cajasPlasticas,
      },
      cajasPlasticas
    );
    setCodigoCamion(`CAM-${todayIso.replace(/-/g, "")}-${Math.floor(10 + Math.random() * 89)}`);
  };

  const handleRegistrarSobranteModulo = async () => {
    if (cajasExp <= 0) {
      setFeedback({
        kind: "err",
        text: "Captura al menos 1 caja en 'Cajas Exportación' para registrarla en la cuenta SOBRANTE_MODULO.",
      });
      return;
    }
    try {
      setSubmitting(true);
      setFeedback(null);
      const res = await apiRequest<{ codigo_trazabilidad: string; modulo: string; cajas_exportacion: number }>(
        "/api/v1/cosecha-2027/sobrante-modulo",
        {
          method: "POST",
          token: session.access_token,
          body: {
            lote_id: loteId,
            fecha: todayIso,
            cajas_exportacion: cajasExp,
            cajas_nacional: cajasNac,
            cajas_merma_rezaga: cajasMerma,
          },
        }
      );
      setFeedback({
        kind: "ok",
        text: `SOBRANTE_MODULO registrado (${res.cajas_exportacion} cajas en ${res.modulo} · folio ${res.codigo_trazabilidad}). Nunca acreditado a un cosechador.`,
      });
      setCajasExp(0);
      setClamsSueltos(0);
      setCajasNac(0);
      setCajasMerma(0);
    } catch (e: any) {
      setFeedback({ kind: "err", text: e?.message || "No se pudo registrar SOBRANTE_MODULO." });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCierreTecnicoUnidad = async () => {
    if (!activeWorker) {
      setFeedback({ kind: "err", text: "Selecciona el Supervisor o responsable que firma el Cierre con su NIP." });
      return;
    }
    const unidad =
      catalogs?.unidades.find((u) => u.id === selectedUnidadId) ?? catalogs?.unidades[0];
    if (!unidad) return;
    openNipModal(
      "Firma Electrónica de Cierre Técnico de Módulo/Unidad",
      `Cierre Técnico ${unidad.clave} (${todayIso}) — responsable ${activeWorker.numero_empleado}`,
      activeWorker,
      async () => {
        setConfirmCierre(false);
        setFeedback(null);
        await dispatchViaOutbox(
          "CIERRE_OPERATIVO",
          "/api/v1/cosecha/cierres",
          `✓ NIP · Cierre Técnico UNIDAD ${unidad.clave} (${todayIso})`,
          {
            empresa_id: unidad.empresa_id,
            sucursal_id: unidad.sucursal_id,
            unidad_operativa_id: unidad.id,
            fecha: todayIso,
            alcance_cierre: "UNIDAD",
          }
        );
      }
    );
  };

  const refreshSnap = async () => {
    setSyncingSnap(true);
    try {
      await onRefreshSnapshot();
    } finally {
      setSyncingSnap(false);
    }
  };

  const cardSurface = sunMode
    ? "bg-white border-2 border-slate-900 shadow-none"
    : "bg-white border border-slate-200 shadow-sm";

  const TouchStepper = ({
    label,
    value,
    onChange,
    accent,
    increments = [1, 5, 10],
  }: {
    label: string;
    value: number;
    onChange: (n: number) => void;
    accent: "emerald" | "blue" | "rose" | "slate";
    increments?: number[];
  }) => {
    const colorMap = {
      emerald: "border-emerald-400 bg-emerald-50/70 text-emerald-950",
      blue: "border-blue-400 bg-blue-50/70 text-blue-950",
      rose: "border-rose-400 bg-rose-50/70 text-rose-950",
      slate: "border-slate-300 bg-slate-50 text-slate-950",
    };
    return (
      <div className={`rounded-2xl border-2 p-3 space-y-2.5 select-none ${colorMap[accent]}`}>
        <div className="flex items-center justify-between">
          <span className="text-xs font-extrabold uppercase tracking-wide">{label}</span>
          <button
            type="button"
            onClick={() => onChange(0)}
            className="text-[11px] font-bold px-2 py-1 rounded-lg bg-white/80 border border-slate-300 active:scale-95 touch-manipulation inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" /> 0
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChange(Math.max(0, value - 1))}
            className="min-w-[52px] min-h-[52px] rounded-xl bg-white border-2 border-slate-300 active:scale-95 touch-manipulation flex items-center justify-center font-black text-slate-800 shadow-xs"
            aria-label={`Restar 1 a ${label}`}
          >
            <Minus className="w-5 h-5" />
          </button>
          <input
            type="number"
            min={0}
            step="0.5"
            inputMode="decimal"
            value={value}
            onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
            className="w-full min-h-[52px] rounded-xl border-2 border-slate-300 bg-white text-center text-2xl font-black"
          />
          <button
            type="button"
            onClick={() => onChange(value + 1)}
            className="min-w-[52px] min-h-[52px] rounded-xl bg-slate-900 text-white active:scale-95 touch-manipulation flex items-center justify-center font-black shadow-xs"
            aria-label={`Sumar 1 a ${label}`}
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {increments.map((inc) => (
            <button
              key={inc}
              type="button"
              onClick={() => onChange(value + inc)}
              className="min-h-[44px] rounded-xl bg-white border border-slate-300 hover:bg-slate-100 active:scale-95 touch-manipulation font-extrabold text-sm text-slate-900"
            >
              +{inc}
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className={`space-y-4 ${sunMode ? "text-black" : ""}`}>
      {/* Barra superior ergonómica Tablet: Snapshot + Modo Sol + Sonido */}
      <div
        className={`rounded-2xl border-2 p-3.5 flex flex-wrap items-center justify-between gap-3 ${
          snapshotExpired
            ? "bg-rose-50 border-rose-500 text-rose-950"
            : sunMode
            ? "bg-yellow-50 border-slate-900 text-black"
            : "bg-emerald-50 border-emerald-200 text-emerald-950"
        }`}
      >
        <div className="flex items-start gap-2.5">
          <Clock className="w-5 h-5 mt-0.5 shrink-0" />
          <div className="text-xs space-y-0.5">
            <div className="font-extrabold text-sm">
              Tablet de Campo · {snapshot?.workers.length ?? 0} personas listas hoy
              {sessionLogs.length > 0 && (
                <span className="ml-2 px-2 py-0.5 rounded-full bg-emerald-800 text-white text-[11px]">
                  Hoy: {sessionLogs.length} capturas · {sessionTotalCajas} cajas
                </span>
              )}
            </div>
            <div>
              {snapshot ? (
                <>
                  Día: <strong>{snapshot.fecha}</strong> · Lista vigente hasta:{" "}
                  <strong>{new Date(snapshot.expires_at).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}</strong>{" "}
                  {snapshotExpired && <span className="font-black text-rose-700">(VENCIDA — TOCA ACTUALIZAR)</span>}
                </>
              ) : (
                "Toca 'Actualizar Lista' antes de entrar al invernadero."
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSunMode((v) => !v)}
            className={`min-h-[44px] px-3 rounded-xl text-xs font-extrabold border-2 inline-flex items-center gap-1.5 touch-manipulation ${
              sunMode ? "bg-slate-900 text-yellow-300 border-slate-900" : "bg-white text-slate-800 border-slate-300"
            }`}
          >
            <Sun className="w-4 h-4" /> {sunMode ? "Modo Sol ON" : "Modo Sol"}
          </button>
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            className="min-h-[44px] px-3 rounded-xl text-xs font-extrabold border-2 bg-white text-slate-800 border-slate-300 inline-flex items-center gap-1.5 touch-manipulation"
            title="Confirmación sonora y vibración"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-700" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
            {soundEnabled ? "Beep ON" : "Silencio"}
          </button>
          <button
            type="button"
            onClick={refreshSnap}
            disabled={syncingSnap || simulatedOffline}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-emerald-800 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold shadow-sm touch-manipulation"
          >
            <RefreshCw className={`w-4 h-4 ${syncingSnap ? "animate-spin" : ""}`} />
            Actualizar Lista
          </button>
        </div>
      </div>

      {/* Selector sub-módulo Tablet (botones grandes táctiles min-h-52px) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-200/80 p-1.5 rounded-2xl">
        {[
          { id: "cosecha", label: "Cosecha", Icon: ClipboardList },
          { id: "camioneta", label: "Camioneta / Frío", Icon: Snowflake },
          { id: "culturales", label: "Culturales", Icon: Scissors },
          { id: "trasplante", label: "Trasplante", Icon: Truck },
        ].map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id as FieldTab)}
            className={`min-h-[52px] flex items-center justify-center gap-2 rounded-xl text-sm font-extrabold transition touch-manipulation ${
              subTab === id
                ? "bg-white text-emerald-950 shadow-md border-2 border-emerald-700"
                : "text-slate-700 hover:text-slate-950"
            }`}
          >
            <Icon className="w-5 h-5" />
            {label}
          </button>
        ))}
      </div>

      {feedback && (
        <div
          className={`rounded-2xl px-4 py-3.5 text-sm font-bold flex items-center gap-2.5 border-2 ${
            feedback.kind === "ok"
              ? "bg-emerald-50 border-emerald-500 text-emerald-950"
              : feedback.kind === "warn"
              ? "bg-amber-50 border-amber-500 text-amber-950"
              : "bg-rose-50 border-rose-600 text-rose-950"
          }`}
        >
          {feedback.kind === "ok" ? (
            <CheckCircle2 className="w-5 h-5 shrink-0" />
          ) : (
            <AlertTriangle className="w-5 h-5 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Selector ergonómico de Trabajador (QR + Recientes 1-tap) y Lotes en tarjetas táctiles */}
      {subTab !== "trasplante" && subTab !== "camioneta" && (
        <div className={`rounded-2xl p-4 grid lg:grid-cols-2 gap-4 ${cardSurface}`}>
          <div className="space-y-2.5">
            <label className="text-xs font-extrabold uppercase text-slate-700 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <QrCode className="w-4 h-4 text-emerald-700" />
                Escanear Gafete QR o Buscar Trabajador
              </span>
              <span className="text-[11px] font-semibold text-slate-500">Enter = Seleccionar</span>
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={workerSearch}
                onChange={(e) => setWorkerSearch(e.target.value)}
                onKeyDown={handleQrSearchKeyDown}
                placeholder="Apunta lector QR o escribe No. Empleado / Nombre..."
                className="w-full min-h-[48px] rounded-xl border-2 border-slate-300 pl-9 pr-3 text-base font-semibold"
              />
            </div>

            {recentWorkers.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {recentWorkers.map((rw) => (
                  <button
                    key={rw.person_id}
                    type="button"
                    onClick={() => selectWorker(rw)}
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-extrabold border-2 touch-manipulation ${
                      activeWorker?.person_id === rw.person_id
                        ? "bg-emerald-800 text-white border-emerald-900"
                        : "bg-slate-100 text-slate-800 border-slate-300"
                    }`}
                  >
                    {rw.numero_empleado} · {rw.nombre_operativo.split(" ")[0]}
                  </button>
                ))}
              </div>
            )}

            <select
              value={activeWorker?.person_id ?? ""}
              onChange={(e) => {
                const found = filteredWorkers.find((w) => w.person_id === e.target.value);
                if (found) selectWorker(found);
              }}
              className="w-full min-h-[48px] rounded-xl border-2 border-slate-300 px-3 text-sm font-bold bg-slate-50"
            >
              {filteredWorkers.map((w) => (
                <option key={w.person_id} value={w.person_id}>
                  {w.numero_empleado} — {w.nombre_operativo} ({w.funcion_operativa_vigente})
                </option>
              ))}
            </select>
            {activeWorker && (
              <div className="flex flex-wrap gap-1">
                {activeWorker.operaciones_autorizadas.map((op) => (
                  <span
                    key={op}
                    className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-950 text-[11px] font-extrabold"
                  >
                    {op}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-extrabold uppercase text-slate-700 block">
                Seleccionar Lote / Invernadero (1 toque)
              </label>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: "TODOS", label: "Todos" },
                    { id: "FRAMB", label: "Frambuesa" },
                    { id: "FRESA", label: "Fresa" },
                    { id: "ARAND", label: "Arándano" },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setCultivoChipFilter(c.id);
                      if (c.id === "ARAND" && rotacionHoy) {
                        setLoteId(rotacionHoy.lote_id);
                        setLadoModulo(rotacionHoy.lado_modulo);
                      } else if (c.id !== "TODOS") {
                        const first = (catalogs?.lotes ?? []).find((l) =>
                          `${l.codigo_lote} ${l.cultivo}`.toUpperCase().includes(c.id)
                        );
                        if (first) setLoteId(first.id);
                        if (c.id === "FRESA") setClamsPorCaja(8);
                        if (c.id === "FRAMB") setClamsPorCaja(12);
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black border touch-manipulation ${
                      cultivoChipFilter === c.id
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-slate-100 text-slate-700 border-slate-300"
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-40 overflow-y-auto pr-1">
              {filteredLotes.map((l) => {
                const blocked = l.estatus_fitosanitario !== "LIBRE_CORTE";
                const selected = activeLote?.id === l.id;
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setLoteId(l.id)}
                    className={`min-h-[54px] p-2 rounded-xl border-2 text-left transition touch-manipulation active:scale-95 ${
                      blocked
                        ? selected
                          ? "bg-rose-700 text-white border-rose-900"
                          : "bg-rose-50 text-rose-900 border-rose-300"
                        : selected
                        ? "bg-emerald-800 text-white border-emerald-950 shadow-sm"
                        : "bg-slate-50 text-slate-900 border-slate-300 hover:bg-emerald-50"
                    }`}
                  >
                    <div className="font-mono font-black text-xs">{l.codigo_lote}</div>
                    <div className="text-[11px] truncate opacity-90">{l.cultivo} · {l.variedad}</div>
                    {blocked && <div className="text-[10px] font-black uppercase">NO CORTAR</div>}
                  </button>
                );
              })}
            </div>
            {loteBloqueadoPhi && activeLote && (
              <div className="p-3 rounded-xl bg-rose-100 border-2 border-rose-500 text-rose-950 text-xs font-black flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                NO SE PUEDE CORTAR EN {activeLote.codigo_lote}: aplicación reciente ({activeLote.estatus_fitosanitario})
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB COSECHA */}
      {subTab === "cosecha" && (
        <form onSubmit={handleCaptureCosecha} className={`rounded-2xl p-4 sm:p-5 space-y-4 ${cardSurface}`}>
          {/* Barra visual de pasos 1 -> 2 -> 3 para captura táctil sin errores */}
          <div className="grid grid-cols-3 gap-2 text-[11px]">
            <div
              className={`rounded-xl px-3 py-2 border font-bold flex items-center gap-2 ${
                activeLote && !loteBloqueadoPhi
                  ? "bg-emerald-50 border-emerald-300 text-emerald-950"
                  : "bg-amber-50 border-amber-300 text-amber-950"
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-emerald-800 text-white text-[10px] font-black flex items-center justify-center shrink-0">
                1
              </span>
              <span className="truncate">
                Lote: <strong>{activeLote?.codigo_lote ?? "Elegir"}</strong>
              </span>
            </div>
            <div
              className={`rounded-xl px-3 py-2 border font-bold flex items-center gap-2 ${
                activeWorker
                  ? "bg-emerald-50 border-emerald-300 text-emerald-950"
                  : "bg-amber-50 border-amber-300 text-amber-950"
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-emerald-800 text-white text-[10px] font-black flex items-center justify-center shrink-0">
                2
              </span>
              <span className="truncate">
                Persona: <strong>{activeWorker ? activeWorker.numero_empleado : "Elegir"}</strong>
              </span>
            </div>
            <div
              className={`rounded-xl px-3 py-2 border font-bold flex items-center gap-2 ${
                (activeCultivoModo === "ARAND" ? cubetasCantidad > 0 : cajasExp + clamsSueltos + cajasNac + cajasMerma > 0)
                  ? "bg-emerald-50 border-emerald-300 text-emerald-950"
                  : "bg-slate-50 border-slate-200 text-slate-600"
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-emerald-800 text-white text-[10px] font-black flex items-center justify-center shrink-0">
                3
              </span>
              <span className="truncate">Volumen y Firma NIP</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-black text-base text-slate-950">
                Captura de Cosecha ·{" "}
                <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-900 text-xs font-black">
                  {activeCultivoModo === "FRAMB"
                    ? "FRAMBUESA (Cajas + Clams sueltos)"
                    : activeCultivoModo === "FRESA"
                    ? "FRESA (Caja 1 lb / 2 lb + Clams)"
                    : "ARÁNDANO (Cubetas por persona / medio módulo)"}
                </span>
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Fecha: {todayIso} · Lote activo: <strong>{activeLote?.codigo_lote ?? "—"}</strong>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setCajasExp(0);
                  setClamsSueltos(0);
                  setCajasNac(0);
                  setCajasMerma(0);
                  setCubetasCantidad(0);
                }}
                className="min-h-[42px] text-xs px-3 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold touch-manipulation"
                title="Poner todos los contadores en cero"
              >
                Poner en 0
              </button>
            </div>
          </div>

          {/* MODO FRAMBUESA: Al frente solo Exportación y Clams; Nacional/Merma desplegables */}
          {activeCultivoModo === "FRAMB" && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <TouchStepper label="Cajas Exportación" value={cajasExp} onChange={setCajasExp} accent="emerald" />
                <TouchStepper
                  label="Clams Sueltos (0–11)"
                  value={clamsSueltos}
                  onChange={setClamsSueltos}
                  accent="slate"
                  increments={[1, 3, 6]}
                />
              </div>
              <button
                type="button"
                onClick={() => setShowExtrasCosecha((v) => !v)}
                className="min-h-[42px] px-3.5 rounded-xl border-2 border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-extrabold touch-manipulation"
              >
                {showExtrasCosecha
                  ? "▲ Ocultar Nacional, Merma y Folio"
                  : `▼ ¿Hubo Nacional o Merma?${cajasNac + cajasMerma > 0 ? ` (${cajasNac} Nac · ${cajasMerma} Merma)` : " (Toca aquí)"}`}
              </button>
              {showExtrasCosecha && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <TouchStepper label="Cajas Nacional" value={cajasNac} onChange={setCajasNac} accent="blue" increments={[1, 2, 5]} />
                  <TouchStepper label="Merma / Rezaga" value={cajasMerma} onChange={setCajasMerma} accent="rose" increments={[1, 2, 5]} />
                </div>
              )}
            </div>
          )}

          {/* MODO FRESA: Presentación 1 lb (8x1) o 2 lb (4x2), Cajas + Clams al frente, Nacional/Merma desplegables */}
          {activeCultivoModo === "FRESA" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2 text-xs text-rose-950">
                <span className="font-bold">
                  Elige el tamaño de caja de Fresa:
                </span>
                <div className="flex items-center gap-1.5">
                  {[
                    { n: 8, label: "Caja 1 lb (8×1 lb)" },
                    { n: 4, label: "Caja 2 lb (4×2 lb)" },
                  ].map((opt) => (
                    <button
                      key={opt.n}
                      type="button"
                      onClick={() => setClamsPorCaja(opt.n)}
                      className={`min-h-[38px] px-3 py-1 rounded-lg font-black border touch-manipulation ${
                        clamsPorCaja === opt.n
                          ? "bg-rose-700 text-white border-rose-900"
                          : "bg-white text-rose-900 border-rose-300"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <TouchStepper
                  label={clamsPorCaja === 4 ? "Cajas 2 lb (4×2)" : "Cajas 1 lb (8×1)"}
                  value={cajasExp}
                  onChange={setCajasExp}
                  accent="emerald"
                />
                <TouchStepper
                  label={`Clams Sueltos (0–${clamsPorCaja - 1})`}
                  value={clamsSueltos}
                  onChange={setClamsSueltos}
                  accent="slate"
                  increments={clamsPorCaja === 4 ? [1, 2, 4] : [1, 4, 8]}
                />
              </div>
              <button
                type="button"
                onClick={() => setShowExtrasCosecha((v) => !v)}
                className="min-h-[42px] px-3.5 rounded-xl border-2 border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-extrabold touch-manipulation"
              >
                {showExtrasCosecha
                  ? "▲ Ocultar Nacional, Merma y Folio"
                  : `▼ ¿Hubo Nacional o Merma?${cajasNac + cajasMerma > 0 ? ` (${cajasNac} Nac · ${cajasMerma} Merma)` : " (Toca aquí)"}`}
              </button>
              {showExtrasCosecha && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <TouchStepper label="Cajas Nacional" value={cajasNac} onChange={setCajasNac} accent="blue" increments={[1, 2, 5]} />
                  <TouchStepper label="Merma / Rezaga" value={cajasMerma} onChange={setCajasMerma} accent="rose" increments={[1, 2, 5]} />
                </div>
              )}
            </div>
          )}

          {/* MODO ARÁNDANO: Rotación hoy (6 medios módulos) + Lado Norte/Sur + Cubetas */}
          {activeCultivoModo === "ARAND" && (
            <div className="space-y-3">
              {rotacionHoy && (
                <div className="rounded-xl bg-indigo-50 border-2 border-indigo-300 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-950">
                  <div>
                    <span className="font-black uppercase">Rotación Arándano ({rotacionHoy.dia_nombre}):</span>{" "}
                    Hoy toca <strong>{rotacionHoy.codigo_lote}</strong> · lado{" "}
                    <strong className="px-1.5 py-0.5 rounded bg-indigo-700 text-white">{rotacionHoy.lado_modulo}</strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setLoteId(rotacionHoy.lote_id);
                      setLadoModulo(rotacionHoy.lado_modulo);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-indigo-700 text-white font-black touch-manipulation"
                  >
                    Aplicar Módulo de Hoy
                  </button>
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <TouchStepper
                  label="Cubetas Recolectadas"
                  value={cubetasCantidad}
                  onChange={setCubetasCantidad}
                  accent="blue"
                  increments={[1, 2, 5]}
                />
                <div className="rounded-2xl border-2 border-indigo-200 bg-indigo-50/50 p-3.5 space-y-2.5">
                  <span className="text-xs font-extrabold uppercase text-indigo-950 block">
                    Medio Módulo / Sección (Norte / Sur)
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(["NORTE", "SUR", "COMPLETO"] as const).map((lado) => (
                      <button
                        key={lado}
                        type="button"
                        onClick={() => setLadoModulo(lado)}
                        className={`min-h-[52px] rounded-xl font-black text-xs border-2 touch-manipulation ${
                          ladoModulo === lado
                            ? "bg-indigo-800 text-white border-indigo-950"
                            : "bg-white text-indigo-900 border-indigo-200"
                        }`}
                      >
                        {lado}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-indigo-900">
                    Las cubetas de Arándano pasan directo a estación de <strong>Pesaje de Clams (meta 2.140 kg netos / 12×6 oz sin tara)</strong> en Empaque.
                  </p>
                </div>
              </div>
            </div>
          )}

          {showExtrasCosecha && (
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Folio de caja (se genera solo, no necesitas cambiarlo)
              </label>
              <input
                type="text"
                value={codigoCaja}
                onChange={(e) => setCodigoCaja(e.target.value)}
                required
                className="w-full min-h-[44px] rounded-xl border-2 border-slate-300 px-3 text-sm font-mono font-bold"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-100 rounded-xl px-4 py-3 text-sm border border-slate-300">
            {activeCultivoModo === "ARAND" ? (
              <span>
                Resumen: <strong className="text-lg">{cubetasCantidad} cubetas</strong> · Lado{" "}
                <strong className="text-indigo-800">{ladoModulo}</strong>
              </span>
            ) : activeCultivoModo === "FRESA" ? (
              <span>
                Resumen: <strong className="text-lg">{cajasExp} cajas</strong>
                {clamsSueltos > 0 && <strong className="text-emerald-800"> + {clamsSueltos} clams</strong>}
              </span>
            ) : (
              <span>
                Resumen: <strong className="text-lg">{totalCajas} cajas</strong>
                {clamsSueltos > 0 && <strong className="text-emerald-800"> + {clamsSueltos} clams</strong>}
                {cajasMerma > 0 && (
                  <>
                    {" · "}Merma:{" "}
                    <strong className={pctMerma > 7 ? "text-rose-700" : "text-emerald-800"}>
                      {pctMerma.toFixed(1)}%
                    </strong>
                  </>
                )}
              </span>
            )}
            {pctMerma > 7 && activeCultivoModo !== "ARAND" && (
              <span className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-black">
                MERMA ALTA (&gt; 7%)
              </span>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || loteBloqueadoPhi}
            className="w-full min-h-[64px] bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-400 text-white rounded-2xl font-black text-base sm:text-lg shadow-md active:scale-[0.99] transition touch-manipulation"
          >
            {submitting
              ? "Guardando..."
              : loteBloqueadoPhi
              ? "NO SE PUEDE CORTAR EN ESTE LOTE (APLICACIÓN RECIENTE)"
              : activeCultivoModo === "ARAND"
              ? `GUARDAR ${cubetasCantidad} CUBETAS · ${activeWorker?.nombre_operativo.split(" ")[0] ?? "TRABAJADOR"} (Firma NIP)`
              : activeCultivoModo === "FRESA"
              ? `GUARDAR ${cajasExp} CAJAS${clamsSueltos > 0 ? ` + ${clamsSueltos} CLAMS` : ""} · ${activeWorker?.nombre_operativo.split(" ")[0] ?? "TRABAJADOR"} (Firma NIP)`
              : `GUARDAR ${totalCajas} CAJAS${clamsSueltos > 0 ? ` + ${clamsSueltos} CLAMS` : ""} · ${activeWorker?.nombre_operativo.split(" ")[0] ?? "TRABAJADOR"} (Firma NIP)`}
          </button>

          {/* Opciones de cierre separadas abajo para evitar toques accidentales */}
          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-500">
              Opciones de fin de turno / módulo:
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleRegistrarSobranteModulo}
                disabled={submitting}
                className="min-h-[42px] text-xs px-3 rounded-xl border-2 border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-950 font-extrabold touch-manipulation"
                title="Registrar cajas armadas con sobrantes de línea"
              >
                + Cajas Sobrantes del Módulo
              </button>
              <button
                type="button"
                onClick={handleCierreTecnicoUnidad}
                className={`min-h-[42px] text-xs px-3.5 rounded-xl border-2 font-extrabold touch-manipulation ${
                  confirmCierre
                    ? "bg-rose-700 text-white border-rose-900 animate-pulse"
                    : "border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-950"
                }`}
              >
                {confirmCierre ? "¿Seguro? Toca otra vez para cerrar el día" : "Cerrar Día del Módulo"}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* SUB-TAB CAMIONETA / CÁMARA FRÍA */}
      {subTab === "camioneta" && (
        <CamaraFriaFlujoPanel session={session} catalogs={catalogs} compactTablet />
      )}

      {/* SUB-TAB CULTURALES */}
      {subTab === "culturales" && (
        <div className="space-y-4">
          <TabletCulturalesProgramadas
            session={session}
            workers={snapshot?.workers ?? []}
            onRequestNip={openNipModal}
          />
          <form onSubmit={handleCaptureCultural} className={`rounded-2xl p-4 sm:p-5 space-y-4 ${cardSurface}`}>
          <h2 className="font-black text-base text-slate-950">
            Labores Culturales Individuales ({todayIso})
          </h2>

          {/* Chips táctiles 1-toque de labores frecuentes */}
          <div className="space-y-1.5">
            <span className="text-xs font-extrabold uppercase text-slate-600">Labor Frecuente (1 toque):</span>
            <div className="flex flex-wrap gap-2">
              {LABORES_PRESET.map((lp) => (
                <button
                  key={lp.codigo}
                  type="button"
                  onClick={() => {
                    setLaborCodigo(lp.codigo);
                    setUnidadMedida(lp.unidad);
                    setMetaDiaria(lp.meta);
                    setCantidadRealizada(lp.meta);
                  }}
                  className={`min-h-[42px] px-3.5 rounded-xl text-xs font-extrabold border-2 touch-manipulation ${
                    laborCodigo === lp.codigo
                      ? "bg-emerald-800 text-white border-emerald-950"
                      : "bg-slate-50 text-slate-800 border-slate-300"
                  }`}
                >
                  {lp.label} ({lp.unidad})
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <TouchStepper
              label={`Cantidad Realizada (${unidadMedida})`}
              value={cantidadRealizada}
              onChange={setCantidadRealizada}
              accent="emerald"
              increments={[1, 5, 10]}
            />
            <div className="space-y-3 bg-slate-50 p-3 rounded-2xl border-2 border-slate-200">
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Código Labor</label>
                  <input
                    type="text"
                    value={laborCodigo}
                    onChange={(e) => setLaborCodigo(e.target.value.toUpperCase())}
                    required
                    className="w-full min-h-[42px] rounded-xl border border-slate-300 px-2.5 font-bold bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Meta Diaria</label>
                  <input
                    type="number"
                    min={0}
                    value={metaDiaria}
                    onChange={(e) => setMetaDiaria(Number(e.target.value))}
                    className="w-full min-h-[42px] rounded-xl border border-slate-300 px-2.5 font-bold bg-white"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <span className="text-xs font-bold text-slate-600">Jornada rápida (Minutos):</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { label: "4h (240m)", m: 240, p: 0 },
                    { label: "8h (480m)", m: 480, p: 30 },
                    { label: "10h (600m)", m: 600, p: 30 },
                  ].map((j) => (
                    <button
                      key={j.m}
                      type="button"
                      onClick={() => {
                        setMinutosTrabajados(j.m);
                        setMinutosPausa(j.p);
                      }}
                      className={`min-h-[42px] rounded-xl text-xs font-extrabold border-2 touch-manipulation ${
                        minutosTrabajados === j.m
                          ? "bg-slate-900 text-white border-slate-900"
                          : "bg-white text-slate-800 border-slate-300"
                      }`}
                    >
                      {j.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[56px] bg-emerald-800 hover:bg-emerald-700 disabled:bg-slate-400 text-white rounded-2xl font-black text-base shadow-md touch-manipulation"
          >
            {submitting ? "Guardando..." : `REGISTRAR ${laborCodigo} (${cantidadRealizada} ${unidadMedida})`}
          </button>
          </form>
        </div>
      )}

      {/* SUB-TAB TRASPLANTE MULTI-CAMIÓN */}
      {subTab === "trasplante" && (
        <form onSubmit={handleDeclareTruck} className={`rounded-2xl p-4 sm:p-5 space-y-4 ${cardSurface}`}>
          <h2 className="font-black text-base text-slate-950">
            Recibir Camión de Planta (Trasplante)
          </h2>
          <div className="grid md:grid-cols-2 gap-4">
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Unidad Operativa</label>
                <select
                  value={selectedUnidadId}
                  onChange={(e) => setSelectedUnidadId(Number(e.target.value))}
                  className="w-full min-h-[48px] rounded-xl border-2 border-slate-300 px-3 text-sm font-bold bg-white"
                >
                  {(catalogs?.unidades ?? []).map((u) => (
                    <option key={u.id} value={u.id}>
                      #{u.id} · {u.clave} — {u.nombre} (Emp {u.empresa_id})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Código Camión</label>
                <input
                  type="text"
                  value={codigoCamion}
                  onChange={(e) => setCodigoCamion(e.target.value.toUpperCase())}
                  required
                  className="w-full min-h-[48px] rounded-xl border-2 border-slate-300 px-3 text-sm font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Proveedor de Planta</label>
                <input
                  type="text"
                  value={proveedor}
                  onChange={(e) => setProveedor(e.target.value)}
                  required
                  className="w-full min-h-[48px] rounded-xl border-2 border-slate-300 px-3 text-sm font-semibold"
                />
              </div>
            </div>
            <TouchStepper
              label="Cajas Plásticas Recibidas"
              value={cajasPlasticas}
              onChange={(n) => setCajasPlasticas(Math.max(1, n))}
              accent="blue"
              increments={[1, 5, 10]}
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[56px] bg-emerald-800 hover:bg-emerald-700 disabled:bg-slate-400 text-white rounded-2xl font-black text-base shadow-md touch-manipulation"
          >
            {submitting ? "Guardando..." : `DECLARAR CAMIÓN ${codigoCamion} (${cajasPlasticas} CAJAS)`}
          </button>
        </form>
      )}

      {/* Mini-historial táctil de últimas capturas en esta sesión */}
      {sessionLogs.length > 0 && (
        <div className={`rounded-2xl p-4 space-y-2 ${cardSurface}`}>
          <h3 className="text-xs font-extrabold uppercase text-slate-700 flex items-center gap-1.5">
            <History className="w-4 h-4 text-emerald-700" />
            Últimas Capturas de Esta Sesión ({sessionLogs.length})
          </h3>
          <div className="space-y-1.5">
            {sessionLogs.map((log) => (
              <div
                key={log.id}
                className="flex items-center justify-between gap-2 text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2"
              >
                <span className="font-mono text-slate-500">{log.hora}</span>
                <span className="font-bold text-slate-900 flex-1 truncate">{log.resumen}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                    log.status === "COMMITTED"
                      ? "bg-emerald-100 text-emerald-900"
                      : "bg-amber-100 text-amber-900"
                  }`}
                >
                  {log.status === "COMMITTED" ? "Enviado ✓" : "En tablet"}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      {/* MODAL TÁCTIL DE FIRMA ELECTRÓNICA CON NIP (4 DÍGITOS) */}
      {nipModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border-2 border-emerald-700 shadow-2xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-black uppercase tracking-wide text-emerald-700 flex items-center gap-1">
                  <ShieldCheck className="w-4 h-4" /> Firma Electrónica con NIP
                </div>
                <h3 className="text-base font-black text-slate-950 mt-0.5">{nipModal.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setNipModal(null)}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold"
              >
                Cancelar
              </button>
            </div>

            <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-1 text-xs">
              <div className="font-black text-emerald-950 text-sm">
                {nipModal.worker.numero_empleado} · {nipModal.worker.nombre_operativo}
              </div>
              <div className="text-emerald-900 font-semibold">{nipModal.summary}</div>
            </div>

            {/* Indicador visual de 4 dígitos */}
            <div className="flex items-center justify-center gap-3 py-1">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className={`w-12 h-12 rounded-2xl border-2 flex items-center justify-center text-2xl font-black ${
                    nipDigits.length > i
                      ? "border-emerald-700 bg-emerald-50 text-emerald-900"
                      : "border-slate-300 bg-slate-50 text-slate-300"
                  }`}
                >
                  {nipDigits.length > i ? "●" : "○"}
                </div>
              ))}
            </div>

            {nipError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold text-center">
                {nipError}
              </div>
            )}

            {/* Teclado numérico táctil grande */}
            <div className="grid grid-cols-3 gap-2">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => {
                    if (nipDigits.length < 6) setNipDigits((p) => p + d);
                  }}
                  className="min-h-[56px] rounded-2xl bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-950 text-xl font-black touch-manipulation"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setNipDigits((p) => p.slice(0, -1))}
                className="min-h-[56px] rounded-2xl bg-rose-50 hover:bg-rose-100 active:scale-95 text-rose-800 text-sm font-black inline-flex items-center justify-center gap-1 touch-manipulation"
              >
                <Delete className="w-5 h-5" /> Borrar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (nipDigits.length < 6) setNipDigits((p) => p + "0");
                }}
                className="min-h-[56px] rounded-2xl bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-950 text-xl font-black touch-manipulation"
              >
                0
              </button>
              <button
                type="button"
                disabled={nipChecking || nipDigits.length < 4}
                onClick={() => void handleConfirmNip()}
                className="min-h-[56px] rounded-2xl bg-emerald-800 hover:bg-emerald-900 disabled:bg-slate-300 text-white text-sm font-black inline-flex items-center justify-center gap-1 touch-manipulation"
              >
                <KeyRound className="w-4 h-4" /> {nipChecking ? "..." : "Firmar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
