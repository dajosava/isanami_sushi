export const CATEGORIAS_GASTO = [
  { value: "mercaderia", label: "Mercadería" },
  { value: "limpieza", label: "Limpieza" },
  { value: "publicidad", label: "Publicidad" },
  { value: "alquiler", label: "Alquiler" },
  { value: "servicios_publicos", label: "Servicios públicos" },
  { value: "mantenimiento", label: "Mantenimiento" },
  { value: "otros", label: "Otros" },
] as const;

export type CategoriaGasto = (typeof CATEGORIAS_GASTO)[number]["value"];

export const TASAS_IVA_COMPRA = [
  { value: 13, label: "IVA 13%" },
  { value: 1, label: "IVA 1%" },
  { value: 0, label: "Exento (0%)" },
] as const;

export type TasaIvaCompra = (typeof TASAS_IVA_COMPRA)[number]["value"];

export function esCategoriaGasto(v: string): v is CategoriaGasto {
  return CATEGORIAS_GASTO.some((c) => c.value === v);
}

export function esTasaIvaCompra(v: number): v is TasaIvaCompra {
  return v === 0 || v === 1 || v === 13;
}

export function labelCategoriaGasto(value: string): string {
  return CATEGORIAS_GASTO.find((c) => c.value === value)?.label ?? value;
}

/** Redondeo a 2 decimales (colones). */
export function redondearColon(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function calcularMontosCompra(subtotal: number, ivaPct: number) {
  const base = redondearColon(Math.max(0, subtotal));
  const impuesto = redondearColon(base * (ivaPct / 100));
  const total = redondearColon(base + impuesto);
  return { subtotal: base, totalImpuesto: impuesto, total };
}

/**
 * Partir un monto con IVA incluido → subtotal + impuesto.
 * Así el local solo digita el total de la factura/línea.
 */
export function desglosarTotalConIva(totalConIva: number, ivaPct: number) {
  const total = redondearColon(Math.max(0, totalConIva));
  if (!(ivaPct > 0)) {
    return { subtotal: total, totalImpuesto: 0, total };
  }
  const subtotal = redondearColon(total / (1 + ivaPct / 100));
  const totalImpuesto = redondearColon(total - subtotal);
  return { subtotal, totalImpuesto, total };
}

/** Tasa a guardar en cabecera cuando hay varias líneas (uniforme o la de mayor impuesto). */
export function tasaIvaCabecera(
  lineas: { ivaPct: number; totalImpuesto: number }[]
): TasaIvaCompra {
  if (lineas.length === 0) return 13;
  const tasas = [...new Set(lineas.map((l) => l.ivaPct))];
  const unica = tasas[0];
  if (tasas.length === 1 && unica != null && esTasaIvaCompra(unica)) return unica;

  const porTasa = new Map<number, number>();
  for (const l of lineas) {
    porTasa.set(l.ivaPct, (porTasa.get(l.ivaPct) ?? 0) + l.totalImpuesto);
  }
  let mejor: TasaIvaCompra = 13;
  let maxImp = -1;
  for (const [pct, imp] of porTasa) {
    if (esTasaIvaCompra(pct) && imp > maxImp) {
      maxImp = imp;
      mejor = pct;
    }
  }
  return mejor;
}
