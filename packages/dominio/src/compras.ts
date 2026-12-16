// Cálculo de una compra. Todo en centavos enteros (BigInt en los productos intermedios).
// A diferencia de la venta, el costo de la compra viene SIN IVA: si el comprobante es factura, el IVA se suma encima.
// Redondeo documentado: "mitad hacia arriba" al centavo, renglón por renglón.
//   bruto_i    = cantidad_i × costo_i
//   subtotal_i = bruto_i − bruto_i × descuento_i%             (descuento por renglón)
//   neto_i     = subtotal_i − subtotal_i × descuentoTotal%    (el descuento total se reparte en cada renglón)
//   iva_i      = neto_i × iva_i%                              (solo si el comprobante discrimina IVA: factura A o B)
//   total      = Σ neto_i + Σ iva_i
import type { Centavos } from './dinero.ts';

export interface RenglonCompraEntrada {
  cantidad: string;      // "2.500"
  costo: Centavos;       // unitario, sin IVA
  descuentoPct: number;  // 0–100
  iva: number;           // 0 | 10.5 | 21 | 27
}
export interface RenglonCompraCalculado { bruto: Centavos; subtotal: Centavos; neto: Centavos; iva: Centavos }
export interface CompraCalculada { renglones: RenglonCompraCalculado[]; subtotal: Centavos; descuentoTotal: Centavos; neto: Centavos; iva: Centavos; total: Centavos }

const dividir = (num: bigint, den: bigint): bigint => (num * 2n + den) / (2n * den);
const bp = (pct: number): bigint => BigInt(Math.round(pct * 100));
const milesimas = (cantidad: string): bigint => {
  if (!/^\d{1,11}(\.\d{1,3})?$/.test(cantidad)) throw new Error(`Cantidad inválida: ${cantidad}`);
  const [e = '0', d = ''] = cantidad.split('.');
  return BigInt(e) * 1000n + BigInt(d.padEnd(3, '0'));
};
const validarPct = (pct: number): void => {
  if (!(pct >= 0 && pct <= 100)) throw new Error(`Porcentaje inválido: ${pct}`);
};

/** Descuento total de la compra: un porcentaje (0–100) o el total final que se paga (D-089), en centavos. */
export type DescuentoCompra = number | { totalFinal: Centavos };

/** Reparte D centavos (puede ser negativo) entre los renglones en proporción a sus importes (resto mayor): la suma da exacto D. */
function repartir(D: bigint, importes: bigint[]): bigint[] {
  const S = importes.reduce((a, x) => a + x, 0n);
  if (S === 0n || D === 0n) return importes.map(() => 0n);
  if (D < 0n) return repartir(-D, importes).map((x) => -x);
  const partes = importes.map((x) => ({ q: (D * x) / S, resto: (D * x) % S }));
  let faltan = D - partes.reduce((a, p) => a + p.q, 0n);
  const orden = partes.map((p, i) => ({ i, resto: p.resto })).sort((a, b) => (a.resto === b.resto ? a.i - b.i : a.resto > b.resto ? -1 : 1));
  for (const o of orden) { if (faltan <= 0n) break; partes[o.i]!.q += 1n; faltan -= 1n; }
  return partes.map((p) => p.q);
}

export function calcularCompra(renglones: RenglonCompraEntrada[], descuentoTotal: DescuentoCompra, conIva: boolean): CompraCalculada {
  const porTotal = typeof descuentoTotal === 'object';
  if (!porTotal) validarPct(descuentoTotal);
  const base = renglones.map((r) => {
    validarPct(r.descuentoPct);
    if (!Number.isInteger(r.costo) || r.costo < 0) throw new Error('Costo inválido');
    const bruto = dividir(BigInt(r.costo) * milesimas(r.cantidad), 1000n);
    return { bruto, subtotal: bruto - dividir(bruto * bp(r.descuentoPct), 10000n), alic: BigInt(Math.round(r.iva * 10)) };
  });
  // IVA en décimas de punto (10.5 → 105) sobre el neto del renglón
  const ivaDe = (neto: bigint, alic: bigint) => (conIva ? dividir(neto * alic, 1000n) : 0n);
  let netos: bigint[];
  let ajusteIva = 0n;
  if (!porTotal) {
    netos = base.map((r) => r.subtotal - dividir(r.subtotal * bp(descuentoTotal), 10000n));
  } else {
    // Total final (D-089): el descuento se reparte en proporción al importe con IVA de cada renglón, así el IVA
    // baja en la misma proporción; si por redondeo quedan centavos de diferencia, se ajustan en el IVA del renglón mayor.
    const T = BigInt(descuentoTotal.totalFinal);
    if (descuentoTotal.totalFinal < 0 || !Number.isInteger(descuentoTotal.totalFinal)) throw new Error('Total final inválido');
    const conImpuesto = base.map((r) => r.subtotal + ivaDe(r.subtotal, r.alic));
    const G = conImpuesto.reduce((a, x) => a + x, 0n);
    // Por encima del total sin descuento es un recargo (D-091): se reparte igual, sumando.
    if (G === 0n && T > 0n) throw new Error('No se puede poner un recargo sobre un total de $ 0');
    // Cada renglón queda en (G − T) × su parte, y el neto sale de descontar el IVA de ese importe.
    const bajas = repartir(G - T, conImpuesto);
    netos = base.map((r, i) => {
      const finalI = conImpuesto[i]! - bajas[i]!;
      const n = conIva && r.alic > 0n ? dividir(finalI * 1000n, 1000n + r.alic) : finalI;
      // El redondeo no cambia el sentido: con descuento el neto no supera al subtotal, con recargo no queda por debajo.
      return T <= G ? (n > r.subtotal ? r.subtotal : n) : (n < r.subtotal ? r.subtotal : n);
    });
    const total = netos.reduce((a, n, i) => a + n + ivaDe(n, base[i]!.alic), 0n);
    ajusteIva = T - total;
    if (ajusteIva !== 0n && !conIva) {
      // Sin IVA la suma de netos es exacta; por las dudas, el centavo va al neto del renglón mayor.
      const i = netos.reduce((m, n, j) => (n > netos[m]! ? j : m), 0);
      netos[i] = netos[i]! + ajusteIva; ajusteIva = 0n;
    }
  }
  const calc = base.map((r, i) => ({ bruto: Number(r.bruto), subtotal: Number(r.subtotal), neto: Number(netos[i]!), iva: Number(ivaDe(netos[i]!, r.alic)) }));
  if (ajusteIva !== 0n && calc.length > 0) {
    const i = calc.reduce((m, r, j) => (r.iva > calc[m]!.iva ? j : m), 0);
    if (calc[i]!.iva + Number(ajusteIva) < 0) throw new Error('Total final inválido');
    calc[i]!.iva += Number(ajusteIva);
  }
  const subtotal = calc.reduce((a, r) => a + r.subtotal, 0);
  const neto = calc.reduce((a, r) => a + r.neto, 0);
  const iva = calc.reduce((a, r) => a + r.iva, 0);
  return { renglones: calc, subtotal, descuentoTotal: subtotal - neto, neto, iva, total: neto + iva };
}

/** Impuesto por transacción de una caja (banco/billetera) sobre lo que sale: importe × porcentaje. */
export function impuestoDeTransaccion(importe: Centavos, porcentaje: number): Centavos {
  validarPct(porcentaje);
  return Number(dividir(BigInt(importe) * bp(porcentaje), 10000n));
}
