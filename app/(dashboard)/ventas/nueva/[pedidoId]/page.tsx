import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  FormularioCobro,
  type PagoParcialGuardado,
} from "@/components/facturacion/formulario-cobro";
import { calcularCuentaPedido, SERVICIO_ETIQUETA } from "@/lib/facturacion/calcular-cuenta";
import { formatColon } from "@/lib/utils";
import { one } from "@/lib/relations";

export default async function NuevoComprobantePage({ params }: { params: { pedidoId: string } }) {
  const supabase = createClient();

  const conMods = await supabase
    .from("pedidos")
    .select(
      "id, tipo, mesas(numero), pedido_items(id, cantidad, cantidad_cobrada, precio_unitario, productos(nombre, precio_venta), pedido_item_modificadores(tipo, nombre_snapshot, cantidad, precio_unitario))"
    )
    .eq("id", params.pedidoId)
    .single();

  const pedidoQuery = conMods.error
    ? await supabase
        .from("pedidos")
        .select(
          "id, tipo, mesas(numero), pedido_items(id, cantidad, cantidad_cobrada, precio_unitario, productos(nombre, precio_venta))"
        )
        .eq("id", params.pedidoId)
        .single()
    : conMods;

  // Si la columna cantidad_cobrada aún no existe en DB, reintentar sin ella
  const { data: pedido } = pedidoQuery.error
    ? await supabase
        .from("pedidos")
        .select(
          "id, tipo, mesas(numero), pedido_items(id, cantidad, precio_unitario, productos(nombre, precio_venta))"
        )
        .eq("id", params.pedidoId)
        .single()
    : pedidoQuery;

  const mesaNumero = one(pedido?.mesas)?.numero;
  const tipo = (pedido?.tipo ?? "salon") as "salon" | "para_llevar" | "delivery";
  const origen =
    tipo === "para_llevar" || mesaNumero == null ? "Para llevar" : `Mesa ${mesaNumero}`;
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
    const cantidadCobrada =
      "cantidad_cobrada" in item && item.cantidad_cobrada != null
        ? Number(item.cantidad_cobrada)
        : 0;
    return {
      id: item.id as string,
      cantidad: item.cantidad,
      cantidadCobrada,
      precioUnitario:
        precioCongelado != null && precioCongelado > 0
          ? precioCongelado
          : Number(producto?.precio_venta ?? 0),
      nombre: producto?.nombre ?? "Producto",
      detalle: detalleMods || undefined,
    };
  });

  const lineasPendientes = lineas
    .map((l) => ({
      ...l,
      cantidad: Math.max(0, l.cantidad - l.cantidadCobrada),
    }))
    .filter((l) => l.cantidad > 0);

  const { subtotal, servicio, aplicaServicio, total } = calcularCuentaPedido(
    lineasPendientes.map(({ cantidad, precioUnitario }) => ({ cantidad, precioUnitario })),
    tipo,
    mesaNumero
  );

  const { data: facturasPrevias } = await supabase
    .from("facturas")
    .select("id, numero_comprobante, medio_pago, total_comprobante, estado, pagos(metodo, monto, referencia)")
    .eq("pedido_id", params.pedidoId)
    .eq("estado", "cobrada")
    .order("fecha_emision", { ascending: true });

  const pagosPrevios: PagoParcialGuardado[] = (facturasPrevias ?? []).map((f) => {
    const pago = Array.isArray(f.pagos) ? f.pagos[0] : null;
    return {
      comprobanteId: f.id,
      numeroComprobante: f.numero_comprobante,
      etiqueta: (pago?.referencia as string | null) || f.numero_comprobante || "Pago",
      metodo: String(pago?.metodo ?? f.medio_pago ?? ""),
      monto: Number(pago?.monto ?? f.total_comprobante ?? 0),
      detalle: null,
    };
  });

  return (
    <Card className="mx-auto max-w-lg">
      <CardHeader>
        <CardTitle>{tituloCobro}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="mb-4 space-y-1 text-sm text-sumi-900">
          {lineas.map((linea) => {
            const pendiente = Math.max(0, linea.cantidad - linea.cantidadCobrada);
            const cobrado = linea.cantidadCobrada;
            return (
              <li key={linea.id} className="flex justify-between gap-3">
                <span>
                  {linea.cantidad}x {linea.nombre}
                  {linea.detalle ? (
                    <span className="mt-0.5 block text-xs text-sumi-600">{linea.detalle}</span>
                  ) : null}
                  {cobrado > 0 ? (
                    <span className="mt-0.5 block text-xs text-sumi-600">
                      Cobrado {cobrado} · pendiente {pendiente}
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0 text-sumi-800">
                  {formatColon(pendiente * linea.precioUnitario)}
                </span>
              </li>
            );
          })}
        </ul>

        <div className="space-y-1 border-t border-washi-200 pt-3 text-sm text-sumi-900">
          <div className="flex justify-between">
            <span>Subtotal pendiente</span>
            <span>{formatColon(subtotal)}</span>
          </div>
          {aplicaServicio ? (
            <div className="flex justify-between">
              <span>{SERVICIO_ETIQUETA}</span>
              <span>{formatColon(servicio)}</span>
            </div>
          ) : null}
          <div className="flex justify-between font-medium">
            <span>Total pendiente</span>
            <span>{formatColon(total)}</span>
          </div>
          <p className="pt-1 text-xs text-sumi-600">
            Precios con IVA incluido. Si marcás Factura electrónica se suma 13% de IVA al
            total.
          </p>
        </div>

        <FormularioCobro
          pedidoId={params.pedidoId}
          total={total}
          aplicaServicio={aplicaServicio}
          lineas={lineas}
          origen={origen}
          pagosPrevios={pagosPrevios}
        />
      </CardContent>
    </Card>
  );
}
