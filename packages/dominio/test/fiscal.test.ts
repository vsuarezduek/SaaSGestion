// Regla: la condición fiscal del comercio decide si se discrimina el IVA (D-043).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comprobantesDeVenta, condicionSugerida, cuitValido, discriminaIva, errorCondicionFiscal, esPersonaJuridica, muestraIvaDetallado, normalizarCondicionEmpresa } from '../src/index.ts';

test('condición fiscal: textos cargados a mano se llevan a una condición conocida', () => {
  assert.equal(normalizarCondicionEmpresa('Responsable Inscripto'), 'responsable_inscripto');
  assert.equal(normalizarCondicionEmpresa('RI'), 'responsable_inscripto');
  assert.equal(normalizarCondicionEmpresa('responsable_inscripto'), 'responsable_inscripto');
  assert.equal(normalizarCondicionEmpresa('Responsable Monotributo'), 'monotributo');
  assert.equal(normalizarCondicionEmpresa('Monotributista'), 'monotributo');
  assert.equal(normalizarCondicionEmpresa('IVA Sujeto Exento'), 'exento');
  assert.equal(normalizarCondicionEmpresa(''), null);
  assert.equal(normalizarCondicionEmpresa('otra cosa'), null);
  assert.equal(normalizarCondicionEmpresa(null), null);
});

test('CUIT de sociedad (30, 33, 34): responsable inscripto sugerido y monotributo no permitido', () => {
  assert.equal(esPersonaJuridica('30-71440218-4'), true);
  assert.equal(esPersonaJuridica('33712345679'), true);
  assert.equal(esPersonaJuridica('20236221157'), false);
  assert.equal(esPersonaJuridica('27329320052'), false);
  assert.equal(esPersonaJuridica(''), false);
  assert.equal(condicionSugerida('30714402184'), 'responsable_inscripto');
  assert.equal(condicionSugerida('20236221157'), null);
  assert.match(errorCondicionFiscal('30714402184', 'monotributo') ?? '', /sociedad/);
  assert.equal(errorCondicionFiscal('30714402184', 'responsable_inscripto'), null);
  assert.equal(errorCondicionFiscal('20236221157', 'monotributo'), null);
});

test('responsable inscripto discrimina el IVA (Factura A/B); monotributo y exento no (Factura C)', () => {
  assert.equal(discriminaIva('responsable_inscripto'), true);
  assert.equal(discriminaIva('monotributo'), false);
  assert.equal(discriminaIva('exento'), false);
  assert.equal(discriminaIva(null), true); // sin cargar: como hasta ahora
  assert.deepEqual(comprobantesDeVenta('responsable_inscripto'), ['remito', 'factura_b', 'factura_a', 'sin_comprobante']);
  assert.deepEqual(comprobantesDeVenta('monotributo'), ['remito', 'factura_c', 'sin_comprobante']);
  assert.equal(muestraIvaDetallado('factura_a'), true);
  assert.equal(muestraIvaDetallado('factura_b'), true);
  assert.equal(muestraIvaDetallado('factura_c'), false);
  assert.equal(muestraIvaDetallado('remito'), false);
});

test('CUIT: se controla el dígito verificador antes de consultar a ARCA (D-063)', () => {
  assert.equal(cuitValido('20-11111111-2'), true);
  assert.equal(cuitValido('33693450239'), true, 'el CUIT de ARCA');
  assert.equal(cuitValido('20-11111111-3'), false, 'dígito equivocado');
  assert.equal(cuitValido('2011111111'), false, 'le falta un número');
  assert.equal(cuitValido(''), false);
  assert.equal(cuitValido(null), false);
});
