import Link from 'next/link';
import { notFound } from 'next/navigation';
import { tarjeta } from '../../../../../lib/estilos.ts';
import { obtenerConciliacion } from '../../../../../lib/conciliaciones.ts';
import { sesionObligatoria } from '../../../../../lib/sesion.ts';
import { aCentavos, formatearPesos } from '../../../../../../../packages/dominio/src/index.ts';
import Deshacer from './Deshacer.tsx';

export const dynamic = 'force-dynamic';

const fecha = (d: Date) => new Date(d).toLocaleString('es-AR', { hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' });

export default async function DetalleConciliacion({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await sesionObligatoria();
  const k = await obtenerConciliacion(s, id);
  if (!k) notFound();
  const $ = (n: string) => formatearPesos(aCentavos(n));
  const celda = { padding: '6px 8px', borderBottom: '1px solid #d3e6de', fontSize: 14, textAlign: 'left' as const };
  return (
    <main style={{ maxWidth: 800, margin: '0 auto', padding: 24 }}>
      <Link href={`/cajas/${k.cajaId}/conciliar`} style={{ color: '#1c9764', fontSize: 13 }}>← Conciliar {k.caja}</Link>
      <h1 style={{ fontFamily: 'Georgia, serif' }}>Conciliación N° {k.numero}{k.estado === 'deshecha' ? ' (deshecha)' : ''}</h1>
      {k.estado === 'deshecha' && (
        <div style={{ background: '#fbeae0', color: '#b4571a', borderRadius: 8, padding: '8px 12px', marginBottom: 12 }}>
          Deshecha el {k.deshechaEn ? fecha(k.deshechaEn) : ''}: {k.motivoDeshacer}. Sus movimientos volvieron a quedar pendientes.
        </div>
      )}
      <div style={tarjeta}>
        <div><b>Caja:</b> {k.caja}{k.destino ? ` → ${k.destino}` : ''}</div>
        <div><b>Fecha:</b> {fecha(k.fecha)}{k.usuario ? ` · ${k.usuario}` : ''}</div>
        <div><b>Esperado:</b> {$(k.esperado)} ({k.movimientos} movimientos)</div>
        <div><b>Neto acreditado:</b> {$(k.neto)}</div>
        <div style={{ color: aCentavos(k.diferencia) === 0 ? undefined : '#b4571a' }}><b>Diferencia:</b> {$(k.diferencia)}{k.motivo ? ` · ${k.motivo}` : ''}</div>
        {k.saldoApp !== null && <div><b>Saldo de la app:</b> {$(k.saldoApp)}{aCentavos(k.ajusteApp) !== 0 ? ` · caja ajustada en ${$(k.ajusteApp)}` : ''}</div>}
        {k.nota && <div><b>Nota:</b> {k.nota}</div>}
      </div>
      <div style={{ ...tarjeta, overflowX: 'auto' }}>
        <b>Movimientos conciliados</b>
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}>
          <thead><tr><th style={celda}>Fecha</th><th style={celda}>Concepto</th><th style={celda}>Usuario</th><th style={celda}>Importe</th></tr></thead>
          <tbody>
            {k.items.map((m) => (
              <tr key={m.id}><td style={celda}>{fecha(m.fecha)}</td><td style={celda}>{m.concepto}</td><td style={celda}>{m.usuario}</td><td style={{ ...celda, textAlign: 'right' }}>{$(m.importe)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {k.estado === 'vigente' && <Deshacer id={k.id} />}
    </main>
  );
}
