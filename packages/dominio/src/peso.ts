// Precio por kilo (D-059): en la lista para distribuidores, los productos que se venden por peso muestran cuánto sale 1 kg.
// La unidad es texto libre por comercio; se reconocen «kg», «g» y sus variantes, con o sin cantidad («100 g», «0,5 kg»).

const UNIDAD_PESO = /^(\d+(?:[.,]\d{1,3})?)?\s*(kg|kgs|kilo|kilos|g|gr|grs|gramo|gramos)\.?$/i;

/** Gramos que trae una unidad de peso, o null si la unidad no es de peso. «kg» = 1000; «100 g» = 100; «0,5 kg» = 500. */
export function gramosDeUnidad(unidad: string): number | null {
  const m = UNIDAD_PESO.exec(unidad.trim());
  if (!m) return null;
  // Cantidad en milésimas enteras, para no usar coma flotante.
  const [ent, dec = ''] = (m[1] ?? '1').replace(',', '.').split('.') as [string, string?];
  const milesimas = Number(ent) * 1000 + Number(dec.padEnd(3, '0'));
  const esKilo = /^k/i.test(m[2]!);
  const gramos = esKilo ? milesimas : milesimas / 1000;
  return gramos > 0 && Number.isInteger(gramos) ? gramos : null;
}

/** Precio de 1 kg en centavos (redondeo al centavo, mitad hacia arriba), o null si la unidad no es de peso. */
export function precioPorKilo(precioCentavos: number, unidad: string): number | null {
  const g = gramosDeUnidad(unidad);
  if (g === null) return null;
  return Math.floor((precioCentavos * 1000 * 2 + g) / (2 * g));
}
