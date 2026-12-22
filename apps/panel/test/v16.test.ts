// v1.6: IVA como costo para monotributistas (D-097), descripción del producto (D-098) y casilla «Compuesto» (D-099).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { crearComercio, type SesionActiva } from '../lib/auth.ts';
import { guardarProducto, listasDePrecios, obtenerProducto } from '../lib/catalogo.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { guardarEmpresa } from '../lib/empresa.ts';
import { importarLista } from '../lib/importar.ts';
import { desactivarIvaEnCosto, estadoIvaEnCosto, ivaEnCosto } from '../lib/ivaEnCosto.ts';
import { agregarIngrediente } from '../lib/recetas.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let R: SesionActiva;
let lista = '';

async function sesionDe(slug: string): Promise<SesionActiva> {
  const tenantId = await crearComercio({ slug, nombre: slug, email: 'a@ejemplo.test', nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: slug, nombre: 'Admin', email: 'a@ejemplo.test', rol: 'administrador', permisos: [] };
}
const empresa = (s: SesionActiva, condicionIva: string, cuit: string) =>
  guardarEmpresa(s, { nombre: s.comercio, razonSocial: '', cuit, condicionIva, domicilio: '', localidad: '', telefono: '', email: '', web: '', color: '#1c9764' });
const producto = (nombre: string, extra: Record<string, unknown> = {}) =>
  guardarProducto(A, null, { codigo: '', nombre, rubroId: null, tipo: '', unidad: 'unidad', costo: '100', iva: 21, vendible: true, comprable: true, integrable: false, publicadoWeb: false, urlWeb: '', precios: { [lista]: '150' }, stockMinimo: '', stockIdeal: '', ...extra });

before(async () => {
  A = await sesionDe(`v16a-${sufijo}`);
  R = await sesionDe(`v16r-${sufijo}`);
  lista = (await listasDePrecios(A))[0]!.id;
});
after(async () => {
  await cerrarPool();
});

test('un comercio monotributista tiene siempre el IVA en el costo; un responsable inscripto no', async () => {
  await empresa(A, 'Monotributo', '20111111112');
  await empresa(R, 'Responsable inscripto', '20111111112');
  assert.equal(await ivaEnCosto(A), true);
  assert.equal(await ivaEnCosto(R), false);
  const e = await estadoIvaEnCosto(A);
  assert.equal(e.porCondicion, true);
  assert.equal(e.activo, false);   // el ajuste único de costos sigue disponible
  assert.equal((await estadoIvaEnCosto(R)).porCondicion, false);
  await assert.rejects(desactivarIvaEnCosto(A), /monotributista/);
});

test('la descripción se guarda, se conserva si no viene y queda en el historial', async () => {
  const id = await producto('Etiqueta', { descripcion: 'Medidas: 5 x 8 cm\nDrive: https://drive.google.com/x' });
  assert.equal((await obtenerProducto(A, id))?.descripcion, 'Medidas: 5 x 8 cm\nDrive: https://drive.google.com/x');
  await guardarProducto(A, id, { codigo: '', nombre: 'Etiqueta', rubroId: null, tipo: '', unidad: 'unidad', costo: '100', iva: 21, vendible: true, comprable: true, integrable: false, publicadoWeb: false, urlWeb: '', precios: {}, stockMinimo: '', stockIdeal: '' });
  assert.equal((await obtenerProducto(A, id))?.descripcion, 'Medidas: 5 x 8 cm\nDrive: https://drive.google.com/x');
  await guardarProducto(A, id, { codigo: '', nombre: 'Etiqueta', rubroId: null, tipo: '', unidad: 'unidad', costo: '100', iva: 21, vendible: true, comprable: true, integrable: false, publicadoWeb: false, urlWeb: '', precios: {}, stockMinimo: '', stockIdeal: '', descripcion: '' });
  assert.equal((await obtenerProducto(A, id))?.descripcion, null);
  const h = await conTenant(A.tenantId, (c) => c.query<{ campo: string }>("SELECT campo FROM producto_cambios WHERE producto_id = $1 AND campo = 'descripcion'", [id]));
  assert.equal(h.rowCount, 2);   // al cargarla en el alta y al borrarla
  await assert.rejects(producto('Larga', { descripcion: 'x'.repeat(2001) }), /demasiado larga/);
});

test('compuesto: se tilda a mano y al agregar un ingrediente', async () => {
  const simple = await producto('Simple');
  assert.equal((await obtenerProducto(A, simple))?.compuesto, false);
  const conCasilla = await producto('Con casilla', { compuesto: true });
  assert.equal((await obtenerProducto(A, conCasilla))?.compuesto, true);
  const elaborado = await producto('Elaborado');
  await agregarIngrediente(A, elaborado, simple);
  assert.equal((await obtenerProducto(A, elaborado))?.compuesto, true);
});

test('el importador toma «Descripción del producto» con varias líneas; «Descripción» sola sigue siendo el nombre', async () => {
  const csv = '\ufeffNombre;Costo;Compuesto;Descripción del producto\r\nEtiqueta importada;10;No;"Medidas: 5 x 8\r\nPapel: ilustración\r\nhttps://drive.google.com/abc"\r\n';
  const r = await importarLista(A, 'productos', csv, { actualizar: false, simular: false });
  assert.equal(r.creados, 1);
  const p = await conTenant(A.tenantId, (c) => c.query<{ descripcion: string; compuesto: boolean }>("SELECT descripcion, compuesto FROM productos WHERE nombre = 'Etiqueta importada'"));
  assert.equal(p.rows[0]?.descripcion, 'Medidas: 5 x 8\nPapel: ilustración\nhttps://drive.google.com/abc');
  assert.equal(p.rows[0]?.compuesto, false);
  const r2 = await importarLista(A, 'productos', 'Descripción;Costo\nProducto por descripción;5\n', { actualizar: false, simular: false });
  assert.equal(r2.creados, 1);
});
