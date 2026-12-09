// Informes dentro de Ventas y Compras (ítem 6, D-051): totales del período agrupados, con sus comprobantes; las notas restan
// y hace falta el permiso de informes.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearComercio, type SesionActiva } from '../lib/auth.ts';
import { abrirCaja, guardarCaja } from '../lib/cajas.ts';
import { cerrarCompra } from '../lib/compras.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { hoyArgentina, periodoDe } from '../lib/estadisticas.ts';
import { informeCompras, informeVentas } from '../lib/informesComprobantes.ts';
import { guardarCategoria, guardarCliente, guardarProveedor } from '../lib/personas.ts';
import { cerrarVenta, guardarMedioDePago } from '../lib/ventas.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let efectivo = '';
let medio = '';
let cliente = '';
let clienteCC = '';
let prov = '';
const hoy = periodoDe('hoy', undefined, undefined, hoyArgentina());

before(async () => {
  const tenantId = await crearComercio({ slug: `inf-${sufijo}`, nombre: 'inf', email: 'a@ejemplo.test', nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  A = { usuarioId: u.rows[0]!.id, tenantId, comercio: 'inf', nombre: 'Admin', email: 'a@ejemplo.test', rol: 'administrador', permisos: [] };
  efectivo = await guardarCaja(A, null, { nombre: 'Efectivo', tipo: 'efectivo', impuestoTransaccion: 0 });
  await abrirCaja(A, efectivo, { contado: '0' });
  medio = await guardarMedioDePago(A, null, { nombre: 'Contado', comisionPct: 0, ivaComision: 21, cajaIds: [efectivo] });
  const cat = await guardarCategoria(A, null, { nombre: 'CC', listaId: null, cuentaCorriente: true, descuento: 0, ventaACosto: false });
  const datos = { telefono: '', email: '', domicilio: '', localidad: '', cuit: '', condicionIva: 'consumidor_final' as const };
  cliente = await guardarCliente(A, null, { nombre: 'Ana', ...datos, categoriaId: null });
  clienteCC = await guardarCliente(A, null, { nombre: 'Beto', ...datos, categoriaId: cat });
  prov = await guardarProveedor(A, null, { nombre: 'Proveedor', contacto: '', categoria: '', telefono: '', email: '', domicilio: '', localidad: '', cuit: '', condicionIva: null });
});
after(async () => {
  await cerrarPool();
});

const venta = (clienteId: string, precio: string, cobro: { tipo: 'caja'; medioPagoId: string; cajaId: string } | { tipo: 'cuenta_corriente' }) => cerrarVenta(A, {
  clave: randomUUID(), clienteId, comprobante: 'remito', nroComprobante: '', listaId: null, fecha: '', descuentoTotalPct: 0, nota: '',
  renglones: [{ productoId: null, descripcion: 'Torta', cantidad: '1', precio, descuentoPct: 0, iva: 21 }], cobro });

test('el informe de ventas agrupa por medio, cliente y producto, y la cuenta corriente va aparte', async () => {
  await venta(cliente, '1000', { tipo: 'caja', medioPagoId: medio, cajaId: efectivo });
  await venta(cliente, '500', { tipo: 'caja', medioPagoId: medio, cajaId: efectivo });
  await venta(clienteCC, '300', { tipo: 'cuenta_corriente' });
  const inf = await informeVentas(A, hoy);
  const r = Object.fromEntries(inf.resumen.map((x) => [x.etiqueta, x.valor]));
  assert.equal(r['Ventas'], '3');
  assert.equal(r['Total vendido'], '1800.00');
  assert.equal(r['Promedio por venta'], '600.00');
  assert.equal(r['En cuenta corriente'], '300.00');
  const grupo = (k: string) => Object.fromEntries(inf.grupos.find((g) => g.clave === k)!.filas.map((f) => [f.etiqueta, [f.total, f.cantidad]]));
  assert.deepEqual(grupo('medio'), { Contado: ['1500.00', 2], 'Cuenta corriente': ['300.00', 1] });
  assert.deepEqual(grupo('cliente'), { Ana: ['1500.00', 2], Beto: ['300.00', 1] });
  assert.deepEqual(grupo('producto'), { Torta: ['1800.00', 3] });
  const ana = inf.grupos.find((g) => g.clave === 'cliente')!.filas.find((f) => f.etiqueta === 'Ana')!;
  assert.equal(ana.comprobantes.length, 2);
  assert.ok(ana.comprobantes[0]!.numero > ana.comprobantes[1]!.numero);
});

test('el informe de compras agrupa por caja, categoría y proveedor', async () => {
  await cerrarCompra(A, { clave: randomUUID(), proveedorId: prov, categoria: 'Mercadería', comprobante: 'remito', nroComprobante: '', fecha: '', descuentoTotalPct: 0, modoCostos: 'ninguno', nota: '',
    renglones: [{ productoId: null, descripcion: 'Harina', cantidad: '1', costo: '1000', descuentoPct: 0, iva: 0 }], pago: { tipo: 'cuenta_corriente' } });
  const inf = await informeCompras(A, hoy);
  const r = Object.fromEntries(inf.resumen.map((x) => [x.etiqueta, x.valor]));
  assert.equal(r['Compras'], '1');
  assert.equal(r['En cuenta corriente'], r['Total comprado']);
  const grupo = (k: string) => inf.grupos.find((g) => g.clave === k)!.filas.map((f) => f.etiqueta);
  assert.deepEqual(grupo('caja'), ['Cuenta corriente']);
  assert.deepEqual(grupo('categoria'), ['Mercadería']);
  assert.deepEqual(grupo('proveedor'), ['Proveedor']);
});

test('los informes piden el permiso de informes y validan el período', async () => {
  const sinInformes: SesionActiva = { ...A, rol: 'atencion', permisos: [] };
  await assert.rejects(informeVentas(sinInformes, hoy));
  await assert.rejects(informeCompras(sinInformes, hoy));
  await assert.rejects(informeVentas(A, { desde: '2026-02-10', hasta: '2026-02-01', nombre: 'x' }), /posterior/);
  const vacio = await informeVentas(A, { desde: '2020-01-01', hasta: '2020-01-31', nombre: 'x' });
  assert.equal(vacio.resumen[0]!.valor, '0');
  assert.ok(vacio.grupos.every((g) => g.filas.length === 0));
});
