import React, { useState } from "react";
import { Eye, EyeOff, Lock, ShieldCheck, Wifi, WifiOff } from "lucide-react";
import { ApiError, apiRequest } from "../api/client";
import type { AuthSession, HealthStatus } from "../types";
import { BrandMark } from "./ui/BrandMark";

interface LoginViewProps {
  health: HealthStatus | null;
  online: boolean;
  onAuthenticated: (session: AuthSession) => void;
}

const DEV_PROFILES = [
  { label: "Dirección General (L4 Global)", u: "admin.dir", p: "AdminBerries2026!" },
  { label: "Jefatura RH NFA (L3)", u: "rh.nfa", p: "RhNfa2026!" },
  { label: "Supervisor Frambuesa NFA (L2)", u: "sup.framb", p: "SupFramb2026!" },
  { label: "Supervisor Arándano BIO (L2)", u: "sup.bio", p: "SupBio2026!" },
];

export const LoginView: React.FC<LoginViewProps> = ({ health, online, onAuthenticated }) => {
  const [username, setUsername] = useState("admin.dir");
  const [password, setPassword] = useState("AdminBerries2026!");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const session = await apiRequest<AuthSession>("/api/v1/auth/login", {
        method: "POST",
        body: { username: username.trim(), password },
      });
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudo conectar con la API de autenticación.");
    } finally {
      setLoading(false);
    }
  };

  const isProduction = (health?.db_environment ?? "").toUpperCase() === "PRODUCTION";

  return (
    <div
      className="min-h-screen flex flex-col relative bg-cover bg-center"
      style={{
        backgroundImage: isProduction
          ? "linear-gradient(135deg, rgba(2,44,34,0.88), rgba(6,78,59,0.82), rgba(2,6,23,0.92)), url('/galeria-rancho/rancho_141.jpg')"
          : "linear-gradient(135deg, rgba(2,6,23,0.88), rgba(6,78,59,0.82), rgba(15,23,42,0.92)), url('/galeria-rancho/rancho_141.jpg')",
      }}
    >
      {!isProduction && (
        <div className="w-full bg-amber-400 text-slate-950 border-b-2 border-amber-600 px-3 py-1.5 text-center text-xs font-black tracking-wide shadow">
          ⚠ AMBIENTE DE LABORATORIO / PRUEBAS ({health?.db_environment ?? "DEVELOPMENT"}) — DATOS DE ENSAYO · NO ES PRODUCCIÓN
        </div>
      )}

      <div className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div
          className={`w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden ${
            isProduction ? "border border-emerald-700/30" : "border-2 border-amber-400"
          }`}
        >
          {/* Cabecera corporativa con logos oficiales */}
          <div className="bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-900 text-white px-6 pt-6 pb-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-widest text-emerald-300">
                  Plataforma Operativa Berries
                </div>
                <h1 className="text-lg font-black tracking-tight text-white">
                  AGRO-ERP Berries v2
                </h1>
              </div>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                  online ? "bg-emerald-800/90 text-emerald-100 border border-emerald-600/50" : "bg-amber-400 text-slate-950"
                }`}
              >
                {online ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                {online ? "En línea" : "Sin red"}
              </span>
            </div>

            <BrandMark variant="login" />

            {health && (
              <div className="grid grid-cols-2 gap-2 text-[11px] bg-black/25 rounded-xl p-2.5 border border-white/10">
                <div>
                  <span className="text-emerald-300">Entorno:</span>{" "}
                  <strong className="text-white">{health.db_environment}</strong>
                </div>
                <div>
                  <span className="text-emerald-300">MerQry:</span>{" "}
                  <strong className="text-emerald-200">{health.merqry_mode}</strong>
                </div>
                <div className="col-span-2 flex items-center gap-1.5 text-emerald-200">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>
                    Escritura MerQry:{" "}
                    <strong className="text-white">
                      {health.merqry_write_enabled ? "HABILITADO" : "APAGADO (solo lectura seguro)"}
                    </strong>
                  </span>
                </div>
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Usuario
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                autoComplete="username"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm bg-slate-50/50 focus:bg-white"
                placeholder="Ej. admin.dir"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Contraseña
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  className="w-full rounded-xl border border-slate-300 pl-3.5 pr-10 py-2.5 text-sm bg-slate-50/50 focus:bg-white"
                  placeholder="Ingresa tu contraseña"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-2.5 p-1 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100"
                  title={showPassword ? "Ocultar contraseña" : "Ver contraseña"}
                  aria-label={showPassword ? "Ocultar contraseña" : "Ver contraseña"}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 px-3.5 py-2.5 text-xs font-bold">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-gradient-to-r from-emerald-800 to-emerald-700 hover:from-emerald-700 hover:to-emerald-600 disabled:opacity-50 text-white font-extrabold py-3 rounded-xl shadow-md flex items-center justify-center gap-2 active:scale-[0.99]"
            >
              <Lock className="w-4 h-4" />
              {loading ? "Validando credenciales..." : "Iniciar Sesión Segura"}
            </button>

            <div className="pt-3 border-t border-slate-100 space-y-3">
              <a
                href="/reclutamiento"
                className="block w-full text-center py-2.5 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-extrabold transition"
              >
                ¿Buscas empleo? Ver Sitio Institucional y Vacantes →
              </a>

              {!isProduction && (
                <div>
                  <p className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                    Acceso rápido de Laboratorio (1 clic)
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {DEV_PROFILES.map((prof) => (
                      <button
                        key={prof.u}
                        type="button"
                        onClick={() => {
                          setUsername(prof.u);
                          setPassword(prof.p);
                        }}
                        className="text-left px-2.5 py-1.5 rounded-xl border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/70 transition text-[11px]"
                      >
                        <div className="font-extrabold text-slate-800">{prof.u}</div>
                        <div className="text-slate-500 truncate text-[10px]">{prof.label}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-2 flex items-center justify-center gap-2 text-[10px] text-slate-400">
                <span>Respaldo administrativo</span>
                <img src="/brand/logo-seah.gif" alt="SEAH S.C." className="h-4 w-auto opacity-80" />
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
