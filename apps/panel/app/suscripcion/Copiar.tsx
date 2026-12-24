'use client';
import { useState } from 'react';

/** Botón para copiar el alias o el CBU. */
export default function Copiar({ texto }: { texto: string }) {
  const [hecho, setHecho] = useState(false);
  return (
    <button
      type="button"
      onClick={() => { void navigator.clipboard?.writeText(texto).then(() => { setHecho(true); setTimeout(() => setHecho(false), 1500); }); }}
      style={{ marginLeft: 8, background: 'none', border: '1px solid #d3e6de', borderRadius: 6, padding: '2px 8px', color: '#1c9764', cursor: 'pointer', font: 'inherit', fontSize: 12 }}
    >
      {hecho ? 'Copiado' : 'Copiar'}
    </button>
  );
}
