// Informe de ventas o compras dentro de su sección (ítem 6, D-051). Componente de servidor: el período va en la URL
// (inf, inf_desde, inf_hasta) para no pisar la búsqueda ni el «ver todas».
import Link from 'next/link';
import type { Informe } from '../../lib/informesComprobantes.ts';
import { aCentavos, formatearPesos } from '../../../../packages/dominio/src/index.ts';
import { boton, botonSecundario, campo, tarjeta } from '../../lib/estilos.ts';

const OPCIONES: [string, string][] = [['hoy', 'Hoy'], ['7d', '7 días'], ['30d', '30 días'], ['mes', 'Este mes'], ['mes_anterior', 'Mes anterior'], ['anio', 'Este año']];
const fecha = (d: Date) => d.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: '2-digit' });
const dma = (iso: string) => iso.split('-').reverse().join('/');

export default function InformeComprobantes({ titulo, informe, ruta, opcion, error }: { titulo: string; informe: Informe | null; ruta: string; opcion?: string; error?: string }) {
  const abierto = Boolean(opcion || error);
  return (
    <details open={abierto} style={tarjeta}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{titulo}{informe ? ` · ${informe.periodo.nombre} (${dma(informe.periodo.desde)} al ${dma(informe.periodo.hasta)})` : ''}</summary>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '10px 0' }}>
        {OPCIONES.map(([v, t]) => (
          <Link key={v} href={`${ruta}?inf=${v}`} style={{ ...(opcion === v ? boton : botonSecundario), textDecoration: 'none', padding: '5px 10px', fontSize: 13 }}>{t}</Link>
        ))}
        <form action={ruta} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
          <input type="hidden" name="inf" value="rango" />
          <input type="date" name="inf_desde" required style={{ ...campo, width: 'auto', marginTop: 0, padding: 5 }} aria-label="Desde" />
          <input type="date" name="inf_hasta" required style={{ ...campo, width: 'auto', marginTop: 0, padding: 5 }} aria-label="Hasta" />
          <button style={{ ...botonSecundario, padding: '5px 10px', fontSize: 13 }}>Ver</button>
        </form>
      </div>
      {error && <div style={{ color: '#b4571a', fontSize: 13 }}>{error}</div>}
      {informe && (
        <>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            {informe.resumen.map((r) => (
              <div key={r.etiqueta} style={{ flex: '1 1 130px', background: '#f0f8f5', borderRadius: 8, padding: '8px 10px' }}>
                <div style={{ fontSize: 12, color: '#5c6d66' }}>{r.etiqueta}</div>
                <div style={{ fontWeight: 700 }}>{r.pesos ? formatearPesos(aCentavos(r.valor)) : r.valor}</div>
              </div>
            ))}
          </div>
          {informe.grupos.map((g) => (
            <details key={g.clave} style={{ borderTop: '1px solid #e6efeb', padding: '6px 0' }}>
              <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 14 }}>{g.titulo} ({g.filas.length})</summary>
              {g.filas.length === 0 && <div style={{ fontSize: 13, color: '#5c6d66', padding: '4px 0' }}>Sin movimientos en el período.</div>}
              {g.filas.map((f) => (
                <details key={f.etiqueta} style={{ marginLeft: 12, fontSize: 13 }}>
                  <summary style={{ cursor: 'pointer', padding: '3px 0' }}>
                    <span>{f.etiqueta}</span> · <b>{formatearPesos(aCentavos(f.total))}</b> <span style={{ color: '#5c6d66' }}>({f.cantidad} comprobante{f.cantidad === 1 ? '' : 's'})</span>
                  </summary>
                  <div style={{ marginLeft: 14 }}>
                    {f.comprobantes.map((c) => (
                      <div key={c.id} style={{ padding: '2px 0' }}>
                        <Link href={`${ruta}/${c.id}`}>{c.esNota ? 'NC ' : ''}#{c.numero}</Link> · {fecha(c.fecha)} · {c.quien} · {c.esNota ? '−' : ''}{formatearPesos(Math.abs(aCentavos(c.total)))}
                      </div>
                    ))}
                    {f.comprobantes.length >= 100 && <div style={{ color: '#5c6d66' }}>Se muestran los últimos 100.</div>}
                  </div>
                </details>
              ))}
            </details>
          ))}
        </>
      )}
    </details>
  );
}
