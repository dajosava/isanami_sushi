-- ============================================================================
-- 0037: Cobro parcial por persona (cuentas separadas progresivas)
-- Cada persona genera su propio comprobante + ticket; el pedido se cierra
-- solo cuando todos los ítems quedan cobrados.
-- ============================================================================

alter table pedido_items
  add column if not exists cantidad_cobrada int not null default 0;

alter table pedido_items
  drop constraint if exists pedido_items_cantidad_cobrada_check;

alter table pedido_items
  add constraint pedido_items_cantidad_cobrada_check
  check (cantidad_cobrada >= 0 and cantidad_cobrada <= cantidad);

alter table factura_items
  add column if not exists pedido_item_id uuid references pedido_items(id) on delete set null;

create index if not exists idx_pedido_items_pendiente_cobro
  on pedido_items (pedido_id)
  where cantidad_cobrada < cantidad;

create index if not exists idx_factura_items_pedido_item
  on factura_items (pedido_item_id);

-- ---------------------------------------------------------------------------
-- Cobro parcial: items seleccionados de un pedido abierto
-- p_items: [{ "pedido_item_id": uuid, "cantidad": int }]
-- ---------------------------------------------------------------------------
create or replace function public.crear_comprobante_parcial(
  p_pedido_id uuid,
  p_cliente_id uuid,
  p_medio_pago medio_pago,
  p_monto_recibido numeric,
  p_etiqueta text,
  p_items jsonb
)
returns facturas
language plpgsql
security definer
set search_path = public
as $$
declare
  v_consecutivo bigint;
  v_numero_comprobante text;
  v_factura facturas;
  v_subtotal numeric(12,2) := 0;
  v_total_impuesto numeric(12,2) := 0;
  v_total_servicio numeric(12,2) := 0;
  v_total numeric(12,2) := 0;
  v_tipo tipo_pedido;
  v_mesa_id uuid;
  v_estado estado_pedido;
  v_usuario_id uuid := auth.uid();
  v_elem jsonb;
  v_item_id uuid;
  v_qty int;
  v_pi record;
  v_pendiente int;
  v_quedan boolean;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 then
    raise exception 'Debes indicar al menos un producto a cobrar';
  end if;

  if p_medio_pago is null then
    raise exception 'Medio de pago inválido';
  end if;

  if p_monto_recibido is null or p_monto_recibido <= 0 then
    raise exception 'El monto recibido debe ser mayor a cero';
  end if;

  select tipo, mesa_id, estado
    into v_tipo, v_mesa_id, v_estado
  from pedidos
  where id = p_pedido_id
  for update;

  if v_tipo is null then
    raise exception 'Pedido no encontrado';
  end if;

  if v_estado in ('cerrado', 'anulado') then
    raise exception 'El pedido ya está cerrado o anulado';
  end if;

  update restaurante_config
    set consecutivo_comprobante_actual = consecutivo_comprobante_actual + 1
    where id = (select id from restaurante_config order by creado_en asc limit 1)
    returning consecutivo_comprobante_actual into v_consecutivo;

  if v_consecutivo is null then
    raise exception 'No hay fila en restaurante_config';
  end if;

  v_numero_comprobante := 'ISN-' || lpad(v_consecutivo::text, 6, '0');

  insert into facturas (pedido_id, cliente_id, numero_comprobante, medio_pago)
  values (p_pedido_id, p_cliente_id, v_numero_comprobante, p_medio_pago)
  returning * into v_factura;

  for v_elem in select * from jsonb_array_elements(p_items)
  loop
    v_item_id := (v_elem->>'pedido_item_id')::uuid;
    v_qty := coalesce((v_elem->>'cantidad')::int, 0);

    if v_item_id is null or v_qty <= 0 then
      raise exception 'Cada ítem debe tener pedido_item_id y cantidad > 0';
    end if;

    select
      pi.id,
      pi.producto_id,
      pi.cantidad,
      pi.cantidad_cobrada,
      coalesce(pi.precio_unitario, prod.precio_venta) as precio_unitario,
      prod.impuesto_iva_pct
    into v_pi
    from pedido_items pi
    join productos prod on prod.id = pi.producto_id
    where pi.id = v_item_id
      and pi.pedido_id = p_pedido_id
    for update of pi;

    if v_pi.id is null then
      raise exception 'Ítem % no pertenece al pedido', v_item_id;
    end if;

    v_pendiente := v_pi.cantidad - v_pi.cantidad_cobrada;
    if v_qty > v_pendiente then
      raise exception 'Cantidad a cobrar (%) supera lo pendiente (%) del ítem', v_qty, v_pendiente;
    end if;

    declare
      v_linea_bruto numeric(12,2) := v_qty * v_pi.precio_unitario;
      v_linea_impuesto numeric(12,2) := round(
        v_linea_bruto - v_linea_bruto / (1 + v_pi.impuesto_iva_pct / 100),
        2
      );
    begin
      insert into factura_items (
        factura_id, producto_id, cantidad, precio_unitario,
        impuesto_pct, impuesto_monto, monto_total, pedido_item_id
      ) values (
        v_factura.id, v_pi.producto_id, v_qty, v_pi.precio_unitario,
        v_pi.impuesto_iva_pct, v_linea_impuesto, v_linea_bruto, v_pi.id
      );

      v_subtotal := v_subtotal + v_linea_bruto;
      v_total_impuesto := v_total_impuesto + v_linea_impuesto;

      update pedido_items
        set cantidad_cobrada = cantidad_cobrada + v_qty
      where id = v_pi.id;

      perform descontar_inventario_por_venta(
        v_pi.producto_id, v_qty, p_pedido_id, v_usuario_id
      );

      begin
        perform descontar_inventario_modificadores_item(
          v_pi.id, v_qty, p_pedido_id, v_usuario_id, false
        );
      exception
        when undefined_function then
          null;
      end;
    end;
  end loop;

  if v_subtotal <= 0 then
    raise exception 'El subtotal del cobro parcial debe ser mayor a cero';
  end if;

  if v_tipo = 'salon' then
    v_total_servicio := round(v_subtotal * 0.10, 2);
  end if;

  v_total := v_subtotal + v_total_servicio;

  if p_monto_recibido + 0.009 < v_total then
    raise exception 'El monto recibido (%) es menor al total de esta persona (%)', p_monto_recibido, v_total;
  end if;

  update facturas
    set subtotal = v_subtotal,
        total_impuesto = v_total_impuesto,
        total_servicio = v_total_servicio,
        total_comprobante = v_total,
        estado = 'cobrada'
  where id = v_factura.id
  returning * into v_factura;

  insert into pagos (factura_id, metodo, monto, referencia, recibido_por)
  values (
    v_factura.id,
    p_medio_pago,
    p_monto_recibido,
    nullif(trim(p_etiqueta), ''),
    v_usuario_id
  );

  select exists (
    select 1
    from pedido_items
    where pedido_id = p_pedido_id
      and cantidad_cobrada < cantidad
  ) into v_quedan;

  if not v_quedan then
    update pedidos
      set estado = 'cerrado', cerrado_en = now()
    where id = p_pedido_id;

    if v_mesa_id is not null then
      update mesas set estado = 'libre' where id = v_mesa_id;
    end if;
  end if;

  return v_factura;
end;
$$;

grant execute on function public.crear_comprobante_parcial(uuid, uuid, medio_pago, numeric, text, jsonb)
  to authenticated;

-- Cobro completo: solo lo pendiente (compatible con cobros parciales previos)
create or replace function public.crear_comprobante_venta(
  p_pedido_id uuid,
  p_cliente_id uuid,
  p_medio_pago medio_pago,
  p_monto_recibido numeric
)
returns facturas
language plpgsql
security definer
set search_path = public
as $$
declare
  v_consecutivo bigint;
  v_numero_comprobante text;
  v_factura facturas;
  v_subtotal numeric(12,2) := 0;
  v_total_impuesto numeric(12,2) := 0;
  v_total_servicio numeric(12,2) := 0;
  v_tipo tipo_pedido;
  v_mesa_id uuid;
  v_estado estado_pedido;
  v_usuario_id uuid := auth.uid();
  r record;
  v_qty int;
begin
  select tipo, mesa_id, estado
    into v_tipo, v_mesa_id, v_estado
  from pedidos
  where id = p_pedido_id
  for update;

  if v_tipo is null then
    raise exception 'Pedido no encontrado';
  end if;

  if v_estado in ('cerrado', 'anulado') then
    raise exception 'El pedido ya está cerrado o anulado';
  end if;

  if not exists (
    select 1 from pedido_items
    where pedido_id = p_pedido_id and cantidad_cobrada < cantidad
  ) then
    raise exception 'No quedan productos pendientes de cobro';
  end if;

  update restaurante_config
    set consecutivo_comprobante_actual = consecutivo_comprobante_actual + 1
    where id = (select id from restaurante_config order by creado_en asc limit 1)
    returning consecutivo_comprobante_actual into v_consecutivo;

  if v_consecutivo is null then
    raise exception 'No hay fila en restaurante_config';
  end if;

  v_numero_comprobante := 'ISN-' || lpad(v_consecutivo::text, 6, '0');

  insert into facturas (pedido_id, cliente_id, numero_comprobante, medio_pago)
  values (p_pedido_id, p_cliente_id, v_numero_comprobante, p_medio_pago)
  returning * into v_factura;

  for r in
    select
      pi.id as pedido_item_id,
      pi.producto_id,
      pi.cantidad,
      pi.cantidad_cobrada,
      coalesce(pi.precio_unitario, prod.precio_venta) as precio_unitario,
      prod.impuesto_iva_pct
    from pedido_items pi
    join productos prod on prod.id = pi.producto_id
    where pi.pedido_id = p_pedido_id
      and pi.cantidad_cobrada < pi.cantidad
  loop
    v_qty := r.cantidad - r.cantidad_cobrada;
    declare
      v_linea_bruto numeric(12,2) := v_qty * r.precio_unitario;
      v_linea_impuesto numeric(12,2) := round(
        v_linea_bruto - v_linea_bruto / (1 + r.impuesto_iva_pct / 100),
        2
      );
    begin
      insert into factura_items (
        factura_id, producto_id, cantidad, precio_unitario,
        impuesto_pct, impuesto_monto, monto_total, pedido_item_id
      ) values (
        v_factura.id, r.producto_id, v_qty, r.precio_unitario,
        r.impuesto_iva_pct, v_linea_impuesto, v_linea_bruto, r.pedido_item_id
      );

      v_subtotal := v_subtotal + v_linea_bruto;
      v_total_impuesto := v_total_impuesto + v_linea_impuesto;

      update pedido_items
        set cantidad_cobrada = cantidad
      where id = r.pedido_item_id;

      perform descontar_inventario_por_venta(r.producto_id, v_qty, p_pedido_id, v_usuario_id);
      begin
        perform descontar_inventario_modificadores_item(
          r.pedido_item_id, v_qty, p_pedido_id, v_usuario_id, false
        );
      exception
        when undefined_function then
          null;
      end;
    end;
  end loop;

  if v_tipo = 'salon' then
    v_total_servicio := round(v_subtotal * 0.10, 2);
  end if;

  update facturas
    set subtotal = v_subtotal,
        total_impuesto = v_total_impuesto,
        total_servicio = v_total_servicio,
        total_comprobante = v_subtotal + v_total_servicio,
        estado = 'cobrada'
  where id = v_factura.id
  returning * into v_factura;

  insert into pagos (factura_id, metodo, monto, recibido_por)
  values (v_factura.id, p_medio_pago, p_monto_recibido, v_usuario_id);

  update pedidos
    set estado = 'cerrado', cerrado_en = now()
  where id = p_pedido_id;

  if v_mesa_id is not null then
    update mesas set estado = 'libre' where id = v_mesa_id;
  end if;

  return v_factura;
end;
$$;

-- Anulación: revierte inventario y cantidad_cobrada de los ítems de esa factura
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

  -- Reabrir pedido/mesa si aún hay saldo o se anuló un cobro parcial
  update pedidos
    set estado = 'servido', cerrado_en = null
  where id = v_factura.pedido_id
    and estado = 'cerrado';

  select mesa_id into v_mesa_id from pedidos where id = v_factura.pedido_id;
  if v_mesa_id is not null then
    update mesas set estado = 'ocupada' where id = v_mesa_id and estado = 'libre';
  end if;

  return v_factura;
end;
$$;
