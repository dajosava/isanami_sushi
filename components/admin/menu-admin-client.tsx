"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search, Trash2, X } from "lucide-react";
import { EditIconButton } from "@/components/ui/edit-icon-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { FieldCounter } from "@/components/ui/field-counter";
import { useToast } from "@/components/ui/toast";
import {
  crearCategoria,
  eliminarCategoria,
  eliminarProducto,
  guardarProducto,
} from "@/actions/admin.actions";
import { formatColon } from "@/lib/utils";
import { LIMITES } from "@/lib/limites-campos";
import { clsx } from "clsx";

interface Categoria {
  id: string;
  nombre: string;
}

interface ProductoRow {
  id: string;
  nombre: string;
  precio_venta: number;
  activo: boolean;
  tipo: string;
  categoria_id: string | null;
  categorias_menu: { nombre: string } | null;
}

type TipoProducto = "plato" | "bebida" | "combo";

function ToggleActivo({
  activo,
  disabled,
  onChange,
  label,
}: {
  activo: boolean;
  disabled?: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={activo}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={clsx(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-40",
        activo ? "bg-wasabi-500" : "bg-sumi-700/35"
      )}
    >
      <span
        className={clsx(
          "inline-block h-5 w-5 rounded-full bg-white shadow transition",
          activo ? "translate-x-5" : "translate-x-0.5"
        )}
      />
    </button>
  );
}

function Modal({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center">
      <button
        type="button"
        className="absolute inset-0 bg-black/55"
        aria-label="Cerrar"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="menu-modal-title"
        className="isanami-surface relative z-10 w-full max-w-lg overflow-hidden rounded-xl border border-gold/30 bg-washi shadow-xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-gold/20 bg-sumi-2 px-4 py-3">
          <h2 id="menu-modal-title" className="font-display text-lg text-washi">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-washi/80 hover:bg-white/10 hover:text-white"
            aria-label="Cerrar"
          >
            <X size={16} />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export function MenuAdminClient({
  productos,
  categorias,
}: {
  productos: ProductoRow[];
  categorias: Categoria[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  const [busqueda, setBusqueda] = useState("");
  const [filtroCat, setFiltroCat] = useState<string>("todas");

  const [modalNuevo, setModalNuevo] = useState(false);
  const [modalCat, setModalCat] = useState(false);
  const [editando, setEditando] = useState<ProductoRow | null>(null);

  const [nombre, setNombre] = useState("");
  const [precio, setPrecio] = useState("");
  const [categoriaId, setCategoriaId] = useState(categorias[0]?.id ?? "");
  const [tipo, setTipo] = useState<TipoProducto>("plato");
  const [nuevaCat, setNuevaCat] = useState("");

  const [editNombre, setEditNombre] = useState("");
  const [editPrecio, setEditPrecio] = useState("");
  const [editCategoriaId, setEditCategoriaId] = useState("");
  const [editTipo, setEditTipo] = useState<TipoProducto>("plato");

  const productosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return productos.filter((p) => {
      if (filtroCat === "sin" && p.categoria_id) return false;
      if (filtroCat !== "todas" && filtroCat !== "sin" && p.categoria_id !== filtroCat) {
        return false;
      }
      if (!q) return true;
      return p.nombre.toLowerCase().includes(q);
    });
  }, [productos, busqueda, filtroCat]);

  const grupos = useMemo(() => {
    const cats =
      filtroCat === "todas"
        ? categorias
        : filtroCat === "sin"
          ? []
          : categorias.filter((c) => c.id === filtroCat);

    const lista = cats.map((c) => ({
      id: c.id,
      nombre: c.nombre,
      items: productosFiltrados.filter((p) => p.categoria_id === c.id),
      puedeEliminar: true,
    }));

    const sin = productosFiltrados.filter((p) => !p.categoria_id);
    if ((filtroCat === "todas" || filtroCat === "sin") && sin.length > 0) {
      lista.push({
        id: "sin-categoria",
        nombre: "Sin categoría",
        items: sin,
        puedeEliminar: false,
      });
    }
    if (!busqueda.trim()) return lista;
    return lista.filter((g) => g.items.length > 0);
  }, [categorias, productosFiltrados, filtroCat, busqueda]);

  function abrirNuevo() {
    setNombre("");
    setPrecio("");
    setCategoriaId(
      filtroCat !== "todas" && filtroCat !== "sin" ? filtroCat : categorias[0]?.id ?? ""
    );
    setTipo("plato");
    setModalNuevo(true);
  }

  function abrirEditar(p: ProductoRow) {
    setEditando(p);
    setEditNombre(p.nombre);
    setEditPrecio(String(p.precio_venta));
    setEditCategoriaId(p.categoria_id ?? "");
    setEditTipo((p.tipo as TipoProducto) || "plato");
  }

  function onCreateProducto(e: React.FormEvent) {
    e.preventDefault();
    const precioNum = Number(precio);
    if (!Number.isFinite(precioNum) || precioNum < 0 || precioNum > LIMITES.precioMax) {
      toast("Precio inválido", "peligro");
      return;
    }
    startTransition(async () => {
      const result = await guardarProducto({
        nombre: nombre.trim(),
        precio_venta: precioNum,
        categoria_id: categoriaId || null,
        tipo,
        activo: true,
      });
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast("Producto guardado", "exito");
      setModalNuevo(false);
      router.refresh();
    });
  }

  function onSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;
    if (!editNombre.trim()) {
      toast("El nombre es obligatorio", "peligro");
      return;
    }
    const precioNum = Number(editPrecio);
    if (!Number.isFinite(precioNum) || precioNum < 0 || precioNum > LIMITES.precioMax) {
      toast("Precio inválido", "peligro");
      return;
    }

    startTransition(async () => {
      const result = await guardarProducto({
        id: editando.id,
        nombre: editNombre.trim(),
        precio_venta: precioNum,
        categoria_id: editCategoriaId || null,
        tipo: editTipo,
        activo: editando.activo,
      });
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast("Producto actualizado", "exito");
      setEditando(null);
      router.refresh();
    });
  }

  function onToggleActivo(p: ProductoRow) {
    startTransition(async () => {
      const result = await guardarProducto({
        id: p.id,
        nombre: p.nombre,
        precio_venta: Number(p.precio_venta),
        categoria_id: p.categoria_id,
        tipo: (p.tipo as TipoProducto) || "plato",
        activo: !p.activo,
      });
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast(p.activo ? "Producto desactivado" : "Producto activado", "exito");
      router.refresh();
    });
  }

  function onCreateCategoria(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const result = await crearCategoria(nuevaCat);
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast("Categoría creada", "exito");
      setNuevaCat("");
      setModalCat(false);
      router.refresh();
    });
  }

  function onDeleteCategoria(categoriaId: string, nombreCat: string) {
    const ok = window.confirm(`¿Eliminar la categoría "${nombreCat}"?`);
    if (!ok) return;
    startTransition(async () => {
      const result = await eliminarCategoria(categoriaId);
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast("Categoría eliminada", "exito");
      if (filtroCat === categoriaId) setFiltroCat("todas");
      router.refresh();
    });
  }

  function onDelete(p: ProductoRow) {
    const ok = window.confirm(`¿Eliminar "${p.nombre}"? Esta acción no se puede deshacer.`);
    if (!ok) return;
    startTransition(async () => {
      const result = await eliminarProducto(p.id);
      if (!result.ok) {
        toast(result.error, "peligro");
        return;
      }
      toast("Producto eliminado", "exito");
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <div className="isanami-sticky-filtros isanami-panel overflow-hidden shadow-lg">
        <div className="isanami-panel-body space-y-3 p-3 sm:p-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[12rem] flex-1">
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/45"
                aria-hidden
              />
              <Input
                type="search"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar producto..."
                aria-label="Buscar producto"
                className="!pl-10"
              />
            </div>
            <Button type="button" onClick={abrirNuevo} className="gap-1.5">
              <Plus size={16} aria-hidden />
              Nuevo producto
            </Button>
            <Button type="button" variant="secondary" onClick={() => setModalCat(true)}>
              Nueva categoría
            </Button>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setFiltroCat("todas")}
              className={clsx(
                "h-8 shrink-0 rounded-full border px-3 text-xs font-medium transition",
                filtroCat === "todas"
                  ? "border-vermillion bg-vermillion text-washi"
                  : "border-gold/30 bg-washi text-sumi-800 hover:border-gold/55"
              )}
            >
              Todas
            </button>
            {categorias.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setFiltroCat(c.id)}
                className={clsx(
                  "h-8 shrink-0 rounded-full border px-3 text-xs font-medium transition",
                  filtroCat === c.id
                    ? "border-vermillion bg-vermillion text-washi"
                    : "border-gold/30 bg-washi text-sumi-800 hover:border-gold/55"
                )}
              >
                {c.nombre}
              </button>
            ))}
            {productos.some((p) => !p.categoria_id) ? (
              <button
                type="button"
                onClick={() => setFiltroCat("sin")}
                className={clsx(
                  "h-8 shrink-0 rounded-full border px-3 text-xs font-medium transition",
                  filtroCat === "sin"
                    ? "border-vermillion bg-vermillion text-washi"
                    : "border-gold/30 bg-washi text-sumi-800 hover:border-gold/55"
                )}
              >
                Sin categoría
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {grupos.length === 0 ? (
        <p className="rounded-lg border border-gold/20 bg-washi/10 px-4 py-6 text-center text-sm text-washi/80">
          No hay productos que coincidan con la búsqueda.
        </p>
      ) : (
        grupos.map((g) => (
          <section key={g.id} className="isanami-panel overflow-hidden">
            <div className="isanami-panel-header flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-semibold text-washi-50">{g.nombre}</h2>
                <p className="text-xs text-washi-50/80">
                  {g.items.length} producto{g.items.length === 1 ? "" : "s"}
                  {g.items.filter((p) => !p.activo).length > 0
                    ? ` · ${g.items.filter((p) => !p.activo).length} inactivo${
                        g.items.filter((p) => !p.activo).length === 1 ? "" : "s"
                      }`
                    : ""}
                </p>
              </div>
              {g.puedeEliminar ? (
                <button
                  type="button"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-washi-50 transition hover:bg-white/10 disabled:opacity-40"
                  disabled={pending}
                  onClick={() => onDeleteCategoria(g.id, g.nombre)}
                  aria-label={`Eliminar categoría ${g.nombre}`}
                  title="Eliminar categoría"
                >
                  <Trash2 size={15} />
                </button>
              ) : null}
            </div>
            <div className="isanami-panel-body overflow-x-auto">
              {g.items.length === 0 ? (
                <p className="px-4 py-4 text-sm text-sumi-600">No hay productos en esta categoría.</p>
              ) : (
                <ul className="divide-y divide-washi-200">
                  {g.items.map((p) => (
                    <li
                      key={p.id}
                      className={clsx(
                        "flex flex-wrap items-center gap-3 px-4 py-3",
                        !p.activo && "bg-washi-dim/40 opacity-80"
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-sumi-900">{p.nombre}</p>
                        <p className="text-xs capitalize text-sumi-600">{p.tipo}</p>
                      </div>
                      <p className="w-24 shrink-0 text-right text-sm font-medium tabular-nums text-sumi-900">
                        {formatColon(Number(p.precio_venta))}
                      </p>
                      <div className="flex items-center gap-2">
                        <ToggleActivo
                          activo={p.activo}
                          disabled={pending}
                          onChange={() => onToggleActivo(p)}
                          label={p.activo ? `Desactivar ${p.nombre}` : `Activar ${p.nombre}`}
                        />
                        <span className="hidden w-16 text-xs text-sumi-600 sm:inline">
                          {p.activo ? "Activo" : "Inactivo"}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <EditIconButton
                          disabled={pending}
                          onClick={() => abrirEditar(p)}
                          label={`Editar ${p.nombre}`}
                        />
                        <button
                          type="button"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-umeboshi-500 transition hover:bg-umeboshi-500/10 disabled:opacity-40"
                          disabled={pending}
                          onClick={() => onDelete(p)}
                          aria-label={`Eliminar ${p.nombre}`}
                          title="Eliminar producto"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        ))
      )}

      <Modal open={modalNuevo} title="Nuevo producto" onClose={() => setModalNuevo(false)}>
        <form onSubmit={onCreateProducto} className="space-y-3">
          <FieldCounter label="Nombre" value={nombre} max={LIMITES.productoNombre}>
            <Input
              placeholder="Ej. Philadelphia roll"
              value={nombre}
              onChange={(e) => setNombre(e.target.value.slice(0, LIMITES.productoNombre))}
              required
              maxLength={LIMITES.productoNombre}
              minLength={2}
            />
          </FieldCounter>
          <div className="space-y-1">
            <span className="text-sm font-medium text-sumi-800">Precio (₡)</span>
            <Input
              type="number"
              inputMode="decimal"
              placeholder="Ej. 4500"
              value={precio}
              onChange={(e) => setPrecio(e.target.value)}
              required
              min={0}
              max={LIMITES.precioMax}
              step="0.01"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <span className="text-sm font-medium text-sumi-800">Categoría</span>
              <Select value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)}>
                <option value="">Sin categoría</option>
                {categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <span className="text-sm font-medium text-sumi-800">Tipo</span>
              <Select value={tipo} onChange={(e) => setTipo(e.target.value as TipoProducto)}>
                <option value="plato">Plato</option>
                <option value="bebida">Bebida</option>
                <option value="combo">Combo</option>
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setModalNuevo(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              Guardar
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={modalCat} title="Nueva categoría" onClose={() => setModalCat(false)}>
        <form onSubmit={onCreateCategoria} className="space-y-3">
          <FieldCounter label="Nombre" value={nuevaCat} max={LIMITES.categoriaNombre}>
            <Input
              placeholder="Ej. Rollos clásicos"
              value={nuevaCat}
              onChange={(e) => setNuevaCat(e.target.value.slice(0, LIMITES.categoriaNombre))}
              required
              maxLength={LIMITES.categoriaNombre}
              minLength={2}
            />
          </FieldCounter>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setModalCat(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              Agregar
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(editando)}
        title={editando ? `Editar · ${editando.nombre}` : "Editar producto"}
        onClose={() => setEditando(null)}
      >
        <form onSubmit={onSaveEdit} className="space-y-3">
          <FieldCounter label="Nombre" value={editNombre} max={LIMITES.productoNombre}>
            <Input
              value={editNombre}
              onChange={(e) => setEditNombre(e.target.value.slice(0, LIMITES.productoNombre))}
              required
              maxLength={LIMITES.productoNombre}
            />
          </FieldCounter>
          <div className="space-y-1">
            <span className="text-sm font-medium text-sumi-800">Precio (₡)</span>
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              max={LIMITES.precioMax}
              step="0.01"
              value={editPrecio}
              onChange={(e) => setEditPrecio(e.target.value)}
              required
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <span className="text-sm font-medium text-sumi-800">Categoría</span>
              <Select
                value={editCategoriaId}
                onChange={(e) => setEditCategoriaId(e.target.value)}
              >
                <option value="">Sin categoría</option>
                {categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <span className="text-sm font-medium text-sumi-800">Tipo</span>
              <Select
                value={editTipo}
                onChange={(e) => setEditTipo(e.target.value as TipoProducto)}
              >
                <option value="plato">Plato</option>
                <option value="bebida">Bebida</option>
                <option value="combo">Combo</option>
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setEditando(null)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              Guardar
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
