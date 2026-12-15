// IVA como costo (D-074): activación con ajuste único de costos (precios intactos), compras A/B con IVA en el costo,
// rentabilidad sin descontar IVA, una sola activación, permisos y aislamiento entre comercios.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearComercio, ErrorDeUsuario, type SesionActiva } from '../lib/auth.ts';
import { abrirCaja, guardarCaja } from '../lib/cajas.ts';
import { guardarProducto, listasDePrecios, obtenerProducto } from '../lib/catalogo.ts';
import { cerrarCompra } from '../lib/compras.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { estadisticasDe, hoyArgentina, periodoDe } from '../lib/estadisticas.ts';
import { activarIvaEnCosto, desactivarIvaEnCosto, estadoIvaEnCosto, ivaEnCosto } from '../lib/ivaEnCosto.ts';
import { ErrorDePermiso } from '../lib/permisos.ts';
import { guardarProveedor } from '../lib/personas.ts';
import { registrarStock } from '../lib/stock.ts';
import { buscarClientesParaVenta, cerrarVenta, guardarMedioDePago } from '../lib/ventas.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let B: SesionActiva;
let lista = '', caja = '', prov = '', medio = '', consumidor = '';
let conB = '', conA = '', conRemito = '', sinCompras = '', exento = '';

async function sesionDe(slug: string, email: string): Promise<SesionActiva> {
  const tenantId = await crearComercio({ slug, nombre: slug, email, nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: slug, nombre: 'Admin', email, rol: 'administrador', permisos: [] };
}
const producto = (nombre: string, costo: string, precio: string, iva = 21) =>
  guardarProducto(A, null, { codigo: '', nombre, rubroId: null, tipo: '', unidad: 'unidad', costo, iva, vendible: true, comprable: true, integrable: false, publicadoWeb: false, urlWeb: '', precios: { [lista]: precio }, stockMinimo: '', stockIdeal: '' });
const comprar = (productoId: string, comprobante: string, costo: string, modoCostos = 'costo') =>
  cerrarCompra(A, { clave: randomUUID(), proveedorId: prov, categoria: 'Mercadería', comprobante, nroComprobante: '', fecha: '', descuentoTotalPct: 0, modoCostos, nota: '',
    renglones: [{ productoId, descripcion: '', cantidad: '1', costo, descuentoPct: 0, iva: 21 }], pago: { tipo: 'caja', cajaId: caja } });
const costoDe = async (id: string) => (await obtenerProducto(A, id))!.costo;
const precioDe = async (id: string) => (await obtenerProducto(A, id))!.precios[lista];

before(async () => {
  A = await sesionDe(`iva-a-${sufijo}`, 'a@ejemplo.test');
  B = await sesionDe(`iva-b-${sufijo}`, 'b@ejemplo.test');
  lista = (await listasDePrecios(A))[0]!.id;
  caja = await guardarCaja(A, null, { nombre: 'Efectivo', tipo: 'efectivo', impuestoTransaccion: 0 });
  await abrirCaja(A, caja, { contado: '1000000' });
  medio = await guardarMedioDePago(A, null, { nombre: 'Efectivo', comisionPct: 0, ivaComision: 21, cajaIds: [caja] });
  consumidor = (await buscarClientesParaVenta(A, 'consumidor'))[0]!.id;
  prov = await guardarProveedor(A, null, { nombre: 'Droguería', contacto: '', categoria: '', telefono: '', email: '', domicilio: '', localidad: '', cuit: '', condicionIva: null });
  conA = await producto('Aceite', '100', '181.50');
  conRemito = await producto('Jabón', '200', '363');
  sinCompras = await producto('Vela', '50', '90');
  conB = await producto('Miel', '121', '200');
  exento = await producto('Libro', '300', '450', 0);
  await comprar(conA, 'factura_a', '100');
  await comprar(conRemito, 'remito', '200');
  await comprar(conB, 'factura_b', '121');
});
after(async () => {
  await cerrarPool();
});

test('arranca apagado: el comercio sigue sumando IVA al precio', async () => {
  assert.equal(await ivaEnCosto(A), false);
  const e = await estadoIvaEnCosto(A);
  assert.equal(e.activo, false);
  // Propone los productos con la última compra en factura A (la B ya trae el IVA en el costo); deja afuera los de IVA 0
  const porId = new Map(e.candidatos.map((c) => [c.id, c]));
  assert.equal(porId.get(conA)?.propuesto, true);
  assert.equal(porId.get(conA)?.costoConIva, '121.00');
  assert.equal(porId.get(conRemito)?.propuesto, false);
  assert.equal(porId.get(conB)?.propuesto, false);
  assert.equal(porId.get(conB)?.costo, '121.00');
  assert.equal(porId.get(sinCompras)?.propuesto, false);
  assert.equal(porId.has(exento), false);
});

test('solo con permiso de ajustes y sin ver otro comercio', async () => {
  const atencion: SesionActiva = { ...A, rol: 'atencion', permisos: [] };
  await assert.rejects(estadoIvaEnCosto(atencion), ErrorDePermiso);
  await assert.rejects(activarIvaEnCosto(atencion, { productoIds: [] }), ErrorDePermiso);
  await assert.rejects(activarIvaEnCosto(B, { productoIds: [conA] }), ErrorDeUsuario);   // el producto de A no existe para B
  assert.equal(await ivaEnCosto(B), false);
  assert.equal(await costoDe(conA), '100.00');
});

test('al activar: suma el IVA al costo de los elegidos, una sola vez, sin tocar los precios', async () => {
  const r = await activarIvaEnCosto(A, { productoIds: [conA, sinCompras] });
  assert.equal(r.ajustados, 2);
  assert.equal(await ivaEnCosto(A), true);
  assert.equal(await costoDe(conA), '121.00');
  assert.equal(await costoDe(sinCompras), '60.50');
  assert.equal(await costoDe(conRemito), '200.00');
  assert.equal(await precioDe(conA), '181.50');
  assert.equal(await precioDe(sinCompras), '90.00');
  // No se puede activar de nuevo (sumaría el IVA dos veces)
  await assert.rejects(activarIvaEnCosto(A, { productoIds: [conA] }), ErrorDeUsuario);
  assert.equal(await costoDe(conA), '121.00');
  // El cambio queda en el historial del producto como modificación masiva
  const h = await conTenant(A.tenantId, (c) => c.query<{ origen: string; antes: string; despues: string }>(
    "SELECT origen, antes, despues FROM producto_cambios WHERE producto_id = $1 AND campo = 'costo' ORDER BY fecha DESC LIMIT 1", [conA]));
  assert.deepEqual(h.rows[0], { origen: 'masiva', antes: '100.00', despues: '121.00' });
});

test('compra con factura A: el costo del producto lleva el IVA; con factura B o remito queda el costo final cargado', async () => {
  await comprar(conA, 'factura_a', '200');
  assert.equal(await costoDe(conA), '242.00');
  await comprar(conA, 'factura_b', '121');                    // la B se carga con el IVA incluido: no se divide ni se suma (D-081)
  assert.equal(await costoDe(conA), '121.00');
  await comprar(conRemito, 'remito', '250');
  assert.equal(await costoDe(conRemito), '250.00');
  // «costo y precio» mantiene la utilidad con el costo con IVA: precio × 242 / 121
  await comprar(conA, 'factura_a', '200', 'costo_y_precio');
  assert.equal(await costoDe(conA), '242.00');
  assert.equal(await precioDe(conA), '363.00');
});

test('rentabilidad: precio cobrado menos el costo, sin descontar IVA', async () => {
  const id = await producto('Té', '121', '200');
  await registrarStock(A, id, { tipo: 'saldo_inicial', cantidad: '10', concepto: '' });
  const hoy = hoyArgentina();
  const antes = (await estadisticasDe(A, periodoDe(undefined, hoy, hoy))).rentabilidad;
  await cerrarVenta(A, { clave: randomUUID(), clienteId: consumidor, comprobante: 'remito', nroComprobante: '', listaId: lista, fecha: '', descuentoTotalPct: 0, nota: '',
    renglones: [{ productoId: id, descripcion: '', cantidad: '2', precio: '200', descuentoPct: 0, iva: 21 }], cobro: { tipo: 'caja', medioPagoId: medio, cajaId: caja } });
  const despues = (await estadisticasDe(A, periodoDe(undefined, hoy, hoy))).rentabilidad;
  assert.equal(despues - antes, 15800);   // 2 × (200 − 121) = $ 158
});

test('desactivar vuelve a sumar el IVA al precio y no revierte costos', async () => {
  await desactivarIvaEnCosto(A);
  assert.equal(await ivaEnCosto(A), false);
  assert.equal(await costoDe(conA), '242.00');
  await assert.rejects(desactivarIvaEnCosto(A), ErrorDeUsuario);
});
