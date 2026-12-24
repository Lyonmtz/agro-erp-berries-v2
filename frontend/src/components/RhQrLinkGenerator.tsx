import React, { useMemo, useState } from "react";
import { Check, Copy, ExternalLink, MessageCircle, Printer, QrCode } from "lucide-react";

const PRESET_CANALES = [
  { code: "LONA_ACTOPAN", label: "Lona Actopan" },
  { code: "FACEBOOK_ADS", label: "Facebook Ads" },
  { code: "WHATSAPP_REFERIDOS", label: "WhatsApp Referidos" },
  { code: "PERIFONEO_CAXUXI", label: "Perifoneo Caxuxi / Cañada" },
  { code: "CASETA_RANCHO", label: "Caseta del Rancho" },
  { code: "WEB_NFA", label: "Web NFA" },
  { code: "WEB_BIO", label: "Web BIO" },
] as const;

type PortalHost = "NFA_WEB" | "BIO_WEB" | "LOCAL_ERP";

export function RhQrLinkGenerator() {
  const [portal, setPortal] = useState<PortalHost>("NFA_WEB");
  const [empresa, setEmpresa] = useState<"AMBAS" | "NFA" | "BIO">("AMBAS");
  const [canal, setCanal] = useState("LONA_ACTOPAN");
  const [customCanal, setCustomCanal] = useState("");
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedWa, setCopiedWa] = useState(false);
  const [showQr, setShowQr] = useState(false);

  const sanitizedCanal = useMemo(() => {
    const raw = (customCanal.trim() || canal).toUpperCase();
    return raw.replace(/[^A-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "DIRECTO";
  }, [canal, customCanal]);

  const targetUrl = useMemo(() => {
    const base =
      portal === "NFA_WEB"
        ? "https://nfamexico.com/reclutamiento/"
        : portal === "BIO_WEB"
        ? "https://bosmexico.com/reclutamiento/"
        : `${window.location.origin}/reclutamiento`;
    const params = new URLSearchParams();
    params.set("origen", sanitizedCanal);
    if (empresa !== "AMBAS") params.set("empresa", empresa);
    return `${base}?${params.toString()}`;
  }, [portal, sanitizedCanal, empresa]);

  const whatsappText = useMemo(() => {
    const marca =
      empresa === "NFA"
        ? "Natural Fruits of America (NFA)"
        : empresa === "BIO"
        ? "Bio Orgánicos (BIO)"
        : "Natural Fruits of America (NFA) y Bio Orgánicos (BIO)";
    return `¡Únete al equipo de ${marca} en Actopan, Hidalgo! 🍓🫐 Registra tu solicitud de empleo en 2 minutos (ten tu CURP a la mano) aquí: ${targetUrl}`;
  }, [empresa, targetUrl]);

  const qrImgUrl = useMemo(
    () =>
      `https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=10&data=${encodeURIComponent(
        targetUrl
      )}`,
    [targetUrl]
  );

  const copyText = async (txt: string, which: "url" | "wa") => {
    try {
      await navigator.clipboard.writeText(txt);
      if (which === "url") {
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 2000);
      } else {
        setCopiedWa(true);
        setTimeout(() => setCopiedWa(false), 2000);
      }
    } catch {
      // ignore clipboard errors
    }
  };

  const handlePrintQr = () => {
    const win = window.open("", "_blank", "width=520,height=680");
    if (!win) return;
    const titulo =
      empresa === "BIO"
        ? "Bio Orgánicos (BIO)"
        : empresa === "NFA"
        ? "Natural Fruits of America (NFA)"
        : "Natural Fruits & Bio Orgánicos";
    win.document.write(`
      <!doctype html>
      <html lang="es">
      <head>
        <meta charset="utf-8" />
        <title>QR Reclutamiento - ${sanitizedCanal}</title>
        <style>
          body { font-family: system-ui, sans-serif; text-align: center; padding: 32px; color: #064e3b; }
          .card { border: 3px solid #065f46; border-radius: 20px; padding: 28px; max-width: 420px; margin: 0 auto; }
          h1 { margin: 0 0 6px; font-size: 22px; }
          p { margin: 6px 0; color: #334155; font-size: 14px; }
          img { margin: 18px auto; display: block; border: 1px solid #cbd5e1; border-radius: 12px; padding: 8px; }
          .canal { display: inline-block; background: #d1fae5; color: #065f46; font-weight: 800; padding: 4px 12px; border-radius: 999px; font-size: 12px; margin-top: 8px; }
          .url { font-family: monospace; font-size: 11px; color: #475569; word-break: break-all; margin-top: 12px; }
        </style>
      </head>
      <body>
        <div class="card">
          <h1>${titulo}</h1>
          <p><strong>¡Trabaja con Nosotros!</strong><br/>Escanea el QR con tu celular para postularte en 2 minutos.</p>
          <img src="${qrImgUrl}" alt="QR Reclutamiento" width="240" height="240" />
          <div class="canal">Canal: ${sanitizedCanal}</div>
          <div class="url">${targetUrl}</div>
        </div>
        <script>window.onload = () => setTimeout(() => window.print(), 350);</script>
      </body>
      </html>
    `);
    win.document.close();
  };

  return (
    <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <QrCode className="w-4 h-4 text-emerald-800" />
          <span className="text-xs font-extrabold text-emerald-950">
            Generador de Enlaces y Cartel QR por Canal
          </span>
        </div>
        <span className="text-[11px] text-emerald-800 font-semibold">
          Cada escaneo queda etiquetado automáticamente en los KPIs de origen
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
        <div>
          <label className="block text-[10px] font-bold text-slate-600 mb-1">Portal Destino</label>
          <select
            value={portal}
            onChange={(e) => setPortal(e.target.value as PortalHost)}
            className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
          >
            <option value="NFA_WEB">nfamexico.com (24/7)</option>
            <option value="BIO_WEB">bosmexico.com (24/7)</option>
            <option value="LOCAL_ERP">ERP Local (Caseta/Tablet)</option>
          </select>
        </div>
        <div>
          <label className="block text-[10px] font-bold text-slate-600 mb-1">Empresa</label>
          <select
            value={empresa}
            onChange={(e) => setEmpresa(e.target.value as "AMBAS" | "NFA" | "BIO")}
            className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
          >
            <option value="AMBAS">Ambas (NFA / BIO)</option>
            <option value="NFA">Solo NFA</option>
            <option value="BIO">Solo BIO</option>
          </select>
        </div>
        <div>
          <label className="block text-[10px] font-bold text-slate-600 mb-1">Canal Predefinido</label>
          <select
            value={canal}
            onChange={(e) => {
              setCanal(e.target.value);
              setCustomCanal("");
            }}
            className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
          >
            {PRESET_CANALES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.label} ({c.code})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[10px] font-bold text-slate-600 mb-1">
            O Canal Personalizado
          </label>
          <input
            type="text"
            value={customCanal}
            onChange={(e) => setCustomCanal(e.target.value)}
            placeholder="Ej. FERIA_IXMIQUILPAN"
            className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-mono uppercase"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 bg-white border border-emerald-200 rounded-xl p-2.5">
        <code className="flex-1 min-w-[200px] text-[11px] font-mono text-emerald-950 break-all">
          {targetUrl}
        </code>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => void copyText(targetUrl, "url")}
            className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1"
          >
            {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedUrl ? "Copiado" : "Copiar URL"}
          </button>
          <button
            type="button"
            onClick={() => void copyText(whatsappText, "wa")}
            className="px-2.5 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-[11px] font-bold inline-flex items-center gap-1"
          >
            {copiedWa ? <Check className="w-3.5 h-3.5" /> : <MessageCircle className="w-3.5 h-3.5" />}
            {copiedWa ? "Texto copiado" : "Copiar WhatsApp"}
          </button>
          <button
            type="button"
            onClick={() => setShowQr((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-bold inline-flex items-center gap-1"
          >
            <QrCode className="w-3.5 h-3.5" />
            {showQr ? "Ocultar QR" : "Ver QR"}
          </button>
          <button
            type="button"
            onClick={handlePrintQr}
            className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimir Cartel
          </button>
          <a
            href={targetUrl}
            target="_blank"
            rel="noreferrer"
            className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Probar
          </a>
        </div>
      </div>

      {showQr && (
        <div className="flex flex-wrap items-center gap-4 bg-white border border-emerald-200 rounded-xl p-3">
          <img
            src={qrImgUrl}
            alt={`QR ${sanitizedCanal}`}
            className="w-32 h-32 rounded-lg border border-slate-200 p-1 bg-white"
          />
          <div className="text-xs space-y-1 text-slate-700">
            <div className="font-extrabold text-emerald-950">
              Código QR listo para impresión ({sanitizedCanal})
            </div>
            <p className="text-[11px] text-slate-600 max-w-md">
              Puedes imprimir este cartel para lonas, caseta de vigilancia o volantes. Todas las
              postulaciones recibidas llegarán al Buzón 24/7 etiquetadas con el canal{" "}
              <strong className="font-mono">{sanitizedCanal}</strong>.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
