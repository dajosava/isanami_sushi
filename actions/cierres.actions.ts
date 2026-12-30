"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { hoyCR, formatoFechaCR } from "@/lib/ventas/periodo";
import { rangoDiaCR } from "@/lib/contabilidad/rango-dia-cr";
import {
  buscarUltimoCierreConPdf,
  construirYGuardarPdfCierre,
  leerPdfCierreGuardado,
  urlFirmadaPdfCierre,
  type PdfCierreDescarga,
} from "@/lib/contabilidad/pdf-cierre-storage";
import {
  cargarDesgloseCajaTurno,
  cargarResumenCajaTurnos,
  type DesgloseCajaTurno,
  type GastoCajaItem,
  type RetiroCajaItem,
} from "@/lib/contabilidad/desglose-caja-turno";
import { LIMITES } from "@/lib/limites-campos";

export type { DesgloseCajaTurno, GastoCajaItem, RetiroCajaItem, PdfCierreDescarga };

function redondear2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export async function abrirTurnoCaja(montoApertura: number) {
  const supabase = createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { ok: false as const, error: "No autenticado" };

  const { data, error } = await supabase
    .from("turnos_caja")
    .insert({
      cajero_id: userData.user.id,
      monto_apertura: montoApertura,
      estado: "abierto",
    })
    .select()
    .single();

  if (error) return { ok: false as const, error: error.message };

  revalidatePath("/gestion-administrativa");
  revalidatePath("/contabilidad/cierres");
  return { ok: true as const, turnoId: data.id };
}

/** Apertura + efectivo cobrado − gastos de caja − retiros. */
export async function obtenerDesgloseCajaTurno(turnoId: string) {
  return cargarDesgloseCajaTurno(turnoId);
}

/** Registra un retiro de efectivo de la caja abierta (p. ej. dejar ~₡50.000). */
export async function registrarRetiroCaja(input: {
  turnoId: string;
  monto: number;
  motivo?: string;
}) {
  const supabase = createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { ok: false as const, error: "No autenticado" };

  const monto = redondear2(Number(input.monto));
  if (!Number.isFinite(monto) || monto <= 0) {
    return { ok: false as const, error: "Indica un monto de retiro válido" };
  }

  const motivo = (input.motivo ?? "").trim().slice(0, LIMITES.motivoRetiro);

  const { data: turno, error: errorTurno } = await supabase
    .from("turnos_caja")
    .select("id, estado")
    .eq("id", input.turnoId)
    .maybeSingle();

  if (errorTurno) return { ok: false as const, error: errorTurno.message };
  if (!turno) return { ok: false as const, error: "Turno no encontrado" };
  if (turno.estado !== "abierto") {
    return { ok: false as const, error: "Solo se pueden registrar retiros en un turno abierto" };
  }

  const { error } = await supabase.from("retiros_caja").insert({
    turno_id: input.turnoId,
    monto,
    motivo: motivo || null,
    registrado_por: userData.user.id,
  });

  if (error) {
    if (/retiros_caja|schema cache|does not exist/i.test(error.message)) {
      return {
        ok: false as const,
        error: "Falta aplicar la migración de retiros de caja (0054) en Supabase.",
      };
    }
    return { ok: false as const, error: error.message };
  }

  revalidatePath("/gestion-administrativa");
  revalidatePath("/contabilidad/cierres");
  return { ok: true as const };
}

export async function obtenerResumenCajaTurnos(
  turnos: { id: string; cajero_id: string; abierto_en: string; cerrado_en: string | null }[]
) {
  return cargarResumenCajaTurnos(turnos);
}

export async function cerrarTurnoCaja(input: { turnoId: string; montoContado: number }) {
  const supabase = createClient();

  const desgloseRes = await cargarDesgloseCajaTurno(input.turnoId);
  if (!desgloseRes.ok) return desgloseRes;

  const esperado = desgloseRes.desglose.montoEsperado;

  // Preferir RPC si existe (misma fórmula); si falla, usar el desglose calculado.
  const { data: esperadoRpc } = await supabase.rpc("calcular_monto_esperado_turno", {
    p_turno_id: input.turnoId,
  });
  const montoEsperado =
    esperadoRpc != null && Number.isFinite(Number(esperadoRpc))
      ? Number(esperadoRpc)
      : esperado;

  const diferencia = redondear2(input.montoContado - montoEsperado);

  const { error } = await supabase
    .from("turnos_caja")
    .update({
      monto_esperado: montoEsperado,
      monto_contado: input.montoContado,
      diferencia,
      estado: "cerrado",
      cerrado_en: new Date().toISOString(),
    })
    .eq("id", input.turnoId);

  if (error) return { ok: false as const, error: error.message };

  revalidatePath("/gestion-administrativa");
  revalidatePath("/contabilidad/cierres");
  return {
    ok: true as const,
    diferencia,
    desglose: {
      ...desgloseRes.desglose,
      montoEsperado,
    },
  };
}

export async function generarCierreDiario(fecha?: string) {
  const supabase = createClient();
  const fechaCierre = fecha ?? formatoFechaCR(hoyCR());
  const { startIso, endIso } = rangoDiaCR(fechaCierre);

  const { data: turnoAbierto } = await supabase
    .from("turnos_caja")
    .select("id")
    .eq("estado", "abierto")
    .limit(1)
    .maybeSingle();

  if (turnoAbierto) {
    return {
      ok: false as const,
      error: "Debés cerrar la caja (turno) antes de generar el cierre diario.",
    };
  }

  const { data: turnosReporte, error: errorTurnos } = await supabase
    .from("turnos_caja")
    .select("id")
    .eq("estado", "cerrado")
    .lte("abierto_en", endIso)
    .gte("cerrado_en", startIso)
    .limit(1);

  if (errorTurnos) return { ok: false as const, error: errorTurnos.message };

  if (!turnosReporte || turnosReporte.length === 0) {
    return {
      ok: false as const,
      error:
        "No hay turnos de caja cerrados para hoy. Primero abrí y cerrá la caja, luego generá el cierre diario.",
    };
  }

  const { data: cierre, error } = await supabase.rpc("generar_cierre_diario", {
    p_fecha: fechaCierre,
  });

  if (error) return { ok: false as const, error: error.message };

  try {
    const { url, descarga } = await construirYGuardarPdfCierre({
      cierreId: cierre.id,
      cierre: {
        fecha: fechaCierre,
        total_ventas: Number(cierre.total_ventas ?? 0),
        total_iva: Number(cierre.total_iva ?? 0),
        total_efectivo: Number(cierre.total_efectivo ?? 0),
        total_tarjeta: Number(cierre.total_tarjeta ?? 0),
        total_sinpe: Number(cierre.total_sinpe ?? 0),
        total_facturado: Number(cierre.total_facturado ?? 0),
        total_anulado: Number(cierre.total_anulado ?? 0),
      },
    });

    revalidatePath("/gestion-administrativa");
    revalidatePath("/contabilidad/cierres");
    revalidatePath("/contabilidad/reportes");
    revalidatePath("/contabilidad/reportes/cierres");

    return {
      ok: true as const,
      cierre,
      pdfUrl: url,
      pdf: descarga,
    };
  } catch (e) {
    return {
      ok: false as const,
      error: `Cierre generado, pero no se pudo guardar el PDF: ${
        e instanceof Error ? e.message : "error desconocido"
      }`,
    };
  }
}

/** Devuelve el PDF guardado del último cierre diario para descargarlo de nuevo. */
export async function descargarUltimoPdfCierre() {
  const ultimo = await buscarUltimoCierreConPdf();
  if (!ultimo) {
    return { ok: false as const, error: "No hay un PDF de cierre disponible para descargar" };
  }
  const pdf = await leerPdfCierreGuardado(ultimo.fecha, ultimo.pdfPath);
  if (!pdf) return { ok: false as const, error: "No se pudo descargar el PDF del cierre" };
  return { ok: true as const, pdf };
}

/** Abre/imprime un cierre diario anterior: URL firmada o regenera el PDF si falta. */
export async function obtenerPdfCierreDiario(cierreId: string) {
  const supabase = createClient();
  const { data: cierre, error } = await supabase
    .from("cierres_diarios")
    .select(
      "id, fecha, total_ventas, total_iva, total_efectivo, total_tarjeta, total_sinpe, total_facturado, total_anulado, pdf_path"
    )
    .eq("id", cierreId)
    .maybeSingle();

  if (error) return { ok: false as const, error: error.message };
  if (!cierre) return { ok: false as const, error: "Cierre no encontrado" };

  // Siempre regenerar para que el PDF use el formato/detalle actual (p. ej. desglose de IVA).
  try {
    const { url } = await construirYGuardarPdfCierre({
      cierreId: cierre.id,
      cierre: {
        fecha: String(cierre.fecha),
        total_ventas: Number(cierre.total_ventas ?? 0),
        total_iva: Number(cierre.total_iva ?? 0),
        total_efectivo: Number(cierre.total_efectivo ?? 0),
        total_tarjeta: Number(cierre.total_tarjeta ?? 0),
        total_sinpe: Number(cierre.total_sinpe ?? 0),
        total_facturado: Number(cierre.total_facturado ?? 0),
        total_anulado: Number(cierre.total_anulado ?? 0),
      },
    });

    if (!url) return { ok: false as const, error: "No se pudo obtener el PDF" };

    revalidatePath("/gestion-administrativa");
    revalidatePath("/contabilidad/cierres");
    revalidatePath("/contabilidad/reportes/cierres");
    return { ok: true as const, pdfUrl: url };
  } catch (e) {
    // Si falla regenerar, intenta el PDF guardado previamente
    if (cierre.pdf_path) {
      const url = await urlFirmadaPdfCierre(cierre.pdf_path);
      if (url) return { ok: true as const, pdfUrl: url };
    }
    return {
      ok: false as const,
      error: e instanceof Error ? e.message : "No se pudo generar el PDF",
    };
  }
}
