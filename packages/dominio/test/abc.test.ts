import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clasificarAbc } from '../src/index.ts';

test('ABC: A hasta el 80 % de la venta, B hasta el 95 %, C el resto; el que cruza el corte queda en la clase de arriba', () => {
  const r = clasificarAbc([
    { item: 'c', valor: 300 }, { item: 'a', valor: 6000 }, { item: 'b', valor: 2500 }, { item: 'd', valor: 700 }, { item: 'e', valor: 500 }, { item: 'cero', valor: 0 },
  ]);
  assert.deepEqual(r.map((x) => [x.item, x.clase]), [['a', 'A'], ['b', 'A'], ['d', 'B'], ['e', 'B'], ['c', 'C']]);
  assert.equal(r[0]!.acumuladoPct, 60);
  assert.equal(r[r.length - 1]!.acumuladoPct, 100);
});

test('ABC: sin ventas no hay clasificación', () => {
  assert.deepEqual(clasificarAbc([{ item: 'x', valor: 0 }]), []);
});
