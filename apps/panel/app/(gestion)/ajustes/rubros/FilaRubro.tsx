'use client';
import { useState } from 'react';
import { boton, botonSecundario, campo } from '../../../../lib/estilos.ts';
import { BotonEditar } from '../../Edicion.tsx';
import { archivarRubroAccion, renombrarRubroAccion } from './acciones.ts';

/** Un rubro en solo lectura; «✏️ Editar» deja renombrarlo o archivarlo (D-043). */
export default function FilaRubro({ r }: { r: { id: string; nombre: string; nivel: number; productos: number; activo: boolean } }) {
  const [editando, setEditando] = useState(false);
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 0', paddingLeft: r.nivel * 22, opacity: r.activo ? 1 : 0.55, flexWrap: 'wrap' }}>
      {editando ? (
        <form action={async (f) => { await renombrarRubroAccion(f); setEditando(false); }} style={{ display: 'flex', gap: 6, flex: 1 }}>
          <input type="hidden" name="id" value={r.id} />
          <input name="nombre" defaultValue={r.nombre} autoFocus style={{ ...campo, marginTop: 0 }} />
          <button type="submit" style={boton}>Guardar</button>
          <button type="button" style={botonSecundario} onClick={() => setEditando(false)}>Cancelar</button>
        </form>
      ) : (
        <span style={{ flex: 1 }}>{r.nombre}{!r.activo && ' (archivado)'}</span>
      )}
      <span style={{ fontSize: 12, color: '#5c6d66', minWidth: 70 }}>{r.productos} prod.</span>
      {editando ? (
        <form action={async (f) => { await archivarRubroAccion(f); setEditando(false); }}>
          <input type="hidden" name="id" value={r.id} />
          <input type="hidden" name="activo" value={String(!r.activo)} />
          <button type="submit" style={botonSecundario}>{r.activo ? 'Archivar' : 'Restaurar'}</button>
        </form>
      ) : (
        <BotonEditar onClick={() => setEditando(true)} estilo={{ padding: '4px 10px', fontSize: 13 }} />
      )}
    </div>
  );
}
