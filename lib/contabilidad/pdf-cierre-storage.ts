import { createClient, createServiceRoleClient } from "@/lib/supabase/server";
import { rangoDiaCR } from "@/lib/contabilidad/rango-dia-cr";
import {
  generarPdfCierreDiario,
  type CierreDiarioPdfTotales,
  type ConciliacionPagosPdf,
  type IvaDetallePdf,
  type TurnoCajaPdf,
} from "@/lib/contabilidad/cierre-diario-pdf";
import { getRestauranteConfig } from "@/lib/restaurante/config";
import { one } from "@/lib/relations";
import { getUsuarioActual } from "@/lib/auth/usuario";
import type { Rol } from "@/lib/auth/roles";

const BUCKET = "cierres-diarios";
const SIGNED_TTL_SEC = 60 * 60 * 24 * 7; // 7 días
/** Mismos roles que la policy de lectura del bucket (0045). */
const ROLES_PDF_CIERRE: Rol[] = ["admin", "gerente", "contador", "cajero"];

export type PdfCierreDescarga = {
  fecha: string;
  nombreArchivo: string;
  base64: string;
};

function nombrePdfCierre(fecha: string) {
  return `cierre-diario-${fecha}.pdf`;
}

export async function cargarTurnosCierrePdf(fechaYYYYMMDD: string): Promise<TurnoCajaPdf[]> {
  const supabase = createClient();
  const { startIso, endIso } = rangoDiaCR(fechaYYYYMMDD);

  const { data } = await supabase
    .from("turnos_caja")
    .select(
      "id, cajero_id, abierto_en, cerrado_en, monto_apertura, monto_esperado, monto_contado, diferencia, estado, usuarios(nombre)"
    )
    .eq("estado", "cerrado")
    .lte("abierto_en", endIso)
    .gte("cerrado_en", startIso)
    .order("abierto_en", { ascending: true });

  const turnos = data ?? [];
  if (turnos.length === 0) return [];

  const { cargarResumenCajaTurnos } = await import(
    "@/lib/contabilidad/desglose-caja-turno"
  );
  const resumen = await cargarResumenCajaTurnos(
    turnos.map((t) => ({
      id: t.id,
      cajero_id: t.cajero_id,
      abierto_en: t.abierto_en,
      cerrado_en: t.cerrado_en,
    }))
  );

  return turnos.map((t) => {
    const r = resumen[t.id];
    return {
      cajero: one(t.usuarios)?.nombre ?? "Cajero",
      abierto_en: t.abierto_en,
      cerrado_en: t.cerrado_en,
      monto_apertura: Number(t.monto_apertura ?? 0),
      ingresos_efectivo: r?.ingresosEfectivo ?? 0,
      gastos_caja: r?.gastosCaja ?? 0,
      retiros_caja: r?.retirosCaja ?? 0,
      monto_esperado: t.monto_esperado != null ? Number(t.monto_esperado) : null,
      monto_contado: t.monto_contado != null ? Number(t.monto_contado) : null,
      diferencia: t.diferencia != null ? Number(t.diferencia) : null,
      estado: t.estado,
    };
  });
}

/**
 * Medios del día alineados a lo vendido (total_comprobante).
 * Si hay varios pagos, reparte la venta en proporción a cada pago.
 * Los cobros mixtos se desglosan en efectivo / tarjeta / SINPE cuando hay partes.
 */
export async function cargarConciliacionPagosPdf(
  fechaYYYYMMDD: string,
  ventasTotales: number
): Promise<ConciliacionPagosPdf> {
  const supabase = createClient();
  const { startIso, endIso } = rangoDiaCR(fechaYYYYMMDD);

  const { data: facturas } = await supabase
    .from("facturas")
    .select("id, numero_comprobante, medio_pago, total_comprobante, pagos(metodo, monto)")
    .eq("estado", "cobrada")
    .gte("fecha_emision", startIso)
    .lte("fecha_emision", endIso);

  let efectivo = 0;
  let tarjeta = 0;
  let sinpe = 0;
  let mixto = 0;
  const mixtosDetalle: ConciliacionPagosPdf["mixtosDetalle"] = [];
  const comprobantesMixto: ConciliacionPagosPdf["comprobantesMixto"] = [];

  for (const f of facturas ?? []) {
    const pagos = Array.isArray(f.pagos) ? f.pagos : f.pagos ? [f.pagos] : [];
    const venta = Number(f.total_comprobante ?? 0);
    const sumaPagos = pagos.reduce((a, p) => a + Number(p.monto ?? 0), 0);

    let ef = 0;
    let tar = 0;
    let sin = 0;
    let mixSinDesglose = 0;

    for (const p of pagos) {
      const bruto = Number(p.monto ?? 0);
      const asignado =
        sumaPagos > 0 ? Math.round(((venta * bruto) / sumaPagos) * 100) / 100 : 0;
      const metodo = String(p.metodo ?? "");
      if (metodo === "efectivo") ef += asignado;
      else if (metodo === "tarjeta") tar += asignado;
      else if (metodo === "sinpe") sin += asignado;
      else if (metodo === "mixto") mixSinDesglose += asignado;
    }

    efectivo += ef;
    tarjeta += tar;
    sinpe += sin;
    mixto += mixSinDesglose;

    const metodosAtomicos = new Set(
      pagos
        .map((p) => String(p.metodo ?? ""))
        .filter((m) => m === "efectivo" || m === "tarjeta" || m === "sinpe")
    );
    const esMixto =
      String(f.medio_pago ?? "") === "mixto" ||
      mixSinDesglose > 0 ||
      metodosAtomicos.size >= 2;

    if (esMixto) {
      const totalMixto = Math.round((ef + tar + sin + mixSinDesglose) * 100) / 100;
      mixtosDetalle.push({
        numero: f.numero_comprobante,
        efectivo: Math.round(ef * 100) / 100,
        tarjeta: Math.round(tar * 100) / 100,
        sinpe: Math.round(sin * 100) / 100,
        sinDesglose: Math.round(mixSinDesglose * 100) / 100,
        total: totalMixto,
      });
      if (mixSinDesglose > 0) {
        comprobantesMixto.push({
          numero: f.numero_comprobante,
          monto: Math.round(mixSinDesglose * 100) / 100,
        });
      }
    }
  }

  const round2 = (n: number) => Math.round(n * 100) / 100;
  efectivo = round2(efectivo);
  tarjeta = round2(tarjeta);
  sinpe = round2(sinpe);
  mixto = round2(mixto);
  const totalPagos = round2(efectivo + tarjeta + sinpe + mixto);

  return {
    efectivo,
    tarjeta,
    sinpe,
    mixto,
    totalPagos,
    ventas: round2(ventasTotales),
    diferencia: round2(ventasTotales - totalPagos),
    mixtosDetalle,
    comprobantesMixto,
    comprobantesDescuadre: [],
  };
}

/** Totales de subtotal y servicio 10% del día (comprobantes cobrados). */
export async function cargarServicioTotalesCierrePdf(fechaYYYYMMDD: string): Promise<{
  totalSubtotal: number;
  totalServicio: number;
}> {
  const supabase = createClient();
  const { startIso, endIso } = rangoDiaCR(fechaYYYYMMDD);

  const { data } = await supabase
    .from("facturas")
    .select("subtotal, total_servicio")
    .eq("estado", "cobrada")
    .gte("fecha_emision", startIso)
    .lte("fecha_emision", endIso);

  const round2 = (n: number) => Math.round(n * 100) / 100;
  let totalSubtotal = 0;
  let totalServicio = 0;

  for (const f of data ?? []) {
    totalSubtotal += Number(f.subtotal ?? 0);
    totalServicio += Number(f.total_servicio ?? 0);
  }

  return {
    totalSubtotal: round2(totalSubtotal),
    totalServicio: round2(totalServicio),
  };
}

/**
 * Solo comprobantes donde al cobrar se marcó factura electrónica
 * (checkbox → factura_electronica = true e IVA 13% registrado).
 */
export async function cargarIvaDetalleCierrePdf(fechaYYYYMMDD: string): Promise<IvaDetallePdf[]> {
  const supabase = createClient();
  const { startIso, endIso } = rangoDiaCR(fechaYYYYMMDD);

  const { data } = await supabase
    .from("facturas")
    .select(
      "numero_comprobante, subtotal, total_servicio, total_impuesto, total_comprobante, factura_electronica, fecha_emision"
    )
    .eq("estado", "cobrada")
    .eq("factura_electronica", true)
    .gt("total_impuesto", 0)
    .gte("fecha_emision", startIso)
    .lte("fecha_emision", endIso)
    .order("fecha_emision", { ascending: true });

  return (data ?? []).map((f) => {
    const subtotal = Number(f.subtotal ?? 0);
    const servicio = Number(f.total_servicio ?? 0);
    const iva = Number(f.total_impuesto ?? 0);
    return {
      numero_comprobante: f.numero_comprobante,
      base: Math.round((subtotal + servicio) * 100) / 100,
      iva,
      total: Number(f.total_comprobante ?? 0),
      factura_electronica: true,
    };
  });
}

export async function construirYGuardarPdfCierre(input: {
  cierreId: string;
  cierre: CierreDiarioPdfTotales;
}): Promise<{ path: string; url: string | null; descarga: PdfCierreDescarga }> {
  const config = await getRestauranteConfig();
  const [turnos, ivaDetalle, conciliacion, servicioTotales] = await Promise.all([
    cargarTurnosCierrePdf(input.cierre.fecha),
    cargarIvaDetalleCierrePdf(input.cierre.fecha),
    cargarConciliacionPagosPdf(input.cierre.fecha, input.cierre.total_ventas),
    cargarServicioTotalesCierrePdf(input.cierre.fecha),
  ]);

  // IVA del reporte = solo checkbox factura electrónica (no otros impuestos)
  const ivaSoloElectronica = Math.round(
    ivaDetalle.reduce((acc, l) => acc + l.iva, 0) * 100
  ) / 100;
  const cierrePdf = {
    ...input.cierre,
    total_iva: ivaSoloElectronica,
    total_efectivo: conciliacion.efectivo,
    total_tarjeta: conciliacion.tarjeta,
    total_sinpe: conciliacion.sinpe,
    total_subtotal: servicioTotales.totalSubtotal,
    total_servicio: servicioTotales.totalServicio,
  };

  const pdf = await generarPdfCierreDiario({
    restaurante: config?.nombre_comercial ?? "Isanami Sushi",
    cierre: cierrePdf,
    turnos,
    ivaDetalle,
    conciliacion,
  });

  const filename = nombrePdfCierre(input.cierre.fecha);
  const storagePath = `${input.cierre.fecha}/${filename}`;
  const admin = createServiceRoleClient();

  const { error: uploadError } = await admin.storage.from(BUCKET).upload(storagePath, pdf, {
    contentType: "application/pdf",
    upsert: true,
  });

  if (uploadError) {
    throw new Error(uploadError.message);
  }

  const { data: signed } = await admin.storage
    .from(BUCKET)
    .createSignedUrl(storagePath, SIGNED_TTL_SEC);

  await admin
    .from("cierres_diarios")
    .update({
      pdf_path: storagePath,
      pdf_url: signed?.signedUrl ?? null,
      total_iva: ivaSoloElectronica,
      total_efectivo: conciliacion.efectivo,
      total_tarjeta: conciliacion.tarjeta,
      total_sinpe: conciliacion.sinpe,
    })
    .eq("id", input.cierreId);

  return {
    path: storagePath,
    url: signed?.signedUrl ?? null,
    descarga: {
      fecha: input.cierre.fecha,
      nombreArchivo: filename,
      base64: pdf.toString("base64"),
    },
  };
}

/**
 * Último cierre diario con PDF guardado. Usa service role tras validar el rol,
 * porque el cajero puede generar el cierre pero RLS no le deja leer la tabla.
 */
export async function buscarUltimoCierreConPdf(): Promise<{
  fecha: string;
  pdfPath: string;
} | null> {
  const usuario = await getUsuarioActual();
  if (!usuario?.activo || !ROLES_PDF_CIERRE.includes(usuario.rol)) return null;

  try {
    const admin = createServiceRoleClient();
    const { data } = await admin
      .from("cierres_diarios")
      .select("fecha, pdf_path")
      .not("pdf_path", "is", null)
      .order("fecha", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!data?.pdf_path) return null;
    return { fecha: String(data.fecha), pdfPath: String(data.pdf_path) };
  } catch {
    return null;
  }
}

export async function leerPdfCierreGuardado(
  fecha: string,
  pdfPath: string
): Promise<PdfCierreDescarga | null> {
  const admin = createServiceRoleClient();
  const { data, error } = await admin.storage.from(BUCKET).download(pdfPath);
  if (error || !data) return null;
  return {
    fecha,
    nombreArchivo: nombrePdfCierre(fecha),
    base64: Buffer.from(await data.arrayBuffer()).toString("base64"),
  };
}

export async function urlFirmadaPdfCierre(pdfPath: string): Promise<string | null> {
  const admin = createServiceRoleClient();
  const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(pdfPath, SIGNED_TTL_SEC);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}
