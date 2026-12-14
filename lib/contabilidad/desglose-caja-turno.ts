import { createClient } from "@/lib/supabase/server";

export type GastoCajaItem = {
  id: string;
  total: number;
  concepto: string | null;
  categoria: string | null;
  proveedor: string | null;
  numeroFactura: string | null;
  fecha: string;
};

export type DesgloseCajaTurno = {
  turnoId: string;
  montoApertura: number;
  ingresosEfectivo: number;
  gastosCaja: number;
  montoEsperado: number;
  gastos: GastoCajaItem[];
};

function redondear2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Apertura + efectivo cobrado − gastos pagados con dinero de la caja. */
export async function cargarDesgloseCajaTurno(
  turnoId: string
): Promise<{ ok: true; desglose: DesgloseCajaTurno } | { ok: false; error: string }> {
  const supabase = createClient();

  const { data: turno, error: errorTurno } = await supabase
    .from("turnos_caja")
    .select("id, cajero_id, abierto_en, cerrado_en, monto_apertura")
    .eq("id", turnoId)
    .maybeSingle();

  if (errorTurno) return { ok: false as const, error: errorTurno.message };
  if (!turno) return { ok: false as const, error: "Turno no encontrado" };

  const desde = turno.abierto_en as string;
  const hasta = (turno.cerrado_en as string | null) ?? new Date().toISOString();
  const montoApertura = Number(turno.monto_apertura ?? 0);

  const [{ data: pagos }, { data: compras }] = await Promise.all([
    supabase
      .from("pagos")
      .select("monto")
      .eq("recibido_por", turno.cajero_id)
      .in("metodo", ["efectivo", "mixto"])
      .gte("creado_en", desde)
      .lte("creado_en", hasta),
    supabase
      .from("compras")
      .select(
        "id, total, concepto, categoria_gasto, numero_factura_proveedor, pagado_desde_caja_en, proveedores(nombre)"
      )
      .eq("pagado_desde_caja", true)
      .not("pagado_desde_caja_en", "is", null)
      .gte("pagado_desde_caja_en", desde)
      .lte("pagado_desde_caja_en", hasta)
      .order("pagado_desde_caja_en", { ascending: true }),
  ]);

  const ingresosEfectivo = redondear2(
    (pagos ?? []).reduce((acc, p) => acc + Number(p.monto ?? 0), 0)
  );

  const gastos: GastoCajaItem[] = (compras ?? []).map((c) => {
    const prov = c.proveedores as
      | { nombre: string }
      | { nombre: string }[]
      | null;
    const nombreProv = Array.isArray(prov) ? prov[0]?.nombre : prov?.nombre;
    return {
      id: c.id as string,
      total: Number(c.total ?? 0),
      concepto: (c.concepto as string | null) ?? null,
      categoria: (c.categoria_gasto as string | null) ?? null,
      proveedor: nombreProv ?? null,
      numeroFactura: (c.numero_factura_proveedor as string | null) ?? null,
      fecha: String(c.pagado_desde_caja_en),
    };
  });

  const gastosCaja = redondear2(gastos.reduce((acc, g) => acc + g.total, 0));
  const montoEsperado = redondear2(montoApertura + ingresosEfectivo - gastosCaja);

  return {
    ok: true as const,
    desglose: {
      turnoId,
      montoApertura,
      ingresosEfectivo,
      gastosCaja,
      montoEsperado,
      gastos,
    },
  };
}

/** Resumen ligero (sin lista) para varios turnos. */
export async function cargarResumenCajaTurnos(
  turnos: { id: string; cajero_id: string; abierto_en: string; cerrado_en: string | null }[]
): Promise<Record<string, { ingresosEfectivo: number; gastosCaja: number }>> {
  const out: Record<string, { ingresosEfectivo: number; gastosCaja: number }> = {};
  if (turnos.length === 0) return out;

  const supabase = createClient();
  const desde = turnos.reduce(
    (min, t) => (t.abierto_en < min ? t.abierto_en : min),
    turnos[0]!.abierto_en
  );
  const hasta = turnos.reduce((max, t) => {
    const h = t.cerrado_en ?? new Date().toISOString();
    return h > max ? h : max;
  }, turnos[0]!.cerrado_en ?? new Date().toISOString());

  const cajeroIds = [...new Set(turnos.map((t) => t.cajero_id))];

  const [{ data: pagos }, { data: compras }] = await Promise.all([
    supabase
      .from("pagos")
      .select("monto, recibido_por, creado_en")
      .in("recibido_por", cajeroIds)
      .in("metodo", ["efectivo", "mixto"])
      .gte("creado_en", desde)
      .lte("creado_en", hasta),
    supabase
      .from("compras")
      .select("total, pagado_desde_caja_en")
      .eq("pagado_desde_caja", true)
      .not("pagado_desde_caja_en", "is", null)
      .gte("pagado_desde_caja_en", desde)
      .lte("pagado_desde_caja_en", hasta),
  ]);

  for (const t of turnos) {
    const fin = t.cerrado_en ?? new Date().toISOString();
    const ingresosEfectivo = redondear2(
      (pagos ?? [])
        .filter(
          (p) =>
            p.recibido_por === t.cajero_id &&
            p.creado_en >= t.abierto_en &&
            p.creado_en <= fin
        )
        .reduce((acc, p) => acc + Number(p.monto ?? 0), 0)
    );
    const gastosCaja = redondear2(
      (compras ?? [])
        .filter(
          (c) =>
            c.pagado_desde_caja_en != null &&
            c.pagado_desde_caja_en >= t.abierto_en &&
            c.pagado_desde_caja_en <= fin
        )
        .reduce((acc, c) => acc + Number(c.total ?? 0), 0)
    );
    out[t.id] = { ingresosEfectivo, gastosCaja };
  }

  return out;
}
