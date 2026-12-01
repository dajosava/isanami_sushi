export type TipoModificador =
  | "base"
  | "topping"
  | "proteina_estilo"
  | "extra_proteina"
  | "extra_topping"
  | "extra_salsa";

export const TIPO_MOD_LABEL: Record<TipoModificador, string> = {
  base: "Base",
  topping: "Toppings",
  proteina_estilo: "Estilo",
  extra_proteina: "Extra proteína",
  extra_topping: "Extra topping",
  extra_salsa: "Extra salsa",
};

export type ModificadorCatalogo = {
  id: string;
  nombre: string;
  tipo: TipoModificador;
  precio_extra: number;
  orden: number;
  insumo_id: string | null;
  cantidad_insumo: number;
  unidad_medida_id: string | null;
  solo_para_producto_ids: string[] | null;
};

export type ArmadoRegla = {
  tipo: TipoModificador;
  min_seleccion: number;
  max_seleccion: number;
};

export type ModificadorSeleccion = {
  modificadorId: string;
  tipo: TipoModificador;
  nombre: string;
  cantidad: number;
  precioUnitario: number;
  insumoId?: string | null;
  cantidadInsumo?: number | null;
  unidadMedidaId?: string | null;
};

export function modificadoresParaProducto(
  catalogo: ModificadorCatalogo[],
  productoId: string,
  tipo: TipoModificador
): ModificadorCatalogo[] {
  return catalogo
    .filter((m) => m.tipo === tipo)
    .filter(
      (m) =>
        !m.solo_para_producto_ids ||
        m.solo_para_producto_ids.length === 0 ||
        m.solo_para_producto_ids.includes(productoId)
    )
    .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, "es"));
}

/** Precio unitario del extra genérico (₡700 topping, ₡500 salsa, etc.). */
export function precioExtraCatalogo(
  catalogo: ModificadorCatalogo[],
  tipo: TipoModificador
): number {
  const genericos = modificadoresParaProducto(catalogo, "", tipo).filter((m) =>
    m.nombre.toLowerCase().startsWith("extra ")
  );
  const pool = genericos.length > 0 ? genericos : catalogo.filter((m) => m.tipo === tipo);
  return Number(pool[0]?.precio_extra ?? 0);
}

/**
 * Opciones UI por tipo. Extra topping usa la lista de toppings (cada uno de pago).
 * Clave `xt:` evita choque con el mismo topping gratis.
 */
export type OpcionArmado = ModificadorCatalogo & { selectionKey: string };

export function opcionesArmadoPorTipo(
  catalogo: ModificadorCatalogo[],
  productoId: string,
  tipo: TipoModificador
): OpcionArmado[] {
  if (tipo === "extra_topping") {
    const precio = precioExtraCatalogo(catalogo, "extra_topping") || 700;
    return modificadoresParaProducto(catalogo, productoId, "topping").map((t) => ({
      ...t,
      tipo: "extra_topping" as const,
      precio_extra: precio,
      selectionKey: `xt:${t.id}`,
    }));
  }

  return modificadoresParaProducto(catalogo, productoId, tipo).map((m) => ({
    ...m,
    selectionKey: m.id,
  }));
}

export function totalExtras(selecciones: ModificadorSeleccion[]): number {
  return selecciones.reduce((acc, s) => acc + s.precioUnitario * s.cantidad, 0);
}

export function textoModificadores(selecciones: ModificadorSeleccion[]): string {
  if (!selecciones.length) return "";
  const porTipo = new Map<string, string[]>();
  for (const s of selecciones) {
    const label = TIPO_MOD_LABEL[s.tipo] ?? s.tipo;
    const list = porTipo.get(label) ?? [];
    list.push(s.cantidad > 1 ? `${s.nombre} x${s.cantidad}` : s.nombre);
    porTipo.set(label, list);
  }
  return [...porTipo.entries()]
    .map(([tipo, nombres]) => `${tipo}: ${nombres.join(", ")}`)
    .join(" · ");
}

export function validarArmadoPoke(
  reglas: ArmadoRegla[],
  selecciones: ModificadorSeleccion[]
): string | null {
  for (const regla of reglas) {
    const count = selecciones
      .filter((s) => s.tipo === regla.tipo)
      .reduce((acc, s) => acc + s.cantidad, 0);
    if (count < regla.min_seleccion) {
      return `Elige ${regla.min_seleccion} ${TIPO_MOD_LABEL[regla.tipo].toLowerCase()} (vas ${count})`;
    }
    if (count > regla.max_seleccion) {
      return `Máximo ${regla.max_seleccion} ${TIPO_MOD_LABEL[regla.tipo].toLowerCase()} (vas ${count})`;
    }
  }
  return null;
}
