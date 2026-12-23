import { tarjeta } from '../../../lib/estilos.ts';
import { TIPOS_COMUNICADO } from '../../../lib/plataforma.ts';
import { listarComunicados, marcarComunicadosLeidos } from '../../../lib/soporte.ts';
import { sesionObligatoria } from '../../../lib/sesion.ts';
import { fecha } from '../../plataforma/formato.ts';

export const dynamic = 'force-dynamic';

// Comunicados de SaaS Gestión (D-105). Al abrir la página quedan leídos para este usuario; los nuevos se marcan.
export default async function Novedades() {
  const s = await sesionObligatoria();
  const lista = await listarComunicados(s);
  if (lista.some((c) => !c.leido)) await marcarComunicadosLeidos(s);
  return (
    <main style={{ maxWidth: 680, margin: '0 auto', padding: 24 }}>
      <h1 style={{ fontFamily: 'Georgia, serif' }}>Novedades</h1>
      <p style={{ color: '#5c6d66', fontSize: 14, marginTop: 0 }}>Actualizaciones del sistema e información importante de SaaS Gestión.</p>
      {lista.length === 0 && <div style={tarjeta}>Todavía no hay comunicados.</div>}
      {lista.map((c) => (
        <article key={c.id} style={{ ...tarjeta, borderColor: c.tipo === 'importante' ? '#e0a37f' : !c.leido ? '#1c9764' : '#d3e6de' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <b>{!c.leido && <span style={{ color: '#1c9764' }}>● </span>}{c.titulo}</b>
            <span style={{ fontSize: 12, color: c.tipo === 'importante' ? '#b4571a' : '#5c6d66' }}>{TIPOS_COMUNICADO[c.tipo]}{c.soloParaMi && ' · para tu comercio'} · {fecha(c.publicadoEn)}</span>
          </div>
          <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 14, marginTop: 8 }}>{c.cuerpo}</div>
        </article>
      ))}
    </main>
  );
}
