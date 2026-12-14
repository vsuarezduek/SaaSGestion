// Top 5 del cliente en la venta (D-079): por unidades, ventas cerradas (las anuladas no), las notas de crédito restan,
// solo productos que se siguen vendiendo, con el precio de la lista elegida; aislamiento entre comercios.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearComercio, type SesionActiva } from '../lib/auth.ts';
import { abrirCaja, guardarCaja } from '../lib/cajas.ts';
import { guardarProducto, listasDePrecios } from '../lib/catalogo.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { guardarCliente } from '../lib/personas.ts';
import { registrarStock } from '../lib/stock.ts';
import { anularVenta, cerrarVenta, emitirNotaCreditoLibre, guardarMedioDePago, productosFrecuentesDeCliente } from '../lib/ventas.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let B: SesionActiva;
let lista = '', otraLista = '', caja = '', medio = '', cliente = '';
const prod: string[] = [];

async function sesionDe(slug: string, email: string): Promise<SesionActiva> {
  const tenantId = await crearComercio({ slug, nombre: slug, email, nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: slug, nombre: 'Admin', email, rol: 'administrador', permisos: [] };
}
const renglon = (i: number, cantidad: string) => ({ productoId: prod[i]!, descripcion: '', cantidad, precio: '100', descuentoPct: 0, iva: 21 });
const vender = (renglones: ReturnType<typeof renglon>[]) =>
  cerrarVenta(A, { clave: randomUUID(), clienteId: cliente, comprobante: 'remito', nroComprobante: '', listaId: lista, fecha: '', descuentoTotalPct: 0, nota: '',
    renglones, cobro: { tipo: 'caja', medioPagoId: medio, cajaId: caja } });

before(async () => {
  A = await sesionDe(`frec-a-${sufijo}`, 'a@ejemplo.test');
  B = await sesionDe(`frec-b-${sufijo}`, 'b@ejemplo.test');
  const listas = await listasDePrecios(A);
  lista = listas[0]!.id; otraLista = listas[1]!.id;
  caja = await guardarCaja(A, null, { nombre: 'Efectivo', tipo: 'efectivo', impuestoTransaccion: 0 });
  await abrirCaja(A, caja, { contado: '0' });
  medio = await guardarMedioDePago(A, null, { nombre: 'Efectivo', comisionPct: 0, ivaComision: 21, cajaIds: [caja] });
  cliente = await guardarCliente(A, null, { nombre: 'Almacén', telefono: '', email: '', domicilio: '', localidad: '', cuit: '', condicionIva: 'consumidor_final', categoriaId: null });
  for (let i = 0; i < 7; i++) {
    const id = await guardarProducto(A, null, { codigo: '', nombre: `P${i}`, rubroId: null, tipo: '', unidad: 'unidad', costo: '50', iva: 21, vendible: true, comprable: true, integrable: false, publicadoWeb: false, urlWeb: '',
      precios: { [lista]: '100', [otraLista]: '80' }, stockMinimo: '', stockIdeal: '' });
    await registrarStock(A, id, { tipo: 'saldo_inicial', cantidad: '100', concepto: '' });
    prod.push(id);
  }
});
after(async () => {
  await cerrarPool();
});

test('los 5 que más lleva, por unidades, con el precio de la lista elegida', async () => {
  assert.deepEqual(await productosFrecuentesDeCliente(A, cliente, lista), []);
  await vender([renglon(0, '1'), renglon(1, '6'), renglon(2, '3'), renglon(3, '4'), renglon(4, '2'), renglon(5, '5')]);
  const top = await productosFrecuentesDeCliente(A, cliente, otraLista);
  assert.deepEqual(top.map((p) => p.nombre), ['P1', 'P5', 'P3', 'P2', 'P4']);
  assert.equal(top[0]!.unidades, '6.000');
  assert.equal(top[0]!.precio, '80.00');
});

test('las anuladas no cuentan y las notas de crédito restan', async () => {
  const v = await vender([renglon(6, '50')]);
  assert.equal((await productosFrecuentesDeCliente(A, cliente, lista))[0]!.nombre, 'P6');
  await anularVenta(A, v.id, 'error de carga');
  assert.ok(!(await productosFrecuentesDeCliente(A, cliente, lista)).some((p) => p.nombre === 'P6'));
  await emitirNotaCreditoLibre(A, { clave: randomUUID(), clienteId: cliente, fecha: '', nota: '', renglones: [{ ...renglon(1, '5') }], cobro: { tipo: 'caja', medioPagoId: medio, cajaId: caja } });
  const top = await productosFrecuentesDeCliente(A, cliente, lista);
  // P1 bajó de 6 a 1 unidad: queda empatado con P0 al final
  assert.deepEqual(top.slice(0, 4).map((p) => p.nombre), ['P5', 'P3', 'P2', 'P4']);
  assert.equal(top.length, 5);
  assert.equal(top[4]!.unidades, '1.000');
});

test('los productos que ya no se venden no se sugieren; otro comercio no ve nada', async () => {
  await conTenant(A.tenantId, (c) => c.query('UPDATE productos SET vendible = false WHERE id = $1', [prod[5]]));
  assert.ok(!(await productosFrecuentesDeCliente(A, cliente, lista)).some((p) => p.nombre === 'P5'));
  assert.deepEqual(await productosFrecuentesDeCliente(B, cliente, null), []);
  assert.deepEqual(await productosFrecuentesDeCliente(A, 'no-es-uuid', lista), []);
});
