'use client';
import { useMemo, useState, useTransition } from 'react';
import { aCentavos, formatearPesos } from '../../../../../../packages/dominio/src/index.ts';
import type { CandidatoIvaEnCosto } from '../../../../lib/ivaEnCosto.ts';
import { boton, botonSecundario, error as estiloError, tarjeta } from '../../../../lib/estilos.ts';
import { activarIvaEnCostoAccion, desactivarIvaEnCostoAccion } from './acciones.ts';

const gris = { fontSize: 13, color: '#5c6d66' } as const;
const celda = { padding: '5px 6px', borderBottom: '1px solid #d3e6de', fontSize: 13 } as const;
const COMPROBANTE: Record<string, string> = { factura_a: 'Factura A', factura_b: 'Factura B', remito: 'Remito', sin_comprobante: 'Sin comprobante' };
const $ = (n: string) => formatearPesos(aCentavos(n));

export default function IvaEnCosto({ activo, desde, candidatos, porCondicion = false }: { activo: boolean; desde: string | null; candidatos: CandidatoIvaEnCosto[]; porCondicion?: boolean }) {
  const [elegidos, setElegidos] = useState<Set<string>>(() => new Set(candidatos.filter((c) => c.propuesto).map((c) => c.id)));
  const [filtro, setFiltro] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [pend, iniciar] = useTransition();
  const porProveedor = useMemo(() => {
    const m = new Map<string, CandidatoIvaEnCosto[]>();
    const f = filtro.trim().toLowerCase();
    for (const c of candidatos) {
      if (f && !`${c.nombre} ${c.codigo ?? ''} ${c.proveedor ?? ''}`.toLowerCase().includes(f)) continue;
      const k = c.proveedor ?? 'Sin proveedor';
      m.set(k, [...(m.get(k) ?? []), c]);
    }
    return [...m.entries()];
  }, [candidatos, filtro]);
  const cambiar = (ids: string[], si: boolean) => setElegidos((s) => { const n = new Set(s); for (const i of ids) { if (si) n.add(i); else n.delete(i); } return n; });

  if (activo) {
    return (
      <div style={tarjeta}>
        <b>El IVA de las compras está en el costo</b>{desde && <span style={gris}> · desde {desde}</span>}
        <p style={gris}>
          El precio de venta es costo × (1 + utilidad), sin sumar IVA encima. En una compra con factura A, el costo que queda en el producto
          es el costo con el IVA; la factura B se carga con el costo final, IVA incluido. La rentabilidad de Estadísticas es precio cobrado − costo. La alícuota de cada producto se sigue usando para los comprobantes.
        </p>
        {msg && <div style={estiloError}>{msg}</div>}
        {porCondicion ? <p style={gris}>Como el comercio es monotributista o exento (Ajustes → Empresa), el IVA va siempre al costo.</p> : <button type="button" style={botonSecundario} disabled={pend} onClick={() => {
          if (!window.confirm('¿Volver a sumar el IVA al precio? Los costos no se revierten: quedan como están.')) return;
          iniciar(async () => { const r = await desactivarIvaEnCostoAccion(); if (r.error) setMsg(r.error); });
        }}>Volver a sumar el IVA al precio</button>}
      </div>
    );
  }

  return (
    <>
      <div style={tarjeta}>
        <b>{porCondicion ? 'Ajuste único de los costos' : 'Sumar el IVA de las compras al costo'}</b>
        {porCondicion && <p style={{ ...gris, color: '#1c9764', fontWeight: 600 }}>Como el comercio es monotributista o exento, el IVA ya va al costo: la rentabilidad se calcula sobre el costo tal cual, sin sumar IVA al precio. Falta solo, una vez, sumar el IVA al costo de los productos que lo tienen cargado sin IVA (los de factura A).</p>}
        <p style={gris}>
          Para un comercio que no toma el IVA de sus compras como crédito fiscal (por ejemplo, monotributo). Al activarlo:
        </p>
        <ul style={{ ...gris, marginTop: 0 }}>
          <li>El precio de venta pasa a ser costo × (1 + utilidad): ya no se suma el IVA. <b>Los precios no cambian</b>; la utilidad que se muestra sube.</li>
          <li>Las compras con factura A dejan en el producto el costo con el IVA integrado. La factura B se carga con el costo final (IVA incluido): no se divide ni se suma.</li>
          <li>Ahora, una sola vez, a los productos tildados abajo se les suma el IVA al costo (sin tocar el precio). De entrada están tildados los que tienen su última compra con factura A; tildá también los de los proveedores que te facturan A cuyo costo esté cargado sin IVA.</li>
        </ul>
        {ok && <div style={{ color: '#1c9764', fontWeight: 600 }}>{ok}</div>}
        {msg && <div style={estiloError}>{msg}</div>}
        <button type="button" style={boton} disabled={pend} onClick={() => {
          if (!window.confirm(`Se activa el IVA como costo y se suma el IVA al costo de ${elegidos.size} producto${elegidos.size === 1 ? '' : 's'}. Los precios no cambian. ¿Seguir?`)) return;
          iniciar(async () => {
            setMsg(null);
            const r = await activarIvaEnCostoAccion([...elegidos]);
            if (r.error) setMsg(r.error); else setOk(`Listo: se ajustó el costo de ${r.ajustados} producto${r.ajustados === 1 ? '' : 's'}.`);
          });
        }}>{porCondicion ? 'Ajustar' : 'Activar y ajustar'} {elegidos.size} producto{elegidos.size === 1 ? '' : 's'}</button>
      </div>
      <div style={tarjeta}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
          <b style={{ flex: 1 }}>Productos con IVA ({candidatos.length}) · tildados {elegidos.size}</b>
          <input placeholder="Buscar producto o proveedor" value={filtro} onChange={(e) => setFiltro(e.target.value)} style={{ padding: '5px 8px', border: '1px solid #d3e6de', borderRadius: 8 }} />
        </div>
        {porProveedor.map(([prov, lista]) => {
          const todos = lista.every((c) => elegidos.has(c.id));
          return (
            <details key={prov} open={lista.some((c) => elegidos.has(c.id))} style={{ marginBottom: 6 }}>
              <summary style={{ cursor: 'pointer', padding: '4px 0' }}>
                <label onClick={(e) => e.stopPropagation()} style={{ fontWeight: 600 }}>
                  <input type="checkbox" checked={todos} onChange={(e) => cambiar(lista.map((c) => c.id), e.target.checked)} /> {prov}
                </label>
                <span style={gris}> · {lista.filter((c) => elegidos.has(c.id)).length} de {lista.length}</span>
              </summary>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr><th style={celda}></th><th style={{ ...celda, textAlign: 'left' }}>Producto</th><th style={celda}>IVA</th><th style={celda}>Última compra</th><th style={{ ...celda, textAlign: 'right' }}>Costo hoy</th><th style={{ ...celda, textAlign: 'right' }}>Costo con IVA</th></tr></thead>
                <tbody>
                  {lista.map((c) => (
                    <tr key={c.id}>
                      <td style={celda}><input type="checkbox" checked={elegidos.has(c.id)} onChange={(e) => cambiar([c.id], e.target.checked)} /></td>
                      <td style={celda}>{c.codigo ? `${c.codigo} · ` : ''}{c.nombre}</td>
                      <td style={{ ...celda, textAlign: 'center' }}>{String(c.iva).replace('.', ',')}%</td>
                      <td style={{ ...celda, textAlign: 'center' }}>{c.ultimaCompra ? COMPROBANTE[c.ultimaCompra] ?? c.ultimaCompra : '—'}</td>
                      <td style={{ ...celda, textAlign: 'right' }}>{$(c.costo)}</td>
                      <td style={{ ...celda, textAlign: 'right', fontWeight: elegidos.has(c.id) ? 700 : 400 }}>{$(c.costoConIva)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          );
        })}
        {candidatos.length === 0 && <div style={gris}>No hay productos activos con IVA y costo.</div>}
      </div>
    </>
  );
}
