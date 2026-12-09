// Identificador del comercio armado desde el nombre (alta de prueba gratuita, D-060).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { candidatosDeIdentificador, FORMATO_IDENTIFICADOR, identificadorDesdeNombre } from '../src/index.ts';

test('saca acentos, símbolos y espacios y deja minúsculas con guiones', () => {
  assert.equal(identificadorDesdeNombre('Almacén Doña Rosa & Hijos'), 'almacen-dona-rosa-hijos');
  assert.equal(identificadorDesdeNombre('  --Ferretería  El Tornillo!! '), 'ferreteria-el-tornillo');
  assert.equal(identificadorDesdeNombre('Ñandú 24'), 'nandu-24');
});

test('los nombres muy cortos se completan y los sin letras quedan vacíos', () => {
  assert.equal(identificadorDesdeNombre('Yo'), 'comercio-yo');
  assert.equal(identificadorDesdeNombre('!!!'), '');
});

test('los nombres largos se cortan sin dejar guion al final', () => {
  const s = identificadorDesdeNombre('La gran dietética del barrio de la quinta sección de Mendoza');
  assert.ok(s.length <= 34);
  assert.ok(!s.endsWith('-'));
  assert.match(s, FORMATO_IDENTIFICADOR);
});

test('los candidatos siguen con sufijo y todos respetan el formato de la base', () => {
  assert.deepEqual(candidatosDeIdentificador('Kiosco Sol', 3), ['kiosco-sol', 'kiosco-sol-2', 'kiosco-sol-3']);
  assert.deepEqual(candidatosDeIdentificador('***', 2), ['comercio', 'comercio-2']);
  for (const s of candidatosDeIdentificador('x'.repeat(80), 20)) assert.match(s, FORMATO_IDENTIFICADOR);
});
