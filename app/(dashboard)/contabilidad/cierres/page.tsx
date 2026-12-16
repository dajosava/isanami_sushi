import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ImprimirCierreButton } from "@/components/contabilidad/imprimir-cierre-button";
import { cargarResumenCajaTurnos } from "@/lib/contabilidad/desglose-caja-turno";
import { formatColon, formatFechaHoraCR } from "@/lib/utils";
import { one } from "@/lib/relations";
import Link from "next/link";

export default async function CierresPage() {
  const supabase = createClient();
  const [{ data: turnos }, { data: cierresDiarios }] = await Promise.all([
    supabase
      .from("turnos_caja")
      .select(
        "id, cajero_id, abierto_en, cerrado_en, monto_apertura, monto_esperado, monto_contado, diferencia, estado, usuarios(nombre)"
      )
      .order("abierto_en", { ascending: false })
      .limit(30),
    supabase
      .from("cierres_diarios")
      .select("id, fecha, total_ventas, total_efectivo, total_tarjeta, total_sinpe")
      .order("fecha", { ascending: false })
      .limit(62),
  ]);

  const resumenPorTurno = await cargarResumenCajaTurnos(
    (turnos ?? []).map((t) => ({
      id: t.id,
      cajero_id: t.cajero_id,
      abierto_en: t.abierto_en,
      cerrado_en: t.cerrado_en,
    }))
  );

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-2xl">Cierres de caja por turno</h1>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link href="/gestion-administrativa" className="underline hover:text-white">
            Gestión Administrativa
          </Link>
          <Link href="/contabilidad/reportes" className="underline hover:text-white">
            Reportes contador
          </Link>
        </div>
      </div>

      <Card className="mb-6 overflow-x-auto">
        <CardHeader>
          <CardTitle>Turnos de caja</CardTitle>
          <p className="text-sm font-normal text-sumi-600">
            Esperado = apertura + efectivo cobrado − gastos de caja − retiros
          </p>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="isanami-table w-full text-sm">
            <thead className="text-left">
              <tr>
                <th className="px-4 py-2">Cajero</th>
                <th className="px-4 py-2">Horario</th>
                <th className="px-4 py-2">Apertura</th>
                <th className="px-4 py-2">Efectivo</th>
                <th className="px-4 py-2">Gastos caja</th>
                <th className="px-4 py-2">Retiros</th>
                <th className="px-4 py-2">Esperado</th>
                <th className="px-4 py-2">Contado</th>
                <th className="px-4 py-2">Diferencia</th>
                <th className="px-4 py-2">Estado</th>
              </tr>
            </thead>
            <tbody>
              {(turnos ?? []).map((t) => {
                const resumen = resumenPorTurno[t.id];
                const apertura = Number(t.monto_apertura ?? 0);
                const ingresos = resumen?.ingresosEfectivo ?? 0;
                const gastos = resumen?.gastosCaja ?? 0;
                const retiros = resumen?.retirosCaja ?? 0;
                const esperadoCalculado =
                  Math.round((apertura + ingresos - gastos - retiros) * 100) / 100;
                const esperado =
                  t.monto_esperado != null ? Number(t.monto_esperado) : esperadoCalculado;

                return (
                  <tr key={t.id} className="border-b border-washi-200 align-top">
                    <td className="px-4 py-2 font-medium">{one(t.usuarios)?.nombre}</td>
                    <td className="px-4 py-2 whitespace-nowrap text-xs text-sumi-700">
                      <span className="block">{formatFechaHoraCR(t.abierto_en)}</span>
                      {t.cerrado_en ? (
                        <span className="block">→ {formatFechaHoraCR(t.cerrado_en)}</span>
                      ) : (
                        <span className="block text-sumi-500">En curso</span>
                      )}
                    </td>
                    <td className="px-4 py-2 tabular-nums">{formatColon(apertura)}</td>
                    <td className="px-4 py-2 tabular-nums">{formatColon(ingresos)}</td>
                    <td className="px-4 py-2 tabular-nums">
                      {gastos > 0 ? (
                        <span className="text-vermillion">{formatColon(gastos)}</span>
                      ) : (
                        formatColon(0)
                      )}
                    </td>
                    <td className="px-4 py-2 tabular-nums">
                      {retiros > 0 ? (
                        <span className="text-vermillion">{formatColon(retiros)}</span>
                      ) : (
                        formatColon(0)
                      )}
                    </td>
                    <td className="px-4 py-2 tabular-nums font-medium">
                      {formatColon(esperado)}
                    </td>
                    <td className="px-4 py-2 tabular-nums">
                      {t.monto_contado != null ? formatColon(Number(t.monto_contado)) : "—"}
                    </td>
                    <td className="px-4 py-2">
                      {t.diferencia != null && (
                        <Badge
                          tono={
                            t.diferencia === 0 ? "exito" : t.diferencia > 0 ? "info" : "peligro"
                          }
                        >
                          {formatColon(Number(t.diferencia))}
                        </Badge>
                      )}
                    </td>
                    <td className="px-4 py-2 capitalize">{t.estado}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {(!turnos || turnos.length === 0) && (
            <p className="p-4 text-sm text-sumi-700">Todavia no hay turnos de caja registrados.</p>
          )}
        </CardContent>
      </Card>

      <Card className="overflow-x-auto">
        <CardHeader>
          <CardTitle>Cierres diarios anteriores</CardTitle>
          <p className="text-sm font-normal text-sumi-600">
            Últimos {cierresDiarios?.length ?? 0} cierres · abrí el PDF para el detalle completo
          </p>
        </CardHeader>
        <CardContent className="p-0">
          {(cierresDiarios?.length ?? 0) > 0 ? (
            <div
              className={
                (cierresDiarios?.length ?? 0) > 10
                  ? "max-h-[28rem] overflow-auto"
                  : "overflow-x-auto"
              }
            >
              <table className="isanami-table w-full text-sm">
                <thead className="sticky top-0 z-10 bg-washi-100 text-left shadow-sm">
                  <tr>
                    <th className="px-4 py-2">Fecha</th>
                    <th className="px-4 py-2">Ventas</th>
                    <th className="px-4 py-2">Efectivo</th>
                    <th className="px-4 py-2">Tarjeta</th>
                    <th className="px-4 py-2">SINPE</th>
                    <th className="px-4 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {(cierresDiarios ?? []).map((c) => (
                    <tr key={c.id} className="border-b border-washi-200">
                      <td className="px-4 py-2 font-medium whitespace-nowrap">
                        {new Date(`${c.fecha}T12:00:00-06:00`).toLocaleDateString("es-CR", {
                          timeZone: "America/Costa_Rica",
                        })}
                      </td>
                      <td className="px-4 py-2 tabular-nums">
                        {formatColon(Number(c.total_ventas ?? 0))}
                      </td>
                      <td className="px-4 py-2 tabular-nums">
                        {formatColon(Number(c.total_efectivo ?? 0))}
                      </td>
                      <td className="px-4 py-2 tabular-nums">
                        {formatColon(Number(c.total_tarjeta ?? 0))}
                      </td>
                      <td className="px-4 py-2 tabular-nums">
                        {formatColon(Number(c.total_sinpe ?? 0))}
                      </td>
                      <td className="px-4 py-2 text-right">
                        <ImprimirCierreButton cierreId={c.id} compact />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="p-4 text-sm text-sumi-700">Todavía no hay cierres diarios generados.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
