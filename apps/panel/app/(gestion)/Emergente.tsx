'use client';
import { useEffect, useRef, type ReactNode } from 'react';

/**
 * Ventana emergente genérica (como los modales del prototipo): fondo oscuro, se cierra con Escape,
 * con la ✕ o tocando afuera. El contenido decide sus propios botones.
 */
export default function Emergente({ titulo, onCerrar, children, ancho = 560 }: { titulo: string; onCerrar: () => void; children: ReactNode; ancho?: number }) {
  const cerrarRef = useRef(onCerrar);
  cerrarRef.current = onCerrar;
  const caja = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    caja.current?.querySelector<HTMLElement>('input, select, textarea')?.focus();
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') cerrarRef.current(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  return (
    <div role="dialog" aria-modal="true" aria-label={titulo} onClick={onCerrar}
      style={{ position: 'fixed', inset: 0, background: 'rgba(20,40,32,.45)', zIndex: 50, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '6vh 12px', overflowY: 'auto' }}>
      <div ref={caja} onClick={(e) => e.stopPropagation()}
        style={{ background: '#fff', borderRadius: 12, padding: 18, width: '100%', maxWidth: ancho, boxShadow: '0 10px 40px rgba(0,0,0,.2)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <b style={{ fontSize: 17, flex: 1 }}>{titulo}</b>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" style={{ border: 0, background: 'transparent', fontSize: 20, cursor: 'pointer', color: '#5c6d66' }}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}
