"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import {
  abrirTurnoCaja,
  cerrarTurnoCaja,
  descargarUltimoPdfCierre,
  generarCierreDiario,
  obtenerDesgloseCajaTurno,
  registrarRetiroCaja,
  type DesgloseCajaTurno,
  type PdfCierreDescarga,
} from "@/actions/cierres.actions";
import { labelCategoriaGasto } from "@/lib/compras/categorias";
import { LIMITES } from "@/lib/limites-campos";
import { formatColon, formatFechaHoraCR } from "@/lib/utils";

function descargarPdf(pdf: PdfCierreDescarga) {
  const binario = atob(pdf.base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);

  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = pdf.nombreArchivo;
  enlace.style.display = "none";
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  // Dar tiempo a que el navegador inicie la descarga antes de liberar el archivo.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function fechaCorta(fecha: string) {
  const [anio, mes, dia] = fecha.split("-");
  return `${dia}/${mes}/${anio}`;
}

export function CajaControls({
  turnoAbiertoId,
  fechaUltimoCierre = null,
}: {
  turnoAbiertoId: string | null;
  fechaUltimoCierre?: string | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [montoApertura, setMontoApertura] = useState("");
  const [montoContado, setMontoContado] = useState("");
  const [montoRetiro, setMontoRetiro] = useState("");
  const [motivoRetiro, setMotivoRetiro] = useState("");
  const [desglose, setDesglose] = useState<DesgloseCajaTurno | null>(null);
  const [cargandoDesglose, setCargandoDesglose] = useState(false);
  const [pdfGenerado, setPdfGenerado] = useState<PdfCierreDescarga | null>(null);
  const fechaDescarga = pdfGenerado?.fecha ?? fechaUltimoCierre;

  const cargarDesglose = useCallback(async (turnoId: string) => {
    setCargandoDesglose(true);
    try {
      const res = await obtenerDesgloseCajaTurno(turnoId);
      if (res.ok) setDesglose(res.desglose);
      else setDesglose(null);
    } finally {
      setCargandoDesglose(false);
    }
  }, []);

  useEffect(() => {
    if (!turnoAbiertoId) {
      setDesglose(null);
      return;
    }
    void cargarDesglose(turnoAbiertoId);
  }, [turnoAbiertoId, cargarDesglose]);

  function abrir(e: React.FormEvent) {
    e.preventDefault();
    const monto = Number(montoApertura);
    if (!Number.isFinite(monto) || monto < 0 || montoApertura.trim() === "") {
      toast("Indica el monto de apertura", "peligro");
      return;
    }
    startTransition(async () => {
      const result = await abrirTurnoCaja(monto);
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast("Turno abierto", "exito");
      setMontoApertura("");
      router.refresh();
    });
  }

  function cerrar(e: React.FormEvent) {
    e.preventDefault();
    if (!turnoAbiertoId) return;
    const monto = Number(montoContado);
    if (!Number.isFinite(monto) || monto < 0 || montoContado.trim() === "") {
      toast("Indica el monto contado", "peligro");
      return;
    }
    startTransition(async () => {
      const result = await cerrarTurnoCaja({
        turnoId: turnoAbiertoId,
        montoContado: monto,
      });
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      const d = result.desglose;
      toast(
        `Turno cerrado. Debía haber ${formatColon(d.montoEsperado)}; diferencia ${formatColon(result.diferencia)}`,
        "exito"
      );
      setMontoContado("");
      setDesglose(null);
      router.refresh();
    });
  }

  function retirar(e: React.FormEvent) {
    e.preventDefault();
    if (!turnoAbiertoId) {
      toast("Abrí un turno de caja para registrar retiros", "peligro");
      return;
    }
    const monto = Number(montoRetiro);
    if (!Number.isFinite(monto) || monto <= 0 || montoRetiro.trim() === "") {
      toast("Indica el monto a retirar", "peligro");
      return;
    }
    startTransition(async () => {
      const result = await registrarRetiroCaja({
        turnoId: turnoAbiertoId,
        monto,
        motivo: motivoRetiro,
      });
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast(`Retiro de ${formatColon(monto)} registrado`, "exito");
      setMontoRetiro("");
      setMotivoRetiro("");
      await cargarDesglose(turnoAbiertoId);
      router.refresh();
    });
  }

  function cierreDiario() {
    if (turnoAbiertoId) {
      toast("Primero cerrá la caja (turno) y después generá el cierre diario.", "peligro");
      return;
    }
    startTransition(async () => {
      const result = await generarCierreDiario();
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      setPdfGenerado(result.pdf);
      try {
        descargarPdf(result.pdf);
        toast("Cierre diario generado. PDF guardado y descargado.", "exito");
      } catch {
        toast("Cierre diario guardado. Usá «Descargar PDF» para obtener el archivo.", "info");
      }
      router.refresh();
    });
  }

  function descargarCierre() {
    if (pdfGenerado) {
      descargarPdf(pdfGenerado);
      return;
    }
    startTransition(async () => {
      const result = await descargarUltimoPdfCierre();
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      descargarPdf(result.pdf);
    });
  }

  return (
    <div className="mb-6 grid gap-3 lg:grid-cols-3">
      {!turnoAbiertoId ? (
        <Card>
          <CardHeader>
            <CardTitle>Abrir turno</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={abrir} className="space-y-3">
              <Input
                type="number"
                min={0}
                step="1"
                value={montoApertura}
                onChange={(e) => setMontoApertura(e.target.value)}
                placeholder="Monto de apertura en ₡"
              />
              <Button type="submit" disabled={pending}>
                Abrir caja
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>Cerrar turno</CardTitle>
            <Button
              type="button"
              variant="ghost"
              className="h-8 text-xs"
              disabled={cargandoDesglose || pending}
              onClick={() => turnoAbiertoId && void cargarDesglose(turnoAbiertoId)}
            >
              Actualizar
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {desglose ? (
              <div className="rounded-md border border-washi-200 bg-washi-50/60 px-3 py-3 text-sm text-sumi-800">
                <p className="mb-2 text-xs text-sumi-600">
                  Debería quedar = apertura + efectivo − gastos de caja − retiros
                </p>
                <div className="space-y-1 tabular-nums">
                  <div className="flex justify-between gap-3">
                    <span>Apertura</span>
                    <span>{formatColon(desglose.montoApertura)}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span>+ Ventas en efectivo</span>
                    <span>{formatColon(desglose.ingresosEfectivo)}</span>
                  </div>
                  <div className="flex justify-between gap-3 text-vermillion">
                    <span>− Gastos con dinero de caja</span>
                    <span>{formatColon(desglose.gastosCaja)}</span>
                  </div>
                  <div className="flex justify-between gap-3 text-vermillion">
                    <span>− Retiros de efectivo</span>
                    <span>{formatColon(desglose.retirosCaja)}</span>
                  </div>
                  <div className="mt-1 flex justify-between gap-3 border-t border-washi-200 pt-1 font-medium">
                    <span>Debería quedar</span>
                    <span>{formatColon(desglose.montoEsperado)}</span>
                  </div>
                </div>

                {desglose.gastos.length > 0 ? (
                  <div className="mt-3 border-t border-washi-200 pt-2">
                    <p className="mb-1 text-xs font-medium text-sumi-800">
                      Gastos pagados desde caja ({desglose.gastos.length})
                    </p>
                    <ul className="max-h-28 space-y-1.5 overflow-y-auto text-xs text-sumi-700">
                      {desglose.gastos.map((g) => (
                        <li key={g.id} className="flex justify-between gap-2">
                          <span className="min-w-0">
                            <span className="font-medium text-sumi-800">
                              {g.proveedor ?? "Gasto"}
                            </span>
                            {g.concepto ? ` · ${g.concepto}` : ""}
                            {g.categoria ? (
                              <span className="block text-[11px] text-sumi-600">
                                {labelCategoriaGasto(g.categoria)}
                                {g.numeroFactura ? ` · Fac. ${g.numeroFactura}` : ""}
                                {" · "}
                                {formatFechaHoraCR(g.fecha)}
                              </span>
                            ) : null}
                          </span>
                          <span className="shrink-0 tabular-nums font-medium">
                            {formatColon(g.total)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {desglose.retiros.length > 0 ? (
                  <div className="mt-3 border-t border-washi-200 pt-2">
                    <p className="mb-1 text-xs font-medium text-sumi-800">
                      Retiros de este turno ({desglose.retiros.length})
                    </p>
                    <ul className="max-h-28 space-y-1.5 overflow-y-auto text-xs text-sumi-700">
                      {desglose.retiros.map((r) => (
                        <li key={r.id} className="flex justify-between gap-2">
                          <span className="min-w-0">
                            <span className="font-medium text-sumi-800">
                              {r.motivo?.trim() || "Retiro de caja"}
                            </span>
                            <span className="block text-[11px] text-sumi-600">
                              {formatFechaHoraCR(r.fecha)}
                            </span>
                          </span>
                          <span className="shrink-0 tabular-nums font-medium text-vermillion">
                            {formatColon(r.monto)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="text-sm text-sumi-600">
                {cargandoDesglose
                  ? "Calculando efectivo esperado…"
                  : "No se pudo cargar el desglose de caja."}
              </p>
            )}

            <form onSubmit={cerrar} className="space-y-3">
              <div className="space-y-1">
                <label className="block text-sm font-medium text-sumi-800">
                  Monto contado en caja
                </label>
                <Input
                  type="number"
                  min={0}
                  step="1"
                  value={montoContado}
                  onChange={(e) => setMontoContado(e.target.value)}
                  placeholder={
                    desglose
                      ? `Esperado ${formatColon(desglose.montoEsperado)}`
                      : "Monto contado en ₡"
                  }
                />
              </div>
              <Button type="submit" disabled={pending}>
                Cerrar caja
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Retiro de efectivo de caja</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {turnoAbiertoId ? (
            <form onSubmit={retirar} className="space-y-3">
              <Input
                type="number"
                min={1}
                step="1"
                value={montoRetiro}
                onChange={(e) => setMontoRetiro(e.target.value)}
                placeholder="Monto a retirar en ₡"
                disabled={pending}
              />
              <Input
                type="text"
                maxLength={LIMITES.motivoRetiro}
                value={motivoRetiro}
                onChange={(e) => setMotivoRetiro(e.target.value)}
                placeholder="Motivo (opcional)"
                disabled={pending}
              />
              <Button type="submit" disabled={pending}>
                Registrar retiro
              </Button>
            </form>
          ) : (
            <p className="text-xs text-sumi-600">Abrí un turno para poder retirar efectivo.</p>
          )}
          {desglose && desglose.retirosCaja > 0 ? (
            <p className="text-xs tabular-nums text-sumi-700">
              Retiros del turno:{" "}
              <span className="font-medium text-vermillion">
                {formatColon(desglose.retirosCaja)}
              </span>
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cierre diario</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-sumi-700">
            Requiere caja cerrada. Genera el resumen del día, guarda el PDF y lo descarga en este
            dispositivo.
          </p>
          <Button
            type="button"
            variant="secondary"
            disabled={pending || Boolean(turnoAbiertoId)}
            onClick={cierreDiario}
          >
            Generar cierre de hoy
          </Button>
          {turnoAbiertoId ? (
            <p className="text-xs text-sumi-700">Cerrá el turno abierto para habilitar esta opción.</p>
          ) : null}
          {fechaDescarga ? (
            <div className="space-y-2 border-t border-washi-200 pt-3">
              <p className="text-xs text-sumi-700">
                Último cierre guardado: {fechaCorta(fechaDescarga)}
              </p>
              <Button
                type="button"
                variant="secondary"
                className="inline-flex items-center gap-1.5"
                disabled={pending}
                onClick={descargarCierre}
              >
                <Download size={16} aria-hidden />
                Descargar PDF
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
