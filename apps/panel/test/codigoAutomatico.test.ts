// Código automático (ítem 12, D-058): un producto creado sin código toma el siguiente número libre; con código, se respeta.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { crearComercio, type SesionActiva } from '../lib/auth.ts';
import { guardarProducto, listasDePrecios, obtenerProducto } from '../lib/catalogo.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let B: SesionActiva;
let lista = '';
const datos = (nombre: string, codigo = '') => ({ codigo, nombre, rubroId: null, tipo: '', unidad: 'unidad', costo: '100', iva: 21, vendible: true, comprable: true, integrable: false, publicadoWeb: false, urlWeb: '', precios: { [lista]: '1000' }, stockMinimo: '', stockIdeal: '' });

async function sesionDe(slug: string): Promise<SesionActiva> {
  const tenantId = await crearComercio({ slug, nombre: slug, email: 'a@ejemplo.test', nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: slug, nombre: 'Admin', email: 'a@ejemplo.test', rol: 'administrador', permisos: [] };
}

before(async () => {
  A = await sesionDe(`cod-a-${sufijo}`);
  B = await sesionDe(`cod-b-${sufijo}`);
  lista = (await listasDePrecios(A))[0]!.id;
});
after(async () => {
  await cerrarPool();
});

test('sin código toma el siguiente número libre; con código se respeta', async () => {
  const codigo = async (id: string) => (await obtenerProducto(A, id))!.codigo;
  assert.equal(await codigo(await guardarProducto(A, null, datos('Primero'))), '1');
  assert.equal(await codigo(await guardarProducto(A, null, datos('Manual', '120'))), '120');
  assert.equal(await codigo(await guardarProducto(A, null, datos('Con letra', '120A'))), '120A');
  assert.equal(await codigo(await guardarProducto(A, null, datos('Siguiente'))), '121');
  // Cada comercio numera aparte.
  lista = (await listasDePrecios(B))[0]!.id;
  const deB = await guardarProducto(B, null, datos('De B'));
  assert.equal((await obtenerProducto(B, deB))!.codigo, '1');
});

test('al editar un producto sin código no se le asigna uno', async () => {
  lista = (await listasDePrecios(A))[0]!.id;
  const id = await guardarProducto(A, null, datos('Para editar'));
  await guardarProducto(A, id, datos('Para editar'));
  assert.equal((await obtenerProducto(A, id))!.codigo, null);
});
