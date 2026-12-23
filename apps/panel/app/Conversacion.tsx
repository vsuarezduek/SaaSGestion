import type { MensajeConsulta } from '../lib/plataforma.ts';
import { fechaHora } from './plataforma/formato.ts';

/** Mensajes de una consulta de soporte. `propio` decide de qué lado va cada globo. */
export default function Conversacion({ mensajes, propioEsPlataforma }: { mensajes: MensajeConsulta[]; propioEsPlataforma: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
      {mensajes.map((m) => {
        const propio = m.dePlataforma === propioEsPlataforma;
        return (
          <div key={m.id} style={{ alignSelf: propio ? 'flex-end' : 'flex-start', maxWidth: '85%', background: m.dePlataforma ? '#e5f4ee' : '#fff', border: '1px solid #d3e6de', borderRadius: 12, padding: '10px 14px' }}>
            <div style={{ fontSize: 12, color: '#5c6d66', marginBottom: 4 }}><b>{m.autor}</b>{m.dePlataforma && !propioEsPlataforma && ' · Soporte'} · {fechaHora(m.creadoEn)}</div>
            <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.texto}</div>
          </div>
        );
      })}
    </div>
  );
}
