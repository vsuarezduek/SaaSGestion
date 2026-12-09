// Recibos y órdenes de pago de un comprobante (ítem 4): el detalle de una venta o compra en cuenta corriente lista lo imputado
// (también lo anulado, marcado) y lo que falta cobrar o pagar.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearComercio, type SesionActiva } from '../lib/auth.ts';
import { abrirCaja, guardarCaja } from '../lib/cajas.ts';
import { cerrarCompra, obtenerCompra } from '../lib/compras.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { anularOrdenPago, registrarOrdenPago } from '../lib/ordenesPago.ts';
import { guardarCategoria, guardarCliente, guardarProveedor } from '../lib/personas.ts';
import { anularRecibo, registrarRecibo } from '../lib/recibos.ts';
import { cerrarVenta, guardarMedioDePago, obtenerVenta } from '../lib/ventas.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let efectivo = '';
let medio = '';
let cliente = '';
let prov = '';

before(async () => {
  const tenantId = await crearComercio({ slug: `rdc-${sufijo}`, nombre: 'rdc', email: 'a@ejemplo.test', nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  A = { usuarioId: u.rows[0]!.id, tenantId, comercio: 'rdc', nombre: 'Admin', email: 'a@ejemplo.test', rol: 'administrador', permisos: [] };
  efectivo = await guardarCaja(A, null, { nombre: 'Efectivo', tipo: 'efectivo', impuestoTransaccion: 0 });
  await abrirCaja(A, efectivo, { contado: '0' });
  medio = await guardarMedioDePago(A, null, { nombre: 'Efectivo', comisionPct: 0, ivaComision: 21, cajaIds: [efectivo] });
  const cat = await guardarCategoria(A, null, { nombre: 'CC', listaId: null, cuentaCorriente: true, descuento: 0, ventaACosto: false });
  cliente = await guardarCliente(A, null, { nombre: 'Cliente', telefono: '', email: '', domicilio: '', localidad: '', cuit: '', condicionIva: 'consumidor_final', categoriaId: cat });
  prov = await guardarProveedor(A, null, { nombre: 'Proveedor', contacto: '', categoria: '', telefono: '', email: '', domicilio: '', localidad: '', cuit: '', condicionIva: null });
});
after(async () => {
  await cerrarPool();
});

test('la venta en cuenta corriente lista sus recibos y lo pendiente de cobro', async () => {
  const v = await cerrarVenta(A, { clave: randomUUID(), clienteId: cliente, comprobante: 'remito', nroComprobante: '', listaId: null, fecha: '', descuentoTotalPct: 0, nota: '',
    renglones: [{ productoId: null, descripcion: 'x', cantidad: '1', precio: '1000', descuentoPct: 0, iva: 21 }], cobro: { tipo: 'cuenta_corriente' } });
  assert.equal((await obtenerVenta(A, v.id))?.pendienteDeCobro, '1000.00');
  const recibo = (importe: string) => registrarRecibo(A, { clave: randomUUID(), clienteId: cliente, ventaId: v.id, importe, medioPagoId: medio, cajaId: efectivo, fecha: '', nota: '' });
  const r1 = await recibo('300');
  await recibo('200');
  await anularRecibo(A, r1.id, 'Error');
  const d = await obtenerVenta(A, v.id);
  assert.deepEqual(d?.recibos.map((r) => [r.importe, r.estado]), [['300.00', 'anulado'], ['200.00', 'cerrado']]);
  assert.equal(d?.pendienteDeCobro, '800.00');
});

test('una venta cobrada en caja no tiene pendiente de cobro', async () => {
  const v = await cerrarVenta(A, { clave: randomUUID(), clienteId: cliente, comprobante: 'remito', nroComprobante: '', listaId: null, fecha: '', descuentoTotalPct: 0, nota: '',
    renglones: [{ productoId: null, descripcion: 'x', cantidad: '1', precio: '100', descuentoPct: 0, iva: 21 }], cobro: { tipo: 'caja', medioPagoId: medio, cajaId: efectivo } });
  const d = await obtenerVenta(A, v.id);
  assert.equal(d?.pendienteDeCobro, null);
  assert.deepEqual(d?.recibos, []);
});

test('la compra en cuenta corriente lista sus órdenes de pago y lo pendiente de pago', async () => {
  const c = await cerrarCompra(A, { clave: randomUUID(), proveedorId: prov, categoria: 'Mercadería', comprobante: 'remito', nroComprobante: '', fecha: '', descuentoTotalPct: 0, modoCostos: 'ninguno', nota: '',
    renglones: [{ productoId: null, descripcion: 'Varios', cantidad: '1', costo: '1000', descuentoPct: 0, iva: 21 }], pago: { tipo: 'cuenta_corriente' } });
  const pagar = (importe: string) => registrarOrdenPago(A, { clave: randomUUID(), proveedorId: prov, compraId: c.id, importe, cajaId: efectivo, fecha: '', nota: '' });
  await pagar('400');
  const o2 = await pagar('100');
  await anularOrdenPago(A, o2.id, 'Error');
  const d = await obtenerCompra(A, c.id);
  assert.equal(d?.ordenesPago.length, 2);
  assert.equal(d?.ordenesPago[0]?.caja, 'Efectivo');
  assert.equal(d?.pendienteDePago, (Number(d!.total) - 400).toFixed(2));
});
