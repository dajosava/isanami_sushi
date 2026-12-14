-- ============================================================================
-- 0051: IVA de KPIs / analítica = solo factura electrónica (checkbox al cobrar)
-- ============================================================================

create or replace function analytics_kpis(
  p_desde date,
  p_hasta date,
  p_canal text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v jsonb;
begin
  perform assert_analytics_access();

  with ventas as (
    select f.*
    from facturas f
    join pedidos p on p.id = f.pedido_id
    cross join analytics_bounds_cr(p_desde, p_hasta) b
    where f.fecha_emision >= b.desde_ts
      and f.fecha_emision < b.hasta_ts
      and (p_canal is null or p.tipo::text = p_canal)
  ),
  costos as (
    select coalesce(sum(fi.cantidad * pc.costo_unitario), 0) as total
    from factura_items fi
    join ventas v on v.id = fi.factura_id and v.estado = 'cobrada'
    left join lateral (
      select coalesce(sum(r.cantidad_requerida * i.costo_unitario_promedio), 0) as costo_unitario
      from recetas r
      join insumos i on i.id = r.insumo_id
      where r.producto_id = fi.producto_id
    ) pc on true
  )
  select jsonb_build_object(
    'ingresos_brutos', coalesce(sum(v.total_comprobante) filter (where v.estado = 'cobrada'), 0),
    'ingresos_netos', coalesce(sum(v.subtotal) filter (where v.estado = 'cobrada'), 0),
    'impuesto_total', coalesce(
      sum(v.total_impuesto) filter (
        where v.estado = 'cobrada'
          and coalesce(v.factura_electronica, false) = true
          and v.total_impuesto > 0
      ),
      0
    ),
    'num_ordenes', count(*) filter (where v.estado = 'cobrada'),
    'ticket_promedio', coalesce(avg(v.total_comprobante) filter (where v.estado = 'cobrada'), 0),
    'propinas', 0,
    'costo_estimado', (select total from costos),
    'facturas_anuladas', count(*) filter (where v.estado = 'anulada')
  ) into v
  from ventas v;

  return v;
end;
$$;

comment on function analytics_kpis(date, date, text) is
  'KPIs del periodo. impuesto_total solo suma IVA de cobradas con factura_electronica=true.';
