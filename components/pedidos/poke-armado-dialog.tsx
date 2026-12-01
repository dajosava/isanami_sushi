"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatColon } from "@/lib/utils";
import {
  TIPO_MOD_LABEL,
  opcionesArmadoPorTipo,
  precioExtraCatalogo,
  totalExtras,
  validarArmadoPoke,
  type ArmadoRegla,
  type ModificadorCatalogo,
  type ModificadorSeleccion,
  type OpcionArmado,
  type TipoModificador,
} from "@/lib/pedidos/modificadores";
import { clsx } from "clsx";

const ORDEN_TIPOS: TipoModificador[] = [
  "base",
  "topping",
  "proteina_estilo",
  "extra_proteina",
  "extra_topping",
  "extra_salsa",
];

export function PokeArmadoDialog({
  open,
  producto,
  catalogo,
  reglas,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  producto: { id: string; nombre: string; precio_venta: number };
  catalogo: ModificadorCatalogo[];
  reglas: ArmadoRegla[];
  onCancel: () => void;
  onConfirm: (payload: {
    modificadores: ModificadorSeleccion[];
    precioUnitario: number;
    notasArmado: string;
  }) => void;
}) {
  /** Keys de toppings elegidos (orden = primero gratis, luego extras). */
  const [toppingKeys, setToppingKeys] = useState<string[]>([]);
  const [seleccionIds, setSeleccionIds] = useState<Record<string, number>>({});
  const [extraToppingActivo, setExtraToppingActivo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const opcionesPorTipo = useMemo(() => {
    const map = new Map<TipoModificador, OpcionArmado[]>();
    for (const tipo of ORDEN_TIPOS) {
      // Toppings y extras de topping usan la misma lista de toppings
      if (tipo === "extra_topping") continue;
      map.set(tipo, opcionesArmadoPorTipo(catalogo, producto.id, tipo));
    }
    map.set("topping", opcionesArmadoPorTipo(catalogo, producto.id, "topping"));
    return map;
  }, [catalogo, producto.id]);

  const toppingByKey = useMemo(() => {
    const map = new Map<string, OpcionArmado>();
    for (const o of opcionesPorTipo.get("topping") ?? []) {
      map.set(o.selectionKey, o);
    }
    return map;
  }, [opcionesPorTipo]);

  const opcionByKey = useMemo(() => {
    const map = new Map<string, OpcionArmado>();
    for (const list of opcionesPorTipo.values()) {
      for (const o of list) map.set(o.selectionKey, o);
    }
    return map;
  }, [opcionesPorTipo]);

  const reglaTopping = reglas.find((r) => r.tipo === "topping");
  const reglaExtraTopping = reglas.find((r) => r.tipo === "extra_topping");
  const minToppings = reglaTopping?.min_seleccion ?? 5;
  const maxToppingsGratis = reglaTopping?.max_seleccion ?? 5;
  const maxExtras = reglaExtraTopping?.max_seleccion ?? 10;
  const maxToppingsTotal = extraToppingActivo
    ? maxToppingsGratis + maxExtras
    : maxToppingsGratis;
  const precioExtraTopping = precioExtraCatalogo(catalogo, "extra_topping") || 700;

  useEffect(() => {
    if (open) {
      setToppingKeys([]);
      setSeleccionIds({});
      setExtraToppingActivo(false);
      setError(null);
    }
  }, [open, producto.id]);

  const tiposActivos = useMemo(() => {
    const set = new Set(reglas.map((r) => r.tipo));
    return ORDEN_TIPOS.filter((t) => set.has(t));
  }, [reglas]);

  const selecciones: ModificadorSeleccion[] = useMemo(() => {
    const out: ModificadorSeleccion[] = [];

    // Toppings: los primeros N son gratis; el resto son extras de pago
    toppingKeys.forEach((key, idx) => {
      const mod = toppingByKey.get(key);
      if (!mod) return;
      const esExtra = idx >= maxToppingsGratis;
      out.push({
        modificadorId: mod.id,
        tipo: esExtra ? "extra_topping" : "topping",
        nombre: mod.nombre,
        cantidad: 1,
        precioUnitario: esExtra ? precioExtraTopping : 0,
        insumoId: mod.insumo_id,
        cantidadInsumo: mod.cantidad_insumo,
        unidadMedidaId: mod.unidad_medida_id,
      });
    });

    for (const [key, cant] of Object.entries(seleccionIds)) {
      if (cant <= 0) continue;
      const mod = opcionByKey.get(key);
      if (!mod || mod.tipo === "topping" || mod.tipo === "extra_topping") continue;
      out.push({
        modificadorId: mod.id,
        tipo: mod.tipo,
        nombre: mod.nombre,
        cantidad: cant,
        precioUnitario: mod.precio_extra,
        insumoId: mod.insumo_id,
        cantidadInsumo: mod.cantidad_insumo,
        unidadMedidaId: mod.unidad_medida_id,
      });
    }
    return out;
  }, [
    toppingKeys,
    seleccionIds,
    toppingByKey,
    opcionByKey,
    maxToppingsGratis,
    precioExtraTopping,
  ]);

  const extras = totalExtras(selecciones);
  const precioFinal = Number(producto.precio_venta) + extras;
  const extrasToppingCount = Math.max(0, toppingKeys.length - maxToppingsGratis);

  if (!open) return null;

  function countTipo(tipo: TipoModificador) {
    return selecciones.filter((s) => s.tipo === tipo).reduce((a, s) => a + s.cantidad, 0);
  }

  function countTipoEnKeys(prev: Record<string, number>, tipo: TipoModificador) {
    return Object.entries(prev).reduce((acc, [key, c]) => {
      const m = opcionByKey.get(key);
      return m?.tipo === tipo ? acc + c : acc;
    }, 0);
  }

  function toggleTopping(mod: OpcionArmado) {
    setError(null);
    setToppingKeys((prev) => {
      if (prev.includes(mod.selectionKey)) {
        return prev.filter((k) => k !== mod.selectionKey);
      }
      if (prev.length >= maxToppingsTotal) return prev;
      return [...prev, mod.selectionKey];
    });
  }

  function toggleSimple(mod: OpcionArmado, regla: ArmadoRegla) {
    setError(null);
    setSeleccionIds((prev) => {
      const next = { ...prev };
      const actual = next[mod.selectionKey] ?? 0;
      if (regla.max_seleccion === 1) {
        for (const o of opcionesPorTipo.get(mod.tipo) ?? []) {
          delete next[o.selectionKey];
        }
        if (actual <= 0) next[mod.selectionKey] = 1;
        return next;
      }
      if (actual > 0) {
        delete next[mod.selectionKey];
        return next;
      }
      if (countTipoEnKeys(next, mod.tipo) >= regla.max_seleccion) return prev;
      next[mod.selectionKey] = 1;
      return next;
    });
  }

  function addExtra(mod: OpcionArmado, regla: ArmadoRegla) {
    setError(null);
    setSeleccionIds((prev) => {
      if (countTipoEnKeys(prev, mod.tipo) >= regla.max_seleccion) return prev;
      return { ...prev, [mod.selectionKey]: (prev[mod.selectionKey] ?? 0) + 1 };
    });
  }

  function removeExtra(mod: OpcionArmado) {
    setError(null);
    setSeleccionIds((prev) => {
      const actual = prev[mod.selectionKey] ?? 0;
      if (actual <= 1) {
        const next = { ...prev };
        delete next[mod.selectionKey];
        return next;
      }
      return { ...prev, [mod.selectionKey]: actual - 1 };
    });
  }

  function setExtraTopping(activo: boolean) {
    setError(null);
    setExtraToppingActivo(activo);
    if (!activo) {
      setToppingKeys((prev) => prev.slice(0, maxToppingsGratis));
    }
  }

  function confirm() {
    const err = validarArmadoPoke(reglas, selecciones);
    if (err) {
      setError(err);
      return;
    }
    if (extraToppingActivo && extrasToppingCount === 0) {
      setError(
        "Activaste extra topping: elegí más de 5 arriba, o desactivá la opción."
      );
      return;
    }
    const notasArmado = selecciones
      .map((s) => `${TIPO_MOD_LABEL[s.tipo]}: ${s.nombre}${s.cantidad > 1 ? ` x${s.cantidad}` : ""}`)
      .join(" · ");
    onConfirm({
      modificadores: selecciones,
      precioUnitario: precioFinal,
      notasArmado,
    });
    setToppingKeys([]);
    setSeleccionIds({});
    setExtraToppingActivo(false);
    setError(null);
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 p-3 sm:items-center">
      <div
        role="dialog"
        aria-modal
        aria-labelledby="poke-armado-title"
        className="isanami-panel flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden"
      >
        <div className="isanami-panel-header px-4 py-3">
          <h2 id="poke-armado-title" className="font-display text-lg text-washi">
            Armar {producto.nombre}
          </h2>
          <p className="text-xs text-washi/70">
            Base {formatColon(Number(producto.precio_venta))}
            {extras > 0 ? ` + extras ${formatColon(extras)}` : ""} ={" "}
            <span className="font-medium text-washi">{formatColon(precioFinal)}</span>
          </p>
        </div>

        <div className="isanami-panel-body flex-1 space-y-4 overflow-y-auto p-4">
          {tiposActivos.map((tipo) => {
            const regla = reglas.find((r) => r.tipo === tipo)!;

            // La elección de extras se hace en Toppings; aquí no repetimos lista
            if (tipo === "extra_topping") return null;

            const opciones = opcionesPorTipo.get(tipo) ?? [];
            if (opciones.length === 0) return null;
            const count =
              tipo === "topping" ? toppingKeys.length : countTipo(tipo);
            const esExtra = tipo.startsWith("extra_");

            return (
              <section key={tipo}>
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-medium text-sumi-800">
                    {TIPO_MOD_LABEL[tipo]}
                    {tipo === "topping"
                      ? extraToppingActivo
                        ? ` (${minToppings} incluidos + extras)`
                        : ` (elige ${minToppings})`
                      : regla.min_seleccion > 0
                        ? ` (elige ${regla.min_seleccion}${regla.max_seleccion !== regla.min_seleccion ? `–${regla.max_seleccion}` : ""})`
                        : regla.max_seleccion > 0
                          ? ` (opcional, máx. ${regla.max_seleccion})`
                          : ""}
                  </h3>
                  <span className="text-xs text-sumi-600">
                    {tipo === "topping"
                      ? `${Math.min(count, maxToppingsGratis)}/${maxToppingsGratis}${
                          extrasToppingCount > 0 ? ` +${extrasToppingCount} extra` : ""
                        }`
                      : `${count}/${regla.max_seleccion}`}
                  </span>
                </div>

                {tipo === "topping" ? (
                  <>
                    {reglaExtraTopping ? (
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setExtraTopping(!extraToppingActivo)}
                          className={clsx(
                            "rounded-md border px-3 py-1.5 text-sm font-medium transition",
                            extraToppingActivo
                              ? "border-vermillion bg-vermillion/10 text-sumi-900"
                              : "border-gold/30 bg-washi/80 text-sumi-800 hover:border-gold/55"
                          )}
                        >
                          {extraToppingActivo
                            ? "Extra topping activado"
                            : `Extra topping (+${formatColon(precioExtraTopping)} c/u)`}
                        </button>
                        {extraToppingActivo ? (
                          <span className="text-[11px] text-sumi-600">
                            Elegí más de {maxToppingsGratis} abajo · extras {extrasToppingCount}/
                            {maxExtras}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                      {opciones.map((mod) => {
                        const idx = toppingKeys.indexOf(mod.selectionKey);
                        const selected = idx >= 0;
                        const esPago = selected && idx >= maxToppingsGratis;
                        return (
                          <button
                            key={mod.selectionKey}
                            type="button"
                            onClick={() => toggleTopping(mod)}
                            className={clsx(
                              "rounded-md border px-3 py-2 text-left text-sm transition",
                              selected
                                ? esPago
                                  ? "border-vermillion bg-vermillion/15 text-sumi-900 ring-1 ring-vermillion/30"
                                  : "border-vermillion bg-vermillion/10 text-sumi-900"
                                : "border-gold/30 bg-washi/80 text-sumi-800 hover:border-gold/55"
                            )}
                          >
                            <span className="block font-medium">{mod.nombre}</span>
                            {esPago ? (
                              <span className="text-xs text-sumi-600">
                                extra +{formatColon(precioExtraTopping)}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                    {extraToppingActivo ? (
                      <p className="mt-1 text-[11px] text-sumi-600">
                        Los primeros {maxToppingsGratis} van incluidos; del {maxToppingsGratis + 1}º
                        en adelante se cobra {formatColon(precioExtraTopping)} c/u.
                      </p>
                    ) : null}
                  </>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-2">
                      {opciones.map((mod) => {
                        const selected = (seleccionIds[mod.selectionKey] ?? 0) > 0;
                        const qty = seleccionIds[mod.selectionKey] ?? 0;

                        if (esExtra && selected) {
                          return (
                            <div
                              key={mod.selectionKey}
                              className="flex items-center gap-1 rounded-md border border-vermillion bg-vermillion/10 px-2 py-1.5 text-sm text-sumi-900"
                            >
                              <div className="min-w-0 px-1 text-left">
                                <span className="block font-medium leading-tight">
                                  {mod.nombre}
                                </span>
                                {mod.precio_extra > 0 ? (
                                  <span className="text-xs text-sumi-600">
                                    +{formatColon(mod.precio_extra)}
                                    {qty > 1
                                      ? ` · ${formatColon(mod.precio_extra * qty)}`
                                      : ""}
                                  </span>
                                ) : null}
                              </div>
                              <button
                                type="button"
                                aria-label={`Quitar ${mod.nombre}`}
                                className="isanami-touch-target flex h-8 w-8 shrink-0 items-center justify-center rounded border border-gold/30 bg-washi text-base font-medium leading-none"
                                onClick={() => removeExtra(mod)}
                              >
                                −
                              </button>
                              <span className="w-5 shrink-0 text-center text-sm tabular-nums">
                                {qty}
                              </span>
                              <button
                                type="button"
                                aria-label={`Sumar ${mod.nombre}`}
                                className="isanami-touch-target flex h-8 w-8 shrink-0 items-center justify-center rounded border border-gold/30 bg-washi text-base font-medium leading-none disabled:opacity-40"
                                disabled={count >= regla.max_seleccion}
                                onClick={() => addExtra(mod, regla)}
                              >
                                +
                              </button>
                            </div>
                          );
                        }

                        return (
                          <button
                            key={mod.selectionKey}
                            type="button"
                            onClick={() =>
                              esExtra ? addExtra(mod, regla) : toggleSimple(mod, regla)
                            }
                            className={clsx(
                              "rounded-md border px-3 py-2 text-left text-sm transition",
                              selected
                                ? "border-vermillion bg-vermillion/10 text-sumi-900"
                                : "border-gold/30 bg-washi/80 text-sumi-800 hover:border-gold/55"
                            )}
                          >
                            <span className="block font-medium">
                              {mod.nombre}
                              {qty > 1 ? ` ×${qty}` : ""}
                            </span>
                            {mod.precio_extra > 0 ? (
                              <span className="text-xs text-sumi-600">
                                +{formatColon(mod.precio_extra)}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                    {esExtra ? (
                      <p className="mt-1 text-[11px] text-sumi-600">
                        Con +/− ajustás la cantidad; en 0 se quita el extra.
                      </p>
                    ) : null}
                  </>
                )}
              </section>
            );
          })}

          {error ? (
            <p className="rounded-md border border-umeboshi-500/40 bg-umeboshi-500/10 px-3 py-2 text-sm text-umeboshi-600">
              {error}
            </p>
          ) : null}
        </div>

        <div className="flex gap-2 border-t border-gold/20 bg-washi/90 p-3">
          <Button type="button" variant="secondary" className="flex-1" onClick={onCancel}>
            Cancelar
          </Button>
          <Button type="button" className="flex-1" onClick={confirm}>
            Agregar · {formatColon(precioFinal)}
          </Button>
        </div>
      </div>
    </div>
  );
}
