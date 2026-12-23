import Link from 'next/link';
import { boton, campo, error, etiqueta, tarjeta } from '../../../lib/estilos.ts';
import { MARCA } from '../../../lib/marca.ts';
import { listarConsultas } from '../../../lib/soporte.ts';
import { sesionObligatoria } from '../../../lib/sesion.ts';
import { fechaHora } from '../../plataforma/formato.ts';
import { crearConsultaAccion } from './acciones.ts';
import { ESTADO_CONSULTA } from './estados.ts';

export const dynamic = 'force-dynamic';

export default async function Soporte({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const s = await sesionObligatoria();
  const q = await searchParams;
  const consultas = await listarConsultas(s);
  return (
    <main style={{ maxWidth: 680, margin: '0 auto', padding: 24 }}>
      <h1 style={{ fontFamily: 'Georgia, serif' }}>Soporte</h1>
      <p style={{ color: '#5c6d66', fontSize: 14, marginTop: 0 }}>
        ¿Algo no funciona, tenés una duda o una idea? Escribinos y te respondemos acá. También podés escribir a{' '}
        <a href={`mailto:${MARCA.contacto}`} style={{ color: '#1c9764' }}>{MARCA.contacto}</a>.
      </p>
      {q.error && <div style={error}>{q.error}</div>}
      <form action={crearConsultaAccion} style={tarjeta}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Nueva consulta</h2>
        <label style={etiqueta}>Asunto<input name="asunto" required maxLength={150} placeholder="Por ejemplo: no puedo cerrar la caja" style={campo} /></label>
        <label style={etiqueta}>Contanos qué pasa
          <textarea name="mensaje" required maxLength={5000} rows={6} placeholder="Qué estabas haciendo, en qué pantalla y qué esperabas que pasara." style={campo} />
        </label>
        <button style={boton}>Enviar consulta</button>
      </form>
      {consultas.length > 0 && <h2 style={{ fontSize: 16 }}>Consultas del comercio</h2>}
      {consultas.map((c) => (
        <Link key={c.id} href={`/soporte/${c.id}`} style={{ ...tarjeta, display: 'block', color: 'inherit', textDecoration: 'none', borderColor: c.sinLeer > 0 ? '#1c9764' : '#d3e6de' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <b>{c.asunto}</b>
            <span style={{ fontSize: 12, color: ESTADO_CONSULTA[c.estado].color }}>{c.sinLeer > 0 ? 'Respuesta nueva' : ESTADO_CONSULTA[c.estado].nombre}</span>
          </div>
          <div style={{ fontSize: 13, color: '#5c6d66' }}>{c.autor} · {fechaHora(c.actualizadaEn)}</div>
        </Link>
      ))}
    </main>
  );
}
