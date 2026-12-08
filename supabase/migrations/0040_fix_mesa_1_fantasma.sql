-- ============================================================================
-- 0040: Liberar mesa 1 (u otras) ocupadas sin pedido activo con productos
-- ============================================================================

-- Cerrar pedidos activos sin ítems (fantasmas tras anular en ventas)
update pedidos p
set estado = 'cerrado',
    cerrado_en = coalesce(p.cerrado_en, now())
where p.estado in ('abierto', 'enviado', 'en_preparacion', 'servido')
  and p.mesa_id is not null
  and not exists (
    select 1 from pedido_items pi where pi.pedido_id = p.id
  );

-- Liberar mesas sin pedido activo
update mesas m
set estado = 'libre'
where m.estado in ('ocupada', 'en_cuenta')
  and not exists (
    select 1
    from pedidos p
    where p.mesa_id = m.id
      and p.estado in ('abierto', 'enviado', 'en_preparacion', 'servido')
  );

-- Forzar mesa número 1 libre (caso reportado)
update mesas
set estado = 'libre'
where numero = 1;
