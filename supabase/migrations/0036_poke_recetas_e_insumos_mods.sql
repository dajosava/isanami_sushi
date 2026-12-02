-- ============================================================================
-- 0036: Inventario poke listo
--  - Recetas de poke = solo proteína fija (base/toppings van por modificadores)
--  - Enlazar modificadores_catalogo → insumos + cantidades
--  - Desactivar productos sueltos "Extra … poke" (ya van como mods de pago)
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Insumos faltantes para armado
-- ---------------------------------------------------------------------------
insert into insumos (nombre, unidad_medida_id, stock_actual, stock_minimo)
select
  'Arroz tico',
  (select id from unidades_medida where abreviatura = 'g' limit 1),
  0,
  0
where not exists (
  select 1 from insumos where lower(nombre) = 'arroz tico'
);

insert into insumos (nombre, unidad_medida_id, stock_actual, stock_minimo)
select
  'Cebolla crujiente',
  (select id from unidades_medida where abreviatura = 'u' limit 1),
  0,
  0
where not exists (
  select 1 from insumos where lower(nombre) = 'cebolla crujiente'
);

-- ---------------------------------------------------------------------------
-- Helper: enlazar modificador por nombre/tipo a insumo
-- ---------------------------------------------------------------------------
create or replace function _tmp_link_mod(
  p_mod_nombre text,
  p_mod_tipo tipo_modificador,
  p_insumo_nombre text,
  p_cantidad numeric,
  p_um_abrev text
) returns void
language plpgsql
as $$
declare
  v_insumo_id uuid;
  v_um_id uuid;
begin
  select id into v_insumo_id
  from insumos
  where lower(nombre) = lower(p_insumo_nombre)
  limit 1;

  if v_insumo_id is null then
    raise notice 'Sin insumo para mod % (%) → buscó "%"', p_mod_nombre, p_mod_tipo, p_insumo_nombre;
    return;
  end if;

  select id into v_um_id
  from unidades_medida
  where lower(abreviatura) = lower(p_um_abrev)
  limit 1;

  if v_um_id is null then
    select unidad_medida_id into v_um_id from insumos where id = v_insumo_id;
  end if;

  update modificadores_catalogo
  set
    insumo_id = v_insumo_id,
    cantidad_insumo = p_cantidad,
    unidad_medida_id = v_um_id
  where tipo = p_mod_tipo
    and lower(nombre) = lower(p_mod_nombre);
end;
$$;

-- Bases (porción típica de bowl)
select _tmp_link_mod('Arroz de sushi', 'base', 'Arroz de sushi', 200, 'g');
select _tmp_link_mod('Arroz tico', 'base', 'Arroz tico', 200, 'g');

-- Toppings (1 porción / gramos según stock del insumo)
select _tmp_link_mod('Zanahoria', 'topping', 'Zanahoria', 1, 'porc');
select _tmp_link_mod('Pepino', 'topping', 'Pepino', 1, 'porc');
select _tmp_link_mod('Lechuga', 'topping', 'Lechuga', 1, 'porc');
select _tmp_link_mod('Aguacate', 'topping', 'Aguacate', 40, 'g');
select _tmp_link_mod('Maíz dulce', 'topping', 'Maíz dulce', 1, 'porc');
select _tmp_link_mod('Remolacha', 'topping', 'Remolacha', 1, 'porc');
select _tmp_link_mod('Edamames', 'topping', 'Edamames frijoles', 1, 'porc');
select _tmp_link_mod('Piel de salmón', 'topping', 'Piel de salmón', 1, 'porc');
select _tmp_link_mod('Cebollino', 'topping', 'Cebollino', 1, 'porc');
select _tmp_link_mod('Cebolla morada o blanca', 'topping', 'Cebolla morada', 1, 'porc');
select _tmp_link_mod('Cebolla crujiente', 'topping', 'Cebolla crujiente', 1, 'porc');
select _tmp_link_mod('Piña', 'topping', 'Piña', 1, 'porc');
select _tmp_link_mod('Mango', 'topping', 'Mango', 1, 'porc');
select _tmp_link_mod('Chips de camote', 'topping', 'Camote', 1, 'porc');
select _tmp_link_mod('Plátano maduro', 'topping', 'Plátanos maduros', 1, 'porc');
select _tmp_link_mod('Alga', 'topping', 'Algas', 1, 'porc');
select _tmp_link_mod('Ajonjolí', 'topping', 'Ajonjolí blanco', 1, 'porc');
select _tmp_link_mod('Jengibre', 'topping', 'Jengibre rosado', 1, 'porc');
select _tmp_link_mod('Wasabi', 'topping', 'Wasabi', 1, 'porc');

-- Estilos de proteína (insumo del acabado, no la proteína del bowl)
select _tmp_link_mod('Panko', 'proteina_estilo', 'Panko', 1, 'porc');
select _tmp_link_mod('Rollos primavera', 'proteina_estilo', 'Spring rolls', 2, 'u');
select _tmp_link_mod('Gyozas', 'proteina_estilo', 'Gyozas de vegetales', 3, 'u');
-- Teriyaki / Al ajillo: sin insumo dedicado aún (solo etiqueta de cocina)

-- Extra topping / Extra proteína / Extra salsa: precio únicamente.
-- El extra topping concreto lleva el insumo del topping elegido en el armado.
-- Extra proteína depende del poke (se puede afinar después por producto).

drop function if exists _tmp_link_mod(text, tipo_modificador, text, numeric, text);

-- ---------------------------------------------------------------------------
-- Recetas poke: solo proteína fija (borrar lo demás del producto armado=poke)
-- ---------------------------------------------------------------------------
delete from recetas r
using productos p
where r.producto_id = p.id
  and p.armado = 'poke';

-- Helper insert receta por nombres
create or replace function _tmp_poke_receta(
  p_producto text,
  p_insumo text,
  p_cantidad numeric,
  p_um text
) returns void
language plpgsql
as $$
declare
  v_prod uuid;
  v_insumo uuid;
  v_um uuid;
begin
  select id into v_prod
  from productos
  where armado = 'poke' and lower(nombre) = lower(p_producto)
  limit 1;

  select id into v_insumo
  from insumos
  where lower(nombre) = lower(p_insumo)
  limit 1;

  select id into v_um
  from unidades_medida
  where lower(abreviatura) = lower(p_um)
  limit 1;

  if v_prod is null or v_insumo is null or v_um is null then
    raise notice 'Receta poke omitida: % + % (% / % / %)',
      p_producto, p_insumo, v_prod, v_insumo, v_um;
    return;
  end if;

  insert into recetas (producto_id, insumo_id, cantidad_requerida, unidad_medida_id)
  values (v_prod, v_insumo, p_cantidad, v_um)
  on conflict (producto_id, insumo_id) do update
    set cantidad_requerida = excluded.cantidad_requerida,
        unidad_medida_id = excluded.unidad_medida_id;
end;
$$;

-- Porciones alineadas a rolls spicy (~90 g proteína; camarón en unidades con peso_promedio)
select _tmp_poke_receta('Camarón poke', 'Camarones', 10, 'u');
select _tmp_poke_receta('Pollo poke', 'Pollo', 90, 'g');
select _tmp_poke_receta('Salmon poke', 'Salmon', 90, 'g');
select _tmp_poke_receta('Tuna poke', 'Atun', 90, 'g');
select _tmp_poke_receta('Isanami poke', 'Salmon', 60, 'g');
select _tmp_poke_receta('Isanami poke', 'Atun', 60, 'g');
select _tmp_poke_receta('Vegetariano poke', 'Tofu', 1, 'u');

drop function if exists _tmp_poke_receta(text, text, numeric, text);

-- ---------------------------------------------------------------------------
-- Menú: desactivar extras sueltos (ahora son modificadores de pago)
-- ---------------------------------------------------------------------------
update productos
set activo = false
where lower(nombre) in (
  'extra topping poke',
  'extra salsa poke',
  'extra proteína poke',
  'extra proteina poke'
);

comment on column productos.armado is
  'Si es poke: receta = proteína fija; base/toppings/estilo/extras = modificadores_catalogo al pedir.';
