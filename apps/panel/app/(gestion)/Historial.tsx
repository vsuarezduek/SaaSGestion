'use client';
// Botones ← y → de la barra (como en el prototipo): vuelven o avanzan a la pantalla anterior usando el historial del navegador.
// Cada entrada del historial lleva su número (sgIdx) para saber si hay adónde volver o avanzar y deshabilitar el botón si no.
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

const CLAVE = 'sg-historial';
interface Estado { actual: number; maximo: number }

function leer(): Estado {
  try { return JSON.parse(sessionStorage.getItem(CLAVE) ?? '') as Estado; } catch { return { actual: -1, maximo: -1 }; }
}

export default function Historial() {
  const ruta = usePathname();
  const [e, setE] = useState<Estado>({ actual: 0, maximo: 0 });
  useEffect(() => {
    const ubicar = () => {
      const previo = leer();
      const marcado = (window.history.state as { sgIdx?: number } | null)?.sgIdx;
      let actual: number; let maximo: number;
      if (typeof marcado === 'number') { actual = marcado; maximo = Math.max(previo.maximo, marcado); }
      else {
        actual = previo.actual + 1; maximo = actual;   // pantalla nueva: lo que estaba «adelante» se pierde, como en el navegador
        window.history.replaceState({ ...(window.history.state ?? {}), sgIdx: actual }, '');
      }
      const nuevo = { actual, maximo };
      sessionStorage.setItem(CLAVE, JSON.stringify(nuevo));
      setE(nuevo);
    };
    ubicar();
    window.addEventListener('popstate', ubicar);
    return () => window.removeEventListener('popstate', ubicar);
  }, [ruta]);
  const estilo = (activo: boolean) => ({
    border: '1px solid #d3e6de', background: '#fff', borderRadius: 8, padding: '2px 10px', fontSize: 16, lineHeight: '22px',
    color: activo ? '#1c9764' : '#b9c7c1', cursor: activo ? 'pointer' : 'default',
  });
  const atras = e.actual > 0;
  const adelante = e.actual < e.maximo;
  return (
    <span style={{ display: 'inline-flex', gap: 4 }}>
      <button type="button" style={estilo(atras)} disabled={!atras} onClick={() => window.history.back()} title="Atrás (Alt + ←)" aria-label="Atrás">←</button>
      <button type="button" style={estilo(adelante)} disabled={!adelante} onClick={() => window.history.forward()} title="Adelante (Alt + →)" aria-label="Adelante">→</button>
    </span>
  );
}
