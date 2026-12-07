"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { imprimirComprobante } from "@/lib/facturacion/imprimir-comprobante-cliente";
import type { ComprobanteTicketData } from "@/lib/facturacion/comprobante-ticket";

export function PrintButton({
  ticket,
  autoPrint = false,
}: {
  ticket: ComprobanteTicketData;
  autoPrint?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const yaImprimio = useRef(false);

  function imprimir() {
    imprimirComprobante(ticket);
  }

  useEffect(() => {
    if (!autoPrint || yaImprimio.current) return;
    yaImprimio.current = true;

    const timer = window.setTimeout(() => {
      imprimirComprobante(ticket);
      // Quitar ?print=1 para que un F5 no vuelva a imprimir
      router.replace(pathname);
    }, 400);

    return () => window.clearTimeout(timer);
    // ticket se fija al montar la página del comprobante
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPrint, pathname, router]);

  return (
    <Button type="button" variant="secondary" onClick={imprimir}>
      Imprimir / PDF
    </Button>
  );
}
