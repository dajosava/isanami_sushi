import { createClient } from "@/lib/supabase/server";
import { requireUsuarioActual } from "@/lib/auth/usuario";
import { SectionTitle } from "@/components/ui/section-title";
import { AsistenciaClient } from "@/components/asistencia/asistencia-client";

function hoyCR(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Costa_Rica",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export default async function AsistenciaPage() {
  const usuario = await requireUsuarioActual();
  const supabase = createClient();
  const fechaHoy = hoyCR();

  const { data: miHoyRow } = await supabase
    .from("planilla_registros")
    .select("hora_entrada, hora_salida")
    .eq("usuario_id", usuario.id)
    .eq("fecha", fechaHoy)
    .maybeSingle();

  return (
    <div>
      <SectionTitle kanji="出勤" title="Asistencia" className="mb-4" />
      <p className="mb-6 max-w-lg text-sm text-washi/75">
        Marcá tu entrada al llegar y tu salida al terminar el turno.
      </p>
      <AsistenciaClient
        nombreUsuario={usuario.nombre}
        fechaHoy={fechaHoy}
        registroHoy={
          miHoyRow
            ? {
                horaEntrada: miHoyRow.hora_entrada,
                horaSalida: miHoyRow.hora_salida,
              }
            : null
        }
      />
    </div>
  );
}
