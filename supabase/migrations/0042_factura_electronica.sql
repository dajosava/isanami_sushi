-- ============================================================================
-- 0042: Flag de factura electrónica (+ IVA 13% al cobro)
-- ============================================================================

alter table facturas
  add column if not exists factura_electronica boolean not null default false;

comment on column facturas.factura_electronica is
  'Si true, al cobro se sumó IVA 13% sobre subtotal+servicio (total_impuesto).';
