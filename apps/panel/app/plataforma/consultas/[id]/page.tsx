import Link from 'next/link';
import { notFound } from 'next/navigation';
import { aviso, boton, botonSecundario, campo, error, tarjeta } from '../../../../lib/estilos.ts';
import { consultaPlataforma } from '../../../../lib/plataforma.ts';
import { sesionObligatoria } from '../../../../lib/sesion.ts';
import { ESTADO_CONSULTA } from '../../../(gestion)/soporte/estados.ts';
import Conversacion from '../../../Conversacion.tsx';
import { estadoConsultaAccion, responderAccion } from '../../acciones.ts';
import { fechaHora } from '../../formato.ts';

export const dynamic = 'force-dynamic';

export default async function ConsultaPlataforma({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const s = await sesionObligatoria();
  const { id } = await params;
  const q = await searchParams;
  const r = await consultaPlataforma(s, id);
  if (!r) notFound();
  const c = r.consulta;
  return (
    <main style={{ maxWidth: 760, margin: '0 auto', padding: 24 }}>
      <p><Link href="/plataforma/consultas" style={{ color: '#1c9764' }}>← Consultas</Link></p>
      <h1 style={{ fontFamily: 'Georgia, serif', marginBottom: 4 }}>{c.asunto}</h1>
      <p style={{ marginTop: 0, color: '#5c6d66', fontSize: 14 }}>
        {c.comercio} ({c.slug}) · {c.autor} · desde {fechaHora(c.creadoEn)} · <b style={{ color: ESTADO_CONSULTA[c.estado].color }}>{ESTADO_CONSULTA[c.estado].nombre}</b>
      </p>
      {q.ok && <div style={aviso}>{q.ok}</div>}
      {q.error && <div style={error}>{q.error}</div>}
      <Conversacion mensajes={r.mensajes} propioEsPlataforma />
      <form action={responderAccion} style={tarjeta}>
        <input type="hidden" name="id" value={c.id} />
        <label style={{ fontSize: 13, color: '#5c6d66' }}>Responder (lo ve todo el comercio en Soporte)
          <textarea name="texto" required maxLength={5000} rows={5} style={campo} />
        </label>
        <div style={{ marginTop: 10 }}><button style={boton}>Enviar respuesta</button></div>
      </form>
      <form action={estadoConsultaAccion}>
        <input type="hidden" name="id" value={c.id} />
        {c.estado === 'cerrada'
          ? <button name="estado" value="abierta" style={botonSecundario}>Reabrir</button>
          : <button name="estado" value="cerrada" style={botonSecundario}>Cerrar consulta</button>}
      </form>
    </main>
  );
}
