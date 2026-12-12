"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  calcularMontosCompra,
  esCategoriaGasto,
  esTasaIvaCompra,
  redondearColon,
  tasaIvaCabecera,
} from "@/lib/compras/categorias";
import { LIMITES } from "@/lib/limites-campos";

type SupabaseServer = ReturnType<typeof createClient>;

async function resolverProveedorId(supabase: SupabaseServer, nombreRaw: string) {
  const nombre = nombreRaw.trim();
  if (!nombre) return { ok: false as const, error: "Indica el nombre del proveedor" };
  if (nombre.length > LIMITES.proveedorNombre) {
    return {
      ok: false as const,
      error: `El proveedor no puede superar ${LIMITES.proveedorNombre} caracteres`,
    };
  }

  const { data: existentes, error } = await supabase
    .from("proveedores")
    .select("id, nombre")
    .ilike("nombre", nombre)
    .limit(20);

  if (error) return { ok: false as const, error: error.message };

  const exacto = (existentes ?? []).find(
    (p) => p.nombre.trim().toLocaleLowerCase("es") === nombre.toLocaleLowerCase("es")
  );
  if (exacto) return { ok: true as const, id: exacto.id as string };

  const { data: creado, error: errorCrear } = await supabase
    .from("proveedores")
    .insert({ nombre })
    .select("id")
    .single();

  if (errorCrear || !creado) {
    return {
      ok: false as const,
      error: errorCrear?.message ?? "No se pudo registrar el proveedor",
    };
  }

  return { ok: true as const, id: creado.id as string };
}

async function resolverInsumoId(
  supabase: SupabaseServer,
  nombreRaw: string,
  unidadMedidaId?: string
) {
  const nombre = nombreRaw.trim();
  if (!nombre) return { ok: false as const, error: "Indica el nombre del insumo" };
  if (nombre.length > LIMITES.insumoNombre) {
    return {
      ok: false as const,
      error: `El insumo no puede superar ${LIMITES.insumoNombre} caracteres`,
    };
  }

  const { data: existentes, error } = await supabase
    .from("insumos")
    .select("id, nombre")
    .ilike("nombre", nombre)
    .limit(20);

  if (error) return { ok: false as const, error: error.message };

  const exacto = (existentes ?? []).find(
    (i) => i.nombre.trim().toLocaleLowerCase("es") === nombre.toLocaleLowerCase("es")
  );
  if (exacto) return { ok: true as const, id: exacto.id as string, creado: false };

  let unidadId = unidadMedidaId?.trim() || "";
  if (!unidadId) {
    const { data: unidadDefault } = await supabase
      .from("unidades_medida")
      .select("id")
      .eq("abreviatura", "u")
      .maybeSingle();
    unidadId = unidadDefault?.id ?? "";
  }

  if (!unidadId) {
    return { ok: false as const, error: "Selecciona la unidad del insumo nuevo" };
  }

  const { data: creado, error: errorCrear } = await supabase
    .from("insumos")
    .insert({
      nombre,
      unidad_medida_id: unidadId,
      stock_actual: 0,
      stock_minimo: 0,
      costo_unitario_promedio: 0,
    })
    .select("id")
    .single();

  if (errorCrear || !creado) {
    return {
      ok: false as const,
      error: errorCrear?.message ?? "No se pudo registrar el insumo",
    };
  }

  return { ok: true as const, id: creado.id as string, creado: true };
}

export async function registrarCompra(input: {
  proveedorNombre: string;
  numeroFacturaProveedor?: string;
  fecha: string; // YYYY-MM-DD
  categoriaGasto: string;
  /** IVA del gasto (solo categorías que no son mercadería). */
  impuestoIvaPct?: number;
  /** Subtotal manual (obligatorio si no es mercadería) */
  subtotal?: number;
  concepto?: string;
  /** Si el total se pagó con efectivo de la caja del turno. */
  pagadoDesdeCaja?: boolean;
  items?: {
    insumoNombre: string;
    unidadMedidaId: string;
    cantidad: number;
    costoUnitario: number;
    /** IVA de esta línea (0, 1 o 13). */
    impuestoIvaPct: number;
  }[];
}) {
  const supabase = createClient();

  if (!esCategoriaGasto(input.categoriaGasto)) {
    return { ok: false as const, error: "Categoría de gasto no válida" };
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.fecha)) {
    return { ok: false as const, error: "Fecha no válida" };
  }

  const proveedor = await resolverProveedorId(supabase, input.proveedorNombre);
  if (!proveedor.ok) return proveedor;

  const esMercaderia = input.categoriaGasto === "mercaderia";
  const concepto = input.concepto?.trim() || null;

  if (concepto && concepto.length > LIMITES.compraConcepto) {
    return {
      ok: false as const,
      error: `El concepto no puede superar ${LIMITES.compraConcepto} caracteres`,
    };
  }

  const itemsResueltos: {
    insumoId: string;
    unidadMedidaId: string;
    cantidad: number;
    costoUnitario: number;
    impuestoIvaPct: number;
    subtotal: number;
    totalImpuesto: number;
  }[] = [];

  let montos: { subtotal: number; totalImpuesto: number; total: number };
  let ivaCabecera: number;

  if (esMercaderia) {
    if (!input.items?.length) {
      return { ok: false as const, error: "Agrega al menos un insumo" };
    }

    for (const it of input.items) {
      if (!(it.cantidad > 0)) {
        return { ok: false as const, error: "La cantidad debe ser mayor a cero" };
      }
      if (!(it.costoUnitario >= 0)) {
        return { ok: false as const, error: "El costo unitario no es válido" };
      }
      if (!esTasaIvaCompra(Number(it.impuestoIvaPct))) {
        return { ok: false as const, error: "Tasa de IVA no válida (0, 1 o 13)" };
      }
      const unidadMedidaId = it.unidadMedidaId?.trim() ?? "";
      if (!unidadMedidaId) {
        return {
          ok: false as const,
          error: "Selecciona la unidad de medida (kg, g, l, paquete…)",
        };
      }

      const insumo = await resolverInsumoId(supabase, it.insumoNombre, unidadMedidaId);
      if (!insumo.ok) return insumo;

      const lineSub = redondearColon(it.cantidad * it.costoUnitario);
      const lineMontos = calcularMontosCompra(lineSub, Number(it.impuestoIvaPct));

      itemsResueltos.push({
        insumoId: insumo.id,
        unidadMedidaId,
        cantidad: it.cantidad,
        costoUnitario: it.costoUnitario,
        impuestoIvaPct: Number(it.impuestoIvaPct),
        subtotal: lineMontos.subtotal,
        totalImpuesto: lineMontos.totalImpuesto,
      });
    }

    const subtotal = redondearColon(
      itemsResueltos.reduce((acc, it) => acc + it.subtotal, 0)
    );
    const totalImpuesto = redondearColon(
      itemsResueltos.reduce((acc, it) => acc + it.totalImpuesto, 0)
    );
    montos = {
      subtotal,
      totalImpuesto,
      total: redondearColon(subtotal + totalImpuesto),
    };
    ivaCabecera = tasaIvaCabecera(
      itemsResueltos.map((it) => ({
        ivaPct: it.impuestoIvaPct,
        totalImpuesto: it.totalImpuesto,
      }))
    );
  } else {
    if (!concepto) {
      return { ok: false as const, error: "Indica el concepto del gasto" };
    }
    if (!esTasaIvaCompra(Number(input.impuestoIvaPct))) {
      return { ok: false as const, error: "Tasa de IVA no válida (0, 1 o 13)" };
    }
    const s = Number(input.subtotal);
    if (!Number.isFinite(s) || s < 0) {
      return { ok: false as const, error: "El subtotal no es válido" };
    }
    if (s === 0) {
      return { ok: false as const, error: "El subtotal debe ser mayor a cero" };
    }
    montos = calcularMontosCompra(s, Number(input.impuestoIvaPct));
    ivaCabecera = Number(input.impuestoIvaPct);
  }

  const fechaIso = new Date(`${input.fecha}T12:00:00-06:00`).toISOString();
  const pagadoDesdeCaja = Boolean(input.pagadoDesdeCaja);
  const ahoraIso = new Date().toISOString();

  const insertPayload: Record<string, unknown> = {
    proveedor_id: proveedor.id,
    numero_factura_proveedor: input.numeroFacturaProveedor?.trim() || null,
    fecha: fechaIso,
    subtotal: montos.subtotal,
    total_impuesto: montos.totalImpuesto,
    impuesto_iva_pct: ivaCabecera,
    total: montos.total,
    categoria_gasto: input.categoriaGasto,
    concepto,
    estado: "recibida",
    pagado_desde_caja: pagadoDesdeCaja,
    pagado_desde_caja_en: pagadoDesdeCaja ? ahoraIso : null,
  };

  let { data: compra, error: errorCompra } = await supabase
    .from("compras")
    .insert(insertPayload)
    .select()
    .single();

  // Si la migración 0043 aún no está aplicada, reintentar sin las columnas nuevas
  if (errorCompra && /pagado_desde_caja/i.test(errorCompra.message)) {
    delete insertPayload.pagado_desde_caja;
    delete insertPayload.pagado_desde_caja_en;
    const retry = await supabase.from("compras").insert(insertPayload).select().single();
    compra = retry.data;
    errorCompra = retry.error;
  }

  if (errorCompra || !compra) {
    return { ok: false as const, error: errorCompra?.message ?? "No se pudo registrar la compra" };
  }

  if (itemsResueltos.length > 0) {
    const rowsConIva = itemsResueltos.map((it) => ({
      compra_id: compra.id,
      insumo_id: it.insumoId,
      unidad_medida_id: it.unidadMedidaId,
      cantidad: it.cantidad,
      costo_unitario: it.costoUnitario,
      impuesto_iva_pct: it.impuestoIvaPct,
    }));
    let { error: errorItems } = await supabase.from("compras_items").insert(rowsConIva);

    // Si la migración 0049 aún no está aplicada, reintentar sin IVA por línea
    if (errorItems && /impuesto_iva_pct/i.test(errorItems.message)) {
      const retry = await supabase.from("compras_items").insert(
        itemsResueltos.map((it) => ({
          compra_id: compra.id,
          insumo_id: it.insumoId,
          unidad_medida_id: it.unidadMedidaId,
          cantidad: it.cantidad,
          costo_unitario: it.costoUnitario,
        }))
      );
      errorItems = retry.error;
    }

    if (errorItems) return { ok: false as const, error: errorItems.message };
  }

  revalidatePath("/inventario/compras");
  revalidatePath("/inventario/insumos");
  revalidatePath("/contabilidad/cierres");
  return { ok: true as const, compraId: compra.id };
}

export async function registrarMerma(input: { insumoId: string; cantidad: number; motivo: string }) {
  const supabase = createClient();

  const { error } = await supabase.rpc("registrar_merma", {
    p_insumo_id: input.insumoId,
    p_cantidad: Math.abs(input.cantidad),
    p_motivo: input.motivo,
  });

  if (error) {
    return { ok: false as const, error: error.message };
  }

  revalidatePath("/inventario/insumos");
  revalidatePath("/inventario/compras");
  return { ok: true as const };
}

export async function actualizarStockInsumo(input: {
  insumoId: string;
  stockActual: number;
  stockMinimo: number;
  unidadMedidaId: string;
  /** Gramos por unidad de conteo; null limpia el promedio. */
  pesoPromedioG?: number | null;
  /** Nota del movimiento (conteo físico). */
  notaAjuste?: string | null;
}) {
  if (!Number.isFinite(input.stockActual) || input.stockActual < 0) {
    return { ok: false as const, error: "El stock actual no es válido" };
  }
  if (!Number.isFinite(input.stockMinimo) || input.stockMinimo < 0) {
    return { ok: false as const, error: "El stock mínimo no es válido" };
  }
  if (!input.unidadMedidaId) {
    return { ok: false as const, error: "Selecciona una unidad de medida" };
  }

  let pesoPromedio: number | null | undefined = input.pesoPromedioG;
  if (pesoPromedio !== undefined && pesoPromedio !== null) {
    if (!Number.isFinite(pesoPromedio) || pesoPromedio <= 0) {
      return { ok: false as const, error: "El peso promedio debe ser mayor a 0" };
    }
  }

  const supabase = createClient();
  const patch: {
    unidad_medida_id: string;
    peso_promedio_g?: number | null;
  } = { unidad_medida_id: input.unidadMedidaId };
  if (pesoPromedio !== undefined) {
    patch.peso_promedio_g = pesoPromedio;
  }

  const { error: errorUnidad } = await supabase
    .from("insumos")
    .update(patch)
    .eq("id", input.insumoId);

  if (errorUnidad) return { ok: false as const, error: errorUnidad.message };

  const { error } = await supabase.rpc("ajustar_stock_insumo", {
    p_insumo_id: input.insumoId,
    p_stock_nuevo: input.stockActual,
    p_stock_minimo: input.stockMinimo,
    p_nota: input.notaAjuste?.trim() || null,
  });

  if (error) return { ok: false as const, error: error.message };

  revalidatePath("/inventario/insumos");
  revalidatePath("/inventario/recetas");
  return { ok: true as const };
}

export async function eliminarInsumo(insumoId: string) {
  const supabase = createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { ok: false as const, error: "No autenticado" };

  const { data: usuario } = await supabase
    .from("usuarios")
    .select("rol")
    .eq("id", userData.user.id)
    .single();

  if (!usuario || !["admin", "gerente"].includes(usuario.rol)) {
    return { ok: false as const, error: "Sin permiso" };
  }

  const { data: insumo } = await supabase
    .from("insumos")
    .select("id, nombre")
    .eq("id", insumoId)
    .single();

  if (!insumo) return { ok: false as const, error: "Insumo no encontrado" };

  const [{ count: recetasCount }, { count: comprasCount }] = await Promise.all([
    supabase
      .from("recetas")
      .select("id", { count: "exact", head: true })
      .eq("insumo_id", insumoId),
    supabase
      .from("compras_items")
      .select("id", { count: "exact", head: true })
      .eq("insumo_id", insumoId),
  ]);

  if ((recetasCount ?? 0) > 0) {
    return {
      ok: false as const,
      error: `"${insumo.nombre}" está en recetas. Quítalo de las recetas antes de eliminarlo.`,
    };
  }

  if ((comprasCount ?? 0) > 0) {
    return {
      ok: false as const,
      error: `"${insumo.nombre}" ya aparece en compras. No se puede eliminar para conservar el historial.`,
    };
  }

  // Movimientos (mermas/ajustes) no bloquean: se borran con el insumo
  const { error: errorMov } = await supabase
    .from("movimientos_inventario")
    .delete()
    .eq("insumo_id", insumoId);

  if (errorMov) return { ok: false as const, error: errorMov.message };

  const { error } = await supabase.from("insumos").delete().eq("id", insumoId);
  if (error) return { ok: false as const, error: error.message };

  revalidatePath("/inventario/insumos");
  revalidatePath("/inventario/recetas");
  revalidatePath("/inventario/compras");
  return { ok: true as const };
}
