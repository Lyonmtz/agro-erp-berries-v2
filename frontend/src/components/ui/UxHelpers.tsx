import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Info,
  X,
} from "lucide-react";

interface SectionGuideProps {
  title: string;
  purpose: string;
  steps: string[];
  tip?: string;
  defaultOpen?: boolean;
}

/**
 * Tarjeta plegable de orientación rápida para operadores.
 * Explica en lenguaje sencillo qué hace la pantalla y en qué orden capturar.
 */
export const SectionGuide: React.FC<SectionGuideProps> = ({
  title,
  purpose,
  steps,
  tip,
  defaultOpen = false,
}) => {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="bg-gradient-to-r from-emerald-50/90 via-white to-sky-50/70 border border-emerald-200/80 rounded-2xl px-4 py-2.5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-6 h-6 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
            <HelpCircle className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <span className="text-xs font-extrabold text-emerald-950">{title}</span>
            <span className="text-xs text-slate-600 hidden sm:inline"> — {purpose}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-[11px] font-bold text-emerald-900 hover:bg-emerald-50 shrink-0"
        >
          {open ? "Ocultar guía" : "¿Cómo usar?"}
          {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {open && (
        <div className="mt-2.5 pt-2.5 border-t border-emerald-200/70 space-y-2 text-xs text-slate-700">
          <p className="sm:hidden text-slate-600">{purpose}</p>
          <ol className="grid grid-cols-1 md:grid-cols-3 gap-2">
            {steps.map((s, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2 bg-white/90 rounded-xl p-2.5 border border-slate-200/80"
              >
                <span className="w-5 h-5 rounded-full bg-emerald-800 text-white text-[10px] font-black flex items-center justify-center shrink-0 mt-0.5">
                  {idx + 1}
                </span>
                <span className="leading-snug">{s}</span>
              </li>
            ))}
          </ol>
          {tip && (
            <div className="flex items-start gap-1.5 text-[11px] text-sky-900 bg-sky-50 border border-sky-200 rounded-xl px-3 py-1.5">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-sky-700" />
              <span>
                <strong>Tip operativo:</strong> {tip}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface FormFieldProps {
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}

/**
 * Contenedor estándar de campo de formulario con etiqueta legible y texto de ayuda.
 */
export const FormField: React.FC<FormFieldProps> = ({
  label,
  required,
  hint,
  children,
  className = "",
}) => (
  <div className={`space-y-1 ${className}`}>
    <label className="block text-[11px] font-bold text-slate-700">
      {label}
      {required && <span className="text-rose-600 ml-0.5">*</span>}
    </label>
    {children}
    {hint && <p className="text-[10px] text-slate-500 leading-tight">{hint}</p>}
  </div>
);

interface StatusBannerProps {
  kind: "ok" | "warn" | "err" | "info";
  message: string;
  onDismiss?: () => void;
}

export const StatusBanner: React.FC<StatusBannerProps> = ({ kind, message, onDismiss }) => {
  const styles =
    kind === "ok"
      ? "bg-emerald-50 border-emerald-300 text-emerald-950"
      : kind === "warn"
      ? "bg-amber-50 border-amber-300 text-amber-950"
      : kind === "err"
      ? "bg-rose-50 border-rose-300 text-rose-950"
      : "bg-sky-50 border-sky-300 text-sky-950";

  const Icon =
    kind === "ok"
      ? CheckCircle2
      : kind === "info"
      ? Info
      : AlertTriangle;

  return (
    <div className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${styles}`}>
      <div className="flex items-center gap-2 min-w-0">
        <Icon className="w-4 h-4 shrink-0" />
        <span className="break-words">{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="p-1 rounded-lg hover:bg-black/5 shrink-0"
          aria-label="Cerrar aviso"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};
