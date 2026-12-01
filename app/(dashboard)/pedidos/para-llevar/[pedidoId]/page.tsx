import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { MesaPedidoClient } from "@/components/pedidos/mesa-pedido-client";
import { getMenuActivo } from "@/lib/pedidos/cargar-menu";
import { cargarDatosArmadoPoke } from "@/lib/pedidos/cargar-armado";
import {
  PEDIDO_ITEMS_SELECT_BASICO,
  PEDIDO_ITEMS_SELECT_CON_MODS,
} from "@/lib/pedidos/pedido-items-select";
import { formatHoraCR } from "@/lib/utils";

export default async function ParaLlevarPedidoPage({
  params,
}: {
  params: { pedidoId: string };
}) {
  const supabase = createClient();
  const esNuevo = params.pedidoId === "nuevo";

  const [categorias, armado] = await Promise.all([getMenuActivo(), cargarDatosArmadoPoke()]);

  let pedidoActivo = null as {
    id: string;
    estado: string;
    tipo?: string;
    creado_en?: string;
    nombre_cliente?: string | null;
    pedido_items?: unknown;
  } | null;

  if (!esNuevo) {
    const conMods = await supabase
      .from("pedidos")
      .select(
        `id, estado, tipo, creado_en, nombre_cliente, pedido_items(${PEDIDO_ITEMS_SELECT_CON_MODS})`
      )
      .eq("id", params.pedidoId)
      .eq("tipo", "para_llevar")
      .is("mesa_id", null)
      .in("estado", ["abierto", "enviado", "en_preparacion", "servido"])
      .maybeSingle();

    pedidoActivo = conMods.error
      ? (
          await supabase
            .from("pedidos")
            .select(
              `id, estado, tipo, creado_en, nombre_cliente, pedido_items(${PEDIDO_ITEMS_SELECT_BASICO})`
            )
            .eq("id", params.pedidoId)
            .eq("tipo", "para_llevar")
            .is("mesa_id", null)
            .in("estado", ["abierto", "enviado", "en_preparacion", "servido"])
            .maybeSingle()
        ).data
      : conMods.data;

    if (!pedidoActivo) notFound();
  }

  const titulo = esNuevo
    ? "Nuevo pedido para llevar"
    : pedidoActivo!.nombre_cliente
      ? `Para llevar · ${pedidoActivo!.nombre_cliente}`
      : `Para llevar · ${formatHoraCR(pedidoActivo!.creado_en!)}`;

  return (
    <MesaPedidoClient
      tipo="para_llevar"
      titulo={titulo}
      volverHref="/pedidos"
      categorias={categorias}
      pedidoActivo={pedidoActivo as never}
      catalogoModificadores={armado.catalogo}
      reglasPorProducto={armado.reglasPorProducto}
    />
  );
}
