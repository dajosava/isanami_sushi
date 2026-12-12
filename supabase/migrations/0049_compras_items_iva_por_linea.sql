-- IVA por ítem de compra (una misma factura puede mezclar 0 / 1 / 13 %).

alter table compras_items
  add column if not exists impuesto_iva_pct numeric(5,2) not null default 13;

alter table compras_items
  drop constraint if exists compras_items_impuesto_iva_pct_check;

alter table compras_items
  add constraint compras_items_impuesto_iva_pct_check
  check (impuesto_iva_pct in (0, 1, 13));

update compras_items ci
set impuesto_iva_pct = coalesce(c.impuesto_iva_pct, 13)
from compras c
where c.id = ci.compra_id;

comment on column compras_items.impuesto_iva_pct is
  'Tasa IVA del ítem: 0 (exento), 1 o 13. Independiente de otros ítems de la misma factura.';
