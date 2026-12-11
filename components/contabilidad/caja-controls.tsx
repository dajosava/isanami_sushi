"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { abrirTurnoCaja, cerrarTurnoCaja, generarCierreDiario } from "@/actions/cierres.actions";

export function CajaControls({ turnoAbiertoId }: { turnoAbiertoId: string | null }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [montoApertura, setMontoApertura] = useState("");
  const [montoContado, setMontoContado] = useState("");

  function abrir(e: React.FormEvent) {
    e.preventDefault();
    const monto = Number(montoApertura);
    if (!Number.isFinite(monto) || monto < 0 || montoApertura.trim() === "") {
      toast("Indica el monto de apertura", "peligro");
      return;
    }
    startTransition(async () => {
      const result = await abrirTurnoCaja(monto);
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast("Turno abierto", "exito");
      setMontoApertura("");
      router.refresh();
    });
  }

  function cerrar(e: React.FormEvent) {
    e.preventDefault();
    if (!turnoAbiertoId) return;
    const monto = Number(montoContado);
    if (!Number.isFinite(monto) || monto < 0 || montoContado.trim() === "") {
      toast("Indica el monto contado", "peligro");
      return;
    }
    startTransition(async () => {
      const result = await cerrarTurnoCaja({
        turnoId: turnoAbiertoId,
        montoContado: monto,
      });
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast(`Turno cerrado. Diferencia: ${result.diferencia}`, "exito");
      setMontoContado("");
      router.refresh();
    });
  }

  function cierreDiario() {
    if (turnoAbiertoId) {
      toast("Primero cerrá la caja (turno) y después generá el cierre diario.", "peligro");
      return;
    }
    startTransition(async () => {
      const result = await generarCierreDiario();
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast("Cierre diario generado. PDF guardado.", "exito");
      router.refresh();
    });
  }

  return (
    <div className="mb-6 grid gap-3 lg:grid-cols-3">
      {!turnoAbiertoId ? (
        <Card>
          <CardHeader>
            <CardTitle>Abrir turno</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={abrir} className="space-y-3">
              <Input
                type="number"
                min={0}
                step="1"
                value={montoApertura}
                onChange={(e) => setMontoApertura(e.target.value)}
                placeholder="Monto de apertura en ₡"
              />
              <Button type="submit" disabled={pending}>
                Abrir caja
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Cerrar turno</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={cerrar} className="space-y-3">
              <Input
                type="number"
                min={0}
                step="1"
                value={montoContado}
                onChange={(e) => setMontoContado(e.target.value)}
                placeholder="Monto contado en ₡"
              />
              <Button type="submit" disabled={pending}>
                Cerrar caja
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Cierre diario</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-sumi-700">
            Requiere caja cerrada. Genera el resumen del día y guarda un PDF.
          </p>
          <Button
            type="button"
            variant="secondary"
            disabled={pending || Boolean(turnoAbiertoId)}
            onClick={cierreDiario}
          >
            Generar cierre de hoy
          </Button>
          {turnoAbiertoId ? (
            <p className="text-xs text-sumi-700">Cerrá el turno abierto para habilitar esta opción.</p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
