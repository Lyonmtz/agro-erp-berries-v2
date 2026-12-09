import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Command, Search, X } from "lucide-react";

export type DeptKey = "direccion" | "produccion" | "cosecha" | "rh" | "config";

export interface QuickNavTarget {
  id: string;
  title: string;
  category: string;
  dept: DeptKey;
  subTab?: string;
  keywords: string;
  description: string;
}

export const QUICK_NAV_ITEMS: QuickNavTarget[] = [
  {
    id: "tablet-campo",
    title: "Captura de Cosecha en Tablet (3 Cultivos)",
    category: "Cosecha y Empaque",
    dept: "cosecha",
    subTab: "campo",
    keywords: "tablet campo cosecha frambuesa fresa arandano cubetas cajas nip offline",
    description: "Captura táctil por lote, persona y firma NIP (Frambuesa, Fresa 1lb/2lb, Arándano cubetas).",
  },
  {
    id: "pesaje-clams",
    title: "Pesaje de Empaque y Clams (2.140 kg)",
    category: "Cosecha y Empaque",
    dept: "cosecha",
    subTab: "pesaje_clams",
    keywords: "empaque pesaje clams 2.140 peso caja",
    description: "Control de peso neto sin tara y conciliación campo vs empaque.",
  },
  {
    id: "embarques-tarimas",
    title: "Embarques, Tarimas y Etiqueta 2 Líneas",
    category: "Cosecha y Empaque",
    dept: "cosecha",
    subTab: "embarques",
    keywords: "embarques tarimas cooler etiqueta dias folio packing list",
    description: "Armado de tarimas, validación ≤ 3 días folio y manifiesto de embarque.",
  },
  {
    id: "prenomina-semanal",
    title: "Prenómina Semanal y Recibos PDF",
    category: "Dirección y Finanzas",
    dept: "direccion",
    subTab: "oficina",
    keywords: "prenomina nomina semanal recibos pdf destajo imss especial merqry pago",
    description: "Autorizar capturas, calcular IMSS vs Especial y descargar Recibos PDF.",
  },
  {
    id: "resumen-direccion",
    title: "Resumen Ejecutivo y Simulador de Liquidación",
    category: "Dirección y Finanzas",
    dept: "direccion",
    subTab: "resumen",
    keywords: "direccion finanzas resumen kpi simulador liquidacion contratos",
    description: "KPIs NFA/BIO, contratos comerciales y simulador semanal.",
  },
  {
    id: "costos-17",
    title: "Costos 17 Capítulos y Utilidad",
    category: "Dirección y Finanzas",
    dept: "direccion",
    subTab: "costos_17",
    keywords: "costos capitulos utilidad rentabilidad presupuesto",
    description: "Análisis de costos por capítulo y margen operativo por cultivo.",
  },
  {
    id: "liquidaciones",
    title: "Liquidaciones Reales y Adeudo Diferido",
    category: "Dirección y Finanzas",
    dept: "direccion",
    subTab: "liquidaciones",
    keywords: "liquidaciones hortifrut mastronardi adeudo ventas",
    description: "Cruce de liquidaciones comerciales y control de adeudos aislados.",
  },
  {
    id: "ranking-2026",
    title: "Ranking Cosechadores 2026 (Score y Domingos)",
    category: "Recursos Humanos",
    dept: "rh",
    subTab: "ranking2026",
    keywords: "ranking cosechadores 2026 domingos llamadas reclutar prospectos score abandono",
    description: "Ex-cosechadores priorizados 0–100, domingos trabajados y completado rápido.",
  },
  {
    id: "vacaciones-saldos",
    title: "Vacaciones IMSS vs Especial (Efectivo)",
    category: "Recursos Humanos",
    dept: "rh",
    subTab: "vacaciones",
    keywords: "vacaciones saldos imss especial efectivo transiciones goce",
    description: "Saldos separados por circuito y registro de días gozados.",
  },
  {
    id: "rh-reclutamiento",
    title: "Reclutamiento QR, Pruebas P1–A3 y Expedientes",
    category: "Recursos Humanos",
    dept: "rh",
    subTab: "pipeline",
    keywords: "reclutamiento qr landing solicitudes expedientes documentos cifrado contratar",
    description: "Pipeline de candidatos, baterías P1–A3 y contratos DOCX/PDF.",
  },
  {
    id: "rh-personal",
    title: "Plantilla Activa (130 Reales) y Tabulador",
    category: "Recursos Humanos",
    dept: "rh",
    subTab: "personal",
    keywords: "personal plantilla activos empleados imss efectivo expediente",
    description: "Directorio de trabajadores activos, expedientes y ciclo de vida.",
  },
  {
    id: "prod-curvas",
    title: "Curvas de Cosecha 2026–2027 y Simulador MO",
    category: "Producción e Invernaderos",
    dept: "produccion",
    subTab: "curvas_mo",
    keywords: "curvas proyeccion real sincronizar mano obra simulador frambuesa fresa arandano",
    description: "Proyectado vs Real de los 3 cultivos y cálculo de cosechadores requeridos.",
  },
  {
    id: "prod-culturales",
    title: "Labores Culturales (Grower → Jefatura → Campo)",
    category: "Producción e Invernaderos",
    dept: "produccion",
    subTab: "culturales_pro",
    keywords: "culturales grower ydania parejas deshoje poda tutoreo avance",
    description: "Encargos del Grower, programación en parejas y tablero de avance.",
  },
  {
    id: "prod-ferti",
    title: "Fertirrigación Priva (pH / CE) y Sanidad PHI",
    category: "Producción e Invernaderos",
    dept: "produccion",
    subTab: "fertirrigacion",
    keywords: "fertirrigacion priva ph ce drenaje plagas sanidad phi bloqueo",
    description: "Lecturas de riego, alertas de pH/CE y bloqueos fitosanitarios PHI.",
  },
  {
    id: "cfg-usuarios",
    title: "Usuarios, Roles RBAC y Eliminar Accesos",
    category: "Configuración y Calidad",
    dept: "config",
    subTab: "seguridad",
    keywords: "usuarios roles permisos rbac eliminar crear acceso password",
    description: "Alta, activación, eliminación segura y matriz de permisos por rol.",
  },
  {
    id: "cfg-modulos",
    title: "Módulos, Invernaderos y Densidades",
    category: "Configuración y Calidad",
    dept: "config",
    subTab: "modulos",
    keywords: "modulos lotes invernaderos macetas sustratos plantas densidad",
    description: "Configuración técnica de los 19 módulos, sustratos y contenedores.",
  },
  {
    id: "cfg-tarifas",
    title: "Parámetros, Presentaciones, Costos y MerQry",
    category: "Configuración y Calidad",
    dept: "config",
    subTab: "costos_merqry",
    keywords: "parametros tarifas destajo presentaciones costos merqry solo lectura",
    description: "Tarifas de destajo, presentaciones de empaque y estado de MerQry.",
  },
  {
    id: "cfg-almacen",
    title: "Almacén, Mantenimiento y Transporte 3.5t",
    category: "Configuración y Calidad",
    dept: "config",
    subTab: "soporte",
    keywords: "almacen stock mantenimiento ordenes loto previaje transporte 3.5",
    description: "Control de insumos, órdenes de trabajo y checklist de unidades.",
  },
  {
    id: "cfg-calidad",
    title: "Calidad PrimusGFS y Bitácora de Auditoría",
    category: "Configuración y Calidad",
    dept: "config",
    subTab: "calidad",
    keywords: "calidad primusgfs inocuidad auditoria bitacora",
    description: "Checklist de inocuidad PrimusGFS y registro inmutable de cambios.",
  },
];

interface Props {
  open: boolean;
  onClose: () => void;
  onSelect: (item: QuickNavTarget) => void;
}

export const QuickNavModal: React.FC<Props> = ({ open, onClose, onSelect }) => {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return QUICK_NAV_ITEMS;
    return QUICK_NAV_ITEMS.filter(
      (i) =>
        i.title.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q) ||
        i.keywords.toLowerCase().includes(q) ||
        i.description.toLowerCase().includes(q)
    );
  }, [query]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-16 px-4">
      <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs" onClick={onClose} />
      <div className="relative w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden z-10">
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200 bg-slate-50/80">
          <Search className="w-4 h-4 text-emerald-700 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "Enter" && filtered.length > 0) {
                onSelect(filtered[0]);
                onClose();
              }
            }}
            placeholder="Escribe lo que buscas (ej. tablet, fresa, ranking, vacaciones, prenómina, usuarios)..."
            className="flex-1 bg-transparent text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-0 border-0"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
            aria-label="Cerrar buscador"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelect(item);
                onClose();
              }}
              className="w-full px-4 py-3 text-left hover:bg-emerald-50/80 flex items-center justify-between gap-3 transition group"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-extrabold text-slate-900 group-hover:text-emerald-950">
                    {item.title}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">
                    {item.category}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 truncate mt-0.5">{item.description}</p>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-emerald-700 shrink-0 transition" />
            </button>
          ))}
          {filtered.length === 0 && (
            <div className="py-10 text-center text-xs text-slate-400">
              No encontramos pantallas para &ldquo;{query}&rdquo;. Prueba con &ldquo;tablet&rdquo;, &ldquo;ranking&rdquo; o &ldquo;usuarios&rdquo;.
            </div>
          )}
        </div>

        <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[10px] text-slate-500">
          <span className="inline-flex items-center gap-1 font-semibold">
            <Command className="w-3 h-3" /> Atajo rápido: Ctrl + K desde cualquier pantalla
          </span>
          <span>Enter para abrir el primer resultado · Esc para cerrar</span>
        </div>
      </div>
    </div>
  );
};
