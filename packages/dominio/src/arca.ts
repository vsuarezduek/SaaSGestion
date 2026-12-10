// Reglas de la factura electrónica de ARCA (D-064): qué comprobante se pide, a quién, con qué importes y el QR fiscal.
// Puras y sin red: la llamada al servicio web está en apps/panel/lib/arcaWs.ts.
import type { Centavos } from './dinero.ts';

export type LetraComprobante = 'A' | 'B' | 'C';
export type CondicionCliente = 'consumidor_final' | 'responsable_inscripto' | 'monotributo' | 'exento';

/** Códigos de ARCA de los comprobantes (tabla de tipos de comprobante del WSFEv1). */
export const CODIGO_COMPROBANTE = {
  factura: { A: 1, B: 6, C: 11 },
  nota_credito: { A: 3, B: 8, C: 13 },
} as const;

export const NOMBRE_CODIGO: Record<number, string> = {
  1: 'Factura A', 3: 'Nota de crédito A', 6: 'Factura B', 8: 'Nota de crédito B', 11: 'Factura C', 13: 'Nota de crédito C',
};

/** Condición frente al IVA del receptor (FEParamGetCondicionIvaReceptor). Obligatoria desde 2025. */
export const CONDICION_RECEPTOR: Record<CondicionCliente, number> = {
  responsable_inscripto: 1, exento: 4, consumidor_final: 5, monotributo: 6,
};

/** Alícuotas de IVA (FEParamGetTiposIva). */
export const ALICUOTA_ARCA: Record<string, number> = { '0': 3, '10.5': 4, '21': 5, '27': 6 };

/** Tipos de documento: 80 CUIT, 99 sin identificar (consumidor final). */
export const DOC_CUIT = 80;
export const DOC_SIN_IDENTIFICAR = 99;

/**
 * Desde este total un consumidor final tiene que estar identificado (RG 5700/2025: $10.000.000). Es una regla de ARCA,
 * igual para todos los comercios; si cambia, se cambia acá.
 */
export const TOPE_CONSUMIDOR_FINAL: Centavos = 10_000_000_00;

/** Letra del comprobante de venta según cómo lo guardó el gestor (D-043). null: no es un comprobante fiscal. */
export function letraDeComprobante(comprobante: string): LetraComprobante | null {
  if (comprobante === 'factura_a') return 'A';
  if (comprobante === 'factura_b') return 'B';
  if (comprobante === 'factura_c') return 'C';
  return null;
}

/**
 * Letra de una nota de crédito: la de la factura de origen; sin origen, la que correspondería a una factura al mismo cliente
 * (A a un responsable inscripto o monotributista con CUIT, B a los demás, C si el comercio no discrimina el IVA).
 */
export function letraNotaCredito(letraOrigen: LetraComprobante | null, discrimina: boolean, cliente: { condicion: CondicionCliente; cuit: string | null }): LetraComprobante {
  if (letraOrigen) return letraOrigen;
  if (!discrimina) return 'C';
  return cliente.cuit && (cliente.condicion === 'responsable_inscripto' || cliente.condicion === 'monotributo') ? 'A' : 'B';
}

export interface Receptor { docTipo: number; docNro: string; condicion: number }

/** A quién va el comprobante, con los controles que ARCA haría igual pero explicados en castellano. */
export function receptorDe(letra: LetraComprobante, cliente: { condicion: CondicionCliente; cuit: string | null; esConsumidorFinal: boolean }, total: Centavos): Receptor {
  const cuit = cliente.esConsumidorFinal ? null : cliente.cuit;
  if (letra === 'A') {
    if (!cuit) throw new Error('La factura A necesita el CUIT del cliente: cargalo en su ficha');
    if (cliente.condicion !== 'responsable_inscripto' && cliente.condicion !== 'monotributo') throw new Error('La factura A es para clientes responsables inscriptos o monotributistas: revisá la condición del cliente o usá factura B');
  }
  if (letra === 'B' && cliente.condicion === 'responsable_inscripto' && !cliente.esConsumidorFinal) throw new Error('A un responsable inscripto se le hace factura A, no B');
  if (!cuit && total >= TOPE_CONSUMIDOR_FINAL) throw new Error('Desde $10.000.000 ARCA pide identificar al cliente: cargá su CUIT en la ficha');
  return {
    docTipo: cuit ? DOC_CUIT : DOC_SIN_IDENTIFICAR,
    docNro: cuit ?? '0',
    condicion: cliente.esConsumidorFinal ? CONDICION_RECEPTOR.consumidor_final : CONDICION_RECEPTOR[cliente.condicion],
  };
}

export interface AlicuotaArca { id: number; alicuota: string; base: Centavos; iva: Centavos }
export interface ImportesArca { total: Centavos; neto: Centavos; iva: Centavos; alicuotas: AlicuotaArca[] }

function redondear(num: bigint, den: bigint): bigint {
  return (num * 2n + den) / (den * 2n); // mitad hacia arriba (num ≥ 0)
}

/**
 * Importes para ARCA a partir de los renglones (precios con IVA incluido). El IVA se calcula por alícuota sobre el total de esa
 * alícuota, así cumple la tolerancia de ARCA entre base e IVA aunque haya muchos renglones. Total = neto + IVA, exacto.
 * En la factura C no se discrimina: todo va como neto.
 */
export function importesArca(letra: LetraComprobante, renglones: { total: Centavos; iva: number }[]): ImportesArca {
  const total = renglones.reduce((t, r) => t + r.total, 0);
  if (letra === 'C') return { total, neto: total, iva: 0, alicuotas: [] };
  const porAlicuota = new Map<string, Centavos>();
  for (const r of renglones) {
    const clave = String(r.iva);
    if (ALICUOTA_ARCA[clave] === undefined) throw new Error(`Alícuota de IVA no admitida: ${r.iva}%`);
    porAlicuota.set(clave, (porAlicuota.get(clave) ?? 0) + r.total);
  }
  const alicuotas = [...porAlicuota.entries()].sort((a, b) => Number(a[0]) - Number(b[0])).map(([a, t]) => {
    const decimas = BigInt(Math.round(Number(a) * 10));
    const iva = Number(redondear(BigInt(t) * decimas, 1000n + decimas));
    return { id: ALICUOTA_ARCA[a]!, alicuota: a, base: t - iva, iva };
  });
  const iva = alicuotas.reduce((s, x) => s + x.iva, 0);
  return { total, neto: total - iva, iva, alicuotas };
}

/** Fecha del comprobante para ARCA (AAAAMMDD), en la hora de Argentina. */
export function fechaArca(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).replace(/-/g, '');
}

/** «0003-00000155»: punto de venta y número como se imprimen. */
export function numeroFiscal(puntoVenta: number, numero: number): string {
  return `${String(puntoVenta).padStart(4, '0')}-${String(numero).padStart(8, '0')}`;
}

/** URL del QR fiscal (RG 4892): la arma ARCA a partir de un JSON en base64. */
export function urlQrFiscal(d: {
  fecha: string; cuit: string; puntoVenta: number; tipo: number; numero: number; total: Centavos;
  docTipo: number; docNro: string; cae: string;
}): string {
  const f = d.fecha.length === 8 ? `${d.fecha.slice(0, 4)}-${d.fecha.slice(4, 6)}-${d.fecha.slice(6)}` : d.fecha;
  const datos = {
    ver: 1, fecha: f, cuit: Number(d.cuit), ptoVta: d.puntoVenta, tipoCmp: d.tipo, nroCmp: d.numero, importe: d.total / 100,
    moneda: 'PES', ctz: 1, tipoDocRec: d.docTipo, nroDocRec: Number(d.docNro), tipoCodAut: 'E', codAut: Number(d.cae),
  };
  return `https://www.afip.gob.ar/fe/qr/?p=${btoa(JSON.stringify(datos))}`;
}
