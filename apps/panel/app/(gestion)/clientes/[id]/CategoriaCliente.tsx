'use client';
import { useState, useTransition } from 'react';
import { campo, error as estiloError, tarjeta } from '../../../../lib/estilos.ts';
import { cambiarCategoriaClienteAccion } from '../../personas.ts';

export interface OpcionCategoria { id: string; nombre: string; descuento: number; cuentaCorriente: boolean; ventaACosto: boolean; lista: string }

const chip = (bien: boolean) => ({ fontSize: 12, padding: '3px 9px', borderRadius: 999, background: bien ? '#d9f1e6' : '#eef1f0', color: bien ? '#1c9764' : '#5c6d66', fontWeight: 600 } as const);

/**
 * La categoría del cliente a la vista y modificable al toque, con lo que implica: descuento automático,
 * cuenta corriente, lista de precios y venta a costo. Se guarda al elegir (el servidor valida el permiso).
 */
export default function CategoriaCliente({ clienteId, categoriaId, categorias }: { clienteId: string; categoriaId: string; categorias: OpcionCategoria[] }) {
  const [actual, setActual] = useState(categoriaId);
  const [msg, setMsg] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [pend, iniciar] = useTransition();
  const cat = categorias.find((c) => c.id === actual);
  const cambiar = (nueva: string) => {
    const anterior = actual;
    setActual(nueva); setMsg(null); setOk(false);
    iniciar(async () => {
      const r = await cambiarCategoriaClienteAccion(clienteId, nueva || null);
      if (r.error) { setMsg(r.error); setActual(anterior); } else setOk(true);
    });
  };
  return (
    <div style={tarjeta}>
      {msg && <div style={estiloError}>{msg}</div>}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <b>Categoría</b>
        <select aria-label="Categoría del cliente" value={actual} disabled={pend} onChange={(e) => cambiar(e.target.value)} style={{ ...campo, marginTop: 0, width: 'auto', minWidth: 200 }}>
          <option value="">Sin categoría</option>
          {categorias.map((c) => (<option key={c.id} value={c.id}>{c.nombre}</option>))}
        </select>
        {pend && <span style={{ fontSize: 12, color: '#5c6d66' }}>Guardando…</span>}
        {ok && !pend && <span style={{ fontSize: 12, color: '#1c9764' }}>Guardado</span>}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
        <span style={chip(!!cat?.descuento)}>{cat?.descuento ? `Descuento ${cat.descuento}%` : 'Sin descuento'}</span>
        <span style={chip(!!cat?.cuentaCorriente)}>{cat?.cuentaCorriente ? 'Cuenta corriente habilitada' : 'Sin cuenta corriente'}</span>
        {cat?.lista && <span style={chip(false)}>Lista {cat.lista}</span>}
        {cat?.ventaACosto && <span style={chip(true)}>Vende a costo</span>}
      </div>
    </div>
  );
}
