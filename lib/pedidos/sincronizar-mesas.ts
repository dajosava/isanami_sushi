import { createServiceRoleClient } from "@/lib/supabase/server";

const ESTADOS_PEDIDO_ACTIVO = ["abierto", "enviado", "en_preparacion", "servido"] as const;

/**
 * Corrige mesas/pedidos fantasma tras cobros o anulaciones en ventas.
 * Usa service role para no quedar bloqueado por RLS.
 */
export async function sincronizarEstadosMesas(): Promise<void> {
  try {
    const supabase = createServiceRoleClient();

    const [{ data: mesas }, { data: pedidosActivos }] = await Promise.all([
      supabase.from("mesas").select("id, numero, estado"),
      supabase
        .from("pedidos")
        .select("id, mesa_id, estado, pedido_items(id, cantidad)")
        .not("mesa_id", "is", null)
        .in("estado", [...ESTADOS_PEDIDO_ACTIVO]),
    ]);

    if (!mesas?.length) return;

    const conPedidoReal = new Set<string>();
    const pedidosACerrar: string[] = [];

    for (const pedido of pedidosActivos ?? []) {
      const mesaId = pedido.mesa_id as string | null;
      if (!mesaId) continue;

      const items = (pedido.pedido_items ?? []) as { id: string; cantidad: number }[];
      // Pedido activo sin productos = fantasma (p. ej. tras anular en ventas)
      if (!items.length) {
        pedidosACerrar.push(pedido.id as string);
        continue;
      }

      conPedidoReal.add(mesaId);
    }

    if (pedidosACerrar.length) {
      await supabase
        .from("pedidos")
        .update({ estado: "cerrado", cerrado_en: new Date().toISOString() })
        .in("id", pedidosACerrar);
    }

    const liberar: string[] = [];
    const ocupar: string[] = [];

    for (const mesa of mesas) {
      const activa = conPedidoReal.has(mesa.id);
      if (activa && mesa.estado !== "ocupada" && mesa.estado !== "en_cuenta") {
        ocupar.push(mesa.id);
      } else if (!activa && mesa.estado !== "libre" && mesa.estado !== "reservada") {
        liberar.push(mesa.id);
      }
    }

    if (liberar.length) {
      await supabase.from("mesas").update({ estado: "libre" }).in("id", liberar);
    }
    if (ocupar.length) {
      await supabase.from("mesas").update({ estado: "ocupada" }).in("id", ocupar);
    }
  } catch {
    // No tumbar la página de pedidos si falla la sync
  }
}

/** Libera una mesa concreta y cierra cualquier pedido activo asociado. */
export async function liberarMesaForzada(
  mesaId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const supabase = createServiceRoleClient();

    const { data: pedidos } = await supabase
      .from("pedidos")
      .select("id")
      .eq("mesa_id", mesaId)
      .in("estado", [...ESTADOS_PEDIDO_ACTIVO]);

    const ids = (pedidos ?? []).map((p) => p.id as string);

    if (ids.length) {
      await supabase
        .from("pedidos")
        .update({ estado: "cerrado", cerrado_en: new Date().toISOString() })
        .in("id", ids);

      await supabase
        .from("comandas")
        .update({ estado: "anulada" })
        .in("pedido_id", ids)
        .neq("estado", "lista");
    }

    const { error } = await supabase.from("mesas").update({ estado: "libre" }).eq("id", mesaId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "No se pudo liberar la mesa",
    };
  }
}
