'use client';
import { useState, useTransition } from 'react';
import { boton, botonSecundario, campo, error as estiloError, tarjeta } from '../../../../lib/estilos.ts';
import { estadoCajaAccion, guardarCajaAccion, moverCajaAccion } from '../../cajas/acciones.ts';
import { BotonEditar, Campos } from '../../Edicion.tsx';

export interface DatosCaja { id: string; nombre: string; tipo: string; impuesto: string; activa: boolean; abierta: boolean; saldo: string }

export default function EditorCaja({ caja, primera, ultima }: { caja: DatosCaja; primera: boolean; ultima: boolean }) {
  const guardado = { nombre: caja.nombre, tipo: caja.tipo, impuesto: caja.impuesto };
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
  const cancelar = () => { setD(base); setMsg(null); setEditando(false); };
  return (
    <div style={{ ...tarjeta, opacity: caja.activa ? 1 : 0.6 }}>
      {msg && <div style={estiloError}>{msg}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Campos editando={editando} estilo={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', flex: '4 1 380px' }}>
        <input aria-label="Nombre" value={d.nombre} maxLength={60} onChange={(e) => setD({ ...d, nombre: e.target.value })} style={{ ...campo, flex: '2 1 160px', marginTop: 0 }} />
        <select aria-label="Tipo" value={d.tipo} onChange={(e) => setD({ ...d, tipo: e.target.value })} style={{ ...campo, flex: '1 1 130px', marginTop: 0 }}>
          <option value="efectivo">Efectivo (arqueo)</option><option value="digital">Digital (conciliar)</option>
        </select>
        <label style={{ display: 'flex', alignItems: 'center', gap: 4, flex: '0 1 120px', fontSize: 12, color: '#5c6d66' }}>Imp. %
          <input aria-label="Impuesto por transacción %" title="Impuesto por transacción (%)" value={d.impuesto} onChange={(e) => setD({ ...d, impuesto: e.target.value })} style={{ ...campo, marginTop: 0 }} />
        </label>
        </Campos>
        {!editando && <BotonEditar onClick={() => { setOk(false); setEditando(true); }} />}
        {editando && <>
          <button type="button" style={boton} disabled={pend} onClick={() => correr(() => guardarCajaAccion(caja.id, { nombre: d.nombre, tipo: d.tipo, impuestoTransaccion: Number(d.impuesto.replace(',', '.') || '0') }), true)}>Guardar</button>
          <button type="button" style={botonSecundario} disabled={pend} onClick={cancelar}>Cancelar</button>
        </>}
        {editando && caja.activa && <>
          <button type="button" style={botonSecundario} disabled={pend || primera} title="Subir" onClick={() => correr(() => moverCajaAccion(caja.id, 'arriba'))}>↑</button>
          <button type="button" style={botonSecundario} disabled={pend || ultima} title="Bajar" onClick={() => correr(() => moverCajaAccion(caja.id, 'abajo'))}>↓</button>
        </>}
        {editando && <button type="button" style={botonSecundario} disabled={pend} onClick={() => correr(() => estadoCajaAccion(caja.id, !caja.activa))}>{caja.activa ? 'Archivar' : 'Reactivar'}</button>}
      </div>
      <div style={{ fontSize: 12, color: '#5c6d66', marginTop: 6 }}>
        {caja.activa ? (caja.abierta ? 'Abierta' : 'Cerrada') : 'Archivada'} · saldo {caja.saldo}{ok ? ' · guardado' : ''}
      </div>
    </div>
  );
}
