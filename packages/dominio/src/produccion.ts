// Lista de producción (D-077): cuánto hay que elaborar de un producto con receta. Cantidades en milésimas enteras (sin coma flotante).
import { normalizarCantidad } from './cantidad.ts';

/** "1.5" → 1500 milésimas. Texto inválido o vacío → 0. */
export function aMilesimas(texto: string | null | undefined): number {
  const n = normalizarCantidad(String(texto ?? ''));
  if (n === null) return 0;
  const negativo = n.startsWith('-');
  const [ent, dec = ''] = n.replace('-', '').split('.');
  const v = Number(ent) * 1000 + Number((dec + '000').slice(0, 3));
  return negativo ? -v : v;
}

/** 1500 → "1.500" (texto con 3 decimales, como guarda la base). */
export function deMilesimas(m: number): string {
  const s = m < 0 ? '-' : '';
  const a = Math.abs(m);
  return `${s}${Math.floor(a / 1000)}.${String(a % 1000).padStart(3, '0')}`;
}

export interface DatosProduccion { stock: string; minimo: string; ideal: string; pedidos: string; manual: string | null }
export interface FaltaProducir { porStock: number; manual: number; total: number }

/**
 * Lo que falta producir, en milésimas:
 *  - lo disponible es el stock menos lo comprometido en pedidos pendientes;
 *  - si con eso queda bajo el mínimo (y hay mínimo), se produce hasta el ideal (o hasta el mínimo si el ideal es menor);
 *  - si no hay mínimo y lo disponible es negativo, se produce lo que falta para cubrir los pedidos;
 *  - lo agregado a mano se suma aparte.
 */
export function faltaProducir(d: DatosProduccion): FaltaProducir {
  const disponible = aMilesimas(d.stock) - aMilesimas(d.pedidos);
  const minimo = aMilesimas(d.minimo);
  const objetivo = Math.max(aMilesimas(d.ideal), minimo);
  let porStock = 0;
  if (minimo > 0 && disponible < minimo) porStock = objetivo - disponible;
  else if (disponible < 0) porStock = -disponible;
  const manual = Math.max(0, aMilesimas(d.manual));
  return { porStock, manual, total: porStock + manual };
}
