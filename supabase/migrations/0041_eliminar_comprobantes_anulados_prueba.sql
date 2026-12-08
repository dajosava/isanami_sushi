-- ============================================================================
-- 0041: Eliminar comprobantes anulados de prueba (ISN-000004 … ISN-000011)
-- Borra en cascada: factura_items, pagos, factura_anulaciones
-- ============================================================================

delete from facturas
where estado = 'anulada'
  and numero_comprobante in (
    'ISN-000004',
    'ISN-000005',
    'ISN-000006',
    'ISN-000007',
    'ISN-000008',
    'ISN-000009',
    'ISN-000010',
    'ISN-000011'
  );
