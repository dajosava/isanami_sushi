-- ============================================================================
-- 0043: Compras/gastos pagados con dinero de la caja
-- Se restan del monto esperado del turno para no descuadrar el cierre.
-- ============================================================================

alter table compras
  add column if not exists pagado_desde_caja boolean not null default false;

alter table compras
  add column if not exists pagado_desde_caja_en timestamptz;

comment on column compras.pagado_desde_caja is
  'Si true, el total salió de la caja (efectivo) y debe restarse en el cierre de turno';
comment on column compras.pagado_desde_caja_en is
  'Momento en que salió el efectivo de la caja (para asociarlo al turno abierto)';

create index if not exists idx_compras_pagado_caja
  on compras (pagado_desde_caja_en)
  where pagado_desde_caja = true;

-- Esperado de caja = apertura + efectivo recibido − compras pagadas desde caja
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
  v_hasta timestamptz;
begin
  select * into v_turno from turnos_caja where id = p_turno_id;
  if not found then
    raise exception 'Turno no encontrado';
  end if;

  v_hasta := coalesce(v_turno.cerrado_en, now());

  -- Solo efectivo físico (mixto legado se incluye completo por compatibilidad)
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

  return v_turno.monto_apertura + v_ingresos - v_egresos;
end;
$$;
