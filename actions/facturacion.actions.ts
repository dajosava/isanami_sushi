"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getRestauranteConfig } from "@/lib/restaurante/config";
import { SERVICIO_ETIQUETA } from "@/lib/facturacion/calcular-cuenta";
import type { ComprobanteTicketData } from "@/lib/facturacion/comprobante-ticket";

type MedioPago = "efectivo" | "tarjeta" | "sinpe" | "mixto";

interface CrearComprobanteInput {
  pedidoId: string;
  clienteId?: string;
  medioPago: MedioPago;
  montoRecibido: number;
}

export interface PagoDivididoInput {
  metodo: MedioPago;
  monto: number;
  etiqueta?: string;
}

export type ItemCobroParcialInput = {
  pedidoItemId: string;
  cantidad: number;
  nombre: string;
  precioUnitario: number;
};

function idDesdeRpc(data: unknown): string | null {
  if (!data) return null;
  if (typeof data === "string") return data;
  if (typeof data === "object" && data !== null && "id" in data) {
    const id = (data as { id?: unknown }).id;
    return typeof id === "string" ? id : null;
  }
  return null;
}

function facturaDesdeRpc(data: unknown): {
  id: string;
  numero_comprobante?: string;
  fecha_emision?: string;
  medio_pago?: string;
  subtotal?: number;
  total_servicio?: number;
  total_comprobante?: number;
  estado?: string;
} | null {
  if (!data || typeof data !== "object") return null;
  const row = data as Record<string, unknown>;
  if (typeof row.id !== "string") return null;
  return {
    id: row.id,
    numero_comprobante: typeof row.numero_comprobante === "string" ? row.numero_comprobante : undefined,
    fecha_emision: typeof row.fecha_emision === "string" ? row.fecha_emision : undefined,
    medio_pago: typeof row.medio_pago === "string" ? row.medio_pago : undefined,
    subtotal: row.subtotal != null ? Number(row.subtotal) : undefined,
    total_servicio: row.total_servicio != null ? Number(row.total_servicio) : undefined,
    total_comprobante: row.total_comprobante != null ? Number(row.total_comprobante) : undefined,
    estado: typeof row.estado === "string" ? row.estado : undefined,
  };
}

async function construirTicket(input: {
  factura: NonNullable<ReturnType<typeof facturaDesdeRpc>>;
  items: { cantidad: number; nombre: string; monto: number }[];
  origen: string;
  pagador?: string | null;
  aplicaServicio: boolean;
}): Promise<ComprobanteTicketData> {
  const config = await getRestauranteConfig();
  const ubicacionParts = [config?.canton, config?.provincia].filter(Boolean);
  const subtotal = input.factura.subtotal ?? input.items.reduce((a, i) => a + i.monto, 0);
  const servicio = input.aplicaServicio
    ? (input.factura.total_servicio ?? Math.round(subtotal * 0.1 * 100) / 100)
    : null;
  const total =
    input.factura.total_comprobante ??
    subtotal + (servicio ?? 0);

  return {
    nombreComercial: config?.nombre_comercial ?? "Isanami Sushi",
    ubicacion: ubicacionParts.length ? ubicacionParts.join(", ") : undefined,
    cedula: config?.cedula_juridica ?? null,
    numeroComprobante: input.factura.numero_comprobante ?? input.factura.id.slice(0, 8),
    fecha: new Date(input.factura.fecha_emision ?? Date.now()).toLocaleString("es-CR"),
    origen: input.origen,
    estado: input.factura.estado ?? "cobrada",
    items: input.items,
    subtotal,
    servicio,
    servicioEtiqueta: SERVICIO_ETIQUETA,
    total,
    medioPago: String(input.factura.medio_pago ?? ""),
    pagador: input.pagador ?? null,
  };
}

async function liberarMesaSiPedidoCerrado(pedidoId: string) {
  const supabase = createClient();
  const { data: pedido } = await supabase
    .from("pedidos")
    .select("estado, mesa_id")
    .eq("id", pedidoId)
    .maybeSingle();

  if (pedido?.mesa_id && (pedido.estado === "cerrado" || pedido.estado === "anulado")) {
    await supabase.from("mesas").update({ estado: "libre" }).eq("id", pedido.mesa_id);
    revalidatePath(`/pedidos/${pedido.mesa_id}`);
  }
}

function revalidateCobro(pedidoId: string, comprobanteId: string | null) {
  revalidatePath("/ventas");
  revalidatePath("/pedidos");
  revalidatePath("/cocina");
  revalidatePath(`/ventas/nueva/${pedidoId}`);
  if (comprobanteId) revalidatePath(`/ventas/${comprobanteId}`);
}

/**
 * Crea el comprobante interno de cobro (NO es factura electronica fiscal).
 */
export async function crearComprobante(input: CrearComprobanteInput) {
  try {
    const supabase = createClient();

    const { data, error } = await supabase.rpc("crear_comprobante_venta", {
      p_pedido_id: input.pedidoId,
      p_cliente_id: input.clienteId ?? null,
      p_medio_pago: input.medioPago,
      p_monto_recibido: input.montoRecibido,
    });

    if (error) return { ok: false as const, error: error.message };

    const comprobanteId = idDesdeRpc(data);
    await liberarMesaSiPedidoCerrado(input.pedidoId);
    revalidateCobro(input.pedidoId, comprobanteId);
    return { ok: true as const, comprobanteId };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Error al crear el comprobante";
    return { ok: false as const, error: message };
  }
}

/** Cobro con uno o varios pagos (cuenta dividida en un solo comprobante). */
export async function crearComprobanteConPagos(input: {
  pedidoId: string;
  clienteId?: string;
  pagos: PagoDivididoInput[];
}) {
  try {
    if (!input.pagos?.length) {
      return { ok: false as const, error: "Agrega al menos un pago" };
    }

    for (const p of input.pagos) {
      if (!p.metodo || !(p.monto > 0)) {
        return { ok: false as const, error: "Cada persona debe tener medio y monto válido" };
      }
    }

    const supabase = createClient();
    const { data, error } = await supabase.rpc("crear_comprobante_venta_pagos", {
      p_pedido_id: input.pedidoId,
      p_cliente_id: input.clienteId ?? null,
      p_pagos: input.pagos.map((p) => ({
        metodo: p.metodo,
        monto: Number(p.monto),
        etiqueta: p.etiqueta?.slice(0, 200) ?? null,
      })),
    });

    if (error) return { ok: false as const, error: error.message };

    const comprobanteId = idDesdeRpc(data);
    await liberarMesaSiPedidoCerrado(input.pedidoId);
    revalidateCobro(input.pedidoId, comprobanteId);
    return { ok: true as const, comprobanteId };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Error al crear el comprobante dividido";
    return { ok: false as const, error: message };
  }
}

/**
 * Cobra e imprime por persona: guarda un comprobante parcial con los ítems
 * seleccionados. Si ya no queda nada pendiente, cierra el pedido.
 */
export async function crearComprobanteParcial(input: {
  pedidoId: string;
  clienteId?: string;
  medioPago: MedioPago;
  montoRecibido: number;
  etiqueta: string;
  items: ItemCobroParcialInput[];
  origen: string;
  aplicaServicio: boolean;
}) {
  try {
    if (!input.items?.length) {
      return { ok: false as const, error: "Selecciona al menos un producto" };
    }
    for (const item of input.items) {
      if (!item.pedidoItemId || !(item.cantidad > 0)) {
        return { ok: false as const, error: "Hay un ítem inválido en el cobro parcial" };
      }
    }
    if (!(input.montoRecibido > 0)) {
      return { ok: false as const, error: "El monto recibido debe ser mayor a cero" };
    }

    const supabase = createClient();
    const etiqueta = input.etiqueta.trim().slice(0, 200) || "Persona";

    const { data, error } = await supabase.rpc("crear_comprobante_parcial", {
      p_pedido_id: input.pedidoId,
      p_cliente_id: input.clienteId ?? null,
      p_medio_pago: input.medioPago,
      p_monto_recibido: input.montoRecibido,
      p_etiqueta: etiqueta,
      p_items: input.items.map((i) => ({
        pedido_item_id: i.pedidoItemId,
        cantidad: i.cantidad,
      })),
    });

    if (error) return { ok: false as const, error: error.message };

    const factura = facturaDesdeRpc(data);
    const comprobanteId = factura?.id ?? idDesdeRpc(data);
    if (!factura || !comprobanteId) {
      return { ok: false as const, error: "No se obtuvo el comprobante creado" };
    }

    const { data: pedido } = await supabase
      .from("pedidos")
      .select("estado")
      .eq("id", input.pedidoId)
      .maybeSingle();

    const pedidoCerrado = pedido?.estado === "cerrado";

    const ticket = await construirTicket({
      factura,
      items: input.items.map((i) => ({
        cantidad: i.cantidad,
        nombre: i.nombre,
        monto: Math.round(i.cantidad * i.precioUnitario * 100) / 100,
      })),
      origen: input.origen,
      pagador: etiqueta,
      aplicaServicio: input.aplicaServicio,
    });

    if (pedidoCerrado) {
      await liberarMesaSiPedidoCerrado(input.pedidoId);
    }
    revalidateCobro(input.pedidoId, comprobanteId);
    return {
      ok: true as const,
      comprobanteId,
      pedidoCerrado,
      ticket,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Error al crear el cobro parcial";
    return { ok: false as const, error: message };
  }
}

export async function anularComprobante(facturaId: string, motivo: string) {
  if (!motivo.trim()) return { ok: false as const, error: "El motivo es obligatorio" };

  const supabase = createClient();
  const { data: facturaPrev } = await supabase
    .from("facturas")
    .select("pedido_id, pedidos(mesa_id)")
    .eq("id", facturaId)
    .maybeSingle();

  const { error } = await supabase.rpc("anular_comprobante_venta", {
    p_factura_id: facturaId,
    p_motivo: motivo.trim(),
  });

  if (error) return { ok: false as const, error: error.message };

  const pedidoId = facturaPrev?.pedido_id as string | undefined;
  if (pedidoId) {
    await liberarMesaSiPedidoCerrado(pedidoId);
    // Si el RPC dejó la mesa ocupada pero el pedido ya no tiene pendiente, forzar libre
    const { data: pedido } = await supabase
      .from("pedidos")
      .select("id, estado, mesa_id, pedido_items(cantidad, cantidad_cobrada)")
      .eq("id", pedidoId)
      .maybeSingle();

    const items = (pedido?.pedido_items ?? []) as {
      cantidad: number;
      cantidad_cobrada?: number | null;
    }[];
    const quedaPendiente = items.some(
      (i) => Number(i.cantidad_cobrada ?? 0) < Number(i.cantidad)
    );

    if (pedido?.mesa_id && !quedaPendiente) {
      if (pedido.estado !== "cerrado" && pedido.estado !== "anulado") {
        await supabase
          .from("pedidos")
          .update({ estado: "cerrado", cerrado_en: new Date().toISOString() })
          .eq("id", pedidoId);
      }
      await supabase.from("mesas").update({ estado: "libre" }).eq("id", pedido.mesa_id);
      revalidatePath(`/pedidos/${pedido.mesa_id}`);
    }
  }

  revalidatePath("/ventas");
  revalidatePath("/pedidos");
  revalidatePath(`/ventas/${facturaId}`);
  return { ok: true as const };
}
