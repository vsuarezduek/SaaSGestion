// Cierre de caja con resumen por concepto (ítem 5): ventas por medio, cobros, egresos, transferencias, comisiones y anulaciones,
// con cantidad de tickets y ticket promedio.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearComercio, type SesionActiva } from '../lib/auth.ts';
import { abrirCaja, agruparPorConcepto, cerrarCaja, detalleDeCierre, guardarCaja, historialDeCierres, movimientoManual, resumenDelTurno, transferir } from '../lib/cajas.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { anularVenta, buscarClientesParaVenta, cerrarVenta, guardarMedioDePago } from '../lib/ventas.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let caja = '';
let otra = '';
let efectivo = '';
let qr = '';
let cf = '';

const vender = (precio: string, medio = efectivo) => cerrarVenta(A, {
  clave: randomUUID(), clienteId: cf, comprobante: 'remito', nroComprobante: '', listaId: null, fecha: '', descuentoTotalPct: 0, nota: '',
  renglones: [{ productoId: null, descripcion: 'x', cantidad: '1', precio, descuentoPct: 0, iva: 21 }], cobro: { tipo: 'caja', medioPagoId: medio, cajaId: caja },
});

before(async () => {
  const tenantId = await crearComercio({ slug: `cie-${sufijo}`, nombre: 'cie', email: 'a@ejemplo.test', nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  A = { usuarioId: u.rows[0]!.id, tenantId, comercio: 'cie', nombre: 'Admin', email: 'a@ejemplo.test', rol: 'administrador', permisos: [] };
  caja = await guardarCaja(A, null, { nombre: 'Mostrador', tipo: 'efectivo', impuestoTransaccion: 0 });
  otra = await guardarCaja(A, null, { nombre: 'Respaldo', tipo: 'efectivo', impuestoTransaccion: 0 });
  await abrirCaja(A, caja, { contado: '0' });
  await abrirCaja(A, otra, { contado: '0' });
  efectivo = await guardarMedioDePago(A, null, { nombre: 'Efectivo', comisionPct: 0, ivaComision: 21, cajaIds: [caja] });
  qr = await guardarMedioDePago(A, null, { nombre: 'QR', comisionPct: 1, ivaComision: 0, cajaIds: [caja] });
  cf = (await buscarClientesParaVenta(A, 'consumidor'))[0]!.id;
});
after(async () => {
  await cerrarPool();
});

test('agruparPorConcepto suma por concepto y por medio, y cuenta tickets sin las ventas anuladas', () => {
  const r = agruparPorConcepto([
    { tipo: 'cobro_venta', importe: '100.00', ventaId: 'a', medio: 'Efectivo', revertido: false },
    { tipo: 'cobro_venta', importe: '300.00', ventaId: 'b', medio: 'QR', revertido: false },
    { tipo: 'cobro_venta', importe: '50.00', ventaId: 'c', medio: 'Efectivo', revertido: true },
    { tipo: 'reversion', importe: '-50.00', ventaId: 'c', medio: null, revertido: false },
    { tipo: 'egreso', importe: '-20.00', ventaId: null, medio: null, revertido: false },
  ]);
  assert.deepEqual(r.conceptos.map((c) => [c.clave, c.importe, c.cantidad]), [['ventas', '450.00', 3], ['egresos', '-20.00', 1], ['anulaciones', '-50.00', 1]]);
  assert.deepEqual(r.conceptos[0]!.detalle, [{ nombre: 'QR', importe: '300.00', cantidad: 1 }, { nombre: 'Efectivo', importe: '150.00', cantidad: 2 }]);
  assert.equal(r.tickets, 2);
  assert.equal(r.ventas, '400.00');
  assert.equal(r.ticketPromedio, '200.00');
});

test('el turno abierto y el cierre muestran el resumen por concepto', async () => {
  await vender('1000');
  await vender('500', qr);                          // comisión 1 % = 5
  const v = await vender('200');
  await anularVenta(A, v.id, 'Error de carga');
  await movimientoManual(A, caja, { tipo: 'egreso', importe: '100', concepto: 'Limpieza', fecha: '' });
  await transferir(A, { origenId: caja, destinoId: otra, importe: '300', concepto: '' });
  const r = (await resumenDelTurno(A, caja))!.porConcepto;
  const de = (clave: string) => r.conceptos.find((c) => c.clave === clave)?.importe;
  assert.equal(de('ventas'), '1700.00');
  assert.equal(de('comisiones'), '-5.00');
  assert.equal(de('egresos'), '-100.00');
  assert.equal(de('enviadas'), '-300.00');
  assert.equal(de('anulaciones'), '-200.00');
  assert.equal(r.tickets, 2);
  assert.equal(r.ticketPromedio, '750.00');

  await cerrarCaja(A, caja, { contado: '895', cambioDejado: '', destinoId: null });
  const cierre = (await historialDeCierres(A, caja))[0]!;
  const d = await detalleDeCierre(A, cierre.id);
  assert.equal(d?.porConcepto.tickets, 2);
  assert.ok(d?.porConcepto.conceptos.some((c) => c.clave === 'ventas' && c.detalle.length === 2));
});
