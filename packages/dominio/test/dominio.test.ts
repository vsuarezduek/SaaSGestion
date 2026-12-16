import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aCentavos, deCentavos, normalizarImporte, formatearPesos,
  precioDesdeUtilidad, utilidadDesdePrecio, precioMantenerUtilidad, ivaIncluido, esAlicuotaValida,
  plegar, terminosDeBusqueda, escaparLike, calcularCompra, impuestoDeTransaccion, ajustarCosto, costoIngredientes, insumoDeElaboracion, costoFijoPorUnidad,
} from '../src/index.ts';

test('importes: de texto a centavos y de vuelta, sin decimales de coma flotante', () => {
  assert.equal(aCentavos('1234.5'), 123450);
  assert.equal(aCentavos('0.07'), 7);
  assert.equal(aCentavos('-10'), -1000);
  assert.equal(deCentavos(123450), '1234.50');
  assert.equal(deCentavos(-7), '-0.07');
  assert.equal(aCentavos('0.1') + aCentavos('0.2'), aCentavos('0.3')); // lo que con float falla
  assert.throws(() => aCentavos('1,5'));
  assert.throws(() => aCentavos('1.234'));
  assert.throws(() => deCentavos(1.5));
});

test('importes escritos por personas se normalizan', () => {
  assert.equal(normalizarImporte('1.234,50'), '1234.50');
  assert.equal(normalizarImporte('1234,5'), '1234.50');
  assert.equal(normalizarImporte('$ 1.234'), '1234.00');
  assert.equal(normalizarImporte('1.234.567'), '1234567.00');
  assert.equal(normalizarImporte('abc'), null);
  assert.equal(normalizarImporte(''), null);
  assert.equal(normalizarImporte('1,234'), null); // 3 decimales: no se adivina
});

test('formato en pesos argentinos', () => {
  assert.equal(formatearPesos(123450), '$ 1.234,50');
  assert.equal(formatearPesos(5), '$ 0,05');
  assert.equal(formatearPesos(-100000), '-$ 1.000,00');
  assert.equal(formatearPesos(123456789), '$ 1.234.567,89');
});

test('precio desde costo, utilidad e IVA', () => {
  assert.equal(precioDesdeUtilidad(10000, 40, 21), 16940); // 100 × 1,40 × 1,21
  assert.equal(precioDesdeUtilidad(10000, 0, 21), 12100);
  assert.equal(precioDesdeUtilidad(10000, 40, 0), 14000);
  assert.equal(precioDesdeUtilidad(0, 40, 21), 0);
  assert.equal(precioDesdeUtilidad(10000, 40.5, 10.5), 15525); // 100 × 1,405 × 1,105 = 155,2525 → 155,25
});

test('redondeo mitad hacia arriba al centavo', () => {
  // 1 centavo de costo, 50% de utilidad, sin IVA → 1,5 → 2
  assert.equal(precioDesdeUtilidad(1, 50, 0), 2);
  // 3 centavos × 1,5 = 4,5 → 5
  assert.equal(precioDesdeUtilidad(3, 50, 0), 5);
  // 1 centavo × 1,49 = 1,49 → 1
  assert.equal(precioDesdeUtilidad(1, 49, 0), 1);
});

test('utilidad desde precio es la inversa de precio desde utilidad', () => {
  for (const iva of [0, 10.5, 21, 27]) {
    for (const costo of [100, 1999, 12345, 987654]) {
      for (const u of [0, 10, 25.5, 40, 100]) {
        const precio = precioDesdeUtilidad(costo, u, iva);
        const u2 = utilidadDesdePrecio(costo, precio, iva)!;
        // el redondeo al centavo puede mover la utilidad una pizca; nunca más de lo que mueve 1 centavo
        const tolerancia = (100 / costo) * 100 * 1.0 / (1 + iva / 100) + 0.01;
        assert.ok(Math.abs(u2 - u) <= tolerancia, `costo ${costo} u ${u} iva ${iva}: ${u2}`);
      }
    }
  }
  assert.equal(utilidadDesdePrecio(10000, 16940, 21), 40);
  assert.equal(utilidadDesdePrecio(0, 100, 21), null);
});

test('mantener utilidad cuando cambia el costo', () => {
  assert.equal(precioMantenerUtilidad(16940, 10000, 12000), 20328);
  assert.equal(precioMantenerUtilidad(16940, 0, 12000), 16940); // sin costo previo no hay proporción
  assert.equal(precioMantenerUtilidad(100, 3, 4), 133); // 133,33 → 133
});

test('IVA incluido en un precio final', () => {
  assert.equal(ivaIncluido(12100, 21), 2100);
  assert.equal(ivaIncluido(11050, 10.5), 1050);
  assert.equal(ivaIncluido(5000, 0), 0);
  assert.equal(ivaIncluido(1000, 21), 174); // 173,55 → 174
});

test('alícuotas de IVA permitidas', () => {
  assert.ok(esAlicuotaValida(21));
  assert.ok(esAlicuotaValida(10.5));
  assert.ok(!esAlicuotaValida(5));
  assert.throws(() => precioDesdeUtilidad(100, 10, 5));
  assert.throws(() => precioDesdeUtilidad(-1, 10, 21));
});

test('búsqueda: sin tildes, sin mayúsculas, singular/plural y cualquier orden', () => {
  assert.equal(plegar('  PÁN  de   Molde Ñandú '), 'pan de molde nandu');
  assert.deepEqual(terminosDeBusqueda('Almendras  PELADAS'), ['almendra', 'pelada']);
  assert.deepEqual(terminosDeBusqueda('frutos secos'), ['fruto', 'seco']);
  assert.deepEqual(terminosDeBusqueda('panes'), ['pan']);
  assert.deepEqual(terminosDeBusqueda('té'), ['te']);
  assert.deepEqual(terminosDeBusqueda('   '), []);
  assert.equal(terminosDeBusqueda('a b c d e f g h i j k').length, 8);
  assert.equal(escaparLike('50%_off\\'), '50\\%\\_off\\\\');
});

test('cantidades: hasta 3 decimales, coma decimal y formato sin ceros de más', async () => {
  const { normalizarCantidad, formatearCantidad, estadoStock } = await import('../src/index.ts');
  assert.equal(normalizarCantidad('12'), '12.000');
  assert.equal(normalizarCantidad('1,5'), '1.500');
  assert.equal(normalizarCantidad('1.5'), '1.500');
  assert.equal(normalizarCantidad('1.234,567'), '1234.567');
  assert.equal(normalizarCantidad('-3'), '-3.000');
  assert.equal(normalizarCantidad('1,2345'), null);
  assert.equal(normalizarCantidad('abc'), null);
  assert.equal(normalizarCantidad(''), null);
  assert.equal(formatearCantidad('12.500'), '12,5');
  assert.equal(formatearCantidad('-3.000'), '-3');
  assert.equal(formatearCantidad('1234.000'), '1.234');
  assert.equal(estadoStock('-1.000', '0.000'), 'negativo');
  assert.equal(estadoStock('2.000', '5.000'), 'bajo_minimo');
  assert.equal(estadoStock('0.000', '0.000'), 'normal');
  assert.equal(estadoStock('5.000', '5.000'), 'normal');
});

test('venta: descuentos por renglón y total, IVA incluido y redondeo al centavo', async () => {
  const { calcularVenta, comisionDeCobro } = await import('../src/index.ts');
  // 2 × $1.000 con 10 % → 1800; segundo renglón 1 × $500 sin descuento; descuento total 5 %
  const v = calcularVenta([
    { cantidad: '2', precio: 100000, descuentoPct: 10, iva: 21 },
    { cantidad: '1', precio: 50000, descuentoPct: 0, iva: 10.5 },
  ], 5);
  assert.deepEqual(v.renglones.map((r) => r.bruto), [200000, 50000]);
  assert.deepEqual(v.renglones.map((r) => r.subtotal), [180000, 50000]);
  assert.deepEqual(v.renglones.map((r) => r.total), [171000, 47500]);
  assert.equal(v.subtotal, 230000);
  assert.equal(v.total, 218500);
  assert.equal(v.descuentoTotal, 11500);
  assert.equal(v.renglones[0]!.iva, 29678); // 1710 × 21 ÷ 121 = 296,78
  assert.equal(v.ivaIncluido, v.renglones[0]!.iva + v.renglones[1]!.iva);
  // cantidades decimales: 1,5 kg × $333,33 = 499,995 → 500,00 (mitad hacia arriba)
  assert.equal(calcularVenta([{ cantidad: '1.500', precio: 33333, descuentoPct: 0, iva: 21 }], 0).total, 50000);
  // 0,333 × $10 = 3,33
  assert.equal(calcularVenta([{ cantidad: '0.333', precio: 1000, descuentoPct: 0, iva: 0 }], 0).total, 333);
  assert.equal(calcularVenta([], 0).total, 0);
  assert.throws(() => calcularVenta([{ cantidad: '1', precio: 100, descuentoPct: 101, iva: 21 }], 0));
  // Un porcentaje negativo es el equivalente guardado de un recargo (D-091), hasta −999,99 %.
  assert.equal(calcularVenta([{ cantidad: '1', precio: 1000, descuentoPct: 0, iva: 21 }], -10).total, 1100);
  assert.throws(() => calcularVenta([{ cantidad: '1', precio: 100, descuentoPct: 0, iva: 21 }], -1000));
  assert.throws(() => calcularVenta([{ cantidad: '1,5', precio: 100, descuentoPct: 0, iva: 21 }], 0));
  // comisión: 3 % + 21 % de IVA sobre $1.710 = 62,07
  assert.equal(comisionDeCobro(171000, 3, 21), 6207);
  assert.equal(comisionDeCobro(171000, 0, 21), 0);
  assert.equal(comisionDeCobro(100000, 1.5, 0), 1500);
});

test('venta: descuento total por monto reparte el descuento y cierra exacto en el total pedido', async () => {
  const { calcularVenta } = await import('../src/index.ts');
  const r = [
    { cantidad: '1', precio: 33333, descuentoPct: 0, iva: 21 },
    { cantidad: '1', precio: 33333, descuentoPct: 0, iva: 21 },
    { cantidad: '1', precio: 33334, descuentoPct: 0, iva: 21 },
  ]; // subtotal $1.000,00
  const v = calcularVenta(r, { totalFinal: 90000 });
  assert.equal(v.subtotal, 100000);
  assert.equal(v.total, 90000);                       // exacto, sin centavos perdidos
  assert.equal(v.descuentoTotal, 10000);
  assert.equal(v.renglones.reduce((a, x) => a + x.total, 0), 90000);
  // Un monto que no se reparte parejo (tres renglones iguales, $1 de descuento) sigue sumando exacto.
  const w = calcularVenta([{ cantidad: '1', precio: 1000, descuentoPct: 0, iva: 0 }, { cantidad: '1', precio: 1000, descuentoPct: 0, iva: 0 }, { cantidad: '1', precio: 1000, descuentoPct: 0, iva: 0 }], { totalFinal: 2999 });
  assert.equal(w.total, 2999);
  assert.deepEqual(w.renglones.map((x) => x.total), [999, 1000, 1000]); // el centavo va al primero (empate)
  // El porcentaje redondea renglón por renglón (puede diferir un centavo del monto pedido); por monto cierra exacto.
  assert.ok(Math.abs(calcularVenta(r, 10).total - 90000) <= 3);
  // Límites: total 0 (todo descontado), igual al subtotal (sin descuento), y errores.
  assert.equal(calcularVenta(r, { totalFinal: 0 }).total, 0);
  assert.equal(calcularVenta(r, { totalFinal: 100000 }).descuentoTotal, 0);
  // Recargo (D-091): por encima del subtotal suma, exacto, y el descuento queda negativo.
  const rec = calcularVenta(r, { totalFinal: 110001 });
  assert.equal(rec.total, 110001);
  assert.equal(rec.descuentoTotal, -10001);
  assert.ok(rec.renglones.every((x) => x.total >= x.subtotal));
  assert.throws(() => calcularVenta([], { totalFinal: 5 }));
  assert.throws(() => calcularVenta(r, { totalFinal: -1 }));
  assert.throws(() => calcularVenta(r, { totalFinal: 10.5 }));
  assert.equal(calcularVenta([], { totalFinal: 0 }).total, 0);
});

test('compra: el costo es sin IVA y el IVA se suma solo si el comprobante lo discrimina', () => {
  const r = [{ cantidad: '10', costo: 10000, descuentoPct: 0, iva: 21 }];
  const sin = calcularCompra(r, 0, false);
  assert.deepEqual([sin.neto, sin.iva, sin.total], [100000, 0, 100000]);
  const con = calcularCompra(r, 0, true);
  assert.deepEqual([con.neto, con.iva, con.total], [100000, 21000, 121000]);
});

test('compra: descuento por renglón y descuento total, con redondeo al centavo', () => {
  const c = calcularCompra([{ cantidad: '2', costo: 10000, descuentoPct: 10, iva: 21 }], 10, true);
  assert.equal(c.renglones[0]!.subtotal, 18000);
  assert.equal(c.renglones[0]!.neto, 16200);
  assert.equal(c.descuentoTotal, 1800);
  assert.equal(c.iva, 3402);
  assert.equal(c.total, 19602);
  assert.equal(calcularCompra([{ cantidad: '0.333', costo: 100, descuentoPct: 0, iva: 21 }], 0, false).total, 33);   // 33,3 → 33
  assert.equal(calcularCompra([{ cantidad: '0.5', costo: 1, descuentoPct: 0, iva: 21 }], 0, false).total, 1);       // 0,5 → 1 (mitad hacia arriba)
});

test('compra: rechaza porcentajes, costos y cantidades inválidos', () => {
  assert.throws(() => calcularCompra([{ cantidad: '1', costo: 100, descuentoPct: 101, iva: 21 }], 0, false));
  assert.throws(() => calcularCompra([{ cantidad: '1', costo: 100, descuentoPct: 0, iva: 21 }], -1, false));
  assert.throws(() => calcularCompra([{ cantidad: '1', costo: 1.5, descuentoPct: 0, iva: 21 }], 0, false));
  assert.throws(() => calcularCompra([{ cantidad: 'x', costo: 100, descuentoPct: 0, iva: 21 }], 0, false));
});

test('impuesto por transacción: porcentaje del importe, mitad hacia arriba', () => {
  assert.equal(impuestoDeTransaccion(100000, 1.2), 1200);
  assert.equal(impuestoDeTransaccion(12345, 1.2), 148);   // 148,14
  assert.equal(impuestoDeTransaccion(100000, 0), 0);
  assert.throws(() => impuestoDeTransaccion(100, 101));
});

test('modificación masiva: porcentaje o importe, con redondeo y piso en cero', () => {
  assert.equal(ajustarCosto(10000, 'pct', 10), 11000);
  assert.equal(ajustarCosto(10000, 'pct', -10), 9000);
  assert.equal(ajustarCosto(1005, 'pct', 10), 1106);        // 100,5 → 1105,5 → mitad hacia arriba
  assert.equal(ajustarCosto(1005, 'pct', -10), 904);        // −100,5 → mitad lejos del cero
  assert.equal(ajustarCosto(10000, 'imp', 2550), 12550);
  assert.equal(ajustarCosto(10000, 'imp', -20000), 0);      // no baja de cero
  assert.equal(ajustarCosto(10000, 'pct', -100), 0);
  assert.equal(ajustarCosto(0, 'pct', 50), 0);
  assert.throws(() => ajustarCosto(100, 'imp', 1.5));
  assert.throws(() => ajustarCosto(-1, 'pct', 1));
});

test('receta: costo de ingredientes por unidad según lo que rinde la tanda', () => {
  // 2 kg de harina a $100 + 0,5 kg de manteca a $400 = $400 por tanda de 10 unidades → $40
  assert.equal(costoIngredientes([{ cantidad: '2', costo: 10000 }, { cantidad: '0.5', costo: 40000 }], '10'), 4000);
  assert.equal(costoIngredientes([], '1'), 0);
  assert.equal(costoIngredientes([{ cantidad: '1', costo: 100 }], '3'), 33);       // 33,33 → 33
  assert.equal(costoIngredientes([{ cantidad: '1', costo: 100 }], '0.5'), 200);
  assert.throws(() => costoIngredientes([{ cantidad: '1', costo: 100 }], '0'));
  assert.throws(() => costoIngredientes([{ cantidad: 'x', costo: 100 }], '1'));
});

test('elaboración: insumos proporcionales a lo elaborado', () => {
  assert.equal(insumoDeElaboracion('2', '5', '10'), '1.000');
  assert.equal(insumoDeElaboracion('0.5', '20', '10'), '1.000');
  assert.equal(insumoDeElaboracion('1', '1', '3'), '0.333');                       // 0,3333 → 0,333
  assert.equal(insumoDeElaboracion('1', '2', '3'), '0.667');                       // 0,6667 → 0,667
  assert.throws(() => insumoDeElaboracion('1', '1', '0'));
});

test('costos fijos: reparto por unidades o por costo de ingredientes; sin producción es cero', () => {
  const prod = [{ unidades: '100', costoIngredientes: 1000 }, { unidades: '50', costoIngredientes: 4000 }];
  // Por unidades: $15.000 ÷ 150 u. = $100 por unidad (10000 centavos)
  assert.equal(costoFijoPorUnidad(1500000, 'unidades', prod, 1000), 10000);
  // Por costo: denominador = 100×1000 + 50×4000 = 300000; al producto de $10 le toca 1500000×1000÷300000 = 5000
  assert.equal(costoFijoPorUnidad(1500000, 'costo_ingredientes', prod, 1000), 5000);
  assert.equal(costoFijoPorUnidad(1500000, 'costo_ingredientes', prod, 4000), 20000);
  assert.equal(costoFijoPorUnidad(1500000, 'unidades', [], 1000), 0);
  assert.equal(costoFijoPorUnidad(0, 'unidades', prod, 1000), 0);
});

test('venta con 2 medios: el 1.º pago es lo que falta para el total y la suma es exacta', async () => {
  const { repartirCobro, comisionDeCobro } = await import('../src/index.ts');
  assert.deepEqual(repartirCobro(171000, 50000), [121000, 50000]);
  assert.deepEqual(repartirCobro(1001, 1), [1000, 1]);
  assert.throws(() => repartirCobro(171000, 0), /mayor a \$ 0/);
  assert.throws(() => repartirCobro(171000, -100), /mayor a \$ 0/);
  assert.throws(() => repartirCobro(171000, 171000), /menor al total/);
  assert.throws(() => repartirCobro(171000, 200000), /menor al total/);
  // La comisión se calcula por separado sobre cada pago.
  const [p1, p2] = repartirCobro(171000, 71000);
  assert.equal(comisionDeCobro(p1, 0, 21) + comisionDeCobro(p2, 3, 21), comisionDeCobro(71000, 3, 21));
});

test('revendedor: la comisión es sobre el total sin IVA (o con IVA), neta de notas de crédito y, si se acredita al cobrar, solo lo cobrado', async () => {
  const { comisionRevendedor } = await import('../src/index.ts');
  const base = { total: 121000, iva: 21000, devuelto: 0, ivaDevuelto: 0, pct: 10, base: 'sin_iva' as const, acredita: 'cobro' as const, enCuentaCorriente: false, cobrado: 0 };
  assert.equal(comisionRevendedor(base), 10000);                                     // 10 % de $1.000 sin IVA
  assert.equal(comisionRevendedor({ ...base, base: 'con_iva' }), 12100);
  assert.equal(comisionRevendedor({ ...base, devuelto: 60500, ivaDevuelto: 10500 }), 5000); // nota de crédito por la mitad
  assert.equal(comisionRevendedor({ ...base, enCuentaCorriente: true }), 0);          // en cuenta corriente y sin cobrar
  assert.equal(comisionRevendedor({ ...base, enCuentaCorriente: true, cobrado: 60500 }), 5000);
  assert.equal(comisionRevendedor({ ...base, enCuentaCorriente: true, cobrado: 500000 }), 10000); // nunca más que la comisión completa
  assert.equal(comisionRevendedor({ ...base, enCuentaCorriente: true, acredita: 'venta' }), 10000);
  assert.equal(comisionRevendedor({ ...base, pct: 7.5, total: 1000, iva: 0 }), 75);
  assert.equal(comisionRevendedor({ ...base, pct: 3, total: 50, iva: 0 }), 2);      // 1,5 centavos → 2
  assert.equal(comisionRevendedor({ ...base, devuelto: 121000, ivaDevuelto: 21000, enCuentaCorriente: true, cobrado: 0 }), 0);
  assert.throws(() => comisionRevendedor({ ...base, pct: 120 }));
});
