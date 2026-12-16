import { redirect } from 'next/navigation';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { formatearCantidad, formatearPesos } from '../../../../../packages/dominio/src/index.ts';
import { ErrorDeUsuario } from '../../../lib/auth.ts';
import { botonSecundario, campo, error, pagina, tarjeta } from '../../../lib/estilos.ts';
import { estadisticasDe, periodoDe, variacion, type OrdenProductos, type Serie, type Tema } from '../../../lib/estadisticas.ts';
import { abcDeProductos, clientesNuevosYRecurrentes, clientesQueDejaron, productosSinMovimiento } from '../../../lib/estadisticasTemas.ts';
import { sesionActual } from '../../../lib/sesion.ts';
import BotonPng from './BotonPng.tsx';
import Pestanas, { TEMAS } from './Pestanas.tsx';
import Controles from './Controles.tsx';
import Grafico, { valorTexto } from './Grafico.tsx';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

const OPCIONES = [['hoy', 'Hoy'], ['7d', '7 días'], ['30d', '30 días'], ['mes', 'Este mes'], ['mes_anterior', 'Mes anterior'], ['anio', 'Este año']] as const;
const gris = { fontSize: 12, color: '#5c6d66' } as const;
const celda = { padding: '5px 8px', borderBottom: '1px solid #d3e6de', textAlign: 'left' as const, fontSize: 13 };
const der = { ...celda, textAlign: 'right' as const };
const fechaCorta = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : 'nunca');
/** El Resumen muestra el resultado y la evolución de las ventas; cada tema, sus gráficos (D-090). */
const SERIES_RESUMEN = ['resultado', 'tiempo'];

/** Tarjeta de indicador con la variación contra el período anterior (▲ sube, ▼ baja). */
function Indicador({ titulo, valor, actual, antes, menosEsMejor = false }: { titulo: string; valor: string; actual?: number; antes?: number; menosEsMejor?: boolean }) {
  const v = actual === undefined || antes === undefined ? null : variacion(actual, antes);
  const bueno = v !== null && (menosEsMejor ? v < 0 : v > 0);
  return (
    <div style={{ ...tarjeta, marginBottom: 0, padding: 12 }}>
      <div style={gris}>{titulo}</div>
      <div style={{ fontSize: 18, fontWeight: 700 }}>{valor}</div>
      {v !== null && <div style={{ fontSize: 12, fontWeight: 600, color: v === 0 ? '#5c6d66' : bueno ? '#1c9764' : '#b4571a' }}>{v > 0 ? '▲' : v < 0 ? '▼' : '='} {String(Math.abs(v)).replace('.', ',')} % vs. anterior</div>}
    </div>
  );
}

function SerieGrafico({ s, params, nombre }: { s: Serie; params: string; nombre: string }) {
  return (
    <details data-grafico open style={tarjeta}>
      <summary style={{ fontWeight: 600, cursor: 'pointer' }}>{s.titulo}</summary>
      <div style={{ marginTop: 10 }}>
        <Grafico serie={s} />
        {s.nota && <p style={{ fontSize: 12, color: '#5c6d66', margin: '6px 0 0' }}>{s.nota}</p>}
        <details className="no-imprimir" style={{ marginTop: 8 }}>
          <summary style={{ fontSize: 12, color: '#5c6d66', cursor: 'pointer' }}>Ver como tabla</summary>
          <table style={{ width: '100%', fontSize: 13, marginTop: 6 }}>
            {s.lineas ? (
              <>
                <thead><tr><th style={{ textAlign: 'left' }}>Período</th>{s.lineas.map((l) => <th key={l.nombre} style={{ textAlign: 'right' }}>{l.nombre}</th>)}</tr></thead>
                <tbody>{s.puntos.map((p, i) => <tr key={i}><td>{p.etiqueta}</td>{s.lineas!.map((l) => <td key={l.nombre} style={{ textAlign: 'right' }}>{valorTexto(l.puntos[i]!.valor, s.formato)}</td>)}</tr>)}</tbody>
              </>
            ) : (
              <tbody>{s.puntos.map((p, i) => <tr key={i}><td>{p.enlace ? <a href={p.enlace} style={{ color: '#1c9764' }}>{p.etiqueta}</a> : p.etiqueta}</td><td style={{ textAlign: 'right' }}>{valorTexto(p.valor, s.formato)}</td></tr>)}</tbody>
            )}
          </table>
        </details>
        <span className="no-imprimir">
          <a href={`/estadisticas/csv?${params}&serie=${s.clave}`} style={{ fontSize: 12 }}>CSV de este gráfico</a>
          <BotonPng nombre={`${s.clave}-${nombre}`} />
        </span>
      </div>
    </details>
  );
}

function Bloque({ titulo, nota, children }: { titulo: string; nota?: string; children: ReactNode }) {
  return (
    <details data-grafico open style={tarjeta}>
      <summary style={{ fontWeight: 600, cursor: 'pointer' }}>{titulo}</summary>
      {nota && <p style={{ ...gris, margin: '6px 0' }}>{nota}</p>}
      <div style={{ marginTop: 8, overflowX: 'auto' }}>{children}</div>
    </details>
  );
}

const enlaceInforme = (href: string, texto: string) => (
  <Link href={href} className="no-imprimir" style={{ ...botonSecundario, textDecoration: 'none', display: 'inline-block', marginBottom: 12 }}>{texto} →</Link>
);

export default async function Estadisticas({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sesion = await sesionActual();
  if (!sesion) redirect('/ingresar');
  const q = await searchParams;
  const tema: Tema = TEMAS.some(([t]) => t === q.tema) ? (q.tema as Tema) : 'resumen';
  const orden: OrdenProductos = q.orden === 'unidades' || q.orden === 'rentabilidad' ? q.orden : 'monto';
  let datos, problema = '';
  let extra: {
    abc?: Awaited<ReturnType<typeof abcDeProductos>>; sinMov?: Awaited<ReturnType<typeof productosSinMovimiento>>;
    dejaron?: Awaited<ReturnType<typeof clientesQueDejaron>>; nuevos?: Awaited<ReturnType<typeof clientesNuevosYRecurrentes>>;
  } = {};
  try {
    const periodo = periodoDe(q.p, q.desde, q.hasta);
    datos = await estadisticasDe(sesion, periodo, orden);
    if (tema === 'productos') extra = { abc: await abcDeProductos(sesion, periodo), sinMov: await productosSinMovimiento(sesion, 60) };
    if (tema === 'clientes') extra = { dejaron: await clientesQueDejaron(sesion, 60), nuevos: await clientesNuevosYRecurrentes(sesion, periodo) };
  } catch (e) {
    if (!(e instanceof ErrorDeUsuario)) throw e;
    problema = e.message;
  }
  const params = new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][]).toString();
  const soloPeriodo = new URLSearchParams(Object.entries({ p: q.p, desde: q.desde, hasta: q.hasta }).filter(([, v]) => v) as [string, string][]).toString();
  const series = datos ? datos.series.filter((s) => (tema === 'resumen' ? SERIES_RESUMEN.includes(s.clave) : s.tema === tema)) : [];
  const nombre = datos ? `${datos.periodo.desde}_${datos.periodo.hasta}` : '';
  const margen = (r: number, v: number) => (v ? Math.round((r / v) * 1000) / 10 : 0);
  const pct = (n: number) => `${String(n).replace('.', ',')} %`;
  return (
    <main style={{ ...pagina, maxWidth: 820 }}>
      <h1 style={{ marginTop: 0 }}>Estadísticas</h1>
      <div className="no-imprimir"><Pestanas activa={tema} periodo={soloPeriodo} /></div>
      <div className="no-imprimir" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        {OPCIONES.map(([clave, texto]) => (
          <Link key={clave} href={`/estadisticas?tema=${tema}&p=${clave}${tema === 'productos' && orden !== 'monto' ? `&orden=${orden}` : ''}`} style={{ ...botonSecundario, textDecoration: 'none', padding: '6px 10px', ...((q.p ?? 'mes') === clave && !q.desde ? { background: '#1c9764', color: '#fff' } : {}) }}>{texto}</Link>
        ))}
      </div>
      <form method="get" className="no-imprimir" style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap', marginBottom: 14 }}>
        <input type="hidden" name="tema" value={tema} />
        <label style={{ fontSize: 12, color: '#5c6d66' }}>Desde<input type="date" name="desde" defaultValue={q.desde} style={{ ...campo, width: 'auto' }} /></label>
        <label style={{ fontSize: 12, color: '#5c6d66' }}>Hasta<input type="date" name="hasta" defaultValue={q.hasta} style={{ ...campo, width: 'auto' }} /></label>
        {tema === 'productos' && (
          <label style={{ fontSize: 12, color: '#5c6d66' }}>Top productos por
            <select name="orden" defaultValue={orden} style={{ ...campo, width: 'auto' }}>
              <option value="monto">Monto</option><option value="unidades">Unidades</option><option value="rentabilidad">Rentabilidad</option>
            </select>
          </label>
        )}
        <button style={{ ...botonSecundario, padding: '9px 14px' }}>Ver</button>
      </form>
      {problema && <p style={error}>{problema}</p>}
      {datos && (
        <>
          <p style={{ color: '#5c6d66', marginTop: 0 }}>
            {datos.periodo.nombre}: {fechaCorta(datos.periodo.desde)} al {fechaCorta(datos.periodo.hasta)} · se compara con el {fechaCorta(datos.anterior.periodo.desde)} al {fechaCorta(datos.anterior.periodo.hasta)}
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 14 }}>
            {(tema === 'resumen' || tema === 'ventas') && <>
              <Indicador titulo="Ventas" valor={formatearPesos(datos.ventas)} actual={datos.ventas} antes={datos.anterior.ventas} />
              <Indicador titulo="Cantidad de ventas" valor={String(datos.operaciones)} actual={datos.operaciones} antes={datos.anterior.operaciones} />
              <Indicador titulo="Ticket promedio" valor={formatearPesos(datos.ticketPromedio)} actual={datos.ticketPromedio} antes={datos.anterior.ticketPromedio} />
            </>}
            {(tema === 'resumen' || tema === 'productos') && <>
              <Indicador titulo="Ganancia bruta" valor={formatearPesos(datos.rentabilidad)} actual={datos.rentabilidad} antes={datos.anterior.rentabilidad} />
              <Indicador titulo="Margen" valor={pct(margen(datos.rentabilidad, datos.ventas))} />
            </>}
            {(tema === 'resumen' || tema === 'compras') && <Indicador titulo="Compras" valor={formatearPesos(datos.compras)} actual={datos.compras} antes={datos.anterior.compras} menosEsMejor />}
            {tema === 'ventas' && datos.comisionesRevendedores !== 0 && <Indicador titulo="Comisiones revendedores" valor={formatearPesos(datos.comisionesRevendedores)} />}
            {tema === 'productos' && extra.abc && (['A', 'B', 'C'] as const).map((k) => (
              <Indicador key={k} titulo={`Clase ${k} (${k === 'A' ? 'hasta el 80 %' : k === 'B' ? 'del 80 al 95 %' : 'el último 5 %'})`} valor={`${extra.abc!.resumen[k].productos} productos`} />
            ))}
            {tema === 'clientes' && extra.nuevos && <>
              <Indicador titulo="Clientes nuevos" valor={`${extra.nuevos.nuevos} · ${formatearPesos(extra.nuevos.ventasNuevos)}`} />
              <Indicador titulo="Clientes que volvieron" valor={`${extra.nuevos.recurrentes} · ${formatearPesos(extra.nuevos.ventasRecurrentes)}`} />
            </>}
          </div>
          {tema === 'productos' && enlaceInforme('/estadisticas/productos', 'Informe detallado por producto')}
          {tema === 'clientes' && enlaceInforme(`/estadisticas/personas?tipo=cliente${soloPeriodo ? `&${soloPeriodo}` : ''}`, 'Informe detallado por cliente')}
          {tema === 'compras' && enlaceInforme(`/estadisticas/personas?tipo=proveedor${soloPeriodo ? `&${soloPeriodo}` : ''}`, 'Informe detallado por proveedor')}
          <Controles csv={`/estadisticas/csv?${params}`} />
          {series.map((s) => <SerieGrafico key={s.clave} s={s} params={params} nombre={nombre} />)}

          {tema === 'productos' && extra.abc && (
            <Bloque titulo="Análisis ABC" nota="Los productos A juntan el 80 % de lo vendido en el período: que nunca falten. Los C son el último 5 %: conviene revisar si vale la pena tenerlos.">
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr><th style={celda}>Clase</th><th style={celda}>Producto</th><th style={der}>Vendido</th><th style={der}>Acumulado</th></tr></thead>
                <tbody>
                  {extra.abc.filas.slice(0, 50).map((f) => (
                    <tr key={f.id}><td style={{ ...celda, fontWeight: 700, color: f.clase === 'A' ? '#1c9764' : f.clase === 'B' ? '#8a6d00' : '#b4571a' }}>{f.clase}</td>
                      <td style={celda}><Link href={`/productos/${f.id}`} style={{ color: 'inherit' }}>{f.nombre}</Link></td>
                      <td style={der}>{formatearPesos(f.valor)}</td><td style={der}>{pct(f.acumuladoPct)}</td></tr>
                  ))}
                  {extra.abc.filas.length === 0 && <tr><td style={celda} colSpan={4}>Sin ventas en el período.</td></tr>}
                </tbody>
              </table>
              {extra.abc.filas.length > 50 && <p style={gris}>Se muestran los primeros 50 de {extra.abc.filas.length}.</p>}
            </Bloque>
          )}
          {tema === 'productos' && extra.sinMov && (
            <Bloque titulo={`Productos sin movimiento · ${extra.sinMov.length}`} nota="Con stock y sin ventas en los últimos 60 días, del que más plata inmoviliza (stock × costo) al que menos.">
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr><th style={celda}>Producto</th><th style={der}>Stock</th><th style={der}>A costo</th><th style={celda}>Última venta</th></tr></thead>
                <tbody>
                  {extra.sinMov.map((f) => (
                    <tr key={f.id}><td style={celda}><Link href={`/productos/${f.id}`} style={{ color: 'inherit' }}>{f.nombre}</Link></td>
                      <td style={der}>{formatearCantidad(f.stock)} {f.unidad}</td><td style={der}>{formatearPesos(f.valorCosto)}</td><td style={celda}>{fechaCorta(f.ultimaVenta)}</td></tr>
                  ))}
                  {extra.sinMov.length === 0 && <tr><td style={celda} colSpan={4}>Todo lo que tiene stock se vendió en los últimos 60 días.</td></tr>}
                </tbody>
              </table>
            </Bloque>
          )}
          {tema === 'clientes' && extra.dejaron && (
            <Bloque titulo={`Clientes que dejaron de comprar · ${extra.dejaron.length}`} nota="Compraron 2 veces o más y hace más de 60 días que no compran. Ordenados por lo que compraron en total: los primeros son los que más conviene recuperar.">
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr><th style={celda}>Cliente</th><th style={celda}>Última compra</th><th style={der}>Compras</th><th style={der}>Total histórico</th></tr></thead>
                <tbody>
                  {extra.dejaron.map((f) => (
                    <tr key={f.id}><td style={celda}><Link href={`/clientes/${f.id}`} style={{ color: 'inherit' }}>{f.nombre}</Link></td>
                      <td style={celda}>{fechaCorta(f.ultimaCompra)}</td><td style={der}>{f.compras}</td><td style={der}>{formatearPesos(f.total)}</td></tr>
                  ))}
                  {extra.dejaron.length === 0 && <tr><td style={celda} colSpan={4}>Ningún cliente habitual dejó de comprar.</td></tr>}
                </tbody>
              </table>
            </Bloque>
          )}
        </>
      )}
    </main>
  );
}
