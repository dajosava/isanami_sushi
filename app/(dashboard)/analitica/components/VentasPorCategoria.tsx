"use client";

import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatColon } from "@/lib/utils";
import type { CategoriaVenta } from "../lib/types";
import { COLORES_TIERRA, COLOR_GRID } from "../lib/colores-grafico";

function TooltipCategoria({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload: CategoriaVenta & { pct: number } }[];
}) {
  if (!active || !payload?.[0]) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-md border border-gold/30 bg-washi px-3 py-2 text-xs text-ink shadow-md">
      <p className="font-medium">{row.categoria}</p>
      <p className="mt-0.5 tabular-nums">{formatColon(row.ingresos)}</p>
      <p className="tabular-nums text-sumi-700">
        {row.pct.toFixed(1)}% del total
        {row.cantidad > 0 ? ` · ${row.cantidad} uds.` : ""}
      </p>
    </div>
  );
}

export function VentasPorCategoria({
  datos,
  cargando,
}: {
  datos: CategoriaVenta[];
  cargando?: boolean;
}) {
  const filas = [...datos]
    .map((d) => ({
      ...d,
      categoria: d.categoria?.trim() || "Sin categoría",
      ingresos: Number(d.ingresos ?? 0),
      cantidad: Number(d.cantidad ?? 0),
    }))
    .sort((a, b) => b.ingresos - a.ingresos);

  const total = filas.reduce((acc, f) => acc + f.ingresos, 0);
  const chartData = filas.map((f) => ({
    ...f,
    pct: total > 0 ? (f.ingresos / total) * 100 : 0,
  }));

  const altoGrafico = Math.max(240, chartData.length * 22 + 28);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Ventas por categoria</CardTitle>
      </CardHeader>
      <CardContent className="h-72 overflow-y-auto pt-2">
        {cargando && datos.length === 0 ? (
          <div className="h-full animate-pulse rounded-md bg-washi-200/60" />
        ) : datos.length === 0 ? (
          <p className="text-sm text-sumi-700">Sin ventas por categoria.</p>
        ) : (
          <div style={{ height: altoGrafico }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 2, right: 12, left: 0, bottom: 2 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={COLOR_GRID} horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fontSize: 10 }}
                  tickFormatter={(v) =>
                    Number(v) >= 1000 ? `${Math.round(Number(v) / 1000)}k` : String(v)
                  }
                />
                <YAxis
                  type="category"
                  dataKey="categoria"
                  width={132}
                  tick={{ fontSize: 10 }}
                  interval={0}
                />
                <Tooltip
                  cursor={{ fill: "rgba(181, 106, 61, 0.08)" }}
                  content={<TooltipCategoria />}
                />
                <Bar dataKey="ingresos" radius={[0, 4, 4, 0]} maxBarSize={16}>
                  {chartData.map((_, i) => (
                    <Cell key={i} fill={COLORES_TIERRA[i % COLORES_TIERRA.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
