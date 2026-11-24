import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Download,
  FileText,
  GraduationCap,
  HeartPulse,
  PhoneCall,
  Save,
  Sprout,
  Upload,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import type { TrabajadorLite } from "./AumentosFiniquitoExpedientePanel";

interface Ficha360Data {
  persona: {
    relacion_id: string;
    numero_empleado: string;
    nombre_completo: string;
    curp: string;
    rfc: string | null;
    nss: string | null;
    empresa_clave: string;
    circuito_pago: string;
    puesto_titulo: string;
    fecha_ingreso: string;
    estatus: string;
    contacto_emergencia_nombre: string | null;
    contacto_emergencia_parentesco: string | null;
    contacto_emergencia_telefono: string | null;
    tipo_sangre: string | null;
    alergias: string | null;
    condiciones_medicas: string | null;
    multicultivo_habilitado: boolean;
    cultivos_autorizados: string[];
    actividades_autorizadas: string[];
    aplica_calculo_comidas_destajo: boolean;
  };
  documentos: Array<{
    id: string;
    tipo_documento: string;
    estatus: string;
    nombre_archivo: string | null;
    tamano_bytes: number | null;
    subido_en: string | null;
  }>;
  capacitaciones: Array<{
    id: string;
    curso_nombre: string;
    categoria: string;
    fecha_curso: string;
    fecha_vencimiento: string | null;
    estatus: string;
    calificacion: number | null;
    constancia_folio: string | null;
  }>;
  examenes_resultados: Array<{
    id: string;
    codigo: string;
    prueba_nombre: string;
    calificacion: number;
    ponderacion_maxima: number;
    resultado: string;
    observaciones: string | null;
    respuestas_detalle_json: Record<string, unknown>;
  }>;
  entrevistas: Array<{
    id: string;
    nombre_paquete: string | null;
    entrevistador_nombre: string;
    fecha_entrevista: string;
    respuestas_json: Array<{ pregunta: string; respuesta: string }>;
    recomendacion: string;
    vobo_estatus: string;
    vobo_notas: string | null;
  }>;
  movimientos: Array<{
    id: string;
    tipo_movimiento: string;
    fecha_efectiva: string;
    valor_anterior: string | null;
    valor_nuevo: string;
    motivo: string;
  }>;
  incidencias_actas: Array<{
    id: string;
    tipo_evento: string;
    fecha_inicio: string;
    dias_afectados: number;
    folio_referencia: string | null;
    motivo_detalle: string;
  }>;
}

const DOC_TYPES = [
  "INE",
  "CURP",
  "ACTA_NACIMIENTO",
  "CSF_RFC",
  "NSS_IMSS",
  "COMPROBANTE_DOMICILIO",
  "CERTIFICADO_MEDICO",
  "CONTRATO_FIRMADO",
  "INDUCCION_PRIMUSGFS",
  "BENEFICIARIOS_ART501",
];

export function RhFicha360Panel({
  session,
  trabajadores,
}: {
  session: AuthSession;
  trabajadores: TrabajadorLite[];
}) {
  const [relId, setRelId] = useState("");
  const [data, setData] = useState<Ficha360Data | null>(null);

  // Emergencia / Salud / Multicultivo
  const [emNom, setEmNom] = useState("");
  const [emPar, setEmPar] = useState("");
  const [emTel, setEmTel] = useState("");
  const [sangre, setSangre] = useState("");
  const [alergias, setAlergias] = useState("");
  const [condMed, setCondMed] = useState("");
  const [multicultivo, setMulticultivo] = useState(true);
  const [cultivos, setCultivos] = useState<string[]>(["FRAMB", "ARAND", "FRESA"]);
  const [actividades, setActividades] = useState<string[]>(["CULTURALES", "COSECHA"]);
  const [comidasDestajo, setComidasDestajo] = useState(true);

  // Upload documento
  const [upTipo, setUpTipo] = useState("ACTA_NACIMIENTO");
  const [upFile, setUpFile] = useState<File | null>(null);

  // Capacitacion
  const [capNombre, setCapNombre] = useState("");
  const [capCat, setCapCat] = useState("INOCUIDAD_PRIMUSGFS");
  const [capCal, setCapCal] = useState("95");
  const [capFolio, setCapFolio] = useState("");

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!relId && trabajadores.length > 0) setRelId(trabajadores[0].relacion_id);
  }, [trabajadores, relId]);

  const loadFicha = useCallback(
    async (id: string) => {
      if (!id) return;
      try {
        const res = await apiRequest<Ficha360Data>(`/api/v1/rh/integral/ficha-360/${id}`, {
          token: session.access_token,
        });
        setData(res);
        const p = res.persona;
        setEmNom(p.contacto_emergencia_nombre || "");
        setEmPar(p.contacto_emergencia_parentesco || "");
        setEmTel(p.contacto_emergencia_telefono || "");
        setSangre(p.tipo_sangre || "");
        setAlergias(p.alergias || "");
        setCondMed(p.condiciones_medicas || "");
        setMulticultivo(p.multicultivo_habilitado);
        setCultivos(p.cultivos_autorizados ?? ["FRAMB", "ARAND", "FRESA"]);
        setActividades(p.actividades_autorizadas ?? ["CULTURALES", "COSECHA"]);
        setComidasDestajo(p.aplica_calculo_comidas_destajo);
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Error cargando ficha 360°.");
      }
    },
    [session.access_token]
  );

  useEffect(() => {
    if (relId) void loadFicha(relId);
  }, [relId, loadFicha]);

  const toggleArr = (arr: string[], item: string, setter: (v: string[]) => void) => {
    setter(arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item]);
  };

  const handleSaveEmergencia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!relId) return;
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/rh/integral/ficha-360/${relId}/emergencia-operacion`, {
        method: "PUT",
        token: session.access_token,
        body: {
          contacto_emergencia_nombre: emNom.trim() || null,
          contacto_emergencia_parentesco: emPar.trim() || null,
          contacto_emergencia_telefono: emTel.trim() || null,
          tipo_sangre: sangre.trim() || null,
          alergias: alergias.trim() || null,
          condiciones_medicas: condMed.trim() || null,
          multicultivo_habilitado: multicultivo,
          cultivos_autorizados: cultivos,
          actividades_autorizadas: actividades,
          aplica_calculo_comidas_destajo: comidasDestajo,
        },
      });
      setMsg("Ficha médica, contacto de emergencia y esquema multicultivo guardados.");
      await loadFicha(relId);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error guardando datos.");
    }
  };

  const handleUploadDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!relId || !upFile) return;
    setMsg(null);
    setErr(null);
    try {
      const fd = new FormData();
      fd.append("tipo_documento", upTipo);
      fd.append("file", upFile);
      const resp = await fetch(`/api/v1/rh/integral/expediente/${relId}/subir-archivo`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: fd,
      });
      if (!resp.ok) throw new Error("Error subiendo documento digital.");
      setMsg(`Archivo digital de ${upTipo} subido y validado en expediente.`);
      setUpFile(null);
      await loadFicha(relId);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error subiendo archivo.");
    }
  };

  const handleDownloadDoc = async (docId: string, filename: string) => {
    const resp = await fetch(`/api/v1/rh/integral/expediente/archivo/${docId}`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    if (!resp.ok) return;
    const blob = await resp.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
  };

  const handleAddCapacitacion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!relId) return;
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/rh/integral/capacitaciones/${relId}`, {
        method: "POST",
        token: session.access_token,
        body: {
          curso_nombre: capNombre.trim(),
          categoria: capCat,
          calificacion: capCal ? Number(capCal) : null,
          constancia_folio: capFolio.trim() || null,
          estatus: "COMPLETADA",
        },
      });
      setMsg("Capacitación registrada en el expediente de la persona.");
      setCapNombre("");
      setCapFolio("");
      await loadFicha(relId);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error guardando capacitación.");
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
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4" /> {err}
        </div>
      )}

      {/* Selector de persona */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-extrabold text-slate-900">Consulta 360° de la Persona:</span>
        <select
          value={relId}
          onChange={(e) => setRelId(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold bg-white min-w-[280px]"
        >
          {trabajadores.map((t) => (
            <option key={t.relacion_id} value={t.relacion_id}>
              {t.numero_empleado} · {t.nombre_completo} ({t.empresa_clave})
            </option>
          ))}
        </select>
      </div>

      {data && (
        <>
          {/* Alerta inmediata de Emergencia */}
          <div className="rounded-2xl border-2 border-rose-300 bg-rose-50 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-rose-950 font-bold">
              <PhoneCall className="w-4 h-4 text-rose-700" />
              <span>
                EMERGENCIA: {data.persona.contacto_emergencia_nombre || "Sin registrar"}{" "}
                {data.persona.contacto_emergencia_parentesco ? `(${data.persona.contacto_emergencia_parentesco})` : ""} —{" "}
                <strong className="text-sm font-mono">{data.persona.contacto_emergencia_telefono || "REGISTRAR TELÉFONO"}</strong>
              </span>
            </div>
            <div className="text-rose-900 font-semibold">
              Sangre: <strong>{data.persona.tipo_sangre || "N/D"}</strong> · Alergias:{" "}
              <strong>{data.persona.alergias || "Ninguna reportada"}</strong>
            </div>
          </div>

          {/* Formulario Emergencia/Salud + Multicultivo/Comidas */}
          <form onSubmit={handleSaveEmergencia} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5 text-xs">
              <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                <HeartPulse className="w-4 h-4 text-rose-600" />
                Contacto de Emergencia, Alergias y Salud
              </h4>
              <div className="grid grid-cols-2 gap-2">
                <input value={emNom} onChange={(e) => setEmNom(e.target.value)} placeholder="Nombre contacto emergencia" className="rounded-lg border px-2.5 py-1.5" />
                <input value={emPar} onChange={(e) => setEmPar(e.target.value)} placeholder="Parentesco (ej. Esposa/Madre)" className="rounded-lg border px-2.5 py-1.5" />
                <input value={emTel} onChange={(e) => setEmTel(e.target.value)} placeholder="Teléfono emergencia (10 díg.)" className="rounded-lg border px-2.5 py-1.5 font-mono font-bold" />
                <input value={sangre} onChange={(e) => setSangre(e.target.value.toUpperCase())} placeholder="Tipo sangre (ej. O+)" className="rounded-lg border px-2.5 py-1.5" />
                <input value={alergias} onChange={(e) => setAlergias(e.target.value)} placeholder="Alergias (medicamentos, insectos...)" className="col-span-2 rounded-lg border px-2.5 py-1.5" />
                <input value={condMed} onChange={(e) => setCondMed(e.target.value)} placeholder="Condición médica / enfermedad crónica" className="col-span-2 rounded-lg border px-2.5 py-1.5" />
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5 text-xs">
              <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                <Sprout className="w-4 h-4 text-emerald-700" />
                Esquema Multicultivo, Multifunción y Comidas en Destajo
              </h4>
              <label className="flex items-center gap-2 font-bold text-slate-800">
                <input type="checkbox" checked={multicultivo} onChange={(e) => setMulticultivo(e.target.checked)} />
                Habilitado Multicultivo (ej. Arándano en mañana + Frambuesa en tarde)
              </label>
              <div className="flex flex-wrap gap-2">
                {["FRAMB", "ARAND", "FRESA"].map((c) => (
                  <label key={c} className="px-2.5 py-1 rounded-lg border bg-slate-50 flex items-center gap-1.5 font-bold">
                    <input type="checkbox" checked={cultivos.includes(c)} onChange={() => toggleArr(cultivos, c, setCultivos)} />
                    {c}
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                {["CULTURALES", "COSECHA", "EMPAQUE", "MANTENIMIENTO"].map((a) => (
                  <label key={a} className="px-2.5 py-1 rounded-lg border bg-slate-50 flex items-center gap-1.5 font-bold">
                    <input type="checkbox" checked={actividades.includes(a)} onChange={() => toggleArr(actividades, a, setActividades)} />
                    {a}
                  </label>
                ))}
              </div>
              <label className="flex items-center gap-2 font-bold text-amber-900 bg-amber-50 p-2 rounded-lg border border-amber-200">
                <input type="checkbox" checked={comidasDestajo} onChange={(e) => setComidasDestajo(e.target.checked)} />
                Entra en cálculo de comidas / comedor cuando trabaja a destajo
              </label>
              <button type="submit" className="w-full py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold inline-flex items-center justify-center gap-1.5">
                <Save className="w-3.5 h-3.5" /> Guardar Ficha de Emergencia y Operación
              </button>
            </div>
          </form>

          {/* Documentos Digitales Reales (Subir / Descargar) + Capacitaciones */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs">
              <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-emerald-700" />
                Expediente Digital (Subir y Ver Archivos Reales)
              </h4>
              <form onSubmit={handleUploadDoc} className="flex flex-wrap gap-2 items-center bg-slate-50 p-2.5 rounded-xl border">
                <select value={upTipo} onChange={(e) => setUpTipo(e.target.value)} className="rounded-lg border px-2 py-1 bg-white font-bold">
                  {DOC_TYPES.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
                <input type="file" onChange={(e) => setUpFile(e.target.files?.[0] || null)} className="text-[11px] flex-1" required />
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-bold inline-flex items-center gap-1">
                  <Upload className="w-3.5 h-3.5" /> Subir
                </button>
              </form>
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {data.documentos.map((d) => (
                  <div key={d.id} className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border">
                    <div>
                      <strong className="text-slate-900">{d.tipo_documento}</strong>
                      <div className="text-[10px] text-slate-500">
                        {d.nombre_archivo ? `${d.nombre_archivo} (${Math.round((d.tamano_bytes || 0) / 1024)} KB)` : `Estatus: ${d.estatus}`}
                      </div>
                    </div>
                    {d.nombre_archivo ? (
                      <button
                        type="button"
                        onClick={() => void handleDownloadDoc(d.id, d.nombre_archivo || `${d.tipo_documento}.pdf`)}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 text-white font-bold text-[10px] inline-flex items-center gap-1"
                      >
                        <Download className="w-3 h-3" /> Ver / Descargar
                      </button>
                    ) : (
                      <span className="text-[10px] font-bold text-slate-400">Sin archivo</span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs">
              <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                <GraduationCap className="w-4 h-4 text-indigo-700" />
                Capacitaciones y Cursos ({data.capacitaciones.length})
              </h4>
              <form onSubmit={handleAddCapacitacion} className="grid grid-cols-2 gap-2 bg-slate-50 p-2.5 rounded-xl border">
                <input value={capNombre} onChange={(e) => setCapNombre(e.target.value)} placeholder="Curso (ej. Inocuidad PrimusGFS 2026)" required className="col-span-2 rounded-lg border px-2 py-1 bg-white" />
                <select value={capCat} onChange={(e) => setCapCat(e.target.value)} className="rounded-lg border px-2 py-1 bg-white">
                  <option value="INOCUIDAD_PRIMUSGFS">Inocuidad PrimusGFS</option>
                  <option value="COSECHA_CALIDAD">Cosecha y Calidad</option>
                  <option value="SEGURIDAD_LOTO">Seguridad / LOTO</option>
                  <option value="MANEJO_CULTIVO">Manejo de Cultivo</option>
                  <option value="DC3_STPS">DC-3 STPS</option>
                </select>
                <input type="number" value={capCal} onChange={(e) => setCapCal(e.target.value)} placeholder="Calif. (0-100)" className="rounded-lg border px-2 py-1 bg-white" />
                <input value={capFolio} onChange={(e) => setCapFolio(e.target.value)} placeholder="Folio constancia (opc.)" className="rounded-lg border px-2 py-1 bg-white" />
                <button type="submit" className="rounded-lg bg-indigo-700 text-white font-bold">Registrar Curso</button>
              </form>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {data.capacitaciones.map((c) => (
                  <div key={c.id} className="p-2 rounded-lg bg-slate-50 border flex justify-between">
                    <div>
                      <strong className="text-slate-900">{c.curso_nombre}</strong>
                      <div className="text-[10px] text-slate-500">{c.categoria} · {c.fecha_curso} {c.constancia_folio ? `· Folio ${c.constancia_folio}` : ""}</div>
                    </div>
                    <span className="px-2 py-0.5 h-fit rounded-full bg-emerald-100 text-emerald-900 font-bold text-[10px]">
                      {c.estatus} {c.calificacion != null ? `(${c.calificacion})` : ""}
                    </span>
                  </div>
                ))}
                {data.capacitaciones.length === 0 && <p className="text-slate-400 text-center py-3">Sin capacitaciones registradas.</p>}
              </div>
            </div>
          </div>

          {/* Exámenes Contestados + Entrevistas Realizadas */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                <BookOpen className="w-4 h-4 text-emerald-700" />
                Exámenes y Baterías Contestadas ({data.examenes_resultados.length})
              </h4>
              {data.examenes_resultados.map((ex) => (
                <div key={ex.id} className="p-2.5 rounded-xl bg-slate-50 border space-y-1">
                  <div className="flex justify-between font-bold">
                    <span>{ex.codigo} · {ex.prueba_nombre}</span>
                    <span className="text-emerald-800">{ex.calificacion}/{ex.ponderacion_maxima} ({ex.resultado})</span>
                  </div>
                  {ex.observaciones && <div className="text-[11px] text-slate-600">{ex.observaciones}</div>}
                </div>
              ))}
              {data.examenes_resultados.length === 0 && <p className="text-slate-400">Sin exámenes vinculados a esta persona.</p>}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <h4 className="font-extrabold text-slate-900">Entrevistas y Respuestas ({data.entrevistas.length})</h4>
              {data.entrevistas.map((en) => (
                <div key={en.id} className="p-2.5 rounded-xl bg-slate-50 border space-y-1.5">
                  <div className="flex justify-between font-bold">
                    <span>{en.nombre_paquete || "Entrevista"} ({en.fecha_entrevista})</span>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-900 text-[10px]">
                      VoBo: {en.vobo_estatus}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">Entrevistador: {en.entrevistador_nombre} · {en.recomendacion}</div>
                  {(en.respuestas_json ?? []).map((qa, i) => (
                    <div key={i} className="text-[11px] bg-white p-1.5 rounded border">
                      <strong className="block text-slate-700">{qa.pregunta}</strong>
                      <span className="text-slate-900">{qa.respuesta}</span>
                    </div>
                  ))}
                </div>
              ))}
              {data.entrevistas.length === 0 && <p className="text-slate-400">Sin entrevistas registradas aún.</p>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
