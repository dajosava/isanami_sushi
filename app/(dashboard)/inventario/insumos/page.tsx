import { createClient } from "@/lib/supabase/server";
import { InsumoForm } from "@/components/inventario/insumo-form";
import { InsumosTabla } from "@/components/inventario/insumos-tabla";
import { one } from "@/lib/relations";
import Link from "next/link";

export default async function InsumosPage() {
  const supabase = createClient();
  const [{ data: insumos }, { data: unidades }, { data: recetas }] = await Promise.all([
    supabase
      .from("insumos")
      .select(
        "id, nombre, stock_actual, stock_minimo, costo_unitario_promedio, unidad_medida_id, peso_promedio_g, unidades_medida(abreviatura)"
      )
      .order("nombre"),
    supabase.from("unidades_medida").select("id, nombre, abreviatura").order("nombre"),
    supabase
      .from("recetas")
      .select("insumo_id, cantidad_requerida, productos(nombre, activo)"),
  ]);

  const vinculadosAlMenu = new Set(
    (recetas ?? []).map((r) => r.insumo_id as string).filter(Boolean)
  );

  const recetasPorInsumo = new Map<
    string,
    { productoNombre: string; unidadesPorPlato: number }[]
  >();
  for (const r of recetas ?? []) {
    const producto = one(r.productos);
    if (!producto || producto.activo === false) continue;
    const list = recetasPorInsumo.get(r.insumo_id as string) ?? [];
    list.push({
      productoNombre: String(producto.nombre),
      unidadesPorPlato: Number(r.cantidad_requerida ?? 0),
    });
    recetasPorInsumo.set(r.insumo_id as string, list);
  }

  const filas = (insumos ?? []).map((insumo) => ({
    id: insumo.id as string,
    nombre: insumo.nombre as string,
    stock_actual: Number(insumo.stock_actual ?? 0),
    stock_minimo: Number(insumo.stock_minimo ?? 0),
    costo_unitario_promedio: Number(insumo.costo_unitario_promedio ?? 0),
    unidad: one(insumo.unidades_medida)?.abreviatura ?? "",
    unidad_medida_id: (insumo.unidad_medida_id as string | null) ?? "",
    peso_promedio_g:
      insumo.peso_promedio_g === null || insumo.peso_promedio_g === undefined
        ? null
        : Number(insumo.peso_promedio_g),
    en_menu: vinculadosAlMenu.has(insumo.id as string),
    recetas: recetasPorInsumo.get(insumo.id as string) ?? [],
  }));

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-2xl">Insumos</h1>
        <div className="flex gap-3 text-sm">
          <Link href="/inventario/compras" className="underline hover:text-white">
            Compras
          </Link>
          <Link href="/inventario/recetas" className="underline hover:text-white">
            Recetas
          </Link>
        </div>
      </div>

      <InsumoForm unidades={unidades ?? []} />

      <InsumosTabla insumos={filas} unidades={unidades ?? []} />
    </div>
  );
}
