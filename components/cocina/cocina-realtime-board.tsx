"use client";

import { useEffect, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { marcarComandaLista } from "@/actions/comandas.actions";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { one } from "@/lib/relations";
import { LIMITES } from "@/lib/limites-campos";
import { formatHoraCR } from "@/lib/utils";
import { imprimirComandaCocina } from "@/lib/cocina/imprimir-comanda-cliente";

interface ComandaModificador {
  tipo?: string;
  nombre?: string;
  cantidad?: number;
}

interface ComandaItem {
  pedido_item_id?: string;
  producto?: string;
  cantidad?: number;
  notas?: string | null;
  modificadores?: ComandaModificador[] | null;
}

interface PedidoOrigen {
  tipo?: string;
  nombre_cliente?: string | null;
  mesas?: { numero: number } | { numero: number }[] | null;
}

interface Comanda {
  id: string;
  pedido_id?: string;
  estacion: string;
  estado: string;
  items: ComandaItem[] | unknown;
  creada_en: string;
  pedidos?: PedidoOrigen | PedidoOrigen[] | null;
}

const COMANDA_SELECT =
  "id, pedido_id, estacion, estado, items, creada_en, pedidos(tipo, nombre_cliente, mesas(numero))";

function parseItems(items: Comanda["items"]): ComandaItem[] {
  if (Array.isArray(items)) return items as ComandaItem[];
  return [];
}

function truncarNombre(nombre: string, max = LIMITES.comandaProductoVisible) {
  if (nombre.length <= max) return nombre;
  return `${nombre.slice(0, max - 1)}…`;
}

function origenPedido(comanda: Comanda): string {
  const pedido = one(comanda.pedidos);
  if (!pedido) return "Origen desconocido";
  if (pedido.tipo === "para_llevar") {
    const nombre = pedido.nombre_cliente?.trim();
    return nombre ? `Para llevar · ${nombre}` : "Para llevar";
  }
  if (pedido.tipo === "delivery") {
    const nombre = pedido.nombre_cliente?.trim();
    return nombre ? `Delivery · ${nombre}` : "Delivery";
  }
  const mesa = one(pedido.mesas);
  if (mesa?.numero != null) return `Mesa ${mesa.numero}`;
  return "Salón";
}

export function CocinaRealtimeBoard({ comandasIniciales }: { comandasIniciales: Comanda[] }) {
  const [comandas, setComandas] = useState<Comanda[]>(comandasIniciales);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const supabase = createClient();
  const { toast } = useToast();

  useEffect(() => {
    setComandas(comandasIniciales);
  }, [comandasIniciales]);

  useEffect(() => {
    async function enriquecerComanda(id: string): Promise<Comanda | null> {
      const { data } = await supabase
        .from("comandas")
        .select(COMANDA_SELECT)
        .eq("id", id)
        .maybeSingle();
      return (data as Comanda | null) ?? null;
    }

    const channel = supabase
      .channel("comandas-cocina")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "comandas" },
        async (payload) => {
          if (payload.eventType === "INSERT") {
            const nueva = await enriquecerComanda((payload.new as Comanda).id);
            if (nueva && nueva.estado !== "lista" && nueva.estado !== "anulada") {
              setComandas((prev) => [...prev.filter((c) => c.id !== nueva.id), nueva]);
            }
          } else if (payload.eventType === "UPDATE") {
            const parcial = payload.new as Comanda;
            if (parcial.estado === "lista" || parcial.estado === "anulada") {
              setComandas((prev) => prev.filter((c) => c.id !== parcial.id));
              return;
            }
            const enriquecida = await enriquecerComanda(parcial.id);
            if (enriquecida && enriquecida.estado !== "lista" && enriquecida.estado !== "anulada") {
              setComandas((prev) =>
                prev.map((c) => (c.id === enriquecida.id ? enriquecida : c))
              );
            }
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase]);

  function marcarLista(comandaId: string) {
    const previa = comandas.find((c) => c.id === comandaId);
    // Sale de inmediato de la pantalla (sin esperar refresh ni realtime)
    setComandas((prev) => prev.filter((c) => c.id !== comandaId));
    setPendingId(comandaId);

    startTransition(async () => {
      const result = await marcarComandaLista(comandaId);
      setPendingId(null);
      if (!result.ok) {
        if (previa) {
          setComandas((prev) =>
            [...prev.filter((c) => c.id !== previa.id), previa].sort(
              (a, b) =>
                new Date(a.creada_en).getTime() - new Date(b.creada_en).getTime()
            )
          );
        }
        toast(result.error, "peligro");
        return;
      }
      toast("Comanda marcada como lista", "exito");
    });
  }

  function reimprimir(comanda: Comanda) {
    const items = parseItems(comanda.items);
    if (items.length === 0) {
      toast("Esta comanda no tiene productos para imprimir", "peligro");
      return;
    }
    imprimirComandaCocina({
      origen: origenPedido(comanda),
      hora: formatHoraCR(comanda.creada_en),
      estacion: comanda.estacion || "Cocina",
      items,
    });
    toast("Enviando a impresión", "exito");
  }

  return (
    <div className="isanami-card-grid grid-cols-1 pb-24 sm:grid-cols-2 lg:grid-cols-3 lg:pb-0">
      {comandas.map((comanda) => {
        const items = parseItems(comanda.items);
        return (
          <Card key={comanda.id}>
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <CardTitle>{origenPedido(comanda)}</CardTitle>
                  <p className="mt-0.5 text-xs text-washi-50/80">
                    {items.length} {items.length === 1 ? "producto" : "productos"}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => reimprimir(comanda)}
                    className="rounded-md bg-gradient-to-b from-vermillion to-vermillion-deep px-2.5 py-1 text-[11px] font-medium text-washi shadow-lacquer hover:opacity-95"
                    title="Reimprimir comanda en papel"
                  >
                    Imprimir
                  </button>
                  <Badge tono="info">{comanda.estado}</Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col">
              <ul className="mb-3 flex-1 space-y-2 text-sm text-sumi-700">
                {items.map((item, idx) => {
                  const nombre = item.producto ?? "Producto";
                  const mods = Array.isArray(item.modificadores) ? item.modificadores : [];
                  return (
                    <li key={item.pedido_item_id ?? idx}>
                      <span className="font-medium text-sumi-900" title={nombre}>
                        {item.cantidad ?? 1}x {truncarNombre(nombre)}
                      </span>
                      {mods.length > 0 ? (
                        <ul className="mt-1 space-y-0.5 text-xs text-sumi-700">
                          {mods.map((m, mi) => (
                            <li key={`${m.tipo ?? "m"}-${m.nombre ?? mi}`}>
                              · {m.nombre ?? "Opción"}
                              {(m.cantidad ?? 1) > 1 ? ` ×${m.cantidad}` : ""}
                            </li>
                          ))}
                        </ul>
                      ) : item.notas ? (
                        <span className="mt-0.5 block text-xs">{item.notas}</span>
                      ) : null}
                      {mods.length > 0 && item.notas ? (
                        <span className="mt-0.5 block text-xs text-sumi-600">{item.notas}</span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              <Button
                onClick={() => marcarLista(comanda.id)}
                className="min-h-11 w-full"
                disabled={pendingId === comanda.id}
              >
                {pendingId === comanda.id ? "Marcando…" : "Marcar lista"}
              </Button>
            </CardContent>
          </Card>
        );
      })}

      {comandas.length === 0 && (
        <p className="col-span-full text-sm text-washi-50">No hay comandas pendientes.</p>
      )}
    </div>
  );
}
