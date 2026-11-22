import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Download,
  RefreshCw,
  Share2,
  X,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";

export interface ExecutiveAlertItem {
  severidad: "CRITICA" | "ALTA" | "MEDIA" | "INFO";
  categoria: string;
  departamento_destino: "direccion" | "produccion" | "cosecha" | "rh" | "config";
  titulo: string;
  detalle: string;
  fecha: string;
}

interface ExecutiveAlertsResponse {
  fecha_corte: string;
  total_criticas: number;
  total_altas: number;
  total_alertas: number;
  alertas: ExecutiveAlertItem[];
  resumen_whatsapp_texto: string;
}

interface Props {
  session: AuthSession;
  online: boolean;
  onNavigateDept: (dept: "direccion" | "produccion" | "cosecha" | "rh" | "config") => void;
}

export function ExecutiveAlertsBell({ session, online, onNavigateDept }: Props) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<ExecutiveAlertsResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchAlerts = useCallback(async () => {
    if (!online) return;
    setLoading(true);
    try {
      const res = await apiRequest<ExecutiveAlertsResponse>("/api/v1/ejecutivo/alertas", {
        token: session.access_token,
      });
      setData(res);
    } catch {
      // Silencioso en modo offline
    } finally {
      setLoading(false);
    }
  }, [online, session.access_token]);

  useEffect(() => {
    void fetchAlerts();
  }, [fetchAlerts]);

  const handleDownloadPdf = async () => {
    try {
      const resp = await fetch("/api/v1/ejecutivo/reporte-diario-pdf", {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!resp.ok) return;
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Reporte_Ejecutivo_NFA_BIO_${data?.fecha_corte ?? "hoy"}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  };

  const handleShareWhatsapp = () => {
    const text = data?.resumen_whatsapp_texto ?? "Resumen Ejecutivo NFA & BIO";
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  };

  const total = data?.total_alertas ?? 0;
  const hasCritical = (data?.total_criticas ?? 0) > 0;

  return (
    <div className="relative">
      <button
        onClick={() => {
          setOpen((v) => !v);
          if (!open) void fetchAlerts();
        }}
        className="relative p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition"
        title="Centro de Alertas y Reporte Diario de Dirección"
        aria-label="Alertas ejecutivas"
      >
        <Bell className="w-4 h-4" />
        {total > 0 && (
          <span
            className={`absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-black text-white flex items-center justify-center shadow ${
              hasCritical ? "bg-rose-600" : "bg-amber-500"
            }`}
          >
            {total}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="fixed sm:absolute right-2 sm:right-0 top-14 sm:top-11 w-[calc(100vw-1rem)] sm:w-96 max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 z-50 overflow-hidden">
            <div className="px-4 py-3 bg-emerald-950 text-white flex items-center justify-between">
              <div>
                <div className="text-xs font-extrabold flex items-center gap-1.5">
                  <Bell className="w-4 h-4 text-amber-400" />
                  Centro de Alertas y Dirección
                </div>
                <div className="text-[10px] text-emerald-200">
                  Críticas: {data?.total_criticas ?? 0} · Altas: {data?.total_altas ?? 0} · Total:{" "}
                  {total}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => void fetchAlerts()}
                  className="p-1.5 rounded-lg hover:bg-emerald-900"
                  title="Actualizar"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                </button>
                <button
                  onClick={() => setOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-emerald-900"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Acciones rápidas para Dirección en celular */}
            <div className="p-3 bg-slate-50 border-b border-slate-200 flex gap-2">
              <button
                onClick={() => void handleDownloadPdf()}
                className="flex-1 py-2 px-2.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-bold flex items-center justify-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Reporte Diario PDF
              </button>
              <button
                onClick={handleShareWhatsapp}
                className="flex-1 py-2 px-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold flex items-center justify-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5" />
                Enviar WhatsApp
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
              {!data || data.alertas.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 space-y-1">
                  <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto" />
                  <div className="font-bold text-slate-800">Sin alertas críticas activas</div>
                  <div>Todos los indicadores operativos están en rango.</div>
                </div>
              ) : (
                data.alertas.map((a, idx) => (
                  <button
                    key={idx}
                    onClick={() => {
                      onNavigateDept(a.departamento_destino);
                      setOpen(false);
                    }}
                    className="w-full text-left p-3 hover:bg-slate-50 transition flex items-start gap-2.5"
                  >
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        a.severidad === "CRITICA"
                          ? "text-rose-600"
                          : a.severidad === "ALTA"
                          ? "text-amber-600"
                          : "text-sky-600"
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-extrabold text-slate-900 truncate">
                          {a.titulo}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-black shrink-0 ${
                            a.severidad === "CRITICA"
                              ? "bg-rose-100 text-rose-800"
                              : a.severidad === "ALTA"
                              ? "bg-amber-100 text-amber-900"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {a.severidad}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 mt-0.5">{a.detalle}</p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
