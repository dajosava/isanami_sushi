"use client";

import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FacturaAcciones } from "@/components/facturacion/factura-acciones";
import { formatColon } from "@/lib/utils";

const ESTADO_TONO = { abierta: "info", cobrada: "exito", anulada: "peligro" } as const;

export interface ComprobanteRow {
  id: string;
  numero_comprobante: string;
  fecha_emision: string;
  total_comprobante: number;
  estado: string;
  medio_pago: string;
  pagos?: { metodo: string; monto: number }[] | null;
}

function textoMedioPago(c: ComprobanteRow) {
  const pagos = Array.isArray(c.pagos) ? c.pagos : [];
  const partes = pagos.filter(
    (p) => p.metodo === "efectivo" || p.metodo === "tarjeta" || p.metodo === "sinpe"
  );
  if (c.medio_pago === "mixto" && partes.length >= 2) {
    const etiqueta: Record<string, string> = {
      efectivo: "Efectivo",
      tarjeta: "Tarjeta",
      sinpe: "SINPE",
    };
    const detalle = partes
      .map((p) => `${etiqueta[p.metodo] ?? p.metodo} ${formatColon(Number(p.monto))}`)
      .join(" · ");
    return `Mixto · ${detalle}`;
  }
  if (c.medio_pago === "mixto") return "Mixto · sin desglose";
  return c.medio_pago;
}

export function FacturacionLista({ comprobantes }: { comprobantes: ComprobanteRow[] }) {
  if (comprobantes.length === 0) {
    return (
      <p className="p-4 text-sm text-sumi-700">
        No hay comprobantes en el rango de fechas seleccionado.
      </p>
    );
  }

  return (
    <>
      {/* ~10 filas visibles; el resto con scroll */}
      <div className="max-h-[36rem] space-y-3 overflow-y-auto p-4 md:hidden">
        {comprobantes.map((c) => (
          <Card key={c.id}>
            <CardHeader className="flex-row items-start justify-between gap-2 py-3">
              <div className="min-w-0">
                <CardTitle className="truncate text-base">{c.numero_comprobante}</CardTitle>
                <p className="mt-1 text-xs text-sumi-700">
                  {new Date(c.fecha_emision).toLocaleDateString("es-CR")} ·{" "}
                  <span className={c.medio_pago === "mixto" ? "" : "capitalize"}>
                    {textoMedioPago(c)}
                  </span>
                </p>
              </div>
              <Badge tono={ESTADO_TONO[c.estado as keyof typeof ESTADO_TONO] ?? "neutro"}>
                {c.estado}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-3 pt-0">
              <p className="text-lg font-semibold text-sumi-900">
                {formatColon(Number(c.total_comprobante))}
              </p>
              <FacturaAcciones facturaId={c.id} estado={c.estado} />
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="hidden max-h-[32rem] overflow-auto md:block">
        <table className="isanami-table w-full text-sm">
          <thead className="sticky top-0 z-20 text-left shadow-sm">
            <tr>
              <th className="sticky top-0 z-20 bg-washi-dim px-4 py-2">No. comprobante</th>
              <th className="sticky top-0 z-20 bg-washi-dim px-4 py-2">Fecha</th>
              <th className="sticky top-0 z-20 bg-washi-dim px-4 py-2">Medio de pago</th>
              <th className="sticky top-0 z-20 bg-washi-dim px-4 py-2">Total</th>
              <th className="sticky top-0 z-20 bg-washi-dim px-4 py-2">Estado</th>
              <th className="sticky top-0 z-20 bg-washi-dim px-4 py-2">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {comprobantes.map((c) => (
              <tr key={c.id} className="border-b border-washi-200 align-top">
                <td className="px-4 py-2 font-medium">{c.numero_comprobante}</td>
                <td className="px-4 py-2">
                  {new Date(c.fecha_emision).toLocaleDateString("es-CR")}
                </td>
                <td className={`px-4 py-2 ${c.medio_pago === "mixto" ? "" : "capitalize"}`}>
                  {textoMedioPago(c)}
                </td>
                <td className="px-4 py-2">{formatColon(Number(c.total_comprobante))}</td>
                <td className="px-4 py-2">
                  <Badge tono={ESTADO_TONO[c.estado as keyof typeof ESTADO_TONO] ?? "neutro"}>
                    {c.estado}
                  </Badge>
                </td>
                <td className="px-4 py-2">
                  <FacturaAcciones facturaId={c.id} estado={c.estado} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
