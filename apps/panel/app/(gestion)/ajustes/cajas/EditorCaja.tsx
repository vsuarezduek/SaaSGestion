'use client';
import { useState, useTransition } from 'react';
import { boton, botonSecundario, campo, error as estiloError, tarjeta } from '../../../../lib/estilos.ts';
import { eliminarCajaAccion, estadoCajaAccion, guardarCajaAccion, moverCajaAccion } from '../../cajas/acciones.ts';
import { configConciliacionAccion } from '../../cajas/conciliaciones-acciones.ts';
import { BotonEditar, Campos } from '../../Edicion.tsx';

export interface DatosCaja {
  id: string; nombre: string; tipo: string; impuesto: string; activa: boolean; abierta: boolean; saldo: string;
  /** Con qué caja concilia (adonde pasa el neto) y cada cuánto avisa; solo cajas digitales. */
  destinoId: string; frecuencia: string;
}

const FRECUENCIAS: [string, string][] = [['diaria', 'Diaria'], ['semanal', 'Semanal'], ['quincenal', 'Quincenal'], ['mensual', 'Mensual']];
const gris = { display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: '#5c6d66' } as const;

export default function EditorCaja({ caja, otras, primera, ultima }: { caja: DatosCaja; otras: { id: string; nombre: string }[]; primera: boolean; ultima: boolean }) {
  const guardado = { nombre: caja.nombre, tipo: caja.tipo, impuesto: caja.impuesto, destinoId: caja.destinoId, frecuencia: caja.frecuencia };
  const [d, setD] = useState(guardado);
  const [base, setBase] = useState(guardado);
  const [editando, setEditando] = useState(false); // solo lectura hasta tocar «✏️ Editar» (D-043)
  const [msg, setMsg] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [pend, iniciar] = useTransition();
  const correr = (fn: () => Promise<{ error?: string }>, bien = false) => iniciar(async () => {
    setMsg(null); setOk(false);
    const r = await fn();
    if (r.error) { setMsg(r.error); return; }
    setOk(bien);
    if (bien) { setBase(d); setEditando(false); }
  });
  const guardar = () => correr(async () => {
    const r = await guardarCajaAccion(caja.id, { nombre: d.nombre, tipo: d.tipo, impuestoTransaccion: Number(d.impuesto.replace(',', '.') || '0') });
    if (r.error || d.tipo !== 'digital') return r;
    return configConciliacionAccion(caja.id, { destinoId: d.destinoId || null, frecuencia: d.frecuencia || null });
  }, true);
  const cancelar = () => { setD(base); setMsg(null); setEditando(false); };
  const eliminar = () => {
    if (window.confirm(`¿Eliminar la caja «${caja.nombre}»? Deja de aparecer para siempre; su historial de movimientos se conserva.`)) correr(() => eliminarCajaAccion(caja.id));
  };
  const destino = otras.find((o) => o.id === d.destinoId)?.nombre;
  return (
    <div style={{ ...tarjeta, opacity: caja.activa ? 1 : 0.6 }}>
      {msg && <div style={estiloError}>{msg}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Campos editando={editando} estilo={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', flex: '4 1 380px' }}>
          <input aria-label="Nombre" value={d.nombre} maxLength={60} onChange={(e) => setD({ ...d, nombre: e.target.value })} style={{ ...campo, flex: '2 1 160px', marginTop: 0 }} />
          <label style={{ ...gris, flex: '1 1 170px' }}>¿Concilia?
            <select aria-label="¿Concilia?" value={d.tipo} onChange={(e) => setD({ ...d, tipo: e.target.value })} style={{ ...campo, marginTop: 0 }}>
              <option value="efectivo">No (efectivo, arqueo)</option><option value="digital">Sí (digital)</option>
            </select>
          </label>
          <label style={{ ...gris, flex: '0 1 120px' }}>Imp. %
            <input aria-label="Impuesto por transacción %" title="Impuesto por transacción (%)" value={d.impuesto} onChange={(e) => setD({ ...d, impuesto: e.target.value })} style={{ ...campo, marginTop: 0 }} />
          </label>
          {d.tipo === 'digital' && <>
            <label style={{ ...gris, flex: '1 1 200px' }}>Concilia con
              <select aria-label="Concilia con" value={d.destinoId} onChange={(e) => setD({ ...d, destinoId: e.target.value })} style={{ ...campo, marginTop: 0 }}>
                <option value="">Ninguna (el neto queda en esta caja)</option>
                {otras.map((o) => (<option key={o.id} value={o.id}>{o.nombre}</option>))}
              </select>
            </label>
            <label style={{ ...gris, flex: '1 1 150px' }}>Aviso
              <select aria-label="Frecuencia del aviso" value={d.frecuencia} onChange={(e) => setD({ ...d, frecuencia: e.target.value })} style={{ ...campo, marginTop: 0 }}>
                <option value="">Sin aviso</option>
                {FRECUENCIAS.map(([f, t]) => (<option key={f} value={f}>{t}</option>))}
              </select>
            </label>
          </>}
        </Campos>
        {!editando && <BotonEditar onClick={() => { setOk(false); setEditando(true); }} />}
        {editando && <>
          <button type="button" style={boton} disabled={pend} onClick={guardar}>Guardar</button>
          <button type="button" style={botonSecundario} disabled={pend} onClick={cancelar}>Cancelar</button>
        </>}
        {editando && caja.activa && <>
          <button type="button" style={botonSecundario} disabled={pend || primera} title="Subir" onClick={() => correr(() => moverCajaAccion(caja.id, 'arriba'))}>↑</button>
          <button type="button" style={botonSecundario} disabled={pend || ultima} title="Bajar" onClick={() => correr(() => moverCajaAccion(caja.id, 'abajo'))}>↓</button>
        </>}
        {editando && <button type="button" style={botonSecundario} disabled={pend} onClick={() => correr(() => estadoCajaAccion(caja.id, !caja.activa))}>{caja.activa ? 'Archivar' : 'Reactivar'}</button>}
        {!caja.activa && <button type="button" style={{ ...botonSecundario, color: '#b4571a' }} disabled={pend} onClick={eliminar}>Eliminar</button>}
      </div>
      <div style={{ fontSize: 12, color: '#5c6d66', marginTop: 6 }}>
        {caja.activa ? (caja.abierta ? 'Abierta' : 'Cerrada') : 'Archivada'} · saldo {caja.saldo}
        {d.tipo === 'digital' && ` · concilia${destino ? ` con ${destino}` : ' (el neto queda en esta caja)'}`}
        {ok ? ' · guardado' : ''}
      </div>
    </div>
  );
}
