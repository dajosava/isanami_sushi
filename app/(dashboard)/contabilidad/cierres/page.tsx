import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CajaControls } from "@/components/contabilidad/caja-controls";
import { ImprimirCierreButton } from "@/components/contabilidad/imprimir-cierre-button";
import { formatColon, formatFechaHoraCR } from "@/lib/utils";
import { one } from "@/lib/relations";
import Link from "next/link";

export default async function CierresPage() {
  const supabase = createClient();
  const [{ data: turnos }, { data: cierresDiarios }] = await Promise.all([
    supabase
      .from("turnos_caja")
      .select(
        "id, abierto_en, cerrado_en, monto_apertura, monto_esperado, monto_contado, diferencia, estado, usuarios(nombre)"
      )
      .order("abierto_en", { ascending: false })
      .limit(30),
    supabase
      .from("cierres_diarios")
      .select("id, fecha, total_ventas, total_efectivo, total_tarjeta, total_sinpe")
      .order("fecha", { ascending: false })
      .limit(14),
  ]);

  const turnoAbierto = turnos?.find((t) => t.estado === "abierto");

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-2xl">Cierres de caja por turno</h1>
        <Link href="/contabilidad/reportes" className="text-sm underline hover:text-white">
          Reportes contador
        </Link>
      </div>

      <CajaControls turnoAbiertoId={turnoAbierto?.id ?? null} />

      <Card className="mb-6 overflow-x-auto">
        <CardHeader>
          <CardTitle>Turnos de caja</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="isanami-table w-full text-sm">
            <thead className="text-left">
              <tr>
                <th className="px-4 py-2">Cajero</th>
                <th className="px-4 py-2">Apertura</th>
                <th className="px-4 py-2">Esperado</th>
                <th className="px-4 py-2">Contado</th>
                <th className="px-4 py-2">Diferencia</th>
                <th className="px-4 py-2">Estado</th>
              </tr>
            </thead>
            <tbody>
              {(turnos ?? []).map((t) => (
                <tr key={t.id} className="border-b border-washi-200">
                  <td className="px-4 py-2 font-medium">{one(t.usuarios)?.nombre}</td>
                  <td className="px-4 py-2">{formatFechaHoraCR(t.abierto_en)}</td>
                  <td className="px-4 py-2">
                    {t.monto_esperado != null ? formatColon(Number(t.monto_esperado)) : "—"}
                  </td>
                  <td className="px-4 py-2">
                    {t.monto_contado != null ? formatColon(Number(t.monto_contado)) : "—"}
                  </td>
                  <td className="px-4 py-2">
                    {t.diferencia != null && (
                      <Badge tono={t.diferencia === 0 ? "exito" : t.diferencia > 0 ? "info" : "peligro"}>
                        {formatColon(Number(t.diferencia))}
                      </Badge>
                    )}
                  </td>
                  <td className="px-4 py-2 capitalize">{t.estado}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {(!turnos || turnos.length === 0) && (
            <p className="p-4 text-sm text-sumi-700">Todavia no hay turnos de caja registrados.</p>
          )}
        </CardContent>
      </Card>

      <section>
        <h2 className="mb-3 font-display text-xl">Cierres diarios anteriores</h2>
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
                    <dt>Ventas</dt>
                    <dd>{formatColon(Number(c.total_ventas ?? 0))}</dd>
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
      </section>
    </div>
  );
}
