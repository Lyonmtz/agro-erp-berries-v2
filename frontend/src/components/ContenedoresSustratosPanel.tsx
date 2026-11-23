import React, { useState } from "react";
import { Box, CheckCircle2, Layers, PlusCircle } from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";

export interface ContenedorItem {
  id: number;
  codigo: string;
  nombre: string;
  unidad_conteo: string;
  volumen_litros: number | null;
  dimensiones_cm: string | null;
  material_y_color: string | null;
  vida_util_ciclos: number | null;
  caracteristicas: string | null;
}

export interface SustratoItem {
  id: number;
  codigo: string;
  nombre: string;
  material_base: string;
  condicion_uso: string;
  granulometria_o_mezcla: string | null;
  ph_objetivo_min: number | null;
  ph_objetivo_max: number | null;
  ce_max_lavado_ms: number | null;
  retencion_humedad_pct: number | null;
  proveedor_referencia: string | null;
  caracteristicas: string | null;
}

export function ContenedoresSustratosPanel({
  session,
  contenedores,
  sustratos,
  onReload,
}: {
  session: AuthSession;
  contenedores: ContenedorItem[];
  sustratos: SustratoItem[];
  onReload: () => Promise<void>;
}) {
  // Nuevo contenedor
  const [cCod, setCCod] = useState("");
  const [cNom, setCNom] = useState("");
  const [cUni, setCUni] = useState("BOLSA");
  const [cVol, setCVol] = useState("10");
  const [cDim, setCDim] = useState("");
  const [cMat, setCMat] = useState("");
  const [cVida, setCVida] = useState("2");
  const [cCar, setCCar] = useState("");

  // Nuevo sustrato
  const [sCod, setSCod] = useState("");
  const [sNom, setSNom] = useState("");
  const [sMat, setSMat] = useState("FIBRA_COCO");
  const [sCond, setSCond] = useState("NUEVO");
  const [sGran, setSGran] = useState("70% polvo / 30% chip");
  const [sPhMin, setSPhMin] = useState("5.5");
  const [sPhMax, setSPhMax] = useState("6.2");
  const [sCe, setSCe] = useState("0.8");
  const [sRet, setSRet] = useState("68");
  const [sProv, setSProv] = useState("");
  const [sCar, setSCar] = useState("");

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const handleCreateContenedor = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      await apiRequest("/api/v1/config-maestra/contenedores", {
        method: "POST",
        token: session.access_token,
        body: {
          codigo: cCod.trim().toUpperCase(),
          nombre: cNom.trim(),
          unidad_conteo: cUni.trim().toUpperCase(),
          volumen_litros: cVol ? Number(cVol) : null,
          dimensiones_cm: cDim.trim() || null,
          material_y_color: cMat.trim() || null,
          vida_util_ciclos: Number(cVida) || 1,
          caracteristicas: cCar.trim() || null,
        },
      });
      setMsg(`Contenedor '${cNom}' agregado al catálogo.`);
      setCCod("");
      setCNom("");
      setCDim("");
      setCMat("");
      setCCar("");
      await onReload();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error creando contenedor.");
    }
  };

  const handleCreateSustrato = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      await apiRequest("/api/v1/config-maestra/sustratos", {
        method: "POST",
        token: session.access_token,
        body: {
          codigo: sCod.trim().toUpperCase(),
          nombre: sNom.trim(),
          material_base: sMat,
          condicion_uso: sCond,
          granulometria_o_mezcla: sGran.trim() || null,
          ph_objetivo_min: sPhMin ? Number(sPhMin) : null,
          ph_objetivo_max: sPhMax ? Number(sPhMax) : null,
          ce_max_lavado_ms: sCe ? Number(sCe) : null,
          retencion_humedad_pct: sRet ? Number(sRet) : null,
          proveedor_referencia: sProv.trim() || null,
          caracteristicas: sCar.trim() || null,
        },
      });
      setMsg(`Sustrato '${sNom}' agregado al catálogo.`);
      setSCod("");
      setSNom("");
      setSProv("");
      setSCar("");
      await onReload();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error creando sustrato.");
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
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">
          {err}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Catálogo Contenedores / Unidades (Maceta, Bolsa, Slab, Surco) */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-xs">
          <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Box className="w-4 h-4 text-emerald-700" />
            Contenedores y Unidades de Cultivo ({contenedores.length})
          </h4>
          <div className="space-y-1.5 max-h-56 overflow-y-auto">
            {contenedores.map((c) => (
              <div key={c.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-slate-900">{c.nombre}</strong>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 font-bold text-[10px]">
                    {c.unidad_conteo} {c.volumen_litros ? `· ${c.volumen_litros}L` : ""}
                  </span>
                </div>
                <div className="text-[11px] text-slate-600">
                  {c.dimensiones_cm || "Sin dim."} · {c.material_y_color || "Estándar"} · Vida útil:{" "}
                  {c.vida_util_ciclos ?? 1} ciclo(s)
                </div>
                {c.caracteristicas && <div className="text-[10px] text-slate-500">{c.caracteristicas}</div>}
              </div>
            ))}
          </div>

          <form onSubmit={handleCreateContenedor} className="pt-2 border-t space-y-2 text-xs">
            <div className="font-bold text-slate-700 flex items-center gap-1">
              <PlusCircle className="w-3.5 h-3.5 text-emerald-700" /> Agregar Contenedor / Unidad
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input value={cCod} onChange={(e) => setCCod(e.target.value.toUpperCase())} placeholder="Código (ej. BOLSA_12L)" required className="rounded-lg border px-2 py-1.5 font-mono" />
              <select value={cUni} onChange={(e) => setCUni(e.target.value)} className="rounded-lg border px-2 py-1.5 bg-white font-bold">
                <option value="MACETA">MACETA</option>
                <option value="SLAB">SLAB</option>
                <option value="BOLSA">BOLSA</option>
                <option value="SURCO">SURCO</option>
                <option value="CAMA">CAMA</option>
                <option value="CHAROLA">CHAROLA</option>
              </select>
              <input value={cNom} onChange={(e) => setCNom(e.target.value)} placeholder="Nombre (ej. Bolsa Bicapa 12L)" required className="col-span-2 rounded-lg border px-2 py-1.5" />
              <input type="number" step="0.5" value={cVol} onChange={(e) => setCVol(e.target.value)} placeholder="Litros" className="rounded-lg border px-2 py-1.5" />
              <input value={cDim} onChange={(e) => setCDim(e.target.value)} placeholder="Dimensiones (cm)" className="rounded-lg border px-2 py-1.5" />
              <input value={cMat} onChange={(e) => setCMat(e.target.value)} placeholder="Material y color" className="rounded-lg border px-2 py-1.5" />
              <input type="number" min={1} value={cVida} onChange={(e) => setCVida(e.target.value)} placeholder="Vida útil (ciclos)" className="rounded-lg border px-2 py-1.5" />
              <input value={cCar} onChange={(e) => setCCar(e.target.value)} placeholder="Características / drenaje..." className="col-span-2 rounded-lg border px-2 py-1.5" />
            </div>
            <button type="submit" className="w-full py-1.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-bold">
              Guardar Contenedor
            </button>
          </form>
        </div>

        {/* Catálogo Sustratos (Fibra de Coco Nueva/Usada, Perlita, Peat Moss, etc.) */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-xs">
          <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Layers className="w-4 h-4 text-amber-700" />
            Catálogo de Sustratos y Materiales ({sustratos.length})
          </h4>
          <div className="space-y-1.5 max-h-56 overflow-y-auto">
            {sustratos.map((s) => (
              <div key={s.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-slate-900">{s.nombre}</strong>
                  <span
                    className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                      s.condicion_uso === "NUEVO"
                        ? "bg-emerald-100 text-emerald-900"
                        : "bg-amber-100 text-amber-900"
                    }`}
                  >
                    {s.condicion_uso}
                  </span>
                </div>
                <div className="text-[11px] text-slate-600">
                  {s.material_base} · {s.granulometria_o_mezcla || "Estándar"} · pH {s.ph_objetivo_min ?? "—"}–
                  {s.ph_objetivo_max ?? "—"} · CE lav. ≤ {s.ce_max_lavado_ms ?? "—"} mS
                </div>
                {s.caracteristicas && <div className="text-[10px] text-slate-500">{s.caracteristicas}</div>}
              </div>
            ))}
          </div>

          <form onSubmit={handleCreateSustrato} className="pt-2 border-t space-y-2 text-xs">
            <div className="font-bold text-slate-700 flex items-center gap-1">
              <PlusCircle className="w-3.5 h-3.5 text-amber-700" /> Agregar Sustrato / Material
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input value={sCod} onChange={(e) => setSCod(e.target.value.toUpperCase())} placeholder="Código (ej. COCO_USADA_C3)" required className="rounded-lg border px-2 py-1.5 font-mono" />
              <select value={sCond} onChange={(e) => setSCond(e.target.value)} className="rounded-lg border px-2 py-1.5 bg-white font-bold">
                <option value="NUEVO">NUEVO</option>
                <option value="USADO_1_CICLO">USADO (1 ciclo)</option>
                <option value="USADO_2_CICLOS">USADO (2+ ciclos)</option>
                <option value="REACONDICIONADO">REACONDICIONADO</option>
                <option value="NO_APLICA">NO APLICA</option>
              </select>
              <input value={sNom} onChange={(e) => setSNom(e.target.value)} placeholder="Nombre (ej. Fibra de Coco Usada Lavada)" required className="col-span-2 rounded-lg border px-2 py-1.5" />
              <select value={sMat} onChange={(e) => setSMat(e.target.value)} className="rounded-lg border px-2 py-1.5 bg-white">
                <option value="FIBRA_COCO">FIBRA_COCO</option>
                <option value="PERLITA">PERLITA</option>
                <option value="PEAT_MOSS">PEAT_MOSS</option>
                <option value="TEZONTLE">TEZONTLE</option>
                <option value="LANA_ROCA">LANA_ROCA</option>
                <option value="MEZCLA_COMPUESTA">MEZCLA_COMPUESTA</option>
                <option value="SUELO_DIRECTO">SUELO_DIRECTO</option>
                <option value="OTRO">OTRO</option>
              </select>
              <input value={sGran} onChange={(e) => setSGran(e.target.value)} placeholder="Granulometría / mezcla" className="rounded-lg border px-2 py-1.5" />
              <input type="number" step="0.1" value={sPhMin} onChange={(e) => setSPhMin(e.target.value)} placeholder="pH min" className="rounded-lg border px-2 py-1.5" />
              <input type="number" step="0.1" value={sPhMax} onChange={(e) => setSPhMax(e.target.value)} placeholder="pH max" className="rounded-lg border px-2 py-1.5" />
              <input type="number" step="0.1" value={sCe} onChange={(e) => setSCe(e.target.value)} placeholder="CE lavado máx (mS)" className="rounded-lg border px-2 py-1.5" />
              <input type="number" step="1" value={sRet} onChange={(e) => setSRet(e.target.value)} placeholder="Retención humedad %" className="rounded-lg border px-2 py-1.5" />
              <input value={sProv} onChange={(e) => setSProv(e.target.value)} placeholder="Proveedor referencia" className="rounded-lg border px-2 py-1.5" />
              <input value={sCar} onChange={(e) => setSCar(e.target.value)} placeholder="Características / lavado..." className="rounded-lg border px-2 py-1.5" />
            </div>
            <button type="submit" className="w-full py-1.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-bold">
              Guardar Sustrato
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
