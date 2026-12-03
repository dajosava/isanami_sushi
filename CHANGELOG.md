# Changelog

Todos los cambios notables del proyecto Isanami Sushi.

## v1.0.1 — 2026-10-14

### Cocina — impresión en papel
- Al **enviar a cocina** (o al agregar ítems a un pedido ya enviado) se imprime automáticamente la comanda en papel térmico (mesa / para llevar, productos y modificadores de poke). El panel digital de cocina queda opcional.

### Pedidos — Poke bowl (modificadores)
- Armado estructurado: catálogo de bases, toppings, estilos de proteína y extras de pago (₡700 / ₡1800 / ₡500).
- En mesa/para llevar, al elegir un poke se abre el asistente (1 base + 5 toppings + estilo si aplica).
- Se guardan líneas en `pedido_item_modificadores` y el `precio_unitario` del ítem incluye extras.
- Al cobrar se descuenta la receta base + cada modificador con insumo; cocina ve la lista clara (no solo nota libre).
- Migración `0035_poke_modificadores.sql` (aplicar en Supabase).
- Inventario poke: recetas solo con proteína fija; modificadores enlazados a insumos; productos “Extra … poke” desactivados del menú. Migración `0036_poke_recetas_e_insumos_mods.sql` (aplicar en Supabase).

### UI / estilos
- Fondo del dashboard cubre toda la altura del contenido (sin corte de tono al hacer scroll).
- Paneles/tarjetas con altura uniforme en grids: cuerpo crema con `flex: 1` (recetas, cocina, ventas, analítica, mesas, cierres).
- Tokens estructurales en CSS (`--radius-panel`, `--panel-body-bg`, `--space-grid`, etc.).

### Sistema
- Nueva página **Acerca de** (`/acerca`) al final del menú, visible para todos los roles: versión, fecha del último despliegue, compilación y desarrollador (David Salazar Valverde).
- La versión se toma de `package.json` y la fecha de despliegue se fija al compilar (`next.config.mjs`).

### Inventario
- **Peso promedio (g/u)** en insumos (ej. camarones): stock en gramos, recetas en unidades; al cobrar se descuenta `unidades × peso_promedio`. Conteo físico semanal con nota en el historial. Migración `0034_peso_promedio_unidad.sql`.
- Nueva unidad de medida **porción** (`porc`) para insumos, recetas y compras (carnes y otros porcionados). Migración `0033_unidad_porcion.sql`.
- La edición en el listado de insumos permite modificar el **stock actual** además del stock mínimo, con confirmación que muestra la diferencia. Cada cambio de stock queda registrado como movimiento tipo `ajuste`.
- Migración `0032_ajustar_stock_insumo.sql` (RPC `ajustar_stock_insumo`).
- Nueva columna **Unidad** en el listado; la edición permite cambiar la unidad de medida del insumo (con confirmación).
- **Buscador** en el encabezado del listado de insumos: filtra por nombre al escribir (sin distinguir mayúsculas ni tildes).
- Botón **Agregar al menú** en insumos: crea el producto (mismo nombre) en la categoría **Gaseosas** + receta 1:1 para que al vender se descuente stock. Columna “Menú” indica si ya está vinculado.
- Script SQL `supabase/scripts/match_bebidas_menu.sql`: crea categoría **Gaseosas**, vincula Coca cero, Coca regular, Fanta naranja, Fresa, Fresca y Gin (₡1.200), y desactiva la “Gaseosa” genérica.

### Ventas — impresión térmica
- Ticket ajustado al ancho del papel de 80 mm, centrado y sin la barra superior (menú, kanji, Salir) ni el menú lateral en la impresión.

### Mesas
- El admin puede **eliminar mesas**; los campos para agregar mesas muestran sus placeholders correctamente (incluye campo de zona).

### Contabilidad
- Los montos de **abrir turno** y **cerrar caja** muestran el placeholder en lugar de un 0.

### Documentación
- Guía para el cliente con la explicación de cada módulo (`docs/guia-modulos-cliente.html`, imprimible a PDF).

## 2026-09-21

### Inventario
- Los insumos se pueden **eliminar** desde el listado (admin/gerente). Bloqueado si está en recetas o en compras; limpia movimientos asociados.
- Migración `0031_movimientos_delete_insumo.sql`.

### Contabilidad — reportes contador
- **Reporte mensual** (`/contabilidad/reportes/mensual`): ventas, IVA cobrado, compras, IVA 13%/1% pagado, diferencia aproximada Hacienda.
- **Reporte anual** (`/contabilidad/reportes/anual`): ventas, compras (mercadería), gastos operativos, salarios estimados (planilla), ganancia aproximada.
- Hub en `/contabilidad/reportes`; cierres diarios en `/contabilidad/reportes/cierres`.
- Export CSV: `GET /api/exportar/contabilidad?tipo=mensual|anual&anio=&mes=`.
- Migración `0030_contabilidad_reportes_contador.sql` (RPCs `reporte_contador_mensual`, `reporte_contador_anual`).

### Planilla
- Resumen de pago incluye **todos los colaboradores activos** (0 h si no hay registros) para admin, gerente y contador.
- Exportación **CSV**: resumen (horas, tarifas, pago estimado) y detalle (entrada/salida por día).
- API `GET /api/exportar/planilla?desde=&hasta=&tipo=resumen|detalle`.

### Compras y gastos
- Facturas con **proveedor, fecha editable, nº de factura, subtotal, IVA (13% / 1% / exento) y total**.
- **Clasificación del gasto**: mercadería, limpieza, publicidad, alquiler, servicios públicos, mantenimiento, otros.
- Gastos no mercadería: concepto + monto (sin líneas de inventario).
- Mercadería: sigue sumando stock al registrar insumos.
- Migración `0029_compras_gastos.sql`.

## 2026-09-20

### Ventas (antes Facturación)
- Renombrado el módulo **Facturación** a **Ventas** (`/ventas`); las rutas `/facturacion` redirigen a `/ventas`.
- Filtro por fechas con atajos **Hoy / Semana / Mes / Año** y rango personalizado.
- Resumen del periodo: totales (ventas, órdenes, ticket, IVA), medios de pago y productos más/menos vendidos (RPCs de analítica).
- Migración `0027_analytics_access_cajero.sql`: el cajero puede consultar esas RPCs para el resumen operativo.

### Inventario
- Panel de alertas de stock (negativo / sin stock / reabastecer), listado ordenado por riesgo y badges.
- Edición rápida de **stock mínimo** en el listado de insumos.
- Banner y priorización de productos activos **sin receta**.
- Nota en Compras: el stock sube al comprar; el descuento es al **cobrar** según receta.
- Formulario de recetas con **varias líneas** de ingredientes (agregar/quitar) y guardado en lote.
- Etiquetas y opciones “Selecciona…” en el formulario de recetas.
- Compras: proveedor e insumo como **texto libre** (crea catálogo si es nuevo); cada línea guarda **unidad de medida** (kg, g, l, paquete…).
- Migración `0028_compras_unidad_medida.sql`.

### Formularios (UX)
- Placeholders y/o etiquetas en campos de entrada en login, menú, usuarios, mesas, config, inventario, ventas/cobro, pedidos, planilla y caja.

### Contabilidad / Analítica (contexto previo del ciclo)
- Base lista para reportes IVA/renta; compras ya guardan subtotal/IVA/categoría (reportes contables pendientes).

### Migraciones relevantes
- `0025` cobro dividido (comprobante multi-pago).
- `0026` una comanda por envío (cocina sin partir por categoría).
- `0027` acceso analítica para cajero.
- `0028` unidad de medida en líneas de compra (+ paquete/caja/libra).
- `0029` compras/gastos: subtotal, IVA, categoría y concepto.
- `0030` reportes contador mensual/anual (RPC).
- `0031` DELETE en movimientos_inventario (admin/gerente, al eliminar insumos).
