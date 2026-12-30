"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  actualizarUsuario,
  cambiarContrasenaUsuario,
  crearUsuario,
  eliminarUsuario,
} from "@/actions/admin.actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { LoadingOverlay } from "@/components/ui/page-loader";
import { EditIconButton } from "@/components/ui/edit-icon-button";
import { Trash2 } from "lucide-react";
import type { Rol } from "@/lib/auth/roles";
import {
  MODULOS_APP,
  modulosPorDefectoRol,
  type ModuloId,
} from "@/lib/auth/modulos";

interface Usuario {
  id: string;
  nombre: string;
  rol: string;
  activo: boolean;
  modulos: ModuloId[];
}

const ROLES = ["admin", "gerente", "mesero", "cocina", "cajero", "contador"] as const;
const DOMINIO_EMAIL = "@isanami.com";

function ModulosCheckboxes({
  value,
  onChange,
  idPrefix,
  compact = false,
}: {
  value: ModuloId[];
  onChange: (next: ModuloId[]) => void;
  idPrefix: string;
  compact?: boolean;
}) {
  function toggle(id: ModuloId) {
    if (id === "acerca") return;
    if (value.includes(id)) onChange(value.filter((m) => m !== id));
    else onChange([...value, id]);
  }

  const visibles = MODULOS_APP.filter((m) => m.id !== "acerca");

  function toggleSafe(id: ModuloId) {
    // Asistencia y Gestión Administrativa siempre para todo el personal
    if (id === "asistencia" || id === "gestion-administrativa") return;
    toggle(id);
  }

  return (
    <div className={compact ? "space-y-1" : "space-y-1.5"}>
      {!compact ? (
        <p className="text-xs font-medium text-sumi-800">Módulos de acceso</p>
      ) : null}
      <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 sm:grid-cols-3">
        {visibles.map((m) => {
          const locked = m.id === "asistencia" || m.id === "gestion-administrativa";
          const checked = value.includes(m.id) || locked;
          return (
            <label
              key={m.id}
              htmlFor={`${idPrefix}-${m.id}`}
              className="flex cursor-pointer items-center gap-1.5 py-0.5 text-xs text-sumi-800"
            >
              <input
                id={`${idPrefix}-${m.id}`}
                type="checkbox"
                checked={checked}
                disabled={locked}
                onChange={() => toggleSafe(m.id)}
                className="h-3.5 w-3.5 shrink-0 accent-vermillion"
              />
              <span className="truncate">{m.label}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

export function UsuariosAdminClient({
  usuarios,
  usuarioActualId,
}: {
  usuarios: Usuario[];
  usuarioActualId: string;
}) {
  const router = useRouter();
  const [nombre, setNombre] = useState("");
  const [emailLocal, setEmailLocal] = useState("");
  const [password, setPassword] = useState("");
  const [rol, setRol] = useState<string>("mesero");
  const [modulos, setModulos] = useState<ModuloId[]>(() => modulosPorDefectoRol("mesero"));
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();

  const [editId, setEditId] = useState<string | null>(null);
  const [editNombre, setEditNombre] = useState("");
  const [editRol, setEditRol] = useState<string>("mesero");
  const [editActivo, setEditActivo] = useState(true);
  const [editModulos, setEditModulos] = useState<ModuloId[]>([]);
  const [editPassword, setEditPassword] = useState("");

  function onRolCrearChange(nuevo: string) {
    setRol(nuevo);
    setModulos(modulosPorDefectoRol(nuevo as Rol));
  }

  function onRolEditarChange(nuevo: string) {
    setEditRol(nuevo);
    setEditModulos(modulosPorDefectoRol(nuevo as Rol));
  }

  function onEmailLocalChange(raw: string) {
    const sinEspacios = raw.trim().toLowerCase();
    const local = sinEspacios.includes("@")
      ? sinEspacios.split("@")[0] ?? ""
      : sinEspacios;
    setEmailLocal(local.replace(/[^a-z0-9._+-]/g, ""));
  }

  function crear() {
    const local = emailLocal.trim().toLowerCase();
    if (!local) {
      toast("Indicá el usuario del correo", "peligro");
      return;
    }
    const email = `${local}${DOMINIO_EMAIL}`;
    startTransition(async () => {
      const result = await crearUsuario({
        nombre,
        email,
        password,
        rol,
        modulos,
      });
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast("Usuario creado", "exito");
      setNombre("");
      setEmailLocal("");
      setPassword("");
      setRol("mesero");
      setModulos(modulosPorDefectoRol("mesero"));
      router.refresh();
    });
  }

  function empezarEdicion(u: Usuario) {
    setEditId(u.id);
    setEditNombre(u.nombre);
    setEditRol(u.rol);
    setEditActivo(u.activo);
    setEditPassword("");
    setEditModulos(
      u.modulos.length > 0 ? u.modulos : modulosPorDefectoRol(u.rol as Rol)
    );
  }

  function cancelarEdicion() {
    setEditId(null);
    setEditPassword("");
  }

  function guardarEdicion() {
    if (!editId) return;
    const nombreLimpio = editNombre.trim();
    if (nombreLimpio.length < 2) {
      toast("El nombre debe tener al menos 2 caracteres", "peligro");
      return;
    }

    if (editId === usuarioActualId && !editActivo) {
      toast("No puedes desactivar tu propia cuenta", "peligro");
      return;
    }

    const nuevaClave = editPassword.trim();
    if (nuevaClave && nuevaClave.length < 6) {
      toast("La nueva contraseña debe tener al menos 6 caracteres", "peligro");
      return;
    }

    startTransition(async () => {
      const result = await actualizarUsuario({
        id: editId,
        nombre: nombreLimpio,
        rol: editRol as Rol,
        activo: editActivo,
        modulos: editModulos,
      });
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }

      if (nuevaClave) {
        const passRes = await cambiarContrasenaUsuario({
          id: editId,
          password: nuevaClave,
        });
        if (!passRes.ok) {
          toast(
            `Datos guardados, pero no se pudo cambiar la clave: ${passRes.error}`,
            "peligro"
          );
          return;
        }
        toast("Usuario y contraseña actualizados", "exito");
      } else {
        toast("Usuario actualizado", "exito");
      }

      setEditId(null);
      setEditPassword("");
      router.refresh();
    });
  }

  function eliminar(u: Usuario) {
    if (u.id === usuarioActualId) {
      toast("No puedes eliminar tu propia cuenta", "peligro");
      return;
    }

    const ok = window.confirm(
      `¿Eliminar a ${u.nombre}? Se quita el acceso. Los pedidos y cobros se conservan, sin el nombre de esta persona.`
    );
    if (!ok) return;

    startTransition(async () => {
      const result = await eliminarUsuario(u.id);
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast("Usuario eliminado", "exito");
      if (editId === u.id) cancelarEdicion();
      router.refresh();
    });
  }

  function toggleActivoRapido(u: Usuario) {
    if (u.id === usuarioActualId && u.activo) {
      toast("No puedes desactivar tu propia cuenta", "peligro");
      return;
    }

    const nuevoEstado = !u.activo;
    const msg = nuevoEstado
      ? `¿Reactivar a ${u.nombre}?`
      : `¿Desactivar temporalmente a ${u.nombre}? No podrá iniciar sesión.`;
    if (!window.confirm(msg)) return;

    startTransition(async () => {
      const result = await actualizarUsuario({
        id: u.id,
        nombre: u.nombre,
        rol: u.rol as Rol,
        activo: nuevoEstado,
        modulos: u.modulos,
      });
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast(nuevoEstado ? "Usuario reactivado" : "Usuario desactivado", "exito");
      if (editId === u.id) setEditActivo(nuevoEstado);
      router.refresh();
    });
  }

  const editandoUsuario = editId ? usuarios.find((u) => u.id === editId) : null;

  return (
    <>
      {pending ? <LoadingOverlay label="Guardando usuario..." /> : null}
      <div className="grid gap-3 lg:grid-cols-[minmax(16rem,20rem)_minmax(0,1fr)] lg:items-start">
        {/* Crear: columna fija a la izquierda en desktop */}
        <Card className="lg:sticky lg:top-3">
          <CardHeader className="pb-2 pt-4">
            <CardTitle className="text-base">Nuevo usuario</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 pt-3">
            <Input
              placeholder="Nombre completo"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              className="h-9"
            />
            <div className="flex items-stretch overflow-hidden rounded-md border border-gold/35 bg-washi-50">
              <Input
                type="text"
                inputMode="email"
                autoComplete="off"
                placeholder="usuario"
                value={emailLocal}
                onChange={(e) => onEmailLocalChange(e.target.value)}
                className="h-9 rounded-none border-0 bg-transparent shadow-none focus-visible:ring-0"
              />
              <span className="flex shrink-0 items-center border-l border-gold/25 bg-washi-100 px-2 text-xs font-medium text-sumi-800">
                {DOMINIO_EMAIL}
              </span>
            </div>
            <Input
              type="password"
              name="nueva-contrasena"
              autoComplete="new-password"
              placeholder="contraseña"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-9"
            />
            <Select
              value={rol}
              onChange={(e) => onRolCrearChange(e.target.value)}
              className="h-9"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </Select>
            <ModulosCheckboxes
              idPrefix="nuevo"
              value={modulos}
              onChange={setModulos}
              compact
            />
            <Button
              onClick={crear}
              disabled={pending || !nombre || !emailLocal.trim() || !password}
              className="w-full"
            >
              Crear usuario
            </Button>
          </CardContent>
        </Card>

        {/* Lista con scroll propio */}
        <Card className="min-w-0 overflow-hidden">
          <CardHeader className="pb-2 pt-4">
            <CardTitle className="text-base">Usuarios ({usuarios.length})</CardTitle>
          </CardHeader>
          <CardContent className="px-0 pb-0 pt-2">
            <div
              className={
                usuarios.length > 8 ? "max-h-[32rem] overflow-auto" : "overflow-x-auto"
              }
            >
              <table className="isanami-table w-full text-sm">
                <thead className="sticky top-0 z-10 text-left">
                  <tr>
                    <th className="bg-washi-dim px-3 py-2.5">Nombre</th>
                    <th className="bg-washi-dim px-3 py-2.5">Rol</th>
                    <th className="bg-washi-dim px-3 py-2.5">Módulos</th>
                    <th className="bg-washi-dim px-3 py-2.5">Estado</th>
                    <th className="bg-washi-dim px-3 py-2.5">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {usuarios.map((u) => {
                    const editando = editId === u.id;
                    const modsVista =
                      u.modulos.length > 0
                        ? u.modulos
                        : modulosPorDefectoRol(u.rol as Rol);
                    const nMods = modsVista.filter((m) => m !== "acerca").length;
                    return (
                      <tr
                        key={u.id}
                        className={`border-b border-washi-200 ${editando ? "bg-vermillion/5" : ""}`}
                      >
                        <td className="px-3 py-2 font-medium">{u.nombre}</td>
                        <td className="px-3 py-2 capitalize">{u.rol}</td>
                        <td className="px-3 py-2 text-xs text-sumi-700">
                          {nMods} módulo{nMods === 1 ? "" : "s"}
                        </td>
                        <td className="px-3 py-2">
                          {u.activo ? (
                            "Activo"
                          ) : (
                            <Badge tono="peligro">Inactivo</Badge>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <EditIconButton
                              onClick={() =>
                                editando ? cancelarEdicion() : empezarEdicion(u)
                              }
                              label={
                                editando
                                  ? `Cerrar edición de ${u.nombre}`
                                  : `Editar ${u.nombre}`
                              }
                            />
                            <button
                              type="button"
                              className="text-xs text-sumi-600 underline-offset-2 hover:underline"
                              onClick={() => toggleActivoRapido(u)}
                              disabled={u.id === usuarioActualId && u.activo}
                            >
                              {u.activo ? "Desactivar" : "Reactivar"}
                            </button>
                            <button
                              type="button"
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-umeboshi-500 transition hover:bg-umeboshi-500/10 disabled:cursor-not-allowed disabled:opacity-40"
                              onClick={() => eliminar(u)}
                              disabled={pending || u.id === usuarioActualId}
                              title={
                                u.id === usuarioActualId
                                  ? "No puedes eliminar tu propia cuenta"
                                  : `Eliminar ${u.nombre}`
                              }
                              aria-label={`Eliminar ${u.nombre}`}
                            >
                              <Trash2 size={15} strokeWidth={2} aria-hidden />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Panel de edición compacto bajo la lista */}
            {editandoUsuario ? (
              <div className="border-t border-washi-200 bg-washi-50/80 p-3">
                <p className="mb-2 text-sm font-medium text-sumi-900">
                  Editar · {editandoUsuario.nombre}
                </p>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  <Input
                    value={editNombre}
                    onChange={(e) => setEditNombre(e.target.value)}
                    placeholder="Nombre"
                    maxLength={80}
                    className="h-9"
                  />
                  <Select
                    value={editRol}
                    onChange={(e) => onRolEditarChange(e.target.value)}
                    className="h-9"
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </Select>
                  <label className="inline-flex h-9 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={editActivo}
                      onChange={(e) => setEditActivo(e.target.checked)}
                      disabled={editId === usuarioActualId}
                      className="accent-vermillion"
                    />
                    {editActivo ? "Activo" : "Inactivo"}
                  </label>
                  <div className="sm:col-span-2 lg:col-span-2">
                    <Input
                      type="password"
                      name="editar-contrasena"
                      autoComplete="new-password"
                      placeholder="contraseña (dejar vacío para no cambiar)"
                      value={editPassword}
                      onChange={(e) => setEditPassword(e.target.value)}
                      className="h-9"
                    />
                    <p className="mt-1 text-[11px] text-sumi-600">
                      Solo llená este campo si querés resetear la clave de acceso.
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      onClick={guardarEdicion}
                      disabled={pending}
                      className="h-9 flex-1"
                    >
                      Guardar
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={cancelarEdicion}
                      disabled={pending}
                      className="h-9"
                    >
                      Cancelar
                    </Button>
                  </div>
                </div>
                <div className="mt-2 rounded-md border border-washi-200 bg-washi px-2 py-2">
                  <ModulosCheckboxes
                    idPrefix={`edit-${editId}`}
                    value={editModulos}
                    onChange={setEditModulos}
                  />
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
