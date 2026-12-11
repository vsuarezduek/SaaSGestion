// Puesta al día con el prototipo (D-071): igualar saldos, stock, recetas y cajas de un comercio ya cargado,
// solo con movimientos de ajuste nuevos (los anteriores no se tocan) y sin cambios si se corre dos veces.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { crearComercio, type SesionActiva } from '../lib/auth.ts';
import { abrirCaja, cerrarCaja, guardarCaja, listarCajasParaAjustes, movimientoManual } from '../lib/cajas.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { importarLista } from '../lib/importar.ts';
import { igualarCajas, igualarRecetas, igualarSaldos, igualarStock, conceptoPuestaAlDia, type RecetaObjetivo } from '../lib/puestaAlDia.ts';
import { agregarIngrediente, fijarCantidadIngrediente } from '../lib/recetas.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let B: SesionActiva;
const C = 'Puesta al día con el prototipo (prueba)';

async function comercio(slug: string): Promise<SesionActiva> {
  const email = `${slug}@ejemplo.test`;
  const tenantId = await crearComercio({ slug, nombre: slug, email, nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: slug, nombre: 'Admin', email, rol: 'administrador', permisos: [] };
}
const q = <T extends object>(s: SesionActiva, sql: string, p: unknown[] = []) => conTenant(s.tenantId, (c) => c.query<T & Record<string, unknown>>(sql, p)).then((r) => r.rows);
const saldoCliente = async (nombre: string) => (await q<{ s: string }>(A,
  `SELECT COALESCE(sum(m.importe), 0)::numeric(14,2)::text AS s FROM clientes c LEFT JOIN cuenta_corriente_movimientos m ON m.cliente_id = c.id WHERE c.nombre = $1`, [nombre]))[0]!.s;
const stock = async (codigo: string) => (await q<{ s: string }>(A,
  `SELECT COALESCE(sum(m.cantidad), 0)::numeric(14,3)::text AS s FROM productos p LEFT JOIN stock_movimientos m ON m.producto_id = p.id WHERE p.codigo = $1`, [codigo]))[0]!.s;
const idProducto = async (codigo: string) => (await q<{ id: string }>(A, 'SELECT id FROM productos WHERE codigo = $1', [codigo]))[0]!.id;

before(async () => {
  A = await comercio(`pad-a-${sufijo}`);
  B = await comercio(`pad-b-${sufijo}`);
  // Carga inicial (como el 2/12): dos clientes con saldo, tres productos con stock y una receta.
  await importarLista(A, 'clientes', 'Nombre;CUIT;Saldo\nAna;;1000\nBeto;20123456786;0\n', { actualizar: false, simular: false });
  await importarLista(A, 'productos', 'Código;Nombre;Costo;Stock\nP1;Pan;100;10\nH1;Harina;50;5\nS1;Sal;10;2\n', { actualizar: false, simular: false });
  const pan = await idProducto('P1');
  await agregarIngrediente(A, pan, await idProducto('H1'));
  await fijarCantidadIngrediente(A, pan, await idProducto('H1'), '2');
  await agregarIngrediente(A, pan, await idProducto('S1'));
});
after(async () => { await cerrarPool(); });

test('saldos: el ajuste lleva cada cuenta corriente al saldo del prototipo y no toca los movimientos anteriores', async () => {
  const antes = (await q<{ id: string; importe: string }>(A, 'SELECT id::text, importe::text FROM cuenta_corriente_movimientos ORDER BY id'));
  const csv = 'Nombre;CUIT;Saldo\nAna;;1.250,50\nBeto;20123456786;-300\nCarla;;0\n';
  const r = await igualarSaldos(A, 'clientes', csv, C);
  assert.equal(r.ajustados, 2);
  assert.deepEqual(r.noEncontrados, ['Carla']);   // no está: la importación la da de alta antes
  assert.equal(await saldoCliente('Ana'), '1250.50');
  assert.equal(await saldoCliente('Beto'), '-300.00');
  const despues = (await q<{ id: string; importe: string; tipo: string; concepto: string }>(A, 'SELECT id::text, importe::text, tipo, concepto FROM cuenta_corriente_movimientos ORDER BY id'));
  assert.deepEqual(despues.slice(0, antes.length).map((m) => ({ id: m.id, importe: m.importe })), antes);
  assert.deepEqual(despues.slice(antes.length).map((m) => [m.tipo, m.importe, m.concepto]), [['ajuste', '250.50', C], ['ajuste', '-300.00', C]]);
  // Otra vez con el mismo archivo: nada que ajustar.
  assert.equal((await igualarSaldos(A, 'clientes', csv, C)).ajustados, 0);
});

test('stock: se iguala con un ajuste de la diferencia, exacto a tres decimales', async () => {
  const csv = 'Código;Nombre;Stock\nP1;Pan;7\nH1;Harina;5,125\nS1;Sal;\n';
  const r = await igualarStock(A, csv, C);
  assert.equal(r.ajustados, 3);
  assert.equal(await stock('P1'), '7.000');
  assert.equal(await stock('H1'), '5.125');
  assert.equal(await stock('S1'), '0.000');   // vacío = 0
  const ajustes = await q<{ cantidad: string }>(A, `SELECT cantidad::text FROM stock_movimientos WHERE tipo = 'ajuste' ORDER BY id`);
  assert.deepEqual(ajustes.map((m) => m.cantidad), ['-3.000', '0.125', '-2.000']);
  assert.equal((await igualarStock(A, csv, C)).ajustados, 0);
});

test('lo que está solo en el sistema no se toca y se informa', async () => {
  await importarLista(A, 'productos', 'Código;Nombre;Stock\nX9;Producto del sistema;4\n', { actualizar: false, simular: false });
  const r = await igualarStock(A, 'Código;Nombre;Stock\nP1;Pan;7\n', C);
  assert.ok(r.soloEnSistema.includes('Producto del sistema'));
  assert.equal(await stock('X9'), '4.000');
});

test('recetas: quedan iguales a las del prototipo (quita, suma y corrige cantidades y rinde)', async () => {
  const receta: RecetaObjetivo = { codigo: 'P1', nombre: 'Pan', rinde: 4, instrucciones: 'Amasar', ingredientes: [
    { codigo: 'H1', nombre: 'Harina', cantidad: 2.5 }, { codigo: 'X9', nombre: 'Producto del sistema', cantidad: 1 } ] };
  const r = await igualarRecetas(A, [receta]);
  assert.equal(r.ajustados, 1);
  const pan = await idProducto('P1');
  const ing = await q<{ codigo: string; cantidad: string }>(A,
    'SELECT p.codigo, ri.cantidad::text FROM receta_ingredientes ri JOIN productos p ON p.id = ri.ingrediente_id WHERE ri.producto_id = $1 ORDER BY p.codigo', [pan]);
  assert.deepEqual(ing.map((i) => [i.codigo, i.cantidad]), [['H1', '2.500'], ['X9', '1.000']]);   // la sal ya no va
  const p = (await q<{ rinde: string; instrucciones: string }>(A, 'SELECT rinde::text, instrucciones FROM productos WHERE id = $1', [pan]))[0]!;
  assert.equal(Number(p.rinde), 4);
  assert.equal(p.instrucciones, 'Amasar');
  assert.equal((await igualarRecetas(A, [receta])).ajustados, 0);
  const mal = await igualarRecetas(A, [{ ...receta, ingredientes: [{ codigo: 'NO', nombre: 'No existe', cantidad: 1 }] }]);
  assert.equal(mal.errores.length, 1);
});

test('cajas: ingreso o egreso de ajuste; una caja cerrada se abre sin diferencia y una que falta se crea', async () => {
  const efectivo = await guardarCaja(A, null, { nombre: 'Efectivo', tipo: 'efectivo', impuestoTransaccion: 0 });
  await abrirCaja(A, efectivo, { contado: '0' });
  await movimientoManual(A, efectivo, { tipo: 'ingreso', importe: '500', concepto: 'venta' });
  const banco = await guardarCaja(A, null, { nombre: 'Banco', tipo: 'digital', impuestoTransaccion: 0 });
  await abrirCaja(A, banco, { contado: '0' });
  await movimientoManual(A, banco, { tipo: 'ingreso', importe: '1000', concepto: 'cobro' });
  await cerrarCaja(A, banco, { contado: '1000', cambioDejado: '1000', destinoId: null });
  const r = await igualarCajas(A, [
    { nombre: 'Efectivo', tipo: 'efectivo', saldo: '320.00' },
    { nombre: 'Banco', tipo: 'digital', saldo: '1500.00' },
    { nombre: 'Belo', tipo: 'digital', saldo: '75.50' },
  ], C);
  assert.deepEqual(r.errores, []);
  assert.equal(r.ajustados, 3);
  const saldos = Object.fromEntries((await listarCajasParaAjustes(A)).map((k) => [k.nombre, k.saldo]));
  assert.equal(saldos.Efectivo, '320.00');
  assert.equal(saldos.Banco, '1500.00');
  assert.equal(saldos.Belo, '75.50');
  assert.equal((await igualarCajas(A, [{ nombre: 'Efectivo', tipo: 'efectivo', saldo: '320' }], C)).ajustados, 0);
});

test('cada comercio se pone al día solo: no ve ni ajusta lo de otro', async () => {
  const r = await igualarSaldos(B, 'clientes', 'Nombre;Saldo\nAna;999\n', C);
  assert.deepEqual(r.noEncontrados, ['Ana']);
  assert.equal(await saldoCliente('Ana'), '1250.50');
});

test('el concepto lleva la fecha de Buenos Aires', () => {
  assert.equal(conceptoPuestaAlDia('el prototipo', new Date('2026-12-12T02:30:00Z')), 'Puesta al día con el prototipo (11/12/2026)');
});
