'use client';
// Lista que se reordena con ↑↓ (pedidos de clientes y lista de producción del Inicio, D-076 y D-077).
// Cambia el orden en pantalla al instante y lo guarda en el servidor sin volver a cargar la página; si falla, vuelve atrás.
import { useEffect, useState, useTransition, type ReactNode } from 'react';
import { moverPedidoAccion, moverProduccionAccion } from './acciones.ts';

const flecha = (activo: boolean) => ({
  border: '1px solid #d3e6de', background: '#fff', borderRadius: 6, width: 26, height: 22, padding: 0, fontSize: 12, lineHeight: '20px',
  color: activo ? '#1c9764' : '#c9d6d0', cursor: activo ? 'pointer' : 'default',
});

export default function Ordenable({ tipo, items }: { tipo: 'pedido' | 'produccion'; items: { id: string; fila: ReactNode }[] }) {
  const [orden, setOrden] = useState(items.map((i) => i.id));
  const [msg, setMsg] = useState<string | null>(null);
  const [, iniciar] = useTransition();
  useEffect(() => { setOrden(items.map((i) => i.id)); }, [items]);
  const porId = new Map(items.map((i) => [i.id, i.fila]));
  const mover = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= orden.length) return;
    const antes = orden;
    const nuevo = [...orden];
    [nuevo[i], nuevo[j]] = [nuevo[j]!, nuevo[i]!];
    setOrden(nuevo);
    setMsg(null);
    iniciar(async () => {
      const accion = tipo === 'pedido' ? moverPedidoAccion : moverProduccionAccion;
      const r = await accion(antes[i]!, d < 0 ? 'arriba' : 'abajo');
      if (r.error) { setOrden(antes); setMsg(r.error); }
    });
  };
  return (
    <>
      {msg && <div style={{ color: '#b4571a', fontSize: 13 }}>{msg}</div>}
      {orden.map((id, i) => (
        <div key={id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <button type="button" style={flecha(i > 0)} disabled={i === 0} onClick={() => mover(i, -1)} aria-label="Subir" title="Subir">▲</button>
            <button type="button" style={flecha(i < orden.length - 1)} disabled={i === orden.length - 1} onClick={() => mover(i, 1)} aria-label="Bajar" title="Bajar">▼</button>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>{porId.get(id)}</div>
        </div>
      ))}
    </>
  );
}
