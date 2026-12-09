'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { boton, botonSecundario, error as estiloError, tarjeta } from '../../../../lib/estilos.ts';
import { separarComoReciboAccion } from '../acciones.ts';

/** «Separar como recibo» (D-052): la venta pasa a cuenta corriente y su cobro queda como recibo, para darle al cliente el comprobante del pago. */
export default function SepararRecibo({ id, numero }: { id: string; numero: number }) {
  const [abierto, setAbierto] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pend, iniciar] = useTransition();
  const router = useRouter();
  if (!abierto) return <button type="button" style={{ ...botonSecundario, marginRight: 8 }} onClick={() => setAbierto(true)}>Separar como recibo</button>;
  return (
    <div style={tarjeta}>
      <b>Separar el cobro de la venta N° {numero} como recibo</b>
      <p style={{ fontSize: 13, color: '#5c6d66' }}>
        La venta se rehace igual en la cuenta corriente del cliente, con un número nuevo, y lo cobrado queda como recibo imputado a ella (uno por cada pago),
        con el mismo medio y la misma caja. La caja, el stock y el saldo del cliente quedan como estaban. La venta original queda anulada como registro.
        Las cajas de los pagos tienen que estar abiertas.
      </p>
      {msg && <div style={estiloError}>{msg}</div>}
      <button type="button" style={boton} disabled={pend} onClick={() => iniciar(async () => {
        setMsg(null);
        const r = await separarComoReciboAccion(id);
        if (r.error) setMsg(r.error);
        else if (r.reciboId) router.push(`/recibos/${r.reciboId}`);
        else if (r.ventaId) router.push(`/ventas/${r.ventaId}`);
      })}>{pend ? 'Separando…' : 'Confirmar'}</button>{' '}
      <button type="button" style={botonSecundario} disabled={pend} onClick={() => setAbierto(false)}>Cancelar</button>
    </div>
  );
}
