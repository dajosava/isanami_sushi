"use client";

import {
  buildComprobanteTicketHtml,
  type ComprobanteTicketData,
} from "@/lib/facturacion/comprobante-ticket";

/** Abre un iframe oculto e imprime el comprobante centrado en rollo térmico 80 mm. */
export function imprimirComprobante(ticket: ComprobanteTicketData): void {
  if (typeof window === "undefined") return;
  if (!ticket.items?.length && ticket.total <= 0) return;

  const html = buildComprobanteTicketHtml(ticket);
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText =
    "position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;";
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  const doc = iframe.contentDocument ?? win?.document;
  if (!doc || !win) {
    iframe.remove();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const cleanup = () => {
    try {
      iframe.remove();
    } catch {
      /* ignore */
    }
  };

  const triggerPrint = () => {
    try {
      win.focus();
      win.print();
    } finally {
      window.setTimeout(cleanup, 1500);
    }
  };

  if (iframe.contentDocument?.readyState === "complete") {
    window.setTimeout(triggerPrint, 50);
  } else {
    iframe.onload = () => window.setTimeout(triggerPrint, 50);
  }
}
