"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { liberarMesa } from "@/actions/pedidos.actions";
import { useNavigationLoading } from "@/components/providers/navigation-progress";

export function LiberarMesaButton({
  mesaId,
  mesaNumero,
}: {
  mesaId: string;
  mesaNumero?: number | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const { start: startNav } = useNavigationLoading();
  const [pending, startTransition] = useTransition();

  function onLiberar() {
    const ok = window.confirm(
      `¿Liberar mesa ${mesaNumero ?? ""}? Se cerrarán pedidos fantasma y quedará libre.`
    );
    if (!ok) return;

    startTransition(async () => {
      const result = await liberarMesa(mesaId);
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast("Mesa liberada", "exito");
      startNav("Cargando pedidos...");
      router.push("/pedidos");
      router.refresh();
    });
  }

  return (
    <Button type="button" variant="secondary" disabled={pending} onClick={onLiberar}>
      {pending ? "Liberando..." : "Liberar mesa"}
    </Button>
  );
}
