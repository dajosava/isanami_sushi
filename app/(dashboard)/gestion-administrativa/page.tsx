import { createClient } from "@/lib/supabase/server";
import { SectionTitle } from "@/components/ui/section-title";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CajaControls } from "@/components/contabilidad/caja-controls";
import { cargarDesgloseCajaTurno } from "@/lib/contabilidad/desglose-caja-turno";
import { buscarUltimoCierreConPdf } from "@/lib/contabilidad/pdf-cierre-storage";
import { formatColon, formatFechaHoraCR } from "@/lib/utils";
import { one } from "@/lib/relations";

export default async function GestionAdministrativaPage() {
  const supabase = createClient();

  const { data: turnoAbierto } = await supabase
    .from("turnos_caja")
    .select("id, cajero_id, abierto_en, monto_apertura, estado, usuarios(nombre)")
    .eq("estado", "abierto")
    .order("abierto_en", { ascending: false })
    .limit(1)
    .maybeSingle();

  const [desglose, ultimoCierre] = await Promise.all([
    turnoAbierto ? cargarDesgloseCajaTurno(turnoAbierto.id) : null,
    buscarUltimoCierreConPdf(),
  ]);

  return (
    <div>
      <SectionTitle kanji="事務" title="Gestión Administrativa" className="mb-4" />
      <p className="mb-6 max-w-xl text-sm text-washi/75">
        Apertura y cierre de caja, retiros de efectivo y cierre diario.
      </p>

      {turnoAbierto && desglose?.ok ? (
        <Card className="mb-4">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Turno abierto</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-sumi-800">
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-sumi-600">
              <span>
                Cajero:{" "}
                <span className="font-medium text-sumi-800">
                  {one(turnoAbierto.usuarios)?.nombre ?? "—"}
                </span>
              </span>
              <span>
                Desde:{" "}
                <span className="font-medium text-sumi-800">
                  {formatFechaHoraCR(turnoAbierto.abierto_en)}
                </span>
              </span>
            </div>
            <div className="grid gap-1 tabular-nums sm:grid-cols-2 lg:grid-cols-3">
              <div className="flex justify-between gap-3 sm:block">
                <span className="text-sumi-600">Apertura</span>
                <span className="sm:ml-2 font-medium">
                  {formatColon(desglose.desglose.montoApertura)}
                </span>
              </div>
              <div className="flex justify-between gap-3 sm:block">
                <span className="text-sumi-600">+ Efectivo</span>
                <span className="sm:ml-2 font-medium">
                  {formatColon(desglose.desglose.ingresosEfectivo)}
                </span>
              </div>
              <div className="flex justify-between gap-3 sm:block">
                <span className="text-sumi-600">− Gastos caja</span>
                <span className="sm:ml-2 font-medium text-vermillion">
                  {formatColon(desglose.desglose.gastosCaja)}
                </span>
              </div>
              <div className="flex justify-between gap-3 sm:block">
                <span className="text-sumi-600">− Retiros</span>
                <span className="sm:ml-2 font-medium text-vermillion">
                  {formatColon(desglose.desglose.retirosCaja)}
                </span>
              </div>
              <div className="flex justify-between gap-3 border-t border-washi-200 pt-1 sm:col-span-2 sm:border-0 sm:pt-0 lg:col-span-1">
                <span className="font-medium">Debería quedar</span>
                <span className="sm:ml-2 font-medium">
                  {formatColon(desglose.desglose.montoEsperado)}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="mb-4">
          <CardContent className="py-4 text-sm text-sumi-700">
            No hay turno de caja abierto. Abrí uno para cobrar en efectivo y registrar retiros.
          </CardContent>
        </Card>
      )}

      <CajaControls
        turnoAbiertoId={turnoAbierto?.id ?? null}
        fechaUltimoCierre={ultimoCierre?.fecha ?? null}
      />
    </div>
  );
}
