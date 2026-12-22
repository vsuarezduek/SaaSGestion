import { estadoIvaEnCosto } from '../../../../lib/ivaEnCosto.ts';
import { sesionObligatoria } from '../../../../lib/sesion.ts';
import IvaEnCosto from './IvaEnCosto.tsx';

export const dynamic = 'force-dynamic';

const fecha = (d: Date) => d.toLocaleString('es-AR', { hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' });

/** Ajustes → Precios e IVA (D-074): si el IVA de las compras va al costo y, al activarlo, el ajuste único de los costos. */
export default async function PreciosEIva() {
  const s = await sesionObligatoria();
  const e = await estadoIvaEnCosto(s);
  return (
    <main style={{ maxWidth: 900, margin: '0 auto', padding: 24 }}>
      <h1 style={{ fontFamily: 'Georgia, serif' }}>Precios e IVA</h1>
      <IvaEnCosto activo={e.activo} desde={e.desde ? fecha(e.desde) : null} candidatos={e.candidatos} porCondicion={e.porCondicion} />
    </main>
  );
}
