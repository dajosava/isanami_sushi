import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Rol } from "@/lib/auth/roles";
import {
  modulosPorDefectoRol,
  normalizarModulos,
  type ModuloId,
} from "@/lib/auth/modulos";

export type UsuarioActual = {
  id: string;
  nombre: string;
  rol: Rol;
  activo: boolean;
  /** Módulos del menú permitidos para este usuario. */
  modulos: ModuloId[];
};

export const ROLES_ANALITICA: Rol[] = ["admin", "gerente", "contador"];

/** Una sola consulta auth+usuario por request (deduplicada entre layout y páginas). */
export const getUsuarioActual = cache(async (): Promise<UsuarioActual | null> => {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const conModulos = await supabase
    .from("usuarios")
    .select("id, nombre, rol, activo, modulos_acceso")
    .eq("id", user.id)
    .maybeSingle();

  const usuario =
    conModulos.error || !conModulos.data
      ? (
          await supabase
            .from("usuarios")
            .select("id, nombre, rol, activo")
            .eq("id", user.id)
            .maybeSingle()
        ).data
      : conModulos.data;

  if (!usuario) return null;

  const rol = usuario.rol as Rol;
  const raw =
    "modulos_acceso" in usuario ? (usuario as { modulos_acceso?: unknown }).modulos_acceso : null;
  const modulos = normalizarModulos(raw);
  return {
    id: usuario.id,
    nombre: usuario.nombre,
    rol,
    activo: usuario.activo,
    modulos: modulos.length > 1 || (modulos.length === 1 && modulos[0] !== "acerca")
      ? modulos
      : modulosPorDefectoRol(rol),
  };
});

export async function requireUsuarioActual(): Promise<UsuarioActual> {
  const usuario = await getUsuarioActual();
  if (!usuario?.activo) redirect("/login");
  return usuario;
}

export async function requireRolAnalitica(): Promise<UsuarioActual> {
  const usuario = await requireUsuarioActual();
  if (!ROLES_ANALITICA.includes(usuario.rol)) redirect("/pedidos");
  return usuario;
}

export function puedeVerAnalitica(rol: Rol): boolean {
  return ROLES_ANALITICA.includes(rol);
}

/** Reportes fiscales / contador (excluye cajero). */
export const ROLES_REPORTES_CONTADOR: Rol[] = ["admin", "gerente", "contador"];

export async function requireRolReportesContador(): Promise<UsuarioActual> {
  const usuario = await requireUsuarioActual();
  if (!ROLES_REPORTES_CONTADOR.includes(usuario.rol)) {
    redirect("/contabilidad/cierres");
  }
  return usuario;
}

export function puedeVerReportesContador(rol: Rol): boolean {
  return ROLES_REPORTES_CONTADOR.includes(rol);
}
