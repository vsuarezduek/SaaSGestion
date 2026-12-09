import { aCentavos, formatearPesos } from '../../../../../packages/dominio/src/index.ts';
import type { ResumenPorConcepto } from '../../../lib/cajas.ts';

const $ = (n: string) => formatearPesos(aCentavos(n));
const fila = { display: 'flex', justifyContent: 'space-between', gap: 8, padding: '3px 0', fontSize: 14 } as const;

/** Resumen del turno por concepto (ventas por medio, cobros, pagos, comisiones, impuestos, transferencias, arqueo y anulaciones), con tickets. */
export default function ResumenConceptos({ r }: { r: ResumenPorConcepto }) {
  return (
    <div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 14, margin: '4px 0 8px' }}>
        <span>Tickets: <b>{r.tickets}</b></span>
        <span>Vendido: <b>{$(r.ventas)}</b></span>
        <span>Ticket promedio: <b>{$(r.ticketPromedio)}</b></span>
      </div>
      {r.conceptos.map((c) => (
        <div key={c.clave} style={{ borderBottom: '1px solid #d3e6de', padding: '4px 0' }}>
          <div style={fila}><span>{c.concepto} <span style={{ color: '#5c6d66', fontSize: 12 }}>({c.cantidad})</span></span><b style={{ color: aCentavos(c.importe) < 0 ? '#b4571a' : undefined }}>{$(c.importe)}</b></div>
          {c.detalle.map((d) => (
            <div key={d.nombre} style={{ ...fila, paddingLeft: 16, fontSize: 13, color: '#5c6d66' }}><span>{d.nombre} ({d.cantidad})</span><span>{$(d.importe)}</span></div>
          ))}
        </div>
      ))}
      {r.conceptos.length === 0 && <div style={{ fontSize: 13, color: '#5c6d66' }}>Sin movimientos en el turno.</div>}
    </div>
  );
}
