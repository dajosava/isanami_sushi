"use client";

import {
  buildComandaTicketHtml,
  type ComandaTicketData,
} from "@/lib/cocina/comanda-ticket";

/** Abre un iframe oculto e imprime la comanda (papel térmico). */
export function imprimirComandaCocina(ticket: ComandaTicketData): void {
  if (typeof window === "undefined") return;
  if (!ticket.items?.length) return;

  const html = buildComandaTicketHtml(ticket);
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
      // Dar tiempo al diálogo de impresión antes de quitar el iframe
      window.setTimeout(cleanup, 1500);
    }
  };

  // Algunos navegadores disparan onload; otros ya tienen el doc listo
  if (iframe.contentDocument?.readyState === "complete") {
    window.setTimeout(triggerPrint, 50);
  } else {
    iframe.onload = () => window.setTimeout(triggerPrint, 50);
  }
}
