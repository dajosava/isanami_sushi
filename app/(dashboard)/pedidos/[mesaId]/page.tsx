import { createClient } from "@/lib/supabase/server";
import { MesaPedidoClient } from "@/components/pedidos/mesa-pedido-client";
import { getMenuActivo } from "@/lib/pedidos/cargar-menu";
import { cargarDatosArmadoPoke } from "@/lib/pedidos/cargar-armado";
import {
  PEDIDO_ITEMS_SELECT_BASICO,
  PEDIDO_ITEMS_SELECT_CON_MODS,
} from "@/lib/pedidos/pedido-items-select";
import { LiberarMesaButton } from "@/components/pedidos/liberar-mesa-button";
import { sincronizarEstadosMesas } from "@/lib/pedidos/sincronizar-mesas";

export default async function TomarPedidoPage({ params }: { params: { mesaId: string } }) {
  await sincronizarEstadosMesas();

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

  const items = (pedidoActivo?.pedido_items as unknown[] | null | undefined) ?? [];
  const mesaFantasma =
    (mesa?.estado === "ocupada" || mesa?.estado === "en_cuenta") &&
    (!pedidoActivo || items.length === 0);

  return (
    <div>
      {mesaFantasma ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-gold/30 bg-washi/10 px-4 py-3">
          <p className="text-sm text-washi/85">
            Mesa {mesa?.numero} figura ocupada pero no tiene pedido activo (suele pasar al anular
            en Ventas). Podés liberarla aquí.
          </p>
          <LiberarMesaButton mesaId={params.mesaId} mesaNumero={mesa?.numero} />
        </div>
      ) : null}

      <MesaPedidoClient
        mesaId={params.mesaId}
        mesaNumero={mesa?.numero}
        categorias={categorias}
        pedidoActivo={pedidoActivo as never}
        catalogoModificadores={armado.catalogo}
        reglasPorProducto={armado.reglasPorProducto}
      />
    </div>
  );
}
