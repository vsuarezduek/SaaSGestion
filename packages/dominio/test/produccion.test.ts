// Lista de producción (D-077): cuánto falta elaborar según stock, mínimo, ideal, pedidos y lo agregado a mano.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aMilesimas, deMilesimas, faltaProducir } from '../src/index.ts';

const base = { stock: '0', minimo: '0', ideal: '0', pedidos: '0', manual: null };

test('milésimas: de texto a entero y de vuelta', () => {
  assert.equal(aMilesimas('1.5'), 1500);
  assert.equal(aMilesimas('2,25'), 2250);
  assert.equal(aMilesimas('-3'), -3000);
  assert.equal(aMilesimas(''), 0);
  assert.equal(deMilesimas(1500), '1.500');
  assert.equal(deMilesimas(-250), '-0.250');
});

test('bajo el mínimo se produce hasta el ideal', () => {
  assert.equal(faltaProducir({ ...base, stock: '3', minimo: '5', ideal: '10' }).total, 7000);
  assert.equal(faltaProducir({ ...base, stock: '5', minimo: '5', ideal: '10' }).total, 0);      // en el mínimo no falta
  assert.equal(faltaProducir({ ...base, stock: '3', minimo: '5', ideal: '0' }).total, 2000);     // sin ideal, hasta el mínimo
});

test('los pedidos pendientes comprometen stock', () => {
  assert.equal(faltaProducir({ ...base, stock: '4', pedidos: '6' }).total, 2000);                // sin mínimo: lo que falta para los pedidos
  assert.equal(faltaProducir({ ...base, stock: '10', pedidos: '6', minimo: '5', ideal: '8' }).total, 4000);   // quedan 4, se lleva a 8
  assert.equal(faltaProducir({ ...base, stock: '-2' }).total, 2000);                              // stock negativo
});

test('lo agregado a mano se suma aparte', () => {
  const f = faltaProducir({ ...base, stock: '3', minimo: '5', ideal: '5', manual: '1.5' });
  assert.deepEqual(f, { porStock: 2000, manual: 1500, total: 3500 });
  assert.equal(faltaProducir({ ...base, stock: '20', manual: '4' }).total, 4000);
});
