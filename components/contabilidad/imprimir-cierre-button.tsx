"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { obtenerPdfCierreDiario } from "@/actions/cierres.actions";

export function ImprimirCierreButton({ cierreId }: { cierreId: string }) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  function imprimir() {
    startTransition(async () => {
      const result = await obtenerPdfCierreDiario(cierreId);
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      window.open(result.pdfUrl, "_blank", "noopener,noreferrer");
    });
  }

  return (
    <Button type="button" variant="secondary" className="mt-3 w-full" disabled={pending} onClick={imprimir}>
      {pending ? "Preparando…" : "Imprimir / PDF"}
    </Button>
  );
}
