import Link from 'next/link';
import { notFound } from 'next/navigation';
import { aviso, boton, botonSecundario, campo, error, tarjeta } from '../../../../lib/estilos.ts';
import { verConsulta } from '../../../../lib/soporte.ts';
import { sesionObligatoria } from '../../../../lib/sesion.ts';
import Conversacion from '../../../Conversacion.tsx';
import { fechaHora } from '../../../plataforma/formato.ts';
import { cerrarConsultaAccion, escribirAccion } from '../acciones.ts';
import { ESTADO_CONSULTA } from '../estados.ts';

export const dynamic = 'force-dynamic';

export default async function ConsultaSoporte({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const s = await sesionObligatoria();
  const { id } = await params;
  const q = await searchParams;
  const r = await verConsulta(s, id);
  if (!r) notFound();
  const c = r.consulta;
  return (
    <main style={{ maxWidth: 680, margin: '0 auto', padding: 24 }}>
      <p><Link href="/soporte" style={{ color: '#1c9764' }}>← Soporte</Link></p>
      <h1 style={{ fontFamily: 'Georgia, serif', marginBottom: 4 }}>{c.asunto}</h1>
      <p style={{ marginTop: 0, color: '#5c6d66', fontSize: 14 }}>
        {c.autor} · {fechaHora(c.creadoEn)} · <b style={{ color: ESTADO_CONSULTA[c.estado].color }}>{ESTADO_CONSULTA[c.estado].nombre}</b>
      </p>
      {q.ok && <div style={aviso}>{q.ok}</div>}
      {q.error && <div style={error}>{q.error}</div>}
      <Conversacion mensajes={r.mensajes} propioEsPlataforma={false} />
      <form action={escribirAccion} style={tarjeta}>
        <input type="hidden" name="id" value={c.id} />
        <label style={{ fontSize: 13, color: '#5c6d66' }}>{c.estado === 'cerrada' ? 'Escribir de nuevo (la consulta se vuelve a abrir)' : 'Agregar un mensaje'}
          <textarea name="texto" required maxLength={5000} rows={4} style={campo} />
        </label>
        <div style={{ marginTop: 10 }}><button style={boton}>Enviar</button></div>
      </form>
      {c.estado !== 'cerrada' && (
        <form action={cerrarConsultaAccion}>
          <input type="hidden" name="id" value={c.id} />
          <button style={botonSecundario}>Ya está resuelta: cerrar</button>
        </form>
      )}
    </main>
  );
}
