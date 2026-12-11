import { createClient } from "@/lib/supabase/server";
import { requireRolReportesContador } from "@/lib/auth/usuario";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatColon } from "@/lib/utils";
import { ImprimirCierreButton } from "@/components/contabilidad/imprimir-cierre-button";
import Link from "next/link";

export default async function ReportesCierresDiariosPage() {
  await requireRolReportesContador();
  const supabase = createClient();
  const { data: cierresDiarios } = await supabase
    .from("cierres_diarios")
    .select(
      "id, fecha, total_ventas, total_iva, total_efectivo, total_tarjeta, total_sinpe"
    )
    .order("fecha", { ascending: false })
    .limit(30);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-2xl">Cierres diarios</h1>
        <Link href="/contabilidad/reportes" className="text-sm underline hover:text-white">
          Reportes contador
        </Link>
      </div>

      <div className="isanami-card-grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
        {(cierresDiarios ?? []).map((c) => (
          <Card key={c.id}>
            <CardHeader>
              <CardTitle>
                {new Date(`${c.fecha}T12:00:00-06:00`).toLocaleDateString("es-CR", {
                  timeZone: "America/Costa_Rica",
                })}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="space-y-1 text-sm text-sumi-700">
                <div className="flex justify-between">
                  <dt>Ventas totales</dt>
                  <dd>{formatColon(Number(c.total_ventas ?? 0))}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>IVA recaudado</dt>
                  <dd>{formatColon(Number(c.total_iva ?? 0))}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Efectivo</dt>
                  <dd>{formatColon(Number(c.total_efectivo ?? 0))}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Tarjeta</dt>
                  <dd>{formatColon(Number(c.total_tarjeta ?? 0))}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>SINPE</dt>
                  <dd>{formatColon(Number(c.total_sinpe ?? 0))}</dd>
                </div>
              </dl>
              <ImprimirCierreButton cierreId={c.id} />
            </CardContent>
          </Card>
        ))}

        {(!cierresDiarios || cierresDiarios.length === 0) && (
          <p className="text-sm text-washi-50">Todavía no hay cierres diarios generados.</p>
        )}
      </div>
    </div>
  );
}
