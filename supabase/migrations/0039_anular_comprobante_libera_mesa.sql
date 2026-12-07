-- ============================================================================
-- 0039: Anular comprobante desde contabilidad
-- - Si ya no queda nada por cobrar → pedido cerrado y mesa libre
-- - Solo reabre mesa/pedido si aún hay ítems pendientes de cobro
-- ============================================================================

create or replace function public.anular_comprobante_venta(p_factura_id uuid, p_motivo text)
returns facturas
language plpgsql
security definer
set search_path = public
as $$
declare
  v_factura facturas;
  r record;
  v_usuario_id uuid := auth.uid();
  v_mesa_id uuid;
  v_queda_pendiente boolean := false;
begin
  select * into v_factura from facturas where id = p_factura_id for update;
  if not found then
    raise exception 'Factura no encontrada';
  end if;
  if v_factura.estado = 'anulada' then
    raise exception 'La factura ya está anulada';
  end if;

  for r in
    select
      fi.producto_id,
      fi.cantidad,
      fi.pedido_item_id
    from factura_items fi
    where fi.factura_id = p_factura_id
  loop
    perform revertir_inventario_por_venta(
      r.producto_id, r.cantidad, v_factura.pedido_id, v_usuario_id
    );

    if r.pedido_item_id is not null then
      update pedido_items
        set cantidad_cobrada = greatest(0, cantidad_cobrada - r.cantidad)
      where id = r.pedido_item_id;

      begin
        perform descontar_inventario_modificadores_item(
          r.pedido_item_id, r.cantidad, v_factura.pedido_id, v_usuario_id, true
        );
      exception
        when undefined_function then
          null;
      end;
    end if;
  end loop;

  update facturas set estado = 'anulada' where id = p_factura_id returning * into v_factura;

  insert into factura_anulaciones (factura_id, motivo, anulado_por)
  values (p_factura_id, p_motivo, v_usuario_id);

  select mesa_id into v_mesa_id from pedidos where id = v_factura.pedido_id;

  select exists (
    select 1
    from pedido_items
    where pedido_id = v_factura.pedido_id
      and cantidad_cobrada < cantidad
  ) into v_queda_pendiente;

  if v_queda_pendiente then
    -- Cobro parcial anulado: reabrir para volver a cobrar lo pendiente
    update pedidos
      set estado = 'servido', cerrado_en = null
    where id = v_factura.pedido_id
      and estado in ('cerrado', 'anulado');

    if v_mesa_id is not null then
      update mesas set estado = 'ocupada' where id = v_mesa_id;
    end if;
  else
    -- Venta anulada completa: no dejar la mesa colgada ocupada
    update pedidos
      set estado = 'cerrado', cerrado_en = coalesce(cerrado_en, now())
    where id = v_factura.pedido_id
      and estado not in ('anulado');

    if v_mesa_id is not null then
      update mesas set estado = 'libre' where id = v_mesa_id;
    end if;
  end if;

  return v_factura;
end;
$$;

-- Corrección inmediata: mesa 1 u otras ocupadas sin pedido activo pendiente
update mesas m
set estado = 'libre'
where m.estado in ('ocupada', 'en_cuenta')
  and not exists (
    select 1
    from pedidos p
    where p.mesa_id = m.id
      and p.estado in ('abierto', 'enviado', 'en_preparacion', 'servido')
  );

-- Pedidos "servido/abierto" sin nada pendiente de cobro tras anulación → cerrar y liberar
update pedidos p
set estado = 'cerrado', cerrado_en = coalesce(p.cerrado_en, now())
where p.estado in ('abierto', 'enviado', 'en_preparacion', 'servido')
  and p.mesa_id is not null
  and not exists (
    select 1
    from pedido_items pi
    where pi.pedido_id = p.id
      and pi.cantidad_cobrada < pi.cantidad
  )
  and exists (
    select 1 from facturas f
    where f.pedido_id = p.id and f.estado = 'anulada'
  );

update mesas m
set estado = 'libre'
where m.estado in ('ocupada', 'en_cuenta')
  and not exists (
    select 1
    from pedidos p
    where p.mesa_id = m.id
      and p.estado in ('abierto', 'enviado', 'en_preparacion', 'servido')
  );
