// «Separar como recibo» (ítem 4b, D-052): la venta cobrada en caja pasa a cuenta corriente y su cobro queda como recibo
// imputado. La caja, el stock y el saldo del cliente no cambian; la original queda anulada y el recibo se puede mandar al cliente.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearComercio, type SesionActiva } from '../lib/auth.ts';
import { abrirCaja, guardarCaja } from '../lib/cajas.ts';
import { guardarProducto, listasDePrecios } from '../lib/catalogo.ts';
import { armarRecibo } from '../lib/correo.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { guardarCliente } from '../lib/personas.ts';
import { buscarClientesParaVenta, cerrarVenta, guardarMedioDePago, obtenerVenta, separarComoRecibo } from '../lib/ventas.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let efectivo = '';
let banco = '';
let medioEf = '';
let medioTarjeta = '';
let cliente = '';
let consumidor = '';
let torta = '';

before(async () => {
  const tenantId = await crearComercio({ slug: `sep-${sufijo}`, nombre: 'sep', email: 'a@ejemplo.test', nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  A = { usuarioId: u.rows[0]!.id, tenantId, comercio: 'sep', nombre: 'Admin', email: 'a@ejemplo.test', rol: 'administrador', permisos: [] };
  efectivo = await guardarCaja(A, null, { nombre: 'Efectivo', tipo: 'efectivo', impuestoTransaccion: 0 });
  banco = await guardarCaja(A, null, { nombre: 'Banco', tipo: 'digital', impuestoTransaccion: 0 });
  await abrirCaja(A, efectivo, { contado: '0' });
  await abrirCaja(A, banco, { contado: '0' });
  medioEf = await guardarMedioDePago(A, null, { nombre: 'Efectivo', comisionPct: 0, ivaComision: 21, cajaIds: [efectivo] });
  medioTarjeta = await guardarMedioDePago(A, null, { nombre: 'Tarjeta', comisionPct: 3, ivaComision: 21, cajaIds: [banco] });
  // Cliente sin categoría con cuenta corriente: el saldo vuelve a cero, así que igual se puede separar.
  cliente = await guardarCliente(A, null, { nombre: 'Ana', telefono: '', email: 'ana@ejemplo.test', domicilio: '', localidad: '', cuit: '', condicionIva: 'consumidor_final', categoriaId: null });
  consumidor = (await buscarClientesParaVenta(A, 'consumidor'))[0]!.id;
  const lista = (await listasDePrecios(A))[0]!.id;
  torta = await guardarProducto(A, null, { codigo: '', nombre: 'Torta', rubroId: null, tipo: '', unidad: 'unidad', costo: '100', iva: 21, vendible: true, comprable: true, integrable: false, publicadoWeb: false, urlWeb: '', precios: { [lista]: '1000' }, stockMinimo: '', stockIdeal: '' });
});
after(async () => {
  await cerrarPool();
});

const saldos = () => conTenant(A.tenantId, async (c) => {
  const q = async (sql: string, p: unknown[]) => (await c.query<{ n: string }>(sql, p)).rows[0]!.n;
  return {
    efectivo: await q('SELECT COALESCE(sum(importe), 0)::text AS n FROM caja_movimientos WHERE caja_id = $1', [efectivo]),
    banco: await q('SELECT COALESCE(sum(importe), 0)::text AS n FROM caja_movimientos WHERE caja_id = $1', [banco]),
    stock: await q('SELECT COALESCE(sum(cantidad), 0)::text AS n FROM stock_movimientos WHERE producto_id = $1', [torta]),
    cliente: await q('SELECT COALESCE(sum(importe), 0)::numeric(14,2)::text AS n FROM cuenta_corriente_movimientos WHERE cliente_id = $1', [cliente]),
  };
});

const venta = (clienteId: string, cobro: object) => cerrarVenta(A, {
  clave: randomUUID(), clienteId, comprobante: 'remito', nroComprobante: '', listaId: null, fecha: '', descuentoTotalPct: 0, nota: '',
  renglones: [{ productoId: torta, descripcion: '', cantidad: '2', precio: '1000', descuentoPct: 0, iva: 21 }], cobro });

test('separar una venta con 2 pagos deja caja, stock y saldo igual, con un recibo por pago', async () => {
  const v = await venta(cliente, { tipo: 'caja', medioPagoId: medioEf, cajaId: efectivo, segundo: { medioPagoId: medioTarjeta, cajaId: banco, importe: '500' } });
  const antes = await saldos();
  const r = await separarComoRecibo(A, v.id);
  assert.deepEqual(await saldos(), antes);
  assert.ok(r.numero > v.numero);
  assert.equal(r.recibos.length, 2);
  const original = await obtenerVenta(A, v.id);
  assert.equal(original?.estado, 'anulada');
  assert.match(original?.motivoAnulacion ?? '', new RegExp(`venta N° ${r.numero}`));
  const nueva = await obtenerVenta(A, r.ventaId);
  assert.equal(nueva?.estado, 'cerrada');
  assert.equal(nueva?.enCuentaCorriente, true);
  assert.equal(nueva?.total, '2000.00');
  assert.equal(nueva?.renglones.length, 1);
  assert.equal(nueva?.pendienteDeCobro, '0.00');
  assert.deepEqual(nueva?.recibos.map((x) => [x.importe, x.estado]).sort(), [['1500.00', 'cerrado'], ['500.00', 'cerrado']]);
  // La comisión del recibo es la misma que tenía el cobro original.
  const com = await conTenant(A.tenantId, (c) => c.query<{ n: string }>("SELECT sum(comision)::text AS n FROM recibos WHERE venta_id = $1", [r.ventaId]));
  assert.equal(com.rows[0]!.n, original?.comision);
});

test('el recibo separado se arma para mandarlo al cliente, sin la caja', async () => {
  const v = await venta(cliente, { tipo: 'caja', medioPagoId: medioEf, cajaId: efectivo });
  const r = await separarComoRecibo(A, v.id);
  const a = await armarRecibo(A, r.recibos[0]!.id);
  assert.equal(a.destinoSugerido, 'ana@ejemplo.test');
  assert.equal(a.asunto, `Recibo N° ${r.recibos[0]!.numero}`);
  assert.match(a.contenido.renglones[0]!.descripcion, new RegExp(`Pago de la venta N° ${r.numero} \\(Efectivo\\)`));
  assert.equal(a.contenido.totales.at(-1)!.etiqueta, 'Total recibido');
  assert.ok(!JSON.stringify(a.contenido).includes('Efectivo ·'));
});

test('no se separa: consumidor final, venta en cuenta corriente, ya separada o sin permiso', async () => {
  const cf = await venta(consumidor, { tipo: 'caja', medioPagoId: medioEf, cajaId: efectivo });
  await assert.rejects(separarComoRecibo(A, cf.id), /Consumidor Final/);
  const v = await venta(cliente, { tipo: 'caja', medioPagoId: medioEf, cajaId: efectivo });
  const r = await separarComoRecibo(A, v.id);
  await assert.rejects(separarComoRecibo(A, v.id), /cerradas/);
  await assert.rejects(separarComoRecibo(A, r.ventaId), /cuenta corriente/);
  await assert.rejects(separarComoRecibo({ ...A, rol: 'cocina', permisos: [] }, v.id));
});
