// Duplicar producto (ítem 11, D-057): copia datos, precios y receta, con stock en 0, y propone el código siguiente con letra.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { crearComercio, type SesionActiva } from '../lib/auth.ts';
import { duplicarProducto, guardarProducto, listasDePrecios, obtenerProducto } from '../lib/catalogo.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { agregarIngrediente, fijarCantidadIngrediente, guardarRinde, obtenerReceta } from '../lib/recetas.ts';
import { registrarStock } from '../lib/stock.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let B: SesionActiva;
let lista = '';
const datos = (nombre: string, codigo = '', extra: object = {}) => ({ codigo, nombre, rubroId: null, tipo: 'Tortas', unidad: 'unidad', costo: '300', iva: 21, vendible: true, comprable: false, integrable: false, publicadoWeb: false, urlWeb: '', precios: { [lista]: '1200' }, stockMinimo: '2', stockIdeal: '5', ...extra });

async function sesionDe(slug: string): Promise<SesionActiva> {
  const tenantId = await crearComercio({ slug, nombre: slug, email: 'a@ejemplo.test', nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: slug, nombre: 'Admin', email: 'a@ejemplo.test', rol: 'administrador', permisos: [] };
}

before(async () => {
  A = await sesionDe(`dup-a-${sufijo}`);
  B = await sesionDe(`dup-b-${sufijo}`);
  lista = (await listasDePrecios(A))[0]!.id;
});
after(async () => {
  await cerrarPool();
});

test('copia datos, precios y receta, con stock en 0 y código con letra', async () => {
  const harina = await guardarProducto(A, null, datos('Harina', '500', { unidad: 'kg', integrable: true }));
  const torta = await guardarProducto(A, null, datos('Torta', '123'));
  await agregarIngrediente(A, torta, harina);
  await fijarCantidadIngrediente(A, torta, harina, '0,5');
  await guardarRinde(A, torta, '2');
  await registrarStock(A, torta, { tipo: 'saldo_inicial', cantidad: '7', concepto: '' });
  const copia = await duplicarProducto(A, torta);
  const p = (await obtenerProducto(A, copia))!;
  assert.equal(p.codigo, '123A');
  assert.equal(p.nombre, 'Torta (copia)');
  assert.equal(p.tipo, 'Tortas');
  assert.equal(p.costo, '300.00');
  assert.equal(p.precios[lista], '1200.00');
  assert.equal(Number(p.stock), 0);
  assert.equal(Number(p.stockMinimo), 2);
  const r = (await obtenerReceta(A, copia))!;
  assert.equal(Number(r.rinde), 2);
  assert.deepEqual(r.ingredientes.map((i) => [i.nombre, Number(i.cantidad)]), [['Harina', 0.5]]);
  // El original no cambia.
  assert.equal(Number((await obtenerProducto(A, torta))!.stock), 7);
  // Duplicar otra vez toma la letra siguiente, también desde la copia.
  assert.equal((await obtenerProducto(A, await duplicarProducto(A, torta)))!.codigo, '123B');
  assert.equal((await obtenerProducto(A, await duplicarProducto(A, copia)))!.codigo, '123C');
});

test('si el código no tiene raíz numérica usa el automático; otro comercio no puede duplicarlo', async () => {
  const sin = await guardarProducto(A, null, datos('Sin código', 'ABC'));
  const copia = await duplicarProducto(A, sin);
  assert.match((await obtenerProducto(A, copia))!.codigo ?? '', /^\d+$/);
  await assert.rejects(duplicarProducto(B, sin), /no existe/);
});
