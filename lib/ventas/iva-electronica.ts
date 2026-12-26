import { createClient } from "@/lib/supabase/server";
import { rangoDiaCR } from "@/lib/contabilidad/rango-dia-cr";

/**
 * Suma el IVA realmente cobrado: solo comprobantes cobrados con
 * checkbox de factura electrónica (13%).
 */
export async function sumarIvaElectronicaPeriodo(
  desdeYYYYMMDD: string,
  hastaYYYYMMDD: string
): Promise<number> {
  const supabase = createClient();
  const { startIso } = rangoDiaCR(desdeYYYYMMDD);
  const { endIso } = rangoDiaCR(hastaYYYYMMDD);

  const { data, error } = await supabase
    .from("facturas")
    .select("total_impuesto")
    .eq("estado", "cobrada")
    .eq("factura_electronica", true)
    .gt("total_impuesto", 0)
    .gte("fecha_emision", startIso)
    .lte("fecha_emision", endIso);

  if (error) {
    // Columna aún no existe (migración 0042 pendiente)
    if (/factura_electronica/i.test(error.message)) return 0;
    return 0;
  }

  const total = (data ?? []).reduce((acc, row) => acc + Number(row.total_impuesto ?? 0), 0);
  return Math.round((total + Number.EPSILON) * 100) / 100;
}

/** Suma el 10% de servicio cobrado en el periodo (mesa). */
export async function sumarServicioPeriodo(
  desdeYYYYMMDD: string,
  hastaYYYYMMDD: string
): Promise<number> {
  const supabase = createClient();
  const { startIso } = rangoDiaCR(desdeYYYYMMDD);
  const { endIso } = rangoDiaCR(hastaYYYYMMDD);

  const { data, error } = await supabase
    .from("facturas")
    .select("total_servicio")
    .eq("estado", "cobrada")
    .gte("fecha_emision", startIso)
    .lte("fecha_emision", endIso);

  if (error) return 0;

  const total = (data ?? []).reduce((acc, row) => acc + Number(row.total_servicio ?? 0), 0);
  return Math.round((total + Number.EPSILON) * 100) / 100;
}
