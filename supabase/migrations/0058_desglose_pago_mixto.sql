-- ============================================================================
-- 0058: Guardar cómo se compone un cobro mixto (efectivo / tarjeta / SINPE)
-- pagos solo tenía permiso de lectura, así que el desglose del cobro no se
-- llegaba a guardar y el pago quedaba como un solo renglón "mixto".
-- ============================================================================

create or replace function guardar_desglose_pago_mixto(
  p_factura_id uuid,
  p_partes jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_medio medio_pago;
  v_parte jsonb;
  v_metodo text;
  v_monto numeric(12,2);
  v_partes int := 0;
  v_usuario uuid := auth.uid();
begin
  if v_usuario is null then
    raise exception 'No autenticado';
  end if;

  if auth_rol() not in ('admin', 'gerente', 'cajero') then
    raise exception 'Sin permiso para registrar el desglose del pago mixto';
  end if;

  select medio_pago
    into v_medio
  from facturas
  where id = p_factura_id;

  if not found then
    raise exception 'Comprobante no encontrado';
  end if;

  if v_medio <> 'mixto' then
    raise exception 'El comprobante no es un pago mixto';
  end if;

  if p_partes is null or jsonb_typeof(p_partes) <> 'array' or jsonb_array_length(p_partes) < 2 then
    raise exception 'El pago mixto necesita al menos dos medios';
  end if;

  delete from pagos where factura_id = p_factura_id;

  for v_parte in
    select value from jsonb_array_elements(p_partes)
  loop
    v_metodo := v_parte->>'metodo';
    v_monto := round(coalesce((v_parte->>'monto')::numeric, 0), 2);

    if v_metodo not in ('efectivo', 'tarjeta', 'sinpe') or v_monto <= 0 then
      raise exception 'Parte de pago mixto inválida';
    end if;

    insert into pagos (factura_id, metodo, monto, recibido_por)
    values (p_factura_id, v_metodo::medio_pago, v_monto, v_usuario);

    v_partes := v_partes + 1;
  end loop;

  if v_partes < 2 then
    raise exception 'El pago mixto necesita al menos dos medios';
  end if;
end;
$$;

comment on function guardar_desglose_pago_mixto(uuid, jsonb) is
  'Reemplaza el pago mixto de un comprobante por sus partes en efectivo, tarjeta y SINPE.';

grant execute on function guardar_desglose_pago_mixto(uuid, jsonb) to authenticated;
