# Facturación electrónica con ARCA

Cómo factura cada comercio desde SaaS Gestión (D-063). Primera parte: **conectar** el comercio. La emisión de comprobantes con CAE viene después, probada en homologación.

## Cómo funciona

SaaS Gestión tiene **un solo certificado** de ARCA, a nombre de su propio CUIT. Cada comercio le **delega** el servicio «Facturación electrónica» en el Administrador de Relaciones de ARCA y crea un **punto de venta para web services** que usa solo el gestor. Con eso, SaaS Gestión pide comprobantes a nombre del CUIT del comercio.

- El comercio no genera certificados ni comparte su clave fiscal. Lo hace una vez y lo puede revocar en ARCA cuando quiera.
- La plataforma no guarda nada secreto del comercio: solo su CUIT y su número de punto de venta.
- El punto de venta del gestor es propio y lleva su propia numeración, aparte de los que el comercio usa en otros sistemas.

## Lo que hace el comercio (Ajustes → ARCA)

1. **Delegar.** En ARCA, con clave fiscal nivel 3 del CUIT que factura: *Administrador de Relaciones de Clave Fiscal* → *Nueva relación* → *Buscar* → *ARCA* → *WebServices* → *Facturación Electrónica*. En *Representante*, el CUIT de SaaS Gestión. La relación queda aceptada.
2. **Crear el punto de venta.** *Administración de puntos de venta y domicilios* → empresa → *Agregar*. Sistema: *RECE para aplicativo y web services* (responsable inscripto) o *Factura Electrónica – Monotributo – Web Services* (monotributo).
3. **Cargar y verificar.** En el gestor, CUIT y número de punto de venta, y «Verificar conexión».

La verificación consulta a ARCA:

| Qué se comprueba | Si falla |
|---|---|
| Que SaaS Gestión puede consultar a nombre del CUIT (delegación) | «Todavía no delegaste el servicio…» (error 600 de ARCA) |
| Que el punto de venta está dado de alta para web services, sin baja ni bloqueo | Dice cuáles están habilitados |
| El último número autorizado de cada comprobante que emite el comercio (A y B o C, y sus notas de crédito, según su condición fiscal) | Se muestra el mensaje de ARCA |

Cambiar el CUIT o el punto de venta deja la conexión «Falta verificar». Todo queda en la auditoría.

## Lo que configura la plataforma (una vez por entorno)

Variables de entorno en Vercel:

| Variable | Qué es |
|---|---|
| `ARCA_CUIT` | CUIT de SaaS Gestión: es el que los comercios ponen como representante. |
| `ARCA_CERT` | Certificado de ARCA de ese CUIT, en PEM (tal cual, con `\n`, o en base64). |
| `ARCA_CLAVE` | Clave privada del certificado, en PEM (igual que arriba). **Nunca en el repositorio.** |
| `ARCA_CIFRADO` | Clave de 32 bytes en base64 para cifrar el ticket de acceso guardado en la base. Generar: `openssl rand -base64 32`. Si cambia, solo se pide un ticket nuevo. |

El ambiente no se elige: **Production de Vercel usa producción de ARCA y cualquier otro entorno (Preview, local) usa homologación**. Fuera de Vercel, `ARCA_AMBIENTE=produccion` lo cambia (solo para pruebas a mano).

### Certificado de homologación (para Preview)

1. Con la clave fiscal del CUIT de SaaS Gestión, adherir el servicio *WSASS – Autogestión Certificados Homologación*.
2. Generar la clave y el pedido:
   ```
   openssl genrsa -out saasgestion-homo.key 2048
   openssl req -new -key saasgestion-homo.key -subj "/C=AR/O=SaaS Gestion/CN=saasgestion/serialNumber=CUIT 20XXXXXXXXX" -out saasgestion-homo.csr
   ```
3. En WSASS: *Nuevo certificado*, pegar el `.csr` y guardar el certificado (`.crt`). Después, *Crear autorización a servicio* para `wsfe` con ese certificado.
4. Cargar `ARCA_CERT` y `ARCA_CLAVE` en Vercel para **Preview**.

En homologación ARCA no ve las delegaciones ni los puntos de venta reales: la verificación consulta con el CUIT de SaaS Gestión y prueba que el certificado y la comunicación funcionan.

### Certificado de producción

1. Generar otra clave y otro pedido (no reutilizar los de homologación).
2. Con la clave fiscal del CUIT de SaaS Gestión: *Administración de Certificados Digitales* → agregar alias `saasgestion` → subir el `.csr` → descargar el certificado.
3. En *Administrador de Relaciones*, asociar ese certificado (computador fiscal) al servicio *Facturación Electrónica* del propio CUIT.
4. Cargar `ARCA_CERT` y `ARCA_CLAVE` en Vercel para **Production**. El certificado vence (normalmente a los 2 años): anotar la fecha y renovarlo antes.

## Detalles técnicos

- **Acceso (WSAA):** el pedido (TRA) se firma en CMS con SHA-256 en `apps/panel/lib/arcaCms.ts`, sin dependencias (el sobre ASN.1 se arma a mano y openssl lo verifica en los tests).
- **Ticket compartido:** ARCA no entrega un ticket nuevo mientras haya uno vigente (dura unas 12 horas), así que se guarda **uno por ambiente para toda la plataforma**, cifrado con `ARCA_CIFRADO`, en `arca_tickets`. La aplicación no puede leer esa tabla: solo usa `app.arca_ticket_leer` y `app.arca_ticket_guardar` (migración 0035).
- **Consultas (WSFEv1):** `FEParamGetPtosVenta` y `FECompUltimoAutorizado`, con `Auth.Cuit` = CUIT del comercio. Código en `apps/panel/lib/arcaWs.ts`.
- **Tests:** `apps/panel/test/arcaPuro.test.ts` (firma, TRA, lectura de respuestas, errores) y `apps/panel/test/arca.test.ts` (datos, permisos, aislamiento, verificación y ticket reutilizado, con ARCA simulado).

## Lo que sigue

1. Emitir Factura A, B y C y notas de crédito con `FECAESolicitar`: número = último autorizado + 1, CAE y vencimiento en la venta, estados `pendiente` / `emitido` / `rechazado` y reintentos sin duplicar (antes de reintentar se consulta el último número).
2. QR fiscal y CAE en el comprobante, la impresión y el PDF.
3. Pruebas completas en homologación antes de habilitarlo en producción.
