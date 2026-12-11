# Lanzamiento de un comercio que viene del prototipo

Pasos para pasar un comercio del prototipo al sistema (el primero es Mística). Decisión: D-042.
Regla: staging solo con datos **anonimizados**; producción solo con el OK explícito del dueño.

## 1. Volcar el prototipo
- El HTML publicado del prototipo (trae los datos base) y su base de datos, una carpeta por colección (`pm`, `cm`, `vm`, `cc`, `cajas`, `movs`, `ccat`, `cfg`) con un `<id>.json` por documento. Claude lo hace con la herramienta de datos del artifact.
- Todo eso queda **fuera del repositorio** (tiene datos de clientes).

## 2. Exportar a CSV
```bash
node scripts/prototipo/exportar.mjs --html prototipo.html --base volcado/ --salida datos-reales/
node scripts/prototipo/exportar.mjs --html prototipo.html --base volcado/ --salida datos-ensayo/ --anonimizar
```
Si el dueño decide arrancar una caja con otro saldo, se agrega `--saldo-caja "Nombre=importe"` (se puede repetir). Otras opciones: `--unir-proveedores-repetidos` (dos proveedores con el mismo nombre entran como uno, sumando el saldo) y `--omitir-cliente "Nombre"` (se puede repetir).

Para Mística (decisiones del dueño del 25/11):
```bash
--saldo-caja "Mercadopago=0" --saldo-caja "MercadoPago Empresa=159853" --unir-proveedores-repetidos \
--omitir-cliente "BURMET SA (Burgery Shopping)" --omitir-cliente "BURMET SA (Burgery Aristides)"
```

Cada carpeta queda con `1-proveedores.csv`, `2-clientes.csv`, `3-productos.csv`, `4-recetas.json`, `config.json` y `resumen.md` (orden de carga, totales de control, categorías, cajas y avisos). **Leer los avisos** antes de seguir.

## 3. Ensayo en staging (datos anonimizados)
```bash
cd apps/panel
DATABASE_URL_STAGING=… CLAVE_ADMIN=… node --no-warnings scripts/cargar-prototipo.ts \
  --carpeta ../../datos-ensayo --comercio ensayo-mistica --crear --nombre "Ensayo Mística" --email <admin> --admin "<nombre>"
```
Termina con la tabla de control: todo tiene que dar ✓. Después se recorre el Preview (ventas, cajas, cuentas corrientes) con ese comercio.

## 4. Producción (con el OK del dueño)
1. Aplicar las migraciones en la base de producción (vacía): `DATABASE_URL=… scripts/db-migrar.sh`. **Cada vez que un cambio trae una migración nueva, aplicarla en producción ANTES del despliegue:** si falta alguna, la compilación de producción falla a propósito y queda en línea la versión anterior (D-066).
2. Volver a volcar y exportar el prototipo **el mismo día del corte** (los saldos cambian todos los días).
3. Cargar con datos reales:
```bash
cd apps/panel
VERCEL_ENV=production DATABASE_URL=… CLAVE_ADMIN=… node --no-warnings scripts/cargar-prototipo.ts \
  --carpeta ../../datos-reales --comercio mistica --crear --produccion --nombre "Mística Natural" --email <admin> --admin "<nombre>"
```
4. A mano en Ajustes: usuarios y permisos, medios de pago y comisiones, empresa y logo, casilla de correo.
5. Uso en paralelo 2 a 4 semanas comparando cajas y saldos todos los días.

## Notas del lanzamiento de Mística (02/12)
- **Carga cortada a mitad:** los libros de cuenta corriente y la auditoría no admiten `DELETE`, así que una carga a medias no se borra: se **archiva** el comercio (otro slug y nombre, estado `suspendido`, usuario desactivado) y se carga de nuevo con otro comercio. El intento del 26/11 quedó como `mistica-descartado-2611`.
- **Correo en producción:** las variables nuevas recién valen después de un deploy. El «Redeploy» desde la web de Vercel pide el código de doble factor del dueño; un merge a `main` despliega sin pedirlo.
- **Secretos pegados a mano:** copiar solo el valor, sin comillas. Si Google rechaza el canje del permiso, el motivo queda en los registros de Vercel (buscar «el proveedor rechazó»): `invalid_client` = el secreto cargado no es el correcto.

## 5. Corte: dejar el prototipo (puesta al día, D-071)
Para un comercio que ya está cargado y siguió usando el prototipo. Se hace en un momento sin ventas (a la noche o antes de abrir) y, desde ese momento, no se carga nada más en el prototipo.
1. Volcar el prototipo y exportar los datos reales del día, con los mismos flags de siempre (paso 2). Leer los avisos.
2. Ensayo, si cambió el código desde la última vez: la misma puesta al día con los datos anonimizados en staging.
3. Simular en producción y leer qué cambiaría:
```bash
cd apps/panel
VERCEL_ENV=production DATABASE_URL=… node --no-warnings scripts/cargar-prototipo.ts \
  --carpeta ../../datos-reales --comercio mistica --produccion --poner-al-dia --simular
```
4. Con el OK del dueño, la misma línea sin `--simular`. Termina con la tabla de control y el saldo de cada caja: todo tiene que dar ✓. Si algo no coincide, revisar la lista «Solo en el sistema».
5. El dueño decide qué hacer con lo que está solo en el sistema (archivar o dejar).
6. Primera semana: comparar las cajas al cierre de cada día.

