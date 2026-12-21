// Historial completo del cliente (D-092): además de la cuenta corriente, muestra las ventas y notas de crédito cobradas
// o devueltas en caja, cada una con el saldo de la cuenta corriente en ese momento.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearComercio, type SesionActiva } from '../lib/auth.ts';
import { abrirCaja, guardarCaja } from '../lib/cajas.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { guardarCategoria, guardarCliente, historialCliente } from '../lib/personas.ts';
import { registrarRecibo } from '../lib/recibos.ts';
import { anularVenta, cerrarVenta, guardarMedioDePago } from '../lib/ventas.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let B: SesionActiva;
let efectivo = '';
let medio = '';
let cliente = '';

const sesion = async (slug: string): Promise<SesionActiva> => {
  const tenantId = await crearComercio({ slug, nombre: slug, email: 'a@ejemplo.test', nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: slug, nombre: 'Admin', email: 'a@ejemplo.test', rol: 'administrador', permisos: [] };
};
const venta = (precio: string, cobro: 'caja' | 'cc') => cerrarVenta(A, {
  clave: randomUUID(), clienteId: cliente, comprobante: 'remito', nroComprobante: '', listaId: null, fecha: '', descuentoTotalPct: 0, nota: '',
  renglones: [{ productoId: null, descripcion: 'x', cantidad: '1', precio, descuentoPct: 0, iva: 21 }],
  cobro: cobro === 'cc' ? { tipo: 'cuenta_corriente' } : { tipo: 'caja', medioPagoId: medio, cajaId: efectivo },
});

before(async () => {
  A = await sesion(`hc-${sufijo}`);
  B = await sesion(`hcb-${sufijo}`);
  efectivo = await guardarCaja(A, null, { nombre: 'Efectivo', tipo: 'efectivo', impuestoTransaccion: 0 });
  await abrirCaja(A, efectivo, { contado: '0' });
  medio = await guardarMedioDePago(A, null, { nombre: 'Efectivo', comisionPct: 0, ivaComision: 21, cajaIds: [efectivo] });
  const cat = await guardarCategoria(A, null, { nombre: 'CC', listaId: null, cuentaCorriente: true, descuento: 0, ventaACosto: false });
  cliente = await guardarCliente(A, null, { nombre: 'Cliente', telefono: '', email: '', domicilio: '', localidad: '', cuit: '', condicionIva: 'consumidor_final', categoriaId: cat });
});
after(async () => {
  await cerrarPool();
});

test('el historial muestra las ventas cobradas en caja con el saldo de ese momento', async () => {
  const v1 = await venta('1000', 'cc');
  const v2 = await venta('300', 'caja');
  await registrarRecibo(A, { clave: randomUUID(), clienteId: cliente, ventaId: v1.id, importe: '400', medioPagoId: medio, cajaId: efectivo, fecha: '', nota: '' });
  const v3 = await venta('50', 'caja');
  await anularVenta(A, v3.id, 'Error de carga');

  const h = await historialCliente(A, cliente);
  // Lo más nuevo primero. La venta en caja no mueve el saldo: muestra el que había (1000 antes del recibo, 600 después).
  assert.deepEqual(h.map((f) => [f.tipo, f.importe, f.saldo, f.revertido]), [
    ['venta_caja', '50.00', '600.00', true],
    ['recibo', '-400.00', '600.00', false],
    ['venta_caja', '300.00', '1000.00', false],
    ['venta', '1000.00', '1000.00', false],
  ]);
  const enCaja = h.find((f) => f.ventaId === v2.id)!;
  assert.equal(enCaja.cobro, 'Efectivo');
  assert.equal(enCaja.ventaNumero, v2.numero);
  assert.equal(h.find((f) => f.tipo === 'venta')?.ventaNumero, v1.numero);
  // La cuenta corriente sigue igual: solo los movimientos suman al saldo.
  assert.equal(h[0]!.saldo, '600.00');
});

test('otro comercio no ve el historial del cliente', async () => {
  assert.deepEqual(await historialCliente(B, cliente), []);
});
