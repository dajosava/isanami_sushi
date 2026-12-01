/** Select de ítems con modificadores (migración 0035). */
export const PEDIDO_ITEMS_SELECT_CON_MODS =
  "id, cantidad, notas, estado_cocina, precio_unitario, productos(nombre, precio_venta), pedido_item_modificadores(tipo, nombre_snapshot, cantidad, precio_unitario)";

/** Fallback si aún no existe pedido_item_modificadores. */
export const PEDIDO_ITEMS_SELECT_BASICO =
  "id, cantidad, notas, estado_cocina, precio_unitario, productos(nombre, precio_venta)";
