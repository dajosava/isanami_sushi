import { createClient } from "@/lib/supabase/server";
import { MesaPedidoClient } from "@/components/pedidos/mesa-pedido-client";
import { getMenuActivo } from "@/lib/pedidos/cargar-menu";
import { cargarDatosArmadoPoke } from "@/lib/pedidos/cargar-armado";
import {
  PEDIDO_ITEMS_SELECT_BASICO,
  PEDIDO_ITEMS_SELECT_CON_MODS,
} from "@/lib/pedidos/pedido-items-select";

export default async function TomarPedidoPage({ params }: { params: { mesaId: string } }) {
  const supabase = createClient();

  const [{ data: mesa }, categorias, armado] = await Promise.all([
    supabase.from("mesas").select("id, numero, estado").eq("id", params.mesaId).single(),
    getMenuActivo(),
    cargarDatosArmadoPoke(),
  ]);

  const conMods = await supabase
    .from("pedidos")
    .select(`id, estado, pedido_items(${PEDIDO_ITEMS_SELECT_CON_MODS})`)
    .eq("mesa_id", params.mesaId)
    .in("estado", ["abierto", "enviado", "en_preparacion", "servido"])
    .maybeSingle();

  const pedidoActivo = conMods.error
    ? (
        await supabase
          .from("pedidos")
          .select(`id, estado, pedido_items(${PEDIDO_ITEMS_SELECT_BASICO})`)
          .eq("mesa_id", params.mesaId)
          .in("estado", ["abierto", "enviado", "en_preparacion", "servido"])
          .maybeSingle()
      ).data
    : conMods.data;

  return (
    <MesaPedidoClient
      mesaId={params.mesaId}
      mesaNumero={mesa?.numero}
      categorias={categorias}
      pedidoActivo={pedidoActivo as never}
      catalogoModificadores={armado.catalogo}
      reglasPorProducto={armado.reglasPorProducto}
    />
  );
}
