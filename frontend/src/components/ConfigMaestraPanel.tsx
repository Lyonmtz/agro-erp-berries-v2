import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Database,
  Edit3,
  KeyRound,
  Package,
  PlusCircle,
  Save,
  Shield,
  Sliders,
  Trash2,
  X,
} from "lucide-react";
import { apiRequest } from "../api/client";
import type { AuthSession } from "../types";
import { FormField } from "./ui/UxHelpers";

interface UsuarioRow {
  id: string;
  username: string;
  nombre_completo: string;
  email: string | null;
  activo: boolean;
  roles_asignados: string;
}

interface RolRow {
  id: number;
  codigo: string;
  nombre: string;
  nivel_autorizacion: number;
}

interface PermisoRow {
  id: number;
  codigo: string;
  modulo: string;
  descripcion: string;
}

interface ParametroRow {
  id: number;
  clave: string;
  categoria: string;
  nombre: string;
  valor: string;
  unidad_o_tipo: string;
  descripcion: string | null;
}

interface BateriaRow {
  id: number;
  codigo: string;
  area_funcional: string;
  nombre: string;
  ponderacion_maxima: number;
  puntaje_minimo_aprobatorio: number;
  obligatorio: boolean;
  puntaje_global_minimo_area: number;
  criterios_evaluacion: string;
  orden: number;
}

interface PresentacionRow {
  id: string;
  empresa_clave: string;
  cultivo_codigo: string;
  codigo_presentacion: string;
  nombre_presentacion: string;
  kg_netos_por_caja: number;
  sobrepeso_deshidratacion_pct: number;
  estiba_max_cajas_tarima: number | null;
}

interface MerqryResumen {
  merqry_readonly_mode: boolean;
  merqry_write_enabled: boolean;
  merqry_write_mode: string;
  staging_empleados_importados: number;
  exports_nomina_generados: number;
  outbox_escritura_pendientes: number;
  trabajadores_imss_merqry: number;
  trabajadores_especial_aislados: number;
}

interface Props {
  session: AuthSession;
  mode: "seguridad" | "rh_config" | "costos_merqry";
}

export function ConfigMaestraPanel({ session, mode }: Props) {
  const [usuarios, setUsuarios] = useState<UsuarioRow[]>([]);
  const [roles, setRoles] = useState<RolRow[]>([]);
  const [permisos, setPermisos] = useState<PermisoRow[]>([]);
  const [matriz, setMatriz] = useState<Record<string, number[]>>({});

  // Nuevo usuario
  const [newUser, setNewUser] = useState("");
  const [newNom, setNewNom] = useState("");
  const [newPass, setNewPass] = useState("");
  const [newRol, setNewRol] = useState("SUPERVISOR_CAMPO");
  const [newEmp, setNewEmp] = useState<"NFA" | "BIO">("NFA");

  // Parámetros generales, baterías y presentaciones
  const [parametros, setParametros] = useState<ParametroRow[]>([]);
  const [editParam, setEditParam] = useState<ParametroRow | null>(null);
  const [editParamVal, setEditParamVal] = useState("");

  const [baterias, setBaterias] = useState<BateriaRow[]>([]);
  const [presentaciones, setPresentaciones] = useState<PresentacionRow[]>([]);
  const [merqry, setMerqry] = useState<MerqryResumen | null>(null);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      if (mode === "seguridad") {
        const res = await apiRequest<{
          usuarios: UsuarioRow[];
          roles: RolRow[];
          permisos: PermisoRow[];
          matriz_rol_permisos: Record<string, number[]>;
        }>("/api/v1/config-maestra/seguridad", { token: session.access_token });
        setUsuarios(res.usuarios ?? []);
        setRoles(res.roles ?? []);
        setPermisos(res.permisos ?? []);
        setMatriz(res.matriz_rol_permisos ?? {});
      } else if (mode === "rh_config") {
        const [pRes, bRes] = await Promise.all([
          apiRequest<{ items: ParametroRow[] }>("/api/v1/config-maestra/parametros", {
            token: session.access_token,
          }),
          apiRequest<{ items: BateriaRow[] }>("/api/v1/rh/baterias", {
            token: session.access_token,
          }),
        ]);
        setParametros((pRes.items ?? []).filter((x) => x.categoria.startsWith("RH_")));
        setBaterias(bRes.items ?? []);
      } else {
        const [pRes, prRes, mRes] = await Promise.all([
          apiRequest<{ items: ParametroRow[] }>("/api/v1/config-maestra/parametros", {
            token: session.access_token,
          }),
          apiRequest<{ items: PresentacionRow[] }>("/api/v1/config-operativa/presentaciones", {
            token: session.access_token,
          }),
          apiRequest<MerqryResumen>("/api/v1/config-maestra/merqry-resumen", {
            token: session.access_token,
          }),
        ]);
        setParametros((pRes.items ?? []).filter((x) => !x.categoria.startsWith("RH_")));
        setPresentaciones(prRes.items ?? []);
        setMerqry(mRes);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error cargando configuración maestra.");
    }
  }, [mode, session.access_token]);

  useEffect(() => {
    setMsg(null);
    setErr(null);
    void loadData();
  }, [loadData]);

  const handleCrearUsuario = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      await apiRequest("/api/v1/config-maestra/usuarios", {
        method: "POST",
        token: session.access_token,
        body: {
          username: newUser.trim(),
          nombre_completo: newNom.trim(),
          password: newPass,
          rol_codigo: newRol,
          empresa_clave: newEmp,
        },
      });
      setMsg(`Usuario '${newUser.trim()}' creado con rol ${newRol}.`);
      setNewUser("");
      setNewNom("");
      setNewPass("");
      await loadData();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error creando usuario.");
    }
  };

  const handleToggleUsuario = async (u: UsuarioRow) => {
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/config-maestra/usuarios/${u.id}/activo`, {
        method: "PATCH",
        token: session.access_token,
        body: { activo: !u.activo },
      });
      setMsg(`Usuario ${u.username} ${!u.activo ? "activado" : "desactivado"}.`);
      await loadData();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error cambiando estatus.");
    }
  };

  const handleEliminarUsuario = async (u: UsuarioRow) => {
    const ok = window.confirm(
      `¿Eliminar al usuario "${u.nombre_completo}" (${u.username})?\n\nSi no tiene historial auditado se borrará permanentemente; si tiene historial se revocarán sus roles y quedará desactivado.`
    );
    if (!ok) return;
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<{ mensaje: string }>(`/api/v1/config-maestra/usuarios/${u.id}`, {
        method: "DELETE",
        token: session.access_token,
      });
      setMsg(res.mensaje || `Usuario ${u.username} eliminado.`);
      await loadData();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error eliminando usuario.");
    }
  };

  const handleTogglePermiso = async (rolId: number, permisoId: number, current: boolean) => {
    setMsg(null);
    setErr(null);
    try {
      await apiRequest("/api/v1/config-maestra/matriz-permisos", {
        method: "PUT",
        token: session.access_token,
        body: { rol_id: rolId, permiso_id: permisoId, habilitado: !current },
      });
      await loadData();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "No fue posible modificar el permiso.");
    }
  };

  const handleSaveParam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editParam) return;
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/config-maestra/parametros/${editParam.clave}`, {
        method: "PUT",
        token: session.access_token,
        body: { valor: editParamVal.trim() },
      });
      setMsg(`Parámetro '${editParam.nombre}' actualizado con auditoría.`);
      setEditParam(null);
      await loadData();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Error guardando parámetro.");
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

      {mode === "seguridad" && (
        <div className="space-y-5">
          {/* Alta de Usuario */}
          <form onSubmit={handleCrearUsuario} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs">
            <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-emerald-700" />
              Alta de Usuario y Asignación de Rol / Empresa
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <input required value={newUser} onChange={(e) => setNewUser(e.target.value)} placeholder="usuario (ej. rh.aux)" className="rounded-lg border border-slate-300 px-2.5 py-1.5" />
              <input required value={newNom} onChange={(e) => setNewNom(e.target.value)} placeholder="Nombre completo" className="rounded-lg border border-slate-300 px-2.5 py-1.5" />
              <input required type="password" minLength={8} value={newPass} onChange={(e) => setNewPass(e.target.value)} placeholder="Contraseña (mín 8)" className="rounded-lg border border-slate-300 px-2.5 py-1.5" />
              <select value={newRol} onChange={(e) => setNewRol(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5 bg-white">
                {roles.map((r) => (
                  <option key={r.id} value={r.codigo}>{r.codigo}</option>
                ))}
              </select>
              <div className="flex gap-1.5">
                <select value={newEmp} onChange={(e) => setNewEmp(e.target.value as "NFA" | "BIO")} className="rounded-lg border border-slate-300 px-2 py-1.5 bg-white">
                  <option value="NFA">NFA</option>
                  <option value="BIO">BIO</option>
                </select>
                <button type="submit" className="flex-1 rounded-lg bg-emerald-800 text-white font-bold inline-flex items-center justify-center gap-1 px-2">
                  <PlusCircle className="w-3.5 h-3.5" /> Crear
                </button>
              </div>
            </div>
          </form>

          {/* Directorio de Usuarios */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden text-xs">
            <div className="px-4 py-2.5 bg-slate-50 border-b font-extrabold text-slate-800">
              Usuarios del Sistema ({usuarios.length})
            </div>
            <div className="divide-y divide-slate-100">
              {usuarios.map((u) => (
                <div key={u.id} className="p-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong className="text-slate-900">{u.nombre_completo}</strong>{" "}
                    <code className="text-emerald-800 font-bold">({u.username})</code>
                    <div className="text-[10px] text-slate-500">Roles: {u.roles_asignados}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => void handleToggleUsuario(u)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                        u.activo ? "bg-emerald-100 text-emerald-900" : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {u.activo ? "ACTIVO (clic para desactivar)" : "INACTIVO (clic para activar)"}
                    </button>
                    {u.username !== session.usuario.username && (
                      <button
                        onClick={() => void handleEliminarUsuario(u)}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-rose-600 text-white hover:bg-rose-700 inline-flex items-center gap-1"
                        title="Eliminar usuario"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Eliminar
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Matriz Visual de Seguridad: Roles x Permisos */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden text-xs">
            <div className="px-4 py-2.5 bg-slate-50 border-b font-extrabold text-slate-800 flex items-center gap-1.5">
              <Shield className="w-4 h-4 text-emerald-700" />
              Matriz de Seguridad y Permisos (Roles × Permisos)
            </div>
            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-slate-50 sticky top-0 z-10 border-b">
                  <tr>
                    <th className="px-3 py-2">Permiso / Módulo</th>
                    {roles.map((r) => (
                      <th key={r.id} className="px-2 py-2 text-center font-mono text-[10px]">
                        {r.codigo}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {permisos.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-3 py-1.5">
                        <div className="font-mono font-bold text-slate-900">{p.codigo}</div>
                        <div className="text-[10px] text-slate-500">{p.descripcion}</div>
                      </td>
                      {roles.map((r) => {
                        const hasPerm = (matriz[String(r.id)] ?? []).includes(p.id);
                        return (
                          <td key={r.id} className="px-2 py-1.5 text-center">
                            <input
                              type="checkbox"
                              checked={hasPerm}
                              onChange={() => void handleTogglePermiso(r.id, p.id, hasPerm)}
                              className="cursor-pointer"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {(mode === "rh_config" || mode === "costos_merqry") && (
        <div className="space-y-5">
          {editParam && (
            <form onSubmit={handleSaveParam} className="bg-emerald-50 border-2 border-emerald-400 rounded-2xl p-4 space-y-2 text-xs">
              <div className="flex justify-between items-center">
                <strong className="text-emerald-950">Editar: {editParam.nombre} ({editParam.clave})</strong>
                <button type="button" onClick={() => setEditParam(null)}><X className="w-4 h-4" /></button>
              </div>
              <input value={editParamVal} onChange={(e) => setEditParamVal(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white" />
              <button type="submit" className="px-3.5 py-1.5 rounded-lg bg-emerald-800 text-white font-bold inline-flex items-center gap-1">
                <Save className="w-3.5 h-3.5" /> Guardar Parámetro
              </button>
            </form>
          )}

          {/* Parámetros Generales Editables */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden text-xs">
            <div className="px-4 py-2.5 bg-slate-50 border-b font-extrabold text-slate-800 flex items-center gap-1.5">
              <Sliders className="w-4 h-4 text-emerald-700" />
              {mode === "rh_config"
                ? "Horarios Laborales, Requisitos Mínimos y Reglas de Expediente RH"
                : "Costos Operativos Base y Política de Integración Merqry"}
            </div>
            <div className="divide-y divide-slate-100">
              {parametros.map((p) => (
                <div key={p.id} className="p-3 flex flex-wrap justify-between items-center gap-2">
                  <div className="flex-1 min-w-[220px]">
                    <div className="font-bold text-slate-900">{p.nombre}</div>
                    <div className="text-emerald-800 font-semibold mt-0.5">{p.valor}</div>
                    {p.descripcion && <div className="text-[10px] text-slate-500">{p.descripcion}</div>}
                  </div>
                  <button
                    onClick={() => {
                      setEditParam(p);
                      setEditParamVal(p.valor);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold inline-flex items-center gap-1"
                  >
                    <Edit3 className="w-3 h-3" /> Editar
                  </button>
                </div>
              ))}
            </div>
          </div>

          {mode === "rh_config" && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden text-xs">
              <div className="px-4 py-2.5 bg-slate-50 border-b font-extrabold text-slate-800">
                Catálogo de Baterías de Pruebas por Área (P1–A3 · 12 Pruebas)
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 text-[10px] text-slate-600 uppercase">
                    <tr>
                      <th className="px-3 py-2">Código / Prueba</th>
                      <th className="px-3 py-2">Área</th>
                      <th className="px-3 py-2">Ponderación</th>
                      <th className="px-3 py-2">Mínimo</th>
                      <th className="px-3 py-2">Obligatoria</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {baterias.map((b) => (
                      <tr key={b.id}>
                        <td className="px-3 py-2">
                          <strong>{b.nombre}</strong>
                          <div className="text-[10px] text-slate-500">{b.criterios_evaluacion}</div>
                        </td>
                        <td className="px-3 py-2 font-bold">{b.area_funcional}</td>
                        <td className="px-3 py-2 font-mono">{b.ponderacion_maxima} pts</td>
                        <td className="px-3 py-2 font-mono">{b.puntaje_minimo_aprobatorio} pts</td>
                        <td className="px-3 py-2">{b.obligatorio ? "SÍ (Bloqueante)" : "Opcional"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {mode === "costos_merqry" && (
            <>
              {/* Presentaciones de Empaque */}
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden text-xs">
                <div className="px-4 py-2.5 bg-slate-50 border-b font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-emerald-700" />
                  Presentaciones de Productos y Factores de Empaque ({presentaciones.length})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 text-[10px] text-slate-600 uppercase">
                      <tr>
                        <th className="px-3 py-2">Presentación</th>
                        <th className="px-3 py-2">Cultivo</th>
                        <th className="px-3 py-2">Peso Neto</th>
                        <th className="px-3 py-2">Sobrepeso</th>
                        <th className="px-3 py-2">Estiba Máx.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {presentaciones.map((pr) => (
                        <tr key={pr.id}>
                          <td className="px-3 py-2 font-bold">{pr.nombre_presentacion}</td>
                          <td className="px-3 py-2">{pr.empresa_clave} · {pr.cultivo_codigo}</td>
                          <td className="px-3 py-2 font-mono">{pr.kg_netos_por_caja} kg</td>
                          <td className="px-3 py-2 font-mono">+{pr.sobrepeso_deshidratacion_pct}%</td>
                          <td className="px-3 py-2">{pr.estiba_max_cajas_tarima ?? "—"} cajas</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Monitor de Integración e Importaciones Merqry */}
              {merqry && (
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs">
                  <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Database className="w-4 h-4 text-emerald-700" />
                    Integración e Importaciones Merqry (Modo Seguro Fail-Closed)
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                      <div className="text-[10px] font-bold text-emerald-800">Modo Espejo</div>
                      <div className="text-sm font-black text-emerald-950">
                        {merqry.merqry_readonly_mode ? "SOLO LECTURA" : "INVALIDO"}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] font-bold text-slate-500">Escritura Merqry</div>
                      <div className="text-sm font-black text-slate-900">
                        {merqry.merqry_write_enabled ? "ACTIVA" : "APAGADA"} ({merqry.merqry_write_mode})
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] font-bold text-slate-500">Staging / Exports</div>
                      <div className="text-sm font-black text-slate-900">
                        {merqry.staging_empleados_importados} emp · {merqry.exports_nomina_generados} exp
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                      <div className="text-[10px] font-bold text-amber-800">Separación Circuitos</div>
                      <div className="text-sm font-black text-amber-950">
                        IMSS: {merqry.trabajadores_imss_merqry} | Esp: {merqry.trabajadores_especial_aislados}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
