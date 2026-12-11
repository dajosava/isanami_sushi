import { createClient, createServiceRoleClient } from "@/lib/supabase/server";
import { rangoDiaCR } from "@/lib/contabilidad/rango-dia-cr";
import {
  generarPdfCierreDiario,
  type CierreDiarioPdfTotales,
  type TurnoCajaPdf,
} from "@/lib/contabilidad/cierre-diario-pdf";
import { getRestauranteConfig } from "@/lib/restaurante/config";
import { one } from "@/lib/relations";

const BUCKET = "cierres-diarios";
const SIGNED_TTL_SEC = 60 * 60 * 24 * 7; // 7 días

export async function cargarTurnosCierrePdf(fechaYYYYMMDD: string): Promise<TurnoCajaPdf[]> {
  const supabase = createClient();
  const { startIso, endIso } = rangoDiaCR(fechaYYYYMMDD);

  const { data } = await supabase
    .from("turnos_caja")
    .select(
      "abierto_en, cerrado_en, monto_apertura, monto_esperado, monto_contado, diferencia, estado, usuarios(nombre)"
    )
    .eq("estado", "cerrado")
    .lte("abierto_en", endIso)
    .gte("cerrado_en", startIso)
    .order("abierto_en", { ascending: true });

  return (data ?? []).map((t) => ({
    cajero: one(t.usuarios)?.nombre ?? "Cajero",
    abierto_en: t.abierto_en,
    cerrado_en: t.cerrado_en,
    monto_apertura: Number(t.monto_apertura ?? 0),
    monto_esperado: t.monto_esperado != null ? Number(t.monto_esperado) : null,
    monto_contado: t.monto_contado != null ? Number(t.monto_contado) : null,
    diferencia: t.diferencia != null ? Number(t.diferencia) : null,
    estado: t.estado,
  }));
}

export async function construirYGuardarPdfCierre(input: {
  cierreId: string;
  cierre: CierreDiarioPdfTotales;
}): Promise<{ path: string; url: string | null }> {
  const config = await getRestauranteConfig();
  const turnos = await cargarTurnosCierrePdf(input.cierre.fecha);
  const pdf = await generarPdfCierreDiario({
    restaurante: config?.nombre_comercial ?? "Isanami Sushi",
    cierre: input.cierre,
    turnos,
  });

  const filename = `cierre-diario-${input.cierre.fecha}.pdf`;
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
    })
    .eq("id", input.cierreId);

  return { path: storagePath, url: signed?.signedUrl ?? null };
}

export async function urlFirmadaPdfCierre(pdfPath: string): Promise<string | null> {
  const admin = createServiceRoleClient();
  const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(pdfPath, SIGNED_TTL_SEC);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}
