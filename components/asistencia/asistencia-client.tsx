"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { LoadingOverlay } from "@/components/ui/page-loader";
import {
  formatearDuracion,
  minutosTrabajados,
} from "@/lib/planilla/horas";
import { marcarMiPlanilla } from "@/actions/planilla.actions";

export interface RegistroAsistenciaHoy {
  horaEntrada: string | null;
  horaSalida: string | null;
}

function normalizarHora(valor: string | null | undefined) {
  if (valor == null) return "";
  const h = String(valor).trim().slice(0, 5);
  if (!h || h === "null" || h === "undefined") return "";
  return h;
}

export function AsistenciaClient({
  nombreUsuario,
  fechaHoy,
  registroHoy,
}: {
  nombreUsuario: string;
  fechaHoy: string;
  registroHoy: RegistroAsistenciaHoy | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  const entrada = normalizarHora(registroHoy?.horaEntrada);
  const salida = normalizarHora(registroHoy?.horaSalida);
  const yaTieneEntrada = entrada.length > 0;
  const yaTieneSalida = salida.length > 0;
  const minutos = minutosTrabajados(
    yaTieneEntrada ? registroHoy?.horaEntrada : null,
    yaTieneSalida ? registroHoy?.horaSalida : null
  );

  function marcar(tipo: "entrada" | "salida") {
    if (tipo === "entrada" && yaTieneEntrada) return;
    if (tipo === "salida" && (!yaTieneEntrada || yaTieneSalida)) return;

    startTransition(async () => {
      const result = await marcarMiPlanilla({ tipo });
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast(
        tipo === "entrada"
          ? `Entrada marcada a las ${result.hora}`
          : `Salida marcada a las ${result.hora}`,
        "exito"
      );
      router.refresh();
    });
  }

  return (
    <>
      {pending ? <LoadingOverlay label="Marcando asistencia..." /> : null}

      <Card className="mx-auto max-w-lg">
        <CardHeader className="pb-2 pt-4">
          <CardTitle className="text-base">Mi asistencia de hoy</CardTitle>
          <p className="text-sm font-normal text-sumi-600">
            {nombreUsuario} · {fechaHoy}
          </p>
        </CardHeader>
        <CardContent className="space-y-4 pt-3">
          <dl className="grid grid-cols-3 gap-2 text-center text-sm">
            <div className="rounded-md border border-washi-200 bg-washi-50/70 px-2 py-3">
              <dt className="text-xs text-sumi-600">Entrada</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums text-sumi-900">
                {entrada || "—"}
              </dd>
            </div>
            <div className="rounded-md border border-washi-200 bg-washi-50/70 px-2 py-3">
              <dt className="text-xs text-sumi-600">Salida</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums text-sumi-900">
                {salida || "—"}
              </dd>
            </div>
            <div className="rounded-md border border-washi-200 bg-washi-50/70 px-2 py-3">
              <dt className="text-xs text-sumi-600">Horas</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums text-sumi-900">
                {formatearDuracion(minutos)}
              </dd>
            </div>
          </dl>

          <div className="flex flex-col gap-2 sm:flex-row">
            {!yaTieneEntrada ? (
              <Button
                type="button"
                className="min-h-11 flex-1 opacity-100"
                onClick={() => marcar("entrada")}
                disabled={pending}
              >
                Marcar entrada
              </Button>
            ) : (
              <div className="flex min-h-11 flex-1 items-center justify-center rounded-md border border-wasabi-500/35 bg-wasabi-400/15 px-3 text-sm font-medium text-wasabi-500">
                Entrada registrada · {entrada}
              </div>
            )}

            {yaTieneEntrada && !yaTieneSalida ? (
              <Button
                type="button"
                variant="secondary"
                className="min-h-11 flex-1 opacity-100"
                onClick={() => marcar("salida")}
                disabled={pending}
              >
                Marcar salida
              </Button>
            ) : yaTieneSalida ? (
              <div className="flex min-h-11 flex-1 items-center justify-center rounded-md border border-wasabi-500/35 bg-wasabi-400/15 px-3 text-sm font-medium text-wasabi-500">
                Salida registrada · {salida}
              </div>
            ) : (
              <Button
                type="button"
                variant="secondary"
                className="min-h-11 flex-1"
                disabled
              >
                Marcar salida
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </>
  );
}
