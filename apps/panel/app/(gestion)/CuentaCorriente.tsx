'use client';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { boton, botonSecundario, campo, error as estiloError, etiqueta, tarjeta } from '../../lib/estilos.ts';
import { movimientoAccion, revertirAccion } from './personas.ts';
import { registrarDevolucionAccion } from './devoluciones/acciones.ts';
import { registrarReciboAccion } from './recibos/acciones.ts';
import { registrarOrdenPagoAccion } from './ordenes-pago/acciones.ts';
import AnularVenta from './ventas/[id]/AnularVenta.tsx';

export interface Fila {
  id: string; fecha: string; tipo: string; importe: string; importeCrudo: string; concepto: string; revertido: boolean; usuario: string;
  saldo: string; ventaId: string | null; reciboId: string | null; devolucionId: string | null; compraId: string | null; ordenPagoId: string | null; notaCreditoCompraId?: string | null;
  /** Solo clientes (historial completo): número de la venta o nota de crédito, si es nota, y con qué se cobró en caja. */
  ventaNumero?: number | null; esNota?: boolean; cobro?: string | null;
}
export interface MedioCobro { id: string; nombre: string; cajas: { id: string; nombre: string }[] }
const TIPOS: Record<string, string> = { saldo_inicial: 'Saldo inicial', ajuste: 'Ajuste', reversion: 'Reversión', venta: 'Venta', recibo: 'Recibo', nota_credito: 'Nota de crédito', devolucion_pago: 'Devolución de pago', compra: 'Compra', orden_pago: 'Orden de pago', nota_credito_compra: 'Nota de crédito de proveedor', comision_revendedor: 'Comisión revendedor', credito_a_retirar: 'Crédito a retirar', venta_caja: 'Venta cobrada', nota_credito_caja: 'Nota de crédito devuelta' };
/** Operaciones que se cobraron o devolvieron en caja: se muestran en el historial pero no mueven la cuenta corriente. */
const EN_CAJA = ['venta_caja', 'nota_credito_caja'];

interface Props {
  tipo: 'cliente' | 'proveedor'; id: string; saldo: string; filas: Fila[]; puedeOperar: boolean;
  /** Solo clientes: medios de cobro para registrar recibos de pago. */
  medios?: MedioCobro[];
  /** Solo clientes con saldo a favor: lo máximo que se les puede devolver (importe sin signo, ej. "1500.00"). */
  saldoAFavor?: string | null;
  /** Solo proveedores: cajas abiertas desde las que se puede pagar (órdenes de pago). */
  cajasPago?: { id: string; nombre: string }[];
  /** Desde los botones de la ficha (?abrir=…): abre de entrada el formulario de recibo, devolución u orden de pago. */
  abrir?: 'recibo' | 'devolucion' | 'orden' | null;
}

export default function CuentaCorriente({ tipo, id, saldo, filas, puedeOperar, medios, saldoAFavor, cajasPago, abrir = null }: Props) {
  // Como el «Historial» del prototipo: abierto de entrada, con el saldo después de cada movimiento.
  const [abierta, setAbierta] = useState(true);
  const [f, setF] = useState({ tipo: 'ajuste', importe: '', concepto: '' });
  const [rec, setRec] = useState({ abierto: abrir === 'recibo', importe: '', medioId: medios?.[0]?.id ?? '', cajaId: medios?.[0]?.cajas[0]?.id ?? '', nota: '', ventaId: null as string | null });
  const [dev, setDev] = useState({ abierto: abrir === 'devolucion' && !!saldoAFavor, importe: abrir === 'devolucion' ? saldoAFavor ?? '' : '', medioId: medios?.[0]?.id ?? '', cajaId: medios?.[0]?.cajas[0]?.id ?? '', nota: '' });
  const [ord, setOrd] = useState({ abierto: abrir === 'orden', importe: '', cajaId: cajasPago?.[0]?.id ?? '', nota: '', compraId: null as string | null });
  const [claveOrd, setClaveOrd] = useState(() => crypto.randomUUID());
  const [claveDev, setClaveDev] = useState(() => crypto.randomUUID());
  const [clave, setClave] = useState(() => crypto.randomUUID());
  const [msg, setMsg] = useState<string | null>(null);
  const [pend, iniciar] = useTransition();
  const celda = { padding: '6px 8px', borderBottom: '1px solid #d3e6de', fontSize: 14, textAlign: 'left' as const };
  const enviar = () =>
    iniciar(async () => {
      setMsg(null);
      const r = await movimientoAccion(tipo, id, f);
      if (r.error) setMsg(r.error); else setF({ ...f, importe: '', concepto: '' });
    });
  const revertir = (m: string) =>
    iniciar(async () => {
      const r = await revertirAccion(tipo, id, m);
      if (r.error) setMsg(r.error);
    });
  const medio = medios?.find((m) => m.id === rec.medioId);
  const cambiarMedio = (medioId: string) => setRec({ ...rec, medioId, cajaId: medios?.find((m) => m.id === medioId)?.cajas[0]?.id ?? '' });
  const abrirRecibo = (fila?: Fila) => {
    setAbierta(true);
    setRec({ ...rec, abierto: true, importe: fila ? fila.importeCrudo : '', nota: fila ? `Recibo s/ ${fila.concepto}` : '', ventaId: fila?.ventaId ?? null });
  };
  const cobrar = () =>
    iniciar(async () => {
      setMsg(null);
      const r = await registrarReciboAccion({ clave, clienteId: id, ventaId: rec.ventaId, importe: rec.importe, medioPagoId: rec.medioId, cajaId: rec.cajaId, nota: rec.nota });
      if (r.error) { setMsg(r.error); return; }
      setClave(crypto.randomUUID());
      setRec({ ...rec, abierto: false, importe: '', nota: '', ventaId: null });
    });
  const medioDev = medios?.find((m) => m.id === dev.medioId);
  const devolver = () =>
    iniciar(async () => {
      setMsg(null);
      const r = await registrarDevolucionAccion({ clave: claveDev, clienteId: id, importe: dev.importe, medioPagoId: dev.medioId, cajaId: dev.cajaId, nota: dev.nota });
      if (r.error) { setMsg(r.error); return; }
      setClaveDev(crypto.randomUUID());
      setDev({ ...dev, abierto: false, importe: '', nota: '' });
    });
  const abrirOrden = (fila?: Fila) => {
    setAbierta(true);
    setOrd({ ...ord, abierto: true, importe: fila ? fila.importeCrudo : '', nota: fila ? `Orden de pago s/ ${fila.concepto}` : '', compraId: fila?.compraId ?? null });
  };
  const pagar = () =>
    iniciar(async () => {
      setMsg(null);
      const r = await registrarOrdenPagoAccion({ clave: claveOrd, proveedorId: id, compraId: ord.compraId, importe: ord.importe, cajaId: ord.cajaId, nota: ord.nota });
      if (r.error) { setMsg(r.error); return; }
      setClaveOrd(crypto.randomUUID());
      setOrd({ ...ord, abierto: false, importe: '', nota: '', compraId: null });
    });
  const conOrdenes = tipo === 'proveedor' && puedeOperar && !!cajasPago && cajasPago.length > 0;
  const conRecibos = tipo === 'cliente' && puedeOperar && !!medios && medios.length > 0;
  return (
    <div style={tarjeta} id="cc">
      <button type="button" aria-expanded={abierta} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', font: 'inherit', fontWeight: 700, color: '#1c9764', fontSize: 16, textAlign: 'left' }} onClick={() => setAbierta(!abierta)}>
        {abierta ? '▾' : '▸'} Historial · saldo {saldo}
      </button>
      {tipo === 'cliente' && puedeOperar && medios && medios.length === 0 && <p style={{ fontSize: 12, color: '#5c6d66' }}>Para registrar un recibo hace falta una caja abierta con un medio de pago habilitado.</p>}
      {tipo === 'proveedor' && puedeOperar && cajasPago && cajasPago.length === 0 && <p style={{ fontSize: 12, color: '#5c6d66' }}>Para registrar una orden de pago hace falta una caja abierta.</p>}
      {conOrdenes && !ord.abierto && (
        <div style={{ marginTop: 8 }}>
          <button type="button" style={boton} onClick={() => abrirOrden()}>+ Agregar orden de pago</button>
        </div>
      )}
      {conOrdenes && ord.abierto && (
        <div style={{ marginTop: 10, padding: 12, background: '#f0f8f5', borderRadius: 8 }}>
          <b>Orden de pago</b>
          {msg && <div style={estiloError}>{msg}</div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
            <label style={{ ...etiqueta, flex: '1 1 120px', marginBottom: 0 }}>Importe
              <input style={campo} inputMode="decimal" value={ord.importe} onChange={(e) => setOrd({ ...ord, importe: e.target.value })} />
            </label>
            <label style={{ ...etiqueta, flex: '1 1 160px', marginBottom: 0 }}>Pagar desde
              <select style={campo} value={ord.cajaId} onChange={(e) => setOrd({ ...ord, cajaId: e.target.value })}>
                {cajasPago!.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>
            <label style={{ ...etiqueta, flex: '2 1 200px', marginBottom: 0 }}>Comentario
              <input style={campo} value={ord.nota} onChange={(e) => setOrd({ ...ord, nota: e.target.value })} />
            </label>
          </div>
          <p style={{ fontSize: 12, color: '#5c6d66' }}>Sale de la caja elegida (más el impuesto por transacción de esa caja, si tiene) y baja lo que se le debe al proveedor. Puede ser un pago parcial.</p>
          <button type="button" style={boton} disabled={pend} onClick={pagar}>{pend ? 'Registrando…' : 'Registrar orden de pago'}</button>{' '}
          <button type="button" style={botonSecundario} disabled={pend} onClick={() => setOrd({ ...ord, abierto: false })}>Cancelar</button>
        </div>
      )}
      {conRecibos && !rec.abierto && !dev.abierto && (
        <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" style={boton} onClick={() => abrirRecibo()}>+ Agregar recibo de pago</button>
          {saldoAFavor && <button type="button" style={botonSecundario} onClick={() => { setAbierta(true); setDev({ ...dev, abierto: true, importe: saldoAFavor }); }}>Devolver pago (saldo a favor)</button>}
        </div>
      )}
      {conRecibos && dev.abierto && saldoAFavor && (
        <div style={{ marginTop: 10, padding: 12, background: '#fff8ec', borderRadius: 8 }}>
          <b>Devolución de pago</b>
          {msg && <div style={estiloError}>{msg}</div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
            <label style={{ ...etiqueta, flex: '1 1 120px', marginBottom: 0 }}>Importe a devolver
              <input style={campo} inputMode="decimal" value={dev.importe} onChange={(e) => setDev({ ...dev, importe: e.target.value })} />
            </label>
            <label style={{ ...etiqueta, flex: '1 1 140px', marginBottom: 0 }}>Medio de pago
              <select style={campo} value={dev.medioId} onChange={(e) => setDev({ ...dev, medioId: e.target.value, cajaId: medios?.find((m) => m.id === e.target.value)?.cajas[0]?.id ?? '' })}>
                {medios!.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
              </select>
            </label>
            <label style={{ ...etiqueta, flex: '1 1 140px', marginBottom: 0 }}>Caja de donde sale
              <select style={campo} value={dev.cajaId} onChange={(e) => setDev({ ...dev, cajaId: e.target.value })}>
                {(medioDev?.cajas ?? []).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>
            <label style={{ ...etiqueta, flex: '2 1 200px', marginBottom: 0 }}>Comentario
              <input style={campo} value={dev.nota} onChange={(e) => setDev({ ...dev, nota: e.target.value })} />
            </label>
          </div>
          <p style={{ fontSize: 12, color: '#5c6d66' }}>Sale de la caja elegida y baja el saldo a favor del cliente. Como máximo se puede devolver ${saldoAFavor}.</p>
          <button type="button" style={boton} disabled={pend} onClick={devolver}>{pend ? 'Registrando…' : 'Registrar devolución'}</button>{' '}
          <button type="button" style={botonSecundario} disabled={pend} onClick={() => setDev({ ...dev, abierto: false })}>Cancelar</button>
        </div>
      )}
      {conRecibos && rec.abierto && (
        <div style={{ marginTop: 10, padding: 12, background: '#f0f8f5', borderRadius: 8 }}>
          <b>Recibo de pago</b>
          {msg && <div style={estiloError}>{msg}</div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
            <label style={{ ...etiqueta, flex: '1 1 120px', marginBottom: 0 }}>Importe
              <input style={campo} inputMode="decimal" value={rec.importe} onChange={(e) => setRec({ ...rec, importe: e.target.value })} />
            </label>
            <label style={{ ...etiqueta, flex: '1 1 140px', marginBottom: 0 }}>Medio de pago
              <select style={campo} value={rec.medioId} onChange={(e) => cambiarMedio(e.target.value)}>
                {medios!.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
              </select>
            </label>
            <label style={{ ...etiqueta, flex: '1 1 140px', marginBottom: 0 }}>Caja
              <select style={campo} value={rec.cajaId} onChange={(e) => setRec({ ...rec, cajaId: e.target.value })}>
                {(medio?.cajas ?? []).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>
            <label style={{ ...etiqueta, flex: '2 1 200px', marginBottom: 0 }}>Comentario
              <input style={campo} value={rec.nota} onChange={(e) => setRec({ ...rec, nota: e.target.value })} />
            </label>
          </div>
          <p style={{ fontSize: 12, color: '#5c6d66' }}>Se suma a la caja elegida y baja el saldo del cliente. Puede ser un pago parcial.</p>
          <button type="button" style={boton} disabled={pend} onClick={cobrar}>{pend ? 'Registrando…' : 'Registrar recibo'}</button>{' '}
          <button type="button" style={botonSecundario} disabled={pend} onClick={() => setRec({ ...rec, abierto: false })}>Cancelar</button>
        </div>
      )}
      {abierta && (
        <div style={{ marginTop: 10 }}>
          <p style={{ fontSize: 12, color: '#5c6d66' }}>
            Saldo positivo = {tipo === 'cliente' ? 'el cliente nos debe' : 'le debemos al proveedor'}; negativo = saldo a favor. Los movimientos no se editan: se corrigen con una reversión. La columna «Saldo» es lo que quedó después de cada movimiento.{tipo === 'cliente' && ' Las ventas cobradas en el momento aparecen en gris en el importe: no cambian el saldo, que muestra el que tenía el cliente en ese momento.'}
          </p>
          {msg && !rec.abierto && !dev.abierto && !ord.abierto && <div style={estiloError}>{msg}</div>}
          {puedeOperar && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', marginBottom: 10 }}>
              <label style={{ ...etiqueta, flex: '1 1 140px', marginBottom: 0 }}>Tipo
                <select style={campo} value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })}>
                  <option value="ajuste">Ajuste</option><option value="saldo_inicial">Saldo inicial</option>
                </select>
              </label>
              <label style={{ ...etiqueta, flex: '1 1 120px', marginBottom: 0 }}>Importe (− reduce)
                <input style={campo} inputMode="decimal" value={f.importe} onChange={(e) => setF({ ...f, importe: e.target.value })} />
              </label>
              <label style={{ ...etiqueta, flex: '2 1 200px', marginBottom: 0 }}>Concepto
                <input style={campo} value={f.concepto} onChange={(e) => setF({ ...f, concepto: e.target.value })} />
              </label>
              <button type="button" style={boton} disabled={pend} onClick={enviar}>Registrar</button>
            </div>
          )}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={celda}>Fecha</th><th style={celda}>Tipo</th><th style={celda}>Concepto</th><th style={celda}>Importe</th><th style={celda}>Saldo</th><th style={celda}>Usuario</th><th style={celda}></th></tr></thead>
              <tbody>
                {filas.map((m) => (
                  <tr key={m.id} style={{ opacity: m.revertido ? 0.5 : 1 }}>
                    <td style={celda}>{m.fecha}</td><td style={celda}>{TIPOS[m.tipo] ?? m.tipo}{m.revertido ? (EN_CAJA.includes(m.tipo) ? ' (anulada)' : ' (revertido)') : ''}</td>
                    <td style={celda}>{m.concepto}{m.cobro ? ` · ${EN_CAJA.includes(m.tipo) && m.esNota ? 'devuelta con' : 'cobrada con'} ${m.cobro}` : ''}</td><td style={{ ...celda, color: EN_CAJA.includes(m.tipo) ? '#8a9a93' : undefined }}>{m.importe}</td><td style={{ ...celda, fontWeight: 600 }}>{m.saldo}</td><td style={celda}>{m.usuario}</td>
                    <td style={celda}>
                      {m.ventaId && <Link href={`/ventas/${m.ventaId}`} style={{ color: '#1c9764', marginRight: 8 }}>Ver venta</Link>}
                      {m.ventaId && ['venta', 'venta_caja'].includes(m.tipo) && !m.revertido && puedeOperar && <Link href={`/ventas/nueva?editar=${m.ventaId}`} style={{ color: '#1c9764', marginRight: 8 }}>Editar</Link>}
                      {m.ventaId && !m.revertido && ['venta', 'nota_credito', 'credito_a_retirar', ...EN_CAJA].includes(m.tipo) && <Link href={`/comprobante/ventas/${m.ventaId}`} target="_blank" style={{ color: '#1c9764', marginRight: 8 }}>Comprobante / PDF</Link>}
                      {m.notaCreditoCompraId && <Link href={`/compras/nota-de-credito/${m.notaCreditoCompraId}`} style={{ color: '#1c9764', marginRight: 8 }}>Ver nota de crédito</Link>}
                      {m.compraId && <Link href={`/compras/${m.compraId}`} style={{ color: '#1c9764', marginRight: 8 }}>Ver compra</Link>}
                      {m.compraId && m.tipo === 'compra' && !m.revertido && puedeOperar && <Link href={`/compras/nueva?editar=${m.compraId}`} style={{ color: '#1c9764', marginRight: 8 }}>Editar</Link>}
                      {m.ordenPagoId && <Link href={`/ordenes-pago/${m.ordenPagoId}`} style={{ color: '#1c9764', marginRight: 8 }}>Ver orden de pago</Link>}
                      {m.reciboId && <Link href={`/recibos/${m.reciboId}`} style={{ color: '#1c9764', marginRight: 8 }}>Ver recibo</Link>}
                      {m.devolucionId && <Link href={`/devoluciones/${m.devolucionId}`} style={{ color: '#1c9764', marginRight: 8 }}>Ver devolución</Link>}
                      {conRecibos && m.tipo === 'venta' && !m.revertido && (<button type="button" style={botonSecundario} disabled={pend} onClick={() => abrirRecibo(m)}>Agregar recibo de pago</button>)}
                      {tipo === 'cliente' && puedeOperar && m.ventaId && m.ventaNumero && !m.revertido && ['venta', 'nota_credito', 'credito_a_retirar', ...EN_CAJA].includes(m.tipo) && (<AnularVenta id={m.ventaId} numero={m.ventaNumero} esNota={!!m.esNota} />)}
                      {conOrdenes && m.tipo === 'compra' && !m.revertido && (<button type="button" style={botonSecundario} disabled={pend} onClick={() => abrirOrden(m)}>Agregar orden de pago</button>)}
                      {puedeOperar && !m.revertido && !['reversion', 'venta', 'recibo', 'nota_credito', 'devolucion_pago', 'compra', 'orden_pago', 'nota_credito_compra', 'comision_revendedor', 'credito_a_retirar', ...EN_CAJA].includes(m.tipo) && (<button type="button" style={botonSecundario} disabled={pend} onClick={() => revertir(m.id)}>Revertir</button>)}
                    </td>
                  </tr>
                ))}
                {filas.length === 0 && (<tr><td style={celda} colSpan={7}>Sin movimientos.</td></tr>)}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
