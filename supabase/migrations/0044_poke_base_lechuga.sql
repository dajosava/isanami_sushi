-- ============================================================================
-- 0044: Agregar Lechuga como base de poke (además de arroz sushi / arroz tico)
-- ============================================================================

insert into modificadores_catalogo (nombre, tipo, precio_extra, orden)
select 'Lechuga', 'base', 0, 3
where not exists (
  select 1
  from modificadores_catalogo m
  where m.tipo = 'base'
    and lower(m.nombre) = 'lechuga'
);

-- Enlazar al mismo insumo que el topping Lechuga (porción)
update modificadores_catalogo m
set
  insumo_id = i.id,
  cantidad_insumo = coalesce(m.cantidad_insumo, 1),
  unidad_medida_id = coalesce(
    m.unidad_medida_id,
    i.unidad_medida_id,
    (select id from unidades_medida where lower(abreviatura) = 'porc' limit 1)
  )
from insumos i
where m.tipo = 'base'
  and lower(m.nombre) = 'lechuga'
  and lower(i.nombre) = 'lechuga'
  and (m.insumo_id is distinct from i.id or m.insumo_id is null);
