import Link from 'next/link';
import type { ReactNode } from 'react';
import { sesionParaSuscripcion } from '../../lib/sesion.ts';
import { salirAccion } from '../ingresar/acciones.ts';
import PieMarca from '../PieMarca.tsx';

export const dynamic = 'force-dynamic';

// «Mi suscripción» va fuera del menú del sistema (D-107): un comercio suspendido entra solo acá, para pagar.
export default async function Suscripcion({ children }: { children: ReactNode }) {
  const { sesion, suspendido } = await sesionParaSuscripcion();
  return (
    <div>
      <nav style={{ display: 'flex', gap: 16, alignItems: 'center', padding: '8px 24px', background: '#fff', borderBottom: '1px solid #d3e6de' }}>
        <b style={{ fontFamily: 'Georgia, serif' }}>{sesion.comercio}</b>
        {!suspendido && <Link href="/panel" style={{ color: '#1c9764', textDecoration: 'none', fontWeight: 600 }}>← Volver al sistema</Link>}
        <span style={{ flex: 1 }} />
        <form action={salirAccion}><button type="submit" style={{ background: 'none', border: '1px solid #d3e6de', borderRadius: 8, padding: '4px 10px', cursor: 'pointer', font: 'inherit' }}>Salir</button></form>
      </nav>
      {children}
      <PieMarca />
    </div>
  );
}
