import { notFound } from 'next/navigation';
import { cierreReabrible, listarCajas, movimientosDeCaja, obtenerCaja, resumenDelTurno } from '../../../../lib/cajas.ts';
import { sesionObligatoria } from '../../../../lib/sesion.ts';
import { aCentavos, formatearPesos } from '../../../../../../packages/dominio/src/index.ts';
import { datosParaConciliar } from '../../../../lib/conciliaciones.ts';
import { puede, type Rol } from '../../../../../../packages/seguridad/src/index.ts';
import DetalleCaja from './DetalleCaja.tsx';

const fecha = (d: Date) => new Date(d).toLocaleString('es-AR', { hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' });

export const dynamic = 'force-dynamic';

export default async function Caja({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ todos?: string }> }) {
  const { id } = await params;
  const { todos } = await searchParams;
  const s = await sesionObligatoria();
  const caja = await obtenerCaja(s, id);
  if (!caja) notFound();
  const [movs, resumen, otras, reabrible] = await Promise.all([movimientosDeCaja(s, id, todos ? 200 : 10), resumenDelTurno(s, id), listarCajas(s), cierreReabrible(s, id)]);
  const $ = (n: string) => formatearPesos(aCentavos(n));
  // Conciliar se hace en una ventana emergente sobre la caja (el historial sigue en /cajas/[id]/conciliar).
  const dc = caja.tipo === 'digital' ? await datosParaConciliar(s, id) : null;
  const conciliar = dc ? {
    caja: { id: dc.caja.id, nombre: dc.caja.nombre, saldo: $(dc.caja.saldo), abierta: dc.caja.abierta },
    config: dc.config,
    esAdmin: puede({ rol: s.rol as Rol, permisos: s.permisos, activo: true, cajasVisibles: null }, 'ajustes'),
    ultima: dc.ultima ? fecha(dc.ultima) : null,
    pendientes: dc.pendientes.map((m) => ({ id: m.id, fecha: fecha(m.fecha), dia: new Date(m.fecha).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }), tipo: m.tipo, concepto: m.concepto ?? '', importe: m.importe, usuario: m.usuario ?? '' })),
  } : null;
  return (
    <main style={{ maxWidth: 800, margin: '0 auto', padding: 24 }}>
      <h1 style={{ fontFamily: 'Georgia, serif' }}>{caja.abierta ? '🔓' : '🔒'} {caja.nombre}</h1>
      <DetalleCaja
        caja={{ id: caja.id, nombre: caja.nombre, tipo: caja.tipo, abierta: caja.abierta, saldo: $(caja.saldo), saldoCrudo: caja.saldo }}
        resumen={resumen ? { apertura: $(resumen.apertura), ingresos: $(resumen.ingresos), egresos: $(resumen.egresos), movimientos: resumen.movimientos, porConcepto: resumen.porConcepto } : null}
        otras={otras.filter((c) => c.id !== id).map((c) => ({ id: c.id, nombre: c.nombre, abierta: c.abierta }))}
        movimientos={movs.map((m) => ({ id: m.id, fecha: m.fecha.toLocaleString('es-AR', { hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' }), tipo: m.tipo, concepto: m.concepto ?? '', importe: $(m.importe), usuario: m.usuario ?? '', revertido: m.revertido, origen: m.origen, conciliado: m.conciliado }))}
        verTodos={Boolean(todos)}
        reabrible={reabrible}
        conciliar={conciliar}
      />
    </main>
  );
}
