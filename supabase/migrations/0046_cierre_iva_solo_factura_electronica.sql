-- ============================================================================
-- 0046: IVA del cierre diario solo de factura electrónica (checkbox al cobrar)
-- ============================================================================

create or replace function generar_cierre_diario(p_fecha date)
returns cierres_diarios
language plpgsql
security definer
as $$
declare
  v_cierre cierres_diarios;
  v_total_ventas numeric(12,2);
  v_total_iva numeric(12,2);
  v_total_efectivo numeric(12,2);
  v_total_tarjeta numeric(12,2);
  v_total_sinpe numeric(12,2);
  v_total_facturado int;
  v_total_anulado int;
begin
  -- Totales de facturas (sin join a pagos, para no duplicar por cobro mixto)
  select
    coalesce(sum(f.total_comprobante) filter (where f.estado = 'cobrada'), 0),
    coalesce(
      sum(f.total_impuesto) filter (
        where f.estado = 'cobrada'
          and f.factura_electronica = true
          and f.total_impuesto > 0
      ),
      0
    ),
    count(*) filter (where f.estado = 'cobrada'),
    count(*) filter (where f.estado = 'anulada')
  into v_total_ventas, v_total_iva, v_total_facturado, v_total_anulado
  from facturas f
  where (f.fecha_emision at time zone 'America/Costa_Rica')::date = p_fecha;

  -- Pagos del día (por método)
  select
    coalesce(sum(pg.monto) filter (where pg.metodo = 'efectivo'), 0),
    coalesce(sum(pg.monto) filter (where pg.metodo = 'tarjeta'), 0),
    coalesce(sum(pg.monto) filter (where pg.metodo = 'sinpe'), 0)
  into v_total_efectivo, v_total_tarjeta, v_total_sinpe
  from pagos pg
  join facturas f on f.id = pg.factura_id
  where (f.fecha_emision at time zone 'America/Costa_Rica')::date = p_fecha
    and f.estado = 'cobrada';

  insert into cierres_diarios (
    fecha, total_ventas, total_iva, total_efectivo, total_tarjeta,
    total_sinpe, total_facturado, total_anulado, generado_por
  )
  values (
    p_fecha,
    v_total_ventas,
    v_total_iva,
    v_total_efectivo,
    v_total_tarjeta,
    v_total_sinpe,
    v_total_facturado,
    v_total_anulado,
    auth.uid()
  )
  on conflict (fecha) do update set
    total_ventas = excluded.total_ventas,
    total_iva = excluded.total_iva,
    total_efectivo = excluded.total_efectivo,
    total_tarjeta = excluded.total_tarjeta,
    total_sinpe = excluded.total_sinpe,
    total_facturado = excluded.total_facturado,
    total_anulado = excluded.total_anulado,
    generado_en = now(),
    generado_por = excluded.generado_por
  returning * into v_cierre;

  return v_cierre;
end;
$$;

comment on function generar_cierre_diario(date) is
  'Consolida el día. total_iva solo suma total_impuesto de cobradas con factura_electronica=true (checkbox al cobrar).';
