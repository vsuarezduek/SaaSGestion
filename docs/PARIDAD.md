# Paridad: prototipo (artefacto) vs. sistema real

Referencia: el artefacto «Mística Natural · Gestión». La copia `prototipo/mistica.html` del repo es la versión 44 (29/10/2026); el artefacto siguió creciendo hasta el 03/12/2026 (ver «Pendiente del artefacto actual» al final y `CAMBIOS-PROTOTIPO.md`). La meta de la Etapa 1 es que el sistema real haga **lo mismo que el prototipo** (ver `ESPECIFICACION.md`).
Estados: ✅ hecho · 🟡 parcial · ⬜ falta. Se actualiza en cada entrega.

> **D-033:** menú reordenado, configuración en Ajustes, Estadísticas e Informes unificados, importar con vista previa y confirmación, eliminar producto.

## Reglas de trabajo
- Cada entrega al sistema real se compara contra esta lista; al terminarla se marca lo hecho.
- Cada cambio nuevo del artefacto se agrega acá (y a `CAMBIOS-PROTOTIPO.md`) con estado ⬜ y se decide cuándo pasarlo.
- Cuando Mística pase al sistema real, el prototipo queda congelado como referencia.

## Productos
| Función | Estado | Nota |
|---|---|---|
| Pantalla Productos: buscador de entrada con resultados al escribir, acciones del prototipo, listado con filtros desplegable y ordenable | ✅ | D-040 |
| Ficha: código, rubro/subrubros, tipo, proveedor, IVA, unidad, costo y listas de precios | ✅ | Proveedor del producto: D-024 |
| Stock actual/ideal/mínimo, libro de stock, alertas (incl. negativo) | ✅ | |
| Disponible para venta/compra/integrar, web | ✅ | "Compuesto" = tiene receta (D-026) |
| **Datos extras** configurables (renombrar, agregar, quitar) y valores por producto | ✅ | D-024 |
| Datos extras: lista de productos por valor, renombrar valor, quitar valor, agregar productos | ✅ | v44 |
| **Editar el producto en la misma página** (Editar / Guardar / Cancelar) | ✅ | D-031 |
| Los datos extras se muestran al final de la página del producto | ✅ | D-041 |
| Ficha del producto como el prototipo: resumen, etiquetas, tarjetas de stock/costo/precios con utilidad, «✏️ Editar» (antes «Modificar», D-043) con barra fija Guardar/Cancelar, «Forma parte de» | ✅ | D-041 |
| Historial de ventas y compras del producto | ✅ | Desplegables en la ficha |
| Modificación masiva (por proveedor/rubro/lista, % o $) | ✅ | D-025; con vista previa |
| Exportar/importar CSV (por código, crear inexistentes) | ✅ | Importar con vista previa (D-023) y exportar con columnas elegibles (D-025) |
| Descargar listas de precios (PDF con logo y CSV) | ✅ | PDF (imprimir) con logo y CSV con filtros |
| Informes: ranking, por proveedor, **productos filtrados** (proveedor, rubro, extras, disponible para venta) | ✅ | D-031 |
| Recetas, elaboración, costos fijos | ✅ | D-026; elaborar, anular, aplicar costo |
| "Marcar para pedir" / mercadería a pedir | ✅ | D-031. Se marca a mano en la ficha y se limpia al comprarlo |

## Clientes y proveedores
| Función | Estado | Nota |
|---|---|---|
| Fichas, categorías de cliente (lista, cta. cte., descuento, venta a costo), archivar | ✅ | D-072: la ficha muestra la categoría con su descuento y cuenta corriente y se cambia al toque; el listado y el buscador también la muestran |
| Consumidor Final | ✅ | |
| Pantalla Clientes: buscador de entrada, alta si no encuentra, últimos 10 con operaciones, listado completo desplegable y ordenable, descargar lista | ✅ | D-038 |
| Pantalla Proveedores: igual que Clientes (buscador, alta si no encuentra, últimos 10, listado ordenable, descargar lista) | ✅ | D-039 |
| Cuenta corriente como libro de solo agregar, saldo inicial, ajustes, reversión | ✅ | |
| **Historial con saldo en cada movimiento** | ✅ | Cuenta corriente de cliente y proveedor |
| Historial: botones Editar / Agregar recibo de pago / Compartir (PDF o email) / Eliminar por venta o compra | ✅ | D-031. Editar y Compartir en cada fila; «Eliminar» = anular desde el detalle |
| Recibos de cuenta corriente (clientes) | ✅ | Anulables |
| Órdenes de pago a proveedores | ✅ | Desde la cuenta corriente del proveedor o de una compra; se anulan con inversos |
| Devolución de pago | ✅ | D-019. Solo hasta el saldo a favor; sale de una caja abierta; se anula |
| Perfil: total comprado, ticket promedio, top 5 productos; **historial arriba del ranking** | ✅ | En la ficha de cliente y de proveedor |
| Ficha de cliente y proveedor como el perfil del prototipo: datos en lectura con «Editar» en el lugar y los botones (+ Venta/Compra, NC, recibo u orden de pago, devolución, faltantes) | ✅ | D-041 |
| Proveedor: productos del proveedor, cargar compra de faltantes | ✅ | |
| Informes de clientes y proveedores (deudores, top 10, etc.) | ✅ | `/informes`, con período, «solo con saldo» y CSV |
| Saldos iniciales: herramienta de importación | ✅ | Columna Saldo en la importación de clientes y proveedores |
| Migración desde el prototipo (productos, clientes, proveedores, saldos y cajas) | ✅ | D-042: `exportar.mjs` + `cargar-prototipo.ts`, con totales de control; incluye recetas; el historial queda en el prototipo. Puesta al día el día del corte sobre el comercio ya cargado (`--poner-al-dia`, D-071) |

## Ventas
| Función | Estado | Nota |
|---|---|---|
| Venta: cliente, comprobante, fecha, lista, renglones, ítem libre, descuento por renglón | ✅ | |
| Medios de pago con cajas habilitadas y comisión; neto a cobrar | ✅ | |
| Pagar con 2 medios de pago, cada uno con su caja y su comisión | ✅ | D-046 |
| Revendedores con % de comisión acreditada en su cuenta corriente | ✅ | D-047 |
| Transferencia elige automáticamente Alias Banco (primera caja preferida del medio) | ✅ | La primera caja que se tilda en el medio es la que se propone (D-030) |
| Nueva venta: buscar cliente, alta en ventana emergente si no existe, comprobante y Continuar | ✅ | D-038 |
| Cuenta corriente (solo si la categoría la permite) | ✅ | D-038: dentro de la venta, siempre visible y deshabilitada con la explicación si el cliente no la tiene |
| Cerrar venta atómico (caja, comisión, cta. cte., stock) e idempotente | ✅ | |
| Actualizar precios | ✅ | |
| Listado y detalle de venta | ✅ | D-038: «Ventas abiertas» y «Últimas 10 ventas» desplegables, columnas ordenables con un click |
| Anular venta (movimientos inversos, con motivo) | ✅ | En el prototipo "Eliminar". D-044: lo que generó la venta se anula desde la venta, no desde la caja ni el stock |
| **Descuento único**: un solo parámetro, en % o en $ total, mostrando el ajuste en $ y % | ✅ | v43–v44. Alternador % / $ total, con el ajuste en ambas unidades (D-013 ampliada) |
| Enter en precio/descuento salta a buscar otro producto | ✅ | |
| Productos nuevos arriba y cursor en cantidad | ✅ | D-041. Si el producto ya está, suma uno a su cantidad (venta y compra) |
| Editar una venta cerrada | ✅ | D-020. Anula la original y crea la nueva en una sola transacción |
| Ventas abiertas con guardado automático, "+ Nueva venta" | ✅ | Compartidas entre usuarios, con control de versión (D-016) |
| Pedidos de clientes (guardar como pedido, convertir en venta) | ✅ | D-017. Se ven en Ventas y en la ficha del cliente |
| Nota de crédito y devolución | ✅ | D-018, D-036, D-038. Desde la venta o sin venta de origen (tipo de comprobante «Nota de crédito» o «+ Nota de crédito» en la ficha del cliente) (cliente, productos y precio a mano), con devolución a caja o cuenta corriente. El comprobante electrónico es de la etapa 3 (ARCA) |
| PDF y email del comprobante (con IVA detallado) | ✅ | D-021. PDF con logo e IVA por alícuota; «Enviar por mail» abre el programa de mail con el texto (D-030). Con la casilla conectada (Ajustes → Correo, D-032) el envío es automático, con el detalle en el cuerpo y el **PDF adjunto** (D-041, pdf-lib) |
| Facturación ARCA | 🟡 | Etapa 3. Conexión del comercio (Ajustes → ARCA, D-063) y emisión de facturas A/B/C y notas de crédito con CAE y QR (D-064). Ingresos brutos e inicio de actividades en el impreso (D-065). Production puede probar en homologación con `ARCA_AMBIENTE` (D-068). Conexión tolerante al TLS de ARCA (D-070). Primera factura real de Mística con CAE el 11/12/2026 (QR verificado en ARCA). Falta: servicios, moneda extranjera y FCE MiPyME |

## Compras
| Función | Estado | Nota |
|---|---|---|
| Compras, categorías, actualizar costos, faltantes, cta. cte., impuesto por transacción, editar y anular | ✅ | D-022 |
| Nueva compra: buscar proveedor, alta en ventana emergente si no existe, comprobante (incluye nota de crédito) y Continuar | ✅ | D-039 |
| Compras abiertas (borradores) | ✅ | D-035; desplegable (D-039) |
| Últimas compras desplegable, columnas ordenables con un click | ✅ | D-039 |
| Nota de crédito de proveedor | ✅ | D-036. Siempre contra cuenta corriente; baja stock y deuda, no mueve caja |

## Cajas
| Función | Estado | Nota |
|---|---|---|
| Pantalla Cajas: lista con estado y saldo, movimientos de los usuarios (filtro por usuario) e historial de cierres desplegables | ✅ | D-040 |
| Cajas, apertura con arqueo, cierre, dejar de cambio y traspaso | ✅ | |
| Configurar cajas y medios de pago desde Ajustes (crear, editar, ordenar, archivar) | ✅ | D-030. D-072: Ajustes → Cajas (si concilia y con qué caja, eliminar archivadas) separado de Retenciones y medios |
| Movimiento manual, transferencia, conciliar, apertura y cierre en ventanas emergentes | ✅ | D-072 |
| Conciliación de cajas digitales con caja destino, diferencia con motivo, deshacer, historial y aviso en el Inicio | ✅ | D-048 |
| Movimientos manuales, transferencias, anulaciones, caja cerrada bloqueada | ✅ | |
| Visibilidad por usuario | ✅ | |
| Historial de cierres | ✅ | Listado y detalle de cada cierre con PDF por imprimir y «Enviar por mail» al mail de la empresa |
| Reabrir el mismo día (admin + motivo) | ✅ | D-028 |
| Impuesto por transacción por caja | ✅ | Se aplica en compras y órdenes de pago |
| Movimientos con su venta/compra de origen clickeable | ✅ | D-031 |

## Inicio, estadísticas e informes
| Función | Estado | Nota |
|---|---|---|
| Alertas de stock en el inicio | ✅ | |
| Tarjetas de ventas de hoy y ticket promedio, pedidos pendientes, mercadería a pedir | ✅ | Mercadería agrupada por proveedor, con tildes y «Armar compra»; sesión anterior |
| Inicio con fecha y hora, «Operando como» y secciones desplegables (pedidos de clientes, mercadería pendiente, alertas, historial) | ✅ | D-037 |
| Agregar mercadería fuera del catálogo al pedido pendiente | ✅ | D-041. Migración 0026; entra en «Armar compra» como ítem libre |
| Historial de actividad (administrador) | ✅ | En palabras, con enlace; requiere permiso de ajustes |
| **Estadísticas**: gráficos por día/mes, medio, usuario, día de la semana, hora, top productos/clientes, saldos | ✅ | D-027 |
| Estadísticas desplegables, con **cartel de monto al pasar el mouse**, PNG/CSV/PDF | ✅ | Cartel, CSV y PNG por gráfico (D-031); «Descargar todo en PDF», «Desplegar todo» y «Plegar todo» (D-041) |
| Frase del día | ✅ | Una por día, de estoicos célebres (Séneca, Marco Aurelio, Epicteto, Zenón) |

## Ajustes y usuarios
| Función | Estado | Nota |
|---|---|---|
| Inicio de sesión seguro, aislamiento por comercio, auditoría | ✅ | |
| Usuarios, tipos, permisos, cajas visibles: pantallas de administración | ✅ | Ajustes → Usuarios (D-029); actividad por usuario; alta sin autocompletar del navegador (D-045) |
| PIN de mostrador / cambio de operador | ✅ | Cambiar de operador con PIN; mi cuenta (contraseña y PIN) |
| Empresa (logo, datos) | ✅ | Ajustes → Empresa y marca; logo y color en menú, lista de precios y cierre |
| Condición fiscal de la empresa: discriminar IVA (Factura A/B) o no (Factura C) | ✅ | D-043. Fuera del prototipo, pedido del dueño |
| Ajustes y fichas en solo lectura, con «✏️ Editar», Guardar y Cancelar | ✅ | D-043. Fuera del prototipo, pedido del dueño |
| Retenciones/comisiones por medio | ✅ | Medios de pago |
| Rubros | ✅ | |
| Costos fijos | ✅ | Productos → Costos fijos (D-026) |
| Botones de sección arriba en Ajustes (Empresa, Usuarios, Clientes, Rubros, Retenciones…) | ✅ | D-041 |

## Orden sugerido
> **Etapa 1 completa contra la versión 44 (D-041).** El relevamiento del 05/12/2026 contra el artefacto actual encontró 17 funciones pendientes: están en la sección siguiente, en orden de prioridad. Además queda la facturación electrónica ARCA (etapa 3).

1. **Ventas, segunda entrega:** ✅ completa.
2. **Compras** y **órdenes de pago** (espejo de ventas y recibos).
3. **Productos:** datos extras, edición en la misma página, historial, masiva, CSV, listas, informe filtrado.
4. **Recetas, elaboración y costos fijos.**
5. **Inicio, estadísticas e informes.**
6. **Cajas:** detalle de cierres con PDF/mail, reapertura.
7. **Usuarios, permisos y PIN** (pantallas), empresa/logo.

## Pendiente del artefacto actual (relevamiento 05/12/2026)
Comparación del artefacto del 03/12/2026 contra `main`. Ordenado por prioridad. ⚠️ = cambia el modelo de dinero, stock o cuenta corriente, o suma un servicio pago: se consulta antes de implementar.

| # | Función | Estado | Nota |
|---|---|---|---|
| 1 | Pagar una venta con **2 medios de pago** (monto, medio y caja del 2.º pago; comisión de cada uno; detalle con Pago 1 y Pago 2) | ✅ | D-046. Tabla `venta_pagos` (migración 0028) |
| 2 | **Revendedores**: proveedor revendedor con % de comisión, elegido en la venta; la comisión va a su cuenta corriente (al cargar o a medida que se cobra; sobre total con o sin IVA); tarjeta en la ficha, «Pagar comisiones», CSV; Ajustes → Revendedores; estadísticas | ✅ | D-047. Migración 0029. Se paga con la orden de pago de siempre |
| 3 | **Conciliación de cajas digitales**: caja destino y frecuencia, tildar movimientos, neto acreditado, diferencia con motivo, saldo de la app, historial, deshacer, CSV, aviso en el Inicio, conciliados bloqueados | ✅ | D-048. Migración 0030 |
| 4 | **Recibos de un comprobante** en el detalle de venta/compra y «Separar como recibo» | ✅ | D-049: lista de recibos y órdenes de pago con lo pendiente. D-052: «Separar como recibo» y recibo imprimible o por mail |
| 5 | **Cierre de caja con resumen por concepto** (ventas por medio, cobros, pagos, comisiones, impuestos, transferencias, arqueo, anulaciones), tickets y ticket promedio | ✅ | D-050 |
| 6 | **Informes dentro de Ventas y Compras** (resumen, por medio, caja, usuario, cliente/proveedor, producto, tipo), con período y comprobantes al tocar | ✅ | D-051. Desplegable «Informes de ventas/compras», solo con permiso de informes |
| 7 | Estadísticas: **ingresos, egresos y ganancia** (líneas), **ventas por caja**, **tocar una barra abre los comprobantes** | ✅ | D-053. Gráfico de líneas, «Ventas por caja» ya estaba; las barras abren sus comprobantes, la caja, el cliente o el revendedor |
| 8 | **Historial del producto completo**: ventas, compras, elaboraciones y cambios de precio, costo, stock y datos, con usuario y origen; filtros | ✅ | D-054. Tabla `producto_cambios` (migración 0032) cargada por trigger; filtros Todo, Ventas, Compras, Stock, Precios y Datos |
| 9 | **Comentarios** en clientes y proveedores (con usuario y fecha), buscables | ✅ | D-055. Tabla `persona_comentarios` (migración 0033); el buscador de Clientes y Proveedores los encuentra |
| 10 | Ventas y compras **abiertas de esa persona** en su ficha | ✅ | D-056. Ficha del cliente: ventas abiertas con Continuar y Descartar; ficha del proveedor: compras abiertas con Continuar y Descartar |
| 11 | **Duplicar producto** (código siguiente con letra, copia la receta, stock 0) | ✅ | D-057. Botón «Duplicar» en la ficha: código con letra (123 → 123A), copia precios y receta, stock en 0 |
| 12 | **Código automático** al crear un producto sin código | ✅ | D-058. Al crear sin código toma el siguiente número libre |
| 13 | **Listas para distribuidores**: precio por kg en productos por peso, teléfono al pie, columnas rubro/proveedor/costo | ✅ | D-059. Opción «Para distribuidores» en la lista de precios; columnas rubro, proveedor y costo (solo administrador) |
| 14 | Filtro por **tipo de producto** en Productos | ⬜ | |
| 15 | Movimiento de caja: otra punta de la transferencia; editar ambas puntas; pasar un movimiento a otra caja | ⬜ | En el sistema real, con movimientos inversos |
| 16 | Atrás / Adelante con Alt + ← / → | ✅ | D-080. Botones ← → en la barra (usan el historial del navegador; se deshabilitan si no hay adónde ir) |
| 17 | **«Preguntale a la IA»** en el Inicio (solo lectura, con permisos del usuario) | ⬜ | ⚠️ Usa la API de Claude (servicio pago) |

## Más allá del prototipo (Etapa 2: SaaS)
| Función | Estado | Nota |
|---|---|---|
| **Página principal pública** (one page: qué hace, cómo empezar, preguntas) con ingreso | ✅ | D-060. Reemplaza el «Sistema en construcción» de la raíz. Desde la v2.4 (D-108): capturas reales con datos de ejemplo, beneficios, importación, precios desde Plataforma → Pagos (migración 0051), seguridad y soporte; el ingreso pasa a `/ingresar`. Video del recorrido en la portada. Faltan fotos y testimonios (los provee el dueño) |
| **Prueba gratuita**: alta de comercio desde la página, con ingreso automático, bienvenida y cajas y medios de pago listos para vender | 🟡 | D-060, D-103, D-104. Abierta en todos los entornos desde la v2.0 (`PRUEBA_GRATUITA=cerrada` la cierra). Aviso por mail al dueño por cada alta (`AVISO_ALTAS_DESDE`, `AVISO_ALTAS_PARA`). Prueba de 2 meses y cobro desde la v2.3 (D-107) |
| **Panel de la plataforma** (solo el dueño de SaaS Gestión): comercios con cantidades de uso y de datos, consultas de soporte y comunicados | ✅ | D-105. Migración 0048. `PLATAFORMA_COMERCIO` elige el comercio cuyos administradores entran |
| **Cobro de la suscripción por transferencia**: «Mi suscripción» con alias y comprobante, Plataforma → Pagos («Me llegó» / «No me llegó»), atrasado y avisos por mail automáticos, suspendido que solo puede pagar | ✅ | D-107. Migración 0050. `CRON_SECRET` para el aviso diario |
| Plataforma: **ordenar** la tabla por columna, **suspender** y **dar de baja** (reversible) un comercio, **ficha** de cada comercio con usuarios y uso, **comunicado de actualización** armado por versión, vista única para su administrador | ✅ | D-106. Migración 0049 |
| **Soporte** en cada comercio (consultas con conversación y aviso por mail) y **Novedades** (comunicados de la plataforma, con aviso hasta leerlos) | ✅ | D-105. Migración 0048 |
| **Términos y condiciones**: página pública `/terminos`, aceptación obligatoria en el alta de prueba con constancia (versión, administrador, fecha, hash de IP) | 🟡 | D-069. Migración 0038. Falta: revisión de un abogado, pedir aceptación a los comercios ya creados y a cada versión nueva, y botones de baja y arrepentimiento cuando haya planes pagos |
| **Sumar los datos de otro gestor** a un comercio que ya opera (insumos, costos, precios, recetas, clientes con saldo y notas) | ✅ | D-073. `scripts/sumar-carpeta.ts`; se usó para pasar la producción de Primal a Mística |
| **IVA como costo** (Ajustes → Precios e IVA): el precio no suma IVA, las compras con factura A dejan el costo con IVA (la B, D-081), ajuste único de costos al activarlo | ✅ | D-074. Migración 0040 |
| Compra con **factura B**: se carga el costo final, IVA incluido (no se divide ni se suma); solo la A discrimina IVA | ✅ | D-081. Corrección del dueño |
| Ficha del producto: stock actual, ideal y mínimo; el actual se edita en «Editar» junto al mínimo y el ideal (registra un ajuste) | ✅ | D-082, D-086 |
| IVA fuera del producto (siempre); la alícuota se elige en el renglón de la factura | ✅ | D-083, D-086 |
| ← → debajo del menú, logo más grande y sin la frase del día | ✅ | D-084, D-086 |
| Registrar elaboración en un emergente con lo que se descuenta | ✅ | D-085. También desde Producción del Inicio |
| Categoría de clientes solo en «Modificar»; «Cambiar de usuario» y frase del día en el Inicio | ✅ | D-087 |
| Quitar renglones del pedido de mercadería pendiente | ✅ | D-088. Migración 0044 |
| Compras: descuento por % o por total final | ✅ | D-089 |
| Estadísticas por tema con comparación contra el período anterior, ABC, sin movimiento y clientes que dejaron de comprar | ✅ | D-090 |
| Recargo (total final mayor que el subtotal) en ventas y compras | ✅ | D-091. Migración 0045 |
| **Historial completo del cliente**: ventas cobradas en caja junto con la cuenta corriente, saldo de cada momento, y desde cada venta ver, editar, anular, comprobante y recibo | ✅ | D-092 |
| Recibo, devolución y orden de pago en **emergente** | ✅ | D-094 |
| **Caja por defecto** de cada medio de pago | ✅ | D-095 |
| Número de **versión** al pie | ✅ | D-096 |
| Rentabilidad sin IVA escondido: monotributo con el IVA en el costo; aviso si el precio suma IVA | ✅ | D-097 |
| **Descripción** libre del producto con enlaces (también en el importador) | ✅ | D-098. Migración 0047 |
| Casilla **«Compuesto por otros productos»**: receta y elaboración solo en compuestos | ✅ | D-099. Migración 0047 |
| Venta sin guardado automático: se guarda al cerrar, dejar abierta o guardar como pedido | ✅ | D-100 |
| Receta plegable, editable solo desde «Editar» | ✅ | D-101 |
| Stock de la ficha solo desde «Editar» (sin registrar/revertir aparte) | ✅ | D-102 |
| **Crédito por mercadería a retirar**: se factura y cobra por adelantado, queda saldo a favor; el retiro se deja en cuenta corriente y lo descuenta. Cartel en la ficha del cliente | ✅ | D-093. Migración 0046 |
| Cliente con **«Permite revendedor»**; en la venta, el revendedor es un botón y solo para esos clientes | ✅ | D-075. Migración 0041 |
| **Pedidos de clientes en el Inicio, ordenados por prioridad** (▲▼); «Guardar como pedido» lleva al Inicio | ✅ | D-076. Migración 0042 |
| **Lista de producción** en el Inicio: elaborados bajo el mínimo o comprometidos en pedidos, agregados a mano, orden ▲▼ y «Elaborar» | ✅ | D-077. Migración 0043 |
| Guardar un producto o una ficha **sin volver a cargar la pantalla**; el alta de producto queda lista para el siguiente | ✅ | D-078 |
| **Encabezado de la venta** con el cliente grande y lápiz para editar; **top 5 del cliente** con «+» | ✅ | D-079 |
| Frase del día arriba a la derecha, en la barra | ✅ | D-080 |
