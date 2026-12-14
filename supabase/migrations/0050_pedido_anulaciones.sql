-- ============================================================================
-- 0050: Motivo obligatorio al anular un pedido/cuenta (mesa o para llevar)
-- ============================================================================

create table if not exists public.pedido_anulaciones (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references pedidos(id) on delete cascade,
  motivo text not null,
  anulado_por uuid references usuarios(id),
  creado_en timestamptz not null default now()
);

create index if not exists idx_pedido_anulaciones_pedido
  on pedido_anulaciones(pedido_id);

comment on table pedido_anulaciones is
  'Auditoría: motivo por el que se anuló un pedido/cuenta antes de cobrar.';

alter table pedido_anulaciones enable row level security;

drop policy if exists "pedido_anulaciones_staff" on pedido_anulaciones;
create policy "pedido_anulaciones_staff" on pedido_anulaciones
  for all
  using (auth_rol() in ('admin', 'gerente', 'cajero', 'mesero'))
  with check (auth_rol() in ('admin', 'gerente', 'cajero', 'mesero'));
