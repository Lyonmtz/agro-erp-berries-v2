import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, GraduationCap, Users } from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import type { TrabajadorLite } from "./AumentosFiniquitoExpedientePanel";

interface CapRow {
  id: string;
  numero_empleado: string;
  nombre_completo: string;
  empresa_clave: string;
  circuito_pago: string;
  curso_nombre: string;
  categoria: string;
  fecha_curso: string;
  fecha_vencimiento: string | null;
  estatus: string;
  calificacion: number | null;
  instructor: string | null;
  constancia_folio: string | null;
}

export function RhCapacitacionPanel({ session }: { session: AuthSession }) {
  const [trabajadores, setTrabajadores] = useState<TrabajadorLite[]>([]);
  const [cursos, setCursos] = useState<CapRow[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [filtroCat, setFiltroCat] = useState("");

  // Form sesión grupal
  const [cursoNom, setCursoNom] = useState("Inocuidad PrimusGFS y Lavado de Manos");
  const [categoria, setCategoria] = useState("INOCUIDAD_PRIMUSGFS");
  const [fechaCurso, setFechaCurso] = useState(new Date().toISOString().slice(0, 10));
  const [fechaVenc, setFechaVenc] = useState("");
  const [instructor, setInstructor] = useState("");
  const [folio, setFolio] = useState("");
  const [calif, setCalif] = useState("95");

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const qs = filtroCat ? `?categoria=${encodeURIComponent(filtroCat)}` : "";
      const [tRes, cRes] = await Promise.all([
        apiRequest<{ items: TrabajadorLite[] }>("/api/v1/rh/personal/plantilla?estatus=ACTIVO", {
          token: session.access_token,
        }),
        apiRequest<{ items: CapRow[] }>(`/api/v1/rh/integral/capacitaciones${qs}`, {
          token: session.access_token,
        }),
      ]);
      setTrabajadores(tRes.items ?? []);
      setCursos(cRes.items ?? []);
    } catch {
      // ignore offline
    }
  }, [session.access_token, filtroCat]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const toggleWorker = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectAllWorkers = () => {
    if (selectedIds.length === trabajadores.length) setSelectedIds([]);
    else setSelectedIds(trabajadores.map((t) => t.relacion_id));
  };

  const handleSaveGrupal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) {
      setErr("Selecciona al menos 1 trabajador para la sesión de capacitación.");
      return;
    }
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<{ participantes_registrados: number }>(
        "/api/v1/rh/integral/capacitaciones/grupal",
        {
          method: "POST",
          token: session.access_token,
          body: {
            relaciones_laborales_ids: selectedIds,
            curso_nombre: cursoNom.trim(),
            categoria,
            fecha_curso: fechaCurso,
            fecha_vencimiento: fechaVenc || null,
            instructor: instructor.trim() || null,
            constancia_folio: folio.trim() || null,
            calificacion: calif ? Number(calif) : null,
            estatus: "COMPLETADA",
          },
        }
      );
      setMsg(`Capacitación registrada para ${res.participantes_registrados} trabajador(es) (visible en su Ficha 360°).`);
      setSelectedIds([]);
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error registrando capacitación grupal.");
    }
  };

  return (
    <div className="space-y-5">
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" /> {msg}
        </div>
      )}
      {err && <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">{err}</div>}

      {/* Registro Grupal de Sesión de Capacitación */}
      <form onSubmit={handleSaveGrupal} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-indigo-700" />
            Registrar Sesión Grupal de Capacitación (PrimusGFS / LOTO / Cosecha / DC-3)
          </h3>
          <button
            type="button"
            onClick={selectAllWorkers}
            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold"
          >
            {selectedIds.length === trabajadores.length ? "Desmarcar todos" : `Seleccionar todos (${trabajadores.length})`}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <input value={cursoNom} onChange={(e) => setCursoNom(e.target.value)} placeholder="Nombre del curso" required className="col-span-2 rounded-lg border px-2.5 py-1.5" />
          <select value={categoria} onChange={(e) => setCategoria(e.target.value)} className="rounded-lg border px-2.5 py-1.5 bg-white font-bold">
            <option value="INOCUIDAD_PRIMUSGFS">Inocuidad PrimusGFS</option>
            <option value="COSECHA_CALIDAD">Cosecha y Calidad</option>
            <option value="SEGURIDAD_LOTO">Seguridad Industrial / LOTO</option>
            <option value="MANEJO_CULTIVO">Manejo de Cultivo</option>
            <option value="DC3_STPS">DC-3 STPS</option>
            <option value="INDUCCION">Inducción General</option>
          </select>
          <input type="number" value={calif} onChange={(e) => setCalif(e.target.value)} placeholder="Calif. promedio" className="rounded-lg border px-2.5 py-1.5" />
          <input type="date" value={fechaCurso} onChange={(e) => setFechaCurso(e.target.value)} className="rounded-lg border px-2.5 py-1.5" />
          <input type="date" value={fechaVenc} onChange={(e) => setFechaVenc(e.target.value)} title="Fecha vencimiento (opcional)" className="rounded-lg border px-2.5 py-1.5" />
          <input value={instructor} onChange={(e) => setInstructor(e.target.value)} placeholder="Instructor / Capacitador" className="rounded-lg border px-2.5 py-1.5" />
          <input value={folio} onChange={(e) => setFolio(e.target.value)} placeholder="Folio constancia / lista" className="rounded-lg border px-2.5 py-1.5" />
        </div>

        <div className="space-y-1">
          <div className="font-bold text-slate-600 flex items-center gap-1">
            <Users className="w-3.5 h-3.5" /> Asistentes seleccionados: {selectedIds.length}
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 bg-slate-50 rounded-xl border">
            {trabajadores.map((t) => {
              const checked = selectedIds.includes(t.relacion_id);
              return (
                <button
                  key={t.relacion_id}
                  type="button"
                  onClick={() => toggleWorker(t.relacion_id)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${
                    checked
                      ? "bg-indigo-700 text-white border-indigo-800"
                      : "bg-white text-slate-700 border-slate-300 hover:bg-slate-100"
                  }`}
                >
                  {t.numero_empleado} · {t.nombre_completo}
                </button>
              );
            })}
          </div>
        </div>

        <button type="submit" className="px-4 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-extrabold">
          Guardar Lista de Asistencia y Constancias ({selectedIds.length})
        </button>
      </form>

      {/* Matriz Histórica de Capacitaciones */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="px-4 py-3 bg-slate-50 border-b flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs sm:text-sm font-extrabold text-slate-900">
            Historial y Matriz de Cumplimiento de Capacitaciones ({cursos.length})
          </h4>
          <select value={filtroCat} onChange={(e) => setFiltroCat(e.target.value)} className="rounded-lg border px-2.5 py-1 text-xs bg-white">
            <option value="">Todas las categorías</option>
            <option value="INOCUIDAD_PRIMUSGFS">Inocuidad PrimusGFS</option>
            <option value="COSECHA_CALIDAD">Cosecha y Calidad</option>
            <option value="SEGURIDAD_LOTO">Seguridad / LOTO</option>
            <option value="DC3_STPS">DC-3 STPS</option>
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
              <tr>
                <th className="px-3 py-2">Trabajador</th>
                <th className="px-3 py-2">Empresa / Circuito</th>
                <th className="px-3 py-2">Curso</th>
                <th className="px-3 py-2">Categoría</th>
                <th className="px-3 py-2">Fecha / Venc.</th>
                <th className="px-3 py-2 text-right">Estatus / Calif.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cursos.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2 font-bold text-slate-900">
                    {c.numero_empleado} · {c.nombre_completo}
                  </td>
                  <td className="px-3 py-2">{c.empresa_clave} · {c.circuito_pago}</td>
                  <td className="px-3 py-2 font-semibold">{c.curso_nombre}</td>
                  <td className="px-3 py-2 text-[11px]">{c.categoria}</td>
                  <td className="px-3 py-2 font-mono text-[11px]">
                    {c.fecha_curso} {c.fecha_vencimiento ? `→ ${c.fecha_vencimiento}` : ""}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 font-bold text-[10px]">
                      {c.estatus} {c.calificacion != null ? `(${c.calificacion})` : ""}
                    </span>
                  </td>
                </tr>
              ))}
              {cursos.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Aún no hay sesiones registradas. Selecciona asistentes arriba para registrar la primera capacitación grupal.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
