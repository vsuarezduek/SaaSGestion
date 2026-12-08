import Link from 'next/link';
import { tarjeta } from '../../../../lib/estilos.ts';
import { listarRevendedores, obtenerConfigRevendedores } from '../../../../lib/revendedores.ts';
import { sesionObligatoria } from '../../../../lib/sesion.ts';
import { aCentavos, formatearPesos } from '../../../../../../packages/dominio/src/index.ts';
import FormRevendedores from './FormRevendedores.tsx';

export const dynamic = 'force-dynamic';

/** Ajustes → Revendedores (D-047): cómo se calcula y cuándo se acredita la comisión, y la lista de revendedores con lo que se les debe. */
export default async function Revendedores() {
  const s = await sesionObligatoria();
  const [config, lista] = await Promise.all([obtenerConfigRevendedores(s), listarRevendedores(s)]);
  return (
    <main style={{ maxWidth: 900, margin: '0 auto', padding: 24 }}>
      <h1 style={{ fontFamily: 'Georgia, serif' }}>Revendedores</h1>
      <p style={{ color: '#5c6d66', fontSize: 14 }}>
        Un revendedor es un proveedor que vende por el comercio y cobra un % de comisión. Se marca en su ficha («Es revendedor») y se elige al cargar la venta.
        La comisión queda en su cuenta corriente (lo que le debemos) y se le paga con una orden de pago.
      </p>
      <FormRevendedores inicial={config} />
      <div style={tarjeta}>
        <b>Revendedores ({lista.length})</b>
        {lista.map((r) => (
          <Link key={r.id} href={`/proveedores/${r.id}`} style={{ display: 'flex', gap: 8, padding: '7px 4px', borderBottom: '1px solid #d3e6de', fontSize: 14, color: 'inherit', textDecoration: 'none', opacity: r.activo ? 1 : 0.5 }}>
            <span style={{ flex: 1, color: '#1c9764' }}>{r.nombre}{r.activo ? '' : ' (archivado)'}</span>
            <span>{Number(r.pct)}%</span>
            <b style={{ minWidth: 120, textAlign: 'right' }}>{formatearPesos(aCentavos(r.saldo))}</b>
          </Link>
        ))}
        {lista.length === 0 && <div style={{ fontSize: 13, color: '#5c6d66', marginTop: 6 }}>Todavía no hay revendedores. Marcá «Es revendedor» en la ficha de un proveedor.</div>}
      </div>
    </main>
  );
}
