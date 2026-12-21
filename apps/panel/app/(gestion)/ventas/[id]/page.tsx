import Link from 'next/link';
import { notFound } from 'next/navigation';
import { obtenerVenta } from '../../../../lib/ventas.ts';
import { aviso, boton, tarjeta } from '../../../../lib/estilos.ts';
import { sesionObligatoria } from '../../../../lib/sesion.ts';
import { aCentavos, formatearCantidad, formatearPesos, muestraIvaDetallado } from '../../../../../../packages/dominio/src/index.ts';
import { ETIQUETAS_COMPROBANTE as ETIQUETAS } from '../../../../lib/etiquetas.ts';
import { arcaConectado, comprobanteFiscal, esFiscal, fechaLegible } from '../../../../lib/facturacion.ts';
import AnularVenta from './AnularVenta.tsx';
import EmitirArca from './EmitirArca.tsx';
import SepararRecibo from './SepararRecibo.tsx';

export const dynamic = 'force-dynamic';

export default async function Venta({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ avisos?: string }> }) {
  const { id } = await params;
  const { avisos } = await searchParams;
  const s = await sesionObligatoria();
  const [v, fiscal, conectado] = await Promise.all([obtenerVenta(s, id), comprobanteFiscal(s, id), arcaConectado(s)]);
  if (!v) notFound();
  // D-064: con comprobante en ARCA (emitido o en curso) la venta ya no se edita ni se anula; se corrige con nota de crédito.
  const bloqueada = fiscal !== null && fiscal.estado !== 'rechazado';
  const $ = (n: string) => formatearPesos(aCentavos(n));
  const celda = { padding: '6px 8px', borderBottom: '1px solid #d3e6de', fontSize: 14, textAlign: 'left' as const };
  const esNota = v.comprobante === 'nota_credito';
  const esFactura = muestraIvaDetallado(v.comprobante); // Factura A o B: con IVA discriminado (D-043)
  return (
    <main style={{ maxWidth: 900, margin: '0 auto', padding: 24 }}>
      <h1 style={{ fontFamily: 'Georgia, serif' }}>{esNota ? 'Nota de crédito' : 'Venta'} N° {v.numero}{v.estado === 'anulada' ? ' (anulada)' : ''}</h1>
      {avisos && <div style={{ ...aviso, background: '#fff4cc', color: '#8a6d00' }}>⚠ Stock negativo: {avisos}</div>}
      {v.estado === 'anulada' && (
        <div style={{ ...aviso, background: '#fbeae0', color: '#b4571a' }}>
          Venta anulada{v.anuladaEn ? ` el ${v.anuladaEn.toLocaleString('es-AR', { hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' })}` : ''}{v.motivoAnulacion ? ` · Motivo: ${v.motivoAnulacion}` : ''}. Sus movimientos de caja, stock y cuenta corriente fueron revertidos.
        </div>
      )}
      {esNota && v.origen && (
        <div style={aviso}>Devolución de la <Link href={`/ventas/${v.origen.id}`} style={{ color: '#1b5f63', fontWeight: 600 }}>venta N° {v.origen.numero}</Link>. {v.cobro === 'Cuenta corriente' ? 'Se descontó de la cuenta corriente del cliente.' : 'La plata salió de la caja.'}</div>
      )}
      {v.aRetirar && (
        <div style={{ ...aviso, background: '#eef8f3', color: '#1c7a52' }}>
          {esNota
            ? 'Devolución de un crédito por mercadería a retirar: la plata salió de la caja y ese importe dejó de estar a favor del cliente.'
            : 'Crédito por mercadería a retirar: se cobró y el total quedó a favor del cliente. Cuando retire, la venta con los productos se deja en cuenta corriente y se descuenta de este crédito. No suma en las estadísticas de ventas (se cuenta la venta del retiro).'}
        </div>
      )}
      {v.notasCredito.length > 0 && (
        <div style={aviso}>Notas de crédito de esta venta: {v.notasCredito.map((n, i) => (<span key={n.id}>{i > 0 ? ', ' : ''}<Link href={`/ventas/${n.id}`} style={{ color: '#1b5f63', fontWeight: 600 }}>N° {n.numero} ({$(n.total)})</Link></span>))}</div>
      )}
      <div style={tarjeta}>
        <div><b>Cliente:</b> <Link href={`/clientes/${v.clienteId}`} style={{ color: '#1c9764' }}>{v.cliente}</Link></div>
        <div><b>Fecha:</b> {v.fecha.toLocaleString('es-AR', { hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' })}</div>
        <div><b>Comprobante:</b> {ETIQUETAS[v.comprobante] ?? v.comprobante}{v.nroComprobante ? ` N° ${v.nroComprobante}` : ''}</div>
        {v.pagos.length > 1
          ? v.pagos.map((p, i) => (
              <div key={i}><b>Pago {i + 1}:</b> {p.medio} · {p.caja} · {$(p.importe)}{aCentavos(p.comision) > 0 ? ` (comisión ${$(p.comision)})` : ''}</div>
            ))
          : <div><b>{esNota ? 'Devolución:' : 'Cobro:'}</b> {v.cobro}{aCentavos(v.comision) > 0 ? ` (comisión ${$(v.comision)})` : ''}</div>}
        {v.revendedor && (
          <div><b>Revendedor:</b> <Link href={`/proveedores/${v.revendedor.id}`} style={{ color: '#1c9764' }}>{v.revendedor.nombre}</Link>
            {' '}· {Number(v.revendedor.pct)}% {v.revendedor.base === 'con_iva' ? 'con' : 'sin'} IVA · comisión acreditada {$(v.revendedor.acreditada)}
            {v.revendedor.acredita === 'cobro' ? ' (se acredita a medida que se cobra)' : ''}</div>
        )}
        {v.lista && <div><b>Lista de precios:</b> {v.lista}</div>}
        {v.usuario && <div><b>Cargó:</b> {v.usuario}</div>}
      </div>
      <div style={{ ...tarjeta, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={celda}>Producto</th><th style={celda}>Cant.</th><th style={celda}>Precio</th><th style={celda}>Desc.</th>{esFactura && <th style={celda}>IVA</th>}<th style={celda}>Total</th></tr></thead>
          <tbody>
            {v.renglones.map((r, i) => (
              <tr key={i}>
                <td style={celda}>{r.descripcion}</td><td style={celda}>{formatearCantidad(r.cantidad)}</td><td style={celda}>{$(r.precio)}</td>
                <td style={celda}>{Number(r.descuentoPct) ? `${r.descuentoPct}%` : ''}</td>{esFactura && <td style={celda}>{Number(r.iva)}%</td>}<td style={celda}>{$(r.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ textAlign: 'right', marginTop: 10 }}>
          {aCentavos(v.descuentoTotal) > 0 && <div>Subtotal {$(v.subtotal)} · Descuento {v.descuentoPct}%: −{$(v.descuentoTotal)}</div>}
          {aCentavos(v.descuentoTotal) < 0 && <div>Subtotal {$(v.subtotal)} · Recargo {String(-Number(v.descuentoPct))}%: +{$(v.descuentoTotal.replace('-', ''))}</div>}
          <div style={{ fontSize: 20 }}><b>Total {$(v.total)}</b></div>
          {esFactura && <div style={{ color: '#5c6d66', fontSize: 13 }}>IVA incluido en el total: {$(v.ivaIncluido)}</div>}
        </div>
        {v.nota && <p style={{ fontSize: 14 }}><b>Nota:</b> {v.nota}</p>}
      </div>
      {(v.recibos.length > 0 || v.pendienteDeCobro !== null) && (
        <div style={tarjeta}>
          <b>Recibos de esta venta</b>
          {v.pendienteDeCobro !== null && <div style={{ fontSize: 14, margin: '4px 0' }}>Pendiente de cobro: <b>{$(v.pendienteDeCobro)}</b></div>}
          {v.recibos.map((r) => (
            <div key={r.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 0', borderBottom: '1px solid #d3e6de', fontSize: 14, opacity: r.estado === 'anulado' ? 0.5 : 1 }}>
              <span style={{ flex: 1 }}>
                <Link href={`/recibos/${r.id}`} style={{ color: '#1c9764' }}>Recibo N° {r.numero}</Link> · {r.fecha.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })} · {r.cobro}{r.estado === 'anulado' ? ' (anulado)' : ''}
              </span>
              <b>{$(r.importe)}</b>
              {r.estado !== 'anulado' && <Link href={`/comprobante/recibos/${r.id}`} target="_blank" style={{ color: '#1c9764', fontSize: 13 }}>Imprimir / enviar</Link>}
              {r.estado !== 'anulado' && <Link href={`/recibos/${r.id}`} style={{ color: '#1c9764', fontSize: 13 }}>Ver / anular</Link>}
            </div>
          ))}
          {v.recibos.length === 0 && <div style={{ fontSize: 13, color: '#5c6d66' }}>Todavía no hay recibos imputados a esta venta. Se cargan desde la cuenta corriente del cliente («Agregar recibo de pago»).</div>}
          {v.pendienteDeCobro !== null && aCentavos(v.pendienteDeCobro) > 0 && v.estado === 'cerrada' && (
            <Link href={`/clientes/${v.clienteId}#cc`} style={{ color: '#1c9764', fontSize: 13 }}>Cobrar desde la cuenta corriente</Link>
          )}
        </div>
      )}
      {v.estado === 'cerrada' && esFiscal(v.comprobante) && (fiscal || conectado) && (
        <div style={tarjeta}>
          <b>Factura electrónica (ARCA)</b>
          {fiscal?.estado === 'emitido' && (
            <div style={{ fontSize: 14, marginTop: 4 }}>
              {fiscal.nombre} N° <b>{fiscal.numeroTexto}</b> · CAE <b>{fiscal.cae}</b> (vence {fechaLegible(fiscal.caeVence!)}){fiscal.ambiente === 'homologacion' ? ' · de prueba (homologación)' : ''}
              {fiscal.detalle && <div style={{ fontSize: 12, color: '#5c6d66' }}>Observaciones de ARCA: {fiscal.detalle}</div>}
            </div>
          )}
          {fiscal?.estado === 'pendiente' && <div style={{ fontSize: 14, marginTop: 4 }}>Pedido a ARCA sin respuesta todavía ({fiscal.nombre} {fiscal.numeroTexto}). Al reintentar se verifica en ARCA antes de pedirlo de nuevo.</div>}
          {fiscal?.estado === 'rechazado' && <div style={{ ...aviso, background: '#fbeae0', color: '#b4571a', marginTop: 6, marginBottom: 0 }}>Rechazado por ARCA: {fiscal.detalle}</div>}
          {!fiscal && <div style={{ fontSize: 14, marginTop: 4, color: '#5c6d66' }}>Todavía no se emitió en ARCA.</div>}
          {conectado && fiscal?.estado !== 'emitido' && <EmitirArca id={v.id} texto={fiscal ? 'Reintentar en ARCA' : 'Emitir en ARCA'} />}
        </div>
      )}
      <Link href={`/comprobante/ventas/${v.id}`} target="_blank" style={{ ...boton, textDecoration: 'none', marginRight: 8 }}>Comprobante / PDF</Link>
      {v.estado === 'cerrada' && !esNota && !bloqueada && v.notasCredito.length === 0 && <Link href={`/ventas/nueva?editar=${v.id}`} style={{ ...boton, textDecoration: 'none', marginRight: 8 }}>Editar</Link>}
      {v.estado === 'cerrada' && !esNota && <Link href={`/ventas/${v.id}/nota-de-credito`} style={{ ...boton, textDecoration: 'none', marginRight: 8 }}>Hacer nota de crédito</Link>}
      {v.estado === 'cerrada' && !esNota && !bloqueada && !v.enCuentaCorriente && v.notasCredito.length === 0 && aCentavos(v.total) > 0 && <SepararRecibo id={v.id} numero={v.numero} />}
      {v.estado === 'cerrada' && !bloqueada && <AnularVenta id={v.id} numero={v.numero} esNota={esNota} />}
    </main>
  );
}
