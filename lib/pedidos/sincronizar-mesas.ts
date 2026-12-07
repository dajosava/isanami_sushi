import type { SupabaseClient } from "@supabase/supabase-js";

const ESTADOS_PEDIDO_ACTIVO = ["abierto", "enviado", "en_preparacion", "servido"] as const;

/**
 * Corrige mesas huérfanas: ocupada/en_cuenta sin pedido activo → libre,
 * y libre con pedido activo → ocupada.
 * También cierra pedidos activos sin ítems pendientes (p. ej. tras anular en contabilidad).
 */
export async function sincronizarEstadosMesas(supabase: SupabaseClient): Promise<void> {
  const [{ data: mesas }, { data: pedidosActivos }] = await Promise.all([
    supabase.from("mesas").select("id, estado"),
    supabase
      .from("pedidos")
      .select("id, mesa_id, estado, pedido_items(cantidad, cantidad_cobrada)")
      .not("mesa_id", "is", null)
      .in("estado", [...ESTADOS_PEDIDO_ACTIVO]),
  ]);

  if (!mesas?.length) return;

  const conPedidoReal = new Set<string>();
  const pedidosVacios: string[] = [];
  const mesasDeVacios: string[] = [];

  for (const pedido of pedidosActivos ?? []) {
    const mesaId = pedido.mesa_id as string | null;
    if (!mesaId) continue;

    const items = (pedido.pedido_items ?? []) as {
      cantidad: number;
      cantidad_cobrada?: number | null;
    }[];

    // Sin ítems, o todos ya cobrados / sin pendiente tras anulación
    const quedaPendiente =
      items.length > 0 &&
      items.some((i) => Number(i.cantidad_cobrada ?? 0) < Number(i.cantidad));

    if (!quedaPendiente) {
      pedidosVacios.push(pedido.id as string);
      mesasDeVacios.push(mesaId);
      continue;
    }

    conPedidoReal.add(mesaId);
  }

  if (pedidosVacios.length) {
    await supabase
      .from("pedidos")
      .update({ estado: "cerrado", cerrado_en: new Date().toISOString() })
      .in("id", pedidosVacios);
  }

  const liberar: string[] = [];
  const ocupar: string[] = [];

  for (const mesa of mesas) {
    const activa = conPedidoReal.has(mesa.id);
    if (activa && (mesa.estado === "libre" || mesa.estado === "reservada")) {
      ocupar.push(mesa.id);
    } else if (!activa && (mesa.estado === "ocupada" || mesa.estado === "en_cuenta")) {
      liberar.push(mesa.id);
    }
  }

  for (const mesaId of mesasDeVacios) {
    if (!conPedidoReal.has(mesaId) && !liberar.includes(mesaId)) {
      liberar.push(mesaId);
    }
  }

  if (liberar.length) {
    await supabase.from("mesas").update({ estado: "libre" }).in("id", liberar);
  }
  if (ocupar.length) {
    await supabase.from("mesas").update({ estado: "ocupada" }).in("id", ocupar);
  }
}
