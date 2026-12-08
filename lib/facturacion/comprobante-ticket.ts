export type ComprobanteTicketItem = {
  cantidad: number;
  nombre: string;
  monto: number;
};

export type ComprobanteTicketData = {
  nombreComercial: string;
  ubicacion?: string;
  cedula?: string | null;
  numeroComprobante: string;
  fecha: string;
  origen: string;
  estado: string;
  items: ComprobanteTicketItem[];
  subtotal: number;
  servicio?: number | null;
  servicioEtiqueta?: string;
  /** IVA 13% adicional (factura electrónica). */
  iva?: number | null;
  ivaEtiqueta?: string;
  facturaElectronica?: boolean;
  total: number;
  medioPago: string;
  /** Desglose cuando el pago es mixto. */
  desglosePago?: { metodo: string; monto: number }[] | null;
  /** Nombre de quien pagó (cuentas separadas). */
  pagador?: string | null;
};

function esc(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function colon(n: number): string {
  return `\u20a1${n.toLocaleString("es-CR")}`;
}

/** HTML autocontenido para impresión térmica del comprobante (rollo 80 mm). */
export function buildComprobanteTicketHtml(ticket: ComprobanteTicketData): string {
  const itemsHtml = ticket.items
    .map(
      (item) => `<li class="item">
      <span class="nombre">${item.cantidad}x ${esc(item.nombre)}</span>
      <span class="monto">${esc(colon(item.monto))}</span>
    </li>`
    )
    .join("");

  const ubicacion = ticket.ubicacion ? `<p class="meta">${esc(ticket.ubicacion)}</p>` : "";
  const cedula = ticket.cedula ? `<p class="meta">${esc(ticket.cedula)}</p>` : "";
  const servicio =
    ticket.servicio != null && ticket.servicio > 0
      ? `<div class="fila"><span>${esc(ticket.servicioEtiqueta ?? "Servicio")}</span><span>${esc(colon(ticket.servicio))}</span></div>`
      : "";
  const iva =
    ticket.iva != null && ticket.iva > 0
      ? `<div class="fila"><span>${esc(ticket.ivaEtiqueta ?? "IVA (13%)")}</span><span>${esc(colon(ticket.iva))}</span></div>`
      : "";
  const pieTexto = ticket.facturaElectronica
    ? "Factura electrónica · IVA 13% incluido en el total."
    : "Precios con IVA incluido. Comprobante interno de cobro.";
  const desglose =
    ticket.desglosePago && ticket.desglosePago.length > 0
      ? ticket.desglosePago
          .map(
            (p) =>
              `<div class="fila"><span>↳ ${esc(p.metodo)}</span><span>${esc(colon(p.monto))}</span></div>`
          )
          .join("")
      : "";

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Comprobante ${esc(ticket.numeroComprobante)}</title>
  <style>
    @page { margin: 2mm 0; size: 80mm auto; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 80mm;
      background: #fff;
      color: #000;
      font-family: Arial, Helvetica, sans-serif;
    }
    .ticket {
      width: 72mm;
      margin: 0 auto;
      padding: 2mm 3mm 4mm;
      font-size: 12px;
      line-height: 1.35;
    }
    .titulo {
      text-align: center;
      font-size: 16px;
      font-weight: 700;
      margin: 0 0 2px;
    }
    .meta {
      text-align: center;
      font-size: 11px;
      margin: 0 0 2px;
    }
    .numero {
      text-align: center;
      font-size: 13px;
      font-weight: 700;
      margin: 6px 0 2px;
    }
    .sep {
      border: none;
      border-top: 1px dashed #000;
      margin: 6px 0;
    }
    ul.items {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .item {
      display: flex;
      justify-content: space-between;
      gap: 6px;
      margin: 0 0 4px;
      font-size: 12px;
    }
    .nombre { flex: 1; min-width: 0; }
    .monto { white-space: nowrap; font-variant-numeric: tabular-nums; }
    .totales { margin-top: 2px; }
    .fila {
      display: flex;
      justify-content: space-between;
      gap: 6px;
      margin: 2px 0;
      font-size: 12px;
    }
    .fila.total {
      font-weight: 700;
      font-size: 13px;
      margin-top: 4px;
    }
    .pie {
      text-align: center;
      font-size: 10px;
      margin: 8px 0 0;
    }
    .gracias {
      text-align: center;
      font-size: 13px;
      font-weight: 700;
      margin: 10px 0 0;
    }
  </style>
</head>
<body>
  <article class="ticket">
    <p class="titulo">${esc(ticket.nombreComercial)}</p>
    ${ubicacion}
    ${cedula}
    <p class="numero">Comprobante ${esc(ticket.numeroComprobante)}</p>
    ${
      ticket.pagador
        ? `<p class="meta"><strong>Pago: ${esc(ticket.pagador)}</strong></p>`
        : ""
    }
    <p class="meta">${esc(ticket.fecha)} · ${esc(ticket.origen)} · ${esc(ticket.estado)}</p>
    <hr class="sep" />
    <ul class="items">${itemsHtml}</ul>
    <hr class="sep" />
    <div class="totales">
      <div class="fila"><span>Subtotal</span><span>${esc(colon(ticket.subtotal))}</span></div>
      ${servicio}
      ${iva}
      <div class="fila total"><span>Total</span><span>${esc(colon(ticket.total))}</span></div>
      <div class="fila"><span>Pago</span><span>${esc(ticket.medioPago)}</span></div>
      ${desglose}
    </div>
    <p class="pie">${pieTexto}</p>
    <p class="gracias">Gracias por su compra</p>
  </article>
</body>
</html>`;
}
