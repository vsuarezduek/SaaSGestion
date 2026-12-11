import Link from 'next/link';
import { listarCajasParaAjustes } from '../../../../lib/cajas.ts';
import { exigir } from '../../../../lib/permisos.ts';
import { sesionObligatoria } from '../../../../lib/sesion.ts';
import { aCentavos, formatearPesos } from '../../../../../../packages/dominio/src/index.ts';
import NuevaCaja from '../../cajas/NuevaCaja.tsx';
import EditorCaja from './EditorCaja.tsx';

export const dynamic = 'force-dynamic';

/** Ajustes → Cajas: solo las cajas (los medios de pago van en su propia sección, Ajustes → Retenciones y medios). */
export default async function AjustesCajas() {
  const s = await sesionObligatoria();
  exigir(s, 'ajustes');
  const cajas = await listarCajasParaAjustes(s);
  const activas = cajas.filter((c) => c.activa);
  return (
    <main style={{ maxWidth: 900, margin: '0 auto', padding: 24 }}>
      <h1 style={{ fontFamily: 'Georgia, serif' }}>Cajas</h1>
      <p style={{ color: '#5c6d66', fontSize: 14 }}>
        Una caja que no concilia (efectivo) se cuenta al cerrar (arqueo). Una que concilia (digital) se controla contra la app o el banco:
        elegí con qué caja concilia, es decir, a cuál pasa el neto acreditado. El impuesto por transacción se aplica a los pagos que salen de la caja.
        Una caja se archiva cuando está cerrada y sin saldo; una archivada se puede eliminar: deja de aparecer, pero su historial se conserva.
        Los medios de pago se configuran en <Link href="/ajustes/medios" style={{ color: '#1c9764' }}>Retenciones y medios</Link>.
      </p>
      <NuevaCaja />
      {cajas.map((c) => (
        <EditorCaja key={[c.id, c.nombre, c.tipo, c.impuestoTransaccion, c.conciliarDestinoId, c.conciliarFrecuencia, c.activa].join('|')}
          caja={{
            id: c.id, nombre: c.nombre, tipo: c.tipo, impuesto: String(c.impuestoTransaccion), activa: c.activa, abierta: c.abierta,
            saldo: formatearPesos(aCentavos(c.saldo)), destinoId: c.conciliarDestinoId ?? '', frecuencia: c.conciliarFrecuencia ?? '',
          }}
          otras={activas.filter((o) => o.id !== c.id).map((o) => ({ id: o.id, nombre: o.nombre }))}
          primera={c.id === activas[0]?.id} ultima={c.id === activas[activas.length - 1]?.id} />
      ))}
    </main>
  );
}
