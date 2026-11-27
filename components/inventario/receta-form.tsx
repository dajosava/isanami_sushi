"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { guardarRecetaLineas } from "@/actions/admin.actions";
import { gramosDesdeUnidades } from "@/lib/inventario/peso-promedio";

interface Option {
  id: string;
  nombre: string;
}

export type UnidadOpcion = Option & {
  abreviatura: string;
};

export type InsumoOpcion = Option & {
  peso_promedio_g: number | null;
};

export type RecetaLineaExistente = {
  insumoId: string;
  cantidad: number;
  unidadId: string;
};

export type ProductoConReceta = Option & {
  recetas: RecetaLineaExistente[];
};

type LineaReceta = {
  key: string;
  insumoId: string;
  cantidad: string;
  unidadId: string;
};

function claveLinea() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function nuevaLinea(unidades: UnidadOpcion[]): LineaReceta {
  return {
    key: claveLinea(),
    insumoId: "",
    cantidad: "",
    unidadId: unidades[0]?.id ?? "",
  };
}

function lineasDesdeReceta(
  recetas: RecetaLineaExistente[],
  unidades: UnidadOpcion[]
): LineaReceta[] {
  if (!recetas.length) return [nuevaLinea(unidades)];
  return recetas.map((r) => ({
    key: claveLinea(),
    insumoId: r.insumoId,
    cantidad: String(r.cantidad),
    unidadId: r.unidadId || unidades[0]?.id || "",
  }));
}

function hintConversion(
  linea: LineaReceta,
  insumos: InsumoOpcion[],
  unidades: UnidadOpcion[]
): string | null {
  const insumo = insumos.find((i) => i.id === linea.insumoId);
  const unidad = unidades.find((u) => u.id === linea.unidadId);
  if (!insumo?.peso_promedio_g || (unidad?.abreviatura ?? "").toLowerCase() !== "u") {
    return null;
  }
  const cant = Number(linea.cantidad);
  if (!(cant > 0)) {
    return `Usa unidades (u). 1 u = ${insumo.peso_promedio_g} g de stock.`;
  }
  const g = gramosDesdeUnidades(cant, insumo.peso_promedio_g);
  if (g === null) return null;
  return `${cant} u × ${insumo.peso_promedio_g} g = ${Number(g.toFixed(3))} g por plato`;
}

export function RecetaForm({
  productos,
  insumos,
  unidades,
  productoInicialId,
}: {
  productos: ProductoConReceta[];
  insumos: InsumoOpcion[];
  unidades: UnidadOpcion[];
  productoInicialId?: string | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  const unidadU = unidades.find((u) => u.abreviatura.toLowerCase() === "u");

  const inicial = productoInicialId
    ? productos.find((p) => p.id === productoInicialId)
    : null;

  const [productoId, setProductoId] = useState(inicial?.id ?? "");
  const [lineas, setLineas] = useState<LineaReceta[]>(() =>
    inicial ? lineasDesdeReceta(inicial.recetas, unidades) : [nuevaLinea(unidades)]
  );

  const productoActual = productos.find((p) => p.id === productoId) ?? null;
  const editandoExistente = (productoActual?.recetas.length ?? 0) > 0;

  function seleccionarProducto(id: string) {
    setProductoId(id);
    const producto = productos.find((p) => p.id === id);
    setLineas(lineasDesdeReceta(producto?.recetas ?? [], unidades));
  }

  function actualizarLinea(key: string, patch: Partial<LineaReceta>) {
    setLineas((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        if (patch.insumoId) {
          const insumo = insumos.find((i) => i.id === patch.insumoId);
          if (insumo?.peso_promedio_g && unidadU) {
            next.unidadId = unidadU.id;
          }
        }
        return next;
      })
    );
  }

  function agregarLinea() {
    setLineas((prev) => [...prev, nuevaLinea(unidades)]);
  }

  function quitarLinea(key: string) {
    setLineas((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.key !== key)));
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!productoId) {
      toast("Selecciona un producto del menú", "peligro");
      return;
    }

    const preparadas = lineas
      .map((l) => ({
        insumo_id: l.insumoId,
        cantidad_requerida: Number(l.cantidad),
        unidad_medida_id: l.unidadId,
      }))
      .filter((l) => l.insumo_id);

    if (preparadas.length === 0) {
      toast("Agrega al menos un ingrediente", "peligro");
      return;
    }

    for (const l of preparadas) {
      if (!(l.cantidad_requerida > 0) || !l.unidad_medida_id) {
        toast("Completa cantidad y unidad en cada línea", "peligro");
        return;
      }
    }

    startTransition(async () => {
      const result = await guardarRecetaLineas({
        producto_id: productoId,
        lineas: preparadas,
      });
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast(
        editandoExistente
          ? `Receta actualizada (${result.guardadas} ingrediente(s))`
          : `${result.guardadas} ingrediente(s) guardados`,
        "exito"
      );
      router.refresh();
    });
  }

  return (
    <Card className="mb-6" id="armar-receta">
      <CardHeader>
        <CardTitle>
          {editandoExistente ? "Editar receta" : "Armar receta (varios ingredientes)"}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="max-w-md space-y-1">
            <label className="block text-sm font-medium text-sumi-800">Producto del menú</label>
            <Select
              value={productoId}
              onChange={(e) => seleccionarProducto(e.target.value)}
              required
              aria-label="Producto del menú"
            >
              <option value="" disabled>
                Selecciona un producto
              </option>
              {productos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                  {p.recetas.length > 0 ? " (con receta)" : ""}
                </option>
              ))}
            </Select>
            {editandoExistente ? (
              <p className="text-xs text-sumi-600">
                Este plato ya tiene receta: los ingredientes se cargaron abajo. Puedes
                modificar cantidades, cambiar insumos, agregar o quitar líneas y guardar.
              </p>
            ) : null}
          </div>

          <div className="space-y-3">
            <p className="text-sm font-medium text-sumi-800">Ingredientes</p>
            {lineas.map((linea, idx) => {
              const hint = hintConversion(linea, insumos, unidades);
              return (
                <div
                  key={linea.key}
                  className="space-y-2 rounded-md border border-washi-200 bg-washi-50/40 p-3"
                >
                  <div className="grid gap-2 sm:grid-cols-[1fr_7rem_9rem_auto]">
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-sumi-700">
                        Insumo {idx + 1}
                      </label>
                      <Select
                        value={linea.insumoId}
                        onChange={(e) =>
                          actualizarLinea(linea.key, { insumoId: e.target.value })
                        }
                        required={idx === 0}
                        aria-label={`Insumo ${idx + 1}`}
                      >
                        <option value="" disabled>
                          Selecciona un insumo
                        </option>
                        {insumos.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.nombre}
                            {i.peso_promedio_g ? ` (${i.peso_promedio_g} g/u)` : ""}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-sumi-700">Cantidad</label>
                      <Input
                        type="number"
                        step="0.001"
                        min="0.001"
                        placeholder="Ej. 10"
                        value={linea.cantidad}
                        onChange={(e) =>
                          actualizarLinea(linea.key, { cantidad: e.target.value })
                        }
                        required
                        aria-label={`Cantidad ${idx + 1}`}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-sumi-700">Unidad</label>
                      <Select
                        value={linea.unidadId}
                        onChange={(e) =>
                          actualizarLinea(linea.key, { unidadId: e.target.value })
                        }
                        required
                        aria-label={`Unidad ${idx + 1}`}
                      >
                        <option value="" disabled>
                          Unidad
                        </option>
                        {unidades.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.nombre} ({u.abreviatura})
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-md text-umeboshi-500 transition hover:bg-umeboshi-500/10 disabled:opacity-40"
                        onClick={() => quitarLinea(linea.key)}
                        disabled={lineas.length <= 1 || pending}
                        aria-label={`Quitar ingrediente ${idx + 1}`}
                        title="Quitar línea"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                  {hint ? <p className="text-xs text-sumi-600">{hint}</p> : null}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={agregarLinea}
              disabled={pending || insumos.length === 0}
            >
              <Plus size={16} className="mr-1.5" />
              Agregar ingrediente
            </Button>
            <Button type="submit" disabled={pending || !productoId || insumos.length === 0}>
              {editandoExistente ? "Guardar cambios" : "Guardar receta"}
            </Button>
          </div>

          {insumos.length === 0 ? (
            <p className="text-sm text-sumi-700">
              Aún no hay insumos. Créalos en Inventario → Insumos o al registrar una compra.
            </p>
          ) : (
            <p className="text-xs text-sumi-600">
              Si el insumo tiene peso promedio (g/u), usa unidad &quot;unidad (u)&quot;: el sistema
              descuenta gramos al cobrar. Al guardar se reemplaza toda la receta del plato.
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
