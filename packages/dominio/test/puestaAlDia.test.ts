// Regla: la puesta al día registra solo la diferencia entre el saldo o stock objetivo y el actual (D-071).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ajusteParaIgualar } from '../src/index.ts';

test('importes: la diferencia lleva el signo de lo que falta sumar', () => {
  assert.equal(ajusteParaIgualar('1500.00', '1000.00', 2), '500.00');
  assert.equal(ajusteParaIgualar('1000.00', '1500.50', 2), '-500.50');
  assert.equal(ajusteParaIgualar('-200.00', '300.00', 2), '-500.00');
  assert.equal(ajusteParaIgualar('0.10', '0.20', 2), '-0.10');
});

test('si ya coinciden no hace falta ningún movimiento', () => {
  assert.equal(ajusteParaIgualar('1500.00', '1500', 2), null);
  assert.equal(ajusteParaIgualar('', '0.00', 2), null);
  assert.equal(ajusteParaIgualar('2.500', '2.5', 3), null);
});

test('stock: tres decimales y exacto (sin errores de float)', () => {
  assert.equal(ajusteParaIgualar('0.3', '0.1', 3), '0.200');
  assert.equal(ajusteParaIgualar('5.000', '7.125', 3), '-2.125');
  assert.equal(ajusteParaIgualar('19254.230', '0', 3), '19254.230');
  assert.equal(ajusteParaIgualar('0', '-3', 3), '3.000');
});

test('texto vacío vale cero y un valor con decimales de más se rechaza', () => {
  assert.equal(ajusteParaIgualar('', '12.50', 2), '-12.50');
  assert.throws(() => ajusteParaIgualar('1.005', '0', 2));
  assert.throws(() => ajusteParaIgualar('1,5', '0', 2));
  assert.equal(ajusteParaIgualar('1.500', '0', 2), '1.50'); // ceros de más no cambian el valor
});
