// Conciliación de cajas digitales (D-048): tildar movimientos, neto acreditado, diferencia con motivo, traspaso a la caja destino,
// conciliados bloqueados, deshacer, historial, aviso en el Inicio y aislamiento entre comercios.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearComercio, ErrorDeUsuario, type SesionActiva } from '../lib/auth.ts';
import { abrirCaja, guardarCaja, movimientoManual, movimientosDeCaja, obtenerCaja, revertirMovimientoCaja } from '../lib/cajas.ts';
import { listasDePrecios } from '../lib/catalogo.ts';
import {
  avisosDeConciliacion, conciliar, datosParaConciliar, deshacerConciliacion, guardarConfigConciliacion, historialDeConciliaciones, obtenerConciliacion,
} from '../lib/conciliaciones.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { anularVenta, buscarClientesParaVenta, cerrarVenta, guardarMedioDePago } from '../lib/ventas.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let B: SesionActiva;
let mp = '';        // caja digital
let banco = '';     // destino
let efectivo = '';  // caja de efectivo
let medioMp = '';
let consumidor = '';
let lista = '';

async function sesionDe(slug: string, email: string): Promise<SesionActiva> {
  const tenantId = await crearComercio({ slug, nombre: slug, email, nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: slug, nombre: 'Admin', email, rol: 'administrador', permisos: [] };
}
const vender = (total: string) => cerrarVenta(A, {
  clave: randomUUID(), clienteId: consumidor, comprobante: 'remito', nroComprobante: '', listaId: lista, fecha: '', descuentoTotalPct: 0, nota: '',
  renglones: [{ productoId: null, descripcion: 'Ítem', cantidad: '1', precio: total, descuentoPct: 0, iva: 21 }], cobro: { tipo: 'caja', medioPagoId: medioMp, cajaId: mp },
});
const pendientes = async () => (await datosParaConciliar(A, mp))!.pendientes;
const saldo = async (id: string) => Number((await obtenerCaja(A, id))?.saldo);
const conc = (movimientos: string[], neto: string, extra: object = {}) => conciliar(A, { cajaId: mp, movimientos, neto, motivo: '', saldoApp: '', nota: '', fecha: '', ...extra });

before(async () => {
  A = await sesionDe(`con-a-${sufijo}`, 'a@ejemplo.test');
  B = await sesionDe(`con-b-${sufijo}`, 'b@ejemplo.test');
  lista = (await listasDePrecios(A))[0]!.id;
  mp = await guardarCaja(A, null, { nombre: 'Mercadopago', tipo: 'digital', impuestoTransaccion: 0 });
  banco = await guardarCaja(A, null, { nombre: 'Banco', tipo: 'digital', impuestoTransaccion: 0 });
  efectivo = await guardarCaja(A, null, { nombre: 'Efectivo', tipo: 'efectivo', impuestoTransaccion: 0 });
  for (const k of [mp, banco, efectivo]) await abrirCaja(A, k, { contado: '0' });
  medioMp = await guardarMedioDePago(A, null, { nombre: 'QR', comisionPct: 0, ivaComision: 21, cajaIds: [mp] });
  consumidor = (await buscarClientesParaVenta(A, 'consumidor'))[0]!.id;
});
after(async () => {
  await cerrarPool();
});

test('la configuración elige destino y frecuencia; solo para cajas digitales y con permiso de ajustes', async () => {
  await guardarConfigConciliacion(A, mp, { destinoId: banco, frecuencia: 'semanal' });
  const d = await datosParaConciliar(A, mp);
  assert.deepEqual(d?.config, { destinoId: banco, destino: 'Banco', frecuencia: 'semanal' });
  await assert.rejects(guardarConfigConciliacion(A, efectivo, { destinoId: null, frecuencia: 'diaria' }), /cajas digitales/);
  await assert.rejects(guardarConfigConciliacion(A, mp, { destinoId: mp, frecuencia: null }), /tiene que ser otra/);
  await assert.rejects(guardarConfigConciliacion({ ...A, rol: 'atencion', permisos: ['cajas'] }, mp, { destinoId: null, frecuencia: null }));
});

test('conciliar sin diferencia pasa el neto a la caja destino y los movimientos dejan de estar pendientes', async () => {
  await vender('1000'); await vender('500');
  const p = await pendientes();
  assert.equal(p.length, 2);
  const antesMp = await saldo(mp), antesBanco = await saldo(banco);
  const r = await conc(p.map((m) => m.id), '1500');
  assert.equal(r.esperado, '1500.00');
  assert.equal(r.diferencia, '0.00');
  assert.equal((await saldo(mp)) - antesMp, -1500);
  assert.equal((await saldo(banco)) - antesBanco, 1500);
  assert.equal((await pendientes()).length, 0);
  const k = await obtenerConciliacion(A, r.id);
  assert.equal(k?.items.length, 2);
  assert.equal(k?.destino, 'Banco');
});

test('con diferencia hace falta el motivo y la diferencia queda en la caja', async () => {
  await vender('2000');
  const ids = (await pendientes()).map((m) => m.id);
  await assert.rejects(conc(ids, '1900'), /indicá el motivo/);
  const antesMp = await saldo(mp), antesBanco = await saldo(banco);
  const r = await conc(ids, '1.900,00', { motivo: 'Comisión de la app', saldoApp: '15000' });
  assert.equal(r.diferencia, '-100.00');
  assert.equal((await saldo(mp)) - antesMp, -2000);           // −100 de diferencia y −1.900 al banco
  assert.equal((await saldo(banco)) - antesBanco, 1900);
  const h = await historialDeConciliaciones(A, mp);
  assert.equal(h[0]?.motivo, 'Comisión de la app');
  assert.equal(h[0]?.saldoApp, '15000.00');
});

test('un movimiento conciliado no se anula (ni la venta) hasta deshacer la conciliación', async () => {
  const v = await vender('300');
  const ids = (await pendientes()).map((m) => m.id);
  const r = await conc(ids, '300');
  await assert.rejects(anularVenta(A, v.id, 'Error'), (e) => e instanceof ErrorDeUsuario && /conciliado/.test(e.message));
  await assert.rejects(conc(ids, '300'), /ya está conciliado/);     // no se concilia dos veces
  const gen = (await movimientosDeCaja(A, mp, 50)).find((m) => m.tipo === 'conciliacion_salida' && !m.revertido)!;
  assert.equal(gen.conciliado, true);
  await assert.rejects(revertirMovimientoCaja(A, mp, gen.id), /se deshace desde la conciliación/);

  const antesBanco = await saldo(banco);
  await deshacerConciliacion(A, r.id, 'Me equivoqué');
  assert.equal((await saldo(banco)) - antesBanco, -300);
  assert.equal((await obtenerConciliacion(A, r.id))?.estado, 'deshecha');
  await assert.rejects(deshacerConciliacion(A, r.id, 'Otra vez'), /ya está deshecha/);
  assert.deepEqual((await pendientes()).map((m) => m.id), ids);   // vuelven a estar pendientes
  await anularVenta(A, v.id, 'Ahora sí');                          // y ya se puede anular
  assert.equal((await pendientes()).length, 0);                    // anulada: el cobro y su reversión no se concilian
});

test('solo se concilian movimientos pendientes de la misma caja digital', async () => {
  const otro = await movimientoManual(A, efectivo, { tipo: 'ingreso', importe: '50', concepto: 'x', fecha: '' });
  await assert.rejects(conc([otro], '50'), /no es de esta caja/);
  await assert.rejects(conciliar(A, { cajaId: efectivo, movimientos: [otro], neto: '50', motivo: '', saldoApp: '', nota: '', fecha: '' }), /cajas digitales/);
  await assert.rejects(conc([], '0'), /Tildá al menos un movimiento/);
});

test('sin destino el neto queda en la caja (solo se registra la diferencia)', async () => {
  await guardarConfigConciliacion(A, mp, { destinoId: null, frecuencia: 'diaria' });
  await vender('1000');
  const antes = await saldo(mp);
  const r = await conc((await pendientes()).map((m) => m.id), '950', { motivo: 'Retención' });
  assert.equal((await saldo(mp)) - antes, -50);
  assert.equal((await obtenerConciliacion(A, r.id))?.destino, null);
});

test('opcional: ajustar la caja al saldo que muestra la app', async () => {
  await vender('400');
  await assert.rejects(conc((await pendientes()).map((m) => m.id), '400', { ajustarASaldoApp: true }), /cargá ese saldo/);
  const r = await conc((await pendientes()).map((m) => m.id), '400', { saldoApp: '5000', ajustarASaldoApp: true });
  assert.equal(await saldo(mp), 5000);
  assert.equal((await obtenerConciliacion(A, r.id))?.ajusteApp, r.ajusteApp);
  assert.notEqual(r.ajusteApp, '0.00');
});

test('aviso en el Inicio cuando lo pendiente más viejo pasó el plazo de la frecuencia', async () => {
  await vender('700');
  assert.equal((await avisosDeConciliacion(A)).length, 0);                       // recién cargado
  const enDosDias = new Date(Date.now() + 2 * 86400000);
  const a = await avisosDeConciliacion(A, enDosDias);                            // diaria: ya venció
  assert.equal(a.length, 1);
  assert.equal(a[0]?.caja, 'Mercadopago');
  assert.equal(a[0]?.importe, '700.00');
  await conc((await pendientes()).map((m) => m.id), '700');
  assert.equal((await avisosDeConciliacion(A, enDosDias)).length, 0);
});

test('otro comercio no ve ni concilia las cajas ajenas', async () => {
  assert.equal(await datosParaConciliar(B, mp), null);
  assert.deepEqual(await historialDeConciliaciones(B, mp).catch(() => []), []);
  await assert.rejects(conciliar(B, { cajaId: mp, movimientos: ['1'], neto: '1', motivo: '', saldoApp: '', nota: '', fecha: '' }));
});
