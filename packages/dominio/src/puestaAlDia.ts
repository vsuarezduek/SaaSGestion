// Puesta al día de un comercio con otro sistema (D-071): el saldo o el stock que tiene que quedar (objetivo) contra el
// que hay hoy (actual). La diferencia se registra como un movimiento de ajuste nuevo: nunca se toca un movimiento anterior.
// Cuentas exactas con enteros (BigInt), sin float.

/** "12,5" o "12.500" o "-3" → entero escalado a `decimales`. Texto vacío = 0. */
function aEscalado(texto: string, decimales: number): bigint {
  const s = texto.trim();
  if (s === '') return 0n;
  if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Error(`"${texto}" no es un número decimal`);
  const negativo = s.startsWith('-');
  const [enteros = '0', frac = ''] = s.replace('-', '').split('.');
  if (frac.length > decimales && /[1-9]/.test(frac.slice(decimales))) throw new Error(`"${texto}" tiene más de ${decimales} decimales`);
  const v = BigInt(enteros) * 10n ** BigInt(decimales) + BigInt((frac.slice(0, decimales) || '0').padEnd(decimales, '0'));
  return negativo ? -v : v;
}

function deEscalado(v: bigint, decimales: number): string {
  const negativo = v < 0n;
  const a = negativo ? -v : v;
  const base = 10n ** BigInt(decimales);
  return `${negativo ? '-' : ''}${a / base}.${(a % base).toString().padStart(decimales, '0')}`;
}

/**
 * Cuánto hay que sumar a `actual` para llegar a `objetivo`, con signo y `decimales` decimales (2 para importes, 3 para
 * cantidades de stock). null si ya son iguales: no hace falta ningún movimiento. Los textos van con punto decimal.
 */
export function ajusteParaIgualar(objetivo: string, actual: string, decimales: 2 | 3): string | null {
  const d = aEscalado(objetivo, decimales) - aEscalado(actual, decimales);
  return d === 0n ? null : deEscalado(d, decimales);
}
