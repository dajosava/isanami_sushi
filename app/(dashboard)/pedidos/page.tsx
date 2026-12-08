import { createClient } from "@/lib/supabase/server";
import { PedidosMesasClient } from "@/components/pedidos/pedidos-mesas-client";
import { SectionTitle } from "@/components/ui/section-title";
import { sincronizarEstadosMesas } from "@/lib/pedidos/sincronizar-mesas";

export default async function PedidosPage() {
  // Libera mesas fantasma (ocupada sin pedido con productos) tras anulaciones en ventas
  await sincronizarEstadosMesas();

  const supabase = createClient();

  const [{ data: mesas }, { data: pedidosActivos }, { data: pedidosParaLlevar }] = await Promise.all([
    supabase.from("mesas").select("id, numero, zona, capacidad, estado").order("numero"),
    supabase
      .from("pedidos")
      .select("mesa_id, pedido_items(id)")
      .not("mesa_id", "is", null)
      .in("estado", ["abierto", "enviado", "en_preparacion", "servido"]),
    supabase
      .from("pedidos")
      .select("id, estado, creado_en, nombre_cliente, pedido_items(count)")
      .eq("tipo", "para_llevar")
      .is("mesa_id", null)
      .in("estado", ["abierto", "enviado", "en_preparacion", "servido"])
      .order("creado_en", { ascending: false }),
  ]);

  const mesasConPedidoReal = new Set(
    (pedidosActivos ?? [])
      .filter((p) => ((p.pedido_items as { id: string }[] | null) ?? []).length > 0)
      .map((p) => p.mesa_id as string)
      .filter(Boolean)
  );

  // Estado visible según realidad (aunque el campo en DB aún diga ocupada)
  const mesasVista =
    mesas?.map((m) => ({
      ...m,
      estado: mesasConPedidoReal.has(m.id)
        ? m.estado === "libre"
          ? "ocupada"
          : m.estado
        : "libre",
    })) ?? [];

  const paraLlevar =
    pedidosParaLlevar?.map((pedido) => ({
      id: pedido.id,
      estado: pedido.estado,
      creadoEn: pedido.creado_en,
      nombreCliente: pedido.nombre_cliente,
      items: (pedido.pedido_items as { count: number }[] | null)?.[0]?.count ?? 0,
    })) ?? [];

  return (
    <div>
      <SectionTitle kanji="注文" title="Pedidos" className="mb-6" />
      <PedidosMesasClient mesas={mesasVista} pedidosParaLlevar={paraLlevar} />
    </div>
  );
}
