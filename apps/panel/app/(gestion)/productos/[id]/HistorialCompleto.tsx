'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Seccion } from '../../Orden.tsx';
import { tarjeta } from '../../../../lib/estilos.ts';

export interface FilaHistorial { clave: string; fecha: string; clase: 'venta' | 'compra' | 'stock' | 'precio' | 'dato'; titulo: string; detalle: string; usuario: string | null; origen: string | null; enlace: string | null; anulado: boolean }

const FILTROS: [string, string, (f: FilaHistorial) => boolean][] = [
  ['todo', 'Todo', () => true],
  ['ventas', 'Ventas', (f) => f.clase === 'venta'],
  ['compras', 'Compras', (f) => f.clase === 'compra'],
  ['stock', 'Stock', (f) => f.clase === 'stock' || f.clase === 'venta' || f.clase === 'compra'],
  ['precios', 'Precios', (f) => f.clase === 'precio'],
  ['datos', 'Datos', (f) => f.clase === 'dato'],
];
const COLOR: Record<FilaHistorial['clase'], string> = { venta: '#1c9764', compra: '#2f6fb0', stock: '#8a6d00', precio: '#b4571a', dato: '#5c6d66' };

/** Historial completo del producto (D-054), con filtros. Los datos llegan ya armados del servidor. */
export default function HistorialCompleto({ filas }: { filas: FilaHistorial[] }) {
  const [filtro, setFiltro] = useState('todo');
  const ver = filas.filter(FILTROS.find((f) => f[0] === filtro)![2]);
  return (
    <Seccion titulo={`Historial del producto (${filas.length})`} estilo={tarjeta}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '4px 0 10px' }}>
        {FILTROS.map(([k, t]) => (
          <button key={k} type="button" onClick={() => setFiltro(k)}
            style={{ border: '1px solid #d3e6de', borderRadius: 14, padding: '4px 10px', font: 'inherit', fontSize: 13, cursor: 'pointer', background: filtro === k ? '#1c9764' : '#fff', color: filtro === k ? '#fff' : '#1c9764' }}>{t}</button>
        ))}
      </div>
      {ver.length === 0 && <p style={{ fontSize: 13, color: '#5c6d66' }}>No hay movimientos para mostrar.</p>}
      {ver.map((f) => (
        <div key={f.clave} style={{ display: 'flex', gap: 10, padding: '6px 0', borderBottom: '1px solid #e6efeb', fontSize: 13, opacity: f.anulado ? 0.5 : 1 }}>
          <span style={{ width: 4, borderRadius: 2, background: COLOR[f.clase], flex: '0 0 4px' }} />
          <span style={{ color: '#5c6d66', flex: '0 0 118px' }}>{f.fecha}</span>
          <span style={{ flex: 1 }}>
            <b>{f.enlace ? <Link href={f.enlace} style={{ color: '#1c9764' }}>{f.titulo}</Link> : f.titulo}</b>{f.anulado ? ' (anulado)' : ''}
            <div>{f.detalle}</div>
            <div style={{ color: '#5c6d66', fontSize: 12 }}>{[f.usuario, f.origen].filter(Boolean).join(' · ')}</div>
          </span>
        </div>
      ))}
    </Seccion>
  );
}
