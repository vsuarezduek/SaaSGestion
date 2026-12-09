'use client';
import { useState, useTransition } from 'react';
import { boton, botonSecundario, campo, error as estiloError, tarjeta } from '../../lib/estilos.ts';
import { agregarComentarioAccion, editarComentarioAccion, eliminarComentarioAccion } from './comentarios-acciones.ts';

export interface FilaComentario { id: string; texto: string; usuario: string; fecha: string; editado: string | null }

/** Comentarios de un cliente o proveedor (D-055): agregar, editar y eliminar, con fecha y usuario. */
export default function Comentarios({ tipo, personaId, filas }: { tipo: 'cliente' | 'proveedor'; personaId: string; filas: FilaComentario[] }) {
  const [nuevo, setNuevo] = useState('');
  const [editando, setEditando] = useState<string | null>(null);
  const [texto, setTexto] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [pend, iniciar] = useTransition();
  const correr = (fn: () => Promise<{ error?: string }>, despues: () => void) => iniciar(async () => {
    setMsg(null);
    const r = await fn();
    if (r.error) setMsg(r.error); else despues();
  });
  return (
    <div style={tarjeta}>
      <b>Comentarios ({filas.length})</b>
      {msg && <div style={{ ...estiloError, marginTop: 8 }}>{msg}</div>}
      <div style={{ display: 'flex', gap: 8, margin: '8px 0', alignItems: 'flex-start' }}>
        <textarea style={{ ...campo, marginTop: 0, minHeight: 40 }} value={nuevo} maxLength={1000} placeholder="Agregar un comentario" onChange={(e) => setNuevo(e.target.value)} />
        <button type="button" style={boton} disabled={pend || nuevo.trim() === ''} onClick={() => correr(() => agregarComentarioAccion(tipo, personaId, nuevo), () => setNuevo(''))}>Agregar</button>
      </div>
      {filas.map((f) => (
        <div key={f.id} style={{ padding: '8px 0', borderTop: '1px solid #e6efeb', fontSize: 14 }}>
          {editando === f.id ? (
            <>
              <textarea style={{ ...campo, marginTop: 0, minHeight: 40 }} value={texto} maxLength={1000} onChange={(e) => setTexto(e.target.value)} />
              <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                <button type="button" style={boton} disabled={pend || texto.trim() === ''} onClick={() => correr(() => editarComentarioAccion(tipo, personaId, f.id, texto), () => setEditando(null))}>Guardar</button>
                <button type="button" style={botonSecundario} disabled={pend} onClick={() => setEditando(null)}>Cancelar</button>
              </div>
            </>
          ) : (
            <>
              <div style={{ whiteSpace: 'pre-wrap' }}>{f.texto}</div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 12, color: '#5c6d66', marginTop: 2 }}>
                <span style={{ flex: 1 }}>{f.fecha}{f.usuario ? ` · ${f.usuario}` : ''}{f.editado ? ` · editado ${f.editado}` : ''}</span>
                <button type="button" style={{ background: 'none', border: 0, color: '#1c9764', cursor: 'pointer', font: 'inherit' }} disabled={pend} onClick={() => { setEditando(f.id); setTexto(f.texto); }}>Editar</button>
                <button type="button" style={{ background: 'none', border: 0, color: '#b4571a', cursor: 'pointer', font: 'inherit' }} disabled={pend}
                  onClick={() => { if (window.confirm('¿Eliminar este comentario?')) correr(() => eliminarComentarioAccion(tipo, personaId, f.id), () => {}); }}>Eliminar</button>
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
