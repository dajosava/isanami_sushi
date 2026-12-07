-- ============================================================================
-- 0038: Liberar mesas ocupadas sin pedido activo
-- ============================================================================

update mesas m
set estado = 'libre'
where m.estado in ('ocupada', 'en_cuenta')
  and not exists (
    select 1
    from pedidos p
    where p.mesa_id = m.id
      and p.estado in ('abierto', 'enviado', 'en_preparacion', 'servido')
  );

-- Asegurar que pedidos activos dejen la mesa ocupada
update mesas m
set estado = 'ocupada'
where m.estado = 'libre'
  and exists (
    select 1
    from pedidos p
    where p.mesa_id = m.id
      and p.estado in ('abierto', 'enviado', 'en_preparacion', 'servido')
  );
