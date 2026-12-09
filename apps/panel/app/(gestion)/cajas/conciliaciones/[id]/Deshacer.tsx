'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { botonSecundario, campo, error as estiloError, etiqueta, tarjeta } from '../../../../../lib/estilos.ts';
import { deshacerConciliacionAccion } from '../../conciliaciones-acciones.ts';

/** Deshacer: revierte la diferencia y el traspaso, y los movimientos vuelven a quedar pendientes. */
export default function Deshacer({ id }: { id: string }) {
  const router = useRouter();
  const [motivo, setMotivo] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [pend, iniciar] = useTransition();
  const deshacer = () => iniciar(async () => {
    const r = await deshacerConciliacionAccion(id, motivo);
    if (r.error) { setMsg(r.error); return; }
    router.refresh();
  });
  return (
    <div style={tarjeta}>
      {msg && <div style={estiloError}>{msg}</div>}
      <b>Deshacer la conciliación</b>
      <div style={{ fontSize: 12, color: '#5c6d66' }}>Revierte la diferencia y el traspaso a la caja destino; los movimientos vuelven a quedar pendientes.</div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginTop: 6 }}>
        <label style={{ ...etiqueta, flex: '1 1 260px', marginBottom: 0 }}>Motivo
          <input style={campo} value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} />
        </label>
        <button type="button" style={botonSecundario} disabled={pend} onClick={deshacer}>{pend ? 'Deshaciendo…' : 'Deshacer'}</button>
      </div>
    </div>
  );
}
