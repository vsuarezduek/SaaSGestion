'use client';
import { useState, useTransition } from 'react';
import { boton, error as estiloError } from '../../../../lib/estilos.ts';
import { emitirEnArcaAccion } from '../acciones.ts';

export default function EmitirArca({ id, texto }: { id: string; texto: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [pend, iniciar] = useTransition();
  return (
    <>
      {msg && <div style={{ ...estiloError, marginTop: 8 }}>{msg}</div>}
      <button type="button" style={{ ...boton, marginTop: 8 }} disabled={pend}
        onClick={() => iniciar(async () => { const r = await emitirEnArcaAccion(id); setMsg(r.error ?? null); })}>
        {pend ? 'Pidiendo el CAE a ARCA…' : texto}
      </button>
    </>
  );
}
