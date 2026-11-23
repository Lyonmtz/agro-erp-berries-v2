import React, { useEffect, useMemo, useState } from "react";
import {
  Award,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  Lock,
  MapPin,
  Search,
  Send,
  ShieldCheck,
  Sprout,
  UserPlus,
} from "lucide-react";
import { apiRequest } from "../api/client";

interface PublicVacante {
  id: number;
  codigo: string;
  nombre: string;
  area_funcional: "PRODUCCION" | "COSECHA" | "MANTENIMIENTO" | "ADMINISTRATIVO";
  empresa_aplicable: string;
  esquema_pago_base: string;
  responsabilidades: string;
  requisitos: string;
}

interface SolicitudCreated {
  id: string;
  folio: string;
  canal_origen: string;
  estado: string;
  puesto_nombre: string;
  accion_curp?: "NUEVA_SOLICITUD" | "ACTUALIZADA_SOLICITUD_ACTIVA" | "NUEVO_PERIODO_REINGRESO";
  es_reingreso?: boolean;
  mensaje: string;
}

interface FolioStatus {
  folio: string;
  area_interes: string;
  puesto_nombre: string;
  canal_origen: string;
  estado: string;
  creado_en: string;
}

const ORIGEN_STORAGE_KEY = "agro_rh_qr_origen";

const AREA_LABELS: Record<string, string> = {
  PRODUCCION: "Producción (Invernaderos / Riego / Fitosanidad)",
  COSECHA: "Cosecha y Empaque (Cortadores / Boteros / Cuarto Frío)",
  MANTENIMIENTO: "Mantenimiento y Transporte",
  ADMINISTRATIVO: "Administrativo, Inocuidad (PrimusGFS) y Almacén",
};

export function PublicRecruitmentPage() {
  const [canalOrigen, setCanalOrigen] = useState<string>("DIRECTO");
  const [vacantes, setVacantes] = useState<PublicVacante[]>([]);
  const [loadingVacantes, setLoadingVacantes] = useState(true);

  const [area, setArea] = useState<string>("COSECHA");
  const [puestoId, setPuestoId] = useState<number | "">("");
  const [empresaPreferida, setEmpresaPreferida] = useState<"NFA" | "BIO" | "AMBAS">("AMBAS");
  const [nombreCompleto, setNombreCompleto] = useState("");
  const [telefono, setTelefono] = useState("");
  const [municipio, setMunicipio] = useState("Actopan");
  const [edad, setEdad] = useState("");
  const [experienciaBerries, setExperienciaBerries] = useState("");
  const [disponibilidad, setDisponibilidad] = useState("INMEDIATA");
  const [curp, setCurp] = useState("");
  const [email, setEmail] = useState("");
  const [observaciones, setObservaciones] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<SolicitudCreated | null>(null);
  const [copied, setCopied] = useState(false);

  const [lookupFolio, setLookupFolio] = useState("");
  const [lookupResult, setLookupResult] = useState<FolioStatus | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const fromUrl = params.get("origen")?.trim();
      if (fromUrl) {
        sessionStorage.setItem(ORIGEN_STORAGE_KEY, fromUrl);
        setCanalOrigen(fromUrl);
      } else {
        const stored = sessionStorage.getItem(ORIGEN_STORAGE_KEY);
        if (stored) setCanalOrigen(stored);
      }
    } catch {
      // ignore storage errors
    }

    apiRequest<{ vacantes: PublicVacante[] }>("/api/v1/public/rh/vacantes")
      .then((res) => {
        setVacantes(res.vacantes ?? []);
      })
      .catch(() => setError("No se pudieron cargar las vacantes disponibles. Intenta de nuevo."))
      .finally(() => setLoadingVacantes(false));
  }, []);

  const puestosArea = useMemo(
    () => vacantes.filter((v) => v.area_funcional === area),
    [vacantes, area]
  );

  useEffect(() => {
    if (puestosArea.length > 0) {
      setPuestoId(puestosArea[0].id);
    } else {
      setPuestoId("");
    }
  }, [puestosArea]);

  const selectedPuesto = useMemo(
    () => puestosArea.find((p) => p.id === puestoId) ?? null,
    [puestosArea, puestoId]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puestoId) {
      setError("Selecciona un puesto de interés.");
      return;
    }
    const curpClean = curp.replace(/\s+/g, "").toUpperCase();
    if (!/^[A-Z]{4}\d{6}[HM][A-Z]{5}[0-9A-Z]\d$/.test(curpClean)) {
      setError("Ingresa una CURP válida de 18 caracteres (ej. PELJ950510HHGRZN01).");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const qs = canalOrigen ? `?origen=${encodeURIComponent(canalOrigen)}` : "";
      const res = await apiRequest<SolicitudCreated>(`/api/v1/public/rh/solicitud-empleo${qs}`, {
        method: "POST",
        body: {
          nombre_completo: nombreCompleto.trim(),
          telefono: telefono.trim(),
          telefono_whatsapp: telefono.trim(),
          municipio: municipio.trim() || undefined,
          localidad: municipio.trim() || undefined,
          edad: edad ? Number(edad) : undefined,
          experiencia_berries: experienciaBerries.trim() || undefined,
          disponibilidad: disponibilidad || undefined,
          curp: curpClean,
          email: email.trim() || undefined,
          empresa_preferida: empresaPreferida,
          area_interes: area,
          puesto_id: Number(puestoId),
          canal_origen: canalOrigen || undefined,
          observaciones: observaciones.trim() || undefined,
        },
      });
      setCreated(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al enviar la solicitud.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyFolio = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.folio);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupFolio.trim()) return;
    setLookupError(null);
    setLookupResult(null);
    try {
      const res = await apiRequest<FolioStatus>(
        `/api/v1/public/rh/solicitud-empleo/${encodeURIComponent(lookupFolio.trim())}`
      );
      setLookupResult(res);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : "Folio no encontrado.");
    }
  };

  return (
    <div className="min-h-screen bg-slate-100">
      {/* Barra superior institucional */}
      <nav className="bg-emerald-950 text-white sticky top-0 z-30 shadow">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-rose-600 flex items-center justify-center shadow">
              <Sprout className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="font-extrabold text-sm sm:text-base leading-tight">
                NFA &amp; BIO Berries
              </div>
              <div className="text-[10px] text-emerald-200">
                Natural Fruits of America · Bio Orgánicos · Actopan, Hidalgo
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="#postulacion"
              className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold transition"
            >
              Trabaja con Nosotros
            </a>
            <a
              href="/"
              className="hidden sm:inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-900 hover:bg-emerald-800 text-emerald-100 text-xs font-semibold transition"
              title="Acceso interno para colaboradores"
            >
              <Lock className="w-3.5 h-3.5" />
              Acceso ERP
            </a>
          </div>
        </div>
      </nav>

      {/* Hero Institucional */}
      <section className="bg-gradient-to-br from-emerald-950 via-emerald-900 to-emerald-800 text-white py-10 px-4">
        <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 space-y-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-[11px] font-bold text-emerald-100">
              <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
              Agricultura Protegida de Exportación · Certificación PrimusGFS
            </span>
            <h1 className="text-2xl sm:text-4xl font-black tracking-tight leading-tight">
              Cultivamos Berries de Clase Mundial en el Corazón de Hidalgo
            </h1>
            <p className="text-sm text-emerald-100 leading-relaxed">
              En <strong>Natural Fruits of America (NFA)</strong> y{" "}
              <strong>Bio Orgánicos (BIO)</strong> producimos Frambuesa{" "}
              <em>Diamond Jubilee</em>, Arándano <em>Azra Blue</em> y Fresa <em>Victor</em> bajo
              invernaderos de alta tecnología con fertirrigación de precisión y estándares
              internacionales de inocuidad.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <a
                href="#postulacion"
                className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs sm:text-sm shadow"
              >
                Postularme Ahora ↓
              </a>
              <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-950/60 border border-emerald-700 text-xs text-emerald-100">
                <MapPin className="w-3.5 h-3.5 text-amber-400" />
                Km 3.5 Camino a Cañada Chica–Caxuxi, Actopan, Hgo.
              </span>
            </div>
          </div>

          <div className="lg:col-span-5 grid grid-cols-2 gap-3 text-xs">
            <div className="bg-white/10 backdrop-blur rounded-2xl p-4 border border-white/15">
              <div className="text-2xl font-black text-amber-400">3</div>
              <div className="font-bold mt-0.5">Cultivos Premium</div>
              <div className="text-emerald-200 text-[11px] mt-0.5">
                Frambuesa, Arándano y Fresa en sustrato fibra de coco
              </div>
            </div>
            <div className="bg-white/10 backdrop-blur rounded-2xl p-4 border border-white/15">
              <div className="text-2xl font-black text-amber-400">4</div>
              <div className="font-bold mt-0.5">Áreas de Desarrollo</div>
              <div className="text-emerald-200 text-[11px] mt-0.5">
                Producción, Cosecha, Mantenimiento y Administrativo
              </div>
            </div>
            <div className="bg-white/10 backdrop-blur rounded-2xl p-4 border border-white/15">
              <Award className="w-6 h-6 text-amber-400 mb-1" />
              <div className="font-bold">Pago Puntual Semanal</div>
              <div className="text-emerald-200 text-[11px] mt-0.5">
                Esquemas transparentes de jornal, destajo y sueldo fijo
              </div>
            </div>
            <div className="bg-white/10 backdrop-blur rounded-2xl p-4 border border-white/15">
              <Clock className="w-6 h-6 text-amber-400 mb-1" />
              <div className="font-bold">Reingreso Bienvenido</div>
              <div className="text-emerald-200 text-[11px] mt-0.5">
                Valoramos tu experiencia previa con validación por CURP
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Sección Formulario "Trabaja con Nosotros" */}
      <div id="postulacion" className="max-w-2xl mx-auto py-8 px-4 space-y-5">
        <header className="bg-white rounded-2xl shadow-sm p-4 border border-emerald-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-emerald-950">
              Trabaja con Nosotros — Solicitud de Empleo
            </h2>
            <p className="text-xs text-slate-600">
              Completa tus datos con tu CURP (18 caracteres) y recibe tu folio inmediato.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900 text-[11px] font-bold">
            <MapPin className="w-3.5 h-3.5" />
            Canal: {canalOrigen}
          </span>
        </header>

        {created ? (
          <div className="bg-white rounded-2xl shadow-xl p-6 border-2 border-emerald-500 space-y-4 text-center">
            <CheckCircle2 className="w-14 h-14 text-emerald-600 mx-auto" />
            <h2 className="text-xl font-extrabold text-slate-900">
              {created.accion_curp === "ACTUALIZADA_SOLICITUD_ACTIVA"
                ? "¡Datos Actualizados en tu Solicitud Vigente!"
                : created.accion_curp === "NUEVO_PERIODO_REINGRESO"
                ? "¡Solicitud de Reingreso Registrada!"
                : "¡Solicitud Registrada con Éxito!"}
            </h2>
            <p className="text-sm text-slate-600">{created.mensaje}</p>
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 inline-flex flex-col items-center gap-2">
              <span className="text-xs uppercase font-bold text-emerald-800 tracking-wide">
                Tu Folio de Seguimiento
              </span>
              <div className="text-2xl font-black font-mono text-emerald-950 tracking-wider">
                {created.folio}
              </div>
              <button
                type="button"
                onClick={handleCopyFolio}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
              >
                <ClipboardCopy className="w-3.5 h-3.5" />
                {copied ? "¡Folio copiado!" : "Copiar Folio"}
              </button>
            </div>
            <div className="text-xs text-slate-500">
              Puesto: <strong>{created.puesto_nombre}</strong> · Canal:{" "}
              <code>{created.canal_origen}</code>
            </div>
            <div>
              <button
                type="button"
                onClick={() => {
                  setCreated(null);
                  setNombreCompleto("");
                  setTelefono("");
                  setCurp("");
                  setEmail("");
                  setObservaciones("");
                }}
                className="text-xs font-bold text-emerald-700 underline"
              >
                Registrar otra solicitud
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="bg-white rounded-2xl shadow-xl p-5 sm:p-6 border border-slate-200 space-y-4"
          >
            <div className="flex items-center gap-2 text-emerald-900 font-bold text-sm border-b pb-2">
              <UserPlus className="w-4 h-4" />
              Postulación en Línea (Sin Registro Previo)
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  1. Área de interés *
                </label>
                <select
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white focus:ring-2 focus:ring-emerald-500"
                >
                  {Object.entries(AREA_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  2. Puesto vacante *
                </label>
                <select
                  value={puestoId}
                  disabled={loadingVacantes}
                  onChange={(e) => setPuestoId(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white focus:ring-2 focus:ring-emerald-500"
                >
                  {puestosArea.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre} ({p.esquema_pago_base})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {selectedPuesto && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-1">
                <div className="font-bold text-slate-800">
                  {selectedPuesto.nombre}{" "}
                  <span className="text-emerald-700">({selectedPuesto.empresa_aplicable})</span>
                </div>
                <p className="text-slate-600">
                  <strong>Actividades:</strong> {selectedPuesto.responsabilidades}
                </p>
                <p className="text-slate-600">
                  <strong>Requisitos:</strong> {selectedPuesto.requisitos}
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nombre completo *
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={nombreCompleto}
                  onChange={(e) => setNombreCompleto(e.target.value)}
                  placeholder="Ej. María Guadalupe Hernández Cruz"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Teléfono / WhatsApp (10 dígitos) *
                </label>
                <input
                  type="tel"
                  required
                  minLength={7}
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                  placeholder="772 123 4567"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Municipio / Comunidad
                </label>
                <input
                  type="text"
                  value={municipio}
                  onChange={(e) => setMunicipio(e.target.value)}
                  placeholder="Actopan, San Salvador, Ixmiquilpan..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Empresa de preferencia
                </label>
                <select
                  value={empresaPreferida}
                  onChange={(e) => setEmpresaPreferida(e.target.value as "NFA" | "BIO" | "AMBAS")}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white"
                >
                  <option value="AMBAS">Indistinto (NFA o BIO)</option>
                  <option value="NFA">Natural Fruits of America (Frambuesa / Fresa)</option>
                  <option value="BIO">Bio Orgánicos (Arándano)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  CURP (18 caracteres) *
                </label>
                <input
                  type="text"
                  required
                  minLength={18}
                  maxLength={18}
                  value={curp}
                  onChange={(e) => setCurp(e.target.value.replace(/\s+/g, "").toUpperCase())}
                  placeholder="Ej. PELJ950510HHGRZN01"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm uppercase font-mono"
                />
                <p className="text-[10px] text-slate-500 mt-0.5">
                  Si ya tienes solicitud activa actualizaremos tus datos; si eres de otro periodo se creará un nuevo registro de reingreso.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Edad
                </label>
                <input
                  type="number"
                  min={16}
                  max={85}
                  value={edad}
                  onChange={(e) => setEdad(e.target.value)}
                  placeholder="Ej. 26"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Disponibilidad
                </label>
                <select
                  value={disponibilidad}
                  onChange={(e) => setDisponibilidad(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white"
                >
                  <option value="INMEDIATA">Inmediata</option>
                  <option value="PROXIMA_SEMANA">Próxima semana</option>
                  <option value="FIN_DE_MES">Fin de mes</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Experiencia en berries / campo (opcional)
                </label>
                <input
                  type="text"
                  value={experienciaBerries}
                  onChange={(e) => setExperienciaBerries(e.target.value)}
                  placeholder="Ej. 2 temporadas corte frambuesa y arándano"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Observaciones adicionales (opcional)
                </label>
                <textarea
                  rows={2}
                  value={observaciones}
                  onChange={(e) => setObservaciones(e.target.value)}
                  placeholder="Ej. Experiencia en corte de frambuesa / disponibilidad inmediata"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-extrabold text-sm shadow flex items-center justify-center gap-2"
            >
              <Send className="w-4 h-4" />
              {submitting ? "Enviando solicitud..." : "Enviar Solicitud de Empleo"}
            </button>
          </form>
        )}

        {/* Consulta rápida de estatus por folio */}
        <div className="bg-white rounded-2xl shadow p-4 border border-slate-200 space-y-3">
          <form onSubmit={handleLookup} className="flex flex-wrap gap-2 items-center">
            <span className="text-xs font-bold text-slate-700 flex items-center gap-1">
              <Search className="w-3.5 h-3.5" />
              ¿Ya tienes folio?
            </span>
            <input
              type="text"
              value={lookupFolio}
              onChange={(e) => setLookupFolio(e.target.value.toUpperCase())}
              placeholder="Ej. SOL-2026-0001"
              className="flex-1 min-w-[160px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono uppercase"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold"
            >
              Consultar
            </button>
          </form>
          {lookupError && <p className="text-xs text-rose-700 font-semibold">{lookupError}</p>}
          {lookupResult && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex flex-wrap justify-between gap-2">
              <span>
                <strong>{lookupResult.folio}</strong> · {lookupResult.puesto_nombre}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-700 text-white font-bold">
                {lookupResult.estado}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
