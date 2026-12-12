"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FieldCounter } from "@/components/ui/field-counter";
import { IsanamiSection } from "@/components/ui/isanami-section";
import { useToast } from "@/components/ui/toast";
import { registrarCompra, registrarMerma } from "@/actions/inventario.actions";
import {
  CATEGORIAS_GASTO,
  TASAS_IVA_COMPRA,
  desglosarTotalConIva,
  type CategoriaGasto,
  type TasaIvaCompra,
} from "@/lib/compras/categorias";
import { LIMITES } from "@/lib/limites-campos";
import { formatColon } from "@/lib/utils";

interface Option {
  id: string;
  nombre: string;
}

interface InsumoOption {
  id: string;
  nombre: string;
  unidad_medida_id: string | null;
}

interface UnidadOption {
  id: string;
  nombre: string;
  abreviatura: string;
}

function hoyLocalYYYYMMDD() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

type LineaCompra = {
  key: string;
  insumoNombre: string;
  unidadId: string;
  cantidad: string;
  ivaPct: TasaIvaCompra;
  /** Total de la línea con IVA incluido (como en la factura del proveedor). */
  totalConIva: string;
};

function nuevaLinea(): LineaCompra {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    insumoNombre: "",
    unidadId: "",
    cantidad: "",
    ivaPct: 13,
    totalConIva: "",
  };
}

function matchInsumo(nombre: string, insumos: InsumoOption[]) {
  const n = nombre.trim().toLocaleLowerCase("es");
  if (!n) return null;
  return insumos.find((i) => i.nombre.trim().toLocaleLowerCase("es") === n) ?? null;
}

export function CompraMermaForms({
  proveedores,
  insumos,
  unidades,
}: {
  proveedores: Option[];
  insumos: InsumoOption[];
  unidades: UnidadOption[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  const [proveedorNombre, setProveedorNombre] = useState("");
  const [numeroFactura, setNumeroFactura] = useState("");
  const [fecha, setFecha] = useState(hoyLocalYYYYMMDD);
  const [categoria, setCategoria] = useState<CategoriaGasto>("mercaderia");
  const [ivaPct, setIvaPct] = useState<TasaIvaCompra>(13);
  const [concepto, setConcepto] = useState("");
  /** Total del gasto con IVA incluido (categorías que no son mercadería). */
  const [totalManual, setTotalManual] = useState("");
  const [pagadoDesdeCaja, setPagadoDesdeCaja] = useState(false);

  const [lineas, setLineas] = useState<LineaCompra[]>([nuevaLinea()]);

  const [insumoMermaId, setInsumoMermaId] = useState("");
  const [cantidadMerma, setCantidadMerma] = useState("");
  const [motivo, setMotivo] = useState("");

  const esMercaderia = categoria === "mercaderia";

  function actualizarLinea(key: string, patch: Partial<LineaCompra>) {
    setLineas((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        if (patch.insumoNombre != null) {
          const match = matchInsumo(patch.insumoNombre, insumos);
          if (match?.unidad_medida_id) {
            next.unidadId = match.unidad_medida_id;
          }
        }
        return next;
      })
    );
  }

  function agregarLinea() {
    setLineas((prev) => [...prev, nuevaLinea()]);
  }

  function quitarLinea(key: string) {
    setLineas((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.key !== key)));
  }

  const montosPreview = useMemo(() => {
    if (esMercaderia) {
      let total = 0;
      let subtotal = 0;
      const tasas = new Set<number>();
      for (const l of lineas) {
        const t = Number(l.totalConIva);
        if (!(t > 0)) continue;
        const d = desglosarTotalConIva(t, l.ivaPct);
        total += d.total;
        subtotal += d.subtotal;
        tasas.add(l.ivaPct);
      }
      const totalR = Math.round(total * 100) / 100;
      const subR = Math.round(subtotal * 100) / 100;
      return {
        subtotal: subR,
        totalImpuesto: Math.round((totalR - subR) * 100) / 100,
        total: totalR,
        ivaLabel:
          tasas.size === 1
            ? `${[...tasas][0]}%`
            : tasas.size > 1
              ? "mixto"
              : `${ivaPct}%`,
      };
    }
    const t = Number(totalManual);
    if (!Number.isFinite(t) || t <= 0) {
      return { subtotal: 0, totalImpuesto: 0, total: 0, ivaLabel: `${ivaPct}%` };
    }
    return { ...desglosarTotalConIva(t, ivaPct), ivaLabel: `${ivaPct}%` };
  }, [esMercaderia, lineas, totalManual, ivaPct]);

  function onCompra(e: React.FormEvent) {
    e.preventDefault();
    if (esMercaderia) {
      for (const [i, l] of lineas.entries()) {
        if (!l.insumoNombre.trim()) {
          toast(`Línea ${i + 1}: indica el insumo`, "peligro");
          return;
        }
        if (!l.unidadId) {
          toast(`Línea ${i + 1}: selecciona la unidad de medida`, "peligro");
          return;
        }
        if (!(Number(l.cantidad) > 0)) {
          toast(`Línea ${i + 1}: la cantidad debe ser mayor a cero`, "peligro");
          return;
        }
        if (!(Number(l.totalConIva) > 0) || l.totalConIva.trim() === "") {
          toast(`Línea ${i + 1}: indica el total con IVA`, "peligro");
          return;
        }
      }
    } else if (!(Number(totalManual) > 0)) {
      toast("Indica el total de la compra (con IVA)", "peligro");
      return;
    }

    startTransition(async () => {
      const items = esMercaderia
        ? lineas.map((l) => {
            const cantidad = Number(l.cantidad);
            const desglose = desglosarTotalConIva(Number(l.totalConIva), l.ivaPct);
            const costoUnitario =
              cantidad > 0
                ? Math.round((desglose.subtotal / cantidad) * 10000) / 10000
                : 0;
            return {
              insumoNombre: l.insumoNombre,
              unidadMedidaId: l.unidadId,
              cantidad,
              costoUnitario,
              impuestoIvaPct: l.ivaPct,
            };
          })
        : undefined;

      const result = await registrarCompra({
        proveedorNombre,
        numeroFacturaProveedor: numeroFactura || undefined,
        fecha,
        categoriaGasto: categoria,
        impuestoIvaPct: esMercaderia ? undefined : ivaPct,
        concepto: concepto || undefined,
        subtotal: esMercaderia ? undefined : montosPreview.subtotal,
        pagadoDesdeCaja,
        items,
      });
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      const huboNuevo = esMercaderia
        ? lineas.some((l) => !matchInsumo(l.insumoNombre, insumos))
        : false;
      toast(
        esMercaderia
          ? huboNuevo
            ? "Compra registrada · insumos nuevos agregados al catálogo"
            : "Compra registrada"
          : "Gasto registrado",
        "exito"
      );
      setProveedorNombre("");
      setNumeroFactura("");
      setFecha(hoyLocalYYYYMMDD());
      setConcepto("");
      setTotalManual("");
      setPagadoDesdeCaja(false);
      setLineas([nuevaLinea()]);
      router.refresh();
    });
  }

  function onMerma(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const result = await registrarMerma({
        insumoId: insumoMermaId,
        cantidad: Number(cantidadMerma),
        motivo,
      });
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast("Merma registrada", "exito");
      setMotivo("");
      setCantidadMerma("");
      setInsumoMermaId("");
      router.refresh();
    });
  }

  const puedeGuardar =
    proveedorNombre.trim() &&
    fecha &&
    (esMercaderia
      ? lineas.every(
          (l) =>
            l.insumoNombre.trim() &&
            l.unidadId &&
            Number(l.cantidad) > 0 &&
            l.totalConIva.trim() !== "" &&
            Number(l.totalConIva) > 0
        )
      : concepto.trim() && Number(totalManual) > 0);

  return (
    <div className="mb-4 grid gap-3 lg:grid-cols-2">
      <IsanamiSection
        title="Registrar factura / gasto"
        subtitle="Proveedor, fecha, montos e IVA · clasifica el tipo de gasto"
        collapsible
        defaultOpen
        bodyClassName="p-4"
      >
        <form onSubmit={onCompra} className="space-y-3">
          <FieldCounter label="Proveedor" value={proveedorNombre} max={LIMITES.proveedorNombre}>
            <Input
              list="proveedores-sugeridos"
              placeholder="Ej. Mariscos del Pacífico"
              value={proveedorNombre}
              onChange={(e) =>
                setProveedorNombre(e.target.value.slice(0, LIMITES.proveedorNombre))
              }
              required
              maxLength={LIMITES.proveedorNombre}
            />
          </FieldCounter>
          <datalist id="proveedores-sugeridos">
            {proveedores.map((p) => (
              <option key={p.id} value={p.nombre} />
            ))}
          </datalist>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="block text-sm font-medium text-sumi-800">Fecha</label>
              <Input
                type="date"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <label className="block text-sm font-medium text-sumi-800">Nº factura</label>
              <Input
                placeholder="Ej. FAC-00123"
                value={numeroFactura}
                onChange={(e) => setNumeroFactura(e.target.value.slice(0, 40))}
                maxLength={40}
              />
            </div>
          </div>

          <div className={esMercaderia ? "space-y-1" : "grid grid-cols-2 gap-2"}>
            <div className="space-y-1">
              <label className="block text-sm font-medium text-sumi-800">Categoría</label>
              <Select
                value={categoria}
                onChange={(e) => setCategoria(e.target.value as CategoriaGasto)}
                required
              >
                {CATEGORIAS_GASTO.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </div>
            {!esMercaderia ? (
              <div className="space-y-1">
                <label className="block text-sm font-medium text-sumi-800">IVA</label>
                <Select
                  value={String(ivaPct)}
                  onChange={(e) => setIvaPct(Number(e.target.value) as TasaIvaCompra)}
                  required
                >
                  {TASAS_IVA_COMPRA.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}
          </div>

          {esMercaderia ? (
            <div className="space-y-3">
              <datalist id="insumos-sugeridos">
                {insumos.map((i) => (
                  <option key={i.id} value={i.nombre} />
                ))}
              </datalist>

              <p className="text-xs text-sumi-600">
                En cada ítem elegí el <strong>IVA</strong> y el <strong>total con IVA</strong>; el
                sistema calcula el subtotal sin impuesto.
              </p>

              <div className="hidden gap-1.5 px-1 text-[11px] font-medium text-sumi-700 sm:grid sm:grid-cols-[minmax(0,1.2fr)_6rem_4.5rem_5.5rem_5.5rem_auto]">
                <span>Insumo</span>
                <span>Unidad</span>
                <span>Cant.</span>
                <span>IVA</span>
                <span>Total ₡</span>
                <span className="w-8" />
              </div>

              {lineas.map((linea, index) => {
                const match = matchInsumo(linea.insumoNombre, insumos);
                const desgloseLinea =
                  Number(linea.totalConIva) > 0
                    ? desglosarTotalConIva(Number(linea.totalConIva), linea.ivaPct)
                    : null;
                return (
                  <div
                    key={linea.key}
                    className="rounded-md border border-washi-200 bg-washi-50/40 p-2"
                  >
                    <div className="grid grid-cols-1 items-end gap-1.5 sm:grid-cols-[minmax(0,1.2fr)_6rem_4.5rem_5.5rem_5.5rem_auto]">
                      <div className="min-w-0 space-y-0.5">
                        <label className="block text-[11px] font-medium text-sumi-700 sm:sr-only">
                          Insumo {index + 1}
                        </label>
                        <Input
                          list="insumos-sugeridos"
                          placeholder="Nombre"
                          value={linea.insumoNombre}
                          onChange={(e) =>
                            actualizarLinea(linea.key, {
                              insumoNombre: e.target.value.slice(0, LIMITES.insumoNombre),
                            })
                          }
                          required
                          maxLength={LIMITES.insumoNombre}
                          className="h-9 px-2 text-sm"
                        />
                      </div>

                      <div className="space-y-0.5">
                        <label className="block text-[11px] font-medium text-sumi-700 sm:sr-only">
                          Unidad
                        </label>
                        <Select
                          value={linea.unidadId}
                          onChange={(e) =>
                            actualizarLinea(linea.key, { unidadId: e.target.value })
                          }
                          required
                          className="h-9 px-2 text-sm"
                          title={
                            !match && linea.insumoNombre.trim()
                              ? "Insumo nuevo: esta unidad quedará en el catálogo"
                              : undefined
                          }
                        >
                          <option value="" disabled>
                            Unidad
                          </option>
                          {unidades.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.abreviatura || u.nombre}
                            </option>
                          ))}
                        </Select>
                      </div>

                      <div className="space-y-0.5">
                        <label className="block text-[11px] font-medium text-sumi-700 sm:sr-only">
                          Cantidad
                        </label>
                        <Input
                          type="number"
                          step="0.001"
                          min="0.001"
                          placeholder="Cant."
                          value={linea.cantidad}
                          onChange={(e) =>
                            actualizarLinea(linea.key, { cantidad: e.target.value })
                          }
                          required
                          className="h-9 px-2 text-sm"
                        />
                      </div>

                      <div className="space-y-0.5">
                        <label className="block text-[11px] font-medium text-sumi-700 sm:sr-only">
                          IVA
                        </label>
                        <Select
                          value={String(linea.ivaPct)}
                          onChange={(e) =>
                            actualizarLinea(linea.key, {
                              ivaPct: Number(e.target.value) as TasaIvaCompra,
                            })
                          }
                          required
                          className="h-9 px-1 text-sm"
                        >
                          {TASAS_IVA_COMPRA.map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.value === 0 ? "0%" : `${t.value}%`}
                            </option>
                          ))}
                        </Select>
                      </div>

                      <div className="space-y-0.5">
                        <label className="block text-[11px] font-medium text-sumi-700 sm:sr-only">
                          Total con IVA
                        </label>
                        <Input
                          type="number"
                          step="0.01"
                          min="0.01"
                          placeholder="Total ₡"
                          value={linea.totalConIva}
                          onChange={(e) =>
                            actualizarLinea(linea.key, { totalConIva: e.target.value })
                          }
                          required
                          className="h-9 px-2 text-sm"
                        />
                      </div>

                      <div className="flex h-9 items-center justify-end">
                        {lineas.length > 1 ? (
                          <Button
                            type="button"
                            variant="ghost"
                            className="h-9 w-8 shrink-0 px-0 text-sm text-sumi-700"
                            onClick={() => quitarLinea(linea.key)}
                            aria-label={`Quitar insumo ${index + 1}`}
                          >
                            ×
                          </Button>
                        ) : (
                          <span className="inline-block w-8" />
                        )}
                      </div>
                    </div>
                    {desgloseLinea ? (
                      <p className="mt-1 text-[11px] text-sumi-600 tabular-nums">
                        Sin IVA: {formatColon(desgloseLinea.subtotal)}
                        {linea.ivaPct > 0
                          ? ` · IVA ${linea.ivaPct}%: ${formatColon(desgloseLinea.totalImpuesto)}`
                          : " · exento"}
                        {!match && linea.insumoNombre.trim()
                          ? " · insumo nuevo al catálogo"
                          : ""}
                      </p>
                    ) : !match && linea.insumoNombre.trim() ? (
                      <p className="mt-1 text-[11px] text-sumi-600">
                        Insumo nuevo · se agregará al catálogo
                      </p>
                    ) : null}
                  </div>
                );
              })}

              <Button type="button" variant="secondary" onClick={agregarLinea}>
                + Agregar otro insumo
              </Button>
            </div>
          ) : (
            <>
              <FieldCounter
                label="Concepto"
                value={concepto}
                max={LIMITES.compraConcepto}
              >
                <Input
                  placeholder="Ej. Alquiler local marzo"
                  value={concepto}
                  onChange={(e) =>
                    setConcepto(e.target.value.slice(0, LIMITES.compraConcepto))
                  }
                  required
                  maxLength={LIMITES.compraConcepto}
                />
              </FieldCounter>
              <div className="space-y-1">
                <label className="block text-sm font-medium text-sumi-800">
                  Total de la compra (con IVA)
                </label>
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder="Monto total ₡ como en la factura"
                  value={totalManual}
                  onChange={(e) => setTotalManual(e.target.value)}
                  required
                />
                <p className="text-xs text-sumi-600">
                  Escribí el total de la factura; el subtotal sin IVA se calcula solo.
                </p>
              </div>
            </>
          )}

          <div className="rounded-md border border-washi-200 bg-washi-50/60 px-3 py-2 text-sm text-sumi-800">
            <div className="flex justify-between gap-2">
              <span>Subtotal (sin IVA)</span>
              <span className="tabular-nums">{formatColon(montosPreview.subtotal)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Impuesto ({montosPreview.ivaLabel})</span>
              <span className="tabular-nums">{formatColon(montosPreview.totalImpuesto)}</span>
            </div>
            <div className="mt-1 flex justify-between gap-2 border-t border-washi-200 pt-1 font-medium">
              <span>Total</span>
              <span className="tabular-nums">{formatColon(montosPreview.total)}</span>
            </div>
          </div>

          <label className="flex items-start gap-2 text-sm font-medium text-sumi-900">
            <input
              type="checkbox"
              checked={pagadoDesdeCaja}
              onChange={(e) => setPagadoDesdeCaja(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-vermillion"
            />
            <span>
              Pagado con dinero de la caja
              <span className="mt-0.5 block text-xs font-normal text-sumi-600">
                Se resta del efectivo esperado en el cierre de turno para no descuadrar.
              </span>
            </span>
          </label>

          <Button type="submit" disabled={pending || !puedeGuardar}>
            Guardar factura
          </Button>
        </form>
      </IsanamiSection>

      <IsanamiSection
        title="Registrar merma"
        subtitle="Baja de stock por perdida o vencimiento"
        collapsible
        defaultOpen={false}
        bodyClassName="p-4"
      >
        <form onSubmit={onMerma} className="space-y-3">
          <div className="space-y-1">
            <label className="block text-sm font-medium text-sumi-800">Insumo</label>
            <Select
              value={insumoMermaId}
              onChange={(e) => setInsumoMermaId(e.target.value)}
              required
            >
              <option value="" disabled>
                Selecciona un insumo
              </option>
              {insumos.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.nombre}
                </option>
              ))}
            </Select>
          </div>
          <Input
            type="number"
            step="0.001"
            min="0.001"
            placeholder="Cantidad a dar de baja"
            value={cantidadMerma}
            onChange={(e) => setCantidadMerma(e.target.value)}
            required
          />
          <Textarea
            placeholder="Motivo de la merma (ej. vencido, roto)"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            required
            rows={2}
          />
          <Button type="submit" disabled={pending || !insumoMermaId}>
            Guardar merma
          </Button>
        </form>
      </IsanamiSection>
    </div>
  );
}
