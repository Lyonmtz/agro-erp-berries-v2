import React from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { validarCurpVisual } from "../../utils/curpValidator";

export function CurpVisualGuide({ value }: { value: string }) {
  const v = validarCurpVisual(value);
  if (v.longitud === 0) {
    return (
      <div className="text-[10px] text-slate-500 mt-1">
        0 / 18 caracteres · Estructura: <strong>4 letras</strong> + <strong>AAMMDD</strong> +{" "}
        <strong>H/M</strong> + <strong>Estado</strong> + <strong>3 consonantes</strong> +{" "}
        <strong>2 homoclave</strong>
      </div>
    );
  }
  return (
    <div className="mt-1.5 space-y-1.5">
      <div className="flex flex-wrap items-center gap-1">
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-black font-mono ${
            v.valido
              ? "bg-emerald-100 text-emerald-900 border border-emerald-300"
              : "bg-amber-100 text-amber-900 border border-amber-300"
          }`}
        >
          {v.longitud} / 18 {v.valido ? "✓ VÁLIDA" : `(faltan ${v.faltan})`}
        </span>
        {v.bloques.map((b) => (
          <span
            key={b.label}
            className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
              b.estado === "ok"
                ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                : b.estado === "error"
                ? "bg-rose-50 border-rose-400 text-rose-900"
                : "bg-slate-50 border-slate-200 text-slate-500"
            }`}
          >
            {b.label}: <span className="font-mono">{b.valor || b.esperado}</span>
          </span>
        ))}
      </div>
      {v.valido ? (
        <div className="text-[11px] font-bold text-emerald-800 inline-flex items-center gap-1">
          <CheckCircle2 className="w-3.5 h-3.5" /> Estructura oficial RENAPO correcta.
        </div>
      ) : (
        <div className="text-[11px] font-semibold text-rose-800 flex items-start gap-1">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{v.errores[0]}</span>
        </div>
      )}
    </div>
  );
}
