import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Droplets, Layers, Sprout, ThermometerSun } from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";

interface Props {
  session: AuthSession;
  empresaFilter: "AMBAS" | "NFA" | "BIO";
  cultivoFilter: string;
}

interface ModuloConfig {
  id: string;
  empresa_clave: string;
  cultivo_codigo: string;
  cultivo_nombre: string;
  modulo_codigo: string;
  modulo_nombre: string;
  ciclo_clave: string;
  variedad_nombre: string;
  sistema_cultivo: string;
  contenedor_especificacion: string | null;
  orden_entrada_cosecha: number | null;
  tuneles: number | null;
  macetas_totales: number | null;
  plantas_totales: number | null;
  merma_recepcion_min_pct: number | null;
  merma_recepcion_max_pct: number | null;
  merma_umbral_pct: number;
  cajas_por_tarima: number;
  tipo_tarima: string;
  version_num: number;
}

const AGRONOMIC_GUIDES = [
  {
    cultivo: "FRAMB",
    titulo: "Frambuesa — Diamond Jubilee (NFA)",
    ph: "pH 5.6 – 6.0",
    sustrato: "Maceta 7L fibra de coco · 2 plantas/maceta · espaciamiento 55 cm",
    merma: "Merma recepción/trasplante 3.0% – 5.0% · Estiba 240 cajas/tarima CHEP",
    fenologia: "Manejo long cane (poda, desbrote y tutoreo) en Módulos 1–11 y Módulo 1.1.",
  },
  {
    cultivo: "ARAND",
    titulo: "Arándano — 100% Azra Blue (BIO)",
    ph: "pH 5.2 – 5.6",
    sustrato: "Maceta 35L fibra de coco · 66,000 plantas totales (M2.1 → M1.2 → M2.2)",
    merma: "Umbral merma 1.0% · Ventana clave exportación feb–abr",
    fenologia: "Entrada escalonada a cosecha: Módulo 2.1 → Módulo 1.2 → Módulo 2.2.",
  },
  {
    cultivo: "FRESA",
    titulo: "Fresa — 100% Victor (NFA)",
    ph: "pH 5.6 – 6.0",
    sustrato: "Canaleta elevada con slab fibra de coco · 8 a 9 plantas/slab",
    merma: "Umbral merma 5.0% · Presentaciones Media Libra (0.5 lb) y Una Libra (1.0 lb)",
    fenologia: "Módulos 21 y 22 orientados a mercado nacional directo.",
  },
];

export function ProduccionInvernaderosView({ session, empresaFilter, cultivoFilter }: Props) {
  const [modulos, setModulos] = useState<ModuloConfig[]>([]);
  const [loading, setLoading] = useState(true);

  const loadModulos = useCallback(async () => {
    try {
      const res = await apiRequest<{ items: ModuloConfig[] }>("/api/v1/config-operativa/modulos", {
        token: session.access_token,
      });
      setModulos(res.items ?? []);
    } catch {
      // Silencioso en modo offline
    } finally {
      setLoading(false);
    }
  }, [session.access_token]);

  useEffect(() => {
    void loadModulos();
  }, [loadModulos]);

  const filtered = useMemo(
    () =>
      modulos.filter((m) => {
        if (empresaFilter !== "AMBAS" && m.empresa_clave !== empresaFilter) return false;
        if (cultivoFilter && m.cultivo_codigo !== cultivoFilter) return false;
        return true;
      }),
    [modulos, empresaFilter, cultivoFilter]
  );

  const totals = useMemo(() => {
    const macetas = filtered.reduce((acc, m) => acc + (m.macetas_totales ?? 0), 0);
    const plantas = filtered.reduce((acc, m) => acc + (m.plantas_totales ?? 0), 0);
    const tuneles = filtered.reduce((acc, m) => acc + (m.tuneles ?? 0), 0);
    return { macetas, plantas, tuneles };
  }, [filtered]);

  const guides = AGRONOMIC_GUIDES.filter(
    (g) => !cultivoFilter || g.cultivo === cultivoFilter
  );

  return (
    <div className="space-y-5">
      {/* KPIs Agronómicos */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">Módulos Activos en Pantalla</div>
          <div className="text-2xl font-black text-emerald-950 mt-1">{filtered.length}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {totals.tuneles} túneles configurados
          </div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">Total Macetas / Contenedores</div>
          <div className="text-2xl font-black text-slate-900 mt-1">
            {totals.macetas.toLocaleString("es-MX")}
          </div>
          <div className="text-[11px] text-emerald-700 font-semibold mt-0.5">
            Calculado dinámicamente por vigencia
          </div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">Población Total de Plantas</div>
          <div className="text-2xl font-black text-emerald-800 mt-1">
            {totals.plantas.toLocaleString("es-MX")}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Ciclo activo 2026-2027
          </div>
        </div>
      </div>

      {/* Parámetros Agronómicos y Fenología por Cultivo */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {guides.map((g) => (
          <div
            key={g.cultivo}
            className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-2"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-emerald-950 flex items-center gap-1.5">
                <Sprout className="w-4 h-4 text-emerald-700" />
                {g.titulo}
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-900 text-[10px] font-bold flex items-center gap-1">
                <Droplets className="w-3 h-3" />
                {g.ph}
              </span>
            </div>
            <p className="text-xs text-slate-600">{g.sustrato}</p>
            <p className="text-[11px] text-amber-800 font-semibold">{g.merma}</p>
            <p className="text-[11px] text-slate-500 flex items-start gap-1">
              <ThermometerSun className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-700" />
              {g.fenologia}
            </p>
          </div>
        ))}
      </div>

      {/* Mapa Visual de Módulos */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Layers className="w-4 h-4 text-emerald-700" />
            Módulos e Invernaderos (Densidad y Secuencia de Cosecha)
          </h3>
          <span className="text-[11px] text-slate-500">
            Para modificar parámetros ve a Configuración y Calidad
          </span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Cargando módulos...</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No hay módulos activos para el filtro seleccionado.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-4">
            {filtered.map((m) => (
              <div
                key={m.id}
                className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/60 hover:bg-white hover:shadow-sm transition space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-900">
                    {m.empresa_clave} · {m.cultivo_nombre}
                  </span>
                  {m.orden_entrada_cosecha && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900">
                      Orden cosecha #{m.orden_entrada_cosecha}
                    </span>
                  )}
                </div>
                <div>
                  <div className="font-extrabold text-sm text-slate-900">{m.modulo_nombre}</div>
                  <div className="text-[11px] text-slate-500">
                    {m.variedad_nombre} · {m.contenedor_especificacion || m.sistema_cultivo}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px] pt-1 border-t border-slate-200/70">
                  <div>
                    Túneles: <strong>{m.tuneles ?? "—"}</strong>
                  </div>
                  <div>
                    Tarima: <strong>{m.cajas_por_tarima} {m.tipo_tarima}</strong>
                  </div>
                  <div>
                    Macetas: <strong>{(m.macetas_totales ?? 0).toLocaleString("es-MX")}</strong>
                  </div>
                  <div>
                    Plantas: <strong>{(m.plantas_totales ?? 0).toLocaleString("es-MX")}</strong>
                  </div>
                </div>
                <div className="text-[10px] text-slate-500 flex justify-between">
                  <span>
                    Merma:{" "}
                    {m.merma_recepcion_min_pct !== null && m.merma_recepcion_max_pct !== null
                      ? `${m.merma_recepcion_min_pct}% – ${m.merma_recepcion_max_pct}%`
                      : `Umbral ${m.merma_umbral_pct}%`}
                  </span>
                  <span>v{m.version_num}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
