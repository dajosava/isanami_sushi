-- ============================================================================
-- 0059: Permitir eliminar un usuario sin borrar su historial
-- pedidos.mesero_id y turnos_caja.cajero_id eran obligatorios y bloqueaban el
-- borrado. El resto de referencias a usuarios también impedían eliminar la cuenta.
-- Al eliminar, esas referencias quedan vacías y los pedidos, cobros y cierres
-- se conservan.
-- ============================================================================

do $$
declare
  r record;
begin
  for r in
    select
      rel.relname as table_name,
      con.conname as constraint_name,
      att.attname as column_name,
      att.attnotnull as is_not_null
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace n on n.oid = rel.relnamespace
    join lateral unnest(con.conkey) with ordinality as cols(attnum, ord) on true
    join pg_attribute att on att.attrelid = rel.oid and att.attnum = cols.attnum
    where con.contype = 'f'
      and n.nspname = 'public'
      and con.confrelid = 'public.usuarios'::regclass
      and coalesce(array_length(con.conkey, 1), 0) = 1
  loop
    -- La asistencia de esa persona se borra con la cuenta.
    if r.table_name = 'planilla_registros' and r.column_name = 'usuario_id' then
      continue;
    end if;

    execute format('alter table public.%I drop constraint %I', r.table_name, r.constraint_name);

    if r.is_not_null then
      execute format(
        'alter table public.%I alter column %I drop not null',
        r.table_name,
        r.column_name
      );
    end if;

    execute format(
      'alter table public.%I add constraint %I foreign key (%I) references public.usuarios(id) on delete set null',
      r.table_name,
      r.constraint_name,
      r.column_name
    );
  end loop;
end $$;
