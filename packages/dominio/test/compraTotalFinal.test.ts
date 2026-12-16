// Descuento de la compra por total final (D-089): la compra cierra exacto en ese total, con IVA o sin IVA.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularCompra } from '../src/index.ts';

const renglones = [
  { cantidad: '3', costo: 33333, descuentoPct: 0, iva: 21 },
  { cantidad: '1.5', costo: 1999, descuentoPct: 5, iva: 10.5 },
  { cantidad: '2', costo: 777, descuentoPct: 0, iva: 0 },
];

test('factura A: llega exacto al total final y el IVA baja en proporción', () => {
  const lleno = calcularCompra(renglones, 0, true);
  for (const T of [lleno.total, lleno.total - 1, 100000, 12345, 1, 0]) {
    const c = calcularCompra(renglones, { totalFinal: T }, true);
    assert.equal(c.total, T);
    assert.equal(c.neto + c.iva, T);
    assert.ok(c.descuentoTotal >= 0);
    assert.ok(c.renglones.every((r) => r.neto >= 0 && r.iva >= 0 && r.neto <= r.subtotal));
  }
  const sinDescuento = calcularCompra(renglones, { totalFinal: lleno.total }, true);
  assert.equal(sinDescuento.descuentoTotal, 0);
  assert.equal(sinDescuento.iva, lleno.iva);
});

test('sin IVA (factura B, remito): el total final es el neto', () => {
  const lleno = calcularCompra(renglones, 0, false);
  const c = calcularCompra(renglones, { totalFinal: 90000 }, false);
  assert.equal(c.total, 90000);
  assert.equal(c.iva, 0);
  assert.equal(c.descuentoTotal, lleno.subtotal - 90000);
});

test('recargo (D-091): un total final mayor queda exacto y el descuento es negativo', () => {
  for (const conIva of [true, false]) {
    const lleno = calcularCompra(renglones, 0, conIva);
    for (const T of [lleno.total + 1, lleno.total + 9999, lleno.total * 2]) {
      const c = calcularCompra(renglones, { totalFinal: T }, conIva);
      assert.equal(c.total, T);
      assert.ok(c.descuentoTotal < 0);
      assert.ok(c.renglones.every((r) => r.neto >= r.subtotal && r.iva >= 0));
    }
  }
  assert.throws(() => calcularCompra(renglones, { totalFinal: -1 }, true));
});
