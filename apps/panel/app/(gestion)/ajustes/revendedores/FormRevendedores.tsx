'use client';
import { useState, useTransition } from 'react';
import { boton, error as estiloError, tarjeta } from '../../../../lib/estilos.ts';
import { guardarConfigRevendedoresAccion } from './acciones.ts';

type Config = { base: 'sin_iva' | 'con_iva'; acredita: 'cobro' | 'venta' };
const opcion = { display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14, margin: '6px 0' } as const;
const ayuda = { fontSize: 12, color: '#5c6d66' } as const;

export default function FormRevendedores({ inicial }: { inicial: Config }) {
  const [d, setD] = useState(inicial);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [pend, iniciar] = useTransition();
  const guardar = () => iniciar(async () => {
    const r = await guardarConfigRevendedoresAccion(d);
    setMsg(r.error ? { ok: false, texto: r.error } : { ok: true, texto: 'Guardado. Vale para las ventas que se carguen desde ahora.' });
  });
  return (
    <div style={tarjeta}>
      {msg && <div style={msg.ok ? { color: '#1c9764', marginBottom: 8 } : estiloError}>{msg.texto}</div>}
      <b>La comisión se calcula sobre</b>
      <label style={opcion}><input type="radio" checked={d.base === 'sin_iva'} onChange={() => setD({ ...d, base: 'sin_iva' })} /><span>El total sin IVA<div style={ayuda}>Lo vendido menos el IVA incluido (si el comprobante no discrimina IVA, es el total).</div></span></label>
      <label style={opcion}><input type="radio" checked={d.base === 'con_iva'} onChange={() => setD({ ...d, base: 'con_iva' })} /><span>El total con IVA</span></label>
      <div style={{ marginTop: 12 }}><b>En las ventas en cuenta corriente, la comisión se acredita</b></div>
      <label style={opcion}><input type="radio" checked={d.acredita === 'cobro'} onChange={() => setD({ ...d, acredita: 'cobro' })} /><span>A medida que se cobra<div style={ayuda}>Con cada recibo imputado a la venta se acredita la parte cobrada.</div></span></label>
      <label style={opcion}><input type="radio" checked={d.acredita === 'venta'} onChange={() => setD({ ...d, acredita: 'venta' })} /><span>Al cargar la venta<div style={ayuda}>Toda la comisión queda acreditada aunque el cliente todavía no haya pagado.</div></span></label>
      <div style={{ ...ayuda, marginTop: 8 }}>Las ventas cobradas en caja acreditan siempre toda la comisión al cerrarse. Una nota de crédito descuenta la parte devuelta y anular la venta revierte la comisión.</div>
      <button type="button" style={{ ...boton, marginTop: 12 }} disabled={pend} onClick={guardar}>{pend ? 'Guardando…' : 'Guardar'}</button>
    </div>
  );
}
