import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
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
};

export type TurnoCajaPdf = {
  cajero: string;
  abierto_en: string;
  cerrado_en: string | null;
  monto_apertura: number;
  monto_esperado: number | null;
  monto_contado: number | null;
  diferencia: number | null;
  estado: string;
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

export async function generarPdfCierreDiario(input: {
  restaurante: string;
  cierre: CierreDiarioPdfTotales;
  turnos: TurnoCajaPdf[];
}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  let page = doc.addPage([612, 792]); // LETTER
  let y = 742;
  const left = 48;
  const maxWidth = 516;
  const lineGap = 16;

  const ensureSpace = (needed: number) => {
    if (y - needed < 48) {
      page = doc.addPage([612, 792]);
      y = 742;
    }
  };

  const draw = (text: string, size: number, bold = false, color = rgb(0, 0, 0)) => {
    ensureSpace(size + 8);
    page.drawText(pdfSafe(text), {
      x: left,
      y,
      size,
      font: bold ? fontBold : font,
      color,
      maxWidth,
    });
    y -= lineGap + (size > 12 ? 4 : 0);
  };

  const drawPair = (label: string, value: string) => {
    ensureSpace(18);
    page.drawText(pdfSafe(`${label}:`), {
      x: left,
      y,
      size: 11,
      font: fontBold,
      color: rgb(0.1, 0.1, 0.1),
    });
    page.drawText(pdfSafe(value), {
      x: left + 180,
      y,
      size: 11,
      font,
      color: rgb(0.15, 0.15, 0.15),
      maxWidth: maxWidth - 180,
    });
    y -= lineGap;
  };

  draw(input.restaurante, 18, true);
  draw("Cierre diario", 14, true);
  draw(`Fecha: ${input.cierre.fecha}`, 11);
  draw(`Generado: ${formatFechaHoraCR(new Date())}`, 11, false, rgb(0.3, 0.3, 0.3));
  y -= 8;

  draw("Resumen de ventas del dia", 13, true);
  y -= 4;
  drawPair("Ventas totales", colon(input.cierre.total_ventas));
  drawPair("IVA", colon(input.cierre.total_iva));
  drawPair("Efectivo", colon(input.cierre.total_efectivo));
  drawPair("Tarjeta", colon(input.cierre.total_tarjeta));
  drawPair("SINPE", colon(input.cierre.total_sinpe));
  drawPair("Comprobantes cobrados", String(input.cierre.total_facturado));
  drawPair("Comprobantes anulados", String(input.cierre.total_anulado));
  y -= 10;

  draw("Cierres de caja (turnos)", 13, true);
  y -= 4;

  if (input.turnos.length === 0) {
    draw("No hay turnos de caja para este dia.", 11);
  } else {
    for (const [i, t] of input.turnos.entries()) {
      ensureSpace(120);
      draw(`Turno ${i + 1} — ${t.cajero}`, 12, true);
      drawPair("Estado", t.estado);
      drawPair("Apertura", formatFechaHoraCR(t.abierto_en));
      drawPair("Cierre", t.cerrado_en ? formatFechaHoraCR(t.cerrado_en) : "-");
      drawPair("Monto apertura", colon(t.monto_apertura));
      drawPair("Esperado", colon(t.monto_esperado));
      drawPair("Contado", colon(t.monto_contado));
      drawPair("Diferencia", colon(t.diferencia));
      y -= 8;
    }
  }

  y -= 8;
  draw(
    "Este reporte consolida el cierre diario de ventas y los turnos de caja del dia.",
    9,
    false,
    rgb(0.4, 0.4, 0.4)
  );

  const bytes = await doc.save();
  return Buffer.from(bytes);
}
