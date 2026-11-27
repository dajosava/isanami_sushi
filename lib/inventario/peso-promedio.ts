/** Unidades estimadas a partir del stock en gramos y el peso promedio. */
export function unidadesEstimadas(stockG: number, pesoPromedioG: number | null | undefined): number | null {
  if (!pesoPromedioG || !(pesoPromedioG > 0) || !Number.isFinite(stockG)) return null;
  return stockG / pesoPromedioG;
}

/** Gramos equivalentes de una cantidad en unidades. */
export function gramosDesdeUnidades(
  unidades: number,
  pesoPromedioG: number | null | undefined
): number | null {
  if (!pesoPromedioG || !(pesoPromedioG > 0) || !Number.isFinite(unidades)) return null;
  return unidades * pesoPromedioG;
}

/** Platillos estimados que alcanzan con el stock actual. */
export function platillosEstimados(
  stockG: number,
  unidadesPorPlato: number,
  pesoPromedioG: number | null | undefined
): number | null {
  const gPorPlato = gramosDesdeUnidades(unidadesPorPlato, pesoPromedioG);
  if (gPorPlato === null || gPorPlato <= 0 || !Number.isFinite(stockG)) return null;
  return Math.floor(stockG / gPorPlato);
}

export function formatUnidadesEstimadas(unidades: number | null): string | null {
  if (unidades === null || !Number.isFinite(unidades)) return null;
  const redondeado = Math.round(unidades * 10) / 10;
  return `~${redondeado} u`;
}
