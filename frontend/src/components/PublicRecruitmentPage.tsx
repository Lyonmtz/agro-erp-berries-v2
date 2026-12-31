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
import { BrandMark } from "./ui/BrandMark";
import { CurpVisualGuide } from "./ui/CurpVisualGuide";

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
  const [empresaPreferida, setEmpresaPreferida] = useState<"NFA" | "BIO" | "AMBAS">(() => {
    const p = new URLSearchParams(window.location.search).get("empresa")?.toUpperCase();
    if (p === "NFA" || p === "BIO" || p === "AMBAS") return p;
    return "AMBAS";
  });
  const [nombre, setNombre] = useState("");
  const [apellidoPaterno, setApellidoPaterno] = useState("");
  const [apellidoMaterno, setApellidoMaterno] = useState("");
  const [telefono, setTelefono] = useState("");
  const [municipio, setMunicipio] = useState("Actopan");
  const [domicilio, setDomicilio] = useState("");
  const [edad, setEdad] = useState("");
  const [escolaridad, setEscolaridad] = useState("SECUNDARIA");
  const [tieneImssRfc, setTieneImssRfc] = useState("SI_COMPLETO");
  const [requiereTransporte, setRequiereTransporte] = useState(false);
  const [requiereVillas, setRequiereVillas] = useState(false);
  const [rolarDescanso, setRolarDescanso] = useState(true);
  const [aniosExperiencia, setAniosExperiencia] = useState("1_A_3_ANOS");
  const [cultivosExp, setCultivosExp] = useState<string[]>(["Frambuesa"]);
  const [ultimoEmpleo, setUltimoEmpleo] = useState("");
  const [motivoSalida, setMotivoSalida] = useState("");
  const [refNombre, setRefNombre] = useState("");
  const [refTelefono, setRefTelefono] = useState("");
  const [pretensionSalarial, setPretensionSalarial] = useState("");
  const [licenciaTipo, setLicenciaTipo] = useState("NO_TIENE");
  const [nivelExcel, setNivelExcel] = useState("BASICO");
  const [conocePrimusPriva, setConocePrimusPriva] = useState("NO");
  const [restriccionMedica, setRestriccionMedica] = useState("NINGUNA");
  const [emergNombre, setEmergNombre] = useState("");
  const [emergTelefono, setEmergTelefono] = useState("");
  const [aceptaPrivacidad, setAceptaPrivacidad] = useState(true);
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
    if (!aceptaPrivacidad) {
      setError("Debes aceptar el Aviso de Privacidad Integral para enviar tu solicitud.");
      return;
    }
    const normPart = (v: string) => v.trim().replace(/\s+/g, " ").toUpperCase();
    const nomClean = normPart(nombre);
    const apPatClean = normPart(apellidoPaterno);
    const apMatClean = normPart(apellidoMaterno);
    if (nomClean.length < 2 || apPatClean.length < 2) {
      setError("Captura tu Nombre(s) y Apellido paterno por separado (mínimo 2 letras cada uno).");
      return;
    }
    const nombreCompuesto = [nomClean, apPatClean, apMatClean].filter(Boolean).join(" ");

    setSubmitting(true);
    setError(null);
    try {
      const qs = canalOrigen ? `?origen=${encodeURIComponent(canalOrigen)}` : "";
      const res = await apiRequest<SolicitudCreated>(`/api/v1/public/rh/solicitud-empleo${qs}`, {
        method: "POST",
        body: {
          nombre: nomClean,
          apellido_paterno: apPatClean,
          apellido_materno: apMatClean || undefined,
          nombre_completo: nombreCompuesto,
          telefono: telefono.trim(),
          telefono_whatsapp: telefono.trim(),
          domicilio: domicilio.trim() || undefined,
          municipio: municipio.trim() || undefined,
          localidad: municipio.trim() || undefined,
          edad: edad ? Number(edad) : undefined,
          escolaridad,
          requiere_transporte: requiereTransporte,
          requiere_villas: requiereVillas,
          experiencia_berries: experienciaBerries.trim() || `${aniosExperiencia} (${cultivosExp.join(", ")})`,
          disponibilidad: disponibilidad || undefined,
          curp: curpClean,
          email: email.trim() || undefined,
          empresa_preferida: empresaPreferida,
          area_interes: area,
          puesto_id: Number(puestoId),
          canal_origen: canalOrigen || undefined,
          observaciones: observaciones.trim() || undefined,
          perfil_evaluacion_json: {
            tiene_imss_rfc: tieneImssRfc,
            disponibilidad_rolar_descanso: rolarDescanso,
            anios_experiencia: aniosExperiencia,
            cultivos_experiencia: cultivosExp,
            ultimo_empleo: ultimoEmpleo.trim() || null,
            motivo_salida: motivoSalida.trim() || null,
            referencia_nombre: refNombre.trim() || null,
            referencia_telefono: refTelefono.trim() || null,
            pretension_salarial: pretensionSalarial.trim() || null,
            licencia_tipo: licenciaTipo,
            nivel_excel: nivelExcel,
            conocimiento_primus_priva: conocePrimusPriva,
            restriccion_medica: restriccionMedica.trim() || "NINGUNA",
            contacto_emergencia_nombre: emergNombre.trim() || null,
            contacto_emergencia_telefono: emergTelefono.trim() || null,
            acepta_aviso_privacidad: aceptaPrivacidad,
          },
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
          <div className="flex items-center gap-3">
            <BrandMark variant="landing" />
            <div className="hidden md:block">
              <div className="font-extrabold text-sm leading-tight">
                Natural Fruits &amp; Bio-Orgánicos
              </div>
              <div className="text-[10px] text-emerald-200">
                Actopan, Hidalgo · Bolsa de Trabajo Oficial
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

      {/* Hero Institucional con fotografía real del Rancho El Tablón */}
      <section
        className="text-white py-10 px-4 bg-cover bg-center"
        style={{
          backgroundImage:
            "linear-gradient(125deg, rgba(2,44,34,0.90), rgba(6,78,59,0.84), rgba(6,95,70,0.78)), url('/galeria-rancho/rancho_141.jpg')",
        }}
      >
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

      {/* Galería real del Rancho El Tablón */}
      <section className="max-w-5xl mx-auto px-4 pt-6">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { src: "/galeria-rancho/rancho_041.jpg", label: "Invernaderos Protegidos" },
            { src: "/galeria-rancho/rancho_074.jpg", label: "Equipo en Cosecha y Empaque" },
            { src: "/galeria-rancho/rancho_106.jpg", label: "Fruta de Exportación" },
            { src: "/galeria-rancho/rancho_155.jpg", label: "Premio Best Quality Berries" },
          ].map((foto) => (
            <div
              key={foto.src}
              className="relative rounded-2xl overflow-hidden shadow-sm border border-slate-200 bg-slate-900 h-28 sm:h-32 group"
            >
              <img
                src={foto.src}
                alt={foto.label}
                loading="lazy"
                className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/35 to-transparent px-2.5 py-1.5">
                <div className="text-[11px] font-bold text-white leading-tight">{foto.label}</div>
              </div>
            </div>
          ))}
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
                  setNombre("");
                  setApellidoPaterno("");
                  setApellidoMaterno("");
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
              <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nombre(s) *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                    placeholder="Ej. María Guadalupe"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Apellido paterno *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={apellidoPaterno}
                    onChange={(e) => setApellidoPaterno(e.target.value)}
                    placeholder="Ej. Hernández"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Apellido materno
                  </label>
                  <input
                    type="text"
                    value={apellidoMaterno}
                    onChange={(e) => setApellidoMaterno(e.target.value)}
                    placeholder="Ej. Cruz (si aplica)"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm uppercase"
                  />
                </div>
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
                  onChange={(e) => setCurp(e.target.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase())}
                  placeholder="Ej. PELJ950510HHGRZN01"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm uppercase font-mono"
                />
                <CurpVisualGuide value={curp} />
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

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Escolaridad *
                </label>
                <select
                  value={escolaridad}
                  onChange={(e) => setEscolaridad(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white"
                >
                  <option value="PRIMARIA">Primaria</option>
                  <option value="SECUNDARIA">Secundaria</option>
                  <option value="PREPARATORIA">Preparatoria / Bachillerato</option>
                  <option value="TECNICO">Carrera Técnica</option>
                  <option value="LICENCIATURA_INGENIERIA">Licenciatura / Ingeniería</option>
                  <option value="POSGRADO">Posgrado</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  ¿Cuentas con NSS (IMSS) y Constancia RFC?
                </label>
                <select
                  value={tieneImssRfc}
                  onChange={(e) => setTieneImssRfc(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white"
                >
                  <option value="SI_COMPLETO">Sí, tengo NSS y RFC vigentes</option>
                  <option value="SOLO_UNO">Solo tengo uno / en trámite</option>
                  <option value="NO_TIENE">No cuento con IMSS/RFC actualmente</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Domicilio completo (calle, número, colonia/comunidad)
                </label>
                <input
                  type="text"
                  value={domicilio}
                  onChange={(e) => setDomicilio(e.target.value)}
                  placeholder="Ej. Calle Hidalgo #12, Col. Centro, Actopan"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>

              {/* Bloque 2: Logística, Disponibilidad y Salud */}
              <div className="sm:col-span-2 pt-2 border-t border-slate-200">
                <div className="text-xs font-extrabold text-emerald-900 uppercase tracking-wide mb-2">
                  2. Logística, Disponibilidad y Salud Laboral
                </div>
                <div className="flex flex-wrap gap-4 text-xs font-semibold text-slate-700">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={requiereTransporte} onChange={(e) => setRequiereTransporte(e.target.checked)} />
                    Requiero transporte de personal
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={requiereVillas} onChange={(e) => setRequiereVillas(e.target.checked)} />
                    Requiero hospedaje en villas
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={rolarDescanso} onChange={(e) => setRolarDescanso(e.target.checked)} />
                    Disponibilidad para rolar descanso en cosecha
                  </label>
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  ¿Alergias, lesiones físicas o restricción médica para invernadero/alturas?
                </label>
                <input
                  type="text"
                  value={restriccionMedica}
                  onChange={(e) => setRestriccionMedica(e.target.value)}
                  placeholder="NINGUNA (o especifica si aplica)"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              {/* Bloque 3: Experiencia Laboral y Competencias Técnicas */}
              <div className="sm:col-span-2 pt-2 border-t border-slate-200">
                <div className="text-xs font-extrabold text-emerald-900 uppercase tracking-wide mb-1">
                  3. Experiencia Laboral, Referencias y Competencias
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Tiempo de experiencia en campo / puesto
                </label>
                <select
                  value={aniosExperiencia}
                  onChange={(e) => setAniosExperiencia(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white"
                >
                  <option value="SIN_EXPERIENCIA">Sin experiencia previa</option>
                  <option value="MENOS_1_ANO">Menos de 1 año</option>
                  <option value="1_A_3_ANOS">1 a 3 años</option>
                  <option value="MAS_3_ANOS">Más de 3 años</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Pretensión salarial semanal / mensual
                </label>
                <input
                  type="text"
                  value={pretensionSalarial}
                  onChange={(e) => setPretensionSalarial(e.target.value)}
                  placeholder="Ej. $2,500 semanales / destajo"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <span className="block text-xs font-bold text-slate-700 mb-1">
                  Cultivos en los que tienes experiencia
                </span>
                <div className="flex flex-wrap gap-2">
                  {["Frambuesa", "Arándano", "Fresa", "Tomate / Invernadero", "Otro"].map((c) => {
                    const checked = cultivosExp.includes(c);
                    return (
                      <label
                        key={c}
                        className={`px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                          checked ? "bg-emerald-100 border-emerald-500 text-emerald-950" : "bg-white border-slate-300 text-slate-600"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setCultivosExp((prev) =>
                              e.target.checked ? [...prev, c] : prev.filter((x) => x !== c)
                            )
                          }
                          className="mr-1.5"
                        />
                        {c}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Último empleo (empresa y puesto)
                </label>
                <input
                  type="text"
                  value={ultimoEmpleo}
                  onChange={(e) => setUltimoEmpleo(e.target.value)}
                  placeholder="Ej. Rancho San Miguel — Cortador"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Motivo de salida del último empleo
                </label>
                <input
                  type="text"
                  value={motivoSalida}
                  onChange={(e) => setMotivoSalida(e.target.value)}
                  placeholder="Ej. Fin de temporada"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Referencia laboral (Nombre)
                </label>
                <input
                  type="text"
                  value={refNombre}
                  onChange={(e) => setRefNombre(e.target.value)}
                  placeholder="Nombre ex-jefe o supervisor"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Teléfono de referencia laboral
                </label>
                <input
                  type="tel"
                  value={refTelefono}
                  onChange={(e) => setRefTelefono(e.target.value)}
                  placeholder="772 000 0000"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              {/* Campos condicionales por área */}
              {area === "MANTENIMIENTO" && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Licencia de conducir vigente (Mantenimiento / Chofer 3.5t)
                  </label>
                  <select
                    value={licenciaTipo}
                    onChange={(e) => setLicenciaTipo(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="NO_TIENE">No cuento con licencia</option>
                    <option value="AUTOMOVILISTA">Automovilista vigente</option>
                    <option value="CHOFER">Chofer vigente (hasta 3.5 ton)</option>
                    <option value="FEDERAL">Federal vigente</option>
                  </select>
                </div>
              )}

              {(area === "PRODUCCION" || area === "ADMINISTRATIVO") && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Nivel de Excel / Computación
                    </label>
                    <select
                      value={nivelExcel}
                      onChange={(e) => setNivelExcel(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                    >
                      <option value="BASICO">Básico</option>
                      <option value="INTERMEDIO">Intermedio (tablas dinámicas / fórmulas)</option>
                      <option value="AVANZADO">Avanzado</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      ¿Experiencia en PrimusGFS / BPM / Priva?
                    </label>
                    <select
                      value={conocePrimusPriva}
                      onChange={(e) => setConocePrimusPriva(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                    >
                      <option value="NO">No / Ninguna</option>
                      <option value="BASICO">Conocimiento básico</option>
                      <option value="EXPERIENCIA_COMPROBABLE">Sí, experiencia comprobable</option>
                    </select>
                  </div>
                </>
              )}

              {/* Bloque 4: Contacto de Emergencia y Aviso de Privacidad */}
              <div className="sm:col-span-2 pt-2 border-t border-slate-200">
                <div className="text-xs font-extrabold text-emerald-900 uppercase tracking-wide mb-1">
                  4. Contacto de Emergencia y Consentimiento
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Contacto de emergencia (Nombre y parentesco)
                </label>
                <input
                  type="text"
                  value={emergNombre}
                  onChange={(e) => setEmergNombre(e.target.value)}
                  placeholder="Ej. Rosa Cruz (Madre)"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Teléfono de emergencia
                </label>
                <input
                  type="tel"
                  value={emergTelefono}
                  onChange={(e) => setEmergTelefono(e.target.value)}
                  placeholder="772 000 0000"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Experiencia en berries / comentarios adicionales
                </label>
                <input
                  type="text"
                  value={experienciaBerries}
                  onChange={(e) => setExperienciaBerries(e.target.value)}
                  placeholder="Ej. 2 temporadas corte frambuesa y arándano"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="inline-flex items-start gap-2 text-xs text-slate-700 cursor-pointer bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <input
                    type="checkbox"
                    required
                    checked={aceptaPrivacidad}
                    onChange={(e) => setAceptaPrivacidad(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    Declaro que los datos proporcionados son verídicos y acepto el{" "}
                    <strong>Aviso de Privacidad Integral (LFPDPPP)</strong> de NFA &amp; BIO para
                    fines de evaluación y reclutamiento.
                  </span>
                </label>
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
