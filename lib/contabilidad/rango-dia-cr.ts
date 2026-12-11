/** Inicio/fin del día calendario en America/Costa_Rica (UTC-6 fijo). */
export function rangoDiaCR(fechaYYYYMMDD: string): { startIso: string; endIso: string } {
  const start = new Date(`${fechaYYYYMMDD}T00:00:00.000-06:00`);
  const end = new Date(`${fechaYYYYMMDD}T23:59:59.999-06:00`);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}
