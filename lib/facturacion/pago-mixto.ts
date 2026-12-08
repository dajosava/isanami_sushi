export type MedioPagoAtomico = "efectivo" | "tarjeta" | "sinpe";

export type DesgloseMixtoState = {
  efectivo: string;
  tarjeta: string;
  sinpe: string;
};

export type PartePagoMixto = {
  metodo: MedioPagoAtomico;
  monto: number;
};

export const DESGLOSE_MIXTO_VACIO: DesgloseMixtoState = {
  efectivo: "",
  tarjeta: "",
  sinpe: "",
};

export const ETIQUETA_MEDIO: Record<MedioPagoAtomico, string> = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  sinpe: "SINPE",
};

function redondear(n: number) {
  return Math.round(n * 100) / 100;
}

export function parseDesgloseMixto(desglose: DesgloseMixtoState): PartePagoMixto[] {
  const partes: PartePagoMixto[] = [];
  for (const metodo of ["efectivo", "tarjeta", "sinpe"] as const) {
    const monto = redondear(Number(desglose[metodo]) || 0);
    if (monto > 0) partes.push({ metodo, monto });
  }
  return partes;
}

export function sumaDesgloseMixto(desglose: DesgloseMixtoState): number {
  return redondear(parseDesgloseMixto(desglose).reduce((acc, p) => acc + p.monto, 0));
}

/** Valida que el desglose cubra el total. */
export function validarDesgloseMixto(
  desglose: DesgloseMixtoState,
  totalACobrar: number
): { ok: true; partes: PartePagoMixto[]; suma: number } | { ok: false; error: string } {
  const partes = parseDesgloseMixto(desglose);
  if (partes.length < 2) {
    return {
      ok: false,
      error: "En pago mixto indicá al menos dos métodos con monto",
    };
  }
  const suma = redondear(partes.reduce((acc, p) => acc + p.monto, 0));
  if (suma + 0.009 < totalACobrar) {
    return {
      ok: false,
      error: `El desglose (${suma}) no cubre el total (${totalACobrar})`,
    };
  }
  return { ok: true, partes, suma };
}
