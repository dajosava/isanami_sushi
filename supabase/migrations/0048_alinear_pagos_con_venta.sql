-- ============================================================================
-- 0048: Alinear pagos con lo realmente vendido
--  - Corrige pagos antiguos con vuelto incluido (monto > total_comprobante)
--  - analytics_pagos_metodo atribuye el total del comprobante por método
-- ============================================================================

-- 1) Un solo pago por factura y monto > venta → dejar el monto de la venta
update pagos pg
set monto = f.total_comprobante
from facturas f
where pg.factura_id = f.id
  and f.estado = 'cobrada'
  and pg.monto > f.total_comprobante
  and (
    select count(*)::int from pagos x where x.factura_id = f.id
  ) = 1;

-- 2) Varios pagos cuya suma supera la venta → repartir proporcional al total
with sobrantes as (
  select
    f.id as factura_id,
    f.total_comprobante,
    sum(pg.monto) as suma_pagos
  from facturas f
  join pagos pg on pg.factura_id = f.id
  where f.estado = 'cobrada'
  group by f.id, f.total_comprobante
  having sum(pg.monto) > f.total_comprobante + 0.009
)
update pagos pg
set monto = round(pg.monto * s.total_comprobante / s.suma_pagos, 2)
from sobrantes s
where pg.factura_id = s.factura_id
  and s.suma_pagos > 0;

-- 3) Resumen de medios = montos de venta atribuidos por método (no billete/vuelto)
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
  with facturas_periodo as (
    select f.id, f.total_comprobante
    from facturas f
    join pedidos p on p.id = f.pedido_id
    where f.estado = 'cobrada'
      and analytics_fecha_cr(f.fecha_emision) between p_desde and p_hasta
      and (p_canal is null or p.tipo::text = p_canal)
  ),
  pagos_peso as (
    select
      pg.factura_id,
      pg.metodo,
      pg.monto,
      sum(pg.monto) over (partition by pg.factura_id) as suma_factura
    from pagos pg
    join facturas_periodo fp on fp.id = pg.factura_id
  ),
  asignado as (
    select
      pp.metodo,
      pp.factura_id,
      case
        when pp.suma_factura <= 0 then 0::numeric
        else round(fp.total_comprobante * (pp.monto / pp.suma_factura), 2)
      end as monto_asignado
    from pagos_peso pp
    join facturas_periodo fp on fp.id = pp.factura_id
  )
  select
    a.metodo::text as metodo,
    coalesce(sum(a.monto_asignado), 0)::numeric as total,
    count(distinct a.factura_id)::bigint as transacciones
  from asignado a
  group by a.metodo
  order by total desc;
end;
$$;

comment on function analytics_pagos_metodo(date, date, text) is
  'Medios de pago alineados a total_comprobante (venta real), sin inflar por vuelto.';
