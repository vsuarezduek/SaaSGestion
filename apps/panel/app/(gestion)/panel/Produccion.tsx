'use client';
// Lista de producción del Inicio (D-077): lo que hay que elaborar, en el orden que se le da con ▲▼.
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { formatearCantidad } from '../../../../../packages/dominio/src/index.ts';
import type { FilaProduccion } from '../../../lib/produccion.ts';
import { boton, botonSecundario, campo } from '../../../lib/estilos.ts';
import { agregarProduccionAccion, elaborarDesdeInicioAccion, quitarProduccionManualAccion } from './acciones.ts';
import Ordenable from './Ordenable.tsx';

const gris = { fontSize: 12, color: '#5c6d66' } as const;
const chico = { ...botonSecundario, padding: '4px 10px', fontSize: 13 } as const;

function Fila({ f, alTerminar }: { f: FilaProduccion; alTerminar: (m: string) => void }) {
  const [cant, setCant] = useState(formatearCantidad(f.cantidad));
  const [elaborando, setElaborando] = useState(false);
  const [pend, iniciar] = useTransition();
  const motivos = [
    Number(f.pedidos) > 0 ? `en pedidos ${formatearCantidad(f.pedidos)}` : null,
    Number(f.porStock) > 0 && Number(f.minimo) > 0 ? `mínimo ${formatearCantidad(f.minimo)}, ideal ${formatearCantidad(f.ideal)}` : null,
    f.manual ? `agregado a mano ${formatearCantidad(f.manual)}` : null,
  ].filter(Boolean).join(' · ');
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '6px 0', borderBottom: '1px solid #d3e6de', fontSize: 14 }}>
      <span style={{ flex: '1 1 220px' }}>
        <Link href={`/productos/${f.productoId}`} style={{ color: '#1c9764' }}><b>{f.nombre}</b></Link> · producir <b>{formatearCantidad(f.cantidad)} {f.unidad}</b>
        <div style={gris}>Stock {formatearCantidad(f.stock)}{motivos ? ` · ${motivos}` : ''}</div>
      </span>
      {!elaborando && <button type="button" style={chico} onClick={() => setElaborando(true)}>Elaborar</button>}
      {elaborando && (
        <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
          <input style={{ ...campo, marginTop: 0, width: 80, padding: 5 }} inputMode="decimal" value={cant} onChange={(e) => setCant(e.target.value)} aria-label="Cantidad que salió" />
          <button type="button" style={{ ...boton, padding: '4px 10px', fontSize: 13 }} disabled={pend} onClick={() => iniciar(async () => {
            const r = await elaborarDesdeInicioAccion(f.productoId, crypto.randomUUID(), cant);
            alTerminar(r.error ?? r.aviso ?? `Elaboración de ${f.nombre} registrada`);
            if (!r.error) setElaborando(false);
          })}>{pend ? 'Registrando…' : 'Registrar'}</button>
          <button type="button" style={chico} disabled={pend} onClick={() => setElaborando(false)}>Cancelar</button>
        </span>
      )}
      {f.manual && !elaborando && (
        <button type="button" style={{ ...chico, color: '#5c6d66' }} disabled={pend} title="Quitar lo agregado a mano"
          onClick={() => iniciar(async () => { const r = await quitarProduccionManualAccion(f.productoId); if (r.error) alTerminar(r.error); })}>Quitar</button>
      )}
    </div>
  );
}

export default function Produccion({ filas, elaborados }: { filas: FilaProduccion[]; elaborados: { id: string; nombre: string }[] }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [producto, setProducto] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [pend, iniciar] = useTransition();
  return (
    <>
      <div style={gris}>Los productos con receta que hay que elaborar: bajo el mínimo, lo que piden los pedidos y no alcanza con el stock, y lo agregado a mano. Ordená con ▲▼.</div>
      {msg && <div style={{ fontSize: 13, color: '#1c6b4a', margin: '4px 0' }}>{msg}</div>}
      {filas.length === 0 && <div style={{ ...gris, padding: 6 }}>No hay nada para producir.</div>}
      <Ordenable tipo="produccion" items={filas.map((f) => ({ id: f.productoId, fila: <Fila f={f} alTerminar={setMsg} /> }))} />
      {elaborados.length > 0 && (
        <form style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}
          onSubmit={(e) => { e.preventDefault(); iniciar(async () => {
            setMsg(null);
            const r = await agregarProduccionAccion(producto, cantidad);
            if (r.error) setMsg(r.error); else { setProducto(''); setCantidad(''); }
          }); }}>
          <select style={{ ...campo, marginTop: 0, flex: '2 1 200px', padding: 6 }} value={producto} onChange={(e) => setProducto(e.target.value)} aria-label="Producto a producir">
            <option value="">Agregar a mano…</option>
            {elaborados.map((p) => (<option key={p.id} value={p.id}>{p.nombre}</option>))}
          </select>
          <input style={{ ...campo, marginTop: 0, width: 90, padding: 6 }} inputMode="decimal" placeholder="Cantidad" value={cantidad} onChange={(e) => setCantidad(e.target.value)} aria-label="Cantidad" />
          <button type="submit" style={chico} disabled={pend || !producto || !cantidad.trim()}>Agregar</button>
        </form>
      )}
    </>
  );
}
