-- ============================================================================
-- 0055: Módulo Gestión Administrativa (caja: abrir/cerrar, retiros, cierre diario)
-- Acceso por defecto para todo el personal (como asistencia).
-- ============================================================================

update public.usuarios
set modulos_acceso = array_append(modulos_acceso, 'gestion-administrativa')
where not ('gestion-administrativa' = any (coalesce(modulos_acceso, '{}'::text[])));

comment on column public.usuarios.modulos_acceso is
  'Módulos del menú permitidos. asistencia, gestion-administrativa y acerca suelen estar para todo el personal.';
