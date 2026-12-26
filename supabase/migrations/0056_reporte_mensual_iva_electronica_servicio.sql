-- ============================================================================
-- 0056: Reporte mensual del contador
--   IVA cobrado = solo factura electrónica (checkbox al cobrar)
--   Servicio 10% = suma de total_servicio de comprobantes cobrados
-- ============================================================================

create or replace function reporte_contador_mensual(p_anio int, p_mes int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_desde date;
  v_hasta date;
  v_ventas record;
  v_compras record;
  v_iva_pagado numeric(12,2);
  v_diferencia numeric(12,2);
begin
  perform assert_contador_reportes_access();

  if p_mes < 1 or p_mes > 12 then
    raise exception 'Mes inválido (1-12)';
  end if;
  if p_anio < 2000 or p_anio > 2100 then
    raise exception 'Año inválido';
  end if;

  v_desde := make_date(p_anio, p_mes, 1);
  v_hasta := (v_desde + interval '1 month' - interval '1 day')::date;

  select
    coalesce(sum(f.total_comprobante), 0)::numeric(12,2) as total_vendido,
    coalesce(sum(f.total_servicio), 0)::numeric(12,2) as servicio_10,
    coalesce(
      sum(f.total_impuesto) filter (
        where coalesce(f.factura_electronica, false) = true
          and f.total_impuesto > 0
      ),
      0
    )::numeric(12,2) as iva_cobrado,
    count(*) filter (where f.estado = 'cobrada')::int as num_facturas,
    count(*) filter (
      where f.estado = 'cobrada'
        and coalesce(f.factura_electronica, false) = true
        and f.total_impuesto > 0
    )::int as num_facturas_iva
  into v_ventas
  from facturas f
  where f.estado = 'cobrada'
    and analytics_fecha_cr(f.fecha_emision) between v_desde and v_hasta;

  select
    coalesce(sum(c.total), 0)::numeric(12,2) as total_comprado,
    coalesce(sum(c.total_impuesto) filter (where c.impuesto_iva_pct = 13), 0)::numeric(12,2) as iva_compras_13,
    coalesce(sum(c.total_impuesto) filter (where c.impuesto_iva_pct = 1), 0)::numeric(12,2) as iva_compras_1,
    count(*)::int as num_compras,
    count(*) filter (
      where c.total > 0 and c.total_impuesto = 0 and c.impuesto_iva_pct = 0
    )::int as compras_sin_iva_desglose
  into v_compras
  from compras c
  where analytics_fecha_cr(c.fecha) between v_desde and v_hasta;

  v_iva_pagado := v_compras.iva_compras_13 + v_compras.iva_compras_1;
  v_diferencia := v_ventas.iva_cobrado - v_iva_pagado;

  return jsonb_build_object(
    'periodo', jsonb_build_object(
      'anio', p_anio,
      'mes', p_mes,
      'desde', v_desde,
      'hasta', v_hasta
    ),
    'ventas', jsonb_build_object(
      'total_vendido', v_ventas.total_vendido,
      'servicio_10', v_ventas.servicio_10,
      'iva_cobrado', v_ventas.iva_cobrado,
      'num_facturas', v_ventas.num_facturas,
      'num_facturas_iva', v_ventas.num_facturas_iva
    ),
    'compras', jsonb_build_object(
      'total_comprado', v_compras.total_comprado,
      'iva_compras_13', v_compras.iva_compras_13,
      'iva_compras_1', v_compras.iva_compras_1,
      'num_compras', v_compras.num_compras,
      'compras_sin_iva_desglose', v_compras.compras_sin_iva_desglose
    ),
    'resultado', jsonb_build_object(
      'iva_cobrado', v_ventas.iva_cobrado,
      'iva_pagado', v_iva_pagado,
      'diferencia_iva', v_diferencia
    ),
    'generado_en', now()
  );
end;
$$;

comment on function reporte_contador_mensual(int, int) is
  'Reporte mensual. IVA cobrado solo de factura electrónica. servicio_10 suma total_servicio.';

grant execute on function reporte_contador_mensual(int, int) to authenticated;
