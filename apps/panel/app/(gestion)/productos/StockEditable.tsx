'use client';
import { useState, useTransition, type KeyboardEvent } from 'react';
import { estadoStock, formatearCantidad } from '../../../../../packages/dominio/src/index.ts';
import { error as estiloError, tarjeta } from '../../../lib/estilos.ts';
import { fijarStockAccion } from './acciones.ts';

type Campo = 'stock' | 'ideal' | 'minimo';
const TITULOS: [Campo, string, string][] = [
  ['stock', 'Stock actual', 'Se registra un ajuste por la diferencia'],
  ['ideal', 'Stock ideal', 'Para armar compras y producción'],
  ['minimo', 'Stock mínimo', 'Avisa si baja de acá'],
];
const sinCeros = (n: string) => formatearCantidad(n);

/**
 * Stock actual, ideal y mínimo uno al lado del otro y editables ahí mismo (D-082). Se guarda al salir del campo o con
 * Enter; Escape vuelve al valor anterior. El stock actual no se pisa: el servidor registra un ajuste por la diferencia.
 */
export default function StockEditable({ productoId, stock, ideal, minimo, unidad }: { productoId: string; stock: string; ideal: string; minimo: string; unidad: string }) {
  const [valores, setValores] = useState<Record<Campo, string>>({ stock, ideal, minimo });
  const [texto, setTexto] = useState<Record<Campo, string>>({ stock: sinCeros(stock), ideal: sinCeros(ideal), minimo: sinCeros(minimo) });
  const [msg, setMsg] = useState<string | null>(null);
  const [ok, setOk] = useState<Campo | null>(null);
  const [pend, iniciar] = useTransition();
  const est = estadoStock(valores.stock, valores.minimo);

  const guardar = (k: Campo) => {
    const t = texto[k].trim();
    if (t === '' || t === sinCeros(valores[k])) { setTexto((x) => ({ ...x, [k]: sinCeros(valores[k]) })); return; }
    iniciar(async () => {
      setMsg(null); setOk(null);
      const r = await fijarStockAccion(productoId, { [k]: t });
      if (r.error || !r.valores) { setMsg(r.error ?? 'No se pudo guardar'); setTexto((x) => ({ ...x, [k]: sinCeros(valores[k]) })); return; }
      const v = r.valores;
      setValores({ stock: v.stock, ideal: v.ideal, minimo: v.minimo });
      setTexto((x) => ({ ...x, [k]: sinCeros(v[k]) }));
      setOk(k);
    });
  };
  const tecla = (k: Campo) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); }
    if (e.key === 'Escape') { setTexto((x) => ({ ...x, [k]: sinCeros(valores[k]) })); }
  };

  return (
    <div style={{ marginBottom: 10 }}>
      {msg && <div style={estiloError}>{msg}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
        {TITULOS.map(([k, titulo, ayuda]) => {
          const alerta = k === 'stock' && est !== 'normal';
          return (
            <label key={k} style={{ ...tarjeta, marginBottom: 0, padding: 12, display: 'block', borderColor: alerta ? '#e9b48f' : undefined }}>
              <div style={{ fontSize: 12, color: '#5c6d66' }}>{titulo} {ok === k && <span style={{ color: '#1c9764' }}>✓ guardado</span>}</div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                <input
                  aria-label={titulo} inputMode="decimal" disabled={pend} value={texto[k]}
                  onChange={(e) => setTexto((x) => ({ ...x, [k]: e.target.value }))} onBlur={() => guardar(k)} onKeyDown={tecla(k)}
                  style={{ width: '100%', minWidth: 0, fontSize: 18, fontWeight: 700, border: '1px solid #d3e6de', borderRadius: 8, padding: '4px 8px', fontFamily: 'inherit', color: alerta ? '#b4571a' : undefined }}
                />
                <span style={{ fontSize: 12, color: '#5c6d66' }}>{unidad}</span>
              </div>
              <div style={{ fontSize: 11, color: alerta ? '#b4571a' : '#5c6d66', marginTop: 4 }}>
                {alerta ? (est === 'negativo' ? 'Stock negativo' : 'Bajo el mínimo') : ayuda}
              </div>
            </label>
          );
        })}
      </div>
    </div>
  );
}
