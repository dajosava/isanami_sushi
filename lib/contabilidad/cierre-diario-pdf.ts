import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { formatFechaHoraCR } from "@/lib/utils";

export type CierreDiarioPdfTotales = {
  fecha: string;
  total_ventas: number;
  total_iva: number;
  total_efectivo: number;
  total_tarjeta: number;
  total_sinpe: number;
  total_facturado: number;
  total_anulado: number;
  /** Suma de subtotales (productos) de comprobantes cobrados. */
  total_subtotal?: number;
  /** Suma del 10% de servicio de mesa (total_servicio). Incluido en ventas. */
  total_servicio?: number;
};

export type TurnoCajaPdf = {
  cajero: string;
  abierto_en: string;
  cerrado_en: string | null;
  monto_apertura: number;
  ingresos_efectivo?: number | null;
  gastos_caja?: number | null;
  retiros_caja?: number | null;
  monto_esperado: number | null;
  monto_contado: number | null;
  diferencia: number | null;
  estado: string;
};

/** Línea de IVA: proviene de factura electrónica (13% sobre subtotal + servicio). */
export type IvaDetallePdf = {
  numero_comprobante: string;
  base: number;
  iva: number;
  total: number;
  factura_electronica: boolean;
};

/** Desglose de un cobro mixto en el PDF de cierre. */
export type MixtoDetallePdf = {
  numero: string;
  efectivo: number;
  tarjeta: number;
  sinpe: number;
  /** Monto que quedó como metodo=mixto sin partes (legado). */
  sinDesglose: number;
  total: number;
};

export type ConciliacionPagosPdf = {
  efectivo: number;
  tarjeta: number;
  sinpe: number;
  /** Solo montos con metodo=mixto sin desglose efectivo/tarjeta/sinpe. */
  mixto: number;
  totalPagos: number;
  ventas: number;
  diferencia: number;
  /** Cobros mixtos con su desglose por medio. */
  mixtosDetalle: MixtoDetallePdf[];
  /** @deprecated Usar mixtosDetalle; se mantiene por compatibilidad. */
  comprobantesMixto: { numero: string; monto: number }[];
  /** Comprobantes cobrados cuyo total no coincide con la suma de pagos */
  comprobantesDescuadre: { numero: string; venta: number; pagos: number }[];
};

/** Helvetica estándar (WinAnsi) no acepta tildes ni emojis. */
function pdfSafe(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[—–]/g, "-")
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, "");
}

function colon(n: number | null | undefined) {
  if (n == null || Number.isNaN(Number(n))) return "-";
  return pdfSafe(
    `CRC ${Number(n).toLocaleString("es-CR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`
  );
}

function wrapLines(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const safe = pdfSafe(text);
  const words = safe.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];

  const lines: string[] = [];
  let current = words[0] ?? "";

  for (let i = 1; i < words.length; i++) {
    const word = words[i] ?? "";
    const next = `${current} ${word}`;
    if (font.widthOfTextAtSize(next, size) <= maxWidth) {
      current = next;
    } else {
      lines.push(current);
      current = word;
    }
  }
  lines.push(current);
  return lines;
}

export async function generarPdfCierreDiario(input: {
  restaurante: string;
  cierre: CierreDiarioPdfTotales;
  turnos: TurnoCajaPdf[];
  ivaDetalle?: IvaDetallePdf[];
  conciliacion?: ConciliacionPagosPdf;
}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  let page: PDFPage = doc.addPage([612, 792]); // LETTER
  let y = 742;
  const left = 48;
  const maxWidth = 516;
  const lineHeight = (size: number) => size + 5;

  const ensureSpace = (needed: number) => {
    if (y - needed < 48) {
      page = doc.addPage([612, 792]);
      y = 742;
    }
  };

  const drawLines = (
    text: string,
    size: number,
    opts?: { bold?: boolean; color?: RGB; width?: number; x?: number }
  ) => {
    const usedFont = opts?.bold ? fontBold : font;
    const color = opts?.color ?? rgb(0, 0, 0);
    const width = opts?.width ?? maxWidth;
    const x = opts?.x ?? left;
    const lines = wrapLines(text, usedFont, size, width);
    const step = lineHeight(size);
    ensureSpace(lines.length * step);
    for (const line of lines) {
      page.drawText(line, { x, y, size, font: usedFont, color });
      y -= step;
    }
  };

  const drawPair = (label: string, value: string) => {
    const size = 11;
    const step = lineHeight(size);
    ensureSpace(step);
    page.drawText(pdfSafe(`${label}:`), {
      x: left,
      y,
      size,
      font: fontBold,
      color: rgb(0.1, 0.1, 0.1),
    });
    page.drawText(pdfSafe(value), {
      x: left + 180,
      y,
      size,
      font,
      color: rgb(0.15, 0.15, 0.15),
    });
    y -= step;
  };

  drawLines(input.restaurante, 18, { bold: true });
  drawLines("Cierre diario", 14, { bold: true });
  drawLines(`Fecha: ${input.cierre.fecha}`, 11);
  drawLines(`Generado: ${formatFechaHoraCR(new Date())}`, 11, { color: rgb(0.3, 0.3, 0.3) });
  y -= 8;

  const conc = input.conciliacion;
  const efectivo = conc?.efectivo ?? input.cierre.total_efectivo;
  const tarjeta = conc?.tarjeta ?? input.cierre.total_tarjeta;
  const sinpe = conc?.sinpe ?? input.cierre.total_sinpe;
  const mixto = conc?.mixto ?? 0;

  const totalSubtotal = input.cierre.total_subtotal ?? 0;
  const totalServicio = input.cierre.total_servicio ?? 0;

  drawLines("Resumen de ventas del dia", 13, { bold: true });
  y -= 4;
  drawPair("Ventas totales", colon(input.cierre.total_ventas));
  drawPair("Subtotal productos", colon(totalSubtotal));
  drawPair("Servicio 10% (mesa)", colon(totalServicio));
  drawPair("IVA electronica", colon(input.cierre.total_iva));
  drawPair("Efectivo", colon(efectivo));
  drawPair("Tarjeta", colon(tarjeta));
  drawPair("SINPE", colon(sinpe));
  if (mixto > 0) {
    drawPair("Mixto (sin desglosar)", colon(mixto));
  }
  drawPair("Comprobantes cobrados", String(input.cierre.total_facturado));
  drawPair("Comprobantes anulados", String(input.cierre.total_anulado));
  y -= 6;

  const mixtosDetalle = conc?.mixtosDetalle ?? [];
  if (mixtosDetalle.length > 0) {
    drawLines("Cobros mixtos (desglose)", 12, { bold: true });
    y -= 2;
    for (const m of mixtosDetalle) {
      ensureSpace(90);
      drawLines(m.numero, 11, { bold: true });
      drawPair("Total mixto", colon(m.total));
      if (m.efectivo > 0) drawPair("  Efectivo", colon(m.efectivo));
      if (m.tarjeta > 0) drawPair("  Tarjeta", colon(m.tarjeta));
      if (m.sinpe > 0) drawPair("  SINPE", colon(m.sinpe));
      if (m.sinDesglose > 0) drawPair("  Sin desglose", colon(m.sinDesglose));
      y -= 4;
    }
    y -= 4;
  }

  const ivaLines = input.ivaDetalle ?? [];
  drawLines("Detalle del IVA", 13, { bold: true });
  y -= 2;
  drawLines(
    "El IVA solo se cobra y registra si al cobrar se marco el checkbox de factura electronica (13% sobre subtotal + servicio). Sin el check, el comprobante no aporta IVA.",
    9,
    { color: rgb(0.35, 0.35, 0.35) }
  );
  y -= 6;

  if (ivaLines.length === 0) {
    drawLines("Ningun comprobante del dia tuvo el checkbox de factura electronica / IVA.", 11);
  } else {
    drawPair("Comprobantes con IVA", String(ivaLines.length));
    const sumaIva = ivaLines.reduce((acc, l) => acc + l.iva, 0);
    const sumaBase = ivaLines.reduce((acc, l) => acc + l.base, 0);
    drawPair("Base gravada", colon(sumaBase));
    drawPair("Suma IVA desglosado", colon(sumaIva));
    y -= 4;

    for (const line of ivaLines) {
      ensureSpace(70);
      drawLines(line.numero_comprobante, 11, { bold: true });
      drawPair("Base (subtotal+serv.)", colon(line.base));
      drawPair("IVA 13%", colon(line.iva));
      drawPair("Total comprobante", colon(line.total));
      y -= 4;
    }
  }
  y -= 8;

  drawLines("Cierres de caja (turnos)", 13, { bold: true });
  y -= 4;

  if (input.turnos.length === 0) {
    drawLines("No hay turnos de caja para este dia.", 11);
  } else {
    for (const [i, t] of input.turnos.entries()) {
      ensureSpace(190);
      drawLines(`Turno ${i + 1} - ${t.cajero}`, 12, { bold: true });
      drawPair("Estado", t.estado);
      drawPair("Apertura", formatFechaHoraCR(t.abierto_en));
      drawPair("Cierre", t.cerrado_en ? formatFechaHoraCR(t.cerrado_en) : "-");
      drawPair("Monto apertura", colon(t.monto_apertura));
      drawPair("+ Ventas efectivo", colon(t.ingresos_efectivo));
      drawPair("- Gastos de caja", colon(t.gastos_caja));
      drawPair("- Retiros de efectivo", colon(t.retiros_caja));
      drawPair("Deberia quedar (esperado)", colon(t.monto_esperado));
      drawPair("Contado", colon(t.monto_contado));
      drawPair("Diferencia", colon(t.diferencia));
      y -= 8;
    }
  }

  y -= 8;
  drawLines(
    "Este reporte consolida el cierre diario de ventas y los turnos de caja del dia.",
    9,
    { color: rgb(0.4, 0.4, 0.4) }
  );

  const bytes = await doc.save();
  return Buffer.from(bytes);
}
