import Link from 'next/link';
import { tarjeta } from '../../../lib/estilos.ts';
import { consultasPlataforma } from '../../../lib/plataforma.ts';
import { sesionObligatoria } from '../../../lib/sesion.ts';
import { ESTADO_CONSULTA } from '../../(gestion)/soporte/estados.ts';
import { fechaHora } from '../formato.ts';

export const dynamic = 'force-dynamic';

export default async function Consultas({ searchParams }: { searchParams: Promise<{ ver?: string }> }) {
  const s = await sesionObligatoria();
  const { ver } = await searchParams;
  const todas = await consultasPlataforma(s);
  const verTodas = ver === 'todas';
  const lista = verTodas ? todas : todas.filter((q) => q.estado !== 'cerrada');
  return (
    <main style={{ maxWidth: 860, margin: '0 auto', padding: 24 }}>
      <h1 style={{ fontFamily: 'Georgia, serif' }}>Consultas de soporte</h1>
      <p style={{ fontSize: 13 }}>
        {verTodas ? <Link href="/plataforma/consultas" style={{ color: '#1c9764' }}>Ver solo las pendientes</Link> : <Link href="/plataforma/consultas?ver=todas" style={{ color: '#1c9764' }}>Ver también las cerradas ({todas.length - lista.length})</Link>}
      </p>
      {lista.length === 0 && <div style={tarjeta}>No hay consultas {verTodas ? '' : 'pendientes'}.</div>}
      {lista.map((q) => (
        <Link key={q.id} href={`/plataforma/consultas/${q.id}`} style={{ ...tarjeta, display: 'block', color: 'inherit', textDecoration: 'none', borderColor: q.sinLeer > 0 ? '#e0663a' : '#d3e6de' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <b>{q.asunto}</b>
            <span style={{ fontSize: 12, color: ESTADO_CONSULTA[q.estado].color }}>{ESTADO_CONSULTA[q.estado].nombre}{q.sinLeer > 0 && ` · ${q.sinLeer} sin leer`}</span>
          </div>
          <div style={{ fontSize: 13, color: '#5c6d66' }}>{q.comercio} ({q.slug}) · {q.autor} · {q.mensajes} mensaje{q.mensajes === 1 ? '' : 's'} · {fechaHora(q.actualizadaEn)}</div>
        </Link>
      ))}
    </main>
  );
}
