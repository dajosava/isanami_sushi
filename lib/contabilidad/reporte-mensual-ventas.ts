import { createClient } from "@/lib/supabase/server";
import { rangoDiaCR } from "@/lib/contabilidad/rango-dia-cr";
import type { ReporteContadorMensual } from "@/lib/contabilidad/reportes-contador";

function redondear2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Recalcula servicio 10% e IVA real (solo factura electrónica) del mes.
 * Así el reporte no depende de total_impuesto legado sin checkbox.
 */
export async function aplicarVentasRealesReporteMensual(
  reporte: ReporteContadorMensual
): Promise<ReporteContadorMensual> {
  const supabase = createClient();
  const { startIso } = rangoDiaCR(reporte.periodo.desde);
  const { endIso } = rangoDiaCR(reporte.periodo.hasta);

  const { data, error } = await supabase
    .from("facturas")
    .select("total_servicio, total_impuesto, factura_electronica")
    .eq("estado", "cobrada")
    .gte("fecha_emision", startIso)
    .lte("fecha_emision", endIso);

  if (error) return reporte;

  let servicio = 0;
  let iva = 0;
  let numIva = 0;

  for (const f of data ?? []) {
    servicio += Number(f.total_servicio ?? 0);
    const esElectronica = Boolean(
      "factura_electronica" in f && f.factura_electronica
    );
    const impuesto = Number(f.total_impuesto ?? 0);
    if (esElectronica && impuesto > 0) {
      iva += impuesto;
      numIva += 1;
    }
  }

  const servicio10 = redondear2(servicio);
  const ivaCobrado = redondear2(iva);
  const ivaPagado = reporte.resultado.iva_pagado;

  return {
    ...reporte,
    ventas: {
      ...reporte.ventas,
      servicio_10: servicio10,
      iva_cobrado: ivaCobrado,
      num_facturas_iva: numIva,
    },
    resultado: {
      ...reporte.resultado,
      iva_cobrado: ivaCobrado,
      diferencia_iva: redondear2(ivaCobrado - ivaPagado),
    },
  };
}
