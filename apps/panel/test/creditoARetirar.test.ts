// Crédito por mercadería a retirar (D-093): se cobra una vez en la caja y el total queda a favor del cliente; cuando retira,
// la venta en cuenta corriente baja el stock y consume ese saldo sin volver a pasar por la caja. Las estadísticas cuentan la venta una sola vez.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearComercio, ErrorDeUsuario, type SesionActiva } from '../lib/auth.ts';
import { abrirCaja, guardarCaja, obtenerCaja } from '../lib/cajas.ts';
import { guardarProducto, listasDePrecios, obtenerProducto } from '../lib/catalogo.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { resumenDeHoy } from '../lib/inicio.ts';
import { perfilDe } from '../lib/informes.ts';
import { creditoARetirar, guardarCategoria, guardarCliente, historialCliente, obtenerCliente } from '../lib/personas.ts';
import { registrarStock } from '../lib/stock.ts';
import {
  anularVenta, buscarClientesParaVenta, cerrarVenta, datosParaEditar, datosParaNotaCredito, emitirNotaCredito, guardarMedioDePago, obtenerVenta, separarComoRecibo,
} from '../lib/ventas.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let B: SesionActiva;
let lista = '';
let mp = '';            // caja «Mercado Pago»
let medioLink = '';     // link de pago, 5 % + IVA
let empresa = '';       // cliente sin cuenta corriente habilitada
let conCuenta = '';     // cliente con cuenta corriente
let consumidor = '';
let yerba = '';         // $ 3.000, 20 en stock

async function sesionDe(slug: string, email: string): Promise<SesionActiva> {
  const tenantId = await crearComercio({ slug, nombre: slug, email, nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: slug, nombre: 'Admin', email, rol: 'administrador', permisos: [] };
}
const almuerzo = (precio: string) => ({ productoId: null, descripcion: 'Almuerzo', cantidad: '1', precio, descuentoPct: 0, iva: 21 });
const credito = (clienteId: string, precio = '10000', over: Record<string, unknown> = {}) =>
  cerrarVenta(A, { clave: randomUUID(), clienteId, comprobante: 'factura_b', nroComprobante: '', listaId: lista, fecha: '', descuentoTotalPct: 0, nota: '',
    renglones: [almuerzo(precio)], cobro: { tipo: 'caja', medioPagoId: medioLink, cajaId: mp, aRetirar: true }, ...over });
const retiro = (clienteId: string, cantidad: string, over: Record<string, unknown> = {}) =>
  cerrarVenta(A, { clave: randomUUID(), clienteId, comprobante: 'remito', nroComprobante: '', listaId: lista, fecha: '', descuentoTotalPct: 0, nota: '',
    renglones: [{ productoId: yerba, descripcion: '', cantidad, precio: '2500', descuentoPct: 0, iva: 21 }], cobro: { tipo: 'cuenta_corriente' }, ...over });
const saldoCaja = async (id: string) => Number((await obtenerCaja(A, id))?.saldo);
const saldoCliente = async (id: string) => Number((await obtenerCliente(A, id))?.saldo);
const stockYerba = async () => Number((await obtenerProducto(A, yerba))?.stock);
const rechaza = (p: Promise<unknown>, texto: RegExp) => assert.rejects(p, (e: unknown) => e instanceof ErrorDeUsuario && texto.test(e.message));

before(async () => {
  A = await sesionDe(`cred-a-${sufijo}`, 'a@ejemplo.test');
  B = await sesionDe(`cred-b-${sufijo}`, 'b@ejemplo.test');
  lista = (await listasDePrecios(A))[0]!.id;
  mp = await guardarCaja(A, null, { nombre: 'Mercado Pago', tipo: 'digital', impuestoTransaccion: 0 });
  await abrirCaja(A, mp, { contado: '0' });
  medioLink = await guardarMedioDePago(A, null, { nombre: 'Link de pago', comisionPct: 5, ivaComision: 21, cajaIds: [mp] });
  const cat = await guardarCategoria(A, null, { nombre: 'Con cuenta', listaId: null, cuentaCorriente: true, descuento: 0, ventaACosto: false });
  const base = { telefono: '', email: '', domicilio: '', localidad: '', cuit: '', condicionIva: 'consumidor_final' };
  empresa = await guardarCliente(A, null, { ...base, nombre: 'Empresa almuerzos', categoriaId: null });
  conCuenta = await guardarCliente(A, null, { ...base, nombre: 'Cliente con cuenta', categoriaId: cat });
  consumidor = (await buscarClientesParaVenta(A, 'consumidor'))[0]!.id;
  yerba = await guardarProducto(A, null, { codigo: '', nombre: 'Yerba', rubroId: null, tipo: '', unidad: 'unidad', costo: '1000', iva: 21, vendible: true, comprable: true,
    integrable: false, publicadoWeb: false, urlWeb: '', precios: { [lista]: '2500' }, stockMinimo: '', stockIdeal: '' });
  await registrarStock(A, yerba, { tipo: 'saldo_inicial', cantidad: '20', concepto: '' });
});
after(async () => {
  await cerrarPool();
});

test('el crédito se cobra una vez en la caja y queda a favor del cliente; el retiro lo consume sin tocar la caja', async () => {
  const caja0 = await saldoCaja(mp);
  const ventas0 = (await resumenDeHoy(A)).ventas;
  const c = await credito(empresa, '10000');
  assert.equal(c.total, '10000.00');
  // Entra a la caja el total menos la comisión del link (5 % + 21 % de IVA = 605), una sola vez.
  assert.equal(await saldoCaja(mp) - caja0, 10000 - 605);
  assert.equal(await saldoCliente(empresa), -10000);
  assert.equal(await creditoARetirar(A, empresa), 1000000);
  const det = await obtenerVenta(A, c.id);
  assert.equal(det?.aRetirar, true);
  assert.equal(det?.enCuentaCorriente, false);
  // No cuenta como venta en las estadísticas: se cuenta la del retiro.
  assert.equal((await resumenDeHoy(A)).ventas, ventas0);

  // El cliente no tiene cuenta corriente habilitada, pero el retiro se deja en cuenta corriente porque lo cubre su saldo a favor.
  const caja1 = await saldoCaja(mp);
  const stock0 = await stockYerba();
  const r = await retiro(empresa, '4'); // 4 × 2.500 = 10.000
  assert.equal(r.total, '10000.00');
  assert.equal(await saldoCaja(mp), caja1, 'el retiro no pasa por la caja');
  assert.equal(await stockYerba(), stock0 - 4);
  assert.equal(await saldoCliente(empresa), 0, 'el saldo queda empatado');
  assert.equal(await creditoARetirar(A, empresa), 0);
  assert.equal((await resumenDeHoy(A)).ventas - ventas0, 1000000, 'las ventas del día suman 10.000 una sola vez');
  const perfil = await perfilDe(A, 'cliente', empresa);
  assert.equal(perfil?.total, 1000000);
  assert.equal(perfil?.operaciones, 1);

  // En el historial se ven el crédito y la venta del retiro, con el saldo de cada momento.
  const h = await historialCliente(A, empresa);
  const tipos = h.map((x) => x.tipo);
  assert.deepEqual(tipos.slice(0, 2), ['venta', 'credito_a_retirar']);
  assert.equal(h[0]!.saldo, '0.00');
  assert.equal(h[1]!.saldo, '-10000.00');
});

test('un retiro parcial deja el resto a favor; sin cuenta corriente no se puede pasar del crédito', async () => {
  await credito(empresa, '5000');
  await retiro(empresa, '1'); // 2.500
  assert.equal(await saldoCliente(empresa), -2500);
  assert.equal(await creditoARetirar(A, empresa), 250000);
  await rechaza(retiro(empresa, '2'), /saldo a favor \(\$ ?2\.500,00\) no alcanza/);
  await retiro(empresa, '1');
  assert.equal(await saldoCliente(empresa), 0);
  // Sin saldo a favor ni cuenta corriente, como siempre.
  await rechaza(retiro(empresa, '1'), /no tiene cuenta corriente habilitada/);
});

test('con cuenta corriente habilitada, lo que pasa del crédito queda a cobrar', async () => {
  await credito(conCuenta, '2500');
  await retiro(conCuenta, '2'); // 5.000
  assert.equal(await saldoCliente(conCuenta), 2500);
  assert.equal(await creditoARetirar(A, conCuenta), 0);
});

test('reglas del crédito: cliente identificado, ítems libres, sin revendedor y mayor a $ 0', async () => {
  await rechaza(credito(consumidor), /no Consumidor Final/);
  await rechaza(credito(empresa, '1000', { renglones: [{ productoId: yerba, descripcion: '', cantidad: '1', precio: '2500', descuentoPct: 0, iva: 21 }] }), /ítems libres/);
  await rechaza(credito(empresa, '0'), /mayor a \$ 0/);
  // Una venta común no se marca sola: el valor por defecto es false.
  const v = await cerrarVenta(A, { clave: randomUUID(), clienteId: empresa, comprobante: 'remito', nroComprobante: '', listaId: lista, fecha: '', descuentoTotalPct: 0, nota: '',
    renglones: [almuerzo('100')], cobro: { tipo: 'caja', medioPagoId: medioLink, cajaId: mp } });
  assert.equal((await obtenerVenta(A, v.id))?.aRetirar, false);
});

test('anular el crédito revierte la caja y el saldo a favor con movimientos inversos', async () => {
  const caja0 = await saldoCaja(mp);
  const saldo0 = await saldoCliente(empresa);
  const c = await credito(empresa, '3000');
  await anularVenta(A, c.id, 'Error de carga');
  assert.equal(await saldoCaja(mp), caja0);
  assert.equal(await saldoCliente(empresa), saldo0);
  const n = await conTenant(A.tenantId, (k) => k.query<{ n: string }>(
    `SELECT count(*) AS n FROM cuenta_corriente_movimientos WHERE venta_id = $1 AND (tipo = 'credito_a_retirar' OR tipo = 'reversion')`, [c.id]));
  assert.equal(n.rows[0]!.n, '2', 'el movimiento original queda y se agrega su inverso');
});

test('la nota de crédito de un crédito a retirar devuelve desde la caja y cancela el saldo a favor', async () => {
  const c = await credito(empresa, '4000');
  const datos = await datosParaNotaCredito(A, c.id);
  assert.equal(datos?.cuentaCorriente, false, 'no ofrece descontar de la cuenta corriente');
  const caja0 = await saldoCaja(mp);
  const saldo0 = await saldoCliente(empresa);
  const renglones = datos!.renglones.map((r) => ({ renglonOrigenId: r.id, cantidad: r.cantidad }));
  await rechaza(emitirNotaCredito(A, { clave: randomUUID(), ventaOrigenId: c.id, fecha: '', nota: '', renglones, cobro: { tipo: 'cuenta_corriente' } }), /desde una caja/);
  const nc = await emitirNotaCredito(A, { clave: randomUUID(), ventaOrigenId: c.id, fecha: '', nota: '', renglones, cobro: { tipo: 'caja', medioPagoId: medioLink, cajaId: mp } });
  assert.equal(await saldoCaja(mp), caja0 - 4000);
  assert.equal(await saldoCliente(empresa), saldo0 + 4000);
  assert.equal((await obtenerVenta(A, nc.id))?.aRetirar, true);
  // Anular la nota de crédito vuelve a dejar el crédito a favor.
  await anularVenta(A, nc.id, 'Error de carga');
  assert.equal(await saldoCliente(empresa), saldo0);
  assert.equal(await saldoCaja(mp), caja0);
});

test('no se separa como recibo; al editarlo conserva la marca; otro comercio no lo ve', async () => {
  const c = await credito(empresa, '1500');
  await rechaza(separarComoRecibo(A, c.id), /crédito por mercadería a retirar/);
  assert.equal((await datosParaEditar(A, c.id))?.datos.aRetirar, true);
  assert.equal(await obtenerVenta(B, c.id), null);
  assert.equal(await creditoARetirar(B, empresa), 0);
});

test('al editar el retiro, el saldo a favor que consumía la venta vieja vuelve a contar', async () => {
  const saldo0 = await saldoCliente(empresa); // −1.500 del crédito anterior
  const r = await retiro(empresa, '0.6'); // 1.500: consume todo
  assert.equal(await saldoCliente(empresa), saldo0 + 1500);
  // Editarla por el mismo importe tiene que poder hacerse aunque el saldo a favor «actual» ya sea 0.
  await retiro(empresa, '0.6', { reemplazaVentaId: r.id });
  assert.equal(await saldoCliente(empresa), saldo0 + 1500);
});
