import { createClient } from "@/lib/supabase/server";
import { requireUsuarioActual } from "@/lib/auth/usuario";
import { UsuariosAdminClient } from "@/components/admin/usuarios-admin-client";
import type { Rol } from "@/lib/auth/roles";
import {
  modulosPorDefectoRol,
  normalizarModulos,
  type ModuloId,
} from "@/lib/auth/modulos";

export default async function UsuariosPage() {
  const actual = await requireUsuarioActual();
  if (actual.rol !== "admin") {
    return (
      <div>
        <h1 className="mb-4 font-display text-2xl">Usuarios</h1>
        <p className="text-sm text-washi/80">Solo el administrador puede gestionar usuarios.</p>
      </div>
    );
  }

  const supabase = createClient();
  const conModulos = await supabase
    .from("usuarios")
    .select("id, nombre, rol, activo, modulos_acceso")
    .order("nombre");

  const usuariosRaw =
    conModulos.error
      ? (
          await supabase
            .from("usuarios")
            .select("id, nombre, rol, activo")
            .order("nombre")
        ).data
      : conModulos.data;

  return (
    <div>
      <h1 className="mb-2 font-display text-2xl">Usuarios</h1>
      <p className="mb-6 text-sm text-washi/75">
        Edita nombres, roles, módulos de acceso y desactiva cuentas temporalmente.
      </p>
      <UsuariosAdminClient
        usuarioActualId={actual.id}
        usuarios={(usuariosRaw ?? []).map((u) => {
          const rol = u.rol as Rol;
          const raw =
            "modulos_acceso" in u
              ? (u as { modulos_acceso?: unknown }).modulos_acceso
              : null;
          const mods = normalizarModulos(raw);
          const modulos: ModuloId[] =
            mods.length > 1 || (mods.length === 1 && mods[0] !== "acerca")
              ? mods
              : modulosPorDefectoRol(rol);
          return {
            id: u.id,
            nombre: u.nombre,
            rol,
            activo: u.activo,
            modulos,
          };
        })}
      />
    </div>
  );
}
