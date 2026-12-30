"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { clsx } from "clsx";
import { formatColon } from "@/lib/utils";
import type { VentasMixtoResumen, VentasPagoMetodo } from "@/lib/ventas/cargar-resumen";

const METODO_LABEL: Record<string, string> = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  sinpe: "SINPE",
  mixto: "Mixto",
};

function textoPartes(partes: VentasMixtoResumen["comprobantes"][number]["partes"]) {
  return partes
    .map((p) => `${METODO_LABEL[p.metodo] ?? p.metodo} ${formatColon(p.monto)}`)
    .join(" · ");
}

function ListaMixtos({ mixtos }: { mixtos: VentasMixtoResumen }) {
  const totales = [
    { metodo: "efectivo", monto: mixtos.efectivo },
    { metodo: "tarjeta", monto: mixtos.tarjeta },
    { metodo: "sinpe", monto: mixtos.sinpe },
  ].filter((t) => t.monto > 0);

  return (
    <div className="px-4 py-3">
      <p className="text-sm font-medium text-sumi-900">Cómo se conforman los cobros mixtos</p>
      {totales.length > 0 ? (
        <p className="mt-1 text-sm tabular-nums text-sumi-800">
          {totales.map((t) => `${METODO_LABEL[t.metodo]} ${formatColon(t.monto)}`).join(" · ")}
        </p>
      ) : null}
      <ul className="mt-2 space-y-1.5">
        {mixtos.comprobantes.map((c) => (
          <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
            <Link
              href={`/ventas/${c.id}`}
              className="font-medium text-sumi-900 underline-offset-2 hover:underline"
            >
              {c.numero}
            </Link>
            <span className="tabular-nums text-sumi-800">
              {c.sinDesglose ? "Sin desglose registrado" : textoPartes(c.partes)}
              <span className="ml-2 font-medium text-sumi-900">{formatColon(c.total)}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MediosPagoTabla({
  pagosMetodo,
  mixtos,
}: {
  pagosMetodo: VentasPagoMetodo[];
  mixtos: VentasMixtoResumen;
}) {
  const [mixtoAbierto, setMixtoAbierto] = useState(true);
  const hayLista = !mixtos.error && mixtos.comprobantes.length > 0;
  const hayFilaMixto = pagosMetodo.some((p) => p.metodo === "mixto");

  function alternarMixto() {
    setMixtoAbierto((v) => !v);
  }

  return (
    <>
      <table className="isanami-table w-full text-sm">
        <thead>
          <tr>
            <th className="px-4 py-2 text-left">Método</th>
            <th className="px-4 py-2 text-right">Transacciones</th>
            <th className="px-4 py-2 text-right">Total</th>
          </tr>
        </thead>
        <tbody>
          {pagosMetodo.map((p) => {
            const esMixto = p.metodo === "mixto" && hayLista;
            return (
              <Fragment key={p.metodo}>
                <tr className={esMixto ? "hover:bg-washi-100/70" : undefined}>
                  <td className="px-4 py-2 font-medium">
                    {esMixto ? (
                      <button
                        type="button"
                        onClick={alternarMixto}
                        aria-expanded={mixtoAbierto}
                        aria-controls="desglose-cobros-mixtos"
                        className="inline-flex cursor-pointer items-center gap-1.5 text-left font-medium text-sumi-900"
                      >
                        Mixto
                        <ChevronDown
                          size={16}
                          className={clsx(
                            "shrink-0 text-sumi-700 transition-transform",
                            mixtoAbierto && "rotate-180"
                          )}
                        />
                      </button>
                    ) : (
                      METODO_LABEL[p.metodo] ?? p.metodo
                    )}
                  </td>
                  <td
                    className={clsx("px-4 py-2 text-right tabular-nums", esMixto && "cursor-pointer")}
                    onClick={esMixto ? alternarMixto : undefined}
                  >
                    {p.transacciones}
                  </td>
                  <td
                    className={clsx("px-4 py-2 text-right tabular-nums", esMixto && "cursor-pointer")}
                    onClick={esMixto ? alternarMixto : undefined}
                  >
                    {formatColon(p.total)}
                  </td>
                </tr>
                {esMixto && mixtoAbierto ? (
                  <tr>
                    <td id="desglose-cobros-mixtos" colSpan={3} className="bg-washi-50/80 p-0">
                      <ListaMixtos mixtos={mixtos} />
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {hayLista && !hayFilaMixto ? (
        <div className="border-t border-washi-200">
          <button
            type="button"
            onClick={alternarMixto}
            aria-expanded={mixtoAbierto}
            aria-controls="desglose-cobros-mixtos"
            className="flex w-full items-center justify-between px-4 py-2 text-left text-sm font-medium text-sumi-900 hover:bg-washi-100/70"
          >
            <span className="inline-flex items-center gap-1.5">
              Mixto
              <ChevronDown
                size={16}
                className={clsx(
                  "shrink-0 text-sumi-700 transition-transform",
                  mixtoAbierto && "rotate-180"
                )}
              />
            </span>
            <span className="tabular-nums">{mixtos.comprobantes.length}</span>
          </button>
          {mixtoAbierto ? (
            <div id="desglose-cobros-mixtos" className="bg-washi-50/80">
              <ListaMixtos mixtos={mixtos} />
            </div>
          ) : null}
        </div>
      ) : null}
      {mixtos.error ? (
        <p className="border-t border-washi-200 px-4 py-3 text-sm text-sumi-700">
          No se pudo cargar el desglose de los cobros mixtos: {mixtos.error}
        </p>
      ) : null}
    </>
  );
}
