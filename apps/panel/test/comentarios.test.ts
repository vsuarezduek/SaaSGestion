// Comentarios en clientes y proveedores (ítem 9, D-055): agregar, editar y eliminar con fecha y usuario,
// el buscador los encuentra y quedan por comercio.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { crearComercio, type SesionActiva } from '../lib/auth.ts';
import { agregarComentario, editarComentario, eliminarComentario, listarComentarios } from '../lib/comentarios.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { guardarCliente, guardarProveedor, listarClientes, listarProveedores } from '../lib/personas.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let B: SesionActiva;
let cliente = '';
let prov = '';

async function sesionDe(slug: string): Promise<SesionActiva> {
  const tenantId = await crearComercio({ slug, nombre: slug, email: 'a@ejemplo.test', nombreAdmin: 'Ana Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: slug, nombre: 'Ana Admin', email: 'a@ejemplo.test', rol: 'administrador', permisos: [] };
}

before(async () => {
  A = await sesionDe(`com-a-${sufijo}`);
  B = await sesionDe(`com-b-${sufijo}`);
  cliente = await guardarCliente(A, null, { nombre: 'Beatriz', telefono: '', email: '', domicilio: '', localidad: '', cuit: '', condicionIva: 'consumidor_final', categoriaId: null });
  prov = await guardarProveedor(A, null, { nombre: 'Molino', contacto: '', categoria: '', telefono: '', email: '', domicilio: '', localidad: '', cuit: '', condicionIva: null });
});
after(async () => {
  await cerrarPool();
});

test('agregar, editar y eliminar un comentario de cliente', async () => {
  const id = await agregarComentario(A, 'cliente', cliente, '  Prefiere que la llamen a la tarde  ');
  let l = await listarComentarios(A, 'cliente', cliente);
  assert.equal(l.length, 1);
  assert.equal(l[0]!.texto, 'Prefiere que la llamen a la tarde');
  assert.equal(l[0]!.usuario, 'Ana Admin');
  assert.equal(l[0]!.editadoEn, null);
  await editarComentario(A, 'cliente', id, 'Prefiere WhatsApp, celíaca');
  l = await listarComentarios(A, 'cliente', cliente);
  assert.equal(l[0]!.texto, 'Prefiere WhatsApp, celíaca');
  assert.ok(l[0]!.editadoEn);
  assert.equal(l[0]!.editadoPor, 'Ana Admin');
  await eliminarComentario(A, 'cliente', id);
  assert.deepEqual(await listarComentarios(A, 'cliente', cliente), []);
  await assert.rejects(editarComentario(A, 'cliente', id, 'otra cosa'), /no existe/);
  // No se borra la fila: queda marcada.
  const fila = await conTenant(A.tenantId, (c) => c.query('SELECT eliminado_en FROM persona_comentarios WHERE id = $1', [id]));
  assert.ok(fila.rows[0]!.eliminado_en);
});

test('el buscador encuentra clientes y proveedores por comentario (sin tildes), pero no por los eliminados', async () => {
  await agregarComentario(A, 'cliente', cliente, 'Compra para su panadería sin TACC');
  const borrado = await agregarComentario(A, 'proveedor', prov, 'Entrega los martes');
  await agregarComentario(A, 'proveedor', prov, 'Harina orgánica');
  assert.deepEqual((await listarClientes(A, { q: 'panaderia' })).filas.map((f) => f.nombre), ['Beatriz']);
  assert.deepEqual((await listarProveedores(A, { q: 'organica' })).filas.map((f) => f.nombre), ['Molino']);
  await eliminarComentario(A, 'proveedor', borrado);
  assert.equal((await listarProveedores(A, { q: 'martes' })).total, 0);
});

test('validan el texto y no cruzan comercios', async () => {
  await assert.rejects(agregarComentario(A, 'cliente', cliente, '   '), /Escribí/);
  await assert.rejects(agregarComentario(A, 'cliente', cliente, 'x'.repeat(1001)), /demasiado largo/);
  await assert.rejects(agregarComentario(B, 'cliente', cliente, 'hola'), /no existe/);
  assert.deepEqual(await listarComentarios(B, 'cliente', cliente), []);
  const id = (await listarComentarios(A, 'proveedor', prov))[0]!.id;
  await assert.rejects(eliminarComentario(B, 'proveedor', id), /no existe/);
  // Un comentario de proveedor no se toca como si fuera de cliente.
  await assert.rejects(editarComentario(A, 'cliente', id, 'otra'), /no existe/);
});
