import React from "react";

interface BrandMarkProps {
  empresa?: "AMBAS" | "NFA" | "BIO";
  variant?: "sidebar" | "login" | "landing";
}

/**
 * Identidad visual oficial de Natural Fruits of America (NFA) y Bio-Orgánicos (BIO),
 * adaptándose al filtro activo de empresa.
 */
export const BrandMark: React.FC<BrandMarkProps> = ({
  empresa = "AMBAS",
  variant = "sidebar",
}) => {
  if (variant === "login") {
    return (
      <div className="flex items-center justify-center gap-3.5 bg-white rounded-2xl px-4 py-3 shadow-md border border-emerald-100">
        <img
          src="/brand/logo-nfa.png"
          alt="Natural Fruits of America"
          className="h-11 w-auto max-w-[120px] object-contain"
        />
        <div className="h-8 w-px bg-slate-200 shrink-0" />
        <img
          src="/brand/logo-bio.png"
          alt="Bio-Orgánicos Saludables"
          className="h-9 w-auto max-w-[175px] object-contain"
        />
      </div>
    );
  }

  if (variant === "landing") {
    return (
      <div className="flex items-center gap-2.5">
        <div className="bg-white rounded-xl px-3 py-1.5 shadow-sm flex items-center gap-2.5 border border-white/40">
          <img
            src="/brand/logo-nfa.png"
            alt="Natural Fruits of America"
            className="h-8 w-auto max-w-[95px] object-contain"
          />
          <span className="h-5 w-px bg-slate-200 shrink-0" />
          <img
            src="/brand/logo-bio.png"
            alt="Bio-Orgánicos Saludables"
            className="h-6 w-auto max-w-[135px] object-contain"
          />
        </div>
      </div>
    );
  }

  // variant === "sidebar"
  return (
    <div className="bg-white rounded-xl px-2.5 py-2 shadow-sm border border-emerald-800/30 flex items-center justify-center gap-2 overflow-hidden">
      {(empresa === "AMBAS" || empresa === "NFA") && (
        <img
          src="/brand/logo-nfa.png"
          alt="Natural Fruits"
          className={
            empresa === "NFA"
              ? "h-10 w-auto max-w-[140px] object-contain"
              : "h-7 w-auto max-w-[78px] object-contain"
          }
        />
      )}
      {empresa === "AMBAS" && <span className="h-6 w-px bg-slate-200 shrink-0" />}
      {(empresa === "AMBAS" || empresa === "BIO") && (
        <img
          src="/brand/logo-bio.png"
          alt="Bio-Orgánicos Saludables"
          className={
            empresa === "BIO"
              ? "h-8 w-auto max-w-[180px] object-contain"
              : "h-5 w-auto max-w-[112px] object-contain"
          }
        />
      )}
    </div>
  );
};
