import React, { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  CloudOff,
  LogOut,
  Menu,
  Search,
  Settings,
  Sprout,
  Truck,
  Users,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { apiRequest } from "./api/client";
import { ConfiguracionCalidadView } from "./components/ConfiguracionCalidadView";
import { CosechaLogisticaView } from "./components/CosechaLogisticaView";
import { DireccionFinanzasView } from "./components/DireccionFinanzasView";
import { ExecutiveAlertsBell } from "./components/ExecutiveAlertsBell";
import { LoginView } from "./components/LoginView";
import { ProduccionInvernaderosView } from "./components/ProduccionInvernaderosView";
import { PublicRecruitmentPage } from "./components/PublicRecruitmentPage";
import { QaLabFloatingDrawer } from "./components/QaLabFloatingDrawer";
import { RhRecruitmentView } from "./components/RhRecruitmentView";
import { BrandMark } from "./components/ui/BrandMark";
import { QuickNavModal, type QuickNavTarget } from "./components/ui/QuickNavModal";
import {
  listOutboxCommands,
  loadCachedCatalogs,
  loadEligibilitySnapshot,
  saveCachedCatalogs,
  saveEligibilitySnapshot,
} from "./offline/idb";
import { flushOutboxQueue } from "./offline/syncEngine";
import type {
  AuthSession,
  CachedCatalogs,
  EligibilitySnapshot,
  EmpresaItem,
  HealthStatus,
  LoteCatalogo,
  OutboxCommand,
  UnidadOperativa,
} from "./types";

const SESSION_KEY = "agro_erp_berries_session_v2";

type DepartmentId = "direccion" | "produccion" | "cosecha" | "rh" | "config";

interface DeptMeta {
  id: DepartmentId;
  label: string;
  shortLabel: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}

const DEPARTMENTS: DeptMeta[] = [
  {
    id: "direccion",
    label: "Dirección y Finanzas",
    shortLabel: "Dirección",
    subtitle: "KPIs por circuito (NFA / BIO), liquidaciones, retención y conciliación financiera",
    icon: BarChart3,
  },
  {
    id: "produccion",
    label: "Producción e Invernaderos",
    shortLabel: "Producción",
    subtitle: "Módulos, densidades por cultivo, secuencia de cosecha y parámetros agronómicos",
    icon: Sprout,
  },
  {
    id: "cosecha",
    label: "Cosecha, Empaque y Logística",
    shortLabel: "Cosecha",
    subtitle: "Captura táctil en campo (offline), etiqueta 2 líneas, días folio y tarimas",
    icon: Truck,
  },
  {
    id: "rh",
    label: "Recursos Humanos",
    shortLabel: "RH",
    subtitle: "Reclutamiento QR, pruebas P1–A3, expedientes, contratos y plantillas legales",
    icon: Users,
  },
  {
    id: "config",
    label: "Configuración y Calidad",
    shortLabel: "Config.",
    subtitle: "Administración de módulos, reglas comerciales, PrimusGFS y bitácora de auditoría",
    icon: Settings,
  },
];

export function App() {
  const path = typeof window !== "undefined" ? window.location.pathname.toLowerCase() : "";
  const isPublicRecruitmentRoute =
    path.startsWith("/reclutamiento") ||
    path.startsWith("/trabaja-con-nosotros") ||
    path.startsWith("/empresa");

  if (isPublicRecruitmentRoute) {
    return <PublicRecruitmentPage />;
  }

  return <AuthenticatedApp />;
}

function AuthenticatedApp() {
  const [session, setSession] = useState<AuthSession | null>(() => {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return raw ? (JSON.parse(raw) as AuthSession) : null;
    } catch {
      return null;
    }
  });
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [navigatorOnline, setNavigatorOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [simulatedOffline, setSimulatedOffline] = useState<boolean>(false);
  const [activeDept, setActiveDept] = useState<DepartmentId>("direccion");
  const [requestedSubTab, setRequestedSubTab] = useState<string | undefined>(undefined);
  const [navNonce, setNavNonce] = useState<number>(0);
  const [quickNavOpen, setQuickNavOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Filtros globales rápidos por Empresa y Cultivo
  const [empresaFilter, setEmpresaFilter] = useState<"AMBAS" | "NFA" | "BIO">("AMBAS");
  const [cultivoFilter, setCultivoFilter] = useState<string>("");

  const [snapshot, setSnapshot] = useState<EligibilitySnapshot | null>(null);
  const [catalogs, setCatalogs] = useState<CachedCatalogs | null>(null);
  const [outbox, setOutbox] = useState<OutboxCommand[]>([]);

  const effectiveOnline = navigatorOnline && !simulatedOffline;

  const reloadLocalState = useCallback(async () => {
    const [snap, cat, ob] = await Promise.all([
      loadEligibilitySnapshot(),
      loadCachedCatalogs(),
      listOutboxCommands(),
    ]);
    setSnapshot(snap);
    setCatalogs(cat);
    setOutbox(ob);
  }, []);

  const refreshHealth = useCallback(async () => {
    try {
      const h = await apiRequest<HealthStatus>("/api/v1/health");
      setHealth(h);
    } catch {
      // Silencioso en modo offline
    }
  }, []);

  const syncSnapshotAndCatalogs = useCallback(async () => {
    if (!session || simulatedOffline || !navigator.onLine) return;

    try {
      const elig = await apiRequest<Omit<EligibilitySnapshot, "id">>(
        "/api/v1/campo/eligibility/daily",
        { token: session.access_token }
      );
      const savedSnap: EligibilitySnapshot = { id: "current", ...elig };
      await saveEligibilitySnapshot(savedSnap);
      setSnapshot(savedSnap);
    } catch {
      // Mantiene snapshot previo si existe
    }

    try {
      const [catOp, emps, uos] = await Promise.all([
        apiRequest<{ lotes: LoteCatalogo[] }>("/api/v1/catalogos/operacion", {
          token: session.access_token,
        }),
        apiRequest<EmpresaItem[] | { empresas?: EmpresaItem[]; items?: EmpresaItem[] }>(
          "/api/v1/org/empresas",
          { token: session.access_token }
        ),
        apiRequest<UnidadOperativa[] | { unidades?: UnidadOperativa[]; items?: UnidadOperativa[] }>(
          "/api/v1/org/unidades",
          { token: session.access_token }
        ),
      ]);

      const empresasList: EmpresaItem[] = Array.isArray(emps)
        ? emps
        : emps.empresas ?? emps.items ?? [];
      const unidadesList: UnidadOperativa[] = Array.isArray(uos)
        ? uos
        : uos.unidades ?? uos.items ?? [];

      const cached: CachedCatalogs = {
        id: "current",
        synced_at: new Date().toISOString(),
        lotes: catOp.lotes ?? [],
        empresas: empresasList,
        unidades: unidadesList,
      };
      await saveCachedCatalogs(cached);
      setCatalogs(cached);
    } catch {
      // Mantiene cache local en IndexedDB si hay fallo de red
    }
  }, [session, simulatedOffline]);

  useEffect(() => {
    void refreshHealth();
    void reloadLocalState();

    const onOnline = () => setNavigatorOnline(true);
    const onOffline = () => setNavigatorOnline(false);
    const onSessionExpired = () => {
      localStorage.removeItem(SESSION_KEY);
      setSession(null);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("agro:session-expired", onSessionExpired);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("agro:session-expired", onSessionExpired);
    };
  }, [refreshHealth, reloadLocalState]);

  useEffect(() => {
    if (!session) return;
    if (effectiveOnline) {
      void syncSnapshotAndCatalogs();
      void flushOutboxQueue(session.access_token, simulatedOffline).then(setOutbox);
    }
  }, [session, effectiveOnline, simulatedOffline, syncSnapshotAndCatalogs]);

  const handleLogin = (newSession: AuthSession) => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(newSession));
    setSession(newSession);
  };

  const handleLogout = () => {
    localStorage.removeItem(SESSION_KEY);
    setSession(null);
  };

  const isProduction = (health?.db_environment ?? "").toUpperCase() === "PRODUCTION";
  const envLabel = isProduction ? "PRODUCCIÓN" : `LABORATORIO (${health?.db_environment ?? "LAB"})`;

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.title = isProduction
        ? "AGRO-ERP Berries · PRODUCCIÓN"
        : "[LABORATORIO] AGRO-ERP Berries · Pruebas";
    }
  }, [isProduction]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuickNavOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (!session) {
    return (
      <LoginView health={health} online={effectiveOnline} onAuthenticated={handleLogin} />
    );
  }

  const pendingOutbox = outbox.filter(
    (c) => c.status === "QUEUED" || c.status === "RETRY_WAIT"
  ).length;

  const currentMeta = DEPARTMENTS.find((d) => d.id === activeDept) ?? DEPARTMENTS[0];

  const selectDept = (id: DepartmentId) => {
    setActiveDept(id);
    setDrawerOpen(false);
  };

  const handleQuickJump = (dept: DepartmentId, subTab?: string) => {
    setActiveDept(dept);
    setRequestedSubTab(subTab);
    setNavNonce((n) => n + 1);
    setDrawerOpen(false);
  };

  const handleQuickNavSelect = (item: QuickNavTarget) => {
    handleQuickJump(item.dept, item.subTab);
  };

  return (
    <div className={`min-h-screen flex flex-col bg-agro-canvas ${isProduction ? "bg-slate-50" : "bg-amber-50/30"}`}>
      {/* Banner permanente de ambiente: imposible confundir LABORATORIO con PRODUCCIÓN */}
      {!isProduction && (
        <div className="sticky top-0 z-50 w-full bg-amber-400 text-slate-950 border-b-2 border-amber-600 px-3 py-1.5 text-center text-xs font-black tracking-wide shadow-sm">
          ⚠ AMBIENTE DE LABORATORIO / PRUEBAS ({envLabel}) — DATOS DE ENSAYO · NO ES PRODUCCIÓN
        </div>
      )}
      <div className="flex flex-1 min-h-0">
      {/* Sidebar Escritorio */}
      <aside className={`hidden lg:flex lg:flex-col w-64 text-white shrink-0 sticky ${isProduction ? "top-0 h-screen" : "top-8 h-[calc(100vh-2rem)]"} bg-gradient-to-b from-emerald-950 via-emerald-950 to-slate-950 shadow-xl`}>
        <div className="p-4 border-b border-emerald-900/80 space-y-2.5">
          <BrandMark empresa={empresaFilter} variant="sidebar" />
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-bold text-emerald-200 tracking-tight">AGRO-ERP Berries v2</span>
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                isProduction
                  ? "bg-emerald-700 text-emerald-100"
                  : "bg-amber-400 text-slate-950"
              }`}
            >
              {isProduction ? "PRODUCCIÓN" : "LAB"}
            </span>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {DEPARTMENTS.map((dept) => {
            const Icon = dept.icon;
            const active = activeDept === dept.id;
            return (
              <button
                key={dept.id}
                onClick={() => selectDept(dept.id)}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-3 rounded-xl text-left text-xs font-bold transition ${
                  active
                    ? "bg-emerald-800 text-white shadow-sm ring-1 ring-emerald-600"
                    : "text-emerald-200 hover:bg-emerald-900/70 hover:text-white"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{dept.label}</span>
                </span>
                {dept.id === "cosecha" && pendingOutbox > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold">
                    {pendingOutbox}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-emerald-900 space-y-2.5">
          <div className="text-xs">
            <div className="font-bold text-white truncate">{session.usuario.nombre_completo}</div>
            <div className="text-[11px] text-emerald-300 truncate">{session.usuario.username}</div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full py-2 px-3 rounded-xl bg-emerald-900 hover:bg-emerald-800 text-xs font-bold flex items-center justify-center gap-1.5 transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            Cerrar Sesión
          </button>
        </div>
      </aside>

      {/* Drawer Móvil / Tablet */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-emerald-950 text-white flex flex-col h-full shadow-2xl z-10">
            <div className="p-4 border-b border-emerald-900 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-rose-600 flex items-center justify-center">
                  <Sprout className="w-4 h-4 text-white" />
                </div>
                <span className="font-extrabold text-sm">NFA &amp; BIO Berries</span>
              </div>
              <button onClick={() => setDrawerOpen(false)} className="p-1.5 rounded-lg hover:bg-emerald-900">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {DEPARTMENTS.map((dept) => {
                const Icon = dept.icon;
                const active = activeDept === dept.id;
                return (
                  <button
                    key={dept.id}
                    onClick={() => selectDept(dept.id)}
                    className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-left text-xs font-bold ${
                      active ? "bg-emerald-800 text-white" : "text-emerald-200 hover:bg-emerald-900"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      {dept.label}
                    </span>
                    {dept.id === "cosecha" && pendingOutbox > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold">
                        {pendingOutbox}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-emerald-900">
              <button
                onClick={handleLogout}
                className="w-full py-2.5 rounded-xl bg-emerald-900 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <LogOut className="w-4 h-4" />
                Cerrar Sesión ({session.usuario.username})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Contenido Principal */}
      <div className="flex-1 flex flex-col min-w-0 pb-16 lg:pb-0">
        {/* Encabezado Contextual y Filtros Rápidos */}
        <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
          <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setDrawerOpen(true)}
                className="lg:hidden p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700"
                aria-label="Abrir menú"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                  {currentMeta.label}
                </h1>
                <p className="text-[11px] text-slate-500 hidden sm:block truncate">
                  {currentMeta.subtitle}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Buscador Rápido Universal Ctrl+K */}
              <button
                type="button"
                onClick={() => setQuickNavOpen(true)}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-[11px] font-bold text-slate-600 hover:text-emerald-900 transition"
                title="Buscar cualquier pantalla o módulo (Ctrl + K)"
              >
                <Search className="w-3.5 h-3.5 text-emerald-700" />
                <span className="hidden md:inline">Buscar módulo…</span>
                <kbd className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[9px] font-mono text-slate-500">
                  Ctrl K
                </kbd>
              </button>

              {/* Filtro rápido Empresa */}
              <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200 text-[11px] font-bold">
                {(["AMBAS", "NFA", "BIO"] as const).map((emp) => (
                  <button
                    key={emp}
                    onClick={() => setEmpresaFilter(emp)}
                    className={`px-2.5 py-1 rounded-lg transition ${
                      empresaFilter === emp
                        ? "bg-white text-emerald-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {emp === "AMBAS" ? "Ambas" : emp}
                  </button>
                ))}
              </div>

              {/* Filtro rápido Cultivo */}
              <select
                value={cultivoFilter}
                onChange={(e) => setCultivoFilter(e.target.value)}
                aria-label="Filtrar por cultivo"
                className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-700"
              >
                <option value="">Todos los cultivos</option>
                <option value="FRAMB">Frambuesa</option>
                <option value="ARAND">Arándano</option>
                <option value="FRESA">Fresa</option>
              </select>

              {(empresaFilter !== "AMBAS" || cultivoFilter !== "") && (
                <button
                  type="button"
                  onClick={() => {
                    setEmpresaFilter("AMBAS");
                    setCultivoFilter("");
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 text-[11px] font-extrabold transition"
                  title="Hay filtros globales activos; clic para ver todo"
                >
                  <X className="w-3 h-3" />
                  Limpiar filtros
                </button>
              )}

              {/* Campana de Alertas Críticas y Reporte Diario PDF / WhatsApp */}
              <ExecutiveAlertsBell
                session={session}
                online={effectiveOnline}
                onNavigateDept={selectDept}
              />

              {/* Estado de conexión / Modo campo offline */}
              <button
                onClick={() => setSimulatedOffline((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold border transition ${
                  simulatedOffline
                    ? "bg-amber-100 text-amber-950 border-amber-300"
                    : effectiveOnline
                    ? "bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100"
                    : "bg-rose-100 text-rose-900 border-rose-300"
                }`}
                title="Alternar modo campo sin conexión"
              >
                {simulatedOffline ? (
                  <>
                    <CloudOff className="w-3.5 h-3.5" />
                    Modo Offline
                  </>
                ) : effectiveOnline ? (
                  <>
                    <Wifi className="w-3.5 h-3.5 text-emerald-700" />
                    En Línea
                  </>
                ) : (
                  <>
                    <WifiOff className="w-3.5 h-3.5" />
                    Sin Señal
                  </>
                )}
              </button>
            </div>
          </div>
        </header>

        <main className="max-w-6xl w-full mx-auto px-4 py-5 flex-1">
          {activeDept === "direccion" && (
            <DireccionFinanzasView
              session={session}
              catalogs={catalogs}
              empresaFilter={empresaFilter}
              cultivoFilter={cultivoFilter}
              requestedSubTab={requestedSubTab}
              navNonce={navNonce}
              onQuickJump={handleQuickJump}
            />
          )}
          {activeDept === "produccion" && (
            <ProduccionInvernaderosView
              session={session}
              empresaFilter={empresaFilter}
              cultivoFilter={cultivoFilter}
              requestedSubTab={requestedSubTab}
              navNonce={navNonce}
            />
          )}
          {activeDept === "cosecha" && (
            <CosechaLogisticaView
              session={session}
              snapshot={snapshot}
              catalogs={catalogs}
              outbox={outbox}
              simulatedOffline={simulatedOffline}
              onRefreshSnapshot={syncSnapshotAndCatalogs}
              onOutboxUpdated={reloadLocalState}
              empresaFilter={empresaFilter}
              cultivoFilter={cultivoFilter}
              requestedSubTab={requestedSubTab}
              navNonce={navNonce}
            />
          )}
          {activeDept === "rh" && (
            <RhRecruitmentView
              session={session}
              requestedSubTab={requestedSubTab}
              navNonce={navNonce}
            />
          )}
          {activeDept === "config" && (
            <ConfiguracionCalidadView
              session={session}
              empresaFilter={empresaFilter}
              cultivoFilter={cultivoFilter}
              requestedSubTab={requestedSubTab}
              navNonce={navNonce}
            />
          )}
        </main>
        <QuickNavModal
          open={quickNavOpen}
          onClose={() => setQuickNavOpen(false)}
          onSelect={handleQuickNavSelect}
        />
      </div>

      {/* Navegación Inferior Móvil / Tablet */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 z-40 grid grid-cols-5">
        {DEPARTMENTS.map((dept) => {
          const Icon = dept.icon;
          const active = activeDept === dept.id;
          return (
            <button
              key={dept.id}
              onClick={() => selectDept(dept.id)}
              className={`py-2 px-1 flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold relative ${
                active ? "text-emerald-800 bg-emerald-50/70" : "text-slate-500"
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-full">{dept.shortLabel}</span>
              {dept.id === "cosecha" && pendingOutbox > 0 && (
                <span className="absolute top-1 right-2 w-4 h-4 rounded-full bg-amber-400 text-slate-950 text-[9px] font-black flex items-center justify-center">
                  {pendingOutbox}
                </span>
              )}
            </button>
          );
        })}
      </nav>
      {!isProduction && <QaLabFloatingDrawer session={session} />}
      </div>
    </div>
  );
}

export default App;
