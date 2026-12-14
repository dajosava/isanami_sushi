import { createClient } from "@/lib/supabase/server";
import { notFound } from "next/navigation";
import { formatColon, formatFechaHoraCR } from "@/lib/utils";
import { one } from "@/lib/relations";
import {
  aplicaServicioMesa,
  IVA_ELECTRONICA_ETIQUETA,
  servicioComprobante,
  SERVICIO_ETIQUETA,
  type TipoPedidoCuenta,
} from "@/lib/facturacion/calcular-cuenta";
import { getRestauranteConfig } from "@/lib/restaurante/config";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PrintButton } from "@/components/facturacion/print-button";
import type { ComprobanteTicketData } from "@/lib/facturacion/comprobante-ticket";

export default async function ComprobanteDetallePage({
  params,
  searchParams,
}: {
  params: { facturaId: string };
  searchParams?: { print?: string };
}) {
  const supabase = createClient();

  const selectConFlag =
        "id, numero_comprobante, fecha_emision, medio_pago, subtotal, total_impuesto, total_servicio, total_comprobante, estado, factura_electronica, factura_items(cantidad, precio_unitario, monto_total, productos(nombre)), pedidos(tipo, mesas(numero)), pagos(metodo, monto, referencia)";
  const selectSinFlag =
    "id, numero_comprobante, fecha_emision, medio_pago, subtotal, total_impuesto, total_servicio, total_comprobante, estado, factura_items(cantidad, precio_unitario, monto_total, productos(nombre)), pedidos(tipo, mesas(numero)), pagos(metodo, monto, referencia)";

  const [{ data: facturaRaw, error }, config] = await Promise.all([
    supabase.from("facturas").select(selectConFlag).eq("id", params.facturaId).maybeSingle(),
    getRestauranteConfig(),
  ]);

  const factura =
    error || !facturaRaw
      ? (
          await supabase
            .from("facturas")
            .select(selectSinFlag)
            .eq("id", params.facturaId)
            .maybeSingle()
        ).data
      : facturaRaw;

  if (!factura) notFound();

  let anulacion: {
    motivo: string;
    creado_en: string;
    anulado_por: string | null;
    usuarios?: { nombre: string } | { nombre: string }[] | null;
  } | null = null;

  if (factura.estado === "anulada") {
    const conUsuario = await supabase
      .from("factura_anulaciones")
      .select("motivo, creado_en, anulado_por, usuarios:anulado_por(nombre)")
      .eq("factura_id", params.facturaId)
      .order("creado_en", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!conUsuario.error && conUsuario.data) {
      anulacion = conUsuario.data;
    } else {
      const basico = await supabase
        .from("factura_anulaciones")
        .select("motivo, creado_en, anulado_por")
        .eq("factura_id", params.facturaId)
        .order("creado_en", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!basico.error && basico.data) anulacion = basico.data;
    }
  }

  const pedido = one(factura.pedidos);
  const tipoPedido = pedido?.tipo as TipoPedidoCuenta | undefined;
  const mesaNumero = one(pedido?.mesas)?.numero;
  const origen =
    tipoPedido === "para_llevar"
      ? "Para llevar"
      : mesaNumero != null
        ? `Mesa ${mesaNumero}`
        : "—";
  const pagosRows = Array.isArray(factura.pagos) ? factura.pagos : [];
  const pagador = (pagosRows[0]?.referencia as string | null) ?? null;
  const desglosePago =
    String(factura.medio_pago) === "mixto" && pagosRows.length > 1
      ? pagosRows.map((p) => ({
          metodo: String((p as { metodo?: string }).metodo ?? ""),
          monto: Number((p as { monto?: number }).monto ?? 0),
        }))
      : null;

  const aplicaServicio = aplicaServicioMesa(tipoPedido, mesaNumero);
  const servicio = servicioComprobante(Number(factura.subtotal), tipoPedido, {
    mesaNumero,
    totalServicioDb:
      "total_servicio" in factura ? Number(factura.total_servicio) : undefined,
  });

  const facturaElectronica = Boolean(
    "factura_electronica" in factura && factura.factura_electronica
  );
  const iva =
    facturaElectronica && Number(factura.total_impuesto) > 0
      ? Number(factura.total_impuesto)
      : null;

  const ubicacionParts = [config?.canton, config?.provincia].filter(Boolean);
  const ticket: ComprobanteTicketData = {
    nombreComercial: config?.nombre_comercial ?? "Isanami Sushi",
    ubicacion: ubicacionParts.length ? ubicacionParts.join(", ") : undefined,
    cedula: config?.cedula_juridica ?? null,
    numeroComprobante: factura.numero_comprobante,
    fecha: formatFechaHoraCR(factura.fecha_emision),
    origen,
    estado: factura.estado,
    items: (factura.factura_items ?? []).map((item) => ({
      cantidad: Number(item.cantidad),
      nombre: one(item.productos)?.nombre ?? "Producto",
      monto: Number(item.monto_total),
    })),
    subtotal: Number(factura.subtotal),
    servicio: aplicaServicio ? servicio : null,
    servicioEtiqueta: SERVICIO_ETIQUETA,
    iva,
    ivaEtiqueta: IVA_ELECTRONICA_ETIQUETA,
    facturaElectronica,
    total: Number(factura.total_comprobante),
    medioPago: String(factura.medio_pago ?? ""),
    desglosePago,
    pagador,
  };

  return (
    <div className="ticket-print-root mx-auto max-w-lg">
      <div className="mb-4 flex justify-end print:hidden">
        <PrintButton ticket={ticket} autoPrint={searchParams?.print === "1"} />
      </div>

      <Card className="ticket-print-root print:rounded-none print:border-0 print:bg-white print:shadow-none">
        <CardHeader className="print:hidden">
          <CardTitle>Comprobante {factura.numero_comprobante}</CardTitle>
        </CardHeader>
        <CardContent className="ticket-print-root print:bg-white print:p-0">
          <article className="ticket-termico p-2">
            <div className="mb-6 text-center print:mb-3">
              <h1 className="font-display text-2xl text-sumi-900">
                {config?.nombre_comercial ?? "Isanami Sushi"}
              </h1>
              <p className="text-sm text-sumi-700">
                {config?.canton}, {config?.provincia}
                {config?.cedula_juridica ? ` · ${config.cedula_juridica}` : ""}
              </p>
              <p className="mt-2 text-sm font-medium">
                Comprobante {factura.numero_comprobante}
              </p>
              {pagador ? (
                <p className="text-sm font-medium text-sumi-800">Pago: {pagador}</p>
              ) : null}
              <p className="text-xs text-sumi-700">
                {formatFechaHoraCR(factura.fecha_emision)} · {origen} ·{" "}
                {factura.estado}
              </p>
            </div>

            {factura.estado === "anulada" ? (
              <div className="mb-4 rounded-md border border-vermillion/40 bg-vermillion/10 px-3 py-2 text-sm text-sumi-900 print:border print:border-black print:bg-transparent">
                <p className="font-semibold uppercase tracking-wide text-vermillion print:text-black">
                  Comprobante anulado
                </p>
                {anulacion ? (
                  <>
                    <p className="mt-1">
                      <span className="font-medium">Motivo: </span>
                      {anulacion.motivo}
                    </p>
                    <p className="mt-1 text-xs text-sumi-700">
                      {formatFechaHoraCR(anulacion.creado_en)}
                      {one(anulacion.usuarios)?.nombre
                        ? ` · ${one(anulacion.usuarios)?.nombre}`
                        : ""}
                    </p>
                  </>
                ) : (
                  <p className="mt-1 text-xs text-sumi-700">
                    Sin detalle de motivo registrado.
                  </p>
                )}
              </div>
            ) : null}

            <ul className="mb-4 space-y-2 text-sm print:mb-2 print:space-y-1">
              {(factura.factura_items ?? []).map((item, i) => (
                <li key={i} className="flex justify-between gap-4 print:gap-2">
                  <span>
                    {item.cantidad}x {one(item.productos)?.nombre}
                  </span>
                  <span>{formatColon(Number(item.monto_total))}</span>
                </li>
              ))}
            </ul>

            <div className="space-y-1 border-t border-washi-200 pt-3 text-sm">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatColon(Number(factura.subtotal))}</span>
              </div>
              {aplicaServicio ? (
                <div className="flex justify-between">
                  <span>{SERVICIO_ETIQUETA}</span>
                  <span>{formatColon(servicio)}</span>
                </div>
              ) : null}
              {iva != null ? (
                <div className="flex justify-between">
                  <span>{IVA_ELECTRONICA_ETIQUETA}</span>
                  <span>{formatColon(iva)}</span>
                </div>
              ) : null}
              <div className="flex justify-between font-medium">
                <span>Total</span>
                <span>{formatColon(Number(factura.total_comprobante))}</span>
              </div>
              <div className="flex justify-between capitalize">
                <span>Pago</span>
                <span>{factura.medio_pago}</span>
              </div>
              {desglosePago?.map((p, i) => (
                <div key={i} className="flex justify-between capitalize text-sumi-700">
                  <span>↳ {p.metodo}</span>
                  <span>{formatColon(p.monto)}</span>
                </div>
              ))}
            </div>

            <p className="mt-4 text-center text-xs text-sumi-700">
              {facturaElectronica
                ? "Factura electrónica · IVA 13% incluido en el total."
                : "Precios con IVA incluido. Comprobante interno de cobro."}
            </p>
            <p className="mt-3 text-center text-sm font-semibold text-sumi-900">
              Gracias por su compra
            </p>
          </article>
        </CardContent>
      </Card>
    </div>
  );
}
