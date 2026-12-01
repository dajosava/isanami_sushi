import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormularioCobro } from "@/components/facturacion/formulario-cobro";
import { calcularCuentaPedido, SERVICIO_ETIQUETA } from "@/lib/facturacion/calcular-cuenta";
import { formatColon } from "@/lib/utils";
import { one } from "@/lib/relations";

export default async function NuevoComprobantePage({ params }: { params: { pedidoId: string } }) {
  const supabase = createClient();

  const conMods = await supabase
    .from("pedidos")
    .select(
      "id, tipo, mesas(numero), pedido_items(id, cantidad, precio_unitario, productos(nombre, precio_venta), pedido_item_modificadores(tipo, nombre_snapshot, cantidad, precio_unitario))"
    )
    .eq("id", params.pedidoId)
    .single();

  const { data: pedido } = conMods.error
    ? await supabase
        .from("pedidos")
        .select(
          "id, tipo, mesas(numero), pedido_items(id, cantidad, precio_unitario, productos(nombre, precio_venta))"
        )
        .eq("id", params.pedidoId)
        .single()
    : conMods;

  const mesaNumero = one(pedido?.mesas)?.numero;
  const tipo = (pedido?.tipo ?? "salon") as "salon" | "para_llevar" | "delivery";
  const tituloCobro =
    tipo === "para_llevar" || mesaNumero == null
      ? "Cobrar pedido para llevar"
      : `Cobrar mesa ${mesaNumero}`;

  const items = pedido?.pedido_items ?? [];
  const lineas = items.map((item) => {
    const producto = one(item.productos);
    const precioCongelado = item.precio_unitario != null ? Number(item.precio_unitario) : null;
    const mods = (
      "pedido_item_modificadores" in item ? (item.pedido_item_modificadores ?? []) : []
    ) as {
      tipo: string;
      nombre_snapshot: string;
      cantidad: number;
      precio_unitario?: number;
    }[];
    const detalleMods = mods
      .map((m) => `${m.nombre_snapshot}${(m.cantidad ?? 1) > 1 ? ` ×${m.cantidad}` : ""}`)
      .join(", ");
    return {
      id: item.id as string,
      cantidad: item.cantidad,
      precioUnitario:
        precioCongelado != null && precioCongelado > 0
          ? precioCongelado
          : Number(producto?.precio_venta ?? 0),
      nombre: producto?.nombre ?? "Producto",
      detalle: detalleMods || undefined,
    };
  });

  const { subtotal, servicio, aplicaServicio, total } = calcularCuentaPedido(
    lineas.map(({ cantidad, precioUnitario }) => ({ cantidad, precioUnitario })),
    tipo,
    mesaNumero
  );

  return (
    <Card className="mx-auto max-w-lg">
      <CardHeader>
        <CardTitle>{tituloCobro}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="mb-4 space-y-1 text-sm text-sumi-900">
          {lineas.map((linea) => (
            <li key={linea.id} className="flex justify-between gap-3">
              <span>
                {linea.cantidad}x {linea.nombre}
                {linea.detalle ? (
                  <span className="mt-0.5 block text-xs text-sumi-600">{linea.detalle}</span>
                ) : null}
              </span>
              <span className="shrink-0 text-sumi-800">
                {formatColon(linea.cantidad * linea.precioUnitario)}
              </span>
            </li>
          ))}
        </ul>

        <div className="space-y-1 border-t border-washi-200 pt-3 text-sm text-sumi-900">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>{formatColon(subtotal)}</span>
          </div>
          {aplicaServicio ? (
            <div className="flex justify-between">
              <span>{SERVICIO_ETIQUETA}</span>
              <span>{formatColon(servicio)}</span>
            </div>
          ) : null}
          <div className="flex justify-between font-medium">
            <span>Total</span>
            <span>{formatColon(total)}</span>
          </div>
          <p className="pt-1 text-xs text-sumi-600">Precios con IVA incluido.</p>
        </div>

        <FormularioCobro
          pedidoId={params.pedidoId}
          total={total}
          aplicaServicio={aplicaServicio}
          lineas={lineas}
        />
      </CardContent>
    </Card>
  );
}
