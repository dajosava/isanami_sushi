import { createClient } from "@/lib/supabase/server";
import { PedidosMesasClient } from "@/components/pedidos/pedidos-mesas-client";
import { SectionTitle } from "@/components/ui/section-title";
import { sincronizarEstadosMesas } from "@/lib/pedidos/sincronizar-mesas";

export default async function PedidosPage() {
  const supabase = createClient();

  // Libera mesas ocupadas sin pedido activo (p. ej. tras un cobro que no actualizó la mesa)
  await sincronizarEstadosMesas(supabase);

  const [{ data: mesas }, { data: pedidosParaLlevar }] = await Promise.all([
    supabase.from("mesas").select("id, numero, zona, capacidad, estado").order("numero"),
    supabase
      .from("pedidos")
      .select("id, estado, creado_en, nombre_cliente, pedido_items(count)")
      .eq("tipo", "para_llevar")
      .is("mesa_id", null)
      .in("estado", ["abierto", "enviado", "en_preparacion", "servido"])
      .order("creado_en", { ascending: false }),
  ]);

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
      <PedidosMesasClient mesas={mesas ?? []} pedidosParaLlevar={paraLlevar} />
    </div>
  );
}
