"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { createClient, createServiceRoleClient } from "@/lib/supabase/server";
import type { Rol } from "@/lib/auth/roles";
import { modulosPorDefectoRol, normalizarModulos } from "@/lib/auth/modulos";
import { MENU_CACHE_TAG } from "@/lib/pedidos/cargar-menu";
import { CONFIG_CACHE_TAG } from "@/lib/restaurante/config";
import { LIMITES } from "@/lib/limites-campos";

async function requireAdmin() {
  const supabase = createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { ok: false as const, error: "No autenticado", supabase };

  const { data: usuario } = await supabase
    .from("usuarios")
    .select("rol")
    .eq("id", userData.user.id)
    .single();

  if (usuario?.rol !== "admin") {
    return { ok: false as const, error: "Solo admin", supabase };
  }

  return { ok: true as const, supabase, userId: userData.user.id };
}

async function requireAdminOrGerente() {
  const supabase = createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { ok: false as const, error: "No autenticado", supabase };

  const { data: usuario } = await supabase
    .from("usuarios")
    .select("rol")
    .eq("id", userData.user.id)
    .single();

  if (!usuario || !["admin", "gerente"].includes(usuario.rol)) {
    return { ok: false as const, error: "Sin permiso", supabase };
  }

  return { ok: true as const, supabase, userId: userData.user.id };
}

const crearUsuarioSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  nombre: z.string().min(2),
  rol: z.enum(["admin", "gerente", "cajero", "mesero", "cocina", "contador"]),
  modulos: z.array(z.string()).optional(),
});

function modulosValidos(raw: string[] | undefined, rol: Rol): string[] {
  const n = normalizarModulos(raw ?? []);
  if (n.length > 1 || (n.length === 1 && n[0] !== "acerca")) return n;
  return modulosPorDefectoRol(rol);
}

export async function crearUsuario(input: unknown) {
  const auth = await requireAdmin();
  if (!auth.ok) return { ok: false as const, error: auth.error };

  const parsed = crearUsuarioSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: "Datos invalidos" };

  const DOMINIO = "@isanami.com";
  const emailRaw = parsed.data.email.trim().toLowerCase();
  const local = emailRaw.includes("@")
    ? (emailRaw.split("@")[0] ?? "")
    : emailRaw;
  if (!local || !/^[a-z0-9._+-]+$/.test(local)) {
    return { ok: false as const, error: "Usuario de correo no válido" };
  }
  const email = `${local}${DOMINIO}`;

  const admin = createServiceRoleClient();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: parsed.data.password,
    email_confirm: true,
    user_metadata: { nombre: parsed.data.nombre, rol: parsed.data.rol },
  });

  if (error || !data.user) {
    return { ok: false as const, error: error?.message ?? "No se pudo crear el usuario" };
  }

  const modulos = modulosValidos(parsed.data.modulos, parsed.data.rol as Rol);

  // El trigger crea la fila; forzar rol/nombre/módulos
  const payload: Record<string, unknown> = {
    id: data.user.id,
    nombre: parsed.data.nombre,
    rol: parsed.data.rol as Rol,
    activo: true,
    modulos_acceso: modulos,
  };

  let { error: upsertError } = await admin.from("usuarios").upsert(payload);
  if (upsertError && /modulos_acceso/i.test(upsertError.message)) {
    delete payload.modulos_acceso;
    const retry = await admin.from("usuarios").upsert(payload);
    upsertError = retry.error;
  }
  if (upsertError) {
    return { ok: false as const, error: upsertError.message };
  }

  revalidatePath("/admin/usuarios");
  return { ok: true as const, userId: data.user.id };
}

export async function actualizarUsuario(input: {
  id: string;
  nombre: string;
  rol: Rol;
  activo: boolean;
  modulos?: string[];
}) {
  const auth = await requireAdmin();
  if (!auth.ok) return { ok: false as const, error: auth.error };

  const modulos = modulosValidos(input.modulos, input.rol);
  const updatePayload: Record<string, unknown> = {
    nombre: input.nombre,
    rol: input.rol,
    activo: input.activo,
    modulos_acceso: modulos,
  };

  let { error } = await auth.supabase
    .from("usuarios")
    .update(updatePayload)
    .eq("id", input.id);

  if (error && /modulos_acceso/i.test(error.message)) {
    delete updatePayload.modulos_acceso;
    const retry = await auth.supabase
      .from("usuarios")
      .update(updatePayload)
      .eq("id", input.id);
    error = retry.error;
  }

  if (error) return { ok: false as const, error: error.message };

  revalidatePath("/admin/usuarios");
  revalidatePath("/planilla");
  return { ok: true as const };
}

/** Admin define una nueva contraseña de acceso para un usuario. */
export async function cambiarContrasenaUsuario(input: {
  id: string;
  password: string;
}) {
  const auth = await requireAdmin();
  if (!auth.ok) return { ok: false as const, error: auth.error };

  const password = input.password.trim();
  if (password.length < 6) {
    return {
      ok: false as const,
      error: "La contraseña debe tener al menos 6 caracteres",
    };
  }

  const admin = createServiceRoleClient();
  const { error } = await admin.auth.admin.updateUserById(input.id, {
    password,
  });

  if (error) return { ok: false as const, error: error.message };

  revalidatePath("/admin/usuarios");
  return { ok: true as const };
}

/** Admin elimina la cuenta. El historial de ventas se conserva sin el nombre. */
export async function eliminarUsuario(usuarioId: string) {
  const auth = await requireAdmin();
  if (!auth.ok) return { ok: false as const, error: auth.error };

  if (!usuarioId) return { ok: false as const, error: "Usuario no válido" };
  if (usuarioId === auth.userId) {
    return { ok: false as const, error: "No puedes eliminar tu propia cuenta" };
  }

  const admin = createServiceRoleClient();
  const { data: objetivo } = await admin
    .from("usuarios")
    .select("id, nombre, rol, activo")
    .eq("id", usuarioId)
    .maybeSingle();

  if (!objetivo) return { ok: false as const, error: "Usuario no encontrado" };

  if (objetivo.rol === "admin" && objetivo.activo) {
    const { count } = await admin
      .from("usuarios")
      .select("id", { count: "exact", head: true })
      .eq("rol", "admin")
      .eq("activo", true);
    if ((count ?? 0) <= 1) {
      return { ok: false as const, error: "Debe quedar al menos un administrador activo" };
    }
  }

  const { error } = await admin.auth.admin.deleteUser(usuarioId);
  if (error) {
    if (/foreign key|violates|restrict|still referenced|Database error deleting user/i.test(error.message)) {
      return {
        ok: false as const,
        error:
          "No se pudo eliminar porque este usuario tiene historial. Aplicá la migración 0059 en Supabase e intentá de nuevo.",
      };
    }
    return { ok: false as const, error: error.message };
  }

  revalidatePath("/admin/usuarios");
  revalidatePath("/planilla");
  revalidatePath("/asistencia");
  return { ok: true as const };
}

const productoSchema = z.object({
  id: z.string().uuid().optional(),
  nombre: z.string().trim().min(2).max(LIMITES.productoNombre),
  precio_venta: z.number().nonnegative().max(LIMITES.precioMax),
  categoria_id: z.string().uuid().nullable().optional(),
  tipo: z.enum(["plato", "bebida", "combo"]).default("plato"),
  activo: z.boolean().default(true),
  descripcion: z.string().max(500).optional(),
});

export async function guardarProducto(input: unknown) {
  const auth = await requireAdmin();
  if (!auth.ok) return { ok: false as const, error: auth.error };

  const parsed = productoSchema.safeParse(input);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Datos invalidos";
    return { ok: false as const, error: msg };
  }

  const { id, ...rest } = parsed.data;

  if (id) {
    const { error } = await auth.supabase.from("productos").update(rest).eq("id", id);
    if (error) return { ok: false as const, error: error.message };
  } else {
    const { error } = await auth.supabase.from("productos").insert(rest);
    if (error) return { ok: false as const, error: error.message };
  }

  revalidatePath("/admin/menu");
  revalidatePath("/pedidos");
  revalidateTag(MENU_CACHE_TAG);
  return { ok: true as const };
}

export async function eliminarProducto(productoId: string) {
  const auth = await requireAdmin();
  if (!auth.ok) return { ok: false as const, error: auth.error };

  const { data: producto } = await auth.supabase
    .from("productos")
    .select("id, nombre")
    .eq("id", productoId)
    .single();

  if (!producto) return { ok: false as const, error: "Producto no encontrado" };

  const [{ count: pedidosCount }, { count: facturasCount }] = await Promise.all([
    auth.supabase
      .from("pedido_items")
      .select("id", { count: "exact", head: true })
      .eq("producto_id", productoId),
    auth.supabase
      .from("factura_items")
      .select("id", { count: "exact", head: true })
      .eq("producto_id", productoId),
  ]);

  if ((pedidosCount ?? 0) > 0 || (facturasCount ?? 0) > 0) {
    return {
      ok: false as const,
      error: `"${producto.nombre}" ya fue usado en pedidos o facturas. Desactivalo en lugar de eliminarlo.`,
    };
  }

  const { error } = await auth.supabase.from("productos").delete().eq("id", productoId);
  if (error) return { ok: false as const, error: error.message };

  revalidatePath("/admin/menu");
  revalidatePath("/pedidos");
  revalidateTag(MENU_CACHE_TAG);
  return { ok: true as const };
}

export async function crearCategoria(nombre: string, orden = 0) {
  const auth = await requireAdmin();
  if (!auth.ok) return { ok: false as const, error: auth.error };

  const limpio = nombre.trim();
  if (limpio.length < 2) {
    return { ok: false as const, error: "El nombre de la categoría es muy corto" };
  }
  if (limpio.length > LIMITES.categoriaNombre) {
    return {
      ok: false as const,
      error: `El nombre de la categoría no puede superar ${LIMITES.categoriaNombre} caracteres`,
    };
  }

  const { error } = await auth.supabase
    .from("categorias_menu")
    .insert({ nombre: limpio, orden });
  if (error) return { ok: false as const, error: error.message };

  revalidatePath("/admin/menu");
  revalidateTag(MENU_CACHE_TAG);
  return { ok: true as const };
}

export async function eliminarCategoria(categoriaId: string) {
  const auth = await requireAdmin();
  if (!auth.ok) return { ok: false as const, error: auth.error };

  const { data: categoria } = await auth.supabase
    .from("categorias_menu")
    .select("id, nombre")
    .eq("id", categoriaId)
    .single();

  if (!categoria) return { ok: false as const, error: "Categoria no encontrada" };

  const { count: productosActivos } = await auth.supabase
    .from("productos")
    .select("id", { count: "exact", head: true })
    .eq("categoria_id", categoriaId)
    .eq("activo", true);

  if ((productosActivos ?? 0) > 0) {
    return {
      ok: false as const,
      error: `"${categoria.nombre}" tiene productos activos. Desactivalos o muevelos antes de eliminar la categoria.`,
    };
  }

  const { error } = await auth.supabase.from("categorias_menu").delete().eq("id", categoriaId);
  if (error) return { ok: false as const, error: error.message };

  revalidatePath("/admin/menu");
  revalidatePath("/pedidos");
  revalidateTag(MENU_CACHE_TAG);
  return { ok: true as const };
}

export async function actualizarConfiguracion(input: {
  nombre_comercial: string;
  cedula_juridica?: string;
  telefono?: string;
  email_facturacion?: string;
  provincia?: string;
  canton?: string;
  distrito?: string;
  senas_exactas?: string;
}) {
  const auth = await requireAdmin();
  if (!auth.ok) return { ok: false as const, error: auth.error };

  const { data: config } = await auth.supabase.from("restaurante_config").select("id").limit(1).single();
  if (!config) return { ok: false as const, error: "No hay configuracion" };

  const { error } = await auth.supabase
    .from("restaurante_config")
    .update({
      nombre_comercial: input.nombre_comercial,
      cedula_juridica: input.cedula_juridica || null,
      telefono: input.telefono || null,
      email_facturacion: input.email_facturacion || null,
      provincia: input.provincia || null,
      canton: input.canton || null,
      distrito: input.distrito || null,
      senas_exactas: input.senas_exactas || null,
    })
    .eq("id", config.id);

  if (error) return { ok: false as const, error: error.message };

  revalidatePath("/admin/configuracion");
  revalidateTag(CONFIG_CACHE_TAG);
  return { ok: true as const };
}

export async function guardarInsumo(input: {
  id?: string;
  nombre: string;
  unidad_medida_id: string;
  stock_minimo: number;
  stock_actual?: number;
  costo_unitario_promedio?: number;
  /** Gramos por 1 unidad de conteo (u). Null = sin conversión. */
  peso_promedio_g?: number | null;
}) {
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

  const nombre = input.nombre.trim();
  if (nombre.length < 2) {
    return { ok: false as const, error: "El nombre del insumo es muy corto" };
  }
  if (nombre.length > LIMITES.insumoNombre) {
    return {
      ok: false as const,
      error: `El nombre del insumo no puede superar ${LIMITES.insumoNombre} caracteres`,
    };
  }

  let pesoPromedio: number | null = null;
  if (input.peso_promedio_g !== undefined && input.peso_promedio_g !== null) {
    if (!Number.isFinite(input.peso_promedio_g) || input.peso_promedio_g <= 0) {
      return { ok: false as const, error: "El peso promedio debe ser mayor a 0" };
    }
    pesoPromedio = input.peso_promedio_g;
  }

  if (input.id) {
    const { error } = await supabase
      .from("insumos")
      .update({
        nombre,
        unidad_medida_id: input.unidad_medida_id,
        stock_minimo: input.stock_minimo,
        peso_promedio_g: pesoPromedio,
      })
      .eq("id", input.id);
    if (error) return { ok: false as const, error: error.message };
  } else {
    const { error } = await supabase.from("insumos").insert({
      nombre,
      unidad_medida_id: input.unidad_medida_id,
      stock_minimo: input.stock_minimo,
      stock_actual: input.stock_actual ?? 0,
      costo_unitario_promedio: input.costo_unitario_promedio ?? 0,
      peso_promedio_g: pesoPromedio,
    });
    if (error) return { ok: false as const, error: error.message };
  }

  revalidatePath("/inventario/insumos");
  revalidatePath("/inventario/recetas");
  return { ok: true as const };
}

export async function guardarReceta(input: {
  producto_id: string;
  insumo_id: string;
  cantidad_requerida: number;
  unidad_medida_id: string;
}) {
  const supabase = createClient();
  const { error } = await supabase.from("recetas").upsert(
    {
      producto_id: input.producto_id,
      insumo_id: input.insumo_id,
      cantidad_requerida: input.cantidad_requerida,
      unidad_medida_id: input.unidad_medida_id,
    },
    { onConflict: "producto_id,insumo_id" }
  );

  if (error) return { ok: false as const, error: error.message };

  revalidatePath("/inventario/recetas");
  return { ok: true as const };
}

/** Guarda varias líneas de receta para un mismo producto. */
export async function guardarRecetaLineas(input: {
  producto_id: string;
  lineas: {
    insumo_id: string;
    cantidad_requerida: number;
    unidad_medida_id: string;
  }[];
}) {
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

  if (!input.producto_id) {
    return { ok: false as const, error: "Selecciona un producto" };
  }
  if (!input.lineas?.length) {
    return { ok: false as const, error: "Agrega al menos un ingrediente" };
  }

  const vistos = new Set<string>();
  const rows = [];
  for (const linea of input.lineas) {
    if (!linea.insumo_id || !linea.unidad_medida_id) {
      return { ok: false as const, error: "Cada línea necesita insumo y unidad" };
    }
    if (!(linea.cantidad_requerida > 0)) {
      return { ok: false as const, error: "Cada cantidad debe ser mayor a cero" };
    }
    if (vistos.has(linea.insumo_id)) {
      return { ok: false as const, error: "No repitas el mismo insumo en dos líneas" };
    }
    vistos.add(linea.insumo_id);
    rows.push({
      producto_id: input.producto_id,
      insumo_id: linea.insumo_id,
      cantidad_requerida: linea.cantidad_requerida,
      unidad_medida_id: linea.unidad_medida_id,
    });
  }

  // Reemplazo completo: permite quitar ingredientes al editar.
  const { error: errorBorrar } = await supabase
    .from("recetas")
    .delete()
    .eq("producto_id", input.producto_id);
  if (errorBorrar) return { ok: false as const, error: errorBorrar.message };

  const { error } = await supabase.from("recetas").insert(rows);
  if (error) return { ok: false as const, error: error.message };

  revalidatePath("/inventario/recetas");
  revalidatePath("/inventario/insumos");
  return { ok: true as const, guardadas: rows.length };
}

/**
 * Publica un insumo en el menú (mismo nombre) con receta 1:1.
 * Sirve para bebidas/mercadería que se venden tal cual (ej. gaseosas).
 */
export async function publicarInsumoEnMenu(input: {
  insumoId: string;
  precioVenta: number;
  tipo?: "plato" | "bebida" | "combo";
  /** Por defecto Gaseosas cuando tipo=bebida. */
  categoriaNombre?: string;
}) {
  const auth = await requireAdminOrGerente();
  if (!auth.ok) return { ok: false as const, error: auth.error };

  if (!Number.isFinite(input.precioVenta) || input.precioVenta < 0) {
    return { ok: false as const, error: "El precio de venta no es válido" };
  }

  const { data: insumo } = await auth.supabase
    .from("insumos")
    .select("id, nombre, unidad_medida_id")
    .eq("id", input.insumoId)
    .single();

  if (!insumo) return { ok: false as const, error: "Insumo no encontrado" };
  if (!insumo.unidad_medida_id) {
    return { ok: false as const, error: "El insumo no tiene unidad de medida" };
  }

  const tipo = input.tipo ?? "bebida";
  const categoriaNombre =
    input.categoriaNombre?.trim() || (tipo === "bebida" ? "Gaseosas" : null);

  let categoriaId: string | null = null;
  if (categoriaNombre) {
    const { data: categoria } = await auth.supabase
      .from("categorias_menu")
      .select("id")
      .eq("nombre", categoriaNombre)
      .limit(1)
      .maybeSingle();

    if (categoria?.id) {
      categoriaId = categoria.id;
    } else {
      const { data: creada, error: errorCat } = await auth.supabase
        .from("categorias_menu")
        .insert({ nombre: categoriaNombre, orden: categoriaNombre === "Gaseosas" ? 12 : 99 })
        .select("id")
        .single();
      if (errorCat) return { ok: false as const, error: errorCat.message };
      categoriaId = creada.id;
    }
  }

  const { data: productosExistentes } = await auth.supabase
    .from("productos")
    .select("id, nombre, activo")
    .ilike("nombre", insumo.nombre);

  const productoMatch =
    (productosExistentes ?? []).find(
      (p) => p.nombre.trim().toLowerCase() === insumo.nombre.trim().toLowerCase()
    ) ?? null;

  let productoId = productoMatch?.id ?? null;
  const descripcion = tipo === "bebida" ? "Gaseosa." : null;

  if (!productoId) {
    const { data: creado, error } = await auth.supabase
      .from("productos")
      .insert({
        nombre: insumo.nombre,
        descripcion,
        precio_venta: input.precioVenta,
        impuesto_iva_pct: 13,
        tipo,
        activo: true,
        categoria_id: categoriaId,
      })
      .select("id")
      .single();
    if (error) return { ok: false as const, error: error.message };
    productoId = creado.id;
  } else {
    const { error } = await auth.supabase
      .from("productos")
      .update({
        nombre: insumo.nombre,
        precio_venta: input.precioVenta,
        tipo,
        activo: true,
        ...(categoriaId ? { categoria_id: categoriaId } : {}),
        ...(descripcion ? { descripcion } : {}),
      })
      .eq("id", productoId);
    if (error) return { ok: false as const, error: error.message };
  }

  const { error: errorReceta } = await auth.supabase.from("recetas").upsert(
    {
      producto_id: productoId,
      insumo_id: insumo.id,
      cantidad_requerida: 1,
      unidad_medida_id: insumo.unidad_medida_id,
    },
    { onConflict: "producto_id,insumo_id" }
  );
  if (errorReceta) return { ok: false as const, error: errorReceta.message };

  revalidatePath("/inventario/insumos");
  revalidatePath("/inventario/recetas");
  revalidatePath("/admin/menu");
  revalidatePath("/pedidos");
  revalidateTag(MENU_CACHE_TAG);

  return {
    ok: true as const,
    productoId,
    creado: !productoMatch,
  };
}

export async function guardarMesa(input: {
  id?: string;
  numero: number;
  zona?: string;
  capacidad: number;
  estado?: "libre" | "ocupada" | "reservada" | "en_cuenta";
}) {
  const auth = await requireAdminOrGerente();
  if (!auth.ok) return { ok: false as const, error: auth.error };

  if (input.id) {
    const { error } = await auth.supabase
      .from("mesas")
      .update({
        numero: input.numero,
        zona: input.zona || null,
        capacidad: input.capacidad,
        estado: input.estado ?? "libre",
      })
      .eq("id", input.id);
    if (error) return { ok: false as const, error: error.message };
  } else {
    const { error } = await auth.supabase.from("mesas").insert({
      numero: input.numero,
      zona: input.zona || null,
      capacidad: input.capacidad,
      estado: input.estado ?? "libre",
    });
    if (error) return { ok: false as const, error: error.message };
  }

  revalidatePath("/pedidos");
  revalidatePath("/admin/mesas");
  return { ok: true as const };
}

export async function eliminarMesa(mesaId: string) {
  const auth = await requireAdminOrGerente();
  if (!auth.ok) return { ok: false as const, error: auth.error };

  const { data: mesa } = await auth.supabase
    .from("mesas")
    .select("id, estado, numero")
    .eq("id", mesaId)
    .single();

  if (!mesa) return { ok: false as const, error: "Mesa no encontrada" };

  if (mesa.estado !== "libre") {
    return {
      ok: false as const,
      error: `La mesa ${mesa.numero} esta ${mesa.estado}. Anula o cobra el pedido antes de eliminarla.`,
    };
  }

  const { data: pedidoActivo } = await auth.supabase
    .from("pedidos")
    .select("id")
    .eq("mesa_id", mesaId)
    .in("estado", ["abierto", "enviado", "en_preparacion", "servido"])
    .maybeSingle();

  if (pedidoActivo) {
    return {
      ok: false as const,
      error: "Hay un pedido activo en esa mesa. Anulalo primero.",
    };
  }

  // Desvincular pedidos historicos para poder borrar la mesa (mesa_id es nullable)
  await auth.supabase.from("pedidos").update({ mesa_id: null }).eq("mesa_id", mesaId);

  const { error } = await auth.supabase.from("mesas").delete().eq("id", mesaId);
  if (error) return { ok: false as const, error: error.message };

  revalidatePath("/pedidos");
  revalidatePath("/admin/mesas");
  return { ok: true as const };
}
