import Link from 'next/link';
import { redirect } from 'next/navigation';
import { aCentavos, formatearPesos } from '../../../../../../packages/dominio/src/index.ts';
import { ErrorDeUsuario } from '../../../../lib/errores.ts';
import { error, pagina, tarjeta } from '../../../../lib/estilos.ts';
import { periodoDe } from '../../../../lib/estadisticas.ts';
import { informeCompras, informeVentas } from '../../../../lib/informesComprobantes.ts';
import { sesionActual } from '../../../../lib/sesion.ts';

export const dynamic = 'force-dynamic';

/** Los comprobantes de una barra de Estadísticas (D-053): sale del informe de Ventas o Compras (D-051), filtrado por el grupo y el valor tocados. */
export default async function ComprobantesDeBarra({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await sesionActual();
  if (!s) redirect('/ingresar');
  const q = await searchParams;
  const tipo = q.tipo === 'compras' ? 'compras' : 'ventas';
  let fila = null, titulo = '', problema = '', nombre = '';
  try {
    const periodo = periodoDe(undefined, q.desde, q.hasta);
    nombre = `${periodo.desde.split('-').reverse().join('/')} al ${periodo.hasta.split('-').reverse().join('/')}`;
    const inf = tipo === 'compras' ? await informeCompras(s, periodo) : await informeVentas(s, periodo);
    const g = inf.grupos.find((x) => x.clave === q.grupo);
    if (!g) throw new ErrorDeUsuario('El gráfico no existe');
    titulo = g.titulo;
    fila = g.filas.find((f) => f.etiqueta === q.valor) ?? null;
  } catch (e) {
    if (!(e instanceof ErrorDeUsuario)) throw e;
    problema = e.message;
  }
  const fecha = (d: Date) => d.toLocaleString('es-AR', { hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  const ruta = tipo === 'compras' ? '/compras' : '/ventas';
  return (
    <main style={{ ...pagina, maxWidth: 760 }}>
      <p><Link href={`/estadisticas?desde=${q.desde ?? ''}&hasta=${q.hasta ?? ''}`} style={{ color: '#1c9764' }}>← Volver a Estadísticas</Link></p>
      <h1 style={{ marginTop: 0 }}>{tipo === 'compras' ? 'Compras' : 'Ventas'}: {q.valor}</h1>
      {problema && <p style={error}>{problema}</p>}
      {!problema && <p style={{ color: '#5c6d66', marginTop: 0 }}>{titulo} · {nombre}</p>}
      {!problema && !fila && <p style={{ color: '#5c6d66' }}>No hay comprobantes para esa barra en el período.</p>}
      {fila && (
        <div style={tarjeta}>
          <div style={{ marginBottom: 8 }}>Total: <b>{formatearPesos(aCentavos(fila.total))}</b> · {fila.cantidad} comprobante{fila.cantidad === 1 ? '' : 's'}</div>
          {fila.comprobantes.map((c) => (
            <div key={c.id} style={{ display: 'flex', gap: 8, padding: '5px 0', borderBottom: '1px solid #e6efeb', fontSize: 14 }}>
              <Link href={`${ruta}/${c.id}`} style={{ color: '#1c9764', minWidth: 90 }}>{c.esNota ? 'NC ' : ''}N° {c.numero}</Link>
              <span style={{ color: '#5c6d66' }}>{fecha(c.fecha)}</span>
              <span style={{ flex: 1 }}>{c.quien}</span>
              <b>{c.esNota ? '−' : ''}{formatearPesos(Math.abs(aCentavos(c.total)))}</b>
            </div>
          ))}
          {fila.comprobantes.length >= 100 && <div style={{ fontSize: 12, color: '#5c6d66', marginTop: 6 }}>Se muestran los últimos 100.</div>}
        </div>
      )}
    </main>
  );
}
