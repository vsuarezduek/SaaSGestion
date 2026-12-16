// Cálculo de una venta. Todo en centavos enteros (BigInt en los productos intermedios).
// Redondeo documentado: "mitad hacia arriba" al centavo, renglón por renglón.
//   bruto_i     = cantidad_i × precio_i                       (cantidad con 3 decimales, precio con IVA incluido)
//   subtotal_i  = bruto_i − bruto_i × descuento_i%            (descuento por renglón)
//   total_i     = subtotal_i − subtotal_i × descuentoTotal%   (el descuento total se reparte en cada renglón)
//   total       = Σ total_i          descuento total = Σ subtotal_i − total
// Descuento total por monto ("quiero que la venta cierre en $X"): el descuento D = Σ subtotal_i − X se reparte entre los renglones
// en proporción a su subtotal; los centavos sobrantes van a los renglones con mayor resto (empate: el primero), así Σ total_i = X exacto.
//   iva_i       = total_i × iva ÷ (100 + iva)                 (parte de IVA que contiene el precio final)
import type { Centavos } from './dinero.ts';
import { ivaIncluido } from './precios.ts';

export interface RenglonEntrada {
  cantidad: string;      // "2.500"
  precio: Centavos;      // unitario, IVA incluido
  descuentoPct: number;  // 0–100, hasta 2 decimales
  iva: number;           // 0 | 10.5 | 21 | 27
}
export interface RenglonCalculado { bruto: Centavos; subtotal: Centavos; total: Centavos; iva: Centavos }
export interface VentaCalculada { renglones: RenglonCalculado[]; subtotal: Centavos; descuentoTotal: Centavos; total: Centavos; ivaIncluido: Centavos }

function dividir(num: bigint, den: bigint): bigint {
  return (num * 2n + den) / (2n * den);
}
const bp = (pct: number): bigint => BigInt(Math.round(pct * 100));          // 12.5 → 1250
const milesimas = (cantidad: string): bigint => {
  if (!/^\d{1,11}(\.\d{1,3})?$/.test(cantidad)) throw new Error(`Cantidad inválida: ${cantidad}`);
  const [e = '0', d = ''] = cantidad.split('.');
  return BigInt(e) * 1000n + BigInt(d.padEnd(3, '0'));
};
const validarPct = (pct: number): void => {
  if (!(pct >= 0 && pct <= 100)) throw new Error(`Porcentaje inválido: ${pct}`);
};

/** Descuento total: un porcentaje (0–100) o el total final al que tiene que llegar la venta, en centavos (≥ 0; por encima del subtotal es un recargo, D-091). */
export type DescuentoTotal = number | { totalFinal: Centavos };

export function calcularVenta(renglones: RenglonEntrada[], descuentoTotal: DescuentoTotal): VentaCalculada {
  const porMonto = typeof descuentoTotal === 'object';
  // Un porcentaje negativo es un recargo (D-091), por ejemplo el equivalente guardado de una venta con recargo.
  if (!porMonto && !(descuentoTotal >= -999.99 && descuentoTotal <= 100)) throw new Error(`Porcentaje inválido: ${descuentoTotal}`);
  const base = renglones.map((r) => {
    validarPct(r.descuentoPct);
    if (!Number.isInteger(r.precio) || r.precio < 0) throw new Error('Precio inválido');
    const bruto = dividir(BigInt(r.precio) * milesimas(r.cantidad), 1000n);
    return { bruto, subtotal: bruto - dividir(bruto * bp(r.descuentoPct), 10000n) };
  });
  const subtotal = base.reduce((a, r) => a + r.subtotal, 0n);
  let totales: bigint[];
  if (!porMonto) {
    totales = base.map((r) => (descuentoTotal >= 0
      ? r.subtotal - dividir(r.subtotal * bp(descuentoTotal), 10000n)
      : r.subtotal + dividir(r.subtotal * bp(-descuentoTotal), 10000n)));
  } else {
    const T = descuentoTotal.totalFinal;
    if (!Number.isInteger(T) || T < 0) throw new Error('Total final inválido');
    // Un total final mayor que el subtotal es un recargo (D-091): se reparte igual, sumando en vez de restar.
    if (subtotal === 0n && BigInt(T) > 0n) throw new Error('No se puede poner un recargo sobre un subtotal de $ 0');
    const D = subtotal - BigInt(T);
    const signoD = D < 0n ? -1n : 1n;
    const absD = D * signoD;
    if (subtotal === 0n) {
      totales = base.map((r) => r.subtotal);
    } else {
      const partes = base.map((r) => ({ q: (absD * r.subtotal) / subtotal, resto: (absD * r.subtotal) % subtotal }));
      let faltan = absD - partes.reduce((a, p) => a + p.q, 0n);
      const orden = partes.map((p, i) => ({ i, resto: p.resto })).sort((a, b) => (a.resto === b.resto ? a.i - b.i : a.resto > b.resto ? -1 : 1));
      for (const o of orden) { if (faltan <= 0n) break; partes[o.i]!.q += 1n; faltan -= 1n; }
      totales = base.map((r, i) => r.subtotal - signoD * partes[i]!.q);
    }
  }
  const calculados = base.map((r, i) => ({ bruto: Number(r.bruto), subtotal: Number(r.subtotal), total: Number(totales[i]!), iva: ivaIncluido(Number(totales[i]!), renglones[i]!.iva) }));
  const total = calculados.reduce((a, r) => a + r.total, 0);
  return { renglones: calculados, subtotal: Number(subtotal), descuentoTotal: Number(subtotal) - total, total, ivaIncluido: calculados.reduce((a, r) => a + r.iva, 0) };
}

/** Comisión de un medio de pago: total × porcentaje × (1 + IVA sobre la comisión). Ej.: 3 % + 21 % de IVA. */
export function comisionDeCobro(total: Centavos, porcentaje: number, ivaSobreComision: number): Centavos {
  validarPct(porcentaje);
  validarPct(ivaSobreComision);
  return Number(dividir(BigInt(total) * bp(porcentaje) * (10000n + bp(ivaSobreComision)), 100_000_000n));
}

/** Reparte el cobro de una venta en dos medios (D-046): el 2.º pago lo elige quien vende y el 1.º es lo que falta para el total.
 *  El 2.º tiene que ser mayor a $0 y menor al total (si fuera igual, sería un solo medio). Todo en centavos enteros: la suma es exacta. */
export function repartirCobro(total: Centavos, segundo: Centavos): [Centavos, Centavos] {
  if (!Number.isInteger(total) || !Number.isInteger(segundo)) throw new RangeError('Importe inválido');
  if (segundo <= 0) throw new RangeError('El 2.º pago tiene que ser mayor a $ 0');
  if (segundo >= total) throw new RangeError('El 2.º pago tiene que ser menor al total de la venta');
  return [total - segundo, segundo];
}

export interface DatosComisionRevendedor {
  total: Centavos; iva: Centavos;                   // de la venta
  devuelto: Centavos; ivaDevuelto: Centavos;        // notas de crédito cerradas de esa venta
  pct: number;                                      // % de comisión con que se vendió
  base: 'sin_iva' | 'con_iva';
  acredita: 'venta' | 'cobro';
  enCuentaCorriente: boolean;
  cobrado: Centavos;                                // recibos vigentes imputados a la venta (solo cuenta si quedó en cuenta corriente)
}

/** Comisión que le corresponde al revendedor por una venta (D-047), en centavos.
 *  Sobre el total neto de notas de crédito, con o sin IVA. Si se acredita a medida que se cobra y la venta quedó en cuenta
 *  corriente, solo la parte cobrada (recibos imputados a la venta, hasta el total). Redondeo al centavo, mitad hacia arriba. */
export function comisionRevendedor(d: DatosComisionRevendedor): Centavos {
  validarPct(d.pct);
  const neto = Math.max(0, d.total - d.devuelto);
  const base = d.base === 'con_iva' ? neto : Math.max(0, d.total - d.iva - (d.devuelto - d.ivaDevuelto));
  const completa = dividir(BigInt(base) * bp(d.pct), 10000n);
  if (d.acredita === 'venta' || !d.enCuentaCorriente) return Number(completa);
  if (neto === 0) return 0;
  const cobrado = BigInt(Math.min(Math.max(0, d.cobrado), neto));
  return Number(dividir(completa * cobrado, BigInt(neto)));
}
