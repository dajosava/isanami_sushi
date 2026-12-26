-- ============================================================================
-- 0057: Costo estimado de analítica convierte la receta a la unidad del costo
-- El promedio del insumo queda en la unidad de compra. Multiplicar gramos de
-- receta por un costo por kg o por unidad inflaba el costo y el margen.
-- Si no hay conversión segura, la línea no entra al estimado.
-- ============================================================================

create or replace function factor_unidad_costo(
  p_desde text,
  p_hacia text,
  p_peso_g numeric default null
)
returns numeric
language plpgsql
immutable
as $$
declare
  v_desde text := lower(coalesce(p_desde, ''));
  v_hacia text := lower(coalesce(p_hacia, ''));
  v_gramos_desde numeric;
  v_gramos_hacia numeric;
  v_ml_desde numeric;
  v_ml_hacia numeric;
begin
  if v_desde = '' or v_hacia = '' then
    return null;
  end if;

  if v_desde = v_hacia then
    return 1;
  end if;

  v_gramos_desde := case v_desde
    when 'g' then 1
    when 'kg' then 1000
    when 'lb' then 453.592
    else null
  end;
  v_gramos_hacia := case v_hacia
    when 'g' then 1
    when 'kg' then 1000
    when 'lb' then 453.592
    else null
  end;

  if v_gramos_desde is not null and v_gramos_hacia is not null then
    return v_gramos_desde / v_gramos_hacia;
  end if;

  v_ml_desde := case v_desde
    when 'ml' then 1
    when 'l' then 1000
    else null
  end;
  v_ml_hacia := case v_hacia
    when 'ml' then 1
    when 'l' then 1000
    else null
  end;

  if v_ml_desde is not null and v_ml_hacia is not null then
    return v_ml_desde / v_ml_hacia;
  end if;

  if p_peso_g is not null and p_peso_g > 0 then
    if v_desde = 'u' and v_gramos_hacia is not null then
      return p_peso_g / v_gramos_hacia;
    end if;
    if v_hacia = 'u' and v_gramos_desde is not null then
      return v_gramos_desde / p_peso_g;
    end if;
  end if;

  -- Porción y unidad se tratan como conteo cuando no hay peso promedio.
  if (v_desde = 'porc' and v_hacia = 'u') or (v_desde = 'u' and v_hacia = 'porc') then
    return 1;
  end if;

  return null;
end;
$$;

create or replace function unidad_costo_insumo(p_insumo_id uuid)
returns text
language sql
stable
set search_path = public
as $$
  select coalesce(
    (
      select lower(u.abreviatura)
      from compras_items ci
      join unidades_medida u on u.id = ci.unidad_medida_id
      where ci.insumo_id = p_insumo_id
      group by lower(u.abreviatura)
      order by count(*) desc, sum(ci.cantidad) desc
      limit 1
    ),
    (
      select lower(u.abreviatura)
      from insumos i
      join unidades_medida u on u.id = i.unidad_medida_id
      where i.id = p_insumo_id
    )
  );
$$;

create or replace function costo_linea_receta(
  p_insumo_id uuid,
  p_cantidad numeric,
  p_unidad_receta_id uuid
)
returns numeric
language sql
stable
set search_path = public
as $$
  select case
    when f.factor is null then 0
    else coalesce(p_cantidad, 0) * f.factor * coalesce(i.costo_unitario_promedio, 0)
  end
  from insumos i
  left join unidades_medida ur on ur.id = p_unidad_receta_id
  cross join lateral (
    select factor_unidad_costo(ur.abreviatura, unidad_costo_insumo(i.id), i.peso_promedio_g) as factor
  ) f
  where i.id = p_insumo_id;
$$;

create or replace function costo_estimado_producto(p_producto_id uuid)
returns numeric
language sql
stable
set search_path = public
as $$
  select coalesce(sum(costo_linea_receta(r.insumo_id, r.cantidad_requerida, r.unidad_medida_id)), 0)
  from recetas r
  where r.producto_id = p_producto_id;
$$;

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
    select coalesce(sum(fi.cantidad * costo_estimado_producto(fi.producto_id)), 0) as total
    from factura_items fi
    join ventas v on v.id = fi.factura_id and v.estado = 'cobrada'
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
    'ticket_promedio', round(coalesce(avg(v.total_comprobante) filter (where v.estado = 'cobrada'), 0), 2),
    'propinas', 0,
    'costo_estimado', round((select total from costos), 2),
    'facturas_anuladas', count(*) filter (where v.estado = 'anulada')
  ) into v
  from ventas v;

  return v;
end;
$$;

create or replace function analytics_top_productos(
  p_desde date,
  p_hasta date,
  p_limite int default 10,
  p_canal text default null
)
returns table(
  producto_id uuid,
  nombre text,
  categoria text,
  cantidad bigint,
  ingresos numeric,
  costo_estimado numeric
)
language plpgsql
security definer
set search_path = public
as $$
begin
  perform assert_analytics_access();
  return query
  select
    pr.id as producto_id,
    pr.nombre,
    coalesce(cm.nombre, 'Sin categoria') as categoria,
    sum(fi.cantidad)::bigint as cantidad,
    coalesce(sum(fi.monto_total), 0)::numeric as ingresos,
    round(coalesce(sum(fi.cantidad * costo_estimado_producto(fi.producto_id)), 0), 2)::numeric as costo_estimado
  from factura_items fi
  join facturas f on f.id = fi.factura_id
  join pedidos p on p.id = f.pedido_id
  join productos pr on pr.id = fi.producto_id
  left join categorias_menu cm on cm.id = pr.categoria_id
  where f.estado = 'cobrada'
    and analytics_fecha_cr(f.fecha_emision) between p_desde and p_hasta
    and (p_canal is null or p.tipo::text = p_canal)
  group by pr.id, pr.nombre, cm.nombre
  order by cantidad desc
  limit p_limite;
end;
$$;

create or replace function analytics_dashboard(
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
  v_prev_desde date;
  v_prev_hasta date;
  v_dias int;
  v jsonb;
begin
  perform assert_analytics_access();

  v_dias := (p_hasta - p_desde) + 1;
  v_prev_hasta := p_desde - 1;
  v_prev_desde := v_prev_hasta - (v_dias - 1);

  with bounds as (
    select * from analytics_bounds_cr(p_desde, p_hasta)
  ),
  prev_bounds as (
    select * from analytics_bounds_cr(v_prev_desde, v_prev_hasta)
  ),
  facturas_periodo as (
    select
      f.id,
      f.pedido_id,
      f.estado,
      f.fecha_emision,
      f.total_comprobante,
      f.subtotal,
      f.total_impuesto,
      p.tipo as canal_pedido,
      p.mesero_id,
      p.mesa_id,
      analytics_fecha_cr(f.fecha_emision) as fecha_cr,
      extract(hour from timezone('America/Costa_Rica', f.fecha_emision))::int as hora_cr,
      extract(dow from analytics_fecha_cr(f.fecha_emision))::int as dow_cr,
      trim(to_char(analytics_fecha_cr(f.fecha_emision), 'TMDay')) as dow_nombre
    from facturas f
    join pedidos p on p.id = f.pedido_id
    cross join bounds b
    where f.fecha_emision >= b.desde_ts
      and f.fecha_emision < b.hasta_ts
      and (p_canal is null or p.tipo::text = p_canal)
  ),
  cobradas as (
    select * from facturas_periodo where estado = 'cobrada'
  ),
  facturas_prev as (
    select f.estado, f.total_comprobante, f.subtotal, f.total_impuesto
    from facturas f
    join pedidos p on p.id = f.pedido_id
    cross join prev_bounds b
    where f.fecha_emision >= b.desde_ts
      and f.fecha_emision < b.hasta_ts
      and (p_canal is null or p.tipo::text = p_canal)
  ),
  costos as (
    select coalesce(sum(fi.cantidad * costo_estimado_producto(fi.producto_id)), 0) as total
    from factura_items fi
    join cobradas c on c.id = fi.factura_id
  ),
  costos_prev as (
    select coalesce(sum(fi.cantidad * costo_estimado_producto(fi.producto_id)), 0) as total
    from factura_items fi
    join facturas f on f.id = fi.factura_id and f.estado = 'cobrada'
    join pedidos p on p.id = f.pedido_id
    cross join prev_bounds b
    where f.fecha_emision >= b.desde_ts
      and f.fecha_emision < b.hasta_ts
      and (p_canal is null or p.tipo::text = p_canal)
  )
  select jsonb_build_object(
    'kpis_actual', (
      select jsonb_build_object(
        'ingresos_brutos', coalesce(sum(total_comprobante), 0),
        'ingresos_netos', coalesce(sum(subtotal), 0),
        'impuesto_total', coalesce(sum(total_impuesto), 0),
        'num_ordenes', count(*),
        'ticket_promedio', round(coalesce(avg(total_comprobante), 0), 2),
        'propinas', 0,
        'costo_estimado', round((select total from costos), 2),
        'facturas_anuladas', (select count(*) from facturas_periodo where estado = 'anulada')
      )
      from cobradas
    ),
    'kpis_anterior', (
      select jsonb_build_object(
        'ingresos_brutos', coalesce(sum(total_comprobante) filter (where estado = 'cobrada'), 0),
        'ingresos_netos', coalesce(sum(subtotal) filter (where estado = 'cobrada'), 0),
        'impuesto_total', coalesce(sum(total_impuesto) filter (where estado = 'cobrada'), 0),
        'num_ordenes', count(*) filter (where estado = 'cobrada'),
        'ticket_promedio', round(coalesce(avg(total_comprobante) filter (where estado = 'cobrada'), 0), 2),
        'propinas', 0,
        'costo_estimado', round((select total from costos_prev), 2),
        'facturas_anuladas', count(*) filter (where estado = 'anulada')
      )
      from facturas_prev
    ),
    'ventas_por_dia', coalesce((
      select jsonb_agg(jsonb_build_object(
        'fecha', fecha_cr,
        'total', total,
        'ordenes', ordenes
      ) order by fecha_cr)
      from (
        select fecha_cr, sum(total_comprobante)::numeric as total, count(*)::bigint as ordenes
        from cobradas
        group by fecha_cr
      ) d
    ), '[]'::jsonb),
    'ventas_por_hora', coalesce((
      select jsonb_agg(jsonb_build_object(
        'hora', hora_cr,
        'total', total,
        'ordenes', ordenes
      ) order by hora_cr)
      from (
        select hora_cr, sum(total_comprobante)::numeric as total, count(*)::bigint as ordenes
        from cobradas
        group by hora_cr
      ) h
    ), '[]'::jsonb),
    'ventas_dia_semana', coalesce((
      select jsonb_agg(jsonb_build_object(
        'dia_semana', dow_cr,
        'nombre', dow_nombre,
        'total', total,
        'ordenes', ordenes
      ) order by dow_cr)
      from (
        select dow_cr, dow_nombre, sum(total_comprobante)::numeric as total, count(*)::bigint as ordenes
        from cobradas
        group by dow_cr, dow_nombre
      ) ds
    ), '[]'::jsonb),
    'top_productos', coalesce((
      select jsonb_agg(row_to_json(t)::jsonb)
      from (
        select
          pr.id as producto_id,
          pr.nombre,
          coalesce(cm.nombre, 'Sin categoria') as categoria,
          sum(fi.cantidad)::bigint as cantidad,
          coalesce(sum(fi.monto_total), 0)::numeric as ingresos,
          round(coalesce(sum(fi.cantidad * costo_estimado_producto(fi.producto_id)), 0), 2)::numeric as costo_estimado
        from factura_items fi
        join cobradas c on c.id = fi.factura_id
        join productos pr on pr.id = fi.producto_id
        left join categorias_menu cm on cm.id = pr.categoria_id
        group by pr.id, pr.nombre, cm.nombre
        order by cantidad desc
        limit 10
      ) t
    ), '[]'::jsonb),
    'baja_rotacion', coalesce((
      select jsonb_agg(row_to_json(t)::jsonb)
      from (
        select
          pr.id as producto_id,
          pr.nombre,
          sum(fi.cantidad)::bigint as cantidad,
          coalesce(sum(fi.monto_total), 0)::numeric as ingresos
        from factura_items fi
        join cobradas c on c.id = fi.factura_id
        join productos pr on pr.id = fi.producto_id
        group by pr.id, pr.nombre
        order by cantidad asc
        limit 10
      ) t
    ), '[]'::jsonb),
    'por_categoria', coalesce((
      select jsonb_agg(jsonb_build_object(
        'categoria', categoria,
        'cantidad', cantidad,
        'ingresos', ingresos
      ) order by ingresos desc)
      from (
        select
          coalesce(cm.nombre, 'Sin categoria') as categoria,
          sum(fi.cantidad)::bigint as cantidad,
          coalesce(sum(fi.monto_total), 0)::numeric as ingresos
        from factura_items fi
        join cobradas c on c.id = fi.factura_id
        join productos pr on pr.id = fi.producto_id
        left join categorias_menu cm on cm.id = pr.categoria_id
        group by 1
      ) cat
    ), '[]'::jsonb),
    'por_mesero', coalesce((
      select jsonb_agg(jsonb_build_object(
        'mesero_id', mesero_id,
        'mesero', mesero,
        'ordenes', ordenes,
        'ingresos', ingresos
      ) order by ingresos desc)
      from (
        select
          u.id as mesero_id,
          u.nombre as mesero,
          count(distinct c.id)::bigint as ordenes,
          coalesce(sum(c.total_comprobante), 0)::numeric as ingresos
        from cobradas c
        join usuarios u on u.id = c.mesero_id
        group by u.id, u.nombre
      ) m
    ), '[]'::jsonb),
    'por_mesa', coalesce((
      select jsonb_agg(jsonb_build_object(
        'mesa_numero', mesa_numero,
        'zona', zona,
        'ordenes', ordenes,
        'ingresos', ingresos
      ) order by ingresos desc)
      from (
        select
          m.numero as mesa_numero,
          coalesce(m.zona, '—') as zona,
          count(distinct c.id)::bigint as ordenes,
          coalesce(sum(c.total_comprobante), 0)::numeric as ingresos
        from cobradas c
        left join mesas m on m.id = c.mesa_id
        group by m.numero, m.zona
      ) ms
    ), '[]'::jsonb),
    'tiempo_mesa', (
      select jsonb_build_object(
        'promedio_minutos', coalesce(avg(extract(epoch from (p.cerrado_en - p.creado_en)) / 60.0), 0),
        'pedidos_cerrados', count(*)
      )
      from pedidos p
      cross join bounds b
      where p.estado = 'cerrado'
        and p.cerrado_en is not null
        and p.cerrado_en >= b.desde_ts
        and p.cerrado_en < b.hasta_ts
        and (p_canal is null or p.tipo::text = p_canal)
    ),
    'pagos_metodo', coalesce((
      select jsonb_agg(jsonb_build_object(
        'metodo', metodo,
        'total', total,
        'transacciones', transacciones
      ) order by total desc)
      from (
        select
          pg.metodo::text as metodo,
          coalesce(sum(pg.monto), 0)::numeric as total,
          count(*)::bigint as transacciones
        from pagos pg
        join cobradas c on c.id = pg.factura_id
        cross join bounds b
        where pg.creado_en >= b.desde_ts
          and pg.creado_en < b.hasta_ts
        group by pg.metodo
      ) pm
    ), '[]'::jsonb),
    'conciliacion', coalesce((
      select jsonb_agg(jsonb_build_object(
        'turno_id', turno_id,
        'cajero', cajero,
        'abierto_en', abierto_en,
        'cerrado_en', cerrado_en,
        'monto_esperado', monto_esperado,
        'monto_contado', monto_contado,
        'diferencia', diferencia,
        'total_pagos', total_pagos
      ) order by abierto_en desc)
      from (
        select
          t.id as turno_id,
          u.nombre as cajero,
          t.abierto_en,
          t.cerrado_en,
          t.monto_esperado,
          t.monto_contado,
          t.diferencia,
          coalesce(sum(pg.monto), 0)::numeric as total_pagos
        from turnos_caja t
        join usuarios u on u.id = t.cajero_id
        cross join bounds b
        left join pagos pg on pg.recibido_por = t.cajero_id
          and pg.creado_en >= t.abierto_en
          and pg.creado_en <= coalesce(t.cerrado_en, now())
        where t.abierto_en >= b.desde_ts and t.abierto_en < b.hasta_ts
           or (t.cerrado_en is not null and t.cerrado_en >= b.desde_ts and t.cerrado_en < b.hasta_ts)
        group by t.id, u.nombre, t.abierto_en, t.cerrado_en, t.monto_esperado, t.monto_contado, t.diferencia
      ) cc
    ), '[]'::jsonb)
  ) into v;

  return v;
end;
$$;

comment on function costo_estimado_producto(uuid) is
  'Costo de receta convertido a la unidad de compra del insumo. Omite líneas sin conversión segura.';

comment on function analytics_kpis(date, date, text) is
  'KPIs del periodo. impuesto_total solo suma IVA de cobradas con factura_electronica=true. costo_estimado convierte unidades de receta.';

grant execute on function factor_unidad_costo(text, text, numeric) to authenticated;
grant execute on function unidad_costo_insumo(uuid) to authenticated;
grant execute on function costo_linea_receta(uuid, numeric, uuid) to authenticated;
grant execute on function costo_estimado_producto(uuid) to authenticated;
grant execute on function analytics_kpis(date, date, text) to authenticated;
grant execute on function analytics_top_productos(date, date, int, text) to authenticated;
grant execute on function analytics_dashboard(date, date, text) to authenticated;
