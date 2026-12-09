// Códigos de producto (D-057 y D-058). Funciones puras: reciben los códigos que ya existen y proponen uno libre.
// La comparación no distingue mayúsculas, igual que el índice único de la base.

/** Código automático: el siguiente número libre (el mayor código solo numérico + 1), o «1» si no hay ninguno. */
export function siguienteCodigoNumerico(existentes: readonly (string | null)[]): string {
  let max = 0n;
  for (const c of existentes) {
    const t = (c ?? '').trim();
    if (/^\d{1,30}$/.test(t)) { const n = BigInt(t); if (n > max) max = n; }
  }
  return String(max + 1n);
}

/**
 * Código del duplicado: la raíz del código (sin las letras del final) con la primera letra libre:
 * 123 → 123A; si 123A existe, 123B… Si se agotan A a Z, devuelve null y el duplicado usa el código automático.
 */
export function siguienteCodigoConLetra(base: string, existentes: readonly (string | null)[]): string | null {
  const raiz = base.trim().replace(/[A-Za-z]+$/, '');
  if (!raiz) return null;
  const usados = new Set(existentes.filter((x): x is string => !!x).map((x) => x.trim().toLowerCase()));
  for (let i = 0; i < 26; i++) {
    const c = raiz + String.fromCharCode(65 + i);
    if (c.length > 40) return null;   // el código admite hasta 40 caracteres
    if (!usados.has(c.toLowerCase())) return c;
  }
  return null;
}
