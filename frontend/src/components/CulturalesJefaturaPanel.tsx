import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  ClipboardList,
  Download,
  Plus,
  RefreshCw,
  Send,
  Users,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import { exportObjectsToCsv } from "../utils/exportCsv";

interface EncargoRow {
  id: string;
  fecha_programada: string;
  cultivo_codigo: string;
  modulo_codigo: string;
  lado: "NORTE" | "SUR" | "COMPLETO";
  labor_codigo: string;
  labor_nombre: string;
  unidad_medida: string;
  meta_unidades: number;
  ritmo_esperado_hora: number | null;
  estatus: string;
  notas: string | null;
}

interface IntegranteRow {
  id: string;
  persona_id: string;
  numero_empleado: string;
  nombre_completo: string;
  en_pausa: boolean;
  pausa_motivo: string | null;
  minutos_pausa_total: number;
  lineas_atribuidas: number;
  retrabajo_atribuido: number;
  nip_confirmado: boolean;
}

interface AsignacionRow {
  id: string;
  fecha_jornada: string;
  cultivo_codigo: string;
  modulo_codigo: string;
  lado: string;
  tramo_texto: string | null;
  labor_codigo: string;
  labor_nombre: string;
  unidad_medida: string;
  meta_unidades: number;
  ritmo_esperado_hora: number | null;
  supervisor_nombre: string | null;
  es_retrabajo: boolean;
  estatus: "PROPUESTO" | "POR_INICIAR" | "EN_CURSO" | "CERRADO";
  iniciado_en: string | null;
  cerrado_en: string | null;
  lineas_originales_hechas: number;
  lineas_retrabajo_hechas: number;
  saldo_pendiente: number;
  avance_pct: number;
  integrantes: IntegranteRow[];
}

interface DisponibleRow {
  persona_id: string;
  numero_empleado: string;
  nombre_completo: string;
  empresa_clave: string;
  ocupado_hoy: boolean;
}

interface ReportePersonaRow {
  persona_id: string;
  numero_empleado: string;
  nombre_completo: string;
  labores: string[];
  lineas_originales: number;
  lineas_retrabajo: number;
  minutos_pausa: number;
  en_pausa: boolean;
}

const LABORES_CATALOGO = [
  { cod: "TUTOREO", nom: "Tutoreo / Amarrado", uni: "LINEA" },
  { cod: "ENRAFIADO", nom: "Enrafiado", uni: "LINEA" },
  { cod: "LIMPIEZA", nom: "Limpieza de Invernadero / Surco", uni: "LINEA" },
  { cod: "PODA_BROTES", nom: "Poda / Desbrote", uni: "LINEA" },
  { cod: "DESHOJE", nom: "Deshoje", uni: "LINEA" },
  { cod: "DESHIERBE", nom: "Deshierbe", uni: "LINEA" },
  { cod: "BARRER", nom: "Barrer Pasillo / Canaleta", uni: "LINEA" },
  { cod: "PONER_GANCHO", nom: "Poner Gancho / Clip", uni: "LINEA" },
];

const MODULOS_LIST = [
  "NFA-FRAMB-M1.1",
  "NFA-FRAMB-M01",
  "NFA-FRAMB-M02",
  "NFA-FRAMB-M03",
  "NFA-FRAMB-M04",
  "NFA-FRAMB-M05",
  "NFA-FRAMB-M06",
  "NFA-FRAMB-M07",
  "NFA-FRAMB-M08",
  "NFA-FRAMB-M09",
  "NFA-FRAMB-M10",
  "NFA-FRAMB-M11",
  "BIO-ARAND-M1.2",
  "BIO-ARAND-M2.1",
  "BIO-ARAND-M2.2",
  "NFA-FRESA-M21",
  "NFA-FRESA-M22",
];

type CultTab = "tablero" | "grower" | "jefatura";

export function CulturalesJefaturaPanel({ session }: { session: AuthSession }) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const [subTab, setSubTab] = useState<CultTab>("tablero");
  const [fechaFiltro, setFechaFiltro] = useState(todayIso);

  const [encargos, setEncargos] = useState<EncargoRow[]>([]);
  const [disponibles, setDisponibles] = useState<DisponibleRow[]>([]);
  const [tablero, setTablero] = useState<{
    resumen: {
      total_asignaciones: number;
      en_curso: number;
      cerradas: number;
      meta_unidades_total: number;
      avance_fisico_original: number;
      retrabajo_total: number;
      avance_pct: number;
    };
    asignaciones: AsignacionRow[];
    reporte_por_persona: ReportePersonaRow[];
  } | null>(null);

  // Form Grower
  const [gFecha, setGFecha] = useState(todayIso);
  const [gCultivo, setGCultivo] = useState("FRAMB");
  const [gModulo, setGModulo] = useState("NFA-FRAMB-M01");
  const [gLado, setGLado] = useState<"NORTE" | "SUR" | "COMPLETO">("COMPLETO");
  const [gLabor, setGLabor] = useState("TUTOREO");
  const [gMeta, setGMeta] = useState("40");
  const [gRitmo, setGRitmo] = useState("5");
  const [gNotas, setGNotas] = useState("");

  // Form Reparto Jefatura de Mano de Obra
  const [selectedEncargoId, setSelectedEncargoId] = useState<string>("");
  const [repLado, setRepLado] = useState<"NORTE" | "SUR" | "COMPLETO">("NORTE");
  const [repTramo, setRepTramo] = useState("Líneas 1 a 20");
  const [repMeta, setRepMeta] = useState("20");
  const [repSup, setRepSup] = useState("Supervisor Bloque 1");
  const [repP1, setRepP1] = useState("");
  const [repP2, setRepP2] = useState("");
  const [repRetrabajo, setRepRetrabajo] = useState(false);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [encRes, tabRes, dispRes] = await Promise.all([
        apiRequest<{ items: EncargoRow[] }>("/api/v1/culturales-pro/encargos", {
          token: session.access_token,
        }),
        apiRequest<NonNullable<typeof tablero>>(
          `/api/v1/culturales-pro/tablero?fecha=${fechaFiltro}`,
          { token: session.access_token }
        ),
        apiRequest<{ items: DisponibleRow[] }>(
          `/api/v1/culturales-pro/disponibles?fecha=${fechaFiltro}`,
          { token: session.access_token }
        ),
      ]);
      setEncargos(encRes.items || []);
      setTablero(tabRes);
      setDisponibles(dispRes.items || []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando labores culturales.");
    }
  }, [session.access_token, fechaFiltro]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCrearEncargo = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    const lab = LABORES_CATALOGO.find((l) => l.cod === gLabor) || LABORES_CATALOGO[0];
    try {
      await apiRequest("/api/v1/culturales-pro/encargos", {
        method: "POST",
        token: session.access_token,
        body: {
          fecha_programada: gFecha,
          cultivo_codigo: gCultivo,
          modulo_codigo: gModulo,
          lado: gLado,
          labor_codigo: lab.cod,
          labor_nombre: lab.nom,
          unidad_medida: lab.uni,
          meta_unidades: Number(gMeta) || 40,
          ritmo_esperado_hora: gRitmo ? Number(gRitmo) : null,
          notas: gNotas.trim() || null,
        },
      });
      setMsg(`Encargo guardado para ${gFecha} (${lab.nom} en ${gModulo} ${gLado}). Listo para reparto de Jefatura.`);
      setGNotas("");
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error creando encargo.");
    }
  };

  const handleRepartir = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEncargoId) return;
    setMsg(null);
    setErr(null);
    const personas_ids = [repP1, repP2].filter(Boolean);
    try {
      await apiRequest(`/api/v1/culturales-pro/encargos/${selectedEncargoId}/repartir`, {
        method: "POST",
        token: session.access_token,
        body: {
          tramos: [
            {
              lado: repLado,
              tramo_texto: repTramo.trim() || null,
              meta_unidades: Number(repMeta) || 20,
              supervisor_nombre: repSup.trim() || null,
              es_retrabajo: repRetrabajo,
              personas_ids,
            },
          ],
        },
      });
      setMsg("Reparto enviado a Supervisión en Tablet. Ya aparece en 'Programado para tu equipo'.");
      setRepP1("");
      setRepP2("");
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error repartiendo encargo.");
    }
  };

  const handleCerrarYReprogramar = async (asig: AsignacionRow) => {
    setMsg(null);
    setErr(null);
    const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
    try {
      const res = await apiRequest<{ saldo_pendiente: number; encargo_reprogramado_id: string | null }>(
        `/api/v1/culturales-pro/asignaciones/${asig.id}/cerrar`,
        {
          method: "POST",
          token: session.access_token,
          body: {
            reprogramar_para_fecha: asig.saldo_pendiente > 0 ? tomorrow : null,
          },
        }
      );
      setMsg(
        res.encargo_reprogramado_id
          ? `Turno cerrado. Se reprogramó automáticamente el saldo pendiente (${res.saldo_pendiente} ${asig.unidad_medida}) para mañana ${tomorrow}.`
          : "Turno cerrado completamente (meta alcanzada)."
      );
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error cerrando turno.");
    }
  };

  const libres = disponibles.filter((d) => !d.ocupado_hoy);

  return (
    <div className="space-y-4">
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {msg}
        </div>
      )}
      {err && <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">{err}</div>}

      {/* Barra superior */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "tablero", label: "1. Tablero Cultural y Reporte por Persona" },
            { id: "grower", label: "2. Plan del Grower (Solicitar Labores)" },
            { id: "jefatura", label: "3. Reparto de Jefatura de Mano de Obra (Parejas)" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as CultTab)}
              className={`px-3 py-1.5 rounded-xl font-extrabold transition ${
                subTab === t.id
                  ? "bg-emerald-800 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <label className="font-bold text-slate-600">Jornada:</label>
          <input
            type="date"
            value={fechaFiltro}
            onChange={(e) => setFechaFiltro(e.target.value)}
            className="rounded-lg border px-2 py-1 font-mono font-bold"
          />
          <button
            type="button"
            onClick={() => void loadAll()}
            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200"
            title="Actualizar"
          >
            <RefreshCw className="w-4 h-4 text-slate-700" />
          </button>
        </div>
      </div>

      {/* SUB-TAB 1: TABLERO CULTURAL */}
      {subTab === "tablero" && tablero && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <div className="bg-white rounded-xl p-3 border border-slate-200">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Asignaciones Hoy</div>
              <div className="text-xl font-black text-slate-900">{tablero.resumen.total_asignaciones}</div>
              <div className="text-[10px] text-emerald-700 font-bold">
                {tablero.resumen.en_curso} en curso · {tablero.resumen.cerradas} cerradas
              </div>
            </div>
            <div className="bg-white rounded-xl p-3 border border-emerald-200">
              <div className="text-[10px] font-bold text-emerald-700 uppercase">Avance Físico Original</div>
              <div className="text-xl font-black text-emerald-950 font-mono">
                {tablero.resumen.avance_fisico_original} / {tablero.resumen.meta_unidades_total}
              </div>
              <div className="text-[10px] text-slate-500">Sin doble conteo en parejas ({tablero.resumen.avance_pct}%)</div>
            </div>
            <div className="bg-white rounded-xl p-3 border border-amber-300">
              <div className="text-[10px] font-bold text-amber-800 uppercase">Retrabajo (Separado)</div>
              <div className="text-xl font-black text-amber-900 font-mono">{tablero.resumen.retrabajo_total}</div>
              <div className="text-[10px] text-slate-500">No infla el avance original</div>
            </div>
            <div className="bg-white rounded-xl p-3 border border-slate-200">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Personal Libre Hoy</div>
              <div className="text-xl font-black text-indigo-900">{libres.length}</div>
              <div className="text-[10px] text-slate-500">de {disponibles.length} activos en padrón</div>
            </div>
            <div className="bg-white rounded-xl p-3 border border-slate-200 flex items-center justify-center">
              <button
                type="button"
                onClick={() =>
                  exportObjectsToCsv(
                    `Reporte_Cultural_${fechaFiltro}.csv`,
                    [
                      { key: "numero_empleado", label: "Empleado" },
                      { key: "nombre_completo", label: "Nombre" },
                      { key: "lineas_originales", label: "Lineas Originales" },
                      { key: "lineas_retrabajo", label: "Retrabajo" },
                      { key: "minutos_pausa", label: "Minutos Pausa" },
                    ],
                    tablero.reporte_por_persona as unknown as Record<string, unknown>[]
                  )
                }
                className="w-full py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold inline-flex items-center justify-center gap-1.5"
              >
                <Download className="w-4 h-4" /> Exportar CSV
              </button>
            </div>
          </div>

          {/* Tarjetas de Asignaciones */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b text-xs font-extrabold text-slate-900">
              Ejecución en Invernadero ({fechaFiltro})
            </div>
            <div className="divide-y divide-slate-100">
              {tablero.asignaciones.map((a) => (
                <div key={a.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-black text-slate-950">{a.labor_nombre}</span>
                      <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-900 font-mono font-bold">
                        {a.modulo_codigo} · {a.lado}
                      </span>
                      {a.tramo_texto && <span className="text-slate-500">({a.tramo_texto})</span>}
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                          a.estatus === "EN_CURSO"
                            ? "bg-sky-100 text-sky-900"
                            : a.estatus === "CERRADO"
                            ? "bg-slate-200 text-slate-700"
                            : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        {a.estatus}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2 text-[11px]">
                      {a.integrantes.map((ig) => (
                        <span
                          key={ig.id}
                          className={`px-2 py-0.5 rounded-lg border font-bold ${
                            ig.en_pausa
                              ? "bg-amber-50 border-amber-400 text-amber-900"
                              : "bg-slate-50 border-slate-200 text-slate-800"
                          }`}
                        >
                          {ig.numero_empleado} · {ig.nombre_completo}
                          {ig.en_pausa ? ` (EN PAUSA: ${ig.pausa_motivo})` : ` · ${ig.lineas_atribuidas} lín`}
                          {ig.minutos_pausa_total > 0 ? ` · ${ig.minutos_pausa_total}m pausa` : ""}
                        </span>
                      ))}
                      {a.integrantes.length === 0 && (
                        <span className="text-amber-700 font-bold">Sin personas asignadas (Supervisión elige en Tablet)</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right font-mono">
                      <div className="font-black text-emerald-900 text-sm">
                        {a.lineas_originales_hechas} / {a.meta_unidades} {a.unidad_medida}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Pendiente: {a.saldo_pendiente} · Retrabajo: {a.lineas_retrabajo_hechas}
                      </div>
                    </div>
                    {a.estatus !== "CERRADO" && (
                      <button
                        type="button"
                        onClick={() => void handleCerrarYReprogramar(a)}
                        className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold"
                      >
                        Cerrar {a.saldo_pendiente > 0 ? "+ Reprog." : ""}
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {tablero.asignaciones.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-400">
                  No hay asignaciones culturales para {fechaFiltro}. Crea un encargo en "Plan del Grower" y repártelo en "Jefatura".
                </div>
              )}
            </div>
          </div>

          {/* Reporte por Persona */}
          {tablero.reporte_por_persona.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b text-xs font-extrabold text-slate-900">
                Reporte por Trabajador (Atribución Individual con Pausas Descontadas)
              </div>
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                  <tr>
                    <th className="px-3 py-2">Empleado</th>
                    <th className="px-3 py-2">Labores del Día</th>
                    <th className="px-3 py-2 text-right">Líneas Originales</th>
                    <th className="px-3 py-2 text-right">Retrabajo</th>
                    <th className="px-3 py-2 text-right">Pausas (min)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tablero.reporte_por_persona.map((p) => (
                    <tr key={p.persona_id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-bold">
                        {p.numero_empleado} · {p.nombre_completo}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{p.labores.join(", ")}</td>
                      <td className="px-3 py-2 text-right font-mono font-black text-emerald-900">{p.lineas_originales}</td>
                      <td className="px-3 py-2 text-right font-mono text-amber-800">{p.lineas_retrabajo}</td>
                      <td className="px-3 py-2 text-right font-mono">{p.minutos_pausa} min</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: PLAN DEL GROWER */}
      {subTab === "grower" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
          <form onSubmit={handleCrearEncargo} className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5 text-sm">
              <ClipboardList className="w-4 h-4 text-emerald-700" />
              Nueva Solicitud de Labor Cultural (Grower)
            </h4>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="font-bold text-slate-600">Fecha Programada</span>
                <input type="date" value={gFecha} onChange={(e) => setGFecha(e.target.value)} required className="w-full rounded-lg border px-2 py-1.5 font-mono" />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-600">Cultivo</span>
                <select value={gCultivo} onChange={(e) => setGCultivo(e.target.value)} className="w-full rounded-lg border px-2 py-1.5 bg-white font-bold">
                  <option value="FRAMB">Frambuesa</option>
                  <option value="ARAND">Arándano</option>
                  <option value="FRESA">Fresa</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-600">Módulo / Invernadero</span>
                <select value={gModulo} onChange={(e) => setGModulo(e.target.value)} className="w-full rounded-lg border px-2 py-1.5 bg-white font-mono font-bold">
                  {MODULOS_LIST.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-600">Lado / Alcance</span>
                <select value={gLado} onChange={(e) => setGLado(e.target.value as typeof gLado)} className="w-full rounded-lg border px-2 py-1.5 bg-white font-bold">
                  <option value="COMPLETO">Invernadero Completo (Norte + Sur)</option>
                  <option value="NORTE">Solo Lado Norte</option>
                  <option value="SUR">Solo Lado Sur</option>
                </select>
              </label>
              <label className="col-span-2 space-y-1">
                <span className="font-bold text-slate-600">Labor Cultural</span>
                <select value={gLabor} onChange={(e) => setGLabor(e.target.value)} className="w-full rounded-lg border px-2 py-1.5 bg-white font-bold">
                  {LABORES_CATALOGO.map((l) => (
                    <option key={l.cod} value={l.cod}>{l.nom}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-600">Meta (Líneas/Surcos)</span>
                <input type="number" min={1} value={gMeta} onChange={(e) => setGMeta(e.target.value)} required className="w-full rounded-lg border px-2 py-1.5 font-mono font-bold" />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-600">Ritmo Ref. (lín/hora)</span>
                <input type="number" step="0.5" min={0} value={gRitmo} onChange={(e) => setGRitmo(e.target.value)} className="w-full rounded-lg border px-2 py-1.5 font-mono" />
              </label>
            </div>
            <input value={gNotas} onChange={(e) => setGNotas(e.target.value)} placeholder="Indicaciones técnicas del Grower (opcional)" className="w-full rounded-lg border px-2.5 py-1.5" />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold inline-flex items-center justify-center gap-1.5">
              <Plus className="w-4 h-4" /> Guardar Solicitud para Jefatura
            </button>
          </form>

          <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b font-extrabold text-slate-900">
              Solicitudes del Grower ({encargos.length})
            </div>
            <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
              {encargos.map((en) => (
                <div key={en.id} className="p-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-black text-slate-900">
                      {en.fecha_programada} · {en.labor_nombre} ({en.modulo_codigo} · {en.lado})
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Meta: <strong>{en.meta_unidades} {en.unidad_medida}</strong>
                      {en.ritmo_esperado_hora ? ` · Ritmo ref. ${en.ritmo_esperado_hora}/h` : ""}
                      {en.notas ? ` · ${en.notas}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${en.estatus === "PENDIENTE_REPARTO" ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-900"}`}>
                      {en.estatus}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedEncargoId(en.id);
                        setRepLado(en.lado === "COMPLETO" ? "NORTE" : en.lado);
                        setRepMeta(String(en.lado === "COMPLETO" ? Math.ceil(en.meta_unidades / 2) : en.meta_unidades));
                        setSubTab("jefatura");
                      }}
                      className="px-2.5 py-1 rounded-lg bg-indigo-700 text-white font-bold"
                    >
                      Repartir →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: REPARTO DE JEFATURA DE MANO DE OBRA */}
      {subTab === "jefatura" && (
        <form onSubmit={handleRepartir} className="bg-white rounded-2xl border-2 border-indigo-200 p-4 space-y-3 text-xs">
          <h4 className="font-extrabold text-indigo-950 flex items-center gap-1.5 text-sm">
            <Users className="w-4 h-4 text-indigo-700" />
            Reparto de Mano de Obra — Jefatura de Mano de Obra · Individual o Pareja
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="sm:col-span-2 space-y-1">
              <span className="font-bold text-slate-600">Encargo del Grower a Repartir</span>
              <select
                value={selectedEncargoId}
                onChange={(e) => setSelectedEncargoId(e.target.value)}
                required
                className="w-full rounded-lg border px-2 py-1.5 bg-white font-bold"
              >
                <option value="">-- Selecciona un encargo --</option>
                {encargos.map((en) => (
                  <option key={en.id} value={en.id}>
                    {en.fecha_programada} · {en.labor_nombre} · {en.modulo_codigo} ({en.lado}) · Meta {en.meta_unidades} [{en.estatus}]
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-bold text-slate-600">Supervisor Destino</span>
              <input value={repSup} onChange={(e) => setRepSup(e.target.value)} className="w-full rounded-lg border px-2 py-1.5" />
            </label>
            <label className="space-y-1">
              <span className="font-bold text-slate-600">Lado</span>
              <select value={repLado} onChange={(e) => setRepLado(e.target.value as typeof repLado)} className="w-full rounded-lg border px-2 py-1.5 bg-white font-bold">
                <option value="NORTE">NORTE</option>
                <option value="SUR">SUR</option>
                <option value="COMPLETO">COMPLETO</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-bold text-slate-600">Tramo / Líneas</span>
              <input value={repTramo} onChange={(e) => setRepTramo(e.target.value)} placeholder="Ej. Líneas 1 a 20" className="w-full rounded-lg border px-2 py-1.5" />
            </label>
            <label className="space-y-1">
              <span className="font-bold text-slate-600">Meta de este Equipo</span>
              <input type="number" min={1} value={repMeta} onChange={(e) => setRepMeta(e.target.value)} required className="w-full rounded-lg border px-2 py-1.5 font-mono font-bold" />
            </label>

            <label className="space-y-1">
              <span className="font-bold text-emerald-800">Integrante 1 (Opcional — solo libres hoy)</span>
              <select value={repP1} onChange={(e) => setRepP1(e.target.value)} className="w-full rounded-lg border border-emerald-400 px-2 py-1.5 bg-white">
                <option value="">(Dejar libre para que el Supervisor elija en Tablet)</option>
                {libres.map((d) => (
                  <option key={d.persona_id} value={d.persona_id}>
                    {d.numero_empleado} · {d.nombre_completo}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-bold text-emerald-800">Integrante 2 (Pareja — Opcional)</span>
              <select value={repP2} onChange={(e) => setRepP2(e.target.value)} className="w-full rounded-lg border border-emerald-400 px-2 py-1.5 bg-white">
                <option value="">(Trabajo Individual)</option>
                {libres
                  .filter((d) => d.persona_id !== repP1)
                  .map((d) => (
                    <option key={d.persona_id} value={d.persona_id}>
                      {d.numero_empleado} · {d.nombre_completo}
                    </option>
                  ))}
              </select>
            </label>
            <label className="flex items-end pb-1.5 gap-1.5 font-bold text-amber-900">
              <input type="checkbox" checked={repRetrabajo} onChange={(e) => setRepRetrabajo(e.target.checked)} />
              Marcar como Retrabajo (no suma al avance original)
            </label>
          </div>
          <button type="submit" className="px-4 py-2.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-extrabold inline-flex items-center gap-1.5">
            <Send className="w-4 h-4" /> Publicar y Enviar a Supervisión en Tablet
          </button>
        </form>
      )}
    </div>
  );
}
