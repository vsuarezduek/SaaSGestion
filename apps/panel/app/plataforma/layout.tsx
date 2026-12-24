import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { consultasSinLeerPlataforma, esAdminPlataforma } from '../../lib/plataforma.ts';
import { sesionObligatoria } from '../../lib/sesion.ts';
import { pagosPorRevisar } from '../../lib/suscripcion.ts';
import PieMarca from '../PieMarca.tsx';
import { salirAccion } from '../ingresar/acciones.ts';

export const dynamic = 'force-dynamic';

// Solo para la administración de SaaS Gestión (D-105). Para cualquier otra sesión la sección no existe.
export default async function Plataforma({ children }: { children: ReactNode }) {
  const s = await sesionObligatoria();
  if (!(await esAdminPlataforma(s))) notFound();
  const [sinLeer, pagos] = await Promise.all([consultasSinLeerPlataforma(s), pagosPorRevisar(s)]);
  const enlace = { color: '#1c9764', textDecoration: 'none', fontWeight: 600 as const };
  return (
    <div>
      <nav style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px', alignItems: 'center', padding: '8px 24px', background: '#1d2b25', color: '#fff' }}>
        <b style={{ fontFamily: 'Georgia, serif' }}>SaaS Gestión · Plataforma</b>
        <Link href="/plataforma" style={{ ...enlace, color: '#9fe0c3' }}>Comercios</Link>
        <Link href="/plataforma/consultas" style={{ ...enlace, color: '#9fe0c3' }}>Consultas{sinLeer > 0 && <Globo n={sinLeer} />}</Link>
        <Link href="/plataforma/comunicados" style={{ ...enlace, color: '#9fe0c3' }}>Comunicados</Link>
        <Link href="/plataforma/pagos" style={{ ...enlace, color: '#9fe0c3' }}>Pagos{pagos > 0 && <Globo n={pagos} />}</Link>
        <span style={{ flex: 1 }} />
        <Link href="/ajustes/correo" style={{ ...enlace, color: '#fff', fontWeight: 400 }} title="Casilla que manda los avisos de altas y consultas">Correo de avisos</Link>
        <Link href="/cuenta" style={{ ...enlace, color: '#fff', fontWeight: 400 }}>Mi cuenta</Link>
        <form action={salirAccion}><button type="submit" style={{ background: 'none', border: '1px solid #5c6d66', color: '#fff', borderRadius: 8, padding: '4px 10px', cursor: 'pointer', font: 'inherit' }}>Salir</button></form>
      </nav>
      {children}
      <PieMarca />
    </div>
  );
}

function Globo({ n }: { n: number }) {
  return <span style={{ marginLeft: 6, background: '#e0663a', color: '#fff', borderRadius: 10, padding: '0 7px', fontSize: 12 }}>{n}</span>;
}
