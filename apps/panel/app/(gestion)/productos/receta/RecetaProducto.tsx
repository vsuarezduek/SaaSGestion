'use client';
import { useState, useTransition } from 'react';
import { aCentavos, formatearCantidad, formatearPesos } from '../../../../../../packages/dominio/src/index.ts';
import type { Receta } from '../../../../lib/recetas.ts';
import DialogoElaboracion from './DialogoElaboracion.tsx';
import { aviso as estiloAviso, boton, botonSecundario, campo, error as estiloError, tarjeta } from '../../../../lib/estilos.ts';
import {
  agregarIngredienteAccion, anularElaboracionAccion, aplicarCostoAccion, buscarIngredientesAccion, cantidadIngredienteAccion, elaborarAccion,
  instruccionesAccion, quitarIngredienteAccion, rindeAccion,
} from './acciones.ts';

const plata = (t: string) => formatearPesos(aCentavos(t));

/**
 * Receta del producto compuesto (v2.0, D-101): plegada de entrada. En la ficha se ve en modo lectura; los ingredientes, las cantidades,
 * el rinde, las instrucciones y el costo se cambian solo con «✏️ Editar» del producto (`editable`). Registrar o anular una elaboración
 * es una operación, no una edición: se puede siempre.
 */
export default function RecetaProducto({ r, nombre, unidad, editable = false }: { r: Receta; nombre: string; unidad: string; editable?: boolean }) {
  const [abierta, setAbierta] = useState(editable);
  const [tab, setTab] = useState<'ing' | 'ins'>('ing');
  const [msg, setMsg] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [hallados, setHallados] = useState<{ id: string; nombre: string; costo: string; stock: string }[]>([]);
  const [instr, setInstr] = useState(r.instrucciones);
  const [elaborando, setElaborando] = useState(false);
  const [pend, iniciar] = useTransition();


  const correr = (f: () => Promise<{ error?: string; aviso?: string }>, despues?: () => void) =>
    iniciar(async () => {
      setMsg(null); setOk(null);
      const x = await f();
      if (x.error) setMsg(x.error); else { if (x.aviso) setOk(x.aviso); despues?.(); }
    });
  const buscar = (t: string) => { setQ(t); iniciar(async () => setHallados(await buscarIngredientesAccion(t, r.productoId))); };
  const difiere = r.ingredientes.length > 0 && Math.abs(aCentavos(r.costoReceta) - aCentavos(r.costoActual)) > 50;

  return (
    <div style={tarjeta}>
      <button type="button" aria-expanded={abierta} onClick={() => setAbierta(!abierta)}
        style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', font: 'inherit', fontWeight: 700, color: '#1c9764', fontSize: 16, textAlign: 'left' }}>
        {abierta ? '▾' : '▸'} Receta · {r.ingredientes.length} ingrediente{r.ingredientes.length === 1 ? '' : 's'}{editable ? ' (editando)' : ''}
      </button>
      {abierta && <>
      {!editable && <div style={{ color: '#5c6d66', fontSize: 12, marginTop: 4 }}>Para cambiar la receta, tocá «✏️ Editar» en el producto.</div>}
      {editable && <div style={{ color: '#5c6d66', fontSize: 12, marginTop: 4 }}>Los cambios de la receta se guardan en el momento.</div>}
      <div style={{ margin: '8px 0', display: 'flex', gap: 8 }}>
        <button type="button" style={tab === 'ing' ? boton : botonSecundario} onClick={() => setTab('ing')}>Ingredientes</button>
        <button type="button" style={tab === 'ins' ? boton : botonSecundario} onClick={() => setTab('ins')}>Instrucciones</button>
      </div>
      {msg && <div style={estiloError}>{msg}</div>}
      {ok && <div style={estiloAviso}>{ok}</div>}
      {tab === 'ins' ? (
        <>
          {editable ? <>
            <textarea rows={12} style={{ ...campo, fontFamily: 'inherit' }} value={instr} onChange={(e) => setInstr(e.target.value)} placeholder="Pasos de la elaboración…" />
            <button type="button" style={boton} disabled={pend} onClick={() => correr(() => instruccionesAccion(r.productoId, instr))}>Guardar instrucciones</button>
          </> : <div style={{ whiteSpace: 'pre-wrap', fontSize: 14 }}>{r.instrucciones || <span style={{ color: '#5c6d66' }}>Sin instrucciones.</span>}</div>}
        </>
      ) : (
        <>
          <div style={{ color: '#5c6d66', fontSize: 13 }}>Cantidades para una tanda completa.</div>
          {editable ? (
            <label style={{ display: 'block', fontSize: 12, color: '#5c6d66', margin: '8px 0' }}>La tanda rinde (unidades de {nombre})
              <input style={{ ...campo, maxWidth: 160 }} inputMode="decimal" defaultValue={formatearCantidad(r.rinde)} onBlur={(e) => { if (e.target.value !== formatearCantidad(r.rinde)) correr(() => rindeAccion(r.productoId, e.target.value)); }} />
            </label>
          ) : <div style={{ fontSize: 13, color: '#5c6d66', margin: '8px 0' }}>La tanda rinde {formatearCantidad(r.rinde)} {unidad}</div>}
          {r.ingredientes.length === 0 && <p style={{ color: '#5c6d66' }}>Sin ingredientes todavía.</p>}
          {r.ingredientes.map((i) => (
            <div key={i.id + i.cantidad} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '4px 0', borderTop: '1px solid #eef5f1' }}>
              <span style={{ flex: 1 }}>{i.nombre}<br /><small style={{ color: '#5c6d66' }}>costo {plata(i.costo)} · stock {formatearCantidad(i.stock)} {i.unidad}</small></span>
              {editable
                ? <input style={{ ...campo, width: 80, marginTop: 0 }} inputMode="decimal" defaultValue={formatearCantidad(i.cantidad)} onBlur={(e) => { if (e.target.value !== formatearCantidad(i.cantidad)) correr(() => cantidadIngredienteAccion(r.productoId, i.id, e.target.value)); }} />
                : <span style={{ width: 80, textAlign: 'right' }}>{formatearCantidad(i.cantidad)} {i.unidad}</span>}
              <b style={{ width: 90, textAlign: 'right' }}>{plata(i.subtotal)}</b>
              {editable && <button type="button" style={botonSecundario} disabled={pend} onClick={() => correr(() => quitarIngredienteAccion(r.productoId, i.id))}>×</button>}
            </div>
          ))}
          {editable && <input style={campo} placeholder="Agregar ingrediente (buscar producto)" value={q} onChange={(e) => buscar(e.target.value)} />}
          {editable && hallados.map((h) => (
            <button key={h.id} type="button" style={{ ...botonSecundario, display: 'block', width: '100%', textAlign: 'left', margin: '4px 0' }} onClick={() => correr(() => agregarIngredienteAccion(r.productoId, h.id), () => { setQ(''); setHallados([]); })}>
              {h.nombre} <small>· costo {plata(h.costo)} · stock {formatearCantidad(h.stock)}</small>
            </button>
          ))}
          {r.ingredientes.length > 0 && (
            <>
              <div style={{ marginTop: 12, fontWeight: 700, display: 'flex', justifyContent: 'space-between' }}><span>Costo por unidad según receta</span><span>{plata(r.costoReceta)}</span></div>
              <div style={{ color: '#5c6d66', fontSize: 13 }}>
                Ingredientes {plata(r.costoIngredientes)}{r.costoFijoActivo ? ` + costo fijo ${plata(r.costoFijo)}` : ' (costo fijo desactivado: Productos → Costos fijos)'}
              </div>
              <div style={{ color: '#5c6d66', fontSize: 13 }}>Costo actual cargado: {plata(r.costoActual)}{difiere ? ' · difiere de la receta' : ''}</div>
              {editable && (
                <div style={{ display: 'flex', gap: 8, margin: '8px 0', flexWrap: 'wrap' }}>
                  <button type="button" style={boton} disabled={pend} onClick={() => correr(() => aplicarCostoAccion(r.productoId, true))}>Aplicar costo (mantener utilidad)</button>
                  <button type="button" style={botonSecundario} disabled={pend} onClick={() => correr(() => aplicarCostoAccion(r.productoId, false))}>Aplicar solo el costo</button>
                </div>
              )}
              <hr style={{ border: 0, borderTop: '1px solid #d3e6de' }} />
              <button type="button" style={boton} disabled={pend} onClick={() => { setMsg(null); setOk(null); setElaborando(true); }}>Registrar elaboración</button>
            </>
          )}
          <b style={{ display: 'block', marginTop: 14 }}>Elaboraciones recientes</b>
          {r.elaboraciones.length === 0 && <p style={{ color: '#5c6d66' }}>Sin elaboraciones.</p>}
          {r.elaboraciones.map((e) => (
            <div key={e.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '4px 0', borderTop: '1px solid #eef5f1', opacity: e.estado === 'anulada' ? 0.5 : 1 }}>
              <span style={{ flex: 1, fontSize: 13 }}>N° {e.numero} · {new Date(e.fecha).toLocaleString('es-AR', { hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' })}{e.estado === 'anulada' ? ' (anulada)' : ''}<br />
                <small style={{ color: '#5c6d66' }}>usó {e.insumos.map((i) => `${i.nombre} ${formatearCantidad(i.cantidad)}`).join(', ')}</small></span>
              <b>+{formatearCantidad(e.cantidad)}</b>
              {e.estado !== 'anulada' && (
                <button type="button" style={botonSecundario} disabled={pend} onClick={() => { const m = window.prompt('Motivo de la anulación (se devuelve el stock de los ingredientes)'); if (m) correr(() => anularElaboracionAccion(r.productoId, e.id, m)); }}>Anular</button>
              )}
            </div>
          ))}
        </>
      )}
      </>}
      {elaborando && (
        <DialogoElaboracion productoId={r.productoId} nombre={nombre} unidad={unidad} cantidadInicial={r.rinde}
          registrar={(clave, cant) => elaborarAccion(r.productoId, clave, cant, '')}
          onCerrar={() => setElaborando(false)} onHecho={(m) => { setElaborando(false); setMsg(null); setOk(m); }} />
      )}
    </div>
  );
}

