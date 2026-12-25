# Versiones de SaaS Gestión

Formato **SaaS Gestión vMAYOR.MENOR.ARREGLO** (D-096). La versión publicada está en `apps/panel/lib/marca.ts` (`MARCA.version`) y se ve al pie de cada pantalla.

- **v1.0**: puesta en marcha de Mística en producción (corte del 11/12/2026).
- Cada **lote** de correcciones publicado sube el número del medio: v1.1, v1.2…
- Un **arreglo urgente** entre lotes sube el último número: v1.5.1, v1.5.2…
- El número de adelante (v2.0) se reserva para un salto grande, por ejemplo abrir el sistema a otros comercios.
- Al publicar un lote: subir `MARCA.version`, agregar la fila de abajo y anotar las migraciones que hay que aplicar en producción.

| Versión | Fecha | Qué trajo | PR | Migraciones |
|---|---|---|---|---|
| v1.0 | 11/12/2026 | Mística en producción con los datos del prototipo | #74 | — |
| v1.1 | 11/12/2026 | Cajas, ajustes de cajas y categoría de clientes | #75 | — |
| v1.2 | 14/12/2026 | Producción de Primal, IVA como costo, pedidos, producción y venta | #76, #77 | 0040–0043 |
| v1.3 | 15/12/2026 | Factura B con costo final, stock en «Editar», IVA solo en la factura, elaboración en emergente | #79–#81 | — |
| v1.4 | 16/12/2026 | Estadísticas por tema, recargo, descuento por total en compras, ajustes del Inicio | #82 | 0044, 0045 |
| v1.5 | 21/12/2026 | Historial completo del cliente, crédito por mercadería a retirar, recibos y órdenes de pago en emergente, caja por defecto por medio de pago, número de versión al pie | #84–#87 | 0046 (aplicada en Neon el 21/12) |
| v1.6 | 23/12/2026 | Rentabilidad sin IVA escondido (monotributo con IVA como costo y aviso en la ficha), casilla «Compuesto» (receta y elaboración solo en compuestos), «Descripción» del producto con enlaces, también en el importador | #88 | 0047 (aplicada en Neon el 23/12) |
| v2.0 | 23/12/2026 | Venta sin guardado automático (se guarda al cerrar, dejar abierta o guardar como pedido), receta plegable y editable solo desde «Editar», stock de la ficha solo desde «Editar», cuentas gratuitas de prueba para otros comercios (alta abierta en producción, con cajas y medios listos) | #90, #91 | — |
| v2.1 | 23/12/2026 | Panel de la plataforma (comercios, uso y datos, consultas, comunicados), Soporte y Novedades en cada comercio | #93 | 0048 (aplicada en Neon el 24/12) |
| v2.2 | 24/12/2026 | Plataforma: ordenar comercios, suspender y dar de baja (reversible), ficha de cada comercio, comunicado de actualización por versión, vista única del administrador | #95 | 0049 (aplicada en Neon el 24/12) |
| v2.3 | 24/12/2026 | Cobro de la suscripción por transferencia: «Mi suscripción» con comprobante, Plataforma → Pagos, prueba de 2 meses, atrasado y avisos por mail, suspendido que solo puede pagar; términos 2026-12-24 | #96 | 0050 (aplicada en Neon el 24/12) |
| v2.4 | 25/12/2026 | Página principal para vender: capturas reales del sistema, beneficios, cómo pasarte con tus planillas, precios y condiciones a la vista, seguridad y soporte, alta más corta e ingreso aparte | #98 | 0051 (pendiente en Neon) |
