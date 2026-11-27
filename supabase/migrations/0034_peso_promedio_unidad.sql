-- ============================================================================
-- 0034: Peso promedio por unidad (g) para descontar recetas en unidades
-- desde stock en gramos (camarones y similares).
-- ============================================================================

alter table insumos
  add column if not exists peso_promedio_g numeric(12,3);

alter table insumos
  drop constraint if exists insumos_peso_promedio_g_check;

alter table insumos
  add constraint insumos_peso_promedio_g_check
  check (peso_promedio_g is null or peso_promedio_g > 0);

comment on column insumos.peso_promedio_g is
  'Gramos por 1 unidad de conteo (u). Si está definido y la receta usa u, al vender se descuenta cantidad_requerida * peso_promedio_g del stock (en g).';

-- Convierte cantidad de línea de receta a cantidad de stock del insumo.
create or replace function cantidad_stock_desde_receta(
  p_insumo_id uuid,
  p_cantidad_requerida numeric,
  p_unidad_receta_id uuid
)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_peso numeric(12,3);
  v_abrev text;
begin
  if p_cantidad_requerida is null or p_cantidad_requerida <= 0 then
    return 0;
  end if;

  select i.peso_promedio_g, u.abreviatura
    into v_peso, v_abrev
  from insumos i
  left join unidades_medida u on u.id = p_unidad_receta_id
  where i.id = p_insumo_id;

  if not found then
    raise exception 'Insumo no encontrado';
  end if;

  -- Receta en unidades + promedio configurado → stock en gramos
  if v_peso is not null and v_peso > 0 and lower(coalesce(v_abrev, '')) = 'u' then
    return p_cantidad_requerida * v_peso;
  end if;

  return p_cantidad_requerida;
end;
$$;

grant execute on function cantidad_stock_desde_receta(uuid, numeric, uuid) to authenticated;

create or replace function descontar_inventario_por_venta(
  p_producto_id uuid,
  p_cantidad_vendida numeric,
  p_pedido_id uuid,
  p_usuario_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_cantidad_stock numeric(12,3);
begin
  for r in
    select insumo_id, cantidad_requerida, unidad_medida_id
    from recetas
    where producto_id = p_producto_id
  loop
    v_cantidad_stock := cantidad_stock_desde_receta(
      r.insumo_id,
      r.cantidad_requerida * p_cantidad_vendida,
      r.unidad_medida_id
    );

    if v_cantidad_stock = 0 then
      continue;
    end if;

    update insumos
      set stock_actual = stock_actual - v_cantidad_stock
      where id = r.insumo_id;

    insert into movimientos_inventario (insumo_id, tipo, cantidad, referencia_id, creado_por)
    values (
      r.insumo_id,
      'salida_venta',
      -v_cantidad_stock,
      p_pedido_id,
      p_usuario_id
    );
  end loop;
end;
$$;

create or replace function public.revertir_inventario_por_venta(
  p_producto_id uuid,
  p_cantidad_vendida numeric,
  p_pedido_id uuid,
  p_usuario_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_cantidad_stock numeric(12,3);
begin
  for r in
    select insumo_id, cantidad_requerida, unidad_medida_id
    from recetas
    where producto_id = p_producto_id
  loop
    v_cantidad_stock := cantidad_stock_desde_receta(
      r.insumo_id,
      r.cantidad_requerida * p_cantidad_vendida,
      r.unidad_medida_id
    );

    if v_cantidad_stock = 0 then
      continue;
    end if;

    update insumos
      set stock_actual = stock_actual + v_cantidad_stock
      where id = r.insumo_id;

    insert into movimientos_inventario (insumo_id, tipo, cantidad, referencia_id, creado_por)
    values (
      r.insumo_id,
      'ajuste',
      v_cantidad_stock,
      p_pedido_id,
      p_usuario_id
    );
  end loop;
end;
$$;

-- Ajuste de stock con nota opcional (conteo físico semanal).
drop function if exists ajustar_stock_insumo(uuid, numeric, numeric);

create or replace function ajustar_stock_insumo(
  p_insumo_id uuid,
  p_stock_nuevo numeric,
  p_stock_minimo numeric,
  p_nota text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stock_previo numeric(12,3);
  v_diferencia numeric(12,3);
  v_abrev text;
  v_nota text;
begin
  if auth_rol() not in ('admin', 'gerente') then
    raise exception 'Sin permiso para ajustar inventario';
  end if;

  if p_stock_nuevo is null or p_stock_nuevo < 0 then
    raise exception 'El stock actual no es válido';
  end if;

  if p_stock_minimo is null or p_stock_minimo < 0 then
    raise exception 'El stock mínimo no es válido';
  end if;

  select i.stock_actual, u.abreviatura
    into v_stock_previo, v_abrev
  from insumos i
  left join unidades_medida u on u.id = i.unidad_medida_id
  where i.id = p_insumo_id
  for update of i;

  if not found then
    raise exception 'Insumo no encontrado';
  end if;

  v_diferencia := p_stock_nuevo - v_stock_previo;

  update insumos
  set stock_actual = p_stock_nuevo,
      stock_minimo = p_stock_minimo
  where id = p_insumo_id;

  if v_diferencia <> 0 then
    v_nota := nullif(trim(coalesce(p_nota, '')), '');
    if v_nota is null then
      v_nota := format(
        'Conteo físico: sistema %s %s → báscula %s %s',
        trim(to_char(v_stock_previo, 'FM999999990.999')),
        coalesce(v_abrev, ''),
        trim(to_char(p_stock_nuevo, 'FM999999990.999')),
        coalesce(v_abrev, '')
      );
    end if;

    insert into movimientos_inventario (insumo_id, tipo, cantidad, creado_por, nota)
    values (
      p_insumo_id,
      'ajuste',
      v_diferencia,
      auth.uid(),
      v_nota
    );
  end if;
end;
$$;

grant execute on function ajustar_stock_insumo(uuid, numeric, numeric, text) to authenticated;
