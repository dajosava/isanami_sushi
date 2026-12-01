import { createClient } from "@/lib/supabase/server";
import type {
  ArmadoRegla,
  ModificadorCatalogo,
  TipoModificador,
} from "@/lib/pedidos/modificadores";

export async function cargarDatosArmadoPoke(): Promise<{
  catalogo: ModificadorCatalogo[];
  reglasPorProducto: Record<string, ArmadoRegla[]>;
}> {
  try {
    const supabase = createClient();
    const [{ data: mods, error: errMods }, { data: reglas, error: errReglas }] =
      await Promise.all([
        supabase
          .from("modificadores_catalogo")
          .select(
            "id, nombre, tipo, precio_extra, orden, insumo_id, cantidad_insumo, unidad_medida_id, solo_para_producto_ids"
          )
          .eq("activo", true)
          .order("orden"),
        supabase
          .from("productos_armado_reglas")
          .select("producto_id, tipo, min_seleccion, max_seleccion"),
      ]);

    if (errMods || errReglas) {
      return { catalogo: [], reglasPorProducto: {} };
    }

    const catalogo: ModificadorCatalogo[] = (mods ?? []).map((m) => ({
      id: m.id as string,
      nombre: m.nombre as string,
      tipo: m.tipo as TipoModificador,
      precio_extra: Number(m.precio_extra ?? 0),
      orden: Number(m.orden ?? 0),
      insumo_id: (m.insumo_id as string | null) ?? null,
      cantidad_insumo: Number(m.cantidad_insumo ?? 1),
      unidad_medida_id: (m.unidad_medida_id as string | null) ?? null,
      solo_para_producto_ids: (m.solo_para_producto_ids as string[] | null) ?? null,
    }));

    const reglasPorProducto: Record<string, ArmadoRegla[]> = {};
    for (const r of reglas ?? []) {
      const pid = r.producto_id as string;
      const list = reglasPorProducto[pid] ?? [];
      list.push({
        tipo: r.tipo as TipoModificador,
        min_seleccion: Number(r.min_seleccion),
        max_seleccion: Number(r.max_seleccion),
      });
      reglasPorProducto[pid] = list;
    }

    return { catalogo, reglasPorProducto };
  } catch {
    return { catalogo: [], reglasPorProducto: {} };
  }
}
