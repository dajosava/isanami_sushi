"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { formatColon } from "@/lib/utils";
import { LoadingOverlay } from "@/components/ui/page-loader";
import { useNavigationLoading } from "@/components/providers/navigation-progress";
import { crearComprobante, crearComprobanteParcial } from "@/actions/facturacion.actions";
import { montoServicio } from "@/lib/facturacion/calcular-cuenta";
import { imprimirComprobante } from "@/lib/facturacion/imprimir-comprobante-cliente";

type MedioPago = "efectivo" | "tarjeta" | "sinpe" | "mixto";

export type LineaCobro = {
  id: string;
  nombre: string;
  cantidad: number;
  precioUnitario: number;
  cantidadCobrada?: number;
};

export type PagoParcialGuardado = {
  comprobanteId: string;
  numeroComprobante?: string | null;
  etiqueta: string;
  metodo: string;
  monto: number;
  detalle?: string | null;
};

type ItemRestante = LineaCobro & { cantidadRestante: number };

type PagoPersonaLocal = PagoParcialGuardado & {
  detalle: string;
};

function redondear(n: number) {
  return Math.round(n * 100) / 100;
}

function lineasARestantes(lineas: LineaCobro[]): ItemRestante[] {
  return lineas
    .map((l) => ({
      ...l,
      cantidadRestante: Math.max(0, l.cantidad - (l.cantidadCobrada ?? 0)),
    }))
    .filter((l) => l.cantidadRestante > 0);
}

export function FormularioCobro({
  pedidoId,
  total,
  aplicaServicio,
  lineas,
  origen,
  pagosPrevios = [],
}: {
  pedidoId: string;
  total: number;
  aplicaServicio: boolean;
  lineas: LineaCobro[];
  origen: string;
  pagosPrevios?: PagoParcialGuardado[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const { start: startNav } = useNavigationLoading();
  const [pending, startTransition] = useTransition();

  const hayParciales = pagosPrevios.length > 0;
  const [cuentasSeparadas, setCuentasSeparadas] = useState(hayParciales);

  // Cobro simple
  const [medioPago, setMedioPago] = useState<MedioPago>("efectivo");
  const [montoRecibido, setMontoRecibido] = useState(String(Math.ceil(total)));

  // Cuentas separadas
  const [restantes, setRestantes] = useState<ItemRestante[]>(() => lineasARestantes(lineas));
  const [seleccion, setSeleccion] = useState<Record<string, number>>({});
  const [etiqueta, setEtiqueta] = useState(`Persona ${pagosPrevios.length + 1}`);
  const [metodoPersona, setMetodoPersona] = useState<MedioPago>("efectivo");
  const [recibidoPersona, setRecibidoPersona] = useState("");
  const [pagos, setPagos] = useState<PagoPersonaLocal[]>(() =>
    pagosPrevios.map((p) => ({
      ...p,
      detalle: p.detalle ?? "",
    }))
  );

  useEffect(() => {
    setRestantes(lineasARestantes(lineas));
  }, [lineas]);

  useEffect(() => {
    setPagos(
      pagosPrevios.map((p) => ({
        ...p,
        detalle: p.detalle ?? "",
      }))
    );
    if (pagosPrevios.length > 0) setCuentasSeparadas(true);
  }, [pagosPrevios]);

  const recibidoSimple = Number(montoRecibido) || 0;
  const vueltoSimple = useMemo(
    () => Math.max(0, recibidoSimple - total),
    [recibidoSimple, total]
  );

  const itemsPendientes = useMemo(
    () => restantes.filter((i) => i.cantidadRestante > 0),
    [restantes]
  );

  const subtotalSeleccionado = useMemo(() => {
    return redondear(
      itemsPendientes.reduce((acc, item) => {
        const qty = seleccion[item.id] ?? 0;
        return acc + qty * item.precioUnitario;
      }, 0)
    );
  }, [itemsPendientes, seleccion]);

  const servicioSeleccionado = aplicaServicio ? montoServicio(subtotalSeleccionado) : 0;
  const totalPersona = redondear(subtotalSeleccionado + servicioSeleccionado);

  const totalPagado = useMemo(
    () => redondear(pagos.reduce((acc, p) => acc + p.monto, 0)),
    [pagos]
  );

  const subtotalRestanteItems = useMemo(
    () =>
      redondear(
        restantes.reduce((acc, i) => acc + i.cantidadRestante * i.precioUnitario, 0)
      ),
    [restantes]
  );
  const servicioRestante = aplicaServicio ? montoServicio(subtotalRestanteItems) : 0;
  const totalRestanteItems = redondear(subtotalRestanteItems + servicioRestante);

  function setQty(itemId: string, qty: number, max: number) {
    const n = Math.max(0, Math.min(max, Math.floor(qty)));
    setSeleccion((prev) => ({ ...prev, [itemId]: n }));
  }

  function tomarTodoRestante() {
    const next: Record<string, number> = {};
    for (const item of itemsPendientes) {
      next[item.id] = item.cantidadRestante;
    }
    setSeleccion(next);
    setRecibidoPersona(String(Math.ceil(totalRestanteItems)));
  }

  function limpiarSeleccionLocal() {
    setSeleccion({});
    setRecibidoPersona("");
    setMetodoPersona("efectivo");
  }

  function registrarPersona() {
    if (totalPersona <= 0) {
      toast("Selecciona al menos un producto para esta persona", "peligro");
      return;
    }

    const recibido = Number(recibidoPersona) || 0;
    if (recibido < totalPersona) {
      toast("El monto recibido es menor a lo que paga esta persona", "peligro");
      return;
    }

    const itemsSeleccionados = itemsPendientes
      .map((item) => {
        const qty = seleccion[item.id] ?? 0;
        if (qty <= 0) return null;
        return {
          pedidoItemId: item.id,
          cantidad: qty,
          nombre: item.nombre,
          precioUnitario: item.precioUnitario,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x != null);

    if (itemsSeleccionados.length === 0) {
      toast("Selecciona al menos un producto para esta persona", "peligro");
      return;
    }

    const detalleParts = itemsSeleccionados.map((i) => `${i.cantidad}x ${i.nombre}`);
    const nombre = etiqueta.trim() || `Persona ${pagos.length + 1}`;

    startTransition(async () => {
      try {
        const result = await crearComprobanteParcial({
          pedidoId,
          medioPago: metodoPersona,
          montoRecibido: recibido,
          etiqueta: nombre,
          items: itemsSeleccionados,
          origen,
          aplicaServicio,
        });

        if (!result?.ok) {
          toast(result?.error ?? "No se pudo guardar el pago de esta persona", "peligro");
          return;
        }

        if (result.ticket) {
          imprimirComprobante(result.ticket);
        }

        const nextRestantes = restantes.map((item) => {
          const qty = seleccion[item.id] ?? 0;
          if (qty > 0) {
            return { ...item, cantidadRestante: item.cantidadRestante - qty };
          }
          return item;
        });

        setPagos((prev) => [
          ...prev,
          {
            comprobanteId: result.comprobanteId,
            numeroComprobante: result.ticket?.numeroComprobante,
            etiqueta: nombre,
            metodo: metodoPersona,
            monto: totalPersona,
            detalle: detalleParts.join(", "),
          },
        ]);
        setRestantes(nextRestantes);
        setEtiqueta(`Persona ${pagos.length + 2}`);
        limpiarSeleccionLocal();
        toast(`${nombre}: ${formatColon(totalPersona)} guardado e impreso`, "exito");

        if (result.pedidoCerrado) {
          startNav("Cuenta cerrada...");
          router.push(`/ventas/${result.comprobanteId}`);
          router.refresh();
        } else {
          router.refresh();
        }
      } catch (e) {
        const message =
          e instanceof Error ? e.message : "No se pudo guardar el pago de esta persona";
        toast(message, "peligro");
      }
    });
  }

  function cobrarSimple(e: React.FormEvent) {
    e.preventDefault();
    if (recibidoSimple < total) {
      toast("El monto recibido es menor al total", "peligro");
      return;
    }

    startTransition(async () => {
      try {
        const result = await crearComprobante({
          pedidoId,
          medioPago,
          montoRecibido: recibidoSimple,
        });

        if (!result?.ok) {
          toast(result?.error ?? "No se pudo completar el cobro", "peligro");
          return;
        }

        toast("Comprobante creado", "exito");
        const destino = result.comprobanteId
          ? `/ventas/${result.comprobanteId}?print=1`
          : "/ventas";
        startNav("Abriendo comprobante...");
        router.push(destino);
        router.refresh();
      } catch (e) {
        const message = e instanceof Error ? e.message : "No se pudo completar el cobro";
        toast(message, "peligro");
      }
    });
  }

  function onSeleccionChange(itemId: string, qty: number, max: number) {
    setQty(itemId, qty, max);
  }

  const recibidoPersonaNum = Number(recibidoPersona) || 0;
  const vueltoPersona = Math.max(0, recibidoPersonaNum - totalPersona);

  return (
    <>
      {pending ? <LoadingOverlay label="Procesando cobro..." /> : null}

      <div className="mt-4 space-y-4 border-t border-washi-200 pt-4 text-sumi-900">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={cuentasSeparadas}
            disabled={hayParciales || pagos.length > 0}
            onChange={(e) => {
              const on = e.target.checked;
              setCuentasSeparadas(on);
              if (on) {
                setRestantes(lineasARestantes(lineas));
                limpiarSeleccionLocal();
                setEtiqueta("Persona 1");
              }
            }}
            className="h-4 w-4 accent-vermillion"
          />
          Cuentas separadas (cada quien paga e imprime su ticket)
        </label>
        {hayParciales || pagos.length > 0 ? (
          <p className="text-xs text-sumi-600">
            Ya hay pagos guardados en esta cuenta; continúa cobrando el pendiente.
          </p>
        ) : null}

        {!cuentasSeparadas ? (
          <form onSubmit={cobrarSimple} className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-medium text-sumi-900">Medio de pago</label>
              <Select
                value={medioPago}
                onChange={(e) => setMedioPago(e.target.value as MedioPago)}
              >
                <option value="efectivo">Efectivo</option>
                <option value="tarjeta">Tarjeta</option>
                <option value="sinpe">SINPE Movil</option>
                <option value="mixto">Mixto</option>
              </Select>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-sumi-900">Monto recibido</label>
              <Input
                type="number"
                inputMode="decimal"
                min={0}
                step="1"
                value={montoRecibido}
                onChange={(e) => setMontoRecibido(e.target.value)}
                placeholder="Monto recibido en ₡"
                className="min-h-11 text-base"
                required
              />
            </div>

            <div className="flex justify-between text-sm font-medium text-sumi-900">
              <span>Vuelto</span>
              <span>{formatColon(vueltoSimple)}</span>
            </div>

            <Button type="submit" className="min-h-11 w-full" disabled={pending}>
              {pending ? "Procesando..." : "Cobrar e imprimir"}
            </Button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="rounded-md border border-gold/25 bg-washi/50 px-3 py-2 text-sm">
              <div className="flex justify-between">
                <span>Total cuenta</span>
                <span className="tabular-nums font-medium">
                  {formatColon(redondear(totalPagado + totalRestanteItems))}
                </span>
              </div>
              <div className="flex justify-between text-sumi-700">
                <span>Ya cobrado</span>
                <span className="tabular-nums">{formatColon(totalPagado)}</span>
              </div>
              <div className="flex justify-between font-medium text-vermillion">
                <span>Pendiente</span>
                <span className="tabular-nums">{formatColon(totalRestanteItems)}</span>
              </div>
            </div>

            {pagos.length > 0 ? (
              <div className="space-y-2">
                <p className="text-sm font-medium">Pagos guardados</p>
                <ul className="space-y-1.5 text-sm">
                  {pagos.map((p) => (
                    <li
                      key={p.comprobanteId}
                      className="rounded-md border border-gold/20 bg-white/60 px-3 py-2"
                    >
                      <div className="flex justify-between gap-2 font-medium">
                        <span>{p.etiqueta}</span>
                        <span className="tabular-nums">{formatColon(p.monto)}</span>
                      </div>
                      <p className="text-xs text-sumi-600">
                        {p.numeroComprobante ? `${p.numeroComprobante} · ` : ""}
                        {p.metodo}
                        {p.detalle ? ` · ${p.detalle}` : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {itemsPendientes.length > 0 ? (
              <div className="space-y-3 rounded-md border border-gold/30 p-3">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div className="min-w-[10rem] flex-1">
                    <label className="mb-1 block text-xs font-medium">Quién paga ahora</label>
                    <Input
                      value={etiqueta}
                      onChange={(e) => setEtiqueta(e.target.value)}
                      placeholder="Nombre o Persona 1"
                    />
                  </div>
                  <Button type="button" variant="secondary" onClick={tomarTodoRestante}>
                    Tomar todo lo pendiente
                  </Button>
                </div>

                <p className="text-xs text-sumi-600">
                  Marca qué productos paga esta persona. Al confirmar se guarda el cobro y se
                  imprime su ticket.
                </p>

                <ul className="space-y-2">
                  {itemsPendientes.map((item) => {
                    const qty = seleccion[item.id] ?? 0;
                    return (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 border-b border-washi-200 pb-2 text-sm"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-medium leading-tight">{item.nombre}</p>
                          <p className="text-xs text-sumi-600">
                            {formatColon(item.precioUnitario)} · quedan {item.cantidadRestante}
                          </p>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-gold/30"
                            onClick={() => onSeleccionChange(item.id, qty - 1, item.cantidadRestante)}
                          >
                            −
                          </button>
                          <Input
                            type="number"
                            min={0}
                            max={item.cantidadRestante}
                            value={qty}
                            placeholder="0"
                            onChange={(e) =>
                              onSeleccionChange(
                                item.id,
                                Number(e.target.value) || 0,
                                item.cantidadRestante
                              )
                            }
                            className="h-8 w-14 text-center"
                          />
                          <button
                            type="button"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-gold/30"
                            onClick={() => onSeleccionChange(item.id, qty + 1, item.cantidadRestante)}
                          >
                            +
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                <div className="space-y-1 border-t border-washi-200 pt-2 text-sm">
                  <div className="flex justify-between">
                    <span>Subtotal persona</span>
                    <span className="tabular-nums">{formatColon(subtotalSeleccionado)}</span>
                  </div>
                  {aplicaServicio ? (
                    <div className="flex justify-between text-sumi-700">
                      <span>Servicio (10%)</span>
                      <span className="tabular-nums">{formatColon(servicioSeleccionado)}</span>
                    </div>
                  ) : null}
                  <div className="flex justify-between font-medium">
                    <span>Paga esta persona</span>
                    <span className="tabular-nums">{formatColon(totalPersona)}</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium">Medio</label>
                    <Select
                      value={metodoPersona}
                      onChange={(e) => setMetodoPersona(e.target.value as MedioPago)}
                    >
                      <option value="efectivo">Efectivo</option>
                      <option value="tarjeta">Tarjeta</option>
                      <option value="sinpe">SINPE</option>
                      <option value="mixto">Mixto</option>
                    </Select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium">Recibido</label>
                    <Input
                      type="number"
                      min={0}
                      step="1"
                      value={recibidoPersona}
                      placeholder={
                        totalPersona > 0
                          ? `Ej. ${Math.ceil(totalPersona)}`
                          : "Monto recibido"
                      }
                      onChange={(e) => setRecibidoPersona(e.target.value)}
                      onFocus={() => {
                        if (!recibidoPersona && totalPersona > 0) {
                          setRecibidoPersona(String(Math.ceil(totalPersona)));
                        }
                      }}
                    />
                  </div>
                </div>

                {totalPersona > 0 ? (
                  <div className="flex justify-between text-xs text-sumi-700">
                    <span>Vuelto</span>
                    <span className="tabular-nums">{formatColon(vueltoPersona)}</span>
                  </div>
                ) : null}

                <Button
                  type="button"
                  className="w-full"
                  disabled={pending || totalPersona <= 0}
                  onClick={registrarPersona}
                >
                  {pending ? "Guardando..." : "Cobrar e imprimir esta persona"}
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-wasabi-500">
                  Toda la cuenta ya está cobrada{pagos.length ? ` (${pagos.length} tickets)` : ""}.
                </p>
                <Button
                  type="button"
                  className="min-h-11 w-full"
                  onClick={() => {
                    startNav("Volviendo a pedidos...");
                    router.push("/pedidos");
                  }}
                >
                  Volver a pedidos
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
