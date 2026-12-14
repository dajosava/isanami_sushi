-- ============================================================================
-- 0052: Acceso a módulos del app por usuario (asignable por el admin)
-- ============================================================================

alter table public.usuarios
  add column if not exists modulos_acceso text[] not null default '{}';

comment on column public.usuarios.modulos_acceso is
  'Módulos del menú permitidos (pedidos, cocina, ventas…). Vacío = usar defaults del rol hasta backfill.';

-- Backfill según rol actual
update public.usuarios set modulos_acceso = array[
  'pedidos','cocina','ventas','planilla','inventario','compras',
  'contabilidad','analitica','usuarios','mesas','menu','configuracion','acerca'
]::text[]
where rol = 'admin' and (modulos_acceso is null or cardinality(modulos_acceso) = 0);

update public.usuarios set modulos_acceso = array[
  'pedidos','cocina','ventas','planilla','inventario','compras',
  'contabilidad','analitica','mesas','acerca'
]::text[]
where rol = 'gerente' and (modulos_acceso is null or cardinality(modulos_acceso) = 0);

update public.usuarios set modulos_acceso = array[
  'pedidos','ventas','planilla','contabilidad','acerca'
]::text[]
where rol = 'cajero' and (modulos_acceso is null or cardinality(modulos_acceso) = 0);

update public.usuarios set modulos_acceso = array['pedidos','planilla','acerca']::text[]
where rol = 'mesero' and (modulos_acceso is null or cardinality(modulos_acceso) = 0);

update public.usuarios set modulos_acceso = array['cocina','planilla','acerca']::text[]
where rol = 'cocina' and (modulos_acceso is null or cardinality(modulos_acceso) = 0);

update public.usuarios set modulos_acceso = array[
  'contabilidad','analitica','planilla','acerca'
]::text[]
where rol = 'contador' and (modulos_acceso is null or cardinality(modulos_acceso) = 0);
