-- ============================================================================
-- 0045: Cierre diario con PDF (metadatos) + fecha en zona Costa Rica
-- ============================================================================

alter table cierres_diarios
  add column if not exists pdf_path text,
  add column if not exists pdf_url text,
  add column if not exists correo_enviado_a text,
  add column if not exists correo_enviado_en timestamptz,
  add column if not exists correo_error text;

comment on column cierres_diarios.pdf_path is 'Ruta del PDF en Storage (bucket cierres-diarios).';
comment on column cierres_diarios.pdf_url is 'URL firmada o pública del PDF del cierre.';
comment on column cierres_diarios.correo_enviado_a is 'Destinatario del correo con el PDF.';
comment on column cierres_diarios.correo_enviado_en is 'Momento en que se envió el correo.';
comment on column cierres_diarios.correo_error is 'Último error al enviar el correo, si aplica.';

-- Recalcular totales del día en America/Costa_Rica (no UTC del servidor)
create or replace function generar_cierre_diario(p_fecha date)
returns cierres_diarios
language plpgsql
security definer
as $$
declare
  v_cierre cierres_diarios;
begin
  insert into cierres_diarios (
    fecha, total_ventas, total_iva, total_efectivo, total_tarjeta,
    total_sinpe, total_facturado, total_anulado, generado_por
  )
  select
    p_fecha,
    coalesce(sum(f.total_comprobante) filter (where f.estado = 'cobrada'), 0),
    coalesce(sum(f.total_impuesto) filter (where f.estado = 'cobrada'), 0),
    coalesce(sum(pg.monto) filter (where pg.metodo = 'efectivo'), 0),
    coalesce(sum(pg.monto) filter (where pg.metodo = 'tarjeta'), 0),
    coalesce(sum(pg.monto) filter (where pg.metodo = 'sinpe'), 0),
    count(*) filter (where f.estado = 'cobrada'),
    count(*) filter (where f.estado = 'anulada'),
    auth.uid()
  from facturas f
  left join pagos pg on pg.factura_id = f.id
  where (f.fecha_emision at time zone 'America/Costa_Rica')::date = p_fecha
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

-- Bucket privado para PDFs de cierre (idempotente)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'cierres-diarios',
  'cierres-diarios',
  false,
  10485760,
  array['application/pdf']::text[]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "cierres_pdf_select_roles" on storage.objects;
create policy "cierres_pdf_select_roles" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'cierres-diarios'
    and auth_rol() in ('admin', 'gerente', 'contador', 'cajero')
  );

drop policy if exists "cierres_pdf_insert_roles" on storage.objects;
create policy "cierres_pdf_insert_roles" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'cierres-diarios'
    and auth_rol() in ('admin', 'gerente', 'contador', 'cajero')
  );

drop policy if exists "cierres_pdf_update_roles" on storage.objects;
create policy "cierres_pdf_update_roles" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'cierres-diarios'
    and auth_rol() in ('admin', 'gerente', 'contador', 'cajero')
  )
  with check (
    bucket_id = 'cierres-diarios'
    and auth_rol() in ('admin', 'gerente', 'contador', 'cajero')
  );
