// Sumar los datos de otro gestor a un comercio que ya opera (D-073): insumos nuevos con código automático,
// costo y precio de productos que ya existen, recetas, clientes con saldo (nuevo o sumado) y notas, sin duplicar al repetir.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { crearComercio, type SesionActiva } from '../lib/auth.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { importarLista } from '../lib/importar.ts';
import { obtenerReceta } from '../lib/recetas.ts';
import { conceptoSaldoTraido, sumarCarpeta, type CarpetaParaSumar } from '../lib/sumarCarpeta.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let B: SesionActiva;

async function comercio(slug: string): Promise<SesionActiva> {
  const email = `${slug}@ejemplo.test`;
  const tenantId = await crearComercio({ slug, nombre: slug, email, nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: slug, nombre: 'Admin', email, rol: 'administrador', permisos: [] };
}
const q = <T extends object>(s: SesionActiva, sql: string, p: unknown[] = []) => conTenant(s.tenantId, (c) => c.query<T & Record<string, unknown>>(sql, p)).then((r) => r.rows);
const saldo = async (s: SesionActiva, nombre: string) => (await q<{ s: string }>(s,
  'SELECT COALESCE(sum(m.importe), 0)::numeric(14,2)::text AS s FROM clientes c LEFT JOIN cuenta_corriente_movimientos m ON m.cliente_id = c.id WHERE c.nombre = $1', [nombre]))[0]!.s;
const producto = async (s: SesionActiva, nombre: string) => (await q<{ id: string; codigo: string; costo: string }>(s, 'SELECT id, codigo, costo::text FROM productos WHERE nombre = $1', [nombre]))[0];
const precioMayorista = async (s: SesionActiva, codigo: string) => (await q<{ p: string }>(s,
  "SELECT pp.precio::text AS p FROM producto_precios pp JOIN productos p ON p.id = pp.producto_id JOIN listas_precios l ON l.id = pp.lista_id WHERE p.codigo = $1 AND l.nombre = 'Mayorista'", [codigo]))[0]?.p;

const carpeta = (): CarpetaParaSumar => ({
  origen: 'Gestor viejo',
  proveedores: 'Nombre;Teléfono\nHongos SA;2610000000\n',
  clientes: 'Nombre;Saldo\nDietética Nueva;9000\nAna;500\nSin deuda;\n',
  productos: 'Código;Nombre;Proveedor;Unidad;Costo;Se vende;Mayorista\n;Reishi kg (insumo);Hongos SA;kilogramo;150000;No;\n;Gotero (insumo);;unidad;1000;No;\nT1;Tintura de Reishi;;;;;10500\n',
  recetas: [{ codigo: 'T1', nombre: 'Tintura de Reishi', rinde: 20, instrucciones: '', ingredientes: [
    { codigo: '', nombre: 'Reishi kg (insumo)', cantidad: 0.18 }, { codigo: '', nombre: 'Gotero (insumo)', cantidad: 20 }] }],
  notas: [{ cliente: 'Dietética Nueva', texto: 'Responsable: Ale' }],
});

before(async () => {
  A = await comercio(`sum-a-${sufijo}`);
  B = await comercio(`sum-b-${sufijo}`);
  // El comercio ya opera: un producto que se revendía (código T1), productos con código numérico y una clienta que debe 1000.
  await importarLista(A, 'productos', 'Código;Nombre;Costo;Mayorista\nT1;Tintura de Reishi;10500;23500\n41;Harina;100;\n', { actualizar: false, simular: false });
  await importarLista(A, 'clientes', 'Nombre;Saldo\nAna;1000\n', { actualizar: false, simular: false });
  await importarLista(B, 'productos', 'Código;Nombre;Costo\nT1;Tintura de Reishi;10500\n', { actualizar: false, simular: false });
});
after(async () => { await cerrarPool(); });

test('un código que no existe frena todo antes de guardar', async () => {
  const d = carpeta();
  d.productos += 'X9;Producto mal copiado;;;;;1\n';
  await assert.rejects(sumarCarpeta(A, d), /X9/);
  assert.equal((await q(A, "SELECT 1 FROM proveedores WHERE nombre = 'Hongos SA'")).length, 0);
  assert.equal((await q(A, "SELECT 1 FROM clientes WHERE nombre = 'Dietética Nueva'")).length, 0);
});

test('la simulación no guarda nada', async () => {
  const r = await sumarCarpeta(A, carpeta(), true);
  assert.equal(r.clientes?.creados, 2);
  assert.equal((await q(A, "SELECT 1 FROM clientes WHERE nombre = 'Dietética Nueva'")).length, 0);
  assert.equal(await saldo(A, 'Ana'), '1000.00');
});

test('suma insumos con código automático, costo, precio, receta, saldos y notas', async () => {
  const r = await sumarCarpeta(A, carpeta());
  assert.deepEqual(r.codigosAsignados.map((x) => x.codigo), ['42', '43']);
  const reishi = (await producto(A, 'Reishi kg (insumo)'))!;
  assert.equal(reishi.codigo, '42');
  assert.equal(reishi.costo, '150000.00');
  const tintura = (await producto(A, 'Tintura de Reishi'))!;
  assert.equal(tintura.costo, '10500.00', 'sin costo en el archivo, el costo no cambia');
  assert.equal(await precioMayorista(A, 'T1'), '10500.00');
  const rec = (await obtenerReceta(A, tintura.id))!;
  assert.equal(rec.ingredientes.length, 2);
  assert.equal(rec.costoReceta, '2350.00'); // (0,18 × 150000 + 20 × 1000) ÷ 20
  // Saldos: la clienta nueva arranca con su saldo; a la que ya debía se le SUMA lo del otro gestor.
  assert.equal(await saldo(A, 'Dietética Nueva'), '9000.00');
  assert.equal(await saldo(A, 'Ana'), '1500.00');
  assert.equal(await saldo(A, 'Sin deuda'), '0.00');
  const movAna = await q<{ tipo: string; concepto: string }>(A, "SELECT m.tipo, m.concepto FROM cuenta_corriente_movimientos m JOIN clientes c ON c.id = m.cliente_id WHERE c.nombre = 'Ana' ORDER BY m.creado_en");
  assert.deepEqual(movAna.at(-1), { tipo: 'ajuste', concepto: conceptoSaldoTraido('Gestor viejo') });
  assert.equal(r.notas, 1);
  // El otro comercio no se toca.
  assert.equal((await producto(B, 'Reishi kg (insumo)')), undefined);
  assert.equal((await q(B, "SELECT 1 FROM clientes WHERE nombre = 'Dietética Nueva'")).length, 0);
});

test('se puede correr de nuevo sin duplicar nada', async () => {
  const r = await sumarCarpeta(A, carpeta());
  assert.equal(r.codigosAsignados.length, 0);
  assert.equal(r.productos?.creados, 0);
  assert.equal(r.clientes?.creados, 0);
  assert.equal(r.saldosSumados.length, 0);
  assert.deepEqual(r.saldosYaSumados.sort(), ['Ana', 'Dietética Nueva']);
  assert.equal(r.recetas?.ajustados, 0);
  assert.equal(r.notas, 0);
  assert.equal(await saldo(A, 'Ana'), '1500.00');
  assert.equal((await q(A, "SELECT 1 FROM productos WHERE nombre = 'Reishi kg (insumo)'")).length, 1);
});
