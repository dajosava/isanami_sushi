-- ============================================================================
-- 0035: Modificadores de armado (poke): catálogo, selecciones por ítem,
-- descuento de inventario al cobrar y detalle en comandas.
-- ============================================================================

create type tipo_modificador as enum (
  'base',
  'topping',
  'proteina_estilo',
  'extra_proteina',
  'extra_topping',
  'extra_salsa'
);

alter table productos
  add column if not exists armado text;

alter table productos
  drop constraint if exists productos_armado_check;

alter table productos
  add constraint productos_armado_check
  check (armado is null or armado in ('poke'));

comment on column productos.armado is
  'Si es poke, al pedir se abre el asistente de base/toppings/extras.';

create table if not exists modificadores_catalogo (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  tipo tipo_modificador not null,
  insumo_id uuid references insumos(id) on delete set null,
  cantidad_insumo numeric(12,3) not null default 1 check (cantidad_insumo > 0),
  unidad_medida_id uuid references unidades_medida(id),
  precio_extra numeric(12,2) not null default 0 check (precio_extra >= 0),
  activo boolean not null default true,
  orden int not null default 0,
  -- null = aplica a todos los productos con armado=poke
  solo_para_producto_ids uuid[] null,
  creado_en timestamptz not null default now()
);

create index if not exists idx_modificadores_tipo on modificadores_catalogo(tipo) where activo;

create table if not exists productos_armado_reglas (
  producto_id uuid not null references productos(id) on delete cascade,
  tipo tipo_modificador not null,
  min_seleccion int not null default 0 check (min_seleccion >= 0),
  max_seleccion int not null default 1 check (max_seleccion >= min_seleccion),
  primary key (producto_id, tipo)
);

create table if not exists pedido_item_modificadores (
  id uuid primary key default gen_random_uuid(),
  pedido_item_id uuid not null references pedido_items(id) on delete cascade,
  modificador_id uuid references modificadores_catalogo(id) on delete set null,
  tipo tipo_modificador not null,
  nombre_snapshot text not null,
  cantidad int not null default 1 check (cantidad > 0),
  precio_unitario numeric(12,2) not null default 0 check (precio_unitario >= 0),
  insumo_id uuid references insumos(id) on delete set null,
  cantidad_insumo numeric(12,3),
  unidad_medida_id uuid references unidades_medida(id)
);

create index if not exists idx_pim_pedido_item on pedido_item_modificadores(pedido_item_id);

alter table pedido_item_modificadores enable row level security;

drop policy if exists "pim_select_auth" on pedido_item_modificadores;
create policy "pim_select_auth" on pedido_item_modificadores
  for select to authenticated using (true);

drop policy if exists "pim_write_roles" on pedido_item_modificadores;
create policy "pim_write_roles" on pedido_item_modificadores
  for all to authenticated
  using (auth_rol() in ('admin', 'gerente', 'cajero', 'mesero'))
  with check (auth_rol() in ('admin', 'gerente', 'cajero', 'mesero'));

alter table modificadores_catalogo enable row level security;
drop policy if exists "mod_cat_select" on modificadores_catalogo;
create policy "mod_cat_select" on modificadores_catalogo
  for select to authenticated using (true);
drop policy if exists "mod_cat_admin" on modificadores_catalogo;
create policy "mod_cat_admin" on modificadores_catalogo
  for all to authenticated
  using (auth_rol() in ('admin', 'gerente'))
  with check (auth_rol() in ('admin', 'gerente'));

alter table productos_armado_reglas enable row level security;
drop policy if exists "par_select" on productos_armado_reglas;
create policy "par_select" on productos_armado_reglas
  for select to authenticated using (true);
drop policy if exists "par_admin" on productos_armado_reglas;
create policy "par_admin" on productos_armado_reglas
  for all to authenticated
  using (auth_rol() in ('admin', 'gerente'))
  with check (auth_rol() in ('admin', 'gerente'));

-- ---------------------------------------------------------------------------
-- Descuento / reversa de inventario por modificadores de un ítem
-- ---------------------------------------------------------------------------
create or replace function descontar_inventario_modificadores_item(
  p_pedido_item_id uuid,
  p_cantidad_item numeric,
  p_pedido_id uuid,
  p_usuario_id uuid,
  p_revertir boolean default false
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_cant numeric(12,3);
  v_factor numeric := case when p_revertir then 1 else -1 end;
  v_tipo tipo_movimiento_inventario := case when p_revertir then 'ajuste'::tipo_movimiento_inventario else 'salida_venta'::tipo_movimiento_inventario end;
begin
  for r in
    select
      pim.insumo_id,
      pim.cantidad as cant_mod,
      pim.cantidad_insumo,
      pim.unidad_medida_id
    from pedido_item_modificadores pim
    where pim.pedido_item_id = p_pedido_item_id
      and pim.insumo_id is not null
      and coalesce(pim.cantidad_insumo, 0) > 0
  loop
    v_cant := cantidad_stock_desde_receta(
      r.insumo_id,
      r.cantidad_insumo * r.cant_mod * p_cantidad_item,
      r.unidad_medida_id
    );
    if v_cant = 0 then
      continue;
    end if;

    update insumos
      set stock_actual = stock_actual + (v_factor * v_cant)
      where id = r.insumo_id;

    insert into movimientos_inventario (insumo_id, tipo, cantidad, referencia_id, creado_por, nota)
    values (
      r.insumo_id,
      v_tipo,
      v_factor * v_cant,
      p_pedido_id,
      p_usuario_id,
      case when p_revertir then 'Reversa modificadores poke' else 'Salida por modificadores poke' end
    );
  end loop;
end;
$$;

grant execute on function descontar_inventario_modificadores_item(uuid, numeric, uuid, uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Cobro: usar precio_unitario del ítem (incluye extras) + descontar mods
-- ---------------------------------------------------------------------------
create or replace function crear_comprobante_venta(
  p_pedido_id uuid,
  p_medio_pago text,
  p_monto_recibido numeric
)
returns facturas
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario_id uuid := auth.uid();
  v_factura facturas;
  v_subtotal numeric(12,2) := 0;
  v_total_impuesto numeric(12,2) := 0;
  v_total_servicio numeric(12,2) := 0;
  v_tipo tipo_pedido;
  r record;
begin
  if v_usuario_id is null then
    raise exception 'No autenticado';
  end if;

  select tipo into v_tipo from pedidos where id = p_pedido_id;
  if not found then
    raise exception 'Pedido no encontrado';
  end if;

  insert into facturas (pedido_id, creado_por, estado)
  values (p_pedido_id, v_usuario_id, 'abierta')
  returning * into v_factura;

  for r in
    select
      pi.id as pedido_item_id,
      pi.producto_id,
      pi.cantidad,
      coalesce(pi.precio_unitario, prod.precio_venta) as precio_unitario,
      prod.impuesto_iva_pct
    from pedido_items pi
    join productos prod on prod.id = pi.producto_id
    where pi.pedido_id = p_pedido_id
  loop
    declare
      v_linea_bruto numeric(12,2) := r.cantidad * r.precio_unitario;
      v_linea_impuesto numeric(12,2) := round(
        v_linea_bruto - v_linea_bruto / (1 + r.impuesto_iva_pct / 100),
        2
      );
    begin
      insert into factura_items (
        factura_id, producto_id, cantidad, precio_unitario,
        impuesto_pct, impuesto_monto, monto_total
      ) values (
        v_factura.id, r.producto_id, r.cantidad, r.precio_unitario,
        r.impuesto_iva_pct, v_linea_impuesto, v_linea_bruto
      );

      v_subtotal := v_subtotal + v_linea_bruto;
      v_total_impuesto := v_total_impuesto + v_linea_impuesto;

      perform descontar_inventario_por_venta(r.producto_id, r.cantidad, p_pedido_id, v_usuario_id);
      perform descontar_inventario_modificadores_item(r.pedido_item_id, r.cantidad, p_pedido_id, v_usuario_id, false);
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

  update pedidos set estado = 'cerrado', cerrado_en = now() where id = p_pedido_id;

  return v_factura;
end;
$$;

create or replace function crear_comprobante_venta_pagos(
  p_pedido_id uuid,
  p_pagos jsonb
)
returns facturas
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario_id uuid := auth.uid();
  v_factura facturas;
  v_subtotal numeric(12,2) := 0;
  v_total_impuesto numeric(12,2) := 0;
  v_total_servicio numeric(12,2) := 0;
  v_total numeric(12,2) := 0;
  v_suma_pagos numeric(12,2) := 0;
  v_tipo tipo_pedido;
  v_estado estado_pedido;
  v_item record;
  v_pago jsonb;
begin
  if v_usuario_id is null then
    raise exception 'No autenticado';
  end if;

  select tipo, estado into v_tipo, v_estado from pedidos where id = p_pedido_id for update;
  if not found then
    raise exception 'Pedido no encontrado';
  end if;
  if v_estado in ('cerrado', 'anulado') then
    raise exception 'El pedido ya está cerrado o anulado';
  end if;

  if p_pagos is null or jsonb_typeof(p_pagos) <> 'array' or jsonb_array_length(p_pagos) < 1 then
    raise exception 'Debe indicar al menos un pago';
  end if;

  select coalesce(sum((p->>'monto')::numeric), 0) into v_suma_pagos
  from jsonb_array_elements(p_pagos) p;

  insert into facturas (pedido_id, creado_por, estado)
  values (p_pedido_id, v_usuario_id, 'abierta')
  returning * into v_factura;

  for v_item in
    select
      pi.id as pedido_item_id,
      pi.producto_id,
      pi.cantidad,
      coalesce(pi.precio_unitario, prod.precio_venta) as precio_unitario,
      prod.impuesto_iva_pct
    from pedido_items pi
    join productos prod on prod.id = pi.producto_id
    where pi.pedido_id = p_pedido_id
  loop
    declare
      v_linea_bruto numeric(12,2) := v_item.cantidad * v_item.precio_unitario;
      v_linea_impuesto numeric(12,2) := round(
        v_linea_bruto - v_linea_bruto / (1 + v_item.impuesto_iva_pct / 100),
        2
      );
    begin
      insert into factura_items (
        factura_id, producto_id, cantidad, precio_unitario,
        impuesto_pct, impuesto_monto, monto_total
      ) values (
        v_factura.id, v_item.producto_id, v_item.cantidad, v_item.precio_unitario,
        v_item.impuesto_iva_pct, v_linea_impuesto, v_linea_bruto
      );

      v_subtotal := v_subtotal + v_linea_bruto;
      v_total_impuesto := v_total_impuesto + v_linea_impuesto;

      perform descontar_inventario_por_venta(
        v_item.producto_id, v_item.cantidad, p_pedido_id, v_usuario_id
      );
      perform descontar_inventario_modificadores_item(
        v_item.pedido_item_id, v_item.cantidad, p_pedido_id, v_usuario_id, false
      );
    end;
  end loop;

  if v_tipo = 'salon' then
    v_total_servicio := round(v_subtotal * 0.10, 2);
  end if;

  v_total := v_subtotal + v_total_servicio;

  if v_suma_pagos + 0.009 < v_total then
    raise exception 'La suma de pagos (%) es menor al total (%)', v_suma_pagos, v_total;
  end if;

  update facturas
    set subtotal = v_subtotal,
        total_impuesto = v_total_impuesto,
        total_servicio = v_total_servicio,
        total_comprobante = v_total,
        estado = 'cobrada'
    where id = v_factura.id
    returning * into v_factura;

  for v_pago in select * from jsonb_array_elements(p_pagos)
  loop
    insert into pagos (factura_id, metodo, monto, recibido_por)
    values (
      v_factura.id,
      v_pago->>'metodo',
      (v_pago->>'monto')::numeric,
      v_usuario_id
    );
  end loop;

  update pedidos set estado = 'cerrado', cerrado_en = now() where id = p_pedido_id;

  return v_factura;
end;
$$;

-- Anulación: reversa receta + modificadores por cada ítem del pedido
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
begin
  select * into v_factura from facturas where id = p_factura_id for update;
  if not found then
    raise exception 'Factura no encontrada';
  end if;
  if v_factura.estado = 'anulada' then
    raise exception 'La factura ya está anulada';
  end if;

  for r in
    select pi.id as pedido_item_id, pi.producto_id, pi.cantidad
    from pedido_items pi
    where pi.pedido_id = v_factura.pedido_id
  loop
    perform revertir_inventario_por_venta(r.producto_id, r.cantidad, v_factura.pedido_id, v_usuario_id);
    perform descontar_inventario_modificadores_item(
      r.pedido_item_id, r.cantidad, v_factura.pedido_id, v_usuario_id, true
    );
  end loop;

  update facturas set estado = 'anulada' where id = p_factura_id returning * into v_factura;

  insert into factura_anulaciones (factura_id, motivo, anulado_por)
  values (p_factura_id, p_motivo, v_usuario_id);

  return v_factura;
end;
$$;

-- ---------------------------------------------------------------------------
-- Comandas: incluir detalle de modificadores
-- ---------------------------------------------------------------------------
create or replace function public.generar_comandas_al_enviar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.estado = 'enviado' and old.estado is distinct from 'enviado' then

    insert into comandas (pedido_id, estacion, items)
    select
      new.id,
      'Cocina',
      jsonb_agg(jsonb_build_object(
        'pedido_item_id', pi.id,
        'producto', p.nombre,
        'cantidad', pi.cantidad,
        'notas', pi.notas,
        'modificadores', coalesce((
          select jsonb_agg(
            jsonb_build_object(
              'tipo', pim.tipo,
              'nombre', pim.nombre_snapshot,
              'cantidad', pim.cantidad
            ) order by pim.tipo, pim.nombre_snapshot
          )
          from pedido_item_modificadores pim
          where pim.pedido_item_id = pi.id
        ), '[]'::jsonb)
      ) order by pi.id)
    from pedido_items pi
    join productos p on p.id = pi.producto_id
    where pi.pedido_id = new.id
      and pi.estado_cocina = 'pendiente'
      and not exists (
        select 1
        from comandas c
        cross join lateral jsonb_array_elements(c.items) elem
        where c.pedido_id = new.id
          and c.estado is distinct from 'anulada'
          and (elem->>'pedido_item_id')::uuid = pi.id
      )
    having count(*) > 0;

    update pedido_items
    set estado_cocina = 'en_preparacion'
    where pedido_id = new.id
      and estado_cocina = 'pendiente';

  end if;
  return new;
end;
$$;

create or replace function public.generar_comandas_para_items(p_pedido_id uuid, p_item_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ids uuid[];
begin
  if p_item_ids is null or array_length(p_item_ids, 1) is null then
    return;
  end if;

  select coalesce(array_agg(pi.id), '{}'::uuid[])
  into v_ids
  from pedido_items pi
  where pi.pedido_id = p_pedido_id
    and pi.id = any(p_item_ids)
    and pi.estado_cocina = 'pendiente'
    and not exists (
      select 1
      from comandas c
      cross join lateral jsonb_array_elements(c.items) elem
      where c.pedido_id = p_pedido_id
        and c.estado is distinct from 'anulada'
        and (elem->>'pedido_item_id')::uuid = pi.id
    );

  if v_ids is null or array_length(v_ids, 1) is null then
    return;
  end if;

  insert into comandas (pedido_id, estacion, items)
  select
    p_pedido_id,
    'Cocina',
    jsonb_agg(jsonb_build_object(
      'pedido_item_id', pi.id,
      'producto', p.nombre,
      'cantidad', pi.cantidad,
      'notas', pi.notas,
      'modificadores', coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'tipo', pim.tipo,
            'nombre', pim.nombre_snapshot,
            'cantidad', pim.cantidad
          ) order by pim.tipo, pim.nombre_snapshot
        )
        from pedido_item_modificadores pim
        where pim.pedido_item_id = pi.id
      ), '[]'::jsonb)
    ) order by pi.id)
  from pedido_items pi
  join productos p on p.id = pi.producto_id
  where pi.pedido_id = p_pedido_id
    and pi.id = any(v_ids);

  update pedido_items
  set estado_cocina = 'en_preparacion'
  where id = any(v_ids)
    and estado_cocina = 'pendiente';
end;
$$;

-- ---------------------------------------------------------------------------
-- Marcar pokes + reglas + catálogo (nombres; insumos se enlazan después)
-- ---------------------------------------------------------------------------
update productos
set armado = 'poke'
where activo = true
  and (
    lower(nombre) like '%poke%'
    or exists (
      select 1 from categorias_menu c
      where c.id = productos.categoria_id and lower(c.nombre) = 'poke bowl'
    )
  )
  and lower(nombre) not like 'extra %';

do $$
declare
  v_prod record;
  v_estilo boolean;
begin
  for v_prod in
    select id, lower(nombre) as nom
    from productos
    where armado = 'poke'
  loop
    insert into productos_armado_reglas (producto_id, tipo, min_seleccion, max_seleccion)
    values
      (v_prod.id, 'base', 1, 1),
      (v_prod.id, 'topping', 5, 5),
      (v_prod.id, 'extra_topping', 0, 10),
      (v_prod.id, 'extra_proteina', 0, 5),
      (v_prod.id, 'extra_salsa', 0, 5)
    on conflict (producto_id, tipo) do update
      set min_seleccion = excluded.min_seleccion,
          max_seleccion = excluded.max_seleccion;

    v_estilo := v_prod.nom like '%camar%' or v_prod.nom like '%pollo%' or v_prod.nom like '%vegetariano%';

    if v_estilo then
      insert into productos_armado_reglas (producto_id, tipo, min_seleccion, max_seleccion)
      values (v_prod.id, 'proteina_estilo', 1, 1)
      on conflict (producto_id, tipo) do update
        set min_seleccion = 1, max_seleccion = 1;
    end if;
  end loop;
end;
$$;

-- Catálogo de opciones (sin insumo aún; se puede enlazar en Admin/SQL después)
insert into modificadores_catalogo (nombre, tipo, precio_extra, orden)
select v.nombre, v.tipo::tipo_modificador, v.precio, v.orden
from (values
  -- Bases
  ('Arroz de sushi', 'base', 0, 1),
  ('Arroz tico', 'base', 0, 2),
  -- Toppings incluidos
  ('Zanahoria', 'topping', 0, 10),
  ('Pepino', 'topping', 0, 11),
  ('Lechuga', 'topping', 0, 12),
  ('Aguacate', 'topping', 0, 13),
  ('Maíz dulce', 'topping', 0, 14),
  ('Remolacha', 'topping', 0, 15),
  ('Edamames', 'topping', 0, 16),
  ('Piel de salmón', 'topping', 0, 17),
  ('Cebollino', 'topping', 0, 18),
  ('Cebolla morada o blanca', 'topping', 0, 19),
  ('Cebolla crujiente', 'topping', 0, 20),
  ('Piña', 'topping', 0, 21),
  ('Mango', 'topping', 0, 22),
  ('Chips de camote', 'topping', 0, 23),
  ('Plátano maduro', 'topping', 0, 24),
  ('Alga', 'topping', 0, 25),
  ('Ajonjolí', 'topping', 0, 26),
  ('Jengibre', 'topping', 0, 27),
  ('Wasabi', 'topping', 0, 28),
  -- Estilos proteína (se filtran por producto en app vía solo_para_producto_ids)
  ('Panko', 'proteina_estilo', 0, 40),
  ('Teriyaki', 'proteina_estilo', 0, 41),
  ('Al ajillo', 'proteina_estilo', 0, 42),
  ('Rollos primavera', 'proteina_estilo', 0, 43),
  ('Gyozas', 'proteina_estilo', 0, 44),
  -- Extras de pago
  ('Extra proteína', 'extra_proteina', 1800, 50),
  ('Extra topping', 'extra_topping', 700, 51),
  ('Extra salsa', 'extra_salsa', 500, 52)
) as v(nombre, tipo, precio, orden)
where not exists (
  select 1 from modificadores_catalogo m
  where m.nombre = v.nombre and m.tipo = v.tipo::tipo_modificador
);

-- Vincular estilos a productos específicos
do $$
declare
  v_camaron uuid;
  v_pollo uuid;
  v_veg uuid;
  v_panko_teriyaki uuid[];
begin
  select id into v_camaron from productos where armado = 'poke' and lower(nombre) like '%camar%' limit 1;
  select id into v_pollo from productos where armado = 'poke' and lower(nombre) like '%pollo%' limit 1;
  select id into v_veg from productos where armado = 'poke' and lower(nombre) like '%vegetariano%' limit 1;

  v_panko_teriyaki := array_remove(array[v_camaron, v_pollo], null);

  if cardinality(v_panko_teriyaki) > 0 then
    update modificadores_catalogo
    set solo_para_producto_ids = v_panko_teriyaki
    where tipo = 'proteina_estilo' and nombre in ('Panko', 'Teriyaki');
  end if;

  if v_camaron is not null then
    update modificadores_catalogo
    set solo_para_producto_ids = array[v_camaron]
    where tipo = 'proteina_estilo' and nombre = 'Al ajillo';
  end if;

  if v_veg is not null then
    update modificadores_catalogo
    set solo_para_producto_ids = array[v_veg]
    where tipo = 'proteina_estilo' and nombre in ('Rollos primavera', 'Gyozas');
  end if;
end;
$$;
