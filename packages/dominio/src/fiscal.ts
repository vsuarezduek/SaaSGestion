// Condición fiscal del comercio y discriminación del IVA en los comprobantes (D-043).
// - Responsable inscripto: discrimina el IVA (Factura A o B, con neto gravado e IVA por alícuota).
// - Monotributo o exento: no discrimina el IVA (Factura C, con el total solamente).
// Los precios siempre llevan el IVA incluido: esta opción cambia qué comprobante se emite y qué se muestra, no los importes.

export const CONDICIONES_EMPRESA = ['responsable_inscripto', 'monotributo', 'exento'] as const;
export type CondicionEmpresa = (typeof CONDICIONES_EMPRESA)[number];

export const NOMBRES_CONDICION_EMPRESA: Record<CondicionEmpresa, string> = {
  responsable_inscripto: 'Responsable inscripto',
  monotributo: 'Monotributo',
  exento: 'Exento',
};

/** Lleva un texto libre (lo que se cargaba antes a mano, o lo que viene de una importación) a una condición conocida. */
export function normalizarCondicionEmpresa(texto: string | null | undefined): CondicionEmpresa | null {
  if (!texto) return null;
  const t = texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  if (!t) return null;
  if ((CONDICIONES_EMPRESA as readonly string[]).includes(t.replace(/ /g, '_'))) return t.replace(/ /g, '_') as CondicionEmpresa;
  if (t.includes('monotrib')) return 'monotributo';          // «Responsable Monotributo» es monotributo
  if (t.includes('exent')) return 'exento';
  if (t.includes('inscrip') || t === 'ri') return 'responsable_inscripto';
  return null;
}

/** CUIT de una persona jurídica (SRL, SAS, SA…): empieza con 30, 33 o 34. */
export function esPersonaJuridica(cuit: string | null | undefined): boolean {
  const d = (cuit ?? '').replace(/\D/g, '');
  return d.length === 11 && ['30', '33', '34'].includes(d.slice(0, 2));
}

/** Condición sugerida a partir del CUIT: una sociedad es responsable inscripta; una persona humana puede ser cualquiera. */
export function condicionSugerida(cuit: string | null | undefined): CondicionEmpresa | null {
  return esPersonaJuridica(cuit) ? 'responsable_inscripto' : null;
}

/** Error de combinación CUIT + condición, o null si está bien. Una sociedad no puede ser monotributista. */
export function errorCondicionFiscal(cuit: string | null | undefined, condicion: CondicionEmpresa | null): string | null {
  if (condicion === 'monotributo' && esPersonaJuridica(cuit)) return 'Una sociedad (SRL, SAS, SA) no puede ser monotributista: elegí Responsable inscripto o Exento';
  return null;
}

/** Si el comercio discrimina el IVA. Sin condición cargada se mantiene lo de siempre (discrimina), para no cambiar a nadie sin avisar. */
export function discriminaIva(condicion: CondicionEmpresa | null): boolean {
  return condicion === null || condicion === 'responsable_inscripto';
}

export type ComprobanteVenta = 'remito' | 'factura_a' | 'factura_b' | 'factura_c' | 'sin_comprobante';

/** Comprobantes de venta que puede elegir el comercio según su condición, en el orden en que se ofrecen. */
export function comprobantesDeVenta(condicion: CondicionEmpresa | null): ComprobanteVenta[] {
  return discriminaIva(condicion) ? ['remito', 'factura_b', 'factura_a', 'sin_comprobante'] : ['remito', 'factura_c', 'sin_comprobante'];
}

/** Si el comprobante muestra neto gravado e IVA por alícuota. Depende del comprobante emitido, así lo ya emitido se sigue viendo igual. */
export function muestraIvaDetallado(comprobante: string): boolean {
  return comprobante === 'factura_a' || comprobante === 'factura_b';
}

/** Dígito verificador del CUIT/CUIL (módulo 11, pesos 5432765432). Detecta errores de tipeo antes de consultar a ARCA. */
export function cuitValido(cuit: string | null | undefined): boolean {
  const d = (cuit ?? '').replace(/\D/g, '');
  if (d.length !== 11) return false;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const suma = pesos.reduce((t, p, i) => t + p * Number(d[i]), 0);
  const resto = 11 - (suma % 11);
  if (resto === 10) return false; // ARCA no asigna esos números
  return (resto === 11 ? 0 : resto) === Number(d[10]);
}
