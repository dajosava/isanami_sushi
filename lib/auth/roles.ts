/**
 * Roles de negocio de Isanami Sushi.
 * Se guardan en la tabla `usuarios.rol` y se reflejan en las policies RLS.
 */
export const ROLES = {
  ADMIN: "admin",
  GERENTE: "gerente",
  CAJERO: "cajero",
  MESERO: "mesero",
  COCINA: "cocina",
  CONTADOR: "contador",
} as const;

export type Rol = (typeof ROLES)[keyof typeof ROLES];

export const RUTAS_POR_ROL: Record<Rol, string[]> = {
  admin: ["*"],
  gerente: ["/pedidos", "/cocina", "/inventario", "/contabilidad", "/ventas", "/facturacion", "/analitica", "/asistencia", "/planilla", "/admin/mesas", "/acerca"],
  cajero: ["/pedidos", "/ventas", "/facturacion", "/asistencia", "/contabilidad", "/acerca"],
  mesero: ["/pedidos", "/asistencia", "/acerca"],
  cocina: ["/cocina", "/asistencia", "/acerca"],
  contador: ["/asistencia", "/contabilidad", "/analitica", "/planilla", "/acerca"],
};

export function puedeAcceder(rol: Rol, ruta: string): boolean {
  const permitidas = RUTAS_POR_ROL[rol] ?? [];
  if (permitidas.includes("*")) return true;
  return permitidas.some((r) => ruta.startsWith(r));
}
