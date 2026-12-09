// Historial completo del producto (ítem 8, D-054): alta, cambios de precio, costo y datos con usuario y origen,
// compras que cambian el costo, ajustes de stock y ventas. El registro es append-only y queda por comercio.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearComercio, type SesionActiva } from '../lib/auth.ts';
import { abrirCaja, guardarCaja } from '../lib/cajas.ts';
import { guardarProducto, listasDePrecios } from '../lib/catalogo.ts';
import { cerrarCompra } from '../lib/compras.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { historialCompleto } from '../lib/historialProducto.ts';
import { guardarProveedor } from '../lib/personas.ts';
import { registrarStock } from '../lib/stock.ts';
import { buscarClientesParaVenta, cerrarVenta, guardarMedioDePago } from '../lib/ventas.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let B: SesionActiva;
let lista = '';
let te = '';
const datos = (extra: object = {}) => ({ codigo: '', nombre: 'Té verde', rubroId: null, tipo: '', unidad: 'unidad', costo: '100', iva: 21, vendible: true, comprable: true, integrable: false, publicadoWeb: false, urlWeb: '', precios: { [lista]: '1000' }, stockMinimo: '', stockIdeal: '', ...extra });

async function sesionDe(slug: string): Promise<SesionActiva> {
  const tenantId = await crearComercio({ slug, nombre: slug, email: 'a@ejemplo.test', nombreAdmin: 'Ana Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: slug, nombre: 'Ana Admin', email: 'a@ejemplo.test', rol: 'administrador', permisos: [] };
}

before(async () => {
  A = await sesionDe(`hp-a-${sufijo}`);
  B = await sesionDe(`hp-b-${sufijo}`);
  lista = (await listasDePrecios(A))[0]!.id;
  te = await guardarProducto(A, null, datos());
});
after(async () => {
  await cerrarPool();
});

test('el alta y la edición manual quedan con usuario y origen', async () => {
  await guardarProducto(A, te, datos({ nombre: 'Té verde x 50 g', costo: '120', precios: { [lista]: '1500' } }));
  const h = await historialCompleto(A, te);
  const de = (t: string) => h.filter((x) => x.titulo.startsWith(t));
  assert.equal(de('Alta del producto').length, 1);
  const precio = de('Precio').find((x) => x.detalle.includes('→'))!;
  assert.equal(precio.clase, 'precio');
  assert.match(precio.detalle, /1\.000,00 → .*1\.500,00/);
  assert.equal(precio.origen, 'Edición manual');
  assert.equal(precio.usuario, 'Ana Admin');
  assert.match(de('Nombre')[0]!.detalle, /Té verde → Té verde x 50 g/);
  assert.equal(de('Costo')[0]!.clase, 'precio');
  // Guardar sin cambios no agrega nada.
  const antes = h.length;
  await guardarProducto(A, te, datos({ nombre: 'Té verde x 50 g', costo: '120', precios: { [lista]: '1500' } }));
  assert.equal((await historialCompleto(A, te)).length, antes);
});

test('una compra que actualiza el costo figura como compra y como cambio de costo con origen «Compra»', async () => {
  const prov = await guardarProveedor(A, null, { nombre: 'Yerbatera', contacto: '', categoria: '', telefono: '', email: '', domicilio: '', localidad: '', cuit: '', condicionIva: null });
  await cerrarCompra(A, { clave: randomUUID(), proveedorId: prov, categoria: 'Mercadería', comprobante: 'remito', nroComprobante: '', fecha: '', descuentoTotalPct: 0, modoCostos: 'costo_y_precio', nota: '',
    renglones: [{ productoId: te, descripcion: '', cantidad: '10', costo: '150', descuentoPct: 0, iva: 21 }], pago: { tipo: 'cuenta_corriente' } });
  const h = await historialCompleto(A, te);
  assert.ok(h.some((x) => x.clase === 'compra' && x.enlace?.startsWith('/compras/')));
  const costo = h.find((x) => x.titulo === 'Costo' && x.origen === 'Compra');
  assert.ok(costo, 'falta el cambio de costo por compra');
  assert.ok(h.some((x) => x.clase === 'precio' && x.titulo.startsWith('Precio') && x.origen === 'Compra'));
  // El movimiento de stock de la compra no se repite como «Stock».
  assert.ok(!h.some((x) => x.clase === 'stock' && x.titulo === 'Compra'));
});

test('ajustes de stock y ventas aparecen; otro comercio no ve nada y el registro no se edita', async () => {
  await registrarStock(A, te, { tipo: 'ajuste', cantidad: '-2', concepto: 'Rotura' });
  const caja = await guardarCaja(A, null, { nombre: 'Efectivo', tipo: 'efectivo', impuestoTransaccion: 0 });
  await abrirCaja(A, caja, { contado: '0' });
  const medio = await guardarMedioDePago(A, null, { nombre: 'Efectivo', comisionPct: 0, ivaComision: 21, cajaIds: [caja] });
  const cf = (await buscarClientesParaVenta(A, 'consumidor'))[0]!.id;
  await cerrarVenta(A, { clave: randomUUID(), clienteId: cf, comprobante: 'remito', nroComprobante: '', listaId: lista, fecha: '', descuentoTotalPct: 0, nota: '',
    renglones: [{ productoId: te, descripcion: '', cantidad: '1', precio: '1500', descuentoPct: 0, iva: 21 }], cobro: { tipo: 'caja', medioPagoId: medio, cajaId: caja } });
  const h = await historialCompleto(A, te);
  assert.match(h.find((x) => x.clase === 'stock')!.detalle, /-2.*Rotura/);
  assert.equal(h[0]!.clase, 'venta');
  assert.deepEqual(await historialCompleto(B, te), []);
  await assert.rejects(conTenant(A.tenantId, (c) => c.query("UPDATE producto_cambios SET despues = 'x' WHERE producto_id = $1", [te])));
});
