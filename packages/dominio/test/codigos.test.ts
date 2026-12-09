// Códigos de producto: automático (siguiente número libre) y del duplicado (123 → 123A).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siguienteCodigoConLetra, siguienteCodigoNumerico } from '../src/index.ts';

test('el código automático es el mayor número + 1 e ignora los códigos con letras', () => {
  assert.equal(siguienteCodigoNumerico([]), '1');
  assert.equal(siguienteCodigoNumerico([null, 'ABC', '12A']), '1');
  assert.equal(siguienteCodigoNumerico(['7', '120', '15', '120A', ' 9 ']), '121');
  assert.equal(siguienteCodigoNumerico(['99999999999999999999']), '100000000000000000000');
});

test('el duplicado toma la primera letra libre sobre la raíz del código', () => {
  assert.equal(siguienteCodigoConLetra('123', ['123']), '123A');
  assert.equal(siguienteCodigoConLetra('123', ['123', '123a', '123B']), '123C');
  assert.equal(siguienteCodigoConLetra('123B', ['123', '123A', '123B']), '123C');
  assert.equal(siguienteCodigoConLetra('ABC', ['ABC']), null);
  assert.equal(siguienteCodigoConLetra('', []), null);
  const todas = ['5', ...Array.from({ length: 26 }, (_, i) => '5' + String.fromCharCode(65 + i))];
  assert.equal(siguienteCodigoConLetra('5', todas), null);
});
