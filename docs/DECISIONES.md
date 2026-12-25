# Registro de decisiones

Cada decisión queda con su fecha, el estado y el motivo. Si cambia, se agrega una entrada nueva; no se borra la anterior.

Estados: **Propuesta** (esperando validación) · **Aceptada** · **Reemplazada**.

## D-001 · Aislamiento entre comercios: base compartida con Row Level Security
- **Estado:** Aceptada (implementada en `0001_base.sql`, con tests en `packages/db/tests/aislamiento.sql`).
- **Decisión:** una sola base de datos; toda tabla de negocio lleva `tenant_id` y tiene una política RLS `tenant_id = app.tenant_id()` con `FORCE ROW LEVEL SECURITY`.
- **La aplicación** se conecta con el rol `app_user` (sin permiso de saltear RLS) y fija el comercio al inicio de cada transacción: `SELECT set_config('app.tenant_id', '<uuid>', true)`. Sin comercio fijado no se ve ni se escribe nada.
- **Motivo:** costo bajo, una sola migración para todos los comercios, y la base impide los cruces aunque el código tenga un error.
- **Alternativa descartada:** una base por comercio (más aislamiento, mucho más costo y trabajo de operación para empezar).

## D-002 · Usuarios por comercio
- **Estado:** Aceptada.
- **Decisión:** los usuarios pertenecen a un comercio; el email es único *dentro* del comercio. El comercio se identifica por el dominio (`mistica.saasgestion.com.ar`). Una persona con dos comercios tiene dos cuentas.
- **Motivo:** simplifica el inicio de sesión y el aislamiento. Se puede agregar una identidad global más adelante sin romper nada.
- **Roles** (administrador, encargada, atención, cocina, marketing) más permisos extra y cajas visibles, como en el prototipo. La autorización se valida en el servidor.

## D-003 · Migraciones en SQL puro, con runner propio
- **Estado:** Propuesta (para validar con el equipo técnico).
- **Decisión:** las migraciones son archivos `.sql` numerados; `scripts/db-migrar.sh` las aplica una vez cada una y **falla si una migración ya aplicada fue editada**.
- **Motivo:** RLS, triggers y funciones se escriben mejor en SQL; evita depender de un ORM para lo más delicado. El ORM/consultas tipadas (Drizzle) se suma encima para leer y escribir, no para definir el esquema.

## D-004 · Libros de solo agregado
- **Estado:** Aceptada para auditoría (implementada). Se aplica igual a caja, cuenta corriente y stock cuando se creen.
- **Decisión:** `UPDATE`, `DELETE` y `TRUNCATE` bloqueados por trigger (incluso para el dueño de la tabla) y sin permiso para el rol de la aplicación.

## D-005 · Backend dentro de Next.js, con el dominio en un paquete aparte
- **Estado:** Propuesta.
- **Motivo:** menos piezas al empezar; la lógica de negocio vive en `packages/dominio`, independiente del framework, para poder separarla sin reescribir.

## D-006 · Alojamiento inicial: Railway (aplicación, tareas y Postgres)
- **Estado:** Reemplazada por D-009 (Railway no aceptaba cuentas nuevas).
- **Motivo:** simple y de costo bajo. La tienda online puede ir a Vercel más adelante si hace falta CDN.

## D-007 · Facturación ARCA mediante intermediario al inicio
- **Estado:** Reemplazada por D-063 (integración directa con delegación, pedido del dueño del 09/12/2026).

## D-008 · Contraseñas con scrypt (incluido en Node) y sesiones con token hasheado
- **Estado:** Propuesta.
- **Decisión:** contraseñas y PIN con scrypt (N=2^15, r=8, p=1, sal aleatoria de 16 bytes, parámetros guardados junto al hash para poder subirlos después). Las sesiones usan un token aleatorio de 256 bits en cookie HttpOnly; la base guarda solo su sha256. Duración de sesión: 12 horas.
- **Motivo:** sin dependencias externas para lo más sensible, algoritmo aprobado por OWASP, y totalmente testeable. Si se prefiere argon2id, el formato versionado del hash permite migrar.
- **Pendiente para el inicio de sesión:** límite de intentos por usuario/IP y registro en auditoría de los ingresos fallidos.

## D-009 · Alojamiento inicial: Vercel (aplicación) + Neon (Postgres)
- **Estado:** Aceptada para la etapa 0.
- **Decisión:** la aplicación Next.js corre en Vercel (región São Paulo) y la base es Postgres en Neon (São Paulo). Dos ramas de Neon: `main` reservada para producción y `staging` para pruebas, solo con datos de prueba. La aplicación elige la base según el entorno: Production usa `DATABASE_URL`; cualquier otro entorno usa `DATABASE_URL_STAGING`, sin plan B (D-001 a D-008 siguen vigentes).
- **Aislamiento:** la aplicación se conecta como dueño y dentro de cada transacción ejecuta `SET LOCAL ROLE app_user` y fija el comercio, para que Row Level Security aplique siempre (migración 0002).
- **Migraciones:** en Preview se aplican en cada compilación; en Production se aplican a mano.
- **Costo:** planes gratuitos mientras sea desarrollo. Vercel Hobby no permite uso comercial: antes de operar a Mística sobre el sistema real hay que pasar a un plan pago y tener copias de seguridad de la base.
- **Pendiente:** tareas en segundo plano (facturación, mails) con tareas programadas de Vercel o un servicio aparte; las ramas de Neon que vencen solas no sirven para staging (se crea sin vencimiento).

## D-010 · Catálogo de productos: listas de precios configurables y sin stock todavía
- **Estado:** Aceptada para la etapa 1.
- **Decisión:** los rubros forman un árbol; las listas de precios son configuración de cada comercio (al primer uso se crean Minorista y Mayorista, y se pueden renombrar o agregar). Cada producto tiene costo sin IVA, alícuota (0 / 10,5 / 21 / 27) y un precio por lista con IVA incluido. Los productos y rubros no se borran: se archivan (regla 15) y toda alta/modificación/archivo queda en auditoría con el antes y el después.
- **Dinero:** `numeric(14,2)` en la base; los cálculos de utilidad y precio se hacen en centavos enteros con redondeo half-up (`packages/dominio`).
- **Búsqueda:** sin tildes, sin mayúsculas, sin importar el orden de las palabras y con singular/plural (`unaccent` + términos).
- **Stock:** queda fuera de esta migración a propósito. Será un libro append-only propio (movimientos con referencia al original) y se define con el usuario antes de implementarlo.

## D-011 · Stock como libro de solo agregar, con negativo permitido
- **Estado:** Aceptada para la etapa 1 (regla confirmada por el usuario: el stock puede quedar negativo, pero se alerta).
- **Decisión:** el stock actual de un producto es la suma de `stock_movimientos` (cantidad con hasta 3 decimales; + entra, − sale). No se guarda como número editable. Corregir = movimiento de reversión que referencia al original, una sola vez. Cada producto tiene stock mínimo (alerta) e ideal (para armar compras).
- **Alertas:** productos con stock negativo o bajo el mínimo se marcan en la lista de productos y en Inicio. El aviso al agregar el producto a una venta se implementa con Ventas.
- **Pendiente:** los movimientos por ventas, compras y elaboración se agregan como nuevos tipos cuando existan esos módulos (cada uno en su migración).

## D-012 · Cajas: turnos y libro de movimientos de solo agregar
- **Estado:** Aceptada para la etapa 1.
- **Decisión:** el saldo de una caja es la suma de sus movimientos. Cada caja tiene turnos: se abre contando el efectivo (la diferencia contra lo esperado queda como movimiento) y se cierra con arqueo (esperado vs. contado, diferencia registrada, cambio que se deja y traspaso del resto a otra caja abierta). Una caja cerrada rechaza cualquier movimiento nuevo (lo garantiza un trigger en la base); las anulaciones sí se permiten y generan el movimiento inverso, una sola vez. Las transferencias y traspasos son dos movimientos unidos por un grupo y se anulan juntos.
- **Visibilidad:** cada usuario ve solo las cajas habilitadas para él y solo sus propios movimientos; el administrador ve todo. Configurar cajas requiere el permiso de ajustes.
- **Pendiente:** medios de pago y comisiones (con Ventas), impuesto por transacción sobre pagos a proveedores (el porcentaje ya se configura por caja), reapertura del mismo día por un administrador con motivo, PDF y mail del cierre, resumen del turno por medio de pago.

## D-013 · Ventas: cierre atómico con medios de pago y comisión
- **Estado:** Aceptada para la etapa 1 (primera entrega de Ventas).
- **Decisión:** cerrar una venta es una sola transacción que crea la venta con sus renglones, el cobro en caja (movimiento `cobro_venta` por el total y, si el medio tiene comisión, `comision_venta` negativo aparte) o el movimiento de cuenta corriente, y un movimiento de stock `venta` por cada producto. Cada libro guarda a qué venta pertenece cada movimiento. Una venta cerrada no se edita ni se borra: solo puede pasar a anulada (trigger en la base). El número es correlativo por comercio. Una clave de idempotencia evita duplicar la venta por doble clic o reintento.
- **Cálculo:** renglón = cantidad × precio (IVA incluido) − descuento del renglón; el descuento total se reparte en cada renglón y el total es la suma de los renglones redondeados (mitad hacia arriba al centavo). El IVA de una factura es la parte incluida en cada renglón (precio × IVA ÷ (100 + IVA)) y el IVA sale del producto, no del cliente. Comisión = total × porcentaje × (1 + IVA sobre la comisión).
- **Medios de pago:** configurables por comercio, cada uno habilita solo ciertas cajas. La caja tiene que estar abierta.
- **Stock:** vender sin stock se permite; la venta avisa qué productos quedaron en negativo.
- **Pendiente (segunda entrega):** anular y editar ventas cerradas (movimientos inversos), ventas abiertas guardadas automáticamente, pedidos, nota de crédito y devolución, recibos de cuenta corriente, PDF y mail del comprobante, facturación ARCA.

## D-014 · Ventas: anulación con movimientos inversos
- **Estado:** Aceptada para la etapa 1 (segunda entrega de Ventas, parte 1).
- **Decisión:** una venta cerrada no se edita ni se borra; se anula con motivo obligatorio. La anulación genera, en una sola transacción, la reversión de cada movimiento que dejó la venta (cobro y comisión en caja, stock, cuenta corriente), cada una referenciando a su original, y marca la venta como anulada (quién, cuándo, por qué). Anular dos veces es imposible (estado y unicidad de reversiones).
- **Caja cerrada:** se puede anular igual; la reversión queda en el libro de la caja sin turno (D-012).
- **Corregir una venta:** se anula y se carga la correcta (la edición directa no existe en el modelo real).
- **Pendiente:** recibos de cuenta corriente, nota de crédito/devolución, ventas abiertas y pedidos.

## D-015 · Recibos de cuenta corriente
- **Estado:** Aceptada para la etapa 1 (segunda entrega de Ventas, parte 2).
- **Decisión:** el cliente paga su deuda con un recibo (total, parcial o de más: queda saldo a favor). Registrar un recibo es una sola transacción: el recibo (numeración correlativa propia), el ingreso en una caja abierta con un medio de pago habilitado (`cobro_recibo`, más `comision_recibo` si el medio tiene comisión) y el movimiento de cuenta corriente que baja el saldo. El saldo sigue siendo la suma del libro del cliente: el recibo puede indicar a qué venta corresponde, pero es informativo.
- **Anulación:** igual que las ventas (D-014): motivo obligatorio y movimientos inversos que referencian al original; funciona con la caja cerrada. Los movimientos que vienen de una venta o un recibo no se revierten a mano en la cuenta corriente: se anula el documento.
- **Historial:** cada movimiento de la cuenta corriente muestra el saldo que quedó después de él.
- **Pendiente:** órdenes de pago a proveedores (espejo de esto con Compras), nota de crédito/devolución, ventas abiertas y pedidos.

## D-016 · Ventas abiertas compartidas
- **Estado:** Aceptada para la etapa 1 (segunda entrega de Ventas, parte 4).
- **Decisión:** mientras se carga una venta, apenas hay un producto se guarda sola como **venta abierta** (borrador). Todos los usuarios del comercio ven y pueden continuar, cerrar o descartar las de todos: si un turno termina sin cerrar, otro la retoma. Un borrador no es un libro contable: no mueve caja, stock ni cuenta corriente; eso ocurre recién al cerrarla, que crea la venta real (D-013) y deja el borrador en estado `cerrada` con el vínculo a la venta.
- **Concurrencia:** el borrador tiene número de versión; si dos personas lo editan a la vez, la segunda recibe un aviso en vez de pisar a la primera. Al cerrar se bloquea el borrador, así que dos personas no pueden cerrar la misma venta abierta.
- **Descartar:** el borrador queda como `descartada` y en la auditoría; no se borra. Cerrado o descartado no se modifica.
- **Pendiente:** ventas abiertas de compras.

## D-017 · Pedidos de clientes
- **Estado:** Aceptada para la etapa 1 (segunda entrega de Ventas, parte 5).
- **Decisión:** un pedido es una venta abierta marcada como pedido (`es_pedido`) con fecha de entrega opcional. Se guarda desde la pantalla de venta con "Guardar como pedido" y lo ven todos los usuarios del comercio en Ventas y en la ficha del cliente (junto con sus ventas abiertas). Se ordena por entrega más próxima, los sin fecha al final; los vencidos se marcan.
- **Convertir:** "Pasar a venta / editar" abre el pedido en la pantalla de venta; al cerrarla nace la venta real (D-013) y el pedido queda `cerrado` con el vínculo. Cancelar = descartar (queda en auditoría, no se borra).
- **Por qué reutilizar la tabla:** mismo ciclo de vida, misma concurrencia (versión) y mismo bloqueo al cerrar; no mueve caja, stock ni cuenta corriente hasta ser venta. La fecha de entrega solo se admite en pedidos (restricción en base).

## D-018 · Notas de crédito (devolución de una venta)
- **Estado:** Aceptada para la etapa 1 (segunda entrega de Ventas, parte 6). Agrega tipos de movimiento a los tres libros (como D-013 y D-015): `devolucion_venta` en stock y caja, `nota_credito` en cuenta corriente.
- **Decisión:** una nota de crédito es una venta con comprobante `nota_credito`, importes en positivo, que apunta a la venta de origen (`venta_origen_id`) y cuyos renglones apuntan al renglón que devuelven. Se hace desde la venta ("Hacer nota de crédito"), eligiendo cuánto devuelve de cada producto.
- **Precios:** salen siempre de la venta original (el cliente no manda importes). Si se devuelve todo lo vendido de una sola vez, se devuelve exactamente lo cobrado; si es parcial, se aplica el porcentaje de descuento de la venta.
- **Efectos:** el stock vuelve a sumar; la plata sale de una caja abierta (sin comisión: la comisión que cobró el medio de pago no se recupera) o baja la deuda del cliente en cuenta corriente (solo si su categoría la tiene). Todo con movimientos nuevos; no se edita ni borra nada.
- **Límite:** no se puede devolver más de lo vendido, descontando devoluciones anteriores; la venta de origen se bloquea mientras se emite para que dos devoluciones simultáneas no se pasen.
- **Anular:** anular una nota genera los movimientos inversos y libera lo devuelto. Una venta con notas vigentes no se puede anular hasta anular sus notas.
- **Pendiente:** nota de crédito sin venta de origen (ítems sueltos), nota de crédito electrónica con ARCA (se hace al integrar facturación) y la devolución de pago (saldo a favor del cliente).

## D-019 · Devolución de pago
- **Estado:** Aceptada para la etapa 1. Agrega el tipo `devolucion_pago` a caja y cuenta corriente (como D-015).
- **Decisión:** cuando un cliente tiene saldo a favor (cuenta corriente negativa), se le puede devolver plata. Es el espejo del recibo: sale de una caja abierta (con un medio de pago habilitado para esa caja) y el saldo del cliente sube hacia cero. No tiene comisión.
- **Reglas:** solo hasta el saldo a favor (se bloquea al cliente para que dos devoluciones simultáneas no se pasen); el Consumidor Final no tiene cuenta corriente; la misma clave no duplica. Se anula con motivo generando los movimientos inversos; no se borra ni se edita.

## D-020 · Editar una venta cerrada
- **Estado:** Aceptada para la etapa 1.
- **Decisión:** "editar" una venta no modifica la venta cerrada (los libros son de solo agregar). Se carga la venta en el formulario y, al guardar, la original se **anula** (con sus movimientos inversos y el motivo "reemplazada por la venta N° X") y se crea una **venta nueva**, todo en una sola transacción: si algo falla, la original queda intacta.
- **Reglas:** no se editan ventas anuladas, notas de crédito ni ventas con notas de crédito vigentes (primero se anulan las notas). La venta nueva conserva la fecha original salvo que se cambie. El aviso de stock negativo se calcula con lo vendido ya devuelto al stock.

## D-021 · Comprobante imprimible / PDF
- **Estado:** Aceptada para la etapa 1.
- **Decisión:** el comprobante de una venta o nota de crédito es una página limpia (`/comprobante/ventas/[id]`) con el nombre del comercio, los renglones y, en las facturas, el neto gravado y el IVA por alícuota. El PDF sale del "Guardar como PDF" del navegador: no se agregan dependencias.
- **Pendiente:** el email del comprobante necesita un servicio de correo (proveedor, remitente y clave como variable de entorno): se decide aparte. La factura electrónica con CAE llega con la integración de ARCA.


## D-022 · Compras, órdenes de pago y costos
- **Estado:** Aceptada para la etapa 1 (migración 0014). Agrega `compra` a stock, `pago_compra`/`impuesto_compra`/`pago_orden`/`impuesto_orden` a caja y `compra`/`orden_pago` a cuenta corriente (como D-013 y D-015).
- **Decisión:** una compra es el espejo de la venta. El costo se carga **sin IVA**; el IVA se suma solo si el comprobante es factura A o B. Cerrar una compra es una sola transacción: compra, renglones, stock (+), y la salida de una caja abierta (más el impuesto por transacción de esa caja) **o** deuda en la cuenta corriente del proveedor, nunca las dos. La misma clave no duplica la compra.
- **Costos y precios:** al cerrar se elige entre no tocar nada, actualizar el costo, o actualizar costo y precio manteniendo la utilidad (precio × costo nuevo ÷ costo anterior). El costo nuevo descuenta el porcentaje del renglón. Anular una compra **no** restaura costos ni precios (pudieron cambiar después): se corrigen desde el producto.
- **Órdenes de pago:** espejo del recibo. Salen de una caja abierta (con el impuesto de esa caja), bajan la deuda con el proveedor y pueden indicar la compra que pagan (informativo: el saldo es del proveedor). Se anulan con movimientos inversos.
- **Editar/anular:** editar una compra cerrada la anula y crea otra en la misma transacción. Compras y órdenes anuladas no se modifican; no se borra nada. Los movimientos originados en un comprobante no se revierten a mano desde la cuenta corriente.
- **Pendiente:** compras abiertas (borradores), nota de crédito de proveedor.

## D-023 · Importación de listas por CSV
- **Estado:** Aceptada para la etapa 1. No cambia el modelo de datos.
- **Decisión:** clientes, proveedores y productos se importan desde un CSV (coma, punto y coma o tabulación; exportable desde Excel). Los encabezados se reconocen por nombre sin importar acentos o mayúsculas; hay plantilla descargable. Siempre hay **vista previa** (se ejecuta y se deshace) antes de importar de verdad.
- **Reglas:** se reconoce un registro existente por CUIT o nombre (personas) y por código o nombre (productos). Por defecto los existentes se omiten; con "actualizar" solo se cambia lo que el archivo trae con dato (una celda vacía no borra). El saldo y el stock inicial se cargan solo en registros nuevos, como movimientos `saldo_inicial`, para que reimportar nunca duplique. Los rubros se crean desde la ruta "A > B". Un error en una fila no frena las demás y se informa con su número. Máximo 3.000 filas por archivo. Todo queda auditado.

## Nota operativa · base de producción
La base de producción (Neon, rama `main`) está reservada y vacía a propósito: las migraciones se aplican en las vistas previas (staging). Por eso el dominio de producción muestra error hasta el lanzamiento. Las migraciones **no** se aplican a producción sin autorización expresa.

## D-024 · Proveedor del producto y datos extras
- **Estado:** Aceptada para la etapa 1 (migración 0015, aditiva). No toca dinero, stock ni cuenta corriente.
- **Decisión:** cada producto puede tener un **proveedor** (opcional). Los **datos extras** los define cada comercio (tabla `datos_extra`); el valor de cada producto se guarda en `productos.datos_extra` con el id del dato como clave. Renombrar un dato o un valor no pierde nada. «Quitar» un dato lo desactiva: los valores quedan guardados y dejan de mostrarse.
- **Uso:** se cargan en la ficha (desplegable con los valores ya usados u «Otro valor…»), se filtran en el listado, se administran por valor (agregar productos, renombrar, quitar), salen en la exportación y en las listas de precios, y se importan por CSV con el nombre del dato como encabezado. Definir datos extras requiere el permiso de ajustes.
- **Historial del producto:** la ficha muestra las ventas (con notas de crédito) y compras donde participó, con su total.

## D-025 · Modificación masiva, exportación y listas de precios
- **Estado:** Aceptada para la etapa 1.
- **Modificación masiva:** exige proveedor y/o rubro (con subrubros): nunca se aplica a todo el catálogo de una vez. Cambia el costo por porcentaje o importe (redondeo al centavo, mitad lejos del cero, nunca por debajo de cero) y, según se elija, **mantiene la utilidad** (los precios de las listas elegidas cambian en la misma proporción) o **mantiene el precio**. Primero se ve qué cambiaría; al aplicar, todo ocurre en una transacción y cada producto deja su auditoría con el antes y el después. Máximo 5.000 productos. Solo productos activos.
- **Exportar CSV:** código y nombre siempre; el resto según las columnas elegidas; requiere el permiso de descarga. Es el mismo formato que entiende la importación (D-023), que ahora también reconoce proveedor y datos extras.
- **Listas de precios:** página imprimible («Guardar como PDF» del navegador, sin dependencias) y CSV, con filtros por rubro, proveedor y dato extra, elección de listas, «solo lo que hay en stock» y «mostrar stock». Solo productos activos y vendibles. El logo del comercio llega con la configuración de empresa.

## D-026 · Recetas, elaboración y costos fijos
- **Estado:** Aceptada para la etapa 1 (migración 0016). Agrega el tipo `elaboracion` al libro de stock (como `venta` y `compra`); no toca dinero ni cuenta corriente.
- **Receta:** un producto puede tener ingredientes (otros productos) con la cantidad para una tanda y cuánto rinde la tanda; más instrucciones de texto. Un producto no puede ser ingrediente de sí mismo ni formar círculos (A usa B que usa A). Un elaborado sí puede ser ingrediente de otro.
- **Costo por unidad:** Σ (cantidad × costo del ingrediente) ÷ rinde, redondeo al centavo «mitad hacia arriba». «Aplicar costo» lo copia al producto: con «mantener utilidad» los precios de todas las listas se ajustan en la misma proporción; con «solo el costo» los precios no cambian. Todo auditado.
- **Elaboración:** una sola transacción que suma lo elaborado, resta cada ingrediente en proporción (cantidad × elaborado ÷ rinde, a la milésima) y guarda la foto de los insumos. Se permite aunque falte stock de un ingrediente (como en el prototipo), pero se avisa. La misma clave no duplica. Se anula con motivo generando los movimientos inversos; no se borra ni se edita, y sus movimientos de stock no se revierten a mano.
- **Costos fijos:** productos que representan cada costo (alquiler, luz, personal…) con una cantidad mensual; total mensual ÷ lo elaborado en los últimos N días (30 por defecto), repartido por unidades o por costo de ingredientes, y sumado al costo de la receta cuando está activado. Sin elaboraciones en el período, el costo fijo es 0. Configurarlo requiere el permiso de ajustes.

## D-027 · Inicio, estadísticas e informes
- **Estado:** Aceptada para la etapa 1. Sin migraciones: todo se calcula sobre los libros existentes.
- **Qué cuenta:** ventas cerradas (las notas de crédito restan) y compras cerradas; las anuladas no cuentan. Los días se cortan en hora de Argentina. Los importes se calculan en la base y viajan como centavos enteros.
- **Rentabilidad estimada:** precio sin IVA menos el costo **actual** del producto (no el de cuando se vendió); es una estimación y así se rotula.
- **Estadísticas:** requieren el permiso de informes. Períodos rápidos o fechas elegidas (máximo 10 años); por día hasta 62 días y por mes en adelante. Gráficos SVG dibujados en el servidor (sin dependencias), con el monto al pasar el mouse y tabla alternativa. CSV por gráfico o todo junto; PDF con imprimir del navegador.
- **Inicio:** las ventas de hoy se ven solo con permiso de informes; el historial de actividad, solo con permiso de ajustes. La mercadería a pedir sale de productos bajo el stock mínimo, agrupada por el proveedor del producto; «Armar compra» abre una compra con lo tildado.
- **Informes y perfiles:** clientes y proveedores con total, operaciones, ticket promedio, saldo y última operación del período. El perfil de la ficha usa todo el historial.
- **Frase del día:** lista fija, una por día; nada específico de un comercio. Que cada comercio configure las suyas queda pendiente.

## D-028 · Detalle de cierres y reapertura de caja
- **Estado:** Aceptada para la etapa 1 (migración 0017, aditiva: `reabre_turno_id` y `reapertura_motivo` en `caja_turnos`).
- **Detalle del cierre:** arqueo de apertura y de cierre, ingresos y egresos del turno (sin contar diferencias de arqueo ni traspasos, y sin los movimientos anulados), y cada movimiento. Versión imprimible / «Guardar como PDF» desde el navegador. El envío por mail queda pendiente hasta elegir el proveedor de correo.
- **Reapertura:** solo administración, con motivo obligatorio y solo si la caja se cerró **hoy** (hora de Argentina) y está cerrada. El turno cerrado no se modifica: se anulan con movimientos inversos (que referencian al original) la diferencia de arqueo y el traspaso que generó el cierre, en ambas cajas, y se abre un turno nuevo que continúa al anterior con el saldo resultante (el esperado del cierre). Un cierre se reabre una sola vez; si se vuelve a cerrar, se reabre el nuevo. Queda en la auditoría y a la vista en el detalle.
- **Traspaso ya gastado:** si la caja destino ya movió ese dinero, su saldo puede quedar negativo; se permite y queda a la vista, igual que cualquier otro egreso.

## D-029 · Usuarios, PIN de mostrador y empresa
- **Estado:** Aceptada para la etapa 1 (migración 0018, aditiva: tabla `empresa`).
- **Usuarios:** se administran en Ajustes con el permiso «Cambiar permisos» (el administrador lo tiene siempre). No se borran: se desactivan (se cierran sus sesiones) y siguen figurando en lo que operaron. Quien no es administrador no puede crear ni tocar administradores ni dar permisos que no tiene; nadie cambia su propio rol o permisos ni se desactiva; siempre queda al menos un administrador activo. Un administrador necesita contraseña; los demás pueden tener contraseña (con mail) y/o PIN. Poner una contraseña nueva cierra las sesiones abiertas de esa persona. Contraseñas y PIN se guardan hasheados y nunca se registran en la auditoría.
- **PIN de mostrador:** de 4 a 8 números. «Cambiar de operador» abre una sesión nueva para otro usuario activo que no sea administrador, si el PIN es correcto, y cierra la sesión anterior; los administradores solo entran con contraseña. Los intentos fallidos se cuentan por operador y por IP con el mismo límite y ventana que el ingreso (5 y 20 en 15 minutos).
- **Mi cuenta:** cada persona cambia su contraseña (pide la actual) y su PIN (pide el actual; el administrador, su contraseña).
- **Actividad por usuario:** ventas de hoy y del mes y sus últimas acciones, en la ficha del usuario.
- **Empresa:** nombre, razón social, CUIT, condición de IVA, domicilio, contacto y color de marca por comercio (requiere el permiso de ajustes; verla, no). El logo es PNG o JPG de hasta 1 MB (antes 300 KB; migración 0022), reconocido por su contenido (no por el nombre) y guardado en la base; no se acepta SVG porque puede llevar scripts. Se sirve solo a quien ingresó, con cabeceras que impiden ejecutarlo. Aparece en el menú, la lista de precios y el cierre de caja imprimible.
- **Pendiente:** el comprobante de venta todavía no lleva el logo; el color solo se usa en el menú y los encabezados impresos, no en toda la interfaz.

## D-030 · Cajas en Ajustes, marca en comprobantes y mail
- **Estado:** Aceptada para la etapa 1 (migración 0019, aditiva: `orden` en `medio_pago_cajas`).
- **Cajas y medios de pago en Ajustes:** crear, editar (nombre, tipo, impuesto por transacción), ordenar y archivar cajas. Una caja se archiva solo si está cerrada y sin saldo; no se borra, sus movimientos quedan y se puede reactivar. Los medios de pago se editan en la misma pantalla.
- **Caja preferida del medio:** el orden en que se tildan las cajas de un medio queda guardado; al cobrar con ese medio se propone la primera que esté abierta (la persona puede cambiarla).
- **Marca en los documentos:** el logo, los datos fiscales y el color cargados en Ajustes → Empresa y marca salen en el menú, el comprobante de venta, la lista de precios y el cierre de caja.
- **Frase del día:** solo estoicos célebres (Séneca, Marco Aurelio, Epicteto, Zenón), una por día. Citas con atribución tradicional; las dudosas se rotulan «atribuida».
- **Mail:** «Enviar por mail» abre el programa de mail de la persona con el mensaje escrito: el comprobante de venta va al mail del cliente con copia al mail de la empresa; el cierre de caja va al mail de la empresa. El PDF se adjunta a mano. El envío automático desde el mail de la empresa necesita credenciales de un servicio de correo (SMTP o proveedor) y queda pendiente de esa decisión.

## D-031 · Pendientes chicos: edición en página, marcar para pedir, informe de productos, PNG y enlaces
- **Estado:** Aceptada para la etapa 1 (migración 0020, aditiva: `productos.a_pedir`).
- **Ficha del producto:** se ve tal cual está y «Editar» habilita los campos; «Guardar» confirma y «Cancelar» vuelve a lo último guardado.
- **Marcar para pedir:** desde la ficha de un producto activo y comprable. Aparece en «Mercadería a pedir» aunque no esté bajo el mínimo (con cantidad mínima 1) y la marca se limpia sola al cerrar una compra que lo incluye. Queda auditado.
- **Informe de productos:** filtra por texto, rubro, proveedor, dato extra (con un valor o sin valor), si se vende, estado y alerta de stock; descarga CSV. Requiere el permiso de informes.
- **Movimientos de caja:** el concepto enlaza a la venta, recibo, devolución, compra u orden de pago de origen.
- **Estadísticas:** cada gráfico se descarga como PNG.
- **Historial:** «Editar» (ventas y compras cerradas) y «Compartir» (comprobante de venta) en cada fila.
- **Fuera de este lote, a propósito:** nota de crédito sin venta de origen, compras abiertas y nota de crédito de proveedor, porque tocan el modelo de dinero, cuenta corriente y stock (requieren consulta, según CLAUDE.md).

## D-032 · Envío de comprobantes por mail desde la casilla del comercio (OAuth)
- **Estado:** Aceptada para la etapa 1 (migración 0021, aditiva: `correo_conexion`, `correo_envios`). Elegida por el dueño entre servicio propio, SMTP por comercio y OAuth.
- **Qué hace:** cada comercio conecta su Gmail u Outlook en Ajustes → Correo; los comprobantes de venta y de compra se envían desde esa casilla, con respuesta al mail de la empresa. Sin dependencias nuevas: llamadas directas a la API de Gmail y a Microsoft Graph.
- **Seguridad:** solo permiso de enviar; token de renovación cifrado y atado al comercio; estado del flujo firmado y atado a persona y navegador; envíos auditados en un registro de solo agregar; tope de 60 por hora.
- **Requisito de puesta en marcha:** registrar la app en Google y/o Microsoft (ver `docs/CORREO.md`). Para Gmail con otros comercios, Google exige verificar la app (permiso sensible); hasta entonces solo funciona con cuentas de prueba y el permiso vence a los 7 días.
- **Límite:** el comprobante va en el cuerpo del mail, sin PDF adjunto (haría falta una dependencia de generación de PDF; se consulta antes).
- **Sin conexión:** el botón sigue abriendo el programa de mail de la persona con el texto escrito.

## D-033 · Reorganización: menú, Ajustes, Estadísticas unificada, importar con vista previa, eliminar producto
- **Estado:** Aceptada para la etapa 1 (migración 0023, aditiva: permiso `DELETE` sobre `productos` y `producto_precios`). Pedido del dueño tras probar el sistema.
- **Menú superior:** Inicio, Ventas, Clientes, Compras, Proveedores, Cajas, Productos, Estadísticas (con permiso de informes) y Ajustes. Nada más.
- **Ajustes es el centro de configuración:** usuarios, empresa y marca, cajas, medios de pago, rubros, datos extras, costos fijos, modificación masiva de costos, importar y correo. Esas pantallas pasaron de `/rubros`, `/importar`, `/productos/extras`, `/productos/costos-fijos`, `/productos/masiva` y `/ventas/medios` a `/ajustes/…`. Productos conserva solo: nuevo, descargar listas de precios, exportar e importar (enlace a Ajustes).
- **Estadísticas e Informes son una sola sección** con pestañas: Gráficos, Clientes, Proveedores y Productos (`/estadisticas`, `/estadisticas/personas`, `/estadisticas/productos`). Los permisos no cambian.
- **Importar con vista previa:** siempre se genera primero una vista previa fila por fila (se crea / se modifica con «antes → después» / se omite, más las filas con error) y recién ahí se confirma. La vista previa se calcula en una transacción que se deshace: no guarda nada.
- **Productos:** se sacó «Archivar»; «Se vende» y «Se compra» son casillas de la ficha. «Eliminar» borra solo un producto que nunca tuvo stock, ventas, compras, elaboraciones ni usos como ingrediente; con historia se rechaza con un mensaje (los libros siguen siendo de solo agregar y las claves foráneas lo impiden aunque la aplicación fallara). Queda auditado. Un producto ya archivado puede restaurarse.
- **Ventas:** el buscador de ventas se reemplazó por un buscador de cliente con selector de comprobante (remito, factura A/B, sin comprobante) que abre la venta nueva ya cargada. Se quitó la fecha de entrega del formulario de venta.
- **Cierre de venta:** si falta el medio de pago o la caja, se avisa en castellano (antes aparecía «Invalid uuid»). Lo mismo para cliente y proveedor en el resto de los formularios.
- **Pendiente de revisar con el dueño:** los permisos de las pantallas movidas siguen siendo los de siempre (en el servidor); en Ajustes se muestran a quien tiene permiso de ajustes.

## D-034 · Ventas: buscador sin listado y cuenta corriente; fichas con casilla «Modificar»
- **Estado:** Aceptada. Sin migraciones.
- **Ventas:** el buscador de cliente no lista a nadie hasta que se escribe; sin texto ofrece «Consumidor final →» para vender directo. Se puede tildar «Dejar en cuenta corriente»: si el cliente tiene cuenta corriente habilitada en su categoría, la venta abre con ese cobro elegido; si no, el buscador avisa por qué no (la regla de la categoría no cambia y el servidor la sigue exigiendo).
- **Clientes y proveedores:** la ficha va arriba y se ve de solo lectura; la casilla «Modificar» habilita los campos y muestra Guardar y Archivar. Destildarla descarta lo no guardado.

## D-035 · Compras abiertas (borradores de compra)
- **Estado:** Aceptada para la etapa 1 (migración 0024, aditiva: `compras_abiertas`). Espejo de las ventas abiertas (D-010).
- **Qué es:** una compra a medio cargar que se deja guardada («Dejar abierta») y cualquier usuario con acceso a Compras puede retomar, cerrar o descartar. Aparece en el listado de Compras. No mueve caja, stock ni cuenta corriente hasta cerrarla.
- **Reglas:** control de versión (si dos personas la tocan, la segunda se entera en vez de pisar a la primera); al cerrarla nace la compra real y el borrador queda cerrado, una sola vez aunque se intente cerrar a la vez desde dos lugares; descartar la deja registrada, nunca se borra; todo queda auditado. A diferencia de las ventas, se guarda a mano (no se guarda sola).

## D-036 · Notas de crédito: de proveedor y sin venta de origen
- **Estado:** Aceptada (decidido con el dueño). Migración 0025, aditiva: `notas_credito_compra` y sus renglones, tipos nuevos en los libros de stock (`devolucion_compra`) y de cuenta corriente (`nota_credito_compra`).
- **Nota de crédito de proveedor:** devuelve mercadería comprada. **Siempre contra cuenta corriente**: baja el stock de lo devuelto y baja lo que se le debe al proveedor; nunca mueve una caja. Comprobante propio con numeración propia; se puede referir a una compra (informativo, sin tope) o hacerse suelta desde la ficha del proveedor. El costo se carga a mano sin IVA; con nota de crédito A o B el IVA se suma encima. No se edita ni se borra: se anula con movimientos inversos que referencian a los originales. Ítems libres bajan la deuda sin tocar stock. Permiso de Compras.
- **Nota de crédito de venta sin venta de origen:** se elige cliente, productos y el precio al que se devuelve. El stock vuelve y la plata sale de una caja (sin comisión) o baja la deuda del cliente, igual que la nota con origen (comparten el mismo código de registro). No hay tope contra una venta anterior: lo controla quien la emite. Es una venta con comprobante `nota_credito` sin `venta_origen_id`; se anula como cualquier venta.
- **Sin cambios** en el modelo de dinero, stock ni cuenta corriente existentes: solo tipos nuevos de movimiento.

## D-037 · Inicio como en el prototipo: fecha y hora, y secciones desplegables
- **Estado:** Aceptada. Sin migraciones. Corrección del dueño al probar el Preview.
- **Arriba:** fecha del día y hora de Argentina (la hora se actualiza sola), «Operando como» con el nombre y el rol, y «Cerrar sesión». Debajo, tres tarjetas: sesión anterior, ventas de hoy (cantidad · monto) y ticket promedio de hoy (los montos, solo con permiso de informes).
- **Todo lo demás es desplegable y arranca cerrado**, con la cantidad en el título: «Pedidos de clientes» (lo encargado por clientes para avisar o entregar, con «+ Nuevo», productos desplegables y «Pasar a venta / editar»), «Pedido de mercadería pendiente» (bajo el mínimo y marcados para pedir, agrupados por proveedor, cada proveedor desplegable y con «Armar compra»), «Alertas de stock» e «Historial de actividad» (solo administración, con el total y «Mostrar 25 más»).
- **Diferencia con el prototipo:** el prototipo deja agregar a mano mercadería fuera del catálogo al pedido pendiente. Acá se marca desde la ficha del producto (D-031); agregar ítems sueltos requeriría una tabla nueva y queda para cuando el dueño lo pida.

## D-038 · Ventas y Clientes como el prototipo, y menos demora entre click y pantalla
- **Estado:** Aceptada. Sin migraciones. Correcciones del dueño al probar el Preview.
- **Nueva venta:** buscar el cliente (por defecto Consumidor final), elegir el comprobante y «Continuar», como el prototipo. Si el cliente no existe aparece «+ Crear cliente «…»» y se da de alta en una ventana emergente sin salir de la pantalla (también desde el buscador de cliente dentro de la venta). «Dejar en cuenta corriente» ya no está en el buscador: va dentro de la venta, siempre visible y deshabilitada con la explicación cuando el cliente no la tiene. La **nota de crédito sin venta de origen** es un tipo de comprobante más («Nota de crédito») y también se inicia desde la ficha del cliente («+ Venta» y «+ Nota de crédito», como el perfil del prototipo).
- **Clientes:** de entrada el buscador (nombre, CUIT, teléfono o mail) y no la lista entera; si no encuentra, ofrece crear el cliente. Sin búsqueda se ven los «Últimos 10 con operaciones». «Ver listado completo» lo despliega (se pide recién en ese momento) y se ordena con un click en cada columna. «Descargar lista» (CSV) pide el permiso de descargar.
- **Secciones desplegables y columnas ordenables:** componentes comunes (`Orden.tsx`): `Desplegable`/`Seccion` (▸/▾) y `useOrden` + `Th` (click en el encabezado; un segundo click invierte; los vacíos quedan al final). En Ventas: «Ventas abiertas» abierta de entrada y «Últimas 10 ventas» cerrada, con columnas ordenables.
- **Demoras (causa):** el Preview corría la aplicación en Washington (`iad1`) mientras la base está en San Pablo; cada consulta cruzaba el continente ida y vuelta, y una pantalla hace varias. Se fija la región de las funciones en San Pablo (`apps/panel/vercel.json`, `gru1`), como decía D-009.
- **Demoras (aplicación):** cada consulta abría la transacción con tres viajes a la base (BEGIN, rol y comercio); ahora va en uno. La sesión se consulta una vez por pedido (antes el menú y la página la pedían por separado). El pool pasa de 3 a 6 conexiones (las pantallas piden varias cosas en paralelo) y conserva las conexiones ociosas 60 s. Al cambiar de pantalla se muestra «Cargando…» al instante.

## D-039 · Compras y Proveedores como el prototipo (igual que Ventas y Clientes)
- **Estado:** Aceptada. Sin migraciones. Pedido del dueño después de D-038.
- **Nueva compra:** buscar el proveedor, elegir el comprobante (Remito, Factura A, Factura B, Sin comprobante o **Nota de crédito**) y «Continuar». Si el proveedor no existe aparece «+ Crear proveedor «…»» y se da de alta en una ventana emergente (también desde el buscador de proveedor dentro de la compra). La nota de crédito de proveedor necesita el proveedor elegido (es contra su cuenta corriente, D-036). «Compras abiertas» abierta de entrada y «Últimas 10 compras» desplegable, con columnas ordenables; el buscador de compras se mantiene.
- **Proveedores:** igual que Clientes: el buscador de entrada (nombre, contacto, CUIT, teléfono o mail) con alta si no encuentra, «Últimos 10 con operaciones» (su última compra), «Ver listado completo» desplegable y ordenable, «Descargar lista» (permiso de descargar) e «Informes de proveedores». En la ficha, «+ Compra» y «+ Nota de crédito».

## D-040 · Cajas y Productos como el prototipo
- **Estado:** Aceptada. Sin migraciones. Pedido del dueño después de D-039.
- **Cajas:** «+ Nueva caja» (lleva a configurar cajas), la lista con estado («Abierta» / «🔒 Cerrada») y saldo, y dos secciones desplegables como el prototipo: «Movimientos de caja de los usuarios» (abierta, de a 15 con «Mostrar 15 más» y «Mostrar todos»; el administrador ve los de todos y filtra por usuario, los demás ven solo los suyos y solo de las cajas que pueden ver; la regla se aplica en el servidor) y «Historial de cierres» (cerrada, los últimos 50, con enlace a la tabla completa). Cada movimiento lleva a su venta, compra, recibo u orden de pago, o a la caja.
- **Productos:** de entrada el buscador por nombre o código y el tipo, con resultados mientras se escribe (código · proveedor · stock, precio de la primera lista y costo), y los botones del prototipo: «+ Nuevo», «Modificar masivamente», «Descargar listas», «Exportar» e «Importar» (estos dos con permiso de descargar). El listado con todos los filtros (rubro, tipo, proveedor, dato extra, estado y alertas de stock) pasa a una sección desplegable que se arma recién cuando se pide, con columnas ordenables con un click. «Informes de productos» lleva a Estadísticas.
- **Diferencia con el prototipo:** el prototipo no muestra utilidad en un listado aparte; acá se mantiene el listado con filtros porque ya existía y es útil para revisar stock y precios.

## D-041 · Cierre de la etapa 1: fichas, estadísticas, ajustes, mercadería fuera del catálogo y PDF adjunto
- **Estado:** Aceptada (lote pedido por el dueño, en un solo merge). Migración 0026, aditiva: `mercaderia_a_pedir`. Dependencia nueva: **pdf-lib 1.17.1** (aprobada por el dueño).
- **Fichas de cliente y proveedor:** como el perfil del prototipo. Primero se ven los datos en modo lectura («Datos del cliente/proveedor», «Condiciones comerciales» o «Clasificación», «Actividad»); «Editar» cambia la vista por el formulario en el mismo lugar y Guardar o Cancelar vuelven a la vista (ya no lleva al listado). Botones: Editar, Archivar, «+ Venta» / «+ Compra», «+ Nota de crédito», «+ Recibo de pago» / «+ Orden de pago» (abre el formulario en el historial), «+ Devolución de pago» (solo con saldo a favor) y, en proveedores, «Cargar compra de faltantes». Después: pedidos y ventas abiertas, tarjetas (total, operaciones, ticket promedio, saldo), «Productos del proveedor» desplegable, el «Historial» de la cuenta corriente abierto y el «Top 5 productos».
- **Ficha de producto:** resumen con código, unidad, proveedor y rubro clickeables, «Forma parte de» (recetas que lo usan), etiquetas (disponible para venta, compra, compuesto, tipo, para pedir, en la web) y Marcar para pedir / Modificar / Eliminar. Tarjetas: stock actual (avisa si está bajo el mínimo), ideal, mínimo, costo, precio de cada lista con su utilidad y unidades vendidas. «Modificar» cambia resumen y tarjetas por el formulario con una barra fija «Modificando producto · Guardar · Cancelar». Ventas y compras del producto desplegables y, **al final, los datos extras** (cada valor lleva al listado filtrado).
- **Venta y compra:** el producto nuevo va arriba con el cursor en la cantidad; si ya estaba, suma uno a su cantidad y el cursor va ahí (como el prototipo).
- **Estadísticas:** «Descargar todo en PDF» (despliega todos los gráficos y abre la impresión del navegador, sin el menú ni los controles), «Descargar todo en CSV», «Desplegar todo» y «Plegar todo».
- **Ajustes:** botones de sección arriba en todas sus pantallas (Todo, Empresa, Usuarios, Clientes = categorías de cliente, Rubros, Retenciones y medios, Cajas, Datos extras, Costos fijos, Importar, Correo), según los permisos de cada uno; la autorización sigue en cada pantalla.
- **Mercadería fuera del catálogo** (cambia la diferencia anotada en D-037): en «Pedido de mercadería pendiente», «+ Agregar» anota un texto con cantidad y proveedor opcionales. Se agrupa con los productos de ese proveedor, entra en «Armar compra» como ítem libre (el costo se completa en la compra) y se quita con «×». No mueve stock ni plata. No se borra: queda «quitada», con quién y cuándo (trigger que lo impide, RLS por comercio, test de aislamiento 29). Si la base todavía no tiene la tabla, el Inicio sigue funcionando sin esa parte.
- **PDF adjunto al mail del comprobante** (cierra lo pendiente de D-021/D-032): al enviar desde la casilla conectada, el mail lleva el comprobante en PDF (logo, datos de la empresa, renglones, descuento, en facturas el neto e IVA por alícuota, total y nota). Se arma en el servidor con **pdf-lib**: JavaScript puro, sin binarios ni servicios externos, funciona en Vercel; usa las fuentes estándar del PDF (el texto se pasa a WinAnsi, que cubre todo el español; lo que no entra se reemplaza por «?»). En Gmail va como `multipart/mixed`; en Outlook como `fileAttachment`. El nombre del archivo se limpia de caracteres peligrosos.
- **Queda fuera de la etapa 1:** el comprobante electrónico (ARCA), en la etapa 3.

## D-042 · Migración de los datos del prototipo (etapa 2)
- **Estado:** Aceptada. Sin migraciones de base. Arranque de la etapa 2 aprobado por el dueño.
- **Camino:** los datos pasan por la **misma importación de Ajustes** (CSV con vista previa, una transacción y un savepoint por fila), no por SQL directo. Así la carga de Mística prueba la herramienta que van a usar los próximos comercios y respeta las reglas de siempre (saldos y stock iniciales como movimientos `saldo_inicial`, append-only, RLS por comercio).
- **Dos piezas:** `scripts/prototipo/exportar.mjs` lee el HTML del prototipo (los datos base, como JSON, sin ejecutar nada) y el volcado de su base (pm, cm, vm, cc, cajas, movs, ccat, cfg), reconstruye productos, clientes, proveedores, saldos y cajas **con las mismas fórmulas del prototipo** y escribe tres CSV, `config.json` y `resumen.md`. `apps/panel/scripts/cargar-prototipo.ts` crea el comercio (opcional), los datos extras y las categorías de cliente, importa los CSV, abre cada caja con su saldo inicial (ingreso o egreso «Saldo inicial (prototipo)») y compara los **totales de control** con los del prototipo. Se puede correr dos veces: lo que ya está se omite.
- **Redondeo:** el prototipo guarda importes como número de JavaScript. Cada saldo se suma igual que en el prototipo y recién al final se redondea a centavos (mitad hacia arriba en valor absoluto), para que el sistema muestre lo mismo que la pantalla del prototipo.
- **Datos que el sistema no acepta, sin perder la fila:** CUIT que no tiene 11 números o repetido → sin CUIT; mail mal escrito → sin mail; nombres repetidos → « (2)», « (3)» (si no, la importación juntaría dos personas y perdería un saldo); proveedor del producto que no existe → sin proveedor. Todo queda listado en los avisos del resumen.
- **Datos reales y entornos:** el cargador exige datos **anonimizados** (`--anonimizar`: clientes con nombre, teléfono, mail y CUIT inventados; saldos, productos y proveedores iguales) fuera de producción, y datos reales solo con `--produccion` en producción. Los CSV con datos reales **no van al repositorio**.
- **Arreglos en la importación** (sirven para cualquier comercio): «Responsable Monotributo» se tomaba como Responsable Inscripto (ahora es monotributo) e «IVA Sujeto Exento» daba error (ahora es exento); columnas opcionales Sí/No en productos: «Se vende», «Se compra», «Integra otros», «Publicado web»; si una fila fallaba después de crear su rubro, la fila siguiente con ese rubro rompía toda la importación (el rubro deshecho quedaba en memoria). Con tests.
- **Ensayo local** (base descartable, datos de noviembre de 2026): 395 proveedores, 1104 clientes, 836 productos, saldos de clientes $ 1.019.396,12, de proveedores $ 3.025.360,35, 19.254,23 unidades y $ 66.811.449,52 de stock a costo: **todo coincide con el prototipo**, sin filas con error.
- **Saldo de caja fijado a mano** (pedido del dueño, 25/11): `--saldo-caja "Nombre=importe"` reemplaza el saldo que da el prototipo para esa caja y el resumen muestra los dos. Mística arranca «Mercadopago» en $ 0 (en el prototipo daba −$ 742.057,72) y «MercadoPago Empresa» en $ 159.853 (daba $ 822.923,27). La opción es genérica: el nombre de la caja va en el comando, no en el código.
- **Recetas** (pedido del dueño, 25/11): `exportar.mjs` escribe `4-recetas.json` (ingredientes por código o nombre, cantidad por tanda, rinde e instrucciones) y el cargador las arma con las mismas funciones de la pantalla de recetas (no permite recetas circulares). Una receta que ya tiene ingredientes no se toca. Control: cantidad de recetas y de renglones.
- **Repetidos, decisión del dueño (25/11):** `--unir-proveedores-repetidos` importa un solo proveedor por nombre (el segundo suma su saldo y completa datos faltantes; en Mística ninguno tenía saldo) y `--omitir-cliente "Nombre"` deja afuera clientes puntuales (avisa si tenían saldo). En Mística se omiten dos sucursales de BURMET SA y el CUIT queda en «Burgery CENTRO DISTRIBUION».
- **Ensayo local con todo lo anterior:** 390 proveedores, 1102 clientes, 836 productos, 32 recetas con 249 ingredientes, mismos saldos y stock: coincide con el prototipo.
- **Queda afuera, a propósito:** el historial (ventas, compras, movimientos) se consulta en el prototipo; usuarios, medios de pago y comisiones se cargan a mano en Ajustes. Pasos completos en `docs/LANZAMIENTO.md`.

## D-043 · Editar con lápiz y condición fiscal de la empresa (IVA discriminado o no)
- **Estado:** Aceptada. Pedido del dueño (03/12). Migración 0027, aditiva: suma `factura_c` a los comprobantes de venta permitidos. No cambia importes ni filas.
- **Editar con lápiz:** los datos guardados se ven en **solo lectura** (los campos se ven como texto) y se habilitan con «✏️ Editar»; mientras se edita aparecen **Guardar** y **Cancelar** (Cancelar vuelve a lo último guardado). Aplica a Ajustes → Empresa (incluido el logo), Cajas (nombre, tipo, impuesto, orden y archivar), Medios de pago, Categorías de cliente, Rubros, Usuarios (contraseña y PIN solo aparecen al editar) y Costos fijos (como cada cambio se guarda al momento, se sale con «Listo»). Las fichas de cliente, proveedor y producto ya tenían vista de lectura: ahora usan el mismo botón «✏️ Editar» (antes «Modificar» o una casilla). Las filas para **agregar** algo nuevo se escriben directo. Componente común: `app/(gestion)/Edicion.tsx`. Es solo interfaz: los permisos se siguen validando en el servidor.
- **Condición fiscal:** en Ajustes → Empresa, «Condición frente al IVA» pasa de texto libre a una lista: Responsable inscripto, Monotributo o Exento (se guarda el código; los textos cargados antes, como «Responsable Inscripto», se reconocen solos).
  - **Responsable inscripto** discrimina el IVA: se vende con Factura A o B y el comprobante (pantalla, impreso, mail y PDF adjunto) muestra neto gravado e IVA por alícuota.
  - **Monotributo o Exento** no discrimina: se vende con **Factura C** y el comprobante muestra solo el total.
  - **Sin cargar** se comporta como hasta ahora (discrimina), para no cambiar a nadie sin avisar.
  - **CUIT de sociedad** (empieza con 30, 33 o 34: SRL, SAS, SA): se sugiere Responsable inscripto y el servidor rechaza Monotributo (una sociedad no puede ser monotributista).
  - El servidor valida el comprobante de cada venta contra la condición del comercio (Factura A/B solo si discrimina; Factura C solo si no). Lo ya emitido se sigue mostrando según su propio comprobante.
- **No cambia el dinero:** los precios siguen con IVA incluido y el IVA contenido se sigue calculando y guardando igual (`iva_incluido`); la condición decide qué comprobante se emite y qué se muestra. Reglas en `packages/dominio/src/fiscal.ts`, con tests (`packages/dominio/test/fiscal.test.ts` y `apps/panel/test/ventas.test.ts`).
- **Queda afuera (consultar):** en Compras, para un monotributista el IVA de una Factura A no es crédito fiscal sino parte del costo. Cambiar eso toca el cálculo del costo, así que queda para decidir con el dueño. La numeración y el CAE de las facturas siguen en la etapa 3 (ARCA).

## D-044 · Lo que generó un comprobante se anula desde el comprobante
- **Estado:** Aceptada. Corrige un error de producción (03/12): «Anular venta» fallaba con *Application error* (`caja_una_reversion`, digest 4103459205). Sin migración.
- **Causa:** desde el detalle de una caja se podía «Anular» el cobro de una venta. Ese movimiento quedaba revertido, y al anular después la venta se intentaba revertir otra vez; la base admite una sola reversión por movimiento (append-only) y rechazaba toda la anulación.
- **Regla:** en Cajas, el botón «Anular» y la acción del servidor quedan solo para movimientos sueltos (ingresos, egresos, transferencias). Un movimiento que viene de una venta, compra, recibo, orden de pago o devolución se anula desde ese comprobante, que revierte caja, stock y cuenta corriente juntos y deja el comprobante marcado como anulado. Lo mismo en el stock de un producto: los movimientos de ventas, compras, notas de crédito y elaboraciones se revierten desde su origen (como ya pasaba en cuenta corriente).
- **Datos que ya quedaron así:** al anular un comprobante se revierten solo los movimientos que todavía no tienen reversión. Si el cobro ya se había sacado de la caja, no se saca dos veces. Vale para ventas, notas de crédito, compras, notas de crédito de proveedor, recibos, órdenes de pago, devoluciones de pago y elaboraciones. Tests en `apps/panel/test/ventas.test.ts`.

## D-045 · El alta de usuarios no usa el autocompletar del navegador
- **Estado:** Aceptada. Pedido del dueño (03/12): en Brave, en la compu del local, se cerraba toda la ventana al escribir el mail de un usuario nuevo. El usuario quedaba creado a medias.
- **Causa probable:** el navegador toma el formulario (mail + contraseña nueva) como un registro propio y abre sus sugerencias de autocompletar al escribir el mail. Brave se cae con eso. En el servidor no queda ningún error.
- **Cambio:** en Ajustes → Usuarios, Nombre y Mail van sin autocompletar (`autoComplete="off"`, nombres propios) y el mail es un campo de texto con teclado de mail. El formato del mail lo sigue validando el servidor con Zod. Es solo interfaz.

## D-046 · Pagar una venta con 2 medios de pago
- **Estado:** Aceptada. Función del prototipo (ya estaba en la v44) que no se había pasado; el dueño eligió el modelo el 05/12.
- **Modelo:** tabla nueva `venta_pagos` (migración 0028, aditiva): una fila por pago, con medio, caja, importe y comisión. Hay una o dos filas por venta cobrada por caja, también para las notas de crédito que devuelven por caja, y ninguna si la venta queda en cuenta corriente. La migración pasa las ventas existentes con una fila. `ventas.medio_pago_id` y `caja_id` siguen siendo el primer pago y `ventas.comision` es la suma, así que lo que ya las leía no cambia. Es libro: solo se agrega (trigger `solo_agregar`) y tiene RLS por comercio.
- **Reglas:** el 2.º pago lo carga quien vende y tiene que ser mayor a $ 0 y menor al total; el 1.º es lo que falta (`repartirCobro`, en centavos enteros). Cada pago necesita su medio habilitado para su caja y la caja abierta. Los dos pagos no pueden tener el mismo medio y la misma caja, ni combinarse con cuenta corriente. Cada pago genera su cobro y su comisión en su caja. Anular o editar la venta revierte todos los movimientos de la venta, igual que antes.
- **Pantalla:** en Nueva venta, «+ Pagar con 2 medios» abre el importe, el medio y la caja del 2.º pago, muestra el 1.º calculado y ofrece «Quitar 2.º medio». La venta abierta y la edición conservan el 2.º pago. El detalle muestra Pago 1 y Pago 2, y el comprobante y los listados muestran cada medio con su importe. Estadísticas reparte «Ventas por medio de pago» por pago y suma «Ventas por caja».
- **Tests:** `packages/dominio/test/dominio.test.ts` (reparto) y `apps/panel/test/ventas.test.ts` (cajas y comisiones, un solo medio, validaciones, anulación, edición y aislamiento).

## D-047 · Revendedores con comisión
- **Estado:** Aceptada. Función del prototipo. El dueño aprobó el diseño el 05/12 y eligió «configurable, como el prototipo» para cuándo se acredita la comisión.
- **Modelo (migración 0029, aditiva):** el revendedor es un proveedor con `es_revendedor` y `comision_revendedor_pct`. La venta guarda `revendedor_id`, `revendedor_pct`, `revendedor_base` (`sin_iva` | `con_iva`) y `revendedor_acredita` (`cobro` | `venta`): congela las reglas con que se vendió, así un cambio de configuración no recalcula ventas viejas. La configuración del comercio vive en `empresa` (por defecto: sin IVA y a medida que se cobra). La comisión va a la cuenta corriente del revendedor como movimiento `comision_revendedor` con `venta_id` (positivo = le debemos). Un revendedor no puede ser otra cosa que un proveedor del mismo comercio (FK con `tenant_id`), y el trigger de la venta cerrada también protege estos campos.
- **Cálculo (`comisionRevendedor`, en centavos enteros):** base = total menos lo devuelto por notas de crédito cerradas (con IVA) o lo mismo menos su IVA incluido (sin IVA); comisión completa = base × %. Si se acredita al vender, o si la venta se cobró en caja, corresponde la completa. Si es en cuenta corriente y se acredita por cobro, corresponde la proporción de lo cobrado por recibos no anulados imputados a la venta (con tope en el total neto). Una venta anulada no tiene comisión.
- **Libro de solo agregar:** `sincronizarComision` compara lo que corresponde con lo ya acreditado en la venta y agrega la diferencia como un movimiento nuevo con su motivo. Se llama al cerrar la venta, al emitir o anular una nota de crédito, y al registrar o anular un recibo imputado. Anular la venta revierte cada movimiento de comisión con una `reversion` que lo referencia, como el resto de la venta; editarla es anular y volver a cargar. La comisión no se revierte a mano desde la cuenta corriente.
- **Pago:** con la orden de pago de siempre, desde la ficha del proveedor. Un recibo sin imputar a la venta no acredita comisión (se avisa en la ficha).
- **Pantallas:** casilla «Es revendedor» y % en la ficha del proveedor; selector «Revendedor» con % editable y comisión estimada en Nueva venta; revendedor y comisión acreditada en el detalle de la venta; tarjeta del revendedor en su ficha (vendido sin IVA, comisión generada, pendiente de acreditar, pagado, saldo y detalle por venta) con descarga CSV; Ajustes → Revendedores (base y acreditación, y lista con lo que se les debe); en Estadísticas, «Comisiones por revendedor» y la rentabilidad estimada ya sin las comisiones.
- **Tests:** `packages/dominio/test/dominio.test.ts` (cálculo) y `apps/panel/test/revendedores.test.ts` (caja, % propio, validaciones y aislamiento, cobro con recibos y su anulación, configuración congelada por venta, nota de crédito y su anulación, anulación, edición, orden de pago, estadísticas).

## D-048 · Conciliación de cajas digitales
- **Estado:** Aceptada. Función del prototipo (ítem 3 de la lista de pendientes); el dueño pidió avanzar con la lista el 09/12.
- **Modelo (migración 0030, aditiva):** `cajas` suma `conciliar_destino_id` y `conciliar_frecuencia` (diaria, semanal, quincenal o mensual). Tabla `conciliaciones` (número, caja, destino, esperado, neto, diferencia = neto − esperado, motivo obligatorio si hay diferencia, saldo de la app informativo, nota, estado vigente o deshecha con quién, cuándo y por qué) y `conciliacion_movimientos` (qué movimientos se tildaron; solo se agrega). Las dos con RLS por comercio.
- **Libro de caja:** conciliar agrega movimientos nuevos con `conciliacion_id`: `conciliacion_diferencia` en la caja (si hay diferencia) y, si hay destino, `conciliacion_salida` en la caja y `conciliacion_entrada` en el destino por el neto. Las dos cajas tienen que estar abiertas. Deshacer revierte esos movimientos (reversiones que referencian al original) y los tildados vuelven a quedar pendientes. No se edita ni borra nada.
- **Bloqueo:** un trigger en `caja_movimientos` impide insertar la reversión de un movimiento que está en una conciliación vigente: así no se puede anular la venta, el recibo, la compra ni el movimiento manual sin deshacer antes la conciliación (la base lo garantiza; el servidor muestra el mensaje tal cual). Los movimientos que genera la conciliación no se anulan desde la caja: se deshace la conciliación.
- **Qué se concilia:** cualquier movimiento de la caja digital que no sea una reversión ni esté revertido ni sea de una conciliación. La caja destino es opcional: sin destino, el neto queda en la caja y solo se registra la diferencia.
- **Saldo de la app:** se guarda como dato. Si se tilda «Ajustar la caja al saldo de la app», la diferencia entre el saldo de la caja (después de conciliar) y el de la app se registra como otro movimiento `conciliacion_diferencia` de la misma conciliación, así que deshacerla también lo revierte.
- **Permisos:** conciliar y deshacer, con el permiso de cajas y sobre cajas visibles; la configuración, con el de ajustes.
- **Pantallas:** botón «Conciliar» en el detalle de una caja digital; pantalla con configuración (destino y frecuencia), movimientos pendientes para tildar (todos, ninguno o hasta una fecha), esperado, neto acreditado («Igual a lo esperado»), diferencia y su motivo, saldo de la app y nota; historial con CSV; detalle de cada conciliación con «Deshacer». En el Inicio, «Cajas para conciliar» cuando el movimiento pendiente más viejo pasó el plazo de la frecuencia. En el detalle de la caja, los conciliados se marcan y no muestran «Anular».
- **Tests:** `apps/panel/test/conciliaciones.test.ts`.

## D-049 · Recibos y órdenes de pago de un comprobante
- **Estado:** Aceptada (ítem 4 de la lista de pendientes, primera parte).
- **Qué hace:** el detalle de una venta lista los recibos imputados a ella (también los anulados, marcados) con su medio y caja; si quedó en cuenta corriente muestra lo pendiente de cobro (total − notas de crédito cerradas − recibos vigentes). El detalle de una compra hace lo mismo con las órdenes de pago y lo pendiente de pago (total − notas de crédito del proveedor sobre esa compra − órdenes vigentes).
- **Editar y eliminar:** como en el resto del sistema, un recibo o una orden de pago no se edita: se anula desde su detalle (movimientos inversos) y se carga de nuevo. Cada fila lleva a ese detalle.
- **«Separar como recibo»:** queda para una segunda parte, porque cambia cómo quedan la venta, la caja y la cuenta corriente; se consultó al dueño.
- **Tests:** `apps/panel/test/recibosDeComprobante.test.ts`.

## D-050 · Cierre de caja con resumen por concepto
- **Estado:** Aceptada (ítem 5 de la lista de pendientes). Sin cambios en la base.
- **Qué hace:** el turno abierto (detalle de la caja), el detalle del cierre y su impresión o mail agrupan los movimientos por concepto: ventas (y, dentro, por medio de pago), notas de crédito, cobros a clientes (por medio), devoluciones de pago, pagos a proveedores, comisiones, impuestos, ingresos y egresos manuales, transferencias enviadas y recibidas (incluye traspasos y conciliaciones), diferencias de arqueo, diferencias de conciliación y anulaciones. Suma la cantidad de tickets y el ticket promedio.
- **Reglas:** cada concepto muestra lo que entró o salió con su signo y la cantidad de movimientos. Las ventas anuladas figuran en «Ventas» y su reversión en «Anulaciones», así la suma de los conceptos es lo que cambió la caja. Las anulaciones no llevan turno: cuentan las hechas en la caja mientras el turno estaba abierto. Los tickets son las ventas del turno no anuladas, y el ticket promedio, lo vendido sin las anuladas dividido por esa cantidad. El medio de cada venta sale de sus pagos (D-046).
- **Código:** `agruparPorConcepto` (pura, en `lib/cajas.ts`) y el componente `ResumenConceptos`.
- **Tests:** `apps/panel/test/cierreConceptos.test.ts`.


## D-051 · Informes dentro de Ventas y Compras
- **Estado:** Aceptada (ítem 6 de la lista de pendientes). Sin cambios en la base.
- **Qué hace:** al pie de Ventas y de Compras hay un desplegable «Informes de ventas» / «Informes de compras» con período rápido (hoy, 7 días, 30 días, este mes, mes anterior, este año) o fechas elegidas. Muestra un resumen (cantidad, total, promedio, descuentos, comisiones o impuestos, cuenta corriente y notas de crédito) y totales agrupados: ventas por medio de pago, caja, usuario, cliente, producto y tipo de producto; compras por caja, categoría, usuario, proveedor, producto y tipo. Cada fila se despliega y lista sus comprobantes (los últimos 100) con enlace a su detalle.
- **Reglas:** solo comprobantes cerrados (no anulados). Las notas de crédito de venta restan y no cuentan como venta. El medio y la caja de una venta salen de sus pagos (D-046); lo vendido en cuenta corriente va como «Cuenta corriente». En compras, el total del producto es neto + IVA del renglón. Fechas en hora de Argentina, «hasta» incluido.
- **Permisos:** se ve con el permiso de la sección y el de informes; el servidor lo vuelve a validar en `informeVentas` e `informeCompras`.
- **Código:** `lib/informesComprobantes.ts` y el componente `InformeComprobantes`. El período va en la URL (`inf`, `inf_desde`, `inf_hasta`) para no pisar la búsqueda.
- **Tests:** `apps/panel/test/informesComprobantes.test.ts`.

## D-052 · Separar como recibo y comprobante del recibo
- **Estado:** Aceptada (ítem 4, segunda parte). El dueño eligió «Pasar a cuenta corriente + recibo»: quiere poder mandarle al cliente el comprobante del pago.
- **Qué hace:** en el detalle de una venta cobrada en caja, «Separar como recibo» hace todo en una transacción:
  1. Anula la venta original, con movimientos inversos de caja y stock. El motivo dice qué venta la reemplaza.
  2. La rehace igual (cliente, renglones, importes, comprobante, fecha y revendedor), con número nuevo y en cuenta corriente: baja el stock y carga la deuda.
  3. Registra un recibo por cada pago (D-046), imputado a la venta nueva. Usa el mismo medio, la misma caja, la misma comisión y la fecha de la venta original.
- **Resultado:** el neto de la caja, el stock y el saldo del cliente quedan como estaban. Si hubo revendedor, su comisión se recalcula sobre la venta nueva (D-047).
- **Reglas:**
  - Solo se separan ventas cerradas, cobradas en caja, de más de $0 y sin notas de crédito.
  - El Consumidor Final no tiene cuenta corriente, así que no se separa. Hay que elegir el cliente.
  - Se permite aunque la categoría del cliente no tenga cuenta corriente habilitada, porque el saldo termina en cero.
  - Las cajas de los pagos tienen que estar abiertas, porque el recibo entra en su turno. La reversión de la original no necesita turno.
  - Pide permiso de ventas y de clientes.
- **Comprobante del recibo:** nueva página `/comprobante/recibos/[id]` para imprimir o guardar como PDF. Se manda por mail desde la casilla conectada, con el PDF adjunto, igual que la venta. Si no hay casilla conectada, abre el programa de mail. Muestra el concepto (la venta pagada o «Pago a cuenta»), el medio y el total. No muestra la caja ni la comisión, que son internas. Se llega desde el detalle del recibo y desde los recibos de la venta.
- **Base:** la migración 0031 amplía `correo_envios.tipo` para aceptar `recibo`. Es aditiva y solo amplía los valores permitidos.
- **Código:** `separarComoRecibo` (en `lib/ventas.ts`), `insertarRecibo` (en `lib/recibos.ts`, compartido con `registrarRecibo`) y `armarRecibo` (en `lib/correo.ts`).
- **Tests:** `apps/panel/test/separarRecibo.test.ts`.

## D-053 · Estadísticas que faltaban
- **Estado:** Aceptada (ítem 7 de la lista de pendientes). Sin cambios en la base.
- **Ingresos, egresos y ganancia:** nuevo gráfico de líneas por día (o por mes si el período supera los 62 días).
  - **Ingresos:** ventas cerradas (las notas de crédito restan) más ingresos manuales de caja.
  - **Egresos:** compras cerradas más egresos manuales de caja (gastos).
  - **Ganancia:** ingresos menos egresos.
  - Los movimientos manuales anulados no cuentan.
  - Es un resultado de caja simple, distinto de la «rentabilidad estimada», que usa el costo de lo vendido.
- **Ventas por caja:** ya existía; reparte por pago (D-046).
- **Tocar una barra abre su detalle:**
  - En medio, caja, usuario, productos, clientes, tipo y proveedores lleva a `/estadisticas/comprobantes`, que lista los comprobantes de esa barra usando el informe de Ventas o Compras (D-051) con el mismo período.
  - En las ventas por día o por mes abre el informe de Ventas de ese día o mes.
  - En los gráficos de saldo y deuda lleva a la caja, al cliente o al revendedor.
  - Las barras con enlace también figuran como enlace en «Ver como tabla».
- **CSV:** el gráfico de líneas exporta una fila por línea y por período.
- **Tests:** `apps/panel/test/estadisticas.test.ts`.

## D-054 · Historial completo del producto
- **Estado:** Aceptada (ítem 8 de la lista de pendientes). Migración aditiva 0032: tabla `producto_cambios`, append-only, con RLS.
- **Qué hace:** la ficha del producto muestra «Historial del producto», del más nuevo al más viejo, con filtros Todo, Ventas, Compras, Stock, Precios y Datos. Incluye:
  - ventas y notas de crédito, y compras, con enlace al comprobante;
  - movimientos propios de stock: ajustes, saldo inicial, elaboraciones, devoluciones y anulaciones;
  - cambios de precio por lista, de costo y de datos (código, nombre, rubro, tipo, unidad, IVA, se vende, se compra, activo, stock mínimo e ideal, proveedor, datos extras y publicación web).
  - Cada entrada muestra quién lo hizo y, en los cambios, de dónde vino: edición manual, compra, modificación masiva, importación o receta.
- **Cómo se registra:**
  - Triggers en `productos` y `producto_precios` anotan cada cambio real (antes → después), así ningún camino del código se lo saltea.
  - La aplicación indica usuario y origen con `marcarOrigen` (es `set_config` local a la transacción). Si un camino no lo indica, queda con origen «Sistema» y sin usuario.
  - Guardar sin cambios no anota nada.
  - Los movimientos de stock de ventas y compras no se repiten: ya figuran como venta o compra.
  - Ventas, compras y stock siguen leyéndose de sus libros; la tabla nueva solo guarda los cambios de datos, costo y precio.
- **Sin FK al producto:** así se puede seguir eliminando un producto sin movimientos. Al eliminarlo, el borrado de sus precios no se anota.
- **Tests:** `apps/panel/test/historialProducto.test.ts`.

## D-055 · Comentarios en clientes y proveedores
- **Estado:** Aceptada (ítem 9 de la lista de pendientes). Migración aditiva 0033: tabla `persona_comentarios`, con RLS.
- **Qué hace:** en la ficha del cliente y del proveedor hay un bloque «Comentarios» para agregar, editar y eliminar notas libres de hasta 1000 caracteres. Cada comentario muestra la fecha, el usuario y, si se editó, cuándo y quién. El buscador de Clientes y de Proveedores también busca en los comentarios vigentes, sin tildes ni mayúsculas.
- **Reglas:**
  - Editar actualiza el texto y guarda quién y cuándo. El texto anterior queda en la auditoría.
  - Eliminar oculta el comentario (`eliminado_en`), sin borrar la fila.
  - Los comentarios no tocan dinero ni stock.
  - Cualquier usuario con acceso a Clientes o Proveedores puede comentar, editar y eliminar, igual que en el prototipo. El servidor valida el permiso de la sección.
- **Tests:** `apps/panel/test/comentarios.test.ts`.

## D-056 · Ventas y compras abiertas en la ficha
- **Estado:** Aceptada (ítem 10 de la lista de pendientes). Sin cambios en la base.
- **Qué hace:** la ficha del cliente lista sus ventas abiertas y la del proveedor, sus compras abiertas. Cada una muestra cantidad de ítems, total, quién la cargó y la última modificación, con «Continuar» (abre la venta o compra para seguir) y «Descartar» (pide confirmación). Antes la ficha del cliente solo tenía «Continuar» y la del proveedor no las mostraba.
- **Reglas:** son las mismas ventas y compras abiertas de su sección, compartidas entre usuarios; descartar usa la misma acción y el mismo permiso que en Ventas o Compras. Al descartar se actualiza también la ficha.
- **Tests:** `apps/panel/test/comprasAbiertas.test.ts` (compras abiertas por proveedor).

## D-058 · Código automático de producto
- **Estado:** Aceptada (ítem 12 de la lista de pendientes). Sin cambios en la base.
- **Qué hace:** al crear un producto desde el formulario sin código, toma el siguiente número libre: el mayor código solo numérico del comercio más 1, o «1» si no hay ninguno. Los códigos con letras (por ejemplo 120A) no cuentan. El campo muestra «Automático» como ayuda.
- **Reglas:**
  - Solo al crear. Al editar, el código queda como lo deje el usuario, y se puede vaciar.
  - La importación conserva lo que trae el archivo.
  - Cada comercio numera aparte.
  - Un bloqueo por comercio evita que dos altas simultáneas tomen el mismo número. El índice único de la base es la segunda barrera.
- **Código:** `siguienteCodigoNumerico` (pura, en `packages/dominio/src/codigos.ts`).
- **Tests:** `packages/dominio/test/codigos.test.ts` y `apps/panel/test/codigoAutomatico.test.ts`.

## D-057 · Duplicar producto
- **Estado:** Aceptada (ítem 11 de la lista de pendientes). Sin cambios en la base.
- **Qué hace:** la ficha del producto tiene el botón «Duplicar». Crea una copia con:
  - nombre «(copia)»;
  - los mismos datos, costo, IVA, rubro, tipo, unidad, proveedor, datos extras, stock mínimo e ideal, precios de todas las listas, receta (ingredientes, rinde e instrucciones);
  - **stock en 0**: no se copia ningún movimiento.
  - La copia no queda publicada en la web.
  - Al terminar abre la ficha de la copia, con un aviso para revisar el nombre y el código.
- **Código:** propone el siguiente con letra sobre la raíz del original (123 → 123A → 123B…, también duplicando 123A). Si el original no tiene código, no tiene raíz numérica o ya no hay letra libre, usa el código automático (D-058).
- **Historial:** el alta queda en el historial del producto (D-054) con origen «Edición manual».
- **Tests:** `apps/panel/test/duplicarProducto.test.ts` y `packages/dominio/test/codigos.test.ts`.

## D-059 · Listas de precios para distribuidores
- **Estado:** Aceptada (ítem 13 de la lista de pendientes). Sin cambios en la base.
- **Qué hace:** la lista de precios (imprimir, PDF o CSV) suma la opción «Para distribuidores». Con ella:
  - cada precio de un producto que se vende por peso muestra también cuánto sale 1 kg;
  - el encabezado dice «precios mayoristas con IVA incluido»;
  - al pie va la leyenda de mayorista con el teléfono y el mail de Ajustes → Empresa.
- **Columnas opcionales:** rubro (como hasta ahora; se puede quitar), proveedor y costo. El costo solo lo ve el administrador: el servidor lo descarta para cualquier otro rol aunque lo pida en la dirección. El CSV sigue las mismas columnas y agrega «<lista> por kg» en la versión para distribuidores.
- **Unidades de peso:** la unidad es texto libre por comercio. Se reconocen «kg», «g» y variantes, con o sin cantidad («100 g», «0,5 kg», «250 gr»). El precio por kg se calcula en centavos enteros, redondeando al centavo con la mitad hacia arriba. Otras unidades no muestran precio por kg.
- **Código:** `precioPorKilo` y `gramosDeUnidad` (puras, en `packages/dominio/src/peso.ts`).
- **Tests:** `packages/dominio/test/peso.test.ts` y `apps/panel/test/productosExtras.test.ts`.

## D-060 · Página principal y prueba gratuita
- **Estado:** Aceptada (pedido del dueño del 09/12). Migración **0034** (aditiva).
- **Qué hace:** la raíz del sitio (saasgestion.com.ar) pasa a ser una página pública de una sola pantalla: qué hace el sistema, cómo empezar, preguntas frecuentes, el formulario de **prueba gratuita** y el de **ingreso** (el mismo de `/ingresar`). Si hay una sesión abierta, el encabezado ofrece «Ir a mi panel».
- **Alta de prueba:** pide nombre del comercio, rubro (lista fija; cualquier otro valor queda «general»), nombre, correo, contraseña y aceptar las condiciones de la prueba. El comercio queda en estado `prueba` con la persona como administradora, se abre la sesión y se muestra `/bienvenida` con el identificador para ingresar y por dónde empezar a configurar. El comercio arranca vacío: cajas, medios, listas y productos los carga cada uno.
- **Identificador:** sale del nombre (sin acentos ni símbolos, minúsculas y guiones). Si ya existe, se usa el siguiente con sufijo (`-2`, `-3`…). Función pura `candidatosDeIdentificador` en `packages/dominio/src/identificador.ts`.
- **Contra altas automáticas, sin servicios pagos:** campo trampa oculto; máximo **3 altas por IP** y **50 en total** cada 24 horas. Se guarda el hash de la IP (nunca la IP) en `altas_prueba`, que tiene `tenant_id` y RLS; el conteo entre comercios se hace solo con la función `app.altas_prueba_recientes`, que devuelve un número. Comercio y registro del alta entran en la misma transacción.
- **Producción:** el formulario está abierto siempre fuera de producción. En producción se muestra solo con la variable `PRUEBA_GRATUITA=activa`; sin ella aparece «escribinos y te damos acceso». Antes de activarla hay que aplicar la migración 0034 en la base de producción (con el OK del dueño). *(Cambiado por D-103: desde la v2.0 está abierta también en producción.)*
- **Pendiente:** duración de la prueba y qué pasa al vencer (junto con planes y cobro), confirmación del correo, aviso al dueño por cada alta y plantillas de configuración por rubro.
- **Tests:** `packages/dominio/test/identificador.test.ts` y `apps/panel/test/altaPrueba.test.ts` (alta, sufijo, límite por IP, validación, rubro, aislamiento del registro, interruptor de producción).

## D-061 · Logo de la marca
- **Estado:** Aceptada (el dueño eligió la idea 3 de cuatro, el 09/12). Sin cambios en la base.
- **Qué es:** un mundo con su órbita. Representa un sistema integral: todo el comercio en un solo lugar y siempre en marcha. Usa los colores de la página (verde #1c9764, turquesa #2bb3a3, verde oscuro #12704a). La órbita pasa por detrás del mundo y vuelve por delante, con un punto que la recorre.
- **Versiones:** completa (con paralelos) y simple (sin paralelos y con trazos más gruesos) para la pestaña del navegador.
- **Dónde está:** componente `apps/panel/app/Logo.tsx` (encabezado y pie de la página principal, pantalla de ingreso), ícono de la pestaña `apps/panel/app/icon.svg` y archivo suelto `apps/panel/public/logo.svg` (para mails, redes, etc.). El panel de cada comercio sigue mostrando el logo propio del comercio (Ajustes → Empresa).

## D-062 · Marca SaaS Gestión al pie del sistema y de los mails
- **Estado:** Aceptada (pedido del dueño del 09/12). Sin cambios en la base.
- **Qué hace:** al pie de cada pantalla del panel y del ingreso va un pie sutil (gris, letra chica) con el logo, «SaaS Gestión» (vínculo a saasgestion.com.ar) y «¿Consultas? saasgestion.arg@gmail.com». La página principal suma el mismo contacto en su pie.
- **Mails de comprobantes:** debajo de los datos del comercio, una línea separada: «Enviado con SaaS Gestión · saasgestion.arg@gmail.com» (en el HTML) y lo mismo con la web en la versión de texto. Va sin imagen, porque muchos clientes de mail no cargan imágenes. El PDF adjunto no cambia.
- **Dónde está:** datos de la marca en `apps/panel/lib/marca.ts` (son de la plataforma, no de un comercio), pie en `apps/panel/app/PieMarca.tsx`.
- **Logo para descargar:** PNG transparente, sobre blanco y sobre negro (ícono solo y con el nombre), fuera del repo.
- **Tests:** `apps/panel/test/correoPuro.test.ts` (el pie aparece en HTML y texto).

## D-063 · ARCA: cada comercio delega la facturación y suma el gestor como punto de venta
- **Estado:** Aceptada (pedido del dueño del 09/12). Reemplaza a D-007. Migración 0035, aditiva. Primera parte de la etapa 3: conexión, sin emitir comprobantes todavía.
- **Decisión:** integración **directa** con los servicios web de ARCA, sin intermediario. SaaS Gestión tiene un solo certificado a nombre de su CUIT; cada comercio le delega el servicio «Facturación electrónica» en el Administrador de Relaciones y crea un punto de venta para web services que usa solo el gestor. Las consultas y, más adelante, los comprobantes van a nombre del CUIT del comercio.
- **Motivo:** el comercio no tiene que generar certificados ni compartir su clave fiscal (lo hace todo desde la página de ARCA y lo puede revocar); la plataforma no guarda secretos de cada comercio; no hay costo por comprobante.
- **Pantalla:** Ajustes → ARCA (permiso de ajustes, validado en el servidor) con los dos pasos en ARCA, el CUIT (se propone el de Empresa, con dígito verificador) y el punto de venta, y «Verificar conexión». La verificación comprueba la delegación, que el punto de venta sea de web services y esté activo, y guarda el último número autorizado de cada comprobante que emite el comercio según su condición fiscal (D-043). Cambiar CUIT o punto de venta deja la conexión pendiente. Todo queda auditado.
- **Ambientes:** Production de Vercel usa producción de ARCA; cualquier otro entorno usa homologación, donde se consulta con el CUIT de la plataforma (ARCA de prueba no ve delegaciones reales).
- **Ticket de acceso:** ARCA no entrega otro mientras haya uno vigente, así que se guarda uno por ambiente para toda la plataforma, cifrado (AES-256-GCM, `ARCA_CIFRADO`), en una tabla que la aplicación no puede leer: solo la usa con dos funciones `SECURITY DEFINER`. Es la única tabla sin `tenant_id` de esta entrega porque es de la plataforma, no de un comercio.
- **Sin dependencias:** la firma CMS del pedido de acceso se arma con `node:crypto` y un codificador DER mínimo; openssl la verifica en los tests.
- **Configuración:** `ARCA_CUIT`, `ARCA_CERT`, `ARCA_CLAVE`, `ARCA_CIFRADO` (ver docs/ARCA.md, con los pasos para sacar los certificados de homologación y producción).
- **Pendiente:** emisión con `FECAESolicitar` (Factura A/B/C y notas de crédito, CAE, estados y reintentos sin duplicar), QR fiscal en el comprobante y el PDF, y pruebas en homologación antes de habilitarlo en producción.
- **Tests:** `apps/panel/test/arcaPuro.test.ts`, `apps/panel/test/arca.test.ts` y el dígito verificador del CUIT en `packages/dominio/test/fiscal.test.ts`.

## D-064 · Factura electrónica con CAE
- **Estado:** Aceptada (pedido del dueño del 10/12). Migración 0036, aditiva: la venta no cambia; su comprobante fiscal vive en `comprobantes_arca`. Dependencia nueva chica: `qrcode-generator` (MIT, sin dependencias) para el QR fiscal.
- **Qué hace:** con ARCA conectado (D-063), cada factura A/B/C y nota de crédito se emite sola al cerrarla (`FECAESolicitar`). Si falla, la venta se cierra igual y se reintenta desde su detalle. Detalle de datos y reglas en docs/ARCA.md.
- **Nunca dos veces:** el pedido se guarda `pendiente` con su número antes de llamar a ARCA; el reintento consulta ese número (`FECompConsultar`) antes de pedir otro. Una emisión a la vez por comercio.
- **Lo emitido es definitivo:** un comprobante emitido no se modifica ni se borra (trigger en la base). Una venta con CAE no se anula, no se edita ni se separa como recibo: se corrige con nota de crédito (cambia D-019/D-020/D-052 para estas ventas).
- **Nota de crédito:** copia la letra de su factura y va asociada a ella (exige que tenga CAE); sin origen, lleva período asociado. Sobre un remito no se emite.
- **Importes:** IVA por alícuota calculado sobre el total de cada alícuota (cumple la tolerancia de ARCA); el comprobante emitido muestra lo informado a ARCA.
- **Comprobante:** tipo y número fiscal, datos del cliente, CAE, vencimiento y QR fiscal en pantalla, impresión, mail y PDF.
- **Pendiente:** ingresos brutos e inicio de actividades del emisor en el impreso, servicios, moneda extranjera, FCE MiPyME, reintento automático de pendientes y listado de rechazos.
- **Tests:** `packages/dominio/test/arca.test.ts` (letra, receptor, importes, QR) y `apps/panel/test/facturacion.test.ts` (emisión, numeración, rechazo, cortes antes y después de autorizar, notas asociadas, bloqueos, protección en la base y aislamiento, con ARCA simulado).

## D-065 · Ingresos brutos e inicio de actividades del emisor
- **Estado:** Aceptada (pedido del dueño del 10/12). Migración 0037, aditiva.
- **Por qué se cargan a mano:** ARCA no los da. Ingresos brutos es provincial y ARCA no tiene el número. Para el inicio de actividades, el padrón de ARCA solo informa el mes de alta de cada impuesto, que no es lo mismo, y consultarlo pide habilitar otro servicio con el certificado. Se cargan una vez en Ajustes → Empresa.
- **Por defecto:** sin número de ingresos brutos se imprime el CUIT, que en muchas provincias es el mismo número. El inicio de actividades es una fecha que no puede ser futura.
- **Dónde salen:** solo en los comprobantes con CAE (pantalla, impresión y PDF), junto con la condición frente al IVA del emisor.
- **Tests:** `apps/panel/test/empresa.test.ts`.

## D-066 · Producción no se publica con migraciones pendientes
- **Estado:** Aceptada (10/12, después de que el despliegue del #67 rompiera el ingreso en producción: el panel leía columnas de la 0037, que no estaba aplicada).
- **Regla:** en producción las migraciones siguen sin aplicarse solas, pero la compilación (`apps/panel/scripts/migrar.mjs`) comprueba contra `DATABASE_URL` que todas las de `packages/db/migraciones` estén aplicadas y sin cambios. Si falta alguna, la compilación falla con la lista de las que faltan y Vercel deja en línea la versión anterior.
- **Proceso:** un cambio con migración nueva avisa en el PR y en el informe que hay que aplicarla en producción (`scripts/db-migrar.sh`) antes de desplegar.

## D-067 · Marca de agua en la portada y enlaces internos visibles
- **Estado:** Aceptada (pedido del dueño del 10/12). Sin cambios en la base.
- **Marca de agua:** la portada de la página principal lleva el logo (D-061) en grande, tenue (9 % de opacidad, 7 % en celular) y apenas girado, detrás del texto. No se puede seleccionar ni tapa los botones.
- **Enlaces internos:** «Probalo gratis», «Ya tengo cuenta» e «Ingresar» llevan a su sección dejando lugar para el encabezado fijo (`scroll-margin-top`), así los títulos «Prueba gratuita» e «Ingresar» quedan a la vista.

## D-068 · Producción puede probar ARCA en homologación
- **Estado:** Aceptada (pedido del dueño del 10/12: hacer la primera prueba de facturación desde www).
- **Regla:** en Production de Vercel, `ARCA_AMBIENTE=homologacion` baja la instalación al ARCA de prueba. Solo baja: un Preview nunca pasa a producción de ARCA. Sin esa variable, Production sigue en producción de ARCA (D-063).
- **Mientras dure:** todos los comercios de la instalación que conecten ARCA lo hacen contra homologación, y la página de ARCA y el comprobante avisan que es de prueba y sin validez fiscal. Para facturar de verdad se borra la variable y se vuelve a desplegar; cada comercio vuelve a tocar «Verificar conexión».
- **Lo de prueba no traba:** cada comprobante guarda su ambiente. Uno de homologación que quedó en la base no impide anular ni editar la venta cuando la instalación vuelve a producción; uno de producción traba siempre.
- **Tests:** `apps/panel/test/arcaPuro.test.ts` (ambiente) y `apps/panel/test/facturacion.test.ts` (bloqueo por ambiente).

## D-069 · Términos y condiciones del servicio
- **Estado:** Aceptada (pedido del dueño del 10/12). Migración 0038, aditiva (su comentario dice D-067: se renumeró al cruzarse con otra decisión, y la migración ya aplicada no se edita). **Texto pendiente de revisión por un abogado.**
- **Qué hace:** página pública `/terminos` con los términos para la prueba gratuita y los planes pagos futuros. Se enlaza desde la casilla del alta de prueba, el pie de la página principal y el pie de todas las pantallas (`PieMarca`).
- **Contenido:** identifica al prestador (titular, CUIT y domicilio en `apps/panel/lib/marca.ts`, datos de la plataforma). Deja a cargo del comercio sus datos, sus resultados y sus obligaciones. En facturación (ARCA, D-063/D-064), cada comprobante se emite a nombre y bajo la exclusiva responsabilidad del comercio. La plataforma solo transmite con su certificado, no es agente ni responsable solidario, no responde por ARCA, multas ni datos cargados, y el comercio la mantiene indemne. También cubre la Ley 25.326, con el comercio como responsable y la plataforma como encargada del tratamiento. Limita la responsabilidad a lo pagado en los últimos 12 meses y excluye lucro cesante y daños indirectos. Tiene arrepentimiento de 10 días y baja sin penalidad para el plan pago, cambios con 30 días de aviso, y jurisdicción en los tribunales de Mendoza.
- **Límite legal:** no se puede dispensar por adelantado el dolo ni la culpa grave (art. 1743 CCyC), y en contratos por adhesión o de consumo son nulas las cláusulas que desnaturalizan obligaciones o renuncian derechos (arts. 988 CCyC y 37 Ley 24.240). Por eso el texto lo dice expresamente y tiene cláusula de divisibilidad: un juez puede caer una cláusula sin voltear el resto.
- **Aceptación:** la casilla del alta es obligatoria y el formulario manda la versión que la persona vio. El servidor valida las dos cosas con Zod; si la versión no es la vigente, rechaza el alta y pide recargar. Se guarda una constancia en `aceptaciones_terminos`, en la misma transacción que el comercio, con la versión, el administrador, la fecha (UTC) y el hash de la IP. Es un libro de solo agregar: con `tenant_id` y RLS, y la aplicación solo puede leer e insertar.
- **Versiones:** el texto vive en `apps/panel/lib/terminos.ts`. Cambiar el fondo exige una versión nueva (`TERMINOS_VERSION`, fecha AAAA-MM-DD).
- **Pendiente:** revisión legal; pedir aceptación a los comercios ya creados (Mística incluida) y a cada versión nueva al ingresar; plazo de la prueba; botones de baja y de arrepentimiento en el sitio cuando haya cobro (normativa de contratación a distancia).
- **Tests:** `apps/panel/test/altaPrueba.test.ts` (constancia con versión y administrador, rechazo con versión vieja o sin aceptar, solo agregar, aislamiento y contenido mínimo del texto).

## D-070 · Conexión con ARCA tolerante a su TLS, y horas en formato de 24 h
- **Estado:** Aceptada (11/12, primera verificación real de Mística en producción: «No se pudo comunicar con ARCA»).
- **TLS de ARCA:** los servidores de ARCA negocian parámetros Diffie-Hellman que OpenSSL 3 rechaza con su nivel de seguridad por defecto («dh key too small»). Las llamadas a ARCA usan su propio agente HTTPS (`lib/arcaHttp.ts`) con `DEFAULT@SECLEVEL=1` y TLS 1.2 como mínimo, solo para ARCA; el resto del sistema no cambia.
- **Diagnóstico:** si la conexión se corta, el mensaje suma un dato técnico corto (código o motivo) y el error completo queda en el log del servidor.
- **Ajustes → ARCA:** al guardar o verificar, la página se vuelve a leer y aparece «Verificar conexión» sin salir y volver a entrar.
- **Horas:** el ICU actual formatea `es-AR` en 12 h sin «a. m./p. m.» (13:14 salía «01:14»). Todas las fechas con hora usan `hourCycle: 'h23'`.
- **Tests:** `apps/panel/test/arcaPuro.test.ts` (dato técnico del corte). El agente se probó a mano contra un servidor con DH de 1024 bits: `fetch` común falla con `dh key too small` y el de ARCA conecta.

## D-071 · Puesta al día con el prototipo el día del corte
- **Estado:** Aceptada (11/12). El dueño eligió poner al día el mismo comercio y no archivarlo para cargarlo de cero, para no perder la conexión con ARCA, la factura con CAE, el correo, los usuarios y los ajustes. Sin migraciones: usa los tipos `ajuste` que ya existen en los libros de cuenta corriente y stock, y los ingresos y egresos de caja.
- **Contexto:** Mística se cargó en producción el 2/12 (D-042) y siguió operando en el prototipo. El día del corte la base tiene los datos del 2/12 más lo que se haya hecho en el sistema.
- **Cómo:** `cargar-prototipo.ts --poner-al-dia` con el volcado del día, sobre el comercio que ya existe:
  - La importación corre con «actualizar»: da de alta lo nuevo, con su saldo y stock inicial, y en lo que ya existe pone al día datos, costos y precios. Una celda vacía no borra lo cargado.
  - **Saldos de cuenta corriente, stock y cajas** se igualan con el valor del prototipo: se registra **solo la diferencia** como un movimiento nuevo (`ajuste` en cuenta corriente y stock, ingreso o egreso en caja), con el concepto «Puesta al día con el prototipo (dd/mm/aaaa)». Nunca se modifica ni se borra un movimiento anterior (append-only). Las cuentas son exactas, con enteros (`ajusteParaIgualar` en `packages/dominio`).
  - Una caja cerrada se abre contando su saldo actual, sin diferencia de apertura, porque una caja cerrada no admite movimientos. Una caja que falta se crea.
  - **Recetas:** quedan iguales a las del prototipo. Se quitan los ingredientes que ya no van (primero, para no armar una receta circular de paso), se suman los nuevos y se corrigen cantidades, rinde e instrucciones.
  - **Lo que está solo en el sistema** (clientes, productos, recetas o cajas que el prototipo no trae) no se toca: se lista para que el dueño decida si lo archiva.
  - El prototipo es la referencia ese día: un precio o un dato cambiado a mano en el sistema después del 2/12 vuelve al valor del prototipo.
- **Se puede correr de nuevo:** con el mismo volcado, la segunda vez no registra nada. `--simular` muestra qué cambiaría sin guardar.
- **Control:** la tabla de control suma el saldo de cada caja. Lo que está solo en el sistema también suma en los totales, así que una diferencia ahí se explica con esa lista.
- **Ensayo local** (datos anonimizados del 25/11, con un cliente y un producto nuevos, un saldo, un stock, una receta y una caja cambiados): un ajuste de cada uno, todos los totales y las 7 cajas coinciden, y la segunda corrida no ajusta nada. Tarda segundos en local.
- **Tests:** `packages/dominio/test/puestaAlDia.test.ts` (diferencia exacta) y `apps/panel/test/puestaAlDia.test.ts` (saldos, stock, recetas, cajas, idempotencia, lo que está solo en el sistema y aislamiento por comercio).

## D-072 · Correcciones del dueño en Cajas, Ajustes y Clientes (11/12)
- **Estado:** Aceptada. Una migración aditiva (0039).
- **Ajustes → Cajas:** ya no muestra los medios de pago (quedan solo en Ajustes → Retenciones y medios). Cada caja dice si **concilia** (digital) o no (efectivo, arqueo) y, si concilia, **con qué caja** (a cuál pasa el neto) y cada cuánto avisa. Es la misma configuración de D-048, que sale de la pantalla de conciliar y pasa a Ajustes.
- **Cajas:** movimiento manual, transferencia, conciliar, apertura, cierre y reapertura son **botones que abren una ventana emergente** (`Emergente.tsx`, genérica). El historial de conciliaciones sigue en su pantalla.
- **Eliminar cajas archivadas** (decisión del dueño: «ocultarlas de la lista»): el libro de caja es de solo agregar, así que no se borra nada. `cajas.oculta_en` marca que la caja se sacó de la lista para siempre; solo una caja archivada se puede eliminar, no se puede reactivar, deja de ser destino de conciliación de otras cajas y deja de estar habilitada en los medios de pago. Sus movimientos, cierres y conciliaciones quedan.
- **Clientes:** la ficha muestra la **categoría** arriba, con lo que implica (descuento, cuenta corriente, lista, venta a costo), y se cambia con un desplegable que guarda al elegir (`cambiarCategoriaCliente`, auditado, valida que la categoría sea del comercio y esté activa). El buscador y el listado muestran la categoría con su descuento y cuenta corriente, y se puede buscar por categoría.
- **Producción:** la migración 0039 se aplica sola en staging/Preview; en producción hay que aplicarla antes (o junto con) el despliegue, porque Ajustes → Cajas lee `oculta_en`.
- **Tests:** `apps/panel/test/ajustesCajas.test.ts` (configuración de conciliación en ajustes; eliminar solo archivadas, no se reactiva, conserva el libro, aislamiento y permisos) y `apps/panel/test/personas.test.ts` (cambio de categoría, descuento y cuenta corriente en el listado, búsqueda por categoría, aislamiento).

## D-073 · Sumar a Mística la producción de Primal (14/12)
- **Estado:** Aceptada. Sin migraciones. El dueño eligió que las recetas usen **insumos propios de Primal**, con el costo y la unidad del gestor de Primal, para que el costo quede igual que allá (el stock de esos insumos va aparte del de Mística; se pueden unificar después desde Recetas).
- **Contexto:** Primal (tinturas, extractos y cápsulas) se llevaba en un gestor aparte. Mística ya tenía los 16 productos de Primal como reventa (costo = lo que le pagaba a Primal). Ahora los elabora como el resto de su producción.
- **Cómo:** `scripts/sumar-carpeta.ts` con `lib/sumarCarpeta.ts`, genérico para sumar los datos de otro gestor a un comercio que ya opera (no es la puesta al día de D-071: el archivo no es la referencia de todo el comercio):
  - Proveedores y clientes **nuevos** se dan de alta; los que ya están no se tocan.
  - Un producto con **código** tiene que existir: se ponen al día solo las columnas con dato (costo y precio mayorista). Un código que no existe frena todo antes de guardar.
  - Un producto **sin código** es nuevo y toma el siguiente código numérico libre (D-058).
  - Las **recetas** del archivo quedan iguales a las del archivo; las demás no se tocan.
  - **Saldos de clientes:** se registran aparte, con el concepto «Saldo traído de <origen>»: saldo inicial si el cliente es nuevo, ajuste que **suma** si ya existía (nunca iguala ni pisa). Una sola vez por cliente y origen.
  - **Notas** (responsable, horarios, redes) como comentario del cliente, una sola vez.
  - Se puede correr de nuevo sin duplicar nada; `--simular` muestra qué cambiaría.
- **Datos de Primal** (`generar.ts` en los archivos del proyecto, `primal/`): 18 insumos más «Costos Fijos Primal por unidad» ($ 1.337,50 = fijos del mes $ 267.500 ÷ 200 unidades, como calcula el gestor de Primal), que va en cada receta con cantidad igual al rinde. Así el costo de receta del sistema es exactamente el del gestor de Primal. Costo y precio mayorista de los 12 productos con receta; precio mayorista de los 4 sin receta (Diente de León, Hipérico, Curcubita, Pasionaria), que conservan su costo. El precio minorista de Mística no se toca. 24 clientes como «6. MAYORISTA» (Diego Herrera sin categoría); saldo de Gabriela Pedernera $ 9.000. Lo que Mística le debía a Primal ($ 32.250) no se carga: ahora es el mismo comercio. El historial de ventas y compras de Primal queda en su gestor.
- **Si Mística activa los costos fijos** del sistema, se suman también a estos productos, encima del fijo de Primal que ya va en la receta.
- **Ensayo:** sobre una copia anonimizada de Mística (datos del 25/11) los 12 costos de receta coinciden con el gestor de Primal y la segunda corrida no cambia nada.
- **Tests:** `apps/panel/test/sumarCarpeta.test.ts` (código inexistente frena sin guardar, simulación, código automático, costo y precio, receta, saldo nuevo y sumado, notas, aislamiento por comercio, segunda corrida sin cambios).

## D-074 · IVA como costo, por comercio (14/12)
- **Estado:** Aceptada (OK del dueño: «Sí, como lo propusiste»). Migración aditiva 0040. **La factura B se corrigió en D-081**: va con el costo final, sin dividir ni sumar IVA.
- **Contexto:** el precio se calculaba como costo × (1 + utilidad) × (1 + IVA). Un comercio que no toma el IVA de sus compras como crédito fiscal (Mística) paga ese IVA como un costo más.
- **Decisión:** ajuste por comercio en **Ajustes → Precios e IVA** (`empresa.iva_en_costo`), apagado por defecto (un responsable inscripto sigue como antes). Activado:
  - El precio es costo × (1 + utilidad): la utilidad se calcula y se muestra sin IVA. **Los precios guardados no cambian**; como la utilidad no se guarda, la que se ve sube sola.
  - Una compra con **factura A o B** deja en el producto el costo con el IVA integrado (`costoConIva`, redondeo mitad hacia arriba al centavo). En «Nueva compra», el costo sugerido de un renglón de factura A/B es el costo sin IVA (y se convierte al cambiar el comprobante), así el IVA no se suma dos veces.
  - Rentabilidad de Estadísticas = precio cobrado − costo actual (sin descontar IVA).
  - La alícuota de cada producto se sigue usando para los comprobantes (IVA discriminado en facturas).
- **Ajuste único al activar:** la pantalla lista los productos activos con IVA y costo, agrupados por proveedor, con el costo con IVA al lado; de entrada tilda los que tienen su **última compra con factura A o B**, y se pueden tildar proveedores enteros (el historial de compras del prototipo no se migró, así que lo cargado antes de la puesta en marcha se elige a mano). Al confirmar, en una sola transacción: suma el IVA al costo de los tildados (historial del producto con origen «masiva»), marca el comercio y queda en auditoría. No se puede activar dos veces (no suma el IVA dos veces). Desactivar no revierte costos.
- **No cambia:** los productos con receta toman el costo de sus ingredientes al «Aplicar costo»; si un insumo subió por el ajuste, conviene volver a aplicar el costo de la receta.
- **Producción:** las migraciones 0040 a 0043 se aplicaron a mano en la rama main de Neon el 14/12, antes del deploy (SQL en los archivos del proyecto, `lote-correcciones/aplicar-0040-0043/`).
- **Tests:** `packages/dominio/test/ivaEnCosto.test.ts` y `apps/panel/test/ivaEnCosto.test.ts` (propuesta por última compra, permisos y aislamiento, ajuste sin tocar precios y una sola vez, compras A/B/remito, mantener utilidad, rentabilidad, desactivar).

## D-075 · Revendedor solo en clientes que lo permiten (14/12)
- **Estado:** Aceptada. Migración aditiva 0041 (`clientes.permite_revendedor`, arranca en «no» para todos, como eligió el dueño).
- En la ficha del cliente, «Permite revendedor». En la venta, el revendedor deja de estar siempre a la vista: es un botón «+ Revendedor» que aparece solo para esos clientes (con «Quitar revendedor»). Al cambiar a un cliente que no lo permite, se quita.
- El servidor rechaza una venta con revendedor a un cliente sin el tilde, salvo al **editar** una venta que ya lo tenía (para no trabar correcciones de ventas viejas). La comisión no cambia.
- Un alta o edición rápida del cliente que no manda el dato lo conserva.
- **Tests:** `apps/panel/test/revendedores.test.ts`.

## D-076 · Pedidos de clientes en el Inicio, por prioridad (14/12)
- **Estado:** Aceptada. Migración aditiva 0042 (`ventas_abiertas.prioridad`; los pedidos pendientes que ya existían toman el orden de antes).
- **Error corregido:** «Guardar como pedido» a veces grababa una venta abierta común (no aparecía en «Pedidos de clientes»): un render intermedio, por ejemplo el de un guardado automático en curso, volvía a dejar el borrador con `pedido: false` antes de enviarlo. Ahora el guardado recibe `pedido: true` explícito. Después de guardar va al Inicio.
- Los pedidos se muestran en el orden de prioridad (abierto si hay alguno); ▲▼ los cambia de lugar al instante y lo guarda sin recargar. El servidor renumera 1..n. Los nuevos van al final; guardarlo de nuevo no le cambia el lugar; si deja de ser pedido, pierde la prioridad.
- **Tests:** `apps/panel/test/ventasAbiertas.test.ts`.

## D-077 · Lista de producción en el Inicio (14/12)
- **Estado:** Aceptada. Migración aditiva 0043 (`produccion_lista`: orden y lo agregado a mano; con RLS).
- Muestra los productos **con receta** que hay que elaborar (incluye los de Primal, D-073), calculado al vuelo (`faltaProducir`, en milésimas): disponible = stock − lo comprometido en pedidos pendientes; si queda bajo el mínimo se produce hasta el ideal (o el mínimo); sin mínimo, lo que falta para cubrir los pedidos. Lo agregado a mano se suma aparte.
- ▲▼ reordena (sin recargar), «Agregar a mano» con cantidad, «Quitar» lo agregado a mano, y «Elaborar» registra la elaboración de siempre desde el Inicio (mueve stock con su libro). Lo elaborado descuenta lo agregado a mano.
- La ven todos los roles (sección Productos, incluida cocina).
- **Tests:** `packages/dominio/test/produccion.test.ts` y `apps/panel/test/produccion.test.ts`.

## D-078 · Guardar sin volver a cargar la pantalla (14/12)
- **Estado:** Aceptada. Sin migraciones.
- Al guardar la ficha de un producto, cliente o proveedor, la acción ya devuelve la página actualizada (`revalidatePath` de esa ficha): se sacó el `router.refresh()` que la pedía otra vez (eran dos viajes por guardado).
- **Alta de producto:** ya no vuelve al listado. Queda en «Nuevo producto» con el aviso «Se creó…» (link a la ficha) y el formulario listo para el siguiente, conservando rubro, tipo, unidad, IVA y proveedor.
- Reordenar pedidos y producción cambia la pantalla al instante y guarda sin recargar.

## D-079 · Encabezado de la venta y top 5 del cliente (14/12)
- **Estado:** Aceptada. Sin migraciones.
- El cliente se ve grande (título de la venta) con su categoría, saldo y descuento; comprobante, lista y fecha quedan como texto. «✎ Editar» (o tocar el nombre) abre una ventana con cliente, comprobante, N° de factura, lista y fecha.
- **Top 5:** «Lo que más lleva este cliente»: los 5 productos con más unidades en sus ventas cerradas (las anuladas no cuentan, las notas de crédito restan), solo los que se siguen vendiendo, con el precio de la lista elegida; «+» los agrega. No se muestra para Consumidor Final.
- **Tests:** `apps/panel/test/frecuentesCliente.test.ts`.

## D-080 · Atrás / adelante y frase en la barra (14/12)
- **Estado:** Aceptada. Sin migraciones.
- Botones ← → en la barra de arriba: usan el historial del navegador (como Alt + ← / →) y se deshabilitan si no hay adónde ir (cada entrada del historial lleva su número).
- La frase del día pasa del pie del Inicio a la barra, a la derecha y en chico, en todas las pantallas; en pantallas angostas se oculta.

## D-081 · La factura B de compra va con el costo final (15/12)
- **Estado:** Aceptada (corrección del dueño: «como soy monotributo solo debo cargar el costo final, el IVA ya incluido»). Sin migraciones. Reemplaza lo dicho en D-074 sobre la factura B.
- **Contexto:** la factura B no discrimina IVA: el importe ya lo incluye. Con D-074 la compra B sugería el costo dividido por 1,21 y sumaba el IVA encima, como la A.
- **Decisión:** en compras, **solo la factura A (y la nota de crédito A) discrimina IVA**. La factura B, la nota de crédito B, el remito y «sin comprobante» se cargan con el **costo final**: no se divide, no se suma IVA al total y ese costo es el que queda en el producto. Vale para todos los comercios (es cómo funciona el comprobante, no una preferencia), con o sin «IVA como costo».
  - La factura B sigue pidiendo el N° de factura. La columna dice «Costo final» (o «Costo (sin IVA)» en la A).
  - El ajuste único de Ajustes → Precios e IVA ya no tilda de entrada los productos con última compra B (su costo ya trae el IVA).
  - Las compras B cargadas antes no se tocan (libro append-only): su detalle sigue mostrando el IVA que se sumó. Si alguna quedó mal, se corrige con «Modificar» (anula y reemplaza) cargando el costo final.
- **Tests:** `apps/panel/test/compras.test.ts`, `ivaEnCosto.test.ts` y `notasCreditoCompra.test.ts`.
## D-082 · Stock actual, ideal y mínimo editables en la ficha (15/12)
- **Estado:** Aceptada (pedido del dueño). Sin migraciones.
- En la ficha del producto, **Stock actual**, **Stock ideal** y **Stock mínimo** van uno al lado del otro y se editan ahí mismo: se guarda al salir del campo o con Enter (Escape vuelve al valor anterior).
- El stock actual **no se pisa** (libro append-only): el servidor bloquea el producto, calcula la diferencia con lo que hay y registra un **ajuste** por esa diferencia («Ajuste desde la ficha: de X a Y»), que se ve en el libro de stock y se puede revertir. Si no cambia, no registra nada. Mínimo e ideal se guardan en el producto (historial con origen «manual»).
- Permiso «productos», validado en el servidor (`fijarStockDesdeFicha`). Test en `apps/panel/test/stock.test.ts`.

## D-083 · El IVA se elige en la factura, no en el producto (15/12)
- **Estado:** Aceptada (pedido del dueño: «en el costo ya va a venir incluido y solo en lo que factura voy a poder elegir qué tipo de IVA tiene»). Sin migraciones.
- Con **IVA como costo** activado (D-074), el formulario del producto ya no muestra el IVA. Sin ese ajuste (un responsable inscripto) se sigue viendo, porque el precio lo suma.
- En una **venta con factura** y en una **compra con factura A**, la columna IVA es un selector en todos los renglones (antes solo en los ítems libres). De entrada trae la alícuota del producto; el servidor usa la del renglón (validada contra 0, 10,5, 21 y 27).
- En una compra con factura A, si se cambia la alícuota, queda en el producto para las próximas ventas y compras. Una venta no cambia el producto.
- Tests en `apps/panel/test/ventas.test.ts` y `compras.test.ts`.

## D-084 · Atrás / adelante debajo del menú y logo más grande (15/12)
- **Estado:** Aceptada (pedido del dueño: el menú quedaba cargado y el logo chico). Sin migraciones.
- Los botones ← → pasan a una franja debajo de la barra, a la izquierda. El logo del comercio pasa de 28 a 44 px de alto (hasta 180 de ancho). Reemplaza la ubicación dada en D-080.

## D-085 · Registrar elaboración en un emergente (15/12)
- **Estado:** Aceptada (pedido del dueño). Sin migraciones.
- «Registrar elaboración» es un botón que abre un emergente con la cantidad (de entrada, lo que rinde la tanda o lo que falta producir) y la tabla de **todo lo que se va a descontar**: ingrediente, cuánto descuenta, stock y cuánto queda (en naranja si queda negativo). Se acepta o se cancela; un doble clic no registra dos veces.
- El mismo emergente lo usa el botón «Elaborar» de la lista de producción del Inicio.

## D-086 · Ajustes a D-082, D-083 y D-084 (15/12)
- **Estado:** Aceptada (corrección del dueño: «no quiero editar nada si yo no entro al botón editar»). Sin migraciones.
- **Stock (reemplaza la edición en línea de D-082):** la ficha vuelve a mostrar Stock actual, ideal y mínimo solo para leer. Al tocar **Editar**, el formulario tiene **Stock actual** (o «Stock inicial» en un producto nuevo) al lado del mínimo y el ideal. Al guardar, si cambió, se registra un ajuste por la diferencia (mismo `fijarStockDesdeFicha`, append-only). Las cantidades se muestran para editar sin separador de miles y con coma decimal.
- **IVA (amplía D-083):** el producto **nunca** muestra la casilla de IVA, con o sin «IVA como costo», y el costo se llama solo «Costo». La alícuota se elige en la factura; en la compra con factura A queda en el producto.
- **Barra (amplía D-084):** se saca la frase del día de la barra (D-080). El logo pasa a 56 px de alto.

## D-087 · Categoría solo en «Modificar», cambio de usuario y frase en el Inicio (16/12)
- **Estado:** Aceptada (pedidos del dueño). Sin migraciones.
- **Clientes:** se saca el selector de categoría que estaba aparte en la ficha (la mostraba repetida). La categoría y sus condiciones se ven en «Condiciones comerciales» y se cambian solo desde «Modificar». En Proveedores ya era así.
- **Inicio:** «Cambiar de usuario» (con PIN, `/operador`) va al lado de «Cerrar sesión» y sale de Ajustes. La frase del día va al lado de la fecha (D-086 la había sacado de la barra).

## D-088 · Quitar renglones del pedido de mercadería pendiente (16/12)
- **Estado:** Aceptada (pedido del dueño). Migración aditiva 0044 (`productos.pedir_descartado_stock`).
- Cada renglón del «Pedido de mercadería pendiente» tiene ×. La mercadería anotada a mano se quita como antes (D-041). Un producto del catálogo se desmarca y, si está bajo el mínimo, se guarda el stock que tenía: no se vuelve a proponer hasta que el stock baje de ahí, se lo vuelva a marcar para pedir o se lo compre (la compra limpia la marca). Si se lo pide por id al armar una compra, sigue apareciendo.
- Permiso «compras», validado en el servidor (`quitarDelPedido`). Test en `apps/panel/test/pendientesChicos.test.ts`.

## D-089 · Compras: descuento por porcentaje o por total final (16/12)
- **Estado:** Aceptada (pedido del dueño: «igual que en ventas»). Sin migraciones.
- Botón «% descuento ⇄ $ total final» como en la venta. Por total final, la compra cierra exacto en ese importe (con IVA en la factura A): la diferencia se reparte en proporción al importe con IVA de cada renglón, así el IVA baja en la misma proporción; los centavos que quedan por redondeo van al IVA del renglón mayor. Se guarda el porcentaje equivalente. La compra abierta recuerda el modo.
- `calcularCompra(renglones, número | { totalFinal }, conIva)`. Tests en `packages/dominio/test/compraTotalFinal.test.ts` y `apps/panel/test/compras.test.ts`.

## D-090 · Estadísticas por tema (16/12)
- **Estado:** Aceptada (pedido del dueño; propuesta en `lote-correcciones/proximo-lote.md`). Sin migraciones.
- Pestañas **Resumen · Ventas · Productos · Clientes · Compras y proveedores · Caja**, con el mismo período para todas (se conserva al cambiar de tema). Cada gráfico tiene su tema; el Resumen muestra el resultado y la evolución de las ventas.
- Indicadores arriba con la **variación contra el período anterior** de igual largo (▲ verde si mejora, ▼ naranja si empeora; en compras, bajar es mejor). Ganancia bruta y margen %.
- **Productos:** análisis **ABC** (A = hasta el 80 % de lo vendido, B = hasta el 95 %, C = el resto; el que cruza el corte queda en la clase de arriba; cálculo en enteros, `clasificarAbc`) y **productos sin movimiento** (con stock y sin ventas en 60 días, ordenados por plata inmovilizada a costo).
- **Clientes:** nuevos (primera compra en el período) y los que volvieron, y **clientes que dejaron de comprar** (2 compras o más y más de 60 días sin comprar, por total histórico). Consumidor final no cuenta.
- **Ventas:** se suma «Ventas por comprobante». Cada tema enlaza su informe detallado (por producto, cliente o proveedor).
- Permiso «informes» y aislamiento por comercio. Tests en `packages/dominio/test/abc.test.ts` y `apps/panel/test/estadisticas.test.ts`.

## D-091 · Recargo: total final por encima del subtotal (16/12)
- **Estado:** Aceptada (OK del dueño en la tarjeta: «Como descuento negativo»). Migración 0045: deja `descuento_total` negativo y `descuento_pct` entre −999,99 y 100 en ventas y compras. No cambia importes guardados.
- En la venta y en la compra, un total final mayor que el subtotal es un **recargo**: se reparte entre los renglones igual que el descuento (sumando) y la venta o compra cierra exacto en ese total. Se guarda como descuento negativo y su porcentaje equivalente; máximo 999 %.
- Los comprobantes, la ficha y el mail muestran «Recargo: +$ X». Una venta o compra con recargo se edita por total final. La nota de crédito parcial aplica el mismo porcentaje (negativo).
- Tests en `packages/dominio/test/dominio.test.ts`, `compraTotalFinal.test.ts`, `apps/panel/test/ventas.test.ts` y `compras.test.ts`.
- **Producción:** 0044 y 0045 se aplican a mano antes del deploy (SQL en `lote-correcciones/aplicar-0044-0045/`). Aplicadas en Neon main el 16/12.

## D-092 · Historial completo del cliente (21/12)
- **Estado:** Aceptada (pedido del dueño: «quiero que me muestres todo en el historial… y cómo estaba el saldo en ese momento»). Adelanto de la v1.5. Sin migraciones.
- El historial de la ficha del cliente solo listaba la cuenta corriente, así que una venta cobrada en el momento no aparecía. Ahora `historialCliente` suma a los movimientos de la cuenta corriente las ventas y notas de crédito cobradas o devueltas en caja (las que no tienen movimiento de cuenta corriente), anuladas incluidas y marcadas.
- **Saldo de cada renglón:** para un movimiento, el que quedó después de él (como antes); para una venta en caja, el que tenía el cliente cuando se cargó. La venta en caja no cambia el saldo: su importe se ve en gris. Se ordena por el momento en que se registró; lo más nuevo primero, hasta 200 renglones.
- **Acciones desde cada venta:** ver, editar, comprobante / PDF, anular (pide motivo y genera los movimientos inversos, como siempre) y, si es en cuenta corriente, agregar un recibo imputado a esa venta. El servidor sigue validando cada acción.
- Test en `apps/panel/test/historialCliente.test.ts`.

## D-093 · Crédito por mercadería a retirar (21/12)
- **Estado:** Aceptada (pedido del dueño: «darme la opción de crédito por mercadería pendiente de retirar… y cuando retiren la mercadería, la dejo en cuenta corriente y me empata el saldo»). Migración 0046 (aditiva): columna `ventas.a_retirar` y tipo de movimiento de cuenta corriente `credito_a_retirar`. No cambia cómo se calculan los saldos: siguen siendo la suma de los movimientos.
- **Caso:** el cliente paga por adelantado (p. ej. link de Mercado Pago con la tarjeta de su empresa) y pide factura con un concepto («Almuerzo»); la mercadería la retira después.
- **Al facturar:** en el cobro, casilla «Crédito por mercadería a retirar». La venta se cobra como siempre (entra una sola vez a la caja elegida, con la comisión del medio) y además deja en la cuenta corriente del cliente un movimiento `credito_a_retirar` por el total, negativo: saldo a favor. Reglas: cliente identificado (no Consumidor Final), solo ítems libres (los productos se cargan al retirar, así el stock baja una sola vez), sin revendedor y total mayor a $ 0. Sirve con cualquier comprobante; la factura electrónica sale igual que en cualquier venta.
- **Al retirar:** venta común con los productos (remito o sin comprobante) y «Dejar en cuenta corriente»: baja el stock, no toca la caja y suma al saldo, que vuelve a 0. Aunque la categoría del cliente no tenga cuenta corriente, se permite mientras el saldo a favor cubra el total; si tiene cuenta corriente, lo que pase del crédito queda a cobrar. Al editar esa venta, el saldo se calcula sin la venta que se reemplaza.
- **Estadísticas:** la venta «a retirar» (y su nota de crédito) no se cuenta como venta en Inicio, Estadísticas, informes de comprobantes, informes de clientes ni en el perfil del cliente: se cuenta la venta del retiro, con sus productos y su ganancia. La caja la registra una sola vez, al cobrar.
- **Correcciones:** anular el crédito (si no tiene CAE) revierte la caja y el saldo a favor con movimientos inversos. La nota de crédito de un crédito a retirar devuelve desde una caja y cancela esa parte del saldo a favor (otro `credito_a_retirar`, positivo); anularla lo deja como estaba. No se separa como recibo.
- **Ficha del cliente:** cartel «Mercadería pendiente de retirar: $ X» (lo acreditado menos lo devuelto, tope el saldo a favor) con el botón «Retira mercadería», que abre la venta ya en cuenta corriente. La venta muestra el saldo a favor y cuánto queda después. En el historial, el movimiento se ve como «Crédito a retirar» con su comprobante.
- Tests en `apps/panel/test/creditoARetirar.test.ts`.
- **Producción:** 0046 se aplica a mano antes del deploy (SQL en `lote-correcciones/aplicar-0046/`).

## D-094 · Recibo, devolución y orden de pago en emergente (21/12)
- **Estado:** Aceptada (pedido del dueño del 19/12). v1.5. Sin migraciones.
- El recibo de pago del cliente, la devolución de pago y la orden de pago al proveedor se cargan en una ventana emergente (`Emergente`), no dentro del historial de la ficha. Se abren con los botones de arriba de la ficha («+ Recibo de pago», «+ Devolución de pago», «+ Orden de pago») o desde un renglón del historial («Agregar recibo de pago» de una venta, «Agregar orden de pago» de una compra), que deja el importe y la imputación cargados.
- Se sacan los botones repetidos que había dentro del historial. Al cerrar el emergente se limpia `?abrir=` de la dirección para poder volver a abrirlo.

## D-095 · Caja por defecto de cada medio de pago (21/12)
- **Estado:** Aceptada (pedido del dueño del 19/12). v1.5. Sin migraciones: `medio_pago_cajas.orden` ya guardaba el orden y la primera caja era la que se proponía.
- En Ajustes → Medios de pago, cada medio tiene «Caja por defecto» entre las cajas habilitadas. Se guarda poniéndola primera; la venta, la nota de crédito, el recibo y la devolución la proponen al elegir ese medio (si está cerrada, la siguiente abierta).
- Test en `apps/panel/test/medioCajaDefecto.test.ts`.

## D-096 · Número de versión (21/12)
- **Estado:** Aceptada (pedido del dueño del 19/12). Esquema y lista en `docs/VERSIONES.md`.
- **SaaS Gestión vMAYOR.MENOR.ARREGLO**: cada lote publicado sube el del medio y un arreglo urgente el último; v1.0 fue el corte de Mística (11/12). La versión vive en `MARCA.version` y se ve al pie de cada pantalla. Esta publicación es la **v1.5**.

## D-097 · Rentabilidad sin un 21 % escondido: monotributo con el IVA en el costo (22/12)
- **Estado:** Aceptada (pedido del dueño: «la rentabilidad se calcula sobre el costo tal cual está… no hay un porcentaje agregado en ningún lugar visible»). v1.6. Sin migraciones.
- **Causa:** «IVA como costo» (D-074) viene apagado por defecto. Apagado, el precio es costo × (1 + utilidad) × (1 + IVA) y la utilidad que se ve descuenta ese IVA. Desde D-086 el producto ya no muestra el IVA, así que el 21 % quedaba invisible.
- **Decisión:** un comercio **monotributista o exento** (condición fiscal en Ajustes → Empresa; no discrimina IVA) tiene **siempre** el IVA en el costo, aunque no haya tocado el interruptor; no se puede apagar. Rentabilidad = precio ÷ costo − 1, con el costo tal cual. Solo una compra con factura A suma el IVA al costo, nunca al precio (D-074 + D-081).
- El ajuste único de los costos (sumar el IVA a los productos con costo sin IVA) sigue en Ajustes → Precios e IVA; para un monotributista dice «Ajuste único de los costos». Los precios no cambian.
- Un responsable inscripto sigue como antes, pero la ficha y el formulario del producto **avisan** que el precio suma el IVA: ningún porcentaje queda escondido.
- Tests en `apps/panel/test/v16.test.ts`.

## D-098 · Descripción libre del producto (22/12)
- **Estado:** Aceptada (pedido del dueño, para las etiquetas). v1.6. Migración 0047: `productos.descripcion` (hasta 2000 letras).
- Campo «Descripción» en el alta y en «Modificar»; la ficha la muestra con los saltos de línea y los enlaces http(s) se pueden tocar (se abren aparte). Queda en el historial del producto (trigger nuevo `productos_historial_extra`). Duplicar la copia.
- Importador: columna «Descripción del producto» (también «Descripción larga»), con varias líneas entre comillas. «Descripción» sola sigue siendo el nombre, como en las planillas de siempre.

## D-099 · Casilla «Compuesto por otros productos» (22/12)
- **Estado:** Aceptada (pedido del dueño: la receta y la producción solo en los productos tildados). v1.6. Migración 0047: `productos.compuesto`, como el «fx» del prototipo.
- La receta, el costo por receta y la elaboración de la ficha, y la lista de producción del Inicio, aparecen solo en los productos compuestos. Agregar un ingrediente tilda la casilla. Al migrar se tildan los que ya tienen receta.
- La casilla «Integra otros productos» pasa a decir «Para integrar otros productos» (puede ser ingrediente), como en el prototipo. Importador: columna «Compuesto» (Sí/No).

## D-100 · La venta no se guarda sola (23/12)
- **Estado:** Aceptada (pedido del dueño: «se me refresca la página cuando cargo un producto… que no se guarde automáticamente sino al cerrar, dejar abierta o guardar como pedido»). v2.0. Sin migraciones. Reemplaza el guardado automático de las ventas abiertas (PR #15).
- **Causa:** cada guardado automático (1,5 s después de un cambio) llamaba a una acción del servidor que revalida `/ventas`, y eso refrescaba la pantalla mientras se cargaban productos.
- **Decisión:** la venta se guarda solo al **cerrarla**, con **«Dejar abierta»** o con **«Guardar como pedido»**. Si se quiere cerrar o recargar la pestaña con productos cargados sin guardar, el navegador pregunta antes. Las ventas abiertas siguen compartidas entre usuarios una vez guardadas.

## D-101 · Receta plegable y editable solo desde «Editar» (23/12)
- **Estado:** Aceptada (pedido del dueño). v2.0. Sin migraciones.
- En la ficha de un producto compuesto (D-099) la receta aparece plegada y en modo lectura: ingredientes con cantidad y costo, rinde, instrucciones y elaboraciones. Con «✏️ Editar» del producto se abre editable debajo del formulario (agregar, quitar, cantidades, rinde, instrucciones, aplicar costo); esos cambios se guardan en el momento.
- Registrar o anular una elaboración es una operación, no una edición: se puede desde la ficha y desde la producción del Inicio.

## D-102 · Stock de la ficha solo desde «Editar» (23/12)
- **Estado:** Aceptada (pedido del dueño: «solo al editar producto puedo editar stock como el resto de cosas»). v2.0. Sin migraciones.
- Se saca de la ficha el desplegable de stock con «Registrar» y «Revertir» (y sus acciones del servidor). El stock actual se cambia en «Editar», junto al mínimo y el ideal (D-086): al guardar queda un ajuste por la diferencia, como siempre (libro append-only). Los movimientos se siguen viendo en el historial completo del producto.

## D-103 · Cuentas gratuitas abiertas en producción, con cajas y medios listos (23/12)
- **Estado:** Aceptada (pedido del dueño del 23/12: «que ya se pueda en la nueva versión 2.0 crear cuentas nuevas gratuitas, para que algún comercio pueda probar el sistema»). v2.0. Sin migraciones: usa la 0034 (altas de prueba) y la 0038 (términos), ya aplicadas en producción.
- **Producción:** el alta de prueba de la página principal (D-060) queda abierta en todos los entornos, también en producción. Cambia la regla de D-060: ya no hace falta `PRUEBA_GRATUITA=activa`. Para cerrarla sin tocar código (por ejemplo, ante abuso) se pone `PRUEBA_GRATUITA=cerrada` en Vercel y se vuelve a desplegar; la página vuelve a decir «escribinos y te damos acceso». Siguen los límites de D-060 (campo trampa, 3 altas por IP y 50 en total cada 24 horas).
- **Arranque:** el comercio nuevo ya no empieza vacío. En la misma transacción del alta se crean dos cajas abiertas en $ 0 (Efectivo, de efectivo; Banco, digital) y cuatro medios de pago sin comisión (Efectivo → Efectivo; Transferencia, Débito y Crédito → Banco, como caja por defecto según D-095). Abrir en $ 0 no deja movimientos en el libro de caja. Las listas Minorista y Mayorista se siguen creando solas al primer uso. Queda auditado como `configuracion_inicial`. Es genérico (no es de ningún comercio) y se cambia desde Ajustes. Así el comercio puede hacer su primera venta sin pasar por Ajustes; la bienvenida lo dice.
- **Mística y los comercios ya creados no cambian:** la configuración inicial solo se carga en el alta pública.
- **Plazo de la prueba:** no se fija todavía. Los términos (D-069, punto 3) ya cubren ese caso: sin plazo informado, la prueba dura hasta que la plataforma avise el fin por correo con 15 días de anticipación.
- **Pendiente (igual que en D-060):** plazo y qué pasa al vencer (junto con planes y cobro), confirmación del correo, aviso al dueño por cada alta y plantillas por rubro.
- **Tests:** `apps/panel/test/altaPrueba.test.ts` (abierta en producción y cierre con `cerrada`, cajas y medios iniciales con su caja por defecto, primera venta en efectivo sin tocar Ajustes, aislamiento entre comercios).

## D-104 · Aviso por mail de cada comercio nuevo (23/12)
- **Estado:** Aceptada (el dueño respondió «sí» a que el sistema le mande un mail cada vez que se registra un comercio). Sin migraciones y sin dependencias ni servicios nuevos.
- **Cómo sale:** desde la casilla conectada en **Ajustes → Correo** (Gmail u Outlook, D-032) de un comercio que se elige por configuración, el mismo mecanismo de los comprobantes. Lo más prolijo es un comercio propio de la plataforma (por ejemplo, uno dado de alta con la prueba gratuita) con la casilla de SaaS Gestión conectada.
- **Configuración (variables de entorno en Vercel, nunca en el repo):** `AVISO_ALTAS_DESDE` = identificador del comercio que envía; `AVISO_ALTAS_PARA` = correo que recibe los avisos. Sin las dos, no se manda nada.
- **Qué dice:** nombre del comercio, identificador, rubro, administrador, su correo y fecha y hora de Argentina. Los datos que escribió quien se dio de alta se escapan en el HTML.
- **Nunca frena el alta:** se manda después de responder (`after` de Next), así no demora la bienvenida. Si la casilla no está conectada, venció o el envío falla, el alta queda igual; el error va al log del servidor y a la auditoría del comercio que envía (`aviso_alta`, `enviar` o `error_envio`). La cantidad la limita el tope de altas de D-060 (50 por día).
- **Límite conocido:** con la app de Google en modo Prueba, el permiso de Gmail vence a los 7 días (docs/CORREO.md); con Outlook no pasa.
- **Tests:** `apps/panel/test/avisoAlta.test.ts` (configuración, mensaje escapado y con hora de Argentina, envío desde la casilla elegida con constancia, fallas que no lanzan).

## D-105 · Panel de la plataforma, soporte y comunicados (23/12)
- **Estado:** Aceptada (pedido del dueño del 23/12: ver quién tiene cuenta, cuántos datos usa y qué uso le da, recibir consultas y mandar comunicados; en cada comercio, un botón de soporte y un lugar para ver los comunicados). v2.1. Migración 0048.
- **Quién es la plataforma:** los **administradores** del comercio cuyo identificador está en la variable de entorno **`PLATAFORMA_COMERCIO`** (Vercel, nunca en el repo). Sin la variable no hay panel. Conviene que sea el mismo comercio de `AVISO_ALTAS_DESDE` (D-104). Para ellos aparece «Plataforma» en el menú; para cualquier otro, `/plataforma` no existe (404). Cada operación lo vuelve a validar en el servidor.
- **Leer entre comercios sin romper el aislamiento:** el panel no usa `conTenant`. Usa `conPlataforma`, que corre como un rol nuevo, **`plataforma_user`**, sin permiso sobre ninguna tabla: solo puede llamar a las funciones `app.plataforma_*` (SECURITY DEFINER). Esas funciones **no** se otorgan a `app_user`, así que ningún camino del panel de un comercio puede llamarlas aunque tuviera un error. Las políticas RLS de los comercios no cambian.
- **Qué ve (solo cantidades y fechas, nunca contenido):** por comercio: alta (prueba gratuita o manual), estado, usuarios activos, último ingreso, última actividad y días con actividad en 30 días (de la auditoría, en hora de Argentina), productos, clientes y proveedores activos, ventas cerradas (total y 30 días), compras, consultas abiertas, y **cantidad de datos**: renglones y tamaño aproximado de sus filas en todas las tablas con `tenant_id` (las tablas nuevas entran solas). Arriba, totales: comercios, activos en 7 y 30 días, altas en 30 días, ventas en 30 días, datos y tamaño de la base completa. No muestra ventas, clientes ni productos de nadie: si más adelante hace falta entrar a ver datos de un comercio para dar soporte, se decide aparte (con permiso del comercio y constancia).
- **Consultas de soporte:** «Soporte» en el menú de cada comercio, para cualquier usuario. Una consulta tiene asunto y una conversación (`consulta_mensajes`, solo de agregado). El comercio no puede escribir como la plataforma (política RLS de inserción); las respuestas entran por `app.plataforma_responder`, que también deja constancia en la auditoría del comercio. Estados: esperando respuesta → respondida → cerrada; escribir de nuevo la reabre. Cada lado ve lo nuevo con un número en el menú. Tope de 10 consultas nuevas por comercio cada 24 horas. Cada consulta o mensaje nuevo **avisa por mail** al dueño con la misma casilla y destino del aviso de altas (D-104); sin esas variables no sale y nunca frena la consulta.
- **Comunicados:** los escribe la plataforma (Plataforma → Comunicados) con tipo (novedad, actualización, importante), título y texto, **para todos o para un comercio**. Cada usuario los ve en «Novedades», con un número hasta que los lee; los importantes sin leer muestran además una franja arriba de todas las pantallas. La tabla `comunicados` no es de un comercio: `tenant_id` NULL = para todos, y la política RLS deja ver a cada comercio los generales y los suyos (sin comercio fijado no se ve ninguno). Un comunicado no se borra ni se edita: se **retira** y deja de verse. La plataforma ve cuántos usuarios y comercios lo leyeron.
- **Producción:** hay que aplicar la 0048 en Neon antes de publicar (D-066 frena el despliegue si falta) y cargar `PLATAFORMA_COMERCIO`.
- **Tests:** `packages/db/tests/plataforma.sql` (app_user no llama a las funciones de la plataforma, plataforma_user no lee tablas, el comercio no escribe como soporte ni edita mensajes, aislamiento de consultas y comunicados) y `apps/panel/test/plataforma.test.ts` (quién entra, resumen sin contenido, totales, conversación de los dos lados con leídos y estados, tope diario, comunicados generales, para un comercio, leídos por usuario y retirados, aviso por mail escapado).

## D-106 · Correcciones del panel de la plataforma: ordenar, suspender, dar de baja, ficha, actualizaciones y vista única (24/12)
- **Estado:** Aceptada (correcciones del dueño del 24/12 sobre D-105). v2.2. Migración 0049.
- **Ordenar:** cada encabezado de la tabla de comercios ordena por esa columna; tocarlo otra vez invierte el orden (textos de A a Z, números y fechas de mayor a menor). Los dados de baja no se listan: «Ver dados de baja» los muestra aparte.
- **Suspender y dar de baja**, desde la ficha del comercio. Suspender corta el acceso y **cierra las sesiones abiertas**. «Eliminar» es una **baja reversible**: además de quedar sin acceso, el comercio sale de la lista, pero sus datos quedan guardados (caja, stock y cuenta corriente son libros que no se borran). Las dos cosas se pueden revertir: se reactiva como «en prueba» o «activo». La baja pide escribir el identificador del comercio. El comercio de la plataforma no se puede suspender. Cada cambio queda en la auditoría del comercio (`cambiar_estado`). Un borrado definitivo no se construyó: si hace falta, se decide aparte. Como defensa extra, `app_user` ya no puede cambiar `tenants.estado`: solo el nombre, el rubro y la zona horaria (antes podía actualizar toda la fila).
- **Ficha de cada comercio** (`/plataforma/comercios/<id>`): usuarios con rol, correo, último ingreso, operaciones y ventas de los últimos 30 días; qué secciones usa (auditoría por entidad y acción); operaciones por día; ventas y compras por mes de los últimos 12 meses (cantidad y total en pesos); configuración (cajas, medios, listas, rubros, recetas, revendedores, condición fiscal, logo, correo y ARCA conectados, mails enviados, facturas ARCA); datos tabla por tabla; últimas 30 operaciones (qué, quién y cuándo). Amplía D-105: ahora se ven los usuarios y los totales en pesos, pero sigue sin verse ningún cliente, producto ni el detalle de un comprobante.
- **Comunicado de actualización:** las versiones, contadas para quien usa el sistema, están en `apps/panel/lib/versiones.ts` (al publicar una versión se agrega su entrada). En Comunicados, «Avisar una actualización» marca por defecto las versiones que todavía no se avisaron (después de la última anunciada a todos y no retirada) y permite elegir otras; el título y el texto se arman solos y se pueden corregir antes de publicar. El comunicado guarda la versión (`comunicados.version`).
- **Vista única:** para la administración de la plataforma, SaaS Gestión es solo el panel. Al ingresar va a `/plataforma`, y cualquier otra pantalla del sistema la devuelve ahí, salvo **Ajustes → Correo** (la casilla que manda los avisos, D-104) y **Mi cuenta**. Un `middleware` pasa la ruta al menú en `x-ruta`; los permisos se siguen validando en cada página y acción.
- **Tests:** `packages/db/tests/plataforma_comercios.sql` y `apps/panel/test/plataformaComercios.test.ts`.

## D-107 · Cobro de la suscripción por transferencia, con comprobante (24/12)
- **Estado:** Aceptada (planteo aprobado por el dueño el 24/12: «mensual 35mil anual 350mil», «2 meses gratis tiene la prueba», Mística y SaaS Gestión siempre gratis, suspensión a mano a los 15 días de atraso con aviso previo, y que se pueda reactivar pagando). v2.3. Migración 0050. Sin dependencias ni servicios nuevos.
- **Configuración (Plataforma → Pagos, nada en el código):** precio mensual y anual, meses de prueba para las altas nuevas, y la cuenta para transferir (alias, CBU/CVU, titular, banco, CUIT). Una sola fila (`plataforma_cobro`), que solo leen y cambian funciones. La migración la carga con $ 35.000, $ 350.000 y 2 meses; el alias lo carga el dueño.
- **Suscripción por comercio (`suscripciones`):** fin de la prueba y «sin cargo». Cada alta nueva arranca con la prueba de los meses configurados (trigger). **Todos los comercios que existían al aplicar la 0050 quedan sin cargo** (el dueño dijo que eran Mística y SaaS Gestión); se cambia por comercio desde Pagos. La prueba se informa en la página principal («2 meses gratis»), como piden los términos.
- **El comercio paga:** «Mi suscripción» (en Ajustes, solo administradores) muestra el estado, los precios y la cuenta con botón para copiar. «Informar pago»: plan, importe, fecha, comprobante (PNG, JPG o PDF de hasta 4 MB, reconocido por su contenido; Vercel no acepta pedidos de más de 4,5 MB) y la aceptación expresa del plan y de los términos, que queda en `aceptaciones_terminos`. Tope de 5 por día. Al dueño le llega un mail (misma casilla que D-104).
- **La plataforma decide (`pagos_suscripcion_decisiones`, solo de agregar):** «Me llegó» con el período que cubre (propone desde el día siguiente al último cubierto, o desde hoy si estaba suspendido, por un mes o un año) o «No me llegó» con un motivo que ve el comercio. Un confirmado no se cambia: se **anula** con motivo, como movimiento nuevo. Vale la última decisión de cada pago. Confirmar deja el comercio **activo** (también si estaba suspendido; una baja no). Cada decisión avisa al comercio por mail y queda en su auditoría. Los pagos también son de solo agregar.
- **Estados solos:** cubierto hasta = fin de la prueba o último período confirmado. Vencido sin pago → «atrasado» (cartel arriba para los administradores y mail). Pagado o «sin cargo» → vuelve a «activo». **Nunca suspende solo:** desde los 15 días de atraso el comercio figura «para suspender» y el dueño lo suspende desde su ficha (D-106).
- **Avisos por mail a los administradores** (una vez cada uno, `avisos_suscripcion`): 15 días antes del fin de la prueba, 5 días antes del vencimiento de un período pago, al vencer, y a los 10 días de atraso el aviso de que «si no se cancela, la cuenta será suspendida» a partir del día 15. No se reclama si hay un pago esperando revisión. Corre todos los días a las 8 (hora de Argentina) con el **cron de Vercel** (`vercel.json`, `/api/cron/suscripciones`, protegido con la variable `CRON_SECRET`); el botón «Poner al día estados y avisos» de Pagos lo adelanta.
- **Suspendido:** los administradores pueden ingresar, pero solo a «Mi suscripción» (sesión aparte, `sesionSuspendidaDesdeCookie`); el resto del sistema no les da sesión. Los demás usuarios ven «la cuenta está suspendida». Con baja, nadie entra.
- **Términos:** versión 2026-12-24. Punto 4: pago por transferencia con comprobante desde el sistema, que rige al confirmarse; el atraso que permite suspender pasa de 10 a **15 días**, con acceso del administrador para pagar y reactivación al confirmar.
- **Fuera de alcance:** la factura de la suscripción la emite el dueño por fuera; cobro con Mercado Pago u otro medio automático.
- **Tests:** `packages/db/tests/suscripciones.sql` (aislamiento, el comercio no se pone sin cargo ni confirma su pago, libros de solo agregar, funciones solo de la plataforma) y `apps/panel/test/suscripcion.test.ts` (fechas, situación, avisos, período sugerido, comprobante, informar, confirmar, rechazar y anular, estados y avisos de la corrida diaria, ingreso de un suspendido).

## D-108 · Página principal para vender: capturas reales, precios a la vista y alta más corta (25/12)
- **Estado:** Aceptada (pedido del dueño del 25/12, a partir de una revisión de marketing que pidió evaluar y adoptar). v2.4. Migración 0051, aditiva. Sin dependencias nuevas.
- **Mensaje:** el argumento principal es que el sistema nació y se usa todos los días en un comercio real. Titular «Nació detrás de un mostrador. Por eso resuelve el tuyo.», y la factura electrónica ARCA en la bajada, porque diferencia y antes la página decía que «estaba en camino» cuando ya emite con CAE (D-064).
- **Capturas reales en lugar de la ilustración:** venta, producto, cajas y estadísticas, sacadas del sistema con un comercio de ejemplo de datos inventados («Almacén Ejemplo»), nunca con datos de un comercio que usa el sistema. Viven en `apps/panel/public/portada/` (JPEG 2×). Si cambian las pantallas, se vuelven a sacar igual.
- **Beneficios antes que funciones:** cada tarjeta dice qué gana el comerciante («Cerrás la caja sin sorpresas») y después cómo. Franja con todos los módulos para mostrar el alcance.
- **Nuevas secciones:** «Así se ve por dentro» (capturas), «Probado en el mostrador» (cita de origen), «Pasarte no es empezar de cero» (importación con vista previa y saldos iniciales), «Un solo plan, con todo incluido» (precios y condiciones), «Tranquilo con tus datos» (aislamiento, libros que no se borran, copias periódicas, exportación, dispositivos y soporte), preguntas frecuentes actualizadas y un llamado final. Solo se promete lo que el sistema y los términos ya dicen (copias periódicas: términos, punto 10; soporte por mail en días hábiles: punto 11; baja sin permanencia: punto 4).
- **Precios desde la configuración:** mensual, anual y meses de prueba salen de Plataforma → Pagos (D-107) con la función `app.precios_publicos()`, que devuelve solo esos tres datos y nunca la cuenta para transferir. El plan anual muestra lo que se ahorra frente a doce meses y cuántos meses regala (`ahorroAnual`, en centavos). Si la base no responde (o falta la 0051), la página sale igual y pide escribir para conocer el precio.
- **Menos fricción en el alta:** el ingreso deja de compartir protagonismo: pasa a `/ingresar` (enlace discreto en el encabezado y «¿Ya tenés cuenta?» bajo el formulario). El formulario pide comercio, nombre, correo y contraseña; el rubro deja de pedirse (queda «general», como ya pasaba al no elegirlo). La casilla de términos se acorta a «Acepto los términos y condiciones, incluidas las de la prueba»: el texto completo sigue enlazado y la constancia no cambia (D-069).
- **Video del recorrido (25/12, pedido del dueño):** 76 segundos grabados con Playwright sobre el comercio de ejemplo: venta, stock, cuenta corriente, estadísticas y elección de Factura B. No muestra una factura emitida, porque emitir requiere el certificado de producción y un CAE armado sería un comprobante falso. Música original generada por síntesis, sin material de terceros. Archivo `apps/panel/public/portada/recorrido.mp4` (con `preload="none"`, no pesa hasta que se aprieta play), en «Así se ve por dentro» y con el botón «Ver el video» de la portada.
- **Pendiente (lo provee el dueño):** fotos reales del comercio y de quienes lo hacen y testimonios de clientes. No se inventan.
- **Tests:** `packages/db/tests/precios_publicos.sql` (app_user lee los precios sin la cuenta ni la tabla) y `apps/panel/test/preciosPublicos.test.ts` (ahorro anual, formato del precio y lectura desde la configuración).
