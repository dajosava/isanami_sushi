-- ============================================================================
-- 0053: Módulo Asistencia (marcado entrada/salida) para todos los usuarios
-- ============================================================================

-- Agregar 'asistencia' a quien aún no lo tenga
update public.usuarios
set modulos_acceso = array_append(modulos_acceso, 'asistencia')
where not ('asistencia' = any (coalesce(modulos_acceso, '{}'::text[])));

comment on column public.usuarios.modulos_acceso is
  'Módulos del menú permitidos. asistencia y acerca suelen estar para todo el personal.';
