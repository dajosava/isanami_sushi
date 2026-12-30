import { createClient } from "@/lib/supabase/server";
import {
  sumarIvaElectronicaPeriodo,
  sumarServicioPeriodo,
} from "@/lib/ventas/iva-electronica";

export interface VentasKpis {
  ingresos_brutos: number;
  ingresos_netos: number;
  impuesto_total: number;
  num_ordenes: number;
  ticket_promedio: number;
  facturas_anuladas: number;
  /** 10% de servicio cobrado en mesa (total_servicio). */
  servicio_10: number;
}

export interface VentasPagoMetodo {
  metodo: string;
  total: number;
  transacciones: number;
}

export interface VentasMixtoParte {
  metodo: string;
  monto: number;
}

export interface VentasMixtoComprobante {
  id: string;
  numero: string;
  total: number;
  partes: VentasMixtoParte[];
  sinDesglose: boolean;
}

export interface VentasMixtoResumen {
  comprobantes: VentasMixtoComprobante[];
  efectivo: number;
  tarjeta: number;
  sinpe: number;
  sinDesglose: number;
  error?: string;
}

export interface VentasProductoRanking {
  producto_id: string;
  nombre: string;
  categoria?: string;
  cantidad: number;
  ingresos: number;
}

export interface ResumenVentas {
  kpis: VentasKpis;
  pagosMetodo: VentasPagoMetodo[];
  mixtos: VentasMixtoResumen;
  topProductos: VentasProductoRanking[];
  bajaRotacion: VentasProductoRanking[];
  error?: string;
}

const MIXTO_VACIO: VentasMixtoResumen = {
  comprobantes: [],
  efectivo: 0,
  tarjeta: 0,
  sinpe: 0,
  sinDesglose: 0,
};

function redondear2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Reparte el total del comprobante entre las partes, por si el pago trae vuelto. */
function partesAtribuidas(
  totalComprobante: number,
  pagos: { metodo: string; monto: number }[]
): VentasMixtoParte[] {
  const suma = pagos.reduce((acc, p) => acc + p.monto, 0);
  if (suma <= 0) return [];
  return pagos
    .filter((p) => p.metodo === "efectivo" || p.metodo === "tarjeta" || p.metodo === "sinpe")
    .map((p) => ({
      metodo: p.metodo,
      monto: redondear2(totalComprobante * (p.monto / suma)),
    }))
    .filter((p) => p.monto > 0);
}

async function cargarCobrosMixtos(desde: string, hasta: string): Promise<VentasMixtoResumen> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("facturas")
    .select("id, numero_comprobante, total_comprobante, medio_pago, pagos(metodo, monto)")
    .eq("estado", "cobrada")
    .eq("medio_pago", "mixto")
    .gte("fecha_emision", `${desde}T00:00:00-06:00`)
    .lte("fecha_emision", `${hasta}T23:59:59.999-06:00`)
    .order("fecha_emision", { ascending: false });

  if (error || !data) {
    return { ...MIXTO_VACIO, error: error?.message ?? "No se pudieron cargar los cobros mixtos" };
  }

  const resumen: VentasMixtoResumen = {
    comprobantes: [],
    efectivo: 0,
    tarjeta: 0,
    sinpe: 0,
    sinDesglose: 0,
  };

  for (const factura of data) {
    const pagosRaw = Array.isArray(factura.pagos) ? factura.pagos : [];
    const pagos = pagosRaw.map((p) => ({
      metodo: String((p as { metodo?: string }).metodo ?? ""),
      monto: Number((p as { monto?: number }).monto ?? 0),
    }));
    const total = Number(factura.total_comprobante ?? 0);
    const partes = partesAtribuidas(total, pagos);
    const sinDesglose = partes.length < 2;

    resumen.comprobantes.push({
      id: String(factura.id),
      numero: String(factura.numero_comprobante ?? ""),
      total,
      partes,
      sinDesglose,
    });

    if (sinDesglose) {
      resumen.sinDesglose = redondear2(resumen.sinDesglose + total);
      continue;
    }
    for (const parte of partes) {
      if (parte.metodo === "efectivo") resumen.efectivo = redondear2(resumen.efectivo + parte.monto);
      if (parte.metodo === "tarjeta") resumen.tarjeta = redondear2(resumen.tarjeta + parte.monto);
      if (parte.metodo === "sinpe") resumen.sinpe = redondear2(resumen.sinpe + parte.monto);
    }
  }

  return resumen;
}

function asKpis(raw: unknown): VentasKpis {
  const o = (raw ?? {}) as Record<string, unknown>;
  const ingresosBrutos = Number(o.ingresos_brutos ?? 0);
  return {
    ingresos_brutos: ingresosBrutos,
    ingresos_netos: Number(o.ingresos_netos ?? 0),
    impuesto_total: Number(o.impuesto_total ?? 0),
    num_ordenes: Number(o.num_ordenes ?? 0),
    ticket_promedio: Number(o.ticket_promedio ?? 0),
    facturas_anuladas: Number(o.facturas_anuladas ?? 0),
    servicio_10: 0,
  };
}

function asProductos(raw: unknown): VentasProductoRanking[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((row) => {
    const r = row as Record<string, unknown>;
    return {
      producto_id: String(r.producto_id ?? r.id ?? ""),
      nombre: String(r.nombre ?? "Producto"),
      categoria: r.categoria != null ? String(r.categoria) : undefined,
      cantidad: Number(r.cantidad ?? 0),
      ingresos: Number(r.ingresos ?? 0),
    };
  });
}

function asPagos(raw: unknown): VentasPagoMetodo[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((row) => {
    const r = row as Record<string, unknown>;
    return {
      metodo: String(r.metodo ?? "otro"),
      total: Number(r.total ?? 0),
      transacciones: Number(r.transacciones ?? 0),
    };
  });
}

/** Resumen operativo reutilizando RPCs de analítica. */
export async function cargarResumenVentas(
  desde: string,
  hasta: string
): Promise<ResumenVentas> {
  const supabase = createClient();
  const canal = null;

  const [kpisRes, pagosRes, topRes, bajaRes, ivaElectronica, servicio10, mixtos] = await Promise.all([
    supabase.rpc("analytics_kpis", { p_desde: desde, p_hasta: hasta, p_canal: canal }),
    supabase.rpc("analytics_pagos_metodo", { p_desde: desde, p_hasta: hasta, p_canal: canal }),
    supabase.rpc("analytics_top_productos", {
      p_desde: desde,
      p_hasta: hasta,
      p_limite: 5,
      p_canal: canal,
    }),
    supabase.rpc("analytics_baja_rotacion", {
      p_desde: desde,
      p_hasta: hasta,
      p_limite: 5,
      p_canal: canal,
    }),
    sumarIvaElectronicaPeriodo(desde, hasta),
    sumarServicioPeriodo(desde, hasta),
    cargarCobrosMixtos(desde, hasta),
  ]);

  const error =
    kpisRes.error?.message ??
    pagosRes.error?.message ??
    topRes.error?.message ??
    bajaRes.error?.message;

  if (error) {
    return {
      kpis: asKpis(null),
      pagosMetodo: [],
      mixtos: MIXTO_VACIO,
      topProductos: [],
      bajaRotacion: [],
      error,
    };
  }

  const kpis = asKpis(kpisRes.data);
  // Solo IVA de factura electrónica (checkbox al cobrar), no todo total_impuesto
  kpis.impuesto_total = ivaElectronica;
  kpis.servicio_10 = servicio10;

  return {
    kpis,
    pagosMetodo: asPagos(pagosRes.data),
    mixtos,
    topProductos: asProductos(topRes.data),
    bajaRotacion: asProductos(bajaRes.data),
  };
}
