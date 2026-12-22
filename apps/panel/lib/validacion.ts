// Validación de entradas con Zod. Los importes entran como texto de una persona y salen como "1234.50".
import { z } from 'zod';
import { ALICUOTAS_IVA, normalizarCantidad, normalizarCondicionEmpresa, normalizarImporte } from '../../../packages/dominio/src/index.ts';

const importe = (campo: string) =>
  z.string().transform((s, ctx) => {
    const n = normalizarImporte(s === '' ? '0' : s);
    if (n === null || n.startsWith('-')) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${campo}: importe inválido` });
      return z.NEVER;
    }
    return n;
  });

const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === '' ? null : s));

const cantidad = (campo: string, { cero = true, negativo = false } = {}) =>
  z.string().default('').transform((s, ctx) => {
    const n = normalizarCantidad(s === '' ? '0' : s);
    if (n === null || (!negativo && n.startsWith('-')) || (!cero && Number(n) === 0)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${campo}: cantidad inválida` });
      return z.NEVER;
    }
    return n;
  });

export const esquemaProducto = z.object({
  codigo: textoOpcional(40),
  nombre: z.string().trim().min(1, 'Falta el nombre').max(200, 'El nombre es demasiado largo'),
  rubroId: z.string().uuid().nullable(),
  tipo: textoOpcional(60),
  unidad: z.string().trim().min(1, 'Falta la unidad').max(20),
  costo: importe('Costo'),
  stockMinimo: cantidad('Stock mínimo'),
  stockIdeal: cantidad('Stock ideal'),
  iva: z.number().refine((v) => (ALICUOTAS_IVA as readonly number[]).includes(v), 'El IVA no es válido'),
  vendible: z.boolean(),
  comprable: z.boolean(),
  integrable: z.boolean(),
  publicadoWeb: z.boolean(),
  urlWeb: textoOpcional(500).refine((v) => v === null || /^https?:\/\//.test(v), 'El enlace debe empezar con http:// o https://'),
  precios: z.record(z.string().uuid(), importe('Precio')),
  // Opcionales: si no vienen, al modificar se conserva lo que el producto ya tenía.
  proveedorId: z.string().uuid().nullable().optional(),
  extras: z.record(z.string().uuid(), z.string().trim().max(120, 'Un dato extra es demasiado largo')).optional(),   // id del dato → valor ('' = sin valor)
  // D-098: texto libre de la ficha ('' = sin descripción). D-099: compuesto por otros productos (muestra receta y elaboración).
  descripcion: z.string().trim().max(2000, 'La descripción es demasiado larga (hasta 2000 letras)').transform((v) => v || null).nullable().optional(),
  compuesto: z.boolean().optional(),
});

export type DatosProducto = z.infer<typeof esquemaProducto>;

export const esquemaRubro = z.object({
  nombre: z.string().trim().min(1, 'Falta el nombre del rubro').max(120, 'El nombre es demasiado largo'),
  padreId: z.string().uuid().nullable(),
});

/** Primer mensaje de error legible de un resultado de validación. */
export function primerError(e: z.ZodError): string {
  return e.issues[0]?.message ?? 'Datos inválidos';
}

// ───────── Clientes, proveedores y cuenta corriente ─────────
const CONDICIONES = ['consumidor_final', 'responsable_inscripto', 'monotributo', 'exento'] as const;

const cuit = z
  .string()
  .trim()
  .transform((s) => s.replace(/[-\s]/g, ''))
  .refine((s) => s === '' || /^\d{11}$/.test(s), 'El CUIT debe tener 11 números')
  .transform((s) => (s === '' ? null : s));

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(200)
  .refine((s) => s === '' || /^[^@\s]+@[^@\s]+$/.test(s), 'El mail no es válido')
  .transform((s) => (s === '' ? null : s));

const datosPersona = {
  nombre: z.string().trim().min(1, 'Falta el nombre').max(200, 'El nombre es demasiado largo'),
  telefono: textoOpcional(40),
  email,
  domicilio: textoOpcional(200),
  localidad: textoOpcional(100),
  cuit,
};

export const esquemaCliente = z.object({
  ...datosPersona,
  categoriaId: z.string().uuid().nullable(),
  condicionIva: z.enum(CONDICIONES),
  // Permite cargar un revendedor en sus ventas (D-075). Si no viene (alta rápida desde la venta), uno nuevo no lo permite y uno existente conserva lo que tenía.
  permiteRevendedor: z.boolean().optional(),
});
export type DatosCliente = z.infer<typeof esquemaCliente>;

export const esquemaProveedor = z.object({
  ...datosPersona,
  contacto: textoOpcional(120),
  categoria: textoOpcional(60),
  condicionIva: z.enum(CONDICIONES).nullable(),
  // Revendedor (D-047): vende por nosotros y cobra un % de comisión, que se le acredita en su cuenta corriente.
  // Si no vienen (alta rápida desde una compra), un proveedor nuevo no es revendedor y uno existente conserva lo que tenía.
  esRevendedor: z.boolean().optional(),
  comisionRevendedorPct: z.number().min(0, 'La comisión no puede ser negativa').max(100, 'La comisión no puede pasar de 100').multipleOf(0.01, 'La comisión admite hasta 2 decimales').optional(),
});
export type DatosProveedor = z.infer<typeof esquemaProveedor>;

export const esquemaCategoriaCliente = z.object({
  nombre: z.string().trim().min(1, 'Falta el nombre de la categoría').max(60),
  listaId: z.string().uuid().nullable(),
  cuentaCorriente: z.boolean(),
  descuento: z.number().min(0, 'El descuento no puede ser negativo').max(100, 'El descuento no puede pasar de 100'),
  ventaACosto: z.boolean(),
});

export const esquemaMovimiento = z.object({
  tipo: z.enum(['saldo_inicial', 'ajuste']),
  importe: z.string().transform((s, ctx) => {
    const n = normalizarImporte(s);
    if (n === null || Number(n) === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Importe inválido' });
      return z.NEVER;
    }
    return n; // con signo: + aumenta la deuda, − la reduce
  }),
  concepto: textoOpcional(200),
});

export const esquemaMovimientoStock = z.object({
  tipo: z.enum(['saldo_inicial', 'ajuste']),
  cantidad: cantidad('Cantidad', { cero: false, negativo: true }), // + entra, − sale
  concepto: textoOpcional(200),
});

/** Stock actual, mínimo e ideal editados desde la ficha (D-082): solo los campos que vienen. */
export const esquemaStockFicha = z.object({
  stock: cantidad('Stock actual', { negativo: true }).optional(),
  minimo: cantidad('Stock mínimo').optional(),
  ideal: cantidad('Stock ideal').optional(),
});

// ───────── Cajas ─────────
const importePositivo = (campo: string) =>
  z.string().transform((s, ctx) => {
    const n = normalizarImporte(s);
    if (n === null || n.startsWith('-') || Number(n) === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${campo}: tiene que ser un importe mayor a cero` });
      return z.NEVER;
    }
    return n;
  });

const importeNoNegativo = (campo: string) =>
  z.string().transform((s, ctx) => {
    const n = normalizarImporte(s === '' ? '0' : s);
    if (n === null || n.startsWith('-')) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${campo}: importe inválido` });
      return z.NEVER;
    }
    return n;
  });

/** "2026-10-29T13:30" (hora de Argentina, UTC−3 todo el año) → instante ISO; vacío → null (= ahora). */
const fechaArgentina = z
  .string()
  .default('')
  .transform((s, ctx) => {
    if (s.trim() === '') return null;
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2})?$/.exec(s.trim());
    const d = m ? new Date(`${m[1]}T${m[2]}:00-03:00`) : null;
    if (!d || Number.isNaN(d.getTime())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'La fecha no es válida' });
      return z.NEVER;
    }
    return d.toISOString();
  });

export const esquemaElaboracion = z.object({
  clave: z.string().uuid(),
  productoId: z.string().uuid(),
  cantidad: cantidad('La cantidad elaborada', { cero: false }),
  fecha: fechaArgentina,
  nota: textoOpcional(500),
});
export type DatosElaboracion = z.infer<typeof esquemaElaboracion>;

export const esquemaCaja = z.object({
  nombre: z.string().trim().min(1, 'Falta el nombre de la caja').max(60, 'El nombre es demasiado largo'),
  tipo: z.enum(['efectivo', 'digital']),
  impuestoTransaccion: z.number().min(0, 'El impuesto no puede ser negativo').max(100, 'El impuesto no puede pasar de 100'),
});

export const esquemaMovimientoCaja = z.object({
  tipo: z.enum(['ingreso', 'egreso']),
  importe: importePositivo('Importe'),
  concepto: textoOpcional(200),
  fecha: fechaArgentina,
});

export const esquemaTransferencia = z.object({
  origenId: z.string().uuid(),
  destinoId: z.string().uuid(),
  importe: importePositivo('Importe').nullable(), // null = transferir todo el saldo
  concepto: textoOpcional(200),
});

export const esquemaApertura = z.object({ contado: importeNoNegativo('Efectivo contado') });

export const esquemaCierre = z.object({
  contado: importeNoNegativo('Efectivo contado'),
  cambioDejado: importeNoNegativo('Cambio que se deja'),
  destinoId: z.string().uuid().nullable(),
});

// ───────── Ventas ─────────
export const COMPROBANTES = ['remito', 'factura_b', 'factura_a', 'factura_c', 'sin_comprobante'] as const; // la nota de crédito va con las devoluciones
const pct = (campo: string) => z.number().min(0, `${campo} no puede ser negativo`).max(100, `${campo} no puede pasar de 100`);
const alicuota = z.number().refine((v) => (ALICUOTAS_IVA as readonly number[]).includes(v), 'El IVA no es válido');

export const esquemaMedioPago = z.object({
  nombre: z.string().trim().min(1, 'Falta el nombre del medio de pago').max(60),
  comisionPct: pct('La comisión'),
  ivaComision: alicuota,
  cajaIds: z.array(z.string().uuid()).max(50),
});

export const esquemaVenta = z.object({
  clave: z.string().uuid(),
  abiertaId: z.string().uuid().nullable().default(null),   // si la venta salió de una venta abierta, esa se da por cerrada
  reemplazaVentaId: z.string().uuid().nullable().default(null), // si es la edición de una venta cerrada: esa se anula y esta la reemplaza
  clienteId: z.string().uuid('Elegí el cliente'),
  comprobante: z.enum(COMPROBANTES),
  nroComprobante: textoOpcional(30),
  listaId: z.string().uuid().nullable(),
  fecha: fechaArgentina,
  descuentoTotalPct: pct('El descuento'),
  totalFinal: importeNoNegativo('El total final').nullable().default(null), // si viene, manda sobre el porcentaje: la venta cierra en ese total
  nota: textoOpcional(500),
  renglones: z
    .array(
      z.object({
        productoId: z.string().uuid().nullable(),                 // null = ítem libre
        descripcion: z.string().trim().max(200),
        cantidad: cantidad('Cantidad', { cero: false }),
        precio: importeNoNegativo('Precio'),
        descuentoPct: pct('El descuento del renglón'),
        iva: alicuota,
      }),
    )
    .min(1, 'Agregá al menos un producto')
    .max(200, 'Demasiados renglones'),
  cobro: z.discriminatedUnion('tipo', [
    z.object({
      tipo: z.literal('caja'), medioPagoId: z.string().uuid('Elegí el medio de pago'), cajaId: z.string().uuid('Elegí la caja'),
      // 2.º medio de pago (D-046): su importe; el 1.º pago es lo que falta para el total.
      segundo: z.object({ medioPagoId: z.string().uuid('Elegí el medio del 2.º pago'), cajaId: z.string().uuid('Elegí la caja del 2.º pago'), importe: importePositivo('El 2.º pago') })
        .nullable().default(null),
      // Crédito por mercadería a retirar (D-093): se cobra ahora y el total queda como saldo a favor del cliente.
      aRetirar: z.boolean().default(false),
    }),
    z.object({ tipo: z.literal('cuenta_corriente') }),
  ]),
  // Revendedor que hizo la venta (D-047) y su % de comisión para esta venta (por defecto el de su ficha).
  revendedor: z.object({ id: z.string().uuid('Elegí el revendedor'), pct: pct('La comisión del revendedor').multipleOf(0.01, 'La comisión admite hasta 2 decimales') })
    .nullable().default(null),
});
export type DatosVenta = z.infer<typeof esquemaVenta>;

// Nota de crédito: el cliente manda solo qué renglones de la venta de origen devuelve y cuánto; precios, descuentos e IVA salen siempre de la venta original.
export const esquemaNotaCredito = z.object({
  clave: z.string().uuid(),
  ventaOrigenId: z.string().uuid(),
  fecha: fechaArgentina,
  nota: textoOpcional(500),
  renglones: z
    .array(z.object({ renglonOrigenId: z.string().regex(/^\d{1,18}$/, 'Renglón inválido'), cantidad: cantidad('Cantidad', { cero: false }) }))
    .min(1, 'Elegí al menos un producto a devolver')
    .max(200, 'Demasiados renglones'),
  cobro: z.discriminatedUnion('tipo', [
    z.object({ tipo: z.literal('caja'), medioPagoId: z.string().uuid('Elegí el medio de pago'), cajaId: z.string().uuid('Elegí la caja') }),
    z.object({ tipo: z.literal('cuenta_corriente') }),
  ]),
});
export type DatosNotaCredito = z.infer<typeof esquemaNotaCredito>;

// Nota de crédito libre (sin venta de origen): el cliente, los productos y el precio que se devuelve los define quien la emite.
export const esquemaNotaCreditoLibre = z.object({
  clave: z.string().uuid(),
  clienteId: z.string().uuid('Elegí el cliente'),
  fecha: fechaArgentina,
  nota: textoOpcional(500),
  renglones: z
    .array(z.object({
      productoId: z.string().uuid().nullable(),                  // null = ítem libre (no mueve stock)
      descripcion: z.string().trim().max(200),
      cantidad: cantidad('Cantidad', { cero: false }),
      precio: importeNoNegativo('Precio'),                       // unitario, tal como se devuelve
      descuentoPct: pct('El descuento del renglón'),
      iva: alicuota,
    }))
    .min(1, 'Agregá al menos un producto a devolver')
    .max(200, 'Demasiados renglones'),
  cobro: z.discriminatedUnion('tipo', [
    z.object({ tipo: z.literal('caja'), medioPagoId: z.string().uuid('Elegí el medio de pago'), cajaId: z.string().uuid('Elegí la caja') }),
    z.object({ tipo: z.literal('cuenta_corriente') }),
  ]),
});
export type DatosNotaCreditoLibre = z.infer<typeof esquemaNotaCreditoLibre>;

// Nota de crédito de proveedor: se devuelve mercadería comprada; siempre baja lo que se le debe (cuenta corriente), nunca mueve caja.
export const esquemaNotaCreditoCompra = z.object({
  clave: z.string().uuid(),
  proveedorId: z.string().uuid('Elegí el proveedor'),
  compraOrigenId: z.string().uuid().nullable().default(null),   // informativo: la compra a la que se refiere
  comprobante: z.enum(['nota_credito_a', 'nota_credito_b', 'sin_comprobante']),
  nroComprobante: textoOpcional(30),
  fecha: fechaArgentina,
  nota: textoOpcional(500),
  renglones: z
    .array(z.object({
      productoId: z.string().uuid().nullable(),
      descripcion: z.string().trim().max(200),
      cantidad: cantidad('Cantidad', { cero: false }),
      costo: importeNoNegativo('Costo'),                         // unitario, sin IVA
      iva: alicuota,
    }))
    .min(1, 'Agregá al menos un producto a devolver')
    .max(200, 'Demasiados renglones'),
});
export type DatosNotaCreditoCompra = z.infer<typeof esquemaNotaCreditoCompra>;

// ───────── Recibos de cuenta corriente ─────────
export const esquemaRecibo = z.object({
  clave: z.string().uuid(),
  clienteId: z.string().uuid('Elegí el cliente'),
  ventaId: z.string().uuid().nullable(),
  importe: importePositivo('Importe'),
  medioPagoId: z.string().uuid('Elegí el medio de pago'),
  cajaId: z.string().uuid('Elegí la caja'),
  fecha: fechaArgentina,
  nota: textoOpcional(500),
});
export type DatosRecibo = z.infer<typeof esquemaRecibo>;

// ───────── Devolución de pago (saldo a favor del cliente) ─────────
export const esquemaDevolucionPago = z.object({
  clave: z.string().uuid(),
  clienteId: z.string().uuid('Elegí el cliente'),
  importe: importePositivo('Importe'),
  medioPagoId: z.string().uuid('Elegí el medio de pago'),
  cajaId: z.string().uuid('Elegí la caja'),
  fecha: fechaArgentina,
  nota: textoOpcional(500),
});

// ───────── Compras y órdenes de pago a proveedores ─────────
const corto = (max: number) => z.string().max(max);
export const COMPROBANTES_COMPRA = ['remito', 'factura_a', 'factura_b', 'sin_comprobante'] as const;
export const MODOS_COSTOS = ['ninguno', 'costo', 'costo_y_precio'] as const;

export const esquemaCompra = z.object({
  clave: z.string().uuid(),
  abiertaId: z.string().uuid().nullable().default(null),         // si la compra salió de una compra abierta, esa se da por cerrada
  reemplazaCompraId: z.string().uuid().nullable().default(null), // edición de una compra cerrada: esa se anula y esta la reemplaza
  proveedorId: z.string().uuid('Elegí el proveedor'),
  categoria: z.string().trim().min(1, 'Elegí la categoría de la compra').max(60),
  comprobante: z.enum(COMPROBANTES_COMPRA),
  nroComprobante: textoOpcional(30),
  fecha: fechaArgentina,
  descuentoTotalPct: pct('El descuento'),
  totalFinal: importeNoNegativo('El total final').nullable().default(null), // si viene, manda sobre el porcentaje (D-089)
  modoCostos: z.enum(MODOS_COSTOS),
  nota: textoOpcional(500),
  renglones: z
    .array(
      z.object({
        productoId: z.string().uuid().nullable(),                 // null = ítem libre
        descripcion: z.string().trim().max(200),
        cantidad: cantidad('Cantidad', { cero: false }),
        costo: importeNoNegativo('Costo'),                        // unitario, sin IVA
        descuentoPct: pct('El descuento del renglón'),
        iva: alicuota,
      }),
    )
    .min(1, 'Agregá al menos un producto')
    .max(200, 'Demasiados renglones'),
  pago: z.discriminatedUnion('tipo', [
    z.object({ tipo: z.literal('caja'), cajaId: z.string().uuid('Elegí la caja') }),
    z.object({ tipo: z.literal('cuenta_corriente') }),
  ]),
});
export type DatosCompra = z.infer<typeof esquemaCompra>;

/** Compra abierta (borrador): el formulario tal como está, sin validar todo lo que exige cerrarla. */
export const esquemaBorradorCompra = z.object({
  proveedorId: z.string().uuid('Elegí el proveedor'),
  categoria: corto(60),
  comprobante: corto(30),
  nroComprobante: corto(30),
  fecha: corto(30),
  descTotal: corto(20),
  modoDesc: z.enum(['pct', 'total']).optional(),
  totalFinal: corto(20).optional(),
  modoCostos: corto(30),
  pagoTipo: z.enum(['caja', 'cuenta_corriente']),
  cajaId: corto(40),
  nota: corto(500),
  total: corto(20),                                    // estimado, para mostrar en la lista
  renglones: z
    .array(z.object({
      productoId: z.string().uuid().nullable(), descripcion: corto(200), cantidad: corto(20), costo: corto(20), descuentoPct: corto(20), iva: z.number().min(0).max(100),
    }))
    .max(200, 'Demasiados renglones'),
});
export type BorradorCompra = z.infer<typeof esquemaBorradorCompra>;

export const esquemaOrdenPago = z.object({
  clave: z.string().uuid(),
  proveedorId: z.string().uuid('Elegí el proveedor'),
  compraId: z.string().uuid().nullable(),
  importe: importePositivo('Importe'),
  cajaId: z.string().uuid('Elegí la caja'),
  fecha: fechaArgentina,
  nota: textoOpcional(500),
});
export type DatosOrdenPago = z.infer<typeof esquemaOrdenPago>;

// ───────── Ventas abiertas (borradores) ─────────
export const esquemaBorrador = z.object({
  clienteId: z.string().uuid('Elegí el cliente'),
  comprobante: corto(30),
  nroComprobante: corto(30),
  listaId: z.string().uuid().nullable(),
  fecha: corto(30),
  modoDesc: z.enum(['pct', 'total']),
  descTotal: corto(20),
  totalFinal: corto(20),
  cobroTipo: z.enum(['caja', 'cuenta_corriente']),
  medioId: corto(40),
  cajaId: corto(40),
  // 2.º medio de pago (D-046): vacíos = un solo medio.
  pago2Medio: corto(40).default(''),
  pago2Caja: corto(40).default(''),
  pago2Importe: corto(20).default(''),
  // Revendedor (D-047): vacío = sin revendedor.
  revendedorId: corto(40).default(''),
  revendedorPct: corto(20).default(''),
  aRetirar: z.boolean().default(false),                // crédito por mercadería a retirar (D-093)
  nota: corto(500),
  total: corto(20),                                    // estimado, para mostrar en la lista
  pedido: z.boolean().default(false),                  // true = pedido de cliente (se entrega más adelante)
  entrega: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Fecha de entrega inválida').default(''),
  renglones: z
    .array(z.object({
      productoId: z.string().uuid().nullable(), descripcion: corto(200), cantidad: corto(20), precio: corto(20), descuentoPct: corto(20),
      iva: z.number().min(0).max(100), stock: corto(20).nullable(),
    }))
    .max(200, 'Demasiados renglones'),
});
export type Borrador = z.infer<typeof esquemaBorrador>;

// ───────── Usuarios y empresa ─────────
export const ROLES_USUARIO = ['administrador', 'encargada', 'atencion', 'cocina', 'marketing'] as const;
export const PERMISOS_ASIGNABLES = ['ajustes', 'informes', 'descargar', 'permisos'] as const;

export const esquemaUsuario = z.object({
  nombre: z.string().trim().min(1, 'Falta el nombre').max(60, 'El nombre es demasiado largo'),
  email,
  rol: z.enum(ROLES_USUARIO),
  permisos: z.array(z.enum(PERMISOS_ASIGNABLES)).max(4).transform((p) => [...new Set(p)]),
  cajasVisibles: z.array(z.string().uuid()).max(100).nullable(),
  contrasena: z.string().max(200).optional(),   // vacío o ausente = no cambiar
  pin: z.string().max(8).optional(),            // vacío o ausente = no cambiar
});
export type DatosUsuario = z.infer<typeof esquemaUsuario>;

export const esquemaEmpresa = z.object({
  razonSocial: textoOpcional(120),
  cuit,
  // Se guarda el código (responsable_inscripto, monotributo, exento); se aceptan también los textos de siempre («Responsable Inscripto»).
  condicionIva: z.string().trim().max(40).nullable().default(null).transform((t, ctx) => {
    if (!t) return null;
    const c = normalizarCondicionEmpresa(t);
    if (!c) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Elegí la condición frente al IVA: Responsable inscripto, Monotributo o Exento' }); return z.NEVER; }
    return c;
  }),
  domicilio: textoOpcional(160),
  localidad: textoOpcional(80),
  telefono: textoOpcional(40),
  email,
  web: textoOpcional(120),
  // Datos del emisor en la factura electrónica impresa (D-065). Opcionales: los datos de siempre siguen guardándose sin ellos.
  ingresosBrutos: textoOpcional(40).optional().default(''),
  inicioActividades: z.string().trim().optional().default('')
    .refine((t) => t === '' || (/^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(Date.parse(t)) && t >= '1900-01-01'), 'La fecha de inicio de actividades no es válida')
    .refine((t) => t === '' || t <= new Date().toISOString().slice(0, 10), 'El inicio de actividades no puede ser una fecha futura')
    .transform((t) => (t === '' ? null : t)),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'El color debe ser como #1c9764'),
  nombre: z.string().trim().min(1, 'Falta el nombre del comercio').max(120, 'El nombre es demasiado largo'),
});
export type DatosEmpresa = z.infer<typeof esquemaEmpresa>;

// Cómo se calcula y cuándo se acredita la comisión de los revendedores (D-047), por comercio.
export const esquemaConfigRevendedores = z.object({
  base: z.enum(['sin_iva', 'con_iva']),
  acredita: z.enum(['cobro', 'venta']),
});
export type ConfigRevendedores = z.infer<typeof esquemaConfigRevendedores>;

// ───────── Conciliación de cajas digitales (D-048) ─────────
const importeConSigno = (campo: string) =>
  z.string().transform((s, ctx) => {
    const n = normalizarImporte(s);
    if (n === null) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${campo}: importe inválido` }); return z.NEVER; }
    return n;
  });
const importeConSignoOpcional = (campo: string) =>
  z.string().transform((s, ctx) => {
    if (s.trim() === '') return null;
    const n = normalizarImporte(s);
    if (n === null) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${campo}: importe inválido` }); return z.NEVER; }
    return n;
  });

export const esquemaConfigConciliacion = z.object({
  destinoId: z.string().uuid().nullable(),
  frecuencia: z.enum(['diaria', 'semanal', 'quincenal', 'mensual']).nullable(),
});

export const esquemaConciliacion = z.object({
  cajaId: z.string().uuid(),
  movimientos: z.array(z.string().regex(/^\d+$/)).min(1, 'Tildá al menos un movimiento').max(2000, 'Demasiados movimientos'),
  neto: importeConSigno('Neto acreditado'),
  motivo: textoOpcional(200),
  saldoApp: importeConSignoOpcional('Saldo de la app').default(''),
  ajustarASaldoApp: z.boolean().default(false),     // registra la diferencia entre la caja y el saldo de la app
  nota: textoOpcional(500),
  fecha: fechaArgentina,
});
