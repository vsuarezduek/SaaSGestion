// Análisis ABC (D-090): ordena por importe y marca A los que juntan el primer 80 % de la venta, B hasta el 95 % y C el resto.
// Todo en enteros (centavos): el corte se decide comparando acumulado × 100 contra total × 80 / 95, sin coma flotante.

export type ClaseAbc = 'A' | 'B' | 'C';
export interface ItemAbc<T> { item: T; valor: number; clase: ClaseAbc; acumuladoPct: number }

export function clasificarAbc<T>(items: { item: T; valor: number }[], cortes: [number, number] = [80, 95]): ItemAbc<T>[] {
  const positivos = items.filter((x) => x.valor > 0).sort((a, b) => b.valor - a.valor);
  const total = positivos.reduce((a, x) => a + BigInt(x.valor), 0n);
  if (total === 0n) return [];
  let antes = 0n;
  return positivos.map((x) => {
    // La clase la da dónde empieza el producto: el que cruza el 80 % todavía es A.
    const inicio = antes * 100n;
    const clase: ClaseAbc = inicio < total * BigInt(cortes[0]) ? 'A' : inicio < total * BigInt(cortes[1]) ? 'B' : 'C';
    antes += BigInt(x.valor);
    return { item: x.item, valor: x.valor, clase, acumuladoPct: Number((antes * 1000n) / total) / 10 };
  });
}
