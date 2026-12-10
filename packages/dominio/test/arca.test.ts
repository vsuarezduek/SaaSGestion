// Reglas de la factura electrónica (D-064): letra, receptor, importes por alícuota y QR fiscal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fechaArca, importesArca, letraDeComprobante, letraNotaCredito, numeroFiscal, receptorDe, TOPE_CONSUMIDOR_FINAL, urlQrFiscal } from '../src/index.ts';

const cf = { condicion: 'consumidor_final' as const, cuit: null, esConsumidorFinal: true };
const ri = { condicion: 'responsable_inscripto' as const, cuit: '30712345671', esConsumidorFinal: false };

test('letra: sale del comprobante; la nota de crédito copia la de su factura', () => {
  assert.equal(letraDeComprobante('factura_a'), 'A');
  assert.equal(letraDeComprobante('factura_c'), 'C');
  assert.equal(letraDeComprobante('remito'), null);
  assert.equal(letraNotaCredito('B', true, ri), 'B');
  assert.equal(letraNotaCredito(null, true, ri), 'A', 'sin origen, a un inscripto: A');
  assert.equal(letraNotaCredito(null, true, cf), 'B');
  assert.equal(letraNotaCredito(null, false, ri), 'C', 'un monotributista emite C');
});

test('receptor: A exige CUIT y condición; B no va a inscriptos; consumidor final sin identificar hasta el tope', () => {
  assert.deepEqual(receptorDe('A', ri, 100), { docTipo: 80, docNro: '30712345671', condicion: 1 });
  assert.deepEqual(receptorDe('A', { ...ri, condicion: 'monotributo' }, 100), { docTipo: 80, docNro: '30712345671', condicion: 6 });
  assert.throws(() => receptorDe('A', { ...ri, cuit: null }, 100), /CUIT del cliente/);
  assert.throws(() => receptorDe('A', { ...ri, condicion: 'exento' }, 100), /responsables inscriptos o monotributistas/);
  assert.throws(() => receptorDe('B', ri, 100), /factura A, no B/);
  assert.deepEqual(receptorDe('B', cf, 100), { docTipo: 99, docNro: '0', condicion: 5 });
  assert.deepEqual(receptorDe('C', { ...ri, condicion: 'exento' }, 100), { docTipo: 80, docNro: '30712345671', condicion: 4 });
  assert.throws(() => receptorDe('B', cf, TOPE_CONSUMIDOR_FINAL), /identificar al cliente/);
  assert.deepEqual(receptorDe('B', { ...cf, cuit: '20111111112' }, 100), { docTipo: 99, docNro: '0', condicion: 5 }, 'el genérico de mostrador nunca se identifica');
});

test('importes: IVA por alícuota sobre el total de cada una, neto + IVA = total exacto', () => {
  const r = importesArca('B', [{ total: 12100, iva: 21 }, { total: 1105, iva: 10.5 }, { total: 999, iva: 21 }, { total: 500, iva: 0 }]);
  assert.equal(r.total, 14704);
  assert.deepEqual(r.alicuotas, [
    { id: 3, alicuota: '0', base: 500, iva: 0 },
    { id: 4, alicuota: '10.5', base: 1000, iva: 105 },
    { id: 5, alicuota: '21', base: 10826, iva: 2273 }, // 13099 × 21/121 = 2273,4 → 2273
  ]);
  assert.equal(r.neto + r.iva, r.total);
  assert.equal(r.iva, 2378);
  // Muchos renglones chicos: la tolerancia de ARCA entre base e IVA se cumple igual.
  const muchos = importesArca('A', Array.from({ length: 300 }, () => ({ total: 101, iva: 21 })));
  const a = muchos.alicuotas[0]!;
  assert.ok(Math.abs(a.iva - a.base * 0.21) <= 1);
  assert.deepEqual(importesArca('C', [{ total: 12100, iva: 21 }]), { total: 12100, neto: 12100, iva: 0, alicuotas: [] });
  assert.throws(() => importesArca('A', [{ total: 100, iva: 5 }]), /no admitida/);
});

test('fecha en hora argentina, número fiscal y URL del QR', () => {
  assert.equal(fechaArca(new Date('2026-12-10T02:00:00Z')), '20261209', 'a las 23 h del 9 en Argentina sigue siendo el 9');
  assert.equal(numeroFiscal(3, 155), '0003-00000155');
  const url = urlQrFiscal({ fecha: '20261209', cuit: '20340684045', puntoVenta: 3, tipo: 6, numero: 155, total: 14704, docTipo: 99, docNro: '0', cae: '76123456789012' });
  assert.match(url, /^https:\/\/www\.afip\.gob\.ar\/fe\/qr\/\?p=/);
  const datos = JSON.parse(atob(url.split('p=')[1]!));
  assert.deepEqual(datos, { ver: 1, fecha: '2026-12-09', cuit: 20340684045, ptoVta: 3, tipoCmp: 6, nroCmp: 155, importe: 147.04, moneda: 'PES', ctz: 1, tipoDocRec: 99, nroDocRec: 0, tipoCodAut: 'E', codAut: 76123456789012 });
});
