-- ============================================================================
-- 0047: Medios de pago del resumen alineados a la fecha del comprobante
-- (antes usaba pagos.creado_en y podía descuadrar vs ventas del día)
-- ============================================================================

create or replace function analytics_pagos_metodo(
  p_desde date,
  p_hasta date,
  p_canal text default null
)
returns table(metodo text, total numeric, transacciones bigint)
language plpgsql
security definer
set search_path = public
as $$
begin
  perform assert_analytics_access();
  return query
  select
    pg.metodo::text as metodo,
    coalesce(sum(pg.monto), 0)::numeric as total,
    count(*)::bigint as transacciones
  from pagos pg
  join facturas f on f.id = pg.factura_id
  join pedidos p on p.id = f.pedido_id
  where f.estado = 'cobrada'
    and analytics_fecha_cr(f.fecha_emision) between p_desde and p_hasta
    and (p_canal is null or p.tipo::text = p_canal)
  group by pg.metodo
  order by total desc;
end;
$$;

comment on function analytics_pagos_metodo(date, date, text) is
  'Totales por metodo de pago de facturas cobradas, filtradas por fecha de emision CR (misma base que ventas).';
