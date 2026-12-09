// Precio por kilo para la lista de distribuidores (D-059).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gramosDeUnidad, precioPorKilo } from '../src/index.ts';

test('reconoce las unidades de peso y sus gramos', () => {
  assert.equal(gramosDeUnidad('kg'), 1000);
  assert.equal(gramosDeUnidad('Kilo'), 1000);
  assert.equal(gramosDeUnidad('100 g'), 100);
  assert.equal(gramosDeUnidad('250gr'), 250);
  assert.equal(gramosDeUnidad('0,5 kg'), 500);
  assert.equal(gramosDeUnidad('1.25 kg'), 1250);
  assert.equal(gramosDeUnidad('g'), 1);
  assert.equal(gramosDeUnidad('unidad'), null);
  assert.equal(gramosDeUnidad('litro'), null);
  assert.equal(gramosDeUnidad('0 g'), null);
  assert.equal(gramosDeUnidad('0,5 g'), null);
});

test('el precio por kilo redondea al centavo', () => {
  assert.equal(precioPorKilo(150000, 'kg'), 150000);
  assert.equal(precioPorKilo(25000, '100 g'), 250000);
  assert.equal(precioPorKilo(100000, '300 g'), 333333);
  assert.equal(precioPorKilo(100001, '0,5 kg'), 200002);
  assert.equal(precioPorKilo(1000, 'unidad'), null);
});
