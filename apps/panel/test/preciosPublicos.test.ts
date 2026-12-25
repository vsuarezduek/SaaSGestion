// Precios en la página principal (D-108): salen de la configuración de la plataforma y el anual muestra lo que ahorra.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { cerrarPool } from '../lib/db.ts';
import { ahorroAnual, precioRedondo, preciosPublicos } from '../lib/suscripcion.ts';

after(async () => {
  await cerrarPool();
});

test('el anual muestra el ahorro en pesos y en meses enteros', () => {
  assert.deepEqual(ahorroAnual({ mensual: '35000.00', anual: '350000.00' }), { ahorro: '$ 70.000,00', meses: 2 });
  assert.deepEqual(ahorroAnual({ mensual: '35000.00', anual: '400000.00' }), { ahorro: '$ 20.000,00', meses: 0 });
  // Sin ahorro (o con un mensual en cero) no se promete nada.
  assert.equal(ahorroAnual({ mensual: '35000.00', anual: '420000.00' }), null);
  assert.equal(ahorroAnual({ mensual: '0.00', anual: '0.00' }), null);
});

test('el precio se muestra sin centavos solo cuando son cero', () => {
  assert.equal(precioRedondo('35000.00'), '$ 35.000');
  assert.equal(precioRedondo('35000.50'), '$ 35.000,50');
});

test('la página lee los precios de la configuración, sin sesión y sin la cuenta para transferir', async () => {
  const p = await preciosPublicos();
  assert.deepEqual(Object.keys(p).sort(), ['anual', 'mensual', 'mesesPrueba']);
  assert.match(p.mensual, /^\d+\.\d{2}$/);
  assert.match(p.anual, /^\d+\.\d{2}$/);
  assert.equal(typeof p.mesesPrueba, 'number');
});
