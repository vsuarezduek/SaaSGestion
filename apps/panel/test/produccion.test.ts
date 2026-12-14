// Lista de producción del Inicio (D-077): solo productos con receta; bajo el mínimo, lo comprometido en pedidos y lo agregado
// a mano; orden con ▲▼; elaborar descuenta lo agregado a mano; permisos y aislamiento entre comercios.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearComercio, ErrorDeUsuario, type SesionActiva } from '../lib/auth.ts';
import { guardarProducto, listasDePrecios } from '../lib/catalogo.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { agregarAProduccion, elaboradosParaProducir, listaDeProduccion, moverProduccion, quitarManualDeProduccion } from '../lib/produccion.ts';
import { agregarIngrediente, registrarElaboracion } from '../lib/recetas.ts';
import { registrarStock } from '../lib/stock.ts';
import { buscarClientesParaVenta } from '../lib/ventas.ts';
import { guardarAbierta } from '../lib/ventasAbiertas.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let B: SesionActiva;
let lista = '', consumidor = '';
let insumo = '', tintura = '', crema = '', jabon = '', reventa = '';

async function sesionDe(slug: string, email: string): Promise<SesionActiva> {
  const tenantId = await crearComercio({ slug, nombre: slug, email, nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: slug, nombre: 'Admin', email, rol: 'administrador', permisos: [] };
}
const producto = async (nombre: string, stock: string, minimo = '', ideal = '', receta = true) => {
  const id = await guardarProducto(A, null, { codigo: '', nombre, rubroId: null, tipo: '', unidad: 'unidad', costo: '10', iva: 21, vendible: true, comprable: true, integrable: !receta, publicadoWeb: false, urlWeb: '',
    precios: { [lista]: '100' }, stockMinimo: minimo, stockIdeal: ideal });
  if (Number(stock)) await registrarStock(A, id, { tipo: 'saldo_inicial', cantidad: stock, concepto: '' });
  if (receta) await agregarIngrediente(A, id, insumo);
  return id;
};
const nombres = async (S: SesionActiva = A) => (await listaDeProduccion(S)).map((f) => f.nombre);

before(async () => {
  A = await sesionDe(`prod-a-${sufijo}`, 'a@ejemplo.test');
  B = await sesionDe(`prod-b-${sufijo}`, 'b@ejemplo.test');
  lista = (await listasDePrecios(A))[0]!.id;
  consumidor = (await buscarClientesParaVenta(A, 'consumidor'))[0]!.id;
  insumo = await guardarProducto(A, null, { codigo: '', nombre: 'Alcohol', rubroId: null, tipo: '', unidad: 'litro', costo: '5', iva: 21, vendible: false, comprable: true, integrable: true, publicadoWeb: false, urlWeb: '', precios: {}, stockMinimo: '', stockIdeal: '' });
  await registrarStock(A, insumo, { tipo: 'saldo_inicial', cantidad: '1000', concepto: '' });
  tintura = await producto('Tintura', '2', '5', '12');       // bajo el mínimo: producir 10
  crema = await producto('Crema', '20', '5', '10');          // bien de stock
  jabon = await producto('Jabón', '3');                      // sin mínimo
  reventa = await producto('Reventa', '0', '5', '10', false); // sin receta: nunca aparece
});
after(async () => {
  await cerrarPool();
});

test('se arma sola: solo productos con receta bajo el mínimo, hasta el ideal', async () => {
  const l = await listaDeProduccion(A);
  assert.deepEqual(l.map((f) => f.nombre), ['Tintura']);
  assert.equal(l[0]!.cantidad, '10.000');
  assert.deepEqual((await elaboradosParaProducir(A)).map((p) => p.nombre).sort(), ['Crema', 'Jabón', 'Tintura']);
  assert.ok(!(await nombres()).includes('Reventa'));
});

test('lo comprometido en pedidos pendientes que no alcanza con el stock', async () => {
  await guardarAbierta(A, null, 0, {
    clienteId: consumidor, comprobante: 'remito', nroComprobante: '', listaId: lista, fecha: '', modoDesc: 'pct', descTotal: '0', totalFinal: '', cobroTipo: 'caja',
    medioId: '', cajaId: '', nota: '', total: '500', pedido: true, entrega: '',
    renglones: [{ productoId: jabon, descripcion: 'Jabón', cantidad: '5', precio: '100', descuentoPct: '0', iva: 21, stock: '3' }],
  });
  const j = (await listaDeProduccion(A)).find((f) => f.nombre === 'Jabón')!;
  assert.equal(j.cantidad, '2.000');                         // hay 3, piden 5
  assert.equal(j.pedidos, '5.000');
});

test('agregar a mano, reordenar con ▲▼ y quitar', async () => {
  await agregarAProduccion(A, crema, '4');
  await agregarAProduccion(A, crema, '1,5');                // se suma
  let l = await listaDeProduccion(A);
  assert.equal(l.find((f) => f.nombre === 'Crema')!.cantidad, '5.500');
  assert.deepEqual(l.map((f) => f.nombre), ['Crema', 'Jabón', 'Tintura']);   // sin orden guardado: por nombre
  await moverProduccion(A, crema, 'abajo');
  await moverProduccion(A, tintura, 'arriba');
  assert.deepEqual(await nombres(), ['Jabón', 'Tintura', 'Crema']);
  await moverProduccion(A, jabon, 'arriba');                 // el primero no sube más
  assert.deepEqual(await nombres(), ['Jabón', 'Tintura', 'Crema']);
  await quitarManualDeProduccion(A, crema);
  assert.ok(!(await nombres()).includes('Crema'));
  await assert.rejects(quitarManualDeProduccion(A, crema), ErrorDeUsuario);
  await assert.rejects(agregarAProduccion(A, reventa, '1'), ErrorDeUsuario);   // sin receta
  await assert.rejects(agregarAProduccion(A, tintura, '0'), ErrorDeUsuario);
});

test('elaborar descuenta lo agregado a mano y lo que pedía el stock', async () => {
  await agregarAProduccion(A, crema, '3');
  await registrarElaboracion(A, { clave: randomUUID(), productoId: crema, cantidad: '2', fecha: '', nota: '' });
  assert.equal((await listaDeProduccion(A)).find((f) => f.nombre === 'Crema')!.manual, '1.000');
  await registrarElaboracion(A, { clave: randomUUID(), productoId: crema, cantidad: '5', fecha: '', nota: '' });
  assert.ok(!(await nombres()).includes('Crema'));
  await registrarElaboracion(A, { clave: randomUUID(), productoId: tintura, cantidad: '10', fecha: '', nota: '' });
  assert.ok(!(await nombres()).includes('Tintura'));
});

test('otro comercio no ve ni toca la lista; todos los roles la ven', async () => {
  assert.deepEqual(await listaDeProduccion(B), []);
  await assert.rejects(agregarAProduccion(B, jabon, '1'), ErrorDeUsuario);
  await assert.rejects(moverProduccion(B, jabon, 'abajo'), ErrorDeUsuario);
  const cocina: SesionActiva = { ...A, rol: 'cocina', permisos: [] };
  assert.ok((await nombres(cocina)).includes('Jabón'));
});
