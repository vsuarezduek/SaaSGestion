// IVA como costo (D-074): el precio deja de sumar IVA y el costo de factura A/B lo integra.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costoConIva, costoSinIva, ivaDelPrecio, precioDesdeUtilidad, utilidadDesdePrecio } from '../src/index.ts';

test('con IVA en el costo, el precio es costo × (1 + utilidad), sin IVA encima', () => {
  assert.equal(ivaDelPrecio(21, true), 0);
  assert.equal(ivaDelPrecio(21, false), 21);
  assert.equal(precioDesdeUtilidad(100000, 50, ivaDelPrecio(21, true)), 150000);
  assert.equal(precioDesdeUtilidad(100000, 50, ivaDelPrecio(21, false)), 181500);
});

test('al sacar el IVA del cálculo el precio final se mantiene y la utilidad sube', () => {
  const costo = 100000; const precio = 181500;            // costo $ 1.000, 50 % de utilidad, 21 % de IVA
  assert.equal(utilidadDesdePrecio(costo, precio, 21), 50);
  assert.equal(utilidadDesdePrecio(costo, precio, ivaDelPrecio(21, true)), 81.5);
});

test('factura A o B: el costo integra el IVA, redondeado al centavo', () => {
  assert.equal(costoConIva(100000, 21), 121000);
  assert.equal(costoConIva(99999, 10.5), 110499);           // 1104,98895 → 1104,99
  assert.equal(costoConIva(100000, 0), 100000);
  // Con el costo con IVA, la utilidad sobre el precio de siempre queda igual a la de antes con IVA en el precio
  assert.equal(utilidadDesdePrecio(costoConIva(100000, 21), 181500, 0), 50);
});

test('costo sin IVA para sugerir el renglón de una factura, inverso de costoConIva', () => {
  assert.equal(costoSinIva(121000, 21), 100000);
  for (const c of [1, 99, 12345, 99999, 1000001]) for (const i of [10.5, 21, 27]) assert.equal(costoConIva(costoSinIva(costoConIva(c, i), i), i), costoConIva(c, i));
  assert.throws(() => costoConIva(-1, 21));
  assert.throws(() => costoConIva(100, 15));
});
