import { unstable_cache } from "next/cache";
import { createServiceRoleClient } from "@/lib/supabase/server";
import type { CategoriaMenu } from "@/components/pedidos/mesa-pedido-client";

export const MENU_CACHE_TAG = "menu-activo-v3";

async function fetchMenuActivo(): Promise<CategoriaMenu[]> {
  const supabase = createServiceRoleClient();

  const { data: categorias } = await supabase
    .from("categorias_menu")
    .select("id, nombre, orden")
    .order("orden");

  let productos:
    | {
        id: string;
        nombre: string;
        precio_venta: number;
        descripcion: string | null;
        categoria_id: string | null;
        armado?: string | null;
      }[]
    | null = null;

  const conArmado = await supabase
    .from("productos")
    .select("id, nombre, precio_venta, descripcion, categoria_id, armado")
    .eq("activo", true)
    .order("nombre");

  if (conArmado.error) {
    const sinArmado = await supabase
      .from("productos")
      .select("id, nombre, precio_venta, descripcion, categoria_id")
      .eq("activo", true)
      .order("nombre");
    productos = sinArmado.data;
  } else {
    productos = conArmado.data;
  }

  const productosPorCategoria = new Map<
    string,
    {
      id: string;
      nombre: string;
      precio_venta: number;
      descripcion?: string | null;
      armado?: string | null;
    }[]
  >();
  for (const producto of productos ?? []) {
    if (!producto.categoria_id) continue;
    const lista = productosPorCategoria.get(producto.categoria_id) ?? [];
    lista.push({
      id: producto.id,
      nombre: producto.nombre,
      precio_venta: Number(producto.precio_venta),
      descripcion: producto.descripcion,
      armado: (producto as { armado?: string | null }).armado ?? null,
    });
    productosPorCategoria.set(producto.categoria_id, lista);
  }

  return (categorias ?? [])
    .map((categoria) => ({
      id: categoria.id,
      nombre: categoria.nombre,
      productos: productosPorCategoria.get(categoria.id) ?? [],
    }))
    .filter((categoria) => categoria.productos.length > 0);
}

/** Menú activo cacheado 5 min — invalidar con revalidateTag(MENU_CACHE_TAG) al editar catálogo. */
export const getMenuActivo = unstable_cache(fetchMenuActivo, ["menu-activo-v3"], {
  revalidate: 300,
  tags: [MENU_CACHE_TAG],
});

/** Compatibilidad con llamadas existentes que pasaban supabase. */
export async function cargarMenuActivo(): Promise<CategoriaMenu[]> {
  return getMenuActivo();
}
