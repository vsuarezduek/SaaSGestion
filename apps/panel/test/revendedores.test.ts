// Revendedores (D-047): la comisión se acredita en la cuenta corriente del revendedor, atada a la venta, según las reglas
// con que se vendió (sin/con IVA; al vender o a medida que se cobra). Notas de crédito, recibos y anulaciones la ajustan
// con movimientos nuevos (libro de solo agregar). Se paga con orden de pago.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearComercio, ErrorDeUsuario, type SesionActiva } from '../lib/auth.ts';
import { abrirCaja, guardarCaja } from '../lib/cajas.ts';
import { guardarProducto, listasDePrecios } from '../lib/catalogo.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { estadisticasDe, hoyArgentina } from '../lib/estadisticas.ts';
import { registrarOrdenPago } from '../lib/ordenesPago.ts';
import { guardarCategoria, guardarCliente, guardarProveedor, movimientosDe, obtenerProveedor, revertirMovimiento } from '../lib/personas.ts';
import { anularRecibo, registrarRecibo } from '../lib/recibos.ts';
import { guardarConfigRevendedores, obtenerConfigRevendedores, resumenRevendedor, revendedoresParaVenta } from '../lib/revendedores.ts';
import { anularVenta, cerrarVenta, datosParaEditar, datosParaNotaCredito, emitirNotaCredito, guardarMedioDePago, obtenerVenta } from '../lib/ventas.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let B: SesionActiva;
let lista = '';
let efectivo = '';
let medio = '';
let cliente = '';     // con cuenta corriente
let rev = '';         // revendedor 10 %
let comun = '';       // proveedor que no es revendedor
let jabon = '';       // $1.210 con IVA 21 % → $1.000 sin IVA

async function sesionDe(slug: string, email: string): Promise<SesionActiva> {
  const tenantId = await crearComercio({ slug, nombre: slug, email, nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: slug, nombre: 'Admin', email, rol: 'administrador', permisos: [] };
}
const datosProv = (nombre: string, extra: object = {}) => ({ nombre, contacto: '', categoria: '', telefono: '', email: '', domicilio: '', localidad: '', cuit: '', condicionIva: null, ...extra });
const vender = (over: Record<string, unknown> = {}) =>
  cerrarVenta(A, {
    clave: randomUUID(), clienteId: cliente, comprobante: 'remito', nroComprobante: '', listaId: lista, fecha: '', descuentoTotalPct: 0, nota: '',
    renglones: [{ productoId: jabon, descripcion: '', cantidad: '2', precio: '1210', descuentoPct: 0, iva: 21 }],
    cobro: { tipo: 'caja', medioPagoId: medio, cajaId: efectivo }, revendedor: { id: rev, pct: 10 }, ...over,
  });
const recibo = (ventaId: string, importe: string) =>
  registrarRecibo(A, { clave: randomUUID(), clienteId: cliente, ventaId, importe, medioPagoId: medio, cajaId: efectivo, fecha: '', nota: '' });
const acreditada = async (ventaId: string) => Number((await obtenerVenta(A, ventaId))?.revendedor?.acreditada);
const saldoRev = async () => Number((await obtenerProveedor(A, rev))?.saldo);

before(async () => {
  A = await sesionDe(`rev-a-${sufijo}`, 'a@ejemplo.test');
  B = await sesionDe(`rev-b-${sufijo}`, 'b@ejemplo.test');
  lista = (await listasDePrecios(A))[0]!.id;
  efectivo = await guardarCaja(A, null, { nombre: 'Efectivo', tipo: 'efectivo', impuestoTransaccion: 0 });
  await abrirCaja(A, efectivo, { contado: '0' });
  medio = await guardarMedioDePago(A, null, { nombre: 'Efectivo', comisionPct: 0, ivaComision: 21, cajaIds: [efectivo] });
  const cat = await guardarCategoria(A, null, { nombre: 'Con cuenta', listaId: null, cuentaCorriente: true, descuento: 0, ventaACosto: false });
  cliente = await guardarCliente(A, null, { nombre: 'Cliente', telefono: '', email: '', domicilio: '', localidad: '', cuit: '', condicionIva: 'consumidor_final', categoriaId: cat, permiteRevendedor: true });
  rev = await guardarProveedor(A, null, datosProv('Revendedora', { esRevendedor: true, comisionRevendedorPct: 10 }));
  comun = await guardarProveedor(A, null, datosProv('Distribuidora'));
  jabon = await guardarProducto(A, null, { codigo: '', nombre: 'Jabón', rubroId: null, tipo: '', unidad: 'unidad', costo: '500', iva: 21, vendible: true, comprable: true, integrable: false, publicadoWeb: false, urlWeb: '', precios: { [lista]: '1210' }, stockMinimo: '', stockIdeal: '' });
});
after(async () => {
  await cerrarPool();
});

test('el proveedor guarda si es revendedor y su %; editarlo sin esos datos los conserva', async () => {
  const p = await obtenerProveedor(A, rev);
  assert.equal(p?.esRevendedor, true);
  assert.equal(p?.comisionRevendedorPct, 10);
  await guardarProveedor(A, rev, datosProv('Revendedora', { telefono: '1234' }));   // alta rápida / formulario viejo
  assert.equal((await obtenerProveedor(A, rev))?.comisionRevendedorPct, 10);
  const { lista: l, config } = await revendedoresParaVenta(A);
  assert.deepEqual(l.map((x) => x.id), [rev]);                 // la Distribuidora no aparece
  assert.deepEqual(config, { base: 'sin_iva', acredita: 'cobro' }); // por defecto
  await assert.rejects(guardarProveedor(A, comun, datosProv('Distribuidora', { esRevendedor: true, comisionRevendedorPct: 120 })), ErrorDeUsuario);
});

test('venta cobrada en caja: la comisión sobre el total sin IVA se acredita al cerrar', async () => {
  const antes = await saldoRev();
  const v = await vender();                                     // 2 × 1.210 = 2.420 → 2.000 sin IVA → 10 % = 200
  assert.equal(await acreditada(v.id), 200);
  assert.equal((await saldoRev()) - antes, 200);                // le debemos 200
  const m = (await movimientosDe(A, { proveedor: rev }))[0]!;
  assert.equal(m.tipo, 'comision_revendedor');
  assert.equal(m.ventaId, v.id);
  const det = await obtenerVenta(A, v.id);
  assert.equal(det?.revendedor?.nombre, 'Revendedora');
  assert.equal(det?.revendedor?.pct, '10.00');
});

test('el % se puede cambiar en la venta y solo se elige un proveedor revendedor activo', async () => {
  const v = await vender({ revendedor: { id: rev, pct: 5.5 } }); // 2.000 × 5,5 % = 110
  assert.equal(await acreditada(v.id), 110);
  await assert.rejects(vender({ revendedor: { id: comun, pct: 10 } }), /no está marcado como revendedor/);
  await assert.rejects(cerrarVenta(B, { clave: randomUUID(), clienteId: cliente, comprobante: 'remito', nroComprobante: '', listaId: null, fecha: '', descuentoTotalPct: 0, nota: '',
    renglones: [{ productoId: null, descripcion: 'x', cantidad: '1', precio: '1', descuentoPct: 0, iva: 21 }], cobro: { tipo: 'cuenta_corriente' }, revendedor: { id: rev, pct: 10 } }));
});

test('venta en cuenta corriente con «a medida que se cobra»: se acredita con cada recibo imputado y se revierte al anularlo', async () => {
  const v = await vender({ cobro: { tipo: 'cuenta_corriente' } });
  assert.equal(await acreditada(v.id), 0);                      // todavía no pagó nada
  const r1 = await recibo(v.id, '605');                          // un cuarto de 2.420
  assert.equal(await acreditada(v.id), 50);
  await anularRecibo(A, r1.id, 'Cargado de más');
  assert.equal(await acreditada(v.id), 0);
  await recibo(v.id, '2420');
  assert.equal(await acreditada(v.id), 200);
  await recibo(v.id, '100');                                     // pagar de más no suma comisión
  assert.equal(await acreditada(v.id), 200);
});

test('la configuración elige base con IVA y acreditar al vender, y cada venta conserva las reglas con que se vendió', async () => {
  const vieja = await vender({ cobro: { tipo: 'cuenta_corriente' } });
  await guardarConfigRevendedores(A, { base: 'con_iva', acredita: 'venta' });
  assert.deepEqual(await obtenerConfigRevendedores(A), { base: 'con_iva', acredita: 'venta' });
  const nueva = await vender({ cobro: { tipo: 'cuenta_corriente' } });
  assert.equal(await acreditada(nueva.id), 242);                // 10 % de 2.420, sin esperar el cobro
  await recibo(vieja.id, '1210');                                // la vieja sigue sin IVA y por cobro: la mitad de 200
  assert.equal(await acreditada(vieja.id), 100);
  await guardarConfigRevendedores(A, { base: 'sin_iva', acredita: 'cobro' });
  await assert.rejects(guardarConfigRevendedores(A, { base: 'otra', acredita: 'cobro' }), ErrorDeUsuario);
});

test('una nota de crédito descuenta la parte devuelta y anularla la devuelve', async () => {
  const v = await vender();
  const rg = (await datosParaNotaCredito(A, v.id))!.renglones[0]!;
  const nc = await emitirNotaCredito(A, { clave: randomUUID(), ventaOrigenId: v.id, fecha: '', nota: '', renglones: [{ renglonOrigenId: rg.id, cantidad: '1' }], cobro: { tipo: 'caja', medioPagoId: medio, cajaId: efectivo } });
  assert.equal(await acreditada(v.id), 100);
  await anularVenta(A, nc.id, 'Error de carga');
  assert.equal(await acreditada(v.id), 200);
});

test('anular la venta revierte la comisión con movimientos que referencian a los originales', async () => {
  const v = await vender();
  const antes = await saldoRev();
  await anularVenta(A, v.id, 'Se canceló');
  assert.equal((await saldoRev()) - antes, -200);
  const movs = (await movimientosDe(A, { proveedor: rev }, 200)).filter((m) => m.ventaId === v.id);
  assert.equal(movs.filter((m) => m.tipo === 'reversion').length, 1);
  assert.ok(movs.find((m) => m.tipo === 'comision_revendedor')?.revertido);
});

test('editar la venta la reemplaza: la vieja revierte su comisión y la nueva acredita la suya', async () => {
  const v = await vender();
  const e = await datosParaEditar(A, v.id);
  assert.equal(e?.datos.revendedorId, rev);
  assert.equal(e?.datos.revendedorPct, '10');
  const nueva = await vender({ reemplazaVentaId: v.id, revendedor: { id: rev, pct: 20 } });
  assert.equal(await acreditada(v.id), 0);
  assert.equal(await acreditada(nueva.id), 400);
});

test('la comisión no se revierte a mano y se paga con una orden de pago', async () => {
  const m = (await movimientosDe(A, { proveedor: rev })).find((x) => x.tipo === 'comision_revendedor')!;
  await assert.rejects(revertirMovimiento(A, { proveedor: rev }, m.id), /se anula desde ahí/);
  const saldo = await saldoRev();
  await registrarOrdenPago(A, { clave: randomUUID(), proveedorId: rev, compraId: null, importe: '150', cajaId: efectivo, fecha: '', nota: '' });
  assert.equal(await saldoRev(), saldo - 150);
  const r = await resumenRevendedor(A, rev);
  assert.equal(r?.pagado, '150.00');
  assert.equal(r?.saldo, (saldo - 150).toFixed(2));
  assert.ok(r!.ventas.length > 0);
  assert.equal(Number(r!.generada) - Number(r!.acreditada), Number(r!.pendiente));
});

test('estadísticas: comisiones por revendedor y rentabilidad sin las comisiones', async () => {
  const hoy = hoyArgentina();
  const e = await estadisticasDe(A, { nombre: 'Hoy', desde: hoy, hasta: hoy });
  const serie = e.series.find((x) => x.clave === 'revendedores');
  assert.equal(serie?.puntos[0]?.etiqueta, 'Revendedora');
  assert.equal(serie?.puntos[0]?.valor, e.comisionesRevendedores);
  assert.ok(e.comisionesRevendedores > 0);
});

test('revendedor solo en clientes con «Permite revendedor» (D-075); editar el cliente sin el dato lo conserva', async () => {
  const sinPermiso = await guardarCliente(A, null, { nombre: 'Sin revendedor', telefono: '', email: '', domicilio: '', localidad: '', cuit: '', condicionIva: 'consumidor_final', categoriaId: null });
  await assert.rejects(vender({ clienteId: sinPermiso }), (e: unknown) => e instanceof ErrorDeUsuario && /no permite revendedor/.test(e.message));
  // Sin revendedor, la venta a ese cliente sale normal
  await vender({ clienteId: sinPermiso, revendedor: null });
  await guardarCliente(A, sinPermiso, { nombre: 'Sin revendedor', telefono: '', email: '', domicilio: '', localidad: '', cuit: '', condicionIva: 'consumidor_final', categoriaId: null, permiteRevendedor: true });
  const v = await vender({ clienteId: sinPermiso });
  assert.ok(v.id);
  // Un alta o edición rápida sin el dato no lo pierde
  await guardarCliente(A, sinPermiso, { nombre: 'Sin revendedor', telefono: '1', email: '', domicilio: '', localidad: '', cuit: '', condicionIva: 'consumidor_final', categoriaId: null });
  const r = await conTenant(A.tenantId, (c) => c.query<{ permite_revendedor: boolean }>('SELECT permite_revendedor FROM clientes WHERE id = $1', [sinPermiso]));
  assert.equal(r.rows[0]!.permite_revendedor, true);
  // Si se destilda, una venta que ya tenía revendedor se puede editar conservándolo
  await guardarCliente(A, sinPermiso, { nombre: 'Sin revendedor', telefono: '', email: '', domicilio: '', localidad: '', cuit: '', condicionIva: 'consumidor_final', categoriaId: null, permiteRevendedor: false });
  const editada = await vender({ clienteId: sinPermiso, reemplazaVentaId: v.id });
  assert.ok(editada.id);
});
