// Estadísticas: períodos, totales sobre ventas cerradas (las anuladas no cuentan), rankings, permiso y aislamiento entre comercios.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearComercio, ErrorDeUsuario, type SesionActiva } from '../lib/auth.ts';
import { abrirCaja, guardarCaja, movimientoManual, revertirMovimientoCaja } from '../lib/cajas.ts';
import { guardarProducto, listasDePrecios } from '../lib/catalogo.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { estadisticasDe, hoyArgentina, periodoAnterior, periodoDe, variacion } from '../lib/estadisticas.ts';
import { abcDeProductos, clientesNuevosYRecurrentes, clientesQueDejaron, productosSinMovimiento } from '../lib/estadisticasTemas.ts';
import { guardarCliente } from '../lib/personas.ts';
import { ErrorDePermiso } from '../lib/permisos.ts';
import { registrarStock } from '../lib/stock.ts';
import { anularVenta, buscarClientesParaVenta, cerrarVenta, guardarMedioDePago } from '../lib/ventas.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let B: SesionActiva;
let lista = '', caja = '', medio = '', cafe = '', consumidor = '';

async function sesionDe(slug: string, email: string): Promise<SesionActiva> {
  const tenantId = await crearComercio({ slug, nombre: slug, email, nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: slug, nombre: 'Admin', email, rol: 'administrador', permisos: [] };
}
const vender = (cantidad: string) =>
  cerrarVenta(A, { clave: randomUUID(), clienteId: consumidor, comprobante: 'remito', nroComprobante: '', listaId: lista, fecha: '', descuentoTotalPct: 0, nota: '',
    renglones: [{ productoId: cafe, descripcion: '', cantidad, precio: '1000', descuentoPct: 0, iva: 21 }], cobro: { tipo: 'caja', medioPagoId: medio, cajaId: caja } });

before(async () => {
  A = await sesionDe(`est-a-${sufijo}`, 'a@ejemplo.test');
  B = await sesionDe(`est-b-${sufijo}`, 'b@ejemplo.test');
  lista = (await listasDePrecios(A))[0]!.id;
  consumidor = (await buscarClientesParaVenta(A, 'consumidor'))[0]!.id;
  caja = await guardarCaja(A, null, { nombre: 'Efectivo', tipo: 'efectivo', impuestoTransaccion: 0 });
  await abrirCaja(A, caja, { contado: '0' });
  medio = await guardarMedioDePago(A, null, { nombre: 'Efectivo', comisionPct: 0, ivaComision: 21, cajaIds: [caja] });
  cafe = await guardarProducto(A, null, { codigo: '', nombre: 'Café', rubroId: null, tipo: 'Bebidas', unidad: 'unidad', costo: '100', iva: 21, vendible: true, comprable: true, integrable: false, publicadoWeb: false, urlWeb: '', precios: { [lista]: '1000' }, stockMinimo: '', stockIdeal: '' });
  await registrarStock(A, cafe, { tipo: 'saldo_inicial', cantidad: '50', concepto: '' });
});
after(async () => {
  await cerrarPool();
});

test('períodos rápidos y fechas elegidas', () => {
  assert.deepEqual(periodoDe('hoy', undefined, undefined, '2026-11-02'), { desde: '2026-11-02', hasta: '2026-11-02', nombre: 'Hoy' });
  assert.equal(periodoDe('7d', undefined, undefined, '2026-11-02').desde, '2026-10-27');
  assert.equal(periodoDe(undefined, undefined, undefined, '2026-11-02').desde, '2026-11-01');
  const ant = periodoDe('mes_anterior', undefined, undefined, '2026-01-15');
  assert.equal(ant.desde, '2025-12-01');
  assert.equal(ant.hasta, '2025-12-31');
  assert.throws(() => periodoDe(undefined, '2026-02-10', '2026-02-01'), ErrorDeUsuario);
  assert.throws(() => periodoDe(undefined, 'mañana', '2026-02-01'), ErrorDeUsuario);
});

test('totales del período: las ventas anuladas no cuentan', async () => {
  await vender('2');
  const b = await vender('1');
  const hoy = hoyArgentina();
  const per = periodoDe(undefined, hoy, hoy);
  let e = await estadisticasDe(A, per);
  assert.equal(e.operaciones, 2);
  assert.equal(e.ventas, 300000);
  assert.equal(e.ticketPromedio, 150000);
  assert.ok(e.rentabilidad > 0);
  await anularVenta(A, b.id, 'Error de carga');
  e = await estadisticasDe(A, per);
  assert.equal(e.operaciones, 1);
  assert.equal(e.ventas, 200000);
  const top = e.series.find((s) => s.clave === 'productos')!;
  assert.equal(top.puntos[0]?.etiqueta, 'Café');
  assert.equal(e.series.find((s) => s.clave === 'tiempo')!.puntos.at(-1)?.valor, 200000);
  assert.equal(e.series.find((s) => s.clave === 'cajas')!.puntos[0]?.etiqueta, 'Efectivo');
});

test('un período sin ventas da ceros y otro comercio no ve nada', async () => {
  const vacio = await estadisticasDe(A, periodoDe(undefined, '2020-01-01', '2020-01-31'));
  assert.equal(vacio.ventas, 0);
  assert.equal(vacio.operaciones, 0);
  assert.equal(vacio.ticketPromedio, 0);
  const hoy = hoyArgentina();
  const deB = await estadisticasDe(B, periodoDe(undefined, hoy, hoy));
  assert.equal(deB.ventas, 0);
  assert.equal(deB.operaciones, 0);
});

test('exige el permiso de informes y limita el largo del período', async () => {
  await assert.rejects(estadisticasDe({ ...A, rol: 'cocina', permisos: [] }, periodoDe('hoy', undefined, undefined)), ErrorDePermiso);
  await assert.rejects(estadisticasDe(A, periodoDe(undefined, '2000-01-01', '2026-01-01')), ErrorDeUsuario);
});

test('ingresos, egresos y ganancia suman los movimientos manuales no anulados, y las barras llevan a su detalle', async () => {
  const hoy = hoyArgentina();
  const per = periodoDe(undefined, hoy, hoy);
  const linea = async () => {
    const r = (await estadisticasDe(A, per)).series.find((s) => s.clave === 'resultado')!;
    return Object.fromEntries(r.lineas!.map((l) => [l.nombre, l.puntos.at(-1)!.valor]));
  };
  const antes = await linea();
  assert.equal(antes['Ganancia'], antes['Ingresos']! - antes['Egresos']!);
  await movimientoManual(A, caja, { tipo: 'egreso', importe: '300', concepto: 'Luz', fecha: '' });
  await movimientoManual(A, caja, { tipo: 'ingreso', importe: '50', concepto: 'Aporte', fecha: '' });
  const anulado = await movimientoManual(A, caja, { tipo: 'egreso', importe: '999', concepto: 'Error', fecha: '' });
  await revertirMovimientoCaja(A, caja, anulado);
  const despues = await linea();
  assert.equal(despues['Egresos']! - antes['Egresos']!, 30000);
  assert.equal(despues['Ingresos']! - antes['Ingresos']!, 5000);
  assert.equal(despues['Ganancia'], despues['Ingresos']! - despues['Egresos']!);

  const e = await estadisticasDe(A, per);
  const medio = e.series.find((s) => s.clave === 'medio')!.puntos[0]!;
  assert.match(medio.enlace!, /^\/estadisticas\/comprobantes\?tipo=ventas&grupo=medio&valor=Efectivo&desde=/);
  assert.equal(e.series.find((s) => s.clave === 'cajas')!.puntos[0]!.enlace, `/cajas/${caja}`);
  assert.equal(e.series.find((s) => s.clave === 'tiempo')!.puntos[0]!.enlace, `/ventas?inf=rango&inf_desde=${hoy}&inf_hasta=${hoy}`);
});

// ───────── Estadísticas por tema (D-090) ─────────
const masDias = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

test('período anterior de igual largo y variación contra él', () => {
  assert.deepEqual(periodoAnterior({ desde: '2026-12-01', hasta: '2026-12-15', nombre: 'x' }), { desde: '2026-11-16', hasta: '2026-11-30', nombre: 'Período anterior' });
  assert.deepEqual(periodoAnterior({ desde: '2026-03-01', hasta: '2026-03-01', nombre: 'x' }), { desde: '2026-02-28', hasta: '2026-02-28', nombre: 'Período anterior' });
  assert.equal(variacion(1100, 1000), 10);
  assert.equal(variacion(900, 1000), -10);
  assert.equal(variacion(5, 0), null);
});

test('cada gráfico tiene su tema y los indicadores traen el período anterior', async () => {
  const hoy = hoyArgentina();
  const e = await estadisticasDe(A, periodoDe(undefined, hoy, hoy));
  assert.ok(e.series.every((x) => ['resumen', 'ventas', 'productos', 'clientes', 'compras', 'caja'].includes(x.tema)));
  assert.equal(e.series.find((x) => x.clave === 'productos')?.tema, 'productos');
  assert.equal(e.series.find((x) => x.clave === 'comprobante')?.tema, 'ventas');
  assert.equal(e.anterior.periodo.hasta, masDias(hoy, -1));
  assert.equal(typeof e.anterior.ventas, 'number');
});

test('ABC, productos sin movimiento y clientes que dejaron de comprar, sin ver otro comercio', async () => {
  const hoy = hoyArgentina();
  const per = periodoDe(undefined, hoy, hoy);
  const abc = await abcDeProductos(A, per);
  assert.equal(abc.filas[0]?.nombre, 'Café');
  assert.equal(abc.filas[0]?.clase, 'A');
  assert.equal((await abcDeProductos(B, per)).filas.length, 0);
  // Un producto con stock que nunca se vendió está sin movimiento; el café se vendió hoy, no.
  const te = await guardarProducto(A, null, { codigo: '', nombre: 'Té parado', rubroId: null, tipo: '', unidad: 'unidad', costo: '50', iva: 21, vendible: true, comprable: true, integrable: false, publicadoWeb: false, urlWeb: '', precios: { [lista]: '200' }, stockMinimo: '', stockIdeal: '' });
  await registrarStock(A, te, { tipo: 'saldo_inicial', cantidad: '4', concepto: '' });
  const sm = await productosSinMovimiento(A, 60);
  assert.equal(sm.find((x) => x.id === te)?.valorCosto, 20000);
  assert.equal(sm.some((x) => x.id === cafe), false);
  // Dentro de 90 días, el café ya lleva más de 60 sin venderse.
  assert.equal((await productosSinMovimiento(A, 60, masDias(hoy, 90))).some((x) => x.id === cafe), true);
  // Un cliente con 2 compras hoy: nuevo en el período; dentro de 90 días, «dejó de comprar».
  const juana = await guardarCliente(A, null, { nombre: 'Juana', telefono: '', email: '', domicilio: '', localidad: '', cuit: '', condicionIva: 'consumidor_final', categoriaId: null });
  for (let i = 0; i < 2; i++) {
    await cerrarVenta(A, { clave: randomUUID(), clienteId: juana, comprobante: 'remito', nroComprobante: '', listaId: lista, fecha: '', descuentoTotalPct: 0, nota: '',
      renglones: [{ productoId: cafe, descripcion: '', cantidad: '1', precio: '1000', descuentoPct: 0, iva: 21 }], cobro: { tipo: 'caja', medioPagoId: medio, cajaId: caja } });
  }
  const nr = await clientesNuevosYRecurrentes(A, per);
  assert.equal(nr.nuevos, 1);
  assert.equal(nr.ventasNuevos, 200000);
  assert.equal((await clientesQueDejaron(A, 60)).some((x) => x.id === juana), false);
  const dejo = (await clientesQueDejaron(A, 60, masDias(hoy, 90))).find((x) => x.id === juana);
  assert.equal(dejo?.compras, 2);
  assert.equal((await clientesQueDejaron(B, 60, masDias(hoy, 90))).length, 0);
  await assert.rejects(abcDeProductos({ ...A, rol: 'cocina', permisos: [] }, per), ErrorDePermiso);
});
