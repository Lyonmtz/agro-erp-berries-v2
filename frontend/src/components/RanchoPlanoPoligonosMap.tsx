import React, { useMemo, useRef, useState } from "react";
import { Check, Edit3, MapPin, RotateCcw, Upload, X } from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";

export interface PlanoBloqueItem {
  id: string;
  modulo_etiqueta: string;
  tipo_estructura: string;
  cultivo_clave: string;
  cultivo_nombre: string;
  color_hex: string;
  unidad_cosecha: string;
  variedad: string | null;
  superficie_ha: number;
  plantas_totales: number;
  tuneles: number;
  total_cajas: number;
  semanas_activas: number;
  pico_semana_bloque: number | null;
  cajas_por_planta: number;
  poligono_json?: number[][] | null;
}

interface Props {
  session: AuthSession;
  planoImagenUrl: string;
  bloques: PlanoBloqueItem[];
  onSelectBloque: (b: PlanoBloqueItem) => void;
  onEditBloque?: (b: PlanoBloqueItem) => void;
  onRefresh: () => Promise<void>;
}

function getCentroid(pts: number[][]): [number, number] {
  if (!pts.length) return [50, 50];
  let sx = 0;
  let sy = 0;
  for (const [x, y] of pts) {
    sx += x;
    sy += y;
  }
  return [sx / pts.length, sy / pts.length];
}

function shortModLabel(etiqueta: string): string {
  return etiqueta
    .replace(/^Módulo\s+/i, "M")
    .replace(/^Modulo\s+/i, "M")
    .replace(/^Macrotúnel\s+/i, "MT");
}

function fmtCompact(n: number): string {
  if (n >= 100000) return `${(n / 1000).toFixed(0)}k`;
  if (n >= 10000) return `${(n / 1000).toFixed(1)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
}

export function RanchoPlanoPoligonosMap({
  session,
  planoImagenUrl,
  bloques,
  onSelectBloque,
  onEditBloque,
  onRefresh,
}: Props) {
  const [capa, setCapa] = useState<"COSECHA" | "PLANTAS">("COSECHA");
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [drawMode, setDrawMode] = useState(false);
  const [drawBloqueId, setDrawBloqueId] = useState<string>("");
  const [draftPts, setDraftPts] = useState<number[][]>([]);
  const [saving, setSaving] = useState(false);
  const [uploadingPlano, setUploadingPlano] = useState(false);
  const [localMsg, setLocalMsg] = useState<string | null>(null);
  const [localErr, setLocalErr] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const hoveredBloque = useMemo(
    () => bloques.find((b) => b.id === hoveredId) ?? null,
    [bloques, hoveredId]
  );

  const bloquesConPoligono = useMemo(
    () => bloques.filter((b) => Array.isArray(b.poligono_json) && b.poligono_json.length >= 3),
    [bloques]
  );

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!drawMode || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = Number((((e.clientX - rect.left) / rect.width) * 100).toFixed(2));
    const y = Number((((e.clientY - rect.top) / rect.height) * 100).toFixed(2));
    setDraftPts((prev) => [...prev, [x, y]]);
  };

  const handleSavePolygon = async () => {
    if (!drawBloqueId || draftPts.length < 3) {
      setLocalErr("Selecciona un módulo y marca al menos 3 esquinas sobre el plano.");
      return;
    }
    setSaving(true);
    setLocalErr(null);
    setLocalMsg(null);
    try {
      await apiRequest(`/api/v1/rh/planeacion-cosecha/planograma/bloque/${drawBloqueId}/poligono`, {
        method: "PUT",
        token: session.access_token,
        body: { poligono_json: draftPts },
      });
      setLocalMsg("Polígono guardado sobre el plano.");
      setDrawMode(false);
      setDraftPts([]);
      await onRefresh();
    } catch (e) {
      setLocalErr(e instanceof Error ? e.message : "Error guardando polígono.");
    } finally {
      setSaving(false);
    }
  };

  const handleUploadPlano = async (file: File) => {
    setUploadingPlano(true);
    setLocalErr(null);
    setLocalMsg(null);
    try {
      const form = new FormData();
      form.append("archivo", file);
      const resp = await fetch(
        "/api/v1/rh/planeacion-cosecha/rancho-plano?rancho_clave=RANCHO_PRINCIPAL&ciclo_clave=2026-2027",
        {
          method: "POST",
          headers: { Authorization: `Bearer ${session.access_token}` },
          body: form,
        }
      );
      const body = await resp.json();
      if (!resp.ok) throw new Error(body.detail || "No se pudo subir la imagen del plano.");
      setLocalMsg("Imagen de plano actualizada.");
      await onRefresh();
    } catch (e) {
      setLocalErr(e instanceof Error ? e.message : "Error subiendo plano.");
    } finally {
      setUploadingPlano(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-sm">
      {/* Barra de controles del plano */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-black text-slate-900 inline-flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-emerald-700" />
            Planta de Conjunto — Polígonos por Cultivo ({bloquesConPoligono.length}/{bloques.length})
          </span>
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
            <button
              type="button"
              onClick={() => setCapa("COSECHA")}
              className={`px-2.5 py-1 rounded-md text-[11px] font-extrabold transition ${
                capa === "COSECHA" ? "bg-emerald-800 text-white" : "text-slate-700 hover:bg-white"
              }`}
            >
              Etiquetas: Cosecha
            </button>
            <button
              type="button"
              onClick={() => setCapa("PLANTAS")}
              className={`px-2.5 py-1 rounded-md text-[11px] font-extrabold transition ${
                capa === "PLANTAS" ? "bg-emerald-800 text-white" : "text-slate-700 hover:bg-white"
              }`}
            >
              Etiquetas: Plantas
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const next = !drawMode;
              setDrawMode(next);
              setDraftPts([]);
              if (next && !drawBloqueId && bloques.length > 0) {
                setDrawBloqueId(bloques[0].id);
              }
            }}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ${
              drawMode
                ? "bg-amber-600 text-white"
                : "bg-slate-100 hover:bg-slate-200 text-slate-800"
            }`}
          >
            <Edit3 className="w-3.5 h-3.5" />
            {drawMode ? "Salir de Editor" : "Dibujar / Ajustar Polígono"}
          </button>
          <label className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            {uploadingPlano ? "Subiendo..." : "Cambiar Plano (.png/.jpg)"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUploadPlano(f);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </div>

      {/* Barra de editor de poligonos cuando esta activo */}
      {drawMode && (
        <div className="bg-amber-50 border-2 border-amber-300 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-black text-amber-950">Trazar polígono para:</span>
            <select
              value={drawBloqueId}
              onChange={(e) => {
                setDrawBloqueId(e.target.value);
                setDraftPts([]);
              }}
              className="rounded-lg border border-amber-400 bg-white px-2.5 py-1 font-bold"
            >
              {bloques.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.modulo_etiqueta} ({b.cultivo_nombre})
                </option>
              ))}
            </select>
            <span className="text-[11px] text-amber-900">
              Haz clic en las esquinas sobre el plano ({draftPts.length} puntos marcados).
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDraftPts([])}
              className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 font-bold inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" /> Limpiar
            </button>
            <button
              type="button"
              disabled={saving || draftPts.length < 3}
              onClick={() => void handleSavePolygon()}
              className="px-3 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-black inline-flex items-center gap-1"
            >
              <Check className="w-3.5 h-3.5" /> {saving ? "Guardando..." : "Guardar Polígono"}
            </button>
            <button
              type="button"
              onClick={() => {
                setDrawMode(false);
                setDraftPts([]);
              }}
              className="p-1 rounded-lg bg-white border border-slate-300 text-slate-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {localMsg && (
        <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold">
          {localMsg}
        </div>
      )}
      {localErr && (
        <div className="p-2 rounded-lg bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">
          {localErr}
        </div>
      )}

      {/* Plano interactivo con SVG overlay */}
      <div className="relative w-full rounded-xl overflow-hidden border-2 border-slate-300 bg-slate-50 select-none">
        <img
          src={planoImagenUrl}
          alt="Plano de conjunto del rancho"
          className="w-full h-auto block pointer-events-none"
        />
        <svg
          ref={svgRef}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          onClick={handleSvgClick}
          className={`absolute inset-0 w-full h-full ${drawMode ? "cursor-crosshair" : ""}`}
        >
          {bloquesConPoligono.map((b) => {
            const pts = b.poligono_json!;
            const pointsAttr = pts.map(([x, y]) => `${x},${y}`).join(" ");
            const [cx, cy] = getCentroid(pts);
            const isHover = hoveredId === b.id;
            return (
              <g
                key={b.id}
                onMouseEnter={() => setHoveredId(b.id)}
                onMouseLeave={() => setHoveredId((prev) => (prev === b.id ? null : prev))}
                onClick={(ev) => {
                  if (drawMode) return;
                  ev.stopPropagation();
                  onSelectBloque(b);
                }}
                className={drawMode ? "" : "cursor-pointer"}
              >
                <polygon
                  points={pointsAttr}
                  fill={b.color_hex}
                  fillOpacity={isHover ? 0.62 : 0.36}
                  stroke={b.color_hex}
                  strokeWidth={isHover ? 0.55 : 0.32}
                />
                {/* Etiqueta centrada */}
                <text
                  x={cx}
                  y={cy - 1.1}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#ffffff"
                  stroke="#0f172a"
                  strokeWidth="0.35"
                  paintOrder="stroke"
                  fontSize="2.2"
                  fontWeight="900"
                >
                  {shortModLabel(b.modulo_etiqueta)}
                </text>
                <text
                  x={cx}
                  y={cy + 2.1}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#ffffff"
                  stroke="#0f172a"
                  strokeWidth="0.3"
                  paintOrder="stroke"
                  fontSize="1.65"
                  fontWeight="800"
                >
                  {capa === "COSECHA"
                    ? b.total_cajas > 0
                      ? `${fmtCompact(b.total_cajas)} cj`
                      : "Sin curva"
                    : `${fmtCompact(b.plantas_totales)} plt`}
                </text>
              </g>
            );
          })}

          {/* Poligono en borrador mientras el usuario dibuja */}
          {drawMode && draftPts.length > 0 && (
            <g>
              <polygon
                points={draftPts.map(([x, y]) => `${x},${y}`).join(" ")}
                fill="#f59e0b"
                fillOpacity={0.35}
                stroke="#d97706"
                strokeWidth={0.4}
                strokeDasharray="0.8 0.5"
              />
              {draftPts.map(([x, y], i) => (
                <circle key={i} cx={x} cy={y} r={0.75} fill="#b45309" stroke="#ffffff" strokeWidth={0.2} />
              ))}
            </g>
          )}
        </svg>
      </div>

      {/* Ficha flotante del poligono seleccionado / bajo el mouse */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        {hoveredBloque ? (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span
                className="px-2.5 py-1 rounded-lg text-white font-black"
                style={{ backgroundColor: hoveredBloque.color_hex }}
              >
                {hoveredBloque.modulo_etiqueta} · {hoveredBloque.cultivo_nombre}
                {hoveredBloque.variedad ? ` (${hoveredBloque.variedad})` : ""}
              </span>
              <span className="font-bold text-slate-800">
                {hoveredBloque.total_cajas.toLocaleString("es-MX")} {hoveredBloque.unidad_cosecha}
                {hoveredBloque.pico_semana_bloque ? ` (Pico S${hoveredBloque.pico_semana_bloque})` : ""}
              </span>
              <span className="text-slate-600 font-semibold">
                {hoveredBloque.plantas_totales.toLocaleString("es-MX")} plantas · {hoveredBloque.tuneles} túneles ·{" "}
                {hoveredBloque.superficie_ha} ha
              </span>
              {hoveredBloque.cajas_por_planta > 0 && (
                <span className="text-emerald-800 font-bold">
                  {hoveredBloque.cajas_por_planta} cj/planta
                </span>
              )}
            </div>
            <div className="flex gap-1.5">
              {onEditBloque && (
                <button
                  type="button"
                  onClick={() => onEditBloque(hoveredBloque)}
                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 font-bold"
                >
                  Editar datos
                </button>
              )}
              <button
                type="button"
                onClick={() => onSelectBloque(hoveredBloque)}
                className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white font-bold"
              >
                Abrir Matriz Editable →
              </button>
            </div>
          </>
        ) : (
          <span className="text-slate-500">
            Pasa el mouse sobre cualquier invernadero del plano para ver sus plantas y cosecha, o{" "}
            <strong>haz clic en un polígono</strong> para abrir y editar su curva semanal en cascada.
          </span>
        )}
      </div>
    </div>
  );
}
