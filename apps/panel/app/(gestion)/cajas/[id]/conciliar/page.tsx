import Link from 'next/link';
import { notFound } from 'next/navigation';
import { tarjeta } from '../../../../../lib/estilos.ts';
import { datosParaConciliar, historialDeConciliaciones } from '../../../../../lib/conciliaciones.ts';
import { sesionObligatoria } from '../../../../../lib/sesion.ts';
import { aCentavos, formatearPesos } from '../../../../../../../packages/dominio/src/index.ts';
import { puede, type Rol } from '../../../../../../../packages/seguridad/src/index.ts';
import Conciliar from './Conciliar.tsx';

export const dynamic = 'force-dynamic';

const fecha = (d: Date) => new Date(d).toLocaleString('es-AR', { hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' });

/** Conciliación de una caja digital (D-048): movimientos pendientes para tildar, lo acreditado y el historial. */
export default async function ConciliarCaja({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await sesionObligatoria();
  const d = await datosParaConciliar(s, id);
  if (!d) notFound();
  const historial = await historialDeConciliaciones(s, id, 30);
  const esAdmin = puede({ rol: s.rol as Rol, permisos: s.permisos, activo: true, cajasVisibles: null }, 'ajustes');
  const $ = (n: string) => formatearPesos(aCentavos(n));
  return (
    <main style={{ maxWidth: 900, margin: '0 auto', padding: 24 }}>
      <Link href={`/cajas/${id}`} style={{ color: '#1c9764', fontSize: 13 }}>← {d.caja.nombre}</Link>
      <h1 style={{ fontFamily: 'Georgia, serif' }}>Conciliar {d.caja.nombre}</h1>
      {d.caja.tipo !== 'digital'
        ? <div style={tarjeta}>Solo se concilian las cajas digitales. Las de efectivo se controlan con el arqueo al cerrar.</div>
        : (
          <Conciliar
            caja={{ id: d.caja.id, nombre: d.caja.nombre, saldo: $(d.caja.saldo), abierta: d.caja.abierta }}
            config={d.config} destinos={d.destinos} esAdmin={esAdmin}
            ultima={d.ultima ? fecha(d.ultima) : null}
            pendientes={d.pendientes.map((m) => ({ id: m.id, fecha: fecha(m.fecha), dia: new Date(m.fecha).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }), tipo: m.tipo, concepto: m.concepto ?? '', importe: m.importe, usuario: m.usuario ?? '' }))}
          />
        )}
      <div style={tarjeta}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <b>Historial de conciliaciones</b>
          {historial.length > 0 && <a href={`/cajas/${id}/conciliaciones`} style={{ color: '#1c9764', fontSize: 13 }}>Descargar CSV</a>}
        </div>
        {historial.map((h) => (
          <Link key={h.id} href={`/cajas/conciliaciones/${h.id}`} style={{ display: 'flex', gap: 8, padding: '7px 4px', borderBottom: '1px solid #d3e6de', fontSize: 14, color: 'inherit', textDecoration: 'none', opacity: h.estado === 'deshecha' ? 0.5 : 1 }}>
            <span style={{ flex: 1 }}>
              <span style={{ color: '#1c9764' }}>N° {h.numero}</span> · {fecha(h.fecha)} · {h.movimientos} mov.{h.destino ? ` → ${h.destino}` : ''}{h.estado === 'deshecha' ? ' (deshecha)' : ''}
              {aCentavos(h.diferencia) !== 0 && <div style={{ fontSize: 12, color: '#b4571a' }}>Diferencia {$(h.diferencia)}: {h.motivo}</div>}
            </span>
            <b>{$(h.neto)}</b>
          </Link>
        ))}
        {historial.length === 0 && <div style={{ fontSize: 13, color: '#5c6d66', marginTop: 6 }}>Todavía no se concilió esta caja.</div>}
      </div>
    </main>
  );
}
