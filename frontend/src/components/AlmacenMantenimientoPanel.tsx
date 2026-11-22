import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Package, Truck, Wrench } from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";

interface InsumoRow {
  id: string;
  codigo_insumo: string;
  empresa_clave: string;
  nombre: string;
  categoria: string;
  unidad_medida: string;
  stock_actual: number;
  stock_minimo: number;
  alerta_stock_bajo: boolean;
  lote_proveedor: string | null;
  fecha_caducidad: string | null;
}

interface OrdenTrabajoRow {
  id: string;
  folio_ot: string;
  empresa_clave: string;
  area_equipo: string;
  modulo_o_ubicacion: string;
  prioridad: string;
  descripcion_falla: string;
  loto_aplicado: boolean;
  estatus: string;
}

interface PreviajeRow {
  id: string;
  fecha_viaje: string;
  placas_unidad: string;
  chofer_nombre: string;
  destino: string;
  apto_para_salir: boolean;
}

export function AlmacenMantenimientoPanel({ session }: { session: AuthSession }) {
  const [insumos, setInsumos] = useState<InsumoRow[]>([]);
  const [ots, setOts] = useState<OrdenTrabajoRow[]>([]);
  const [previajes, setPreviajes] = useState<PreviajeRow[]>([]);

  // Form OT rápida
  const [otArea, setOtArea] = useState("BOMBAS_RIEGO");
  const [otUbic, setOtUbic] = useState("Caseta Priva M1.1");
  const [otDesc, setOtDesc] = useState("");
  const [otLoto, setOtLoto] = useState(true);

  // Form Pre-Viaje 3.5t
  const [pvPlacas, setPvPlacas] = useState("HGO-350-A");
  const [pvChofer, setPvChofer] = useState("Operador Unidad 3.5t");
  const [pvKm, setPvKm] = useState("85000");
  const [pvLic, setPvLic] = useState(true);
  const [pvMec, setPvMec] = useState(true);
  const [pvInoc, setPvInoc] = useState(true);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [iRes, oRes, pRes] = await Promise.all([
        apiRequest<{ items: InsumoRow[] }>("/api/v1/operacion-soporte/almacen/insumos", {
          token: session.access_token,
        }),
        apiRequest<{ items: OrdenTrabajoRow[] }>("/api/v1/operacion-soporte/mantenimiento/ordenes-trabajo", {
          token: session.access_token,
        }),
        apiRequest<{ items: PreviajeRow[] }>("/api/v1/operacion-soporte/transporte/previaje", {
          token: session.access_token,
        }),
      ]);
      setInsumos(iRes.items ?? []);
      setOts(oRes.items ?? []);
      setPreviajes(pRes.items ?? []);
    } catch {
      // Silencioso offline
    }
  }, [session.access_token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleQuickSalida = async (ins: InsumoRow) => {
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<{ stock_nuevo: number; alerta_stock_bajo: boolean }>(
        "/api/v1/operacion-soporte/almacen/movimientos",
        {
          method: "POST",
          token: session.access_token,
          body: {
            insumo_id: ins.id,
            tipo_movimiento: "SALIDA_CAMPO",
            cantidad: 5,
            modulo_destino: "NFA-M1.1",
          },
        }
      );
      setMsg(
        `Salida registrada en ${ins.nombre}. Stock restante: ${res.stock_nuevo} ${ins.unidad_medida}${res.alerta_stock_bajo ? " (ALERTA STOCK BAJO)" : ""}.`
      );
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error registrando salida.");
    }
  };

  const handleCrearOt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otDesc.trim().length < 5) return;
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<{ folio_ot: string }>(
        "/api/v1/operacion-soporte/mantenimiento/ordenes-trabajo",
        {
          method: "POST",
          token: session.access_token,
          body: {
            empresa_clave: "NFA",
            area_equipo: otArea,
            modulo_o_ubicacion: otUbic,
            tipo_mantenimiento: "CORRECTIVO",
            prioridad: "ALTA",
            descripcion_falla: otDesc.trim(),
            loto_aplicado: otLoto,
            epp_verificado: true,
          },
        }
      );
      setMsg(`Orden de trabajo ${res.folio_ot} creada.`);
      setOtDesc("");
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error creando OT.");
    }
  };

  const handleCrearPreviaje = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<{ apto_para_salir: boolean; placas_unidad: string }>(
        "/api/v1/operacion-soporte/transporte/previaje",
        {
          method: "POST",
          token: session.access_token,
          body: {
            empresa_clave: "BIO",
            placas_unidad: pvPlacas,
            chofer_nombre: pvChofer,
            licencia_vigente: pvLic,
            luces_frenos_llantas_ok: pvMec,
            limpieza_inocuidad_ok: pvInoc,
            kilometraje_salida: Number(pvKm),
          },
        }
      );
      setMsg(
        `Pre-viaje ${res.placas_unidad}: ${res.apto_para_salir ? "APTO PARA SALIR A COOLER" : "BLOQUEADO — NO APTO"}.`
      );
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error registrando pre-viaje.");
    }
  };

  return (
    <div className="space-y-5">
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

      {/* Almacén Agrícola */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3 bg-slate-50 border-b text-xs font-extrabold text-slate-800 flex items-center gap-2">
          <Package className="w-4 h-4 text-emerald-700" />
          Almacén Agrícola (Agroquímicos, Fertilizantes y Refacciones)
        </div>
        <div className="divide-y divide-slate-100">
          {insumos.map((i) => (
            <div key={i.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <div className="font-bold text-slate-900">
                  {i.nombre}{" "}
                  <span className="text-[10px] font-mono text-slate-500">({i.codigo_insumo})</span>
                </div>
                <div className="text-[11px] text-slate-500">
                  {i.empresa_clave} · {i.categoria} · Lote: {i.lote_proveedor || "—"} · Cad:{" "}
                  {i.fecha_caducidad || "N/A"}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold ${
                  i.alerta_stock_bajo ? "bg-rose-100 text-rose-800" : "bg-emerald-100 text-emerald-900"
                }`}>
                  {i.stock_actual} {i.unidad_medida} (mín {i.stock_minimo})
                </span>
                <button
                  onClick={() => void handleQuickSalida(i)}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 text-white text-[11px] font-bold"
                >
                  -5 Salida
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Órdenes de Trabajo LOTO + Bitácora Pre-Viaje 3.5t */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
          <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
            <Wrench className="w-4 h-4 text-amber-600" />
            Órdenes de Trabajo de Mantenimiento (LOTO / EPP)
          </h4>
          <form onSubmit={handleCrearOt} className="space-y-2 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <select value={otArea} onChange={(e) => setOtArea(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5 bg-white">
                <option value="BOMBAS_RIEGO">Bombas / Riego</option>
                <option value="INVERNADERO">Invernadero</option>
                <option value="CUARTO_FRIO">Cuarto Frío</option>
                <option value="ELECTRICO_PRIVA">Eléctrico / Priva</option>
                <option value="UNIDAD_TRANSPORTE">Unidad 3.5 ton</option>
              </select>
              <input value={otUbic} onChange={(e) => setOtUbic(e.target.value)} placeholder="Ubicación" className="rounded-lg border border-slate-300 px-2 py-1.5" />
            </div>
            <input required minLength={5} value={otDesc} onChange={(e) => setOtDesc(e.target.value)} placeholder="Descripción de falla o preventivo..." className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5" />
            <div className="flex justify-between items-center">
              <label className="inline-flex items-center gap-1.5 font-bold text-slate-700">
                <input type="checkbox" checked={otLoto} onChange={(e) => setOtLoto(e.target.checked)} />
                LOTO aplicado
              </label>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-emerald-800 text-white font-bold">
                Crear OT
              </button>
            </div>
          </form>
          <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto text-[11px]">
            {ots.map((o) => (
              <div key={o.id} className="py-1.5 flex justify-between gap-2">
                <span>
                  <strong>{o.folio_ot}</strong> ({o.area_equipo}) — {o.descripcion_falla}
                </span>
                <span className="font-bold text-emerald-700">{o.estatus}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
          <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
            <Truck className="w-4 h-4 text-emerald-700" />
            Bitácora Pre-Viaje Unidades 3.5 ton (Cooler Irapuato)
          </h4>
          <form onSubmit={handleCrearPreviaje} className="space-y-2 text-xs">
            <div className="grid grid-cols-3 gap-2">
              <input value={pvPlacas} onChange={(e) => setPvPlacas(e.target.value)} placeholder="Placas" className="rounded-lg border border-slate-300 px-2 py-1.5 uppercase" />
              <input value={pvChofer} onChange={(e) => setPvChofer(e.target.value)} placeholder="Chofer" className="rounded-lg border border-slate-300 px-2 py-1.5" />
              <input type="number" value={pvKm} onChange={(e) => setPvKm(e.target.value)} placeholder="Km" className="rounded-lg border border-slate-300 px-2 py-1.5" />
            </div>
            <div className="flex flex-wrap gap-3 text-[11px] font-semibold">
              <label className="inline-flex items-center gap-1"><input type="checkbox" checked={pvLic} onChange={(e) => setPvLic(e.target.checked)} /> Licencia vigente</label>
              <label className="inline-flex items-center gap-1"><input type="checkbox" checked={pvMec} onChange={(e) => setPvMec(e.target.checked)} /> Frenos/Luces OK</label>
              <label className="inline-flex items-center gap-1"><input type="checkbox" checked={pvInoc} onChange={(e) => setPvInoc(e.target.checked)} /> Limpieza Inocuidad OK</label>
            </div>
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-bold">
              Validar y Registrar Pre-Viaje
            </button>
          </form>
          <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto text-[11px]">
            {previajes.map((p) => (
              <div key={p.id} className="py-1.5 flex justify-between gap-2">
                <span>
                  <strong>{p.placas_unidad}</strong> ({p.chofer_nombre}) · {p.fecha_viaje}
                </span>
                <span className={`font-extrabold flex items-center gap-0.5 ${p.apto_para_salir ? "text-emerald-700" : "text-rose-700"}`}>
                  {!p.apto_para_salir && <AlertTriangle className="w-3 h-3" />}
                  {p.apto_para_salir ? "APTO" : "NO APTO"}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
