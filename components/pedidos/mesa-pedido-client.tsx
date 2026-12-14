"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { formatColon } from "@/lib/utils";
import { LoadingOverlay } from "@/components/ui/page-loader";
import { useNavigationLoading } from "@/components/providers/navigation-progress";
import {
  crearPedido,
  agregarItemsAPedido,
  enviarPedidoACocina,
  anularPedido,
  eliminarItemPedido,
} from "@/actions/pedidos.actions";
import { LIMITES } from "@/lib/limites-campos";
import { esNombreClienteValido } from "@/lib/validators/pedido.schema";
import { PokeArmadoDialog } from "@/components/pedidos/poke-armado-dialog";
import {
  textoModificadores,
  type ArmadoRegla,
  type ModificadorCatalogo,
  type ModificadorSeleccion,
} from "@/lib/pedidos/modificadores";
import { imprimirComandaCocina } from "@/lib/cocina/imprimir-comanda-cliente";
import type { ComandaTicketData } from "@/lib/cocina/comanda-ticket";

export interface ProductoMenu {
  id: string;
  nombre: string;
  precio_venta: number;
  descripcion?: string | null;
  armado?: string | null;
}

export interface CategoriaMenu {
  id: string;
  nombre: string;
  productos: ProductoMenu[];
}

export interface PedidoItemModificadorVista {
  tipo: string;
  nombre_snapshot: string;
  cantidad: number;
  precio_unitario?: number;
}

export interface PedidoItemActivo {
  id: string;
  cantidad: number;
  notas: string | null;
  estado_cocina: string;
  precio_unitario?: number | null;
  productos: { nombre: string; precio_venta: number } | null;
  pedido_item_modificadores?: PedidoItemModificadorVista[] | null;
}

export interface PedidoActivo {
  id: string;
  estado: string;
  nombre_cliente?: string | null;
  pedido_items: PedidoItemActivo[] | null;
}

interface CartLine {
  key: string;
  productoId: string;
  nombre: string;
  precio: number;
  cantidad: number;
  notas: string;
  modificadores?: ModificadorSeleccion[];
}

/** Poke armable: columna armado, o fallback por nombre si el menú está en caché vieja. */
function esPokeArmable(producto: ProductoMenu): boolean {
  if (producto.armado === "poke") return true;
  const n = producto.nombre.toLowerCase();
  return n.includes("poke") && !n.startsWith("extra ");
}

function precioItemCuenta(item: PedidoItemActivo): number {
  if (item.precio_unitario != null && Number(item.precio_unitario) > 0) {
    return Number(item.precio_unitario);
  }
  return Number(item.productos?.precio_venta ?? 0);
}

function textoModsPedido(item: PedidoItemActivo): string {
  const mods = item.pedido_item_modificadores ?? [];
  if (!mods.length) return "";
  return textoModificadores(
    mods.map((m) => ({
      modificadorId: "",
      tipo: m.tipo as ModificadorSeleccion["tipo"],
      nombre: m.nombre_snapshot,
      cantidad: m.cantidad,
      precioUnitario: Number(m.precio_unitario ?? 0),
    }))
  );
}

export function MesaPedidoClient({
  mesaId,
  mesaNumero,
  tipo = "salon",
  titulo,
  mensajeVacio,
  volverHref = "/pedidos",
  categorias,
  pedidoActivo,
  catalogoModificadores = [],
  reglasPorProducto = {},
}: {
  mesaId?: string;
  mesaNumero?: number | null;
  tipo?: "salon" | "para_llevar";
  titulo?: string;
  mensajeVacio?: string;
  volverHref?: string;
  categorias: CategoriaMenu[];
  pedidoActivo: PedidoActivo | null;
  catalogoModificadores?: ModificadorCatalogo[];
  reglasPorProducto?: Record<string, ArmadoRegla[]>;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const { start: startNav } = useNavigationLoading();
  const [cart, setCart] = useState<CartLine[]>([]);
  const [pending, startTransition] = useTransition();
  const [categoriaActiva, setCategoriaActiva] = useState(categorias[0]?.id ?? "");
  const [nombreCliente, setNombreCliente] = useState(pedidoActivo?.nombre_cliente ?? "");
  const [pokeProducto, setPokeProducto] = useState<ProductoMenu | null>(null);
  const [showAnular, setShowAnular] = useState(false);
  const [motivoAnulacion, setMotivoAnulacion] = useState("");

  const cartTotal = useMemo(
    () => cart.reduce((acc, line) => acc + line.precio * line.cantidad, 0),
    [cart]
  );

  function addProducto(producto: ProductoMenu) {
    if (esPokeArmable(producto)) {
      const reglas = reglasPorProducto[producto.id] ?? [];
      if (reglas.length === 0 || catalogoModificadores.length === 0) {
        toast(
          "Este poke aún no tiene opciones de armado cargadas. Recarga la página; si sigue igual, revisa la migración 0035.",
          "peligro"
        );
        return;
      }
      setPokeProducto(producto);
      return;
    }

    setCart((prev) => {
      const existing = prev.find(
        (l) => l.productoId === producto.id && !l.modificadores?.length
      );
      if (existing) {
        return prev.map((l) =>
          l.key === existing.key ? { ...l, cantidad: l.cantidad + 1 } : l
        );
      }
      return [
        ...prev,
        {
          key: crypto.randomUUID(),
          productoId: producto.id,
          nombre: producto.nombre,
          precio: Number(producto.precio_venta),
          cantidad: 1,
          notas: "",
        },
      ];
    });
  }

  function confirmarPoke(payload: {
    modificadores: ModificadorSeleccion[];
    precioUnitario: number;
  }) {
    if (!pokeProducto) return;
    setCart((prev) => [
      ...prev,
      {
        key: crypto.randomUUID(),
        productoId: pokeProducto.id,
        nombre: pokeProducto.nombre,
        precio: payload.precioUnitario,
        cantidad: 1,
        notas: "",
        modificadores: payload.modificadores,
      },
    ]);
    setPokeProducto(null);
  }

  function updateCantidad(lineKey: string, delta: number) {
    setCart((prev) =>
      prev
        .map((l) => (l.key === lineKey ? { ...l, cantidad: l.cantidad + delta } : l))
        .filter((l) => l.cantidad > 0)
    );
  }

  function updateNotas(lineKey: string, notas: string) {
    setCart((prev) => prev.map((l) => (l.key === lineKey ? { ...l, notas } : l)));
  }

  const encabezado =
    titulo ??
    (tipo === "para_llevar" && (pedidoActivo?.nombre_cliente || nombreCliente.trim())
      ? `Para llevar · ${(pedidoActivo?.nombre_cliente || nombreCliente).trim()}`
      : mesaNumero != null
        ? `Mesa ${mesaNumero}`
        : "Pedido");
  const textoVacio =
    mensajeVacio ??
    (tipo === "para_llevar"
      ? "Todavia no hay productos en este pedido para llevar."
      : "Todavia no hay pedido abierto en esta mesa.");

  function confirmarCarrito() {
    if (cart.length === 0) {
      toast("Agrega al menos un producto", "peligro");
      return;
    }

    if (tipo === "para_llevar" && !pedidoActivo) {
      const nombre = nombreCliente.trim().replace(/\s+/g, " ");
      if (!nombre) {
        toast("El nombre de quien pide es obligatorio", "peligro");
        return;
      }
      if (!esNombreClienteValido(nombre)) {
        toast("El nombre debe tener entre 2 y 25 caracteres", "peligro");
        return;
      }
    }

    const items = cart.map((l) => ({
      productoId: l.productoId,
      cantidad: l.cantidad,
      notas: l.notas || undefined,
      precioUnitario: l.precio,
      modificadores: l.modificadores,
    }));

    startTransition(async () => {
      const result = pedidoActivo
        ? await agregarItemsAPedido({ pedidoId: pedidoActivo.id, items })
        : await crearPedido({
            mesaId: tipo === "salon" ? mesaId : null,
            tipo,
            items,
            nombreCliente:
              tipo === "para_llevar" ? nombreCliente.trim().replace(/\s+/g, " ") : undefined,
          });

      if (!result.ok) {
        const msg =
          typeof result.error === "string"
            ? result.error
            : "No se pudo guardar el pedido";
        toast(msg, "peligro");
        return;
      }

      setCart([]);
      if (
        pedidoActivo &&
        "comandaTicket" in result &&
        result.comandaTicket
      ) {
        imprimirComandaCocina(result.comandaTicket as ComandaTicketData);
        toast("Items agregados · imprimiendo comanda", "exito");
      } else {
        toast(pedidoActivo ? "Items agregados" : "Pedido creado", "exito");
      }

      if (!pedidoActivo && tipo === "para_llevar" && "pedidoId" in result && result.pedidoId) {
        startNav("Cargando pedido para llevar...");
        router.push(`/pedidos/para-llevar/${result.pedidoId}`);
        return;
      }

      router.refresh();
    });
  }

  function enviarACocina() {
    if (!pedidoActivo) return;
    startTransition(async () => {
      const result = await enviarPedidoACocina(pedidoActivo.id);
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      if (result.comandaTicket) {
        imprimirComandaCocina(result.comandaTicket);
        toast("Pedido enviado a cocina · imprimiendo comanda", "exito");
      } else {
        toast("Pedido enviado a cocina", "exito");
      }
      router.refresh();
    });
  }

  function confirmarAnularPedido() {
    if (!pedidoActivo) return;
    const motivo = motivoAnulacion.trim();
    if (motivo.length < LIMITES.motivoAnulacionMin) {
      toast(
        `Indicá el motivo de anulación (mín. ${LIMITES.motivoAnulacionMin} caracteres)`,
        "peligro"
      );
      return;
    }

    startTransition(async () => {
      const result = await anularPedido(pedidoActivo.id, motivo);
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      setCart([]);
      setShowAnular(false);
      setMotivoAnulacion("");
      toast("Pedido anulado", "exito");
      if (tipo === "para_llevar") {
        startNav("Cargando pedidos...");
        router.push("/pedidos");
        return;
      }
      router.refresh();
    });
  }

  function quitarItem(itemId: string) {
    startTransition(async () => {
      const result = await eliminarItemPedido(itemId);
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast("Item quitado", "exito");
      router.refresh();
    });
  }

  const puedeCobrar =
    pedidoActivo &&
    ["enviado", "en_preparacion", "servido"].includes(pedidoActivo.estado);

  const categoriaSeleccionada =
    categorias.find((c) => c.id === categoriaActiva) ?? categorias[0] ?? null;

  return (
    <>
      {pending ? <LoadingOverlay label="Procesando pedido..." /> : null}
      {pokeProducto ? (
        <PokeArmadoDialog
          open
          producto={pokeProducto}
          catalogo={catalogoModificadores}
          reglas={reglasPorProducto[pokeProducto.id] ?? []}
          onCancel={() => setPokeProducto(null)}
          onConfirm={confirmarPoke}
        />
      ) : null}

      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link
          href={volverHref}
          className="text-sm text-washi-50/80 underline-offset-2 hover:text-washi-50 hover:underline"
        >
          ← Volver
        </Link>
        <h1 className="font-display text-xl text-washi-50 sm:text-2xl">{encabezado}</h1>
      </div>

      {tipo === "para_llevar" ? (
        <div className="mb-4 max-w-md">
          <label
            className="mb-1.5 block text-sm font-medium text-washi/90"
            htmlFor="nombre-cliente-para-llevar"
          >
            Nombre de quien pide <span className="text-vermillion">*</span>
          </label>
          <Input
            id="nombre-cliente-para-llevar"
            value={nombreCliente}
            onChange={(e) => {
              const limpio = e.target.value.replace(/[^\p{L}\p{N} '\-]/gu, "").slice(0, 25);
              setNombreCliente(limpio);
            }}
            placeholder="Ej. María López"
            disabled={Boolean(pedidoActivo)}
            required={!pedidoActivo}
            maxLength={25}
            autoComplete="name"
            inputMode="text"
            title="Máximo 25 caracteres"
            className="border-gold/30 bg-washi text-ink placeholder:text-ink/40"
          />
          {!pedidoActivo ? (
            <p className="mt-1 text-xs text-washi/60">
              Obligatorio · máximo 25 caracteres. Se muestra en cocina en lugar del número de mesa.
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-4 pb-32 lg:grid-cols-3 lg:gap-6 lg:pb-0">
        <div className="order-2 min-w-0 space-y-4 lg:order-1 lg:col-span-2">
          {categorias.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Menú</CardTitle>
              </CardHeader>
              <CardContent>
                <div
                  className="isanami-category-scroll mb-4 flex flex-nowrap gap-2 overflow-x-auto pb-2 md:flex-wrap md:overflow-visible md:pb-0"
                  role="tablist"
                  aria-label="Categorías del menú"
                >
                  {categorias.map((categoria) => (
                    <button
                      key={categoria.id}
                      type="button"
                      role="tab"
                      aria-selected={categoriaSeleccionada?.id === categoria.id}
                      onClick={() => setCategoriaActiva(categoria.id)}
                      className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium transition ${
                        categoriaSeleccionada?.id === categoria.id
                          ? "border border-gold/40 bg-gradient-to-b from-vermillion to-vermillion-deep text-washi shadow-lacquer"
                          : "isanami-light-chip border border-gold/30 bg-washi text-ink hover:border-gold/50 hover:bg-washi-dim"
                      }`}
                    >
                      {categoria.nombre}
                    </button>
                  ))}
                </div>

                {categoriaSeleccionada ? (
                  <div>
                    <h2 className="mb-2 text-base font-semibold text-sumi-900">
                      {categoriaSeleccionada.nombre}
                    </h2>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                      {categoriaSeleccionada.productos.map((producto) => (
                        <button
                          key={producto.id}
                          type="button"
                          onClick={() => addProducto(producto)}
                          className="rounded-md border border-sakura-200 bg-white/95 px-2.5 py-2 text-left transition hover:border-sakura-400 hover:bg-sakura-50/40"
                        >
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="min-w-0 flex-1 truncate text-sm font-medium leading-tight text-sumi-900">
                              {producto.nombre}
                              {esPokeArmable(producto) ? (
                                <span className="ml-1 text-[10px] font-normal text-sakura-600">
                                  · armar
                                </span>
                              ) : null}
                            </span>
                            <span className="shrink-0 text-xs font-semibold tabular-nums text-sakura-600">
                              {formatColon(Number(producto.precio_venta))}
                            </span>
                          </div>
                          {producto.descripcion ? (
                            <p className="mt-0.5 line-clamp-1 text-[11px] leading-snug text-sumi-600">
                              {producto.descripcion}
                            </p>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-sumi-700">Selecciona una categoría.</p>
                )}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="pt-4">
                <p className="text-sm text-sumi-700">
                  No hay productos activos en el menú. Carga el menú oficial en Supabase o agrégalos
                  en Admin → Menú.
                </p>
              </CardContent>
            </Card>
          )}

          {cart.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Carrito ({cart.length})</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="mb-3 space-y-2">
                  {cart.map((line) => (
                    <li key={line.key} className="border-b border-washi-200 pb-2 last:border-0">
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-sm font-medium text-sumi-900">
                          {line.nombre}
                        </span>
                        <span className="shrink-0 text-sm tabular-nums text-sumi-800">
                          {formatColon(line.precio * line.cantidad)}
                        </span>
                      </div>
                      {line.modificadores?.length ? (
                        <p className="mb-1.5 text-[11px] leading-snug text-sumi-600">
                          {textoModificadores(line.modificadores)}
                        </p>
                      ) : null}
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="secondary"
                          className="isanami-touch-target shrink-0 px-3 py-2"
                          onClick={() => updateCantidad(line.key, -1)}
                        >
                          -
                        </Button>
                        <span className="w-6 shrink-0 text-center text-sm text-sumi-900">
                          {line.cantidad}
                        </span>
                        <Button
                          type="button"
                          variant="secondary"
                          className="isanami-touch-target shrink-0 px-3 py-2"
                          onClick={() => updateCantidad(line.key, 1)}
                        >
                          +
                        </Button>
                        <Input
                          className="min-w-0 flex-1 py-1.5 text-xs"
                          placeholder="Notas del plato (ej. sin cebolla)"
                          value={line.notas}
                          onChange={(e) => updateNotas(line.key, e.target.value)}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="mb-3 flex justify-between text-sm font-medium text-sumi-900">
                  <span>Subtotal carrito</span>
                  <span>{formatColon(cartTotal)}</span>
                </div>
                <Button className="w-full" disabled={pending} onClick={confirmarCarrito}>
                  {pedidoActivo ? "Agregar al pedido" : "Crear pedido"}
                </Button>
              </CardContent>
            </Card>
          )}
        </div>

        <Card className="order-1 h-fit lg:order-2">
          <CardHeader>
            <CardTitle>Cuenta actual</CardTitle>
          </CardHeader>
          <CardContent>
            {pedidoActivo ? (
              <>
                <p className="mb-3 text-xs uppercase tracking-wide text-sumi-700">
                  Estado: {pedidoActivo.estado}
                </p>
                <ul className="mb-4 space-y-2 text-sm text-sumi-900">
                  {(pedidoActivo.pedido_items ?? []).map((item) => {
                    const modsTexto = textoModsPedido(item);
                    const unit = precioItemCuenta(item);
                    return (
                      <li
                        key={item.id}
                        className="flex items-start justify-between gap-2 border-b border-washi-200 pb-1"
                      >
                        <span>
                          {item.cantidad}x {item.productos?.nombre}
                          <span className="ml-1 text-xs tabular-nums text-sumi-600">
                            {formatColon(unit * item.cantidad)}
                          </span>
                          {modsTexto ? (
                            <span className="mt-0.5 block text-xs text-sumi-700">{modsTexto}</span>
                          ) : item.notas ? (
                            <span className="block text-xs text-sumi-700">{item.notas}</span>
                          ) : null}
                          {modsTexto && item.notas && item.notas !== modsTexto ? (
                            <span className="block text-xs text-sumi-600">{item.notas}</span>
                          ) : null}
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          <span className="text-sumi-700">{item.estado_cocina}</span>
                          {["pendiente", "en_preparacion"].includes(item.estado_cocina) && (
                            <button
                              type="button"
                              className="text-xs text-umeboshi-500 underline disabled:opacity-50"
                              disabled={pending}
                              onClick={() => quitarItem(item.id)}
                            >
                              Quitar
                            </button>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>

                <div className="hidden flex-col gap-2 lg:flex">
                  {(pedidoActivo.estado === "abierto" ||
                    (pedidoActivo.pedido_items ?? []).some(
                      (i) => i.estado_cocina === "pendiente"
                    )) && (
                    <Button disabled={pending} onClick={enviarACocina}>
                      Enviar a cocina
                    </Button>
                  )}
                  {puedeCobrar && (
                    <Link
                      href={`/ventas/nueva/${pedidoActivo.id}`}
                      className="inline-flex items-center justify-center rounded-md bg-wasabi-500 px-4 py-2 text-sm font-medium text-white hover:opacity-90"
                    >
                      Cobrar
                    </Link>
                  )}
                  {!showAnular ? (
                    <Button
                      variant="danger"
                      disabled={pending}
                      onClick={() => setShowAnular(true)}
                    >
                      Anular pedido
                    </Button>
                  ) : (
                    <div className="space-y-2 rounded-md border border-vermillion/30 bg-vermillion/5 p-2">
                      <p className="text-xs text-sumi-700">
                        {tipo === "para_llevar"
                          ? "Se quitan las comandas de cocina. Indicá por qué se anula."
                          : "Se libera la mesa y se quitan las comandas. Indicá por qué se anula."}
                      </p>
                      <Textarea
                        rows={2}
                        placeholder="Motivo de anulación (obligatorio)"
                        value={motivoAnulacion}
                        onChange={(e) =>
                          setMotivoAnulacion(
                            e.target.value.slice(0, LIMITES.motivoAnulacion)
                          )
                        }
                        maxLength={LIMITES.motivoAnulacion}
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="danger"
                          disabled={pending}
                          onClick={confirmarAnularPedido}
                          className="text-xs"
                        >
                          Confirmar anulación
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          className="text-xs"
                          disabled={pending}
                          onClick={() => {
                            setShowAnular(false);
                            setMotivoAnulacion("");
                          }}
                        >
                          Cancelar
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <p className="text-sm text-sumi-700">{textoVacio}</p>
            )}
          </CardContent>
        </Card>
      </div>

      {pedidoActivo ? (
        <div className="isanami-mobile-dock fixed inset-x-0 bottom-0 z-30 border-t border-sakura-600/30 bg-isanami-sakura/95 px-4 py-3 shadow-[0_-8px_24px_rgba(0,0,0,0.25)] backdrop-blur-md lg:hidden">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-washi-50/90">
            Cuenta · {pedidoActivo.estado}
          </p>
          {showAnular ? (
            <div className="space-y-2">
              <Textarea
                rows={2}
                placeholder="Motivo de anulación (obligatorio)"
                value={motivoAnulacion}
                onChange={(e) =>
                  setMotivoAnulacion(e.target.value.slice(0, LIMITES.motivoAnulacion))
                }
                maxLength={LIMITES.motivoAnulacion}
                className="bg-washi-50"
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="danger"
                  disabled={pending}
                  onClick={confirmarAnularPedido}
                  className="min-h-11 flex-1"
                >
                  Confirmar anulación
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={pending}
                  className="min-h-11"
                  onClick={() => {
                    setShowAnular(false);
                    setMotivoAnulacion("");
                  }}
                >
                  Cancelar
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {(pedidoActivo.estado === "abierto" ||
                (pedidoActivo.pedido_items ?? []).some(
                  (i) => i.estado_cocina === "pendiente"
                )) && (
                <Button disabled={pending} onClick={enviarACocina} className="min-h-11 flex-1">
                  Enviar a cocina
                </Button>
              )}
              {puedeCobrar && (
                <Link
                  href={`/ventas/nueva/${pedidoActivo.id}`}
                  className="inline-flex min-h-11 flex-1 items-center justify-center rounded-md bg-wasabi-500 px-4 py-2 text-sm font-medium text-white hover:opacity-90"
                >
                  Cobrar
                </Link>
              )}
              <Button
                variant="danger"
                disabled={pending}
                onClick={() => setShowAnular(true)}
                className="min-h-11 w-full sm:w-auto"
              >
                Anular
              </Button>
            </div>
          )}
        </div>
      ) : null}
    </>
  );
}
