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
  topProductos: VentasProductoRanking[];
  bajaRotacion: VentasProductoRanking[];
  error?: string;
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

  const [kpisRes, pagosRes, topRes, bajaRes, ivaElectronica, servicio10] = await Promise.all([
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
    topProductos: asProductos(topRes.data),
    bajaRotacion: asProductos(bajaRes.data),
  };
}
