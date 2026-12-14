-- ============================================================================
-- 0054: Retiros de efectivo de la caja (dejar ~50 mil, registrar salidas)
-- Se restan del monto esperado del turno, igual que gastos pagados desde caja.
-- ============================================================================

create table if not exists public.retiros_caja (
  id uuid primary key default gen_random_uuid(),
  turno_id uuid not null references turnos_caja(id) on delete cascade,
  monto numeric(12,2) not null check (monto > 0),
  motivo text,
  registrado_por uuid references usuarios(id),
  creado_en timestamptz not null default now()
);

create index if not exists idx_retiros_caja_turno on retiros_caja(turno_id);
create index if not exists idx_retiros_caja_creado on retiros_caja(creado_en);

comment on table retiros_caja is
  'Efectivo retirado de la caja durante un turno (p. ej. dejar solo ~₡50.000).';

alter table retiros_caja enable row level security;

drop policy if exists "retiros_caja_staff" on retiros_caja;
create policy "retiros_caja_staff" on retiros_caja
  for all
  using (auth_rol() in ('admin', 'gerente', 'cajero', 'contador'))
  with check (auth_rol() in ('admin', 'gerente', 'cajero'));

-- Esperado = apertura + efectivo − gastos caja − retiros
create or replace function calcular_monto_esperado_turno(p_turno_id uuid)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_turno turnos_caja;
  v_ingresos numeric(12,2);
  v_egresos numeric(12,2);
  v_retiros numeric(12,2);
  v_hasta timestamptz;
begin
  select * into v_turno from turnos_caja where id = p_turno_id;
  if not found then
    raise exception 'Turno no encontrado';
  end if;

  v_hasta := coalesce(v_turno.cerrado_en, now());

  select coalesce(sum(pg.monto), 0) into v_ingresos
  from pagos pg
  where pg.recibido_por = v_turno.cajero_id
    and pg.metodo in ('efectivo', 'mixto')
    and pg.creado_en >= v_turno.abierto_en
    and pg.creado_en <= v_hasta;

  select coalesce(sum(c.total), 0) into v_egresos
  from compras c
  where c.pagado_desde_caja = true
    and c.pagado_desde_caja_en is not null
    and c.pagado_desde_caja_en >= v_turno.abierto_en
    and c.pagado_desde_caja_en <= v_hasta;

  select coalesce(sum(r.monto), 0) into v_retiros
  from retiros_caja r
  where r.turno_id = v_turno.id;

  return v_turno.monto_apertura + v_ingresos - v_egresos - v_retiros;
end;
$$;

comment on function calcular_monto_esperado_turno(uuid) is
  'Apertura + efectivo/mixto − gastos pagados desde caja − retiros de efectivo del turno.';
