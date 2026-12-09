// Identificador de un comercio (el «slug» con el que se ingresa), armado a partir del nombre.
// Mismo formato que exige la base: 3 a 40 caracteres, minúsculas, números y guiones, sin guion en los bordes.

const LARGO_MAXIMO = 40;
const LARGO_BASE = 34; // deja lugar para el sufijo «-2», «-3»… sin pasarse de 40
export const FORMATO_IDENTIFICADOR = /^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$/;

/** «Almacén Doña Rosa & Hijos» → «almacen-dona-rosa-hijos». Vacío si el nombre no tiene letras ni números. */
export function identificadorDesdeNombre(nombre: string): string {
  let s = nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (s.length > LARGO_BASE) s = s.slice(0, LARGO_BASE).replace(/-+$/g, '');
  if (s.length === 0) return '';
  if (s.length < 3) s = `comercio-${s}`;
  return s;
}

/**
 * Candidatos en orden para un comercio nuevo: el identificador limpio y después con sufijo (-2, -3…).
 * Si el nombre no da un identificador válido, arranca en «comercio».
 */
export function candidatosDeIdentificador(nombre: string, cantidad = 20): string[] {
  const base = identificadorDesdeNombre(nombre) || 'comercio';
  const lista = [base];
  for (let i = 2; lista.length < cantidad; i++) lista.push(`${base}-${i}`.slice(0, LARGO_MAXIMO));
  return lista.filter((s) => FORMATO_IDENTIFICADOR.test(s));
}
