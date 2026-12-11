import { notFound } from 'next/navigation';
import { sesionObligatoria } from '../../../../lib/sesion.ts';
import { enlaceDeMail } from '../../../../lib/mail.ts';
import { obtenerConexion } from '../../../../lib/correo.ts';
import EnviarPorMail from '../../EnviarPorMail.tsx';
import { obtenerCliente } from '../../../../lib/personas.ts';
import { obtenerEmpresa } from '../../../../lib/empresa.ts';
import { obtenerRecibo } from '../../../../lib/recibos.ts';
import EncabezadoEmpresa from '../../EncabezadoEmpresa.tsx';
import { aCentavos, formatearPesos } from '../../../../../../packages/dominio/src/index.ts';
import BotonImprimir from '../../ventas/[id]/BotonImprimir.tsx';

export const dynamic = 'force-dynamic';

/** Recibo de pago para el cliente (D-052), listo para imprimir, guardar como PDF o mandar por mail. No muestra la caja ni la comisión. */
export default async function ComprobanteRecibo({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await sesionObligatoria();
  const [r, comercio, conexion] = await Promise.all([obtenerRecibo(s, id), obtenerEmpresa(s), obtenerConexion(s)]);
  if (!r) notFound();
  const cliente = await obtenerCliente(s, r.clienteId).catch(() => null);
  const importe = formatearPesos(aCentavos(r.importe));
  const fecha = r.fecha.toLocaleString('es-AR', { hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' });
  const concepto = r.ventaNumero ? `Pago de la venta N° ${r.ventaNumero}` : 'Pago a cuenta';
  const cuerpo = [
    `Hola ${r.cliente}, te mandamos el comprobante de tu pago del ${r.fecha.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}:`, '',
    `Recibo N° ${r.numero}: ${concepto}${r.medio ? ` (${r.medio})` : ''}`, `Total recibido: ${importe}`, '', 'Gracias por tu pago.', comercio.nombre, comercio.telefono ?? '', comercio.email ?? '',
  ].join('\n').trim();
  const mail = enlaceDeMail({ para: cliente?.email, cc: comercio.email, asunto: `Recibo N° ${r.numero} - ${comercio.nombre}`, cuerpo });
  const fila = (t: string, v: string) => <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #ccc', fontSize: 14 }}><span>{t}</span><b>{v}</b></div>;
  return (
    <main style={{ maxWidth: 800, margin: '0 auto', padding: 24, background: '#fff', color: '#000', minHeight: '100vh' }}>
      <style>{'@media print { .no-imprimir { display: none !important; } body { background: #fff !important; } main { padding: 0 !important; } }'}</style>
      <div className="no-imprimir" style={{ marginBottom: 16, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <BotonImprimir />
        {conexion ? (
          <EnviarPorMail tipo="recibo" id={r.id} destino={cliente?.email ?? ''} cuenta={conexion.cuenta} />
        ) : (
          <>
            <a href={mail} style={{ color: '#1c9764', fontWeight: 600 }}>Enviar por mail</a>
            <span style={{ fontSize: 12, color: '#5c6d66' }}>Se abre tu programa de mail con el texto escrito{cliente?.email ? '' : ' (el cliente no tiene mail cargado)'}. Para enviarlo directo con el comprobante, conectá tu casilla en Ajustes → Correo.</span>
          </>
        )}
      </div>
      <EncabezadoEmpresa empresa={comercio} hijos={
        <div style={{ textAlign: 'right', fontSize: 14 }}>
          <div style={{ fontSize: 13 }}>Recibo de pago</div>
          <div><b>Recibo N° {r.numero}</b>{r.estado === 'anulado' ? ' (ANULADO)' : ''}</div>
          <div>{fecha}</div>
        </div>
      } />
      <div style={{ margin: '12px 0', fontSize: 14 }}>
        <div><b>Recibimos de:</b> {r.cliente}</div>
      </div>
      {fila('Concepto', concepto)}
      {r.medio && fila('Medio de pago', r.medio)}
      <div style={{ textAlign: 'right', fontSize: 22, marginTop: 12 }}><b>Total recibido {importe}</b></div>
      {r.nota && <p style={{ fontSize: 13 }}><b>Nota:</b> {r.nota}</p>}
    </main>
  );
}
