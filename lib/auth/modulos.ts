import type { Rol } from "@/lib/auth/roles";

/** Claves de módulos del menú (sidebar). */
export const MODULOS_APP = [
  { id: "pedidos", label: "Pedidos", href: "/pedidos" },
  { id: "cocina", label: "Cocina", href: "/cocina" },
  { id: "ventas", label: "Ventas", href: "/ventas" },
  { id: "asistencia", label: "Asistencia", href: "/asistencia" },
  {
    id: "gestion-administrativa",
    label: "Gestión Administrativa",
    href: "/gestion-administrativa",
  },
  { id: "planilla", label: "Planilla", href: "/planilla" },
  { id: "inventario", label: "Inventario", href: "/inventario/insumos" },
  { id: "compras", label: "Compras y gastos", href: "/inventario/compras" },
  { id: "contabilidad", label: "Contabilidad", href: "/contabilidad/cierres" },
  { id: "analitica", label: "Analítica", href: "/analitica" },
  { id: "usuarios", label: "Usuarios", href: "/admin/usuarios" },
  { id: "mesas", label: "Mesas", href: "/admin/mesas" },
  { id: "menu", label: "Menú", href: "/admin/menu" },
  { id: "configuracion", label: "Configuración", href: "/admin/configuracion" },
  { id: "acerca", label: "Acerca de", href: "/acerca" },
] as const;

export type ModuloId = (typeof MODULOS_APP)[number]["id"];

const IDS = new Set<string>(MODULOS_APP.map((m) => m.id));

export function esModuloId(v: string): v is ModuloId {
  return IDS.has(v);
}

export function normalizarModulos(raw: unknown): ModuloId[] {
  if (!Array.isArray(raw)) return [];
  const out: ModuloId[] = [];
  for (const x of raw) {
    const s = String(x);
    if (esModuloId(s) && !out.includes(s)) out.push(s);
  }
  // Siempre disponibles para todo el personal
  if (!out.includes("asistencia")) out.push("asistencia");
  if (!out.includes("gestion-administrativa")) out.push("gestion-administrativa");
  if (!out.includes("acerca")) out.push("acerca");
  return out;
}

/** Módulos sugeridos según el rol (punto de partida editable). */
export function modulosPorDefectoRol(rol: Rol): ModuloId[] {
  switch (rol) {
    case "admin":
      return MODULOS_APP.map((m) => m.id);
    case "gerente":
      return [
        "pedidos",
        "cocina",
        "ventas",
        "asistencia",
        "gestion-administrativa",
        "planilla",
        "inventario",
        "compras",
        "contabilidad",
        "analitica",
        "mesas",
        "acerca",
      ];
    case "cajero":
      return ["pedidos", "ventas", "asistencia", "gestion-administrativa", "contabilidad", "acerca"];
    case "mesero":
      return ["pedidos", "asistencia", "gestion-administrativa", "acerca"];
    case "cocina":
      return ["cocina", "asistencia", "gestion-administrativa", "acerca"];
    case "contador":
      return [
        "asistencia",
        "gestion-administrativa",
        "contabilidad",
        "analitica",
        "planilla",
        "acerca",
      ];
    default:
      return ["asistencia", "gestion-administrativa", "acerca"];
  }
}

/** href del menú → id de módulo */
export function moduloIdDesdeHref(href: string): ModuloId | null {
  const hit = MODULOS_APP.find(
    (m) => href === m.href || href.startsWith(m.href + "/")
  );
  return hit?.id ?? null;
}
