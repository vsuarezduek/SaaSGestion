import Link from 'next/link';
import { tarjeta } from '../../lib/estilos.ts';
import { ESTADOS_COMERCIO, resumenPlataforma, tamanoLegible, type EstadoComercio } from '../../lib/plataforma.ts';
import { sesionObligatoria } from '../../lib/sesion.ts';
import { COLUMNAS, ordenarComercios } from './columnas.ts';
import { fecha, fechaHora, haceCuanto, numero } from './formato.ts';

export const dynamic = 'force-dynamic';

export default async function Comercios({ searchParams }: { searchParams: Promise<{ orden?: string; inv?: string; bajas?: string }> }) {
  const s = await sesionObligatoria();
  const q = await searchParams;
  const orden = q.orden && COLUMNAS[q.orden] ? q.orden : 'actividad';
  const invertido = q.inv === '1';
  const verBajas = q.bajas === '1';
  const r = await resumenPlataforma(s);
  const bajas = r.comercios.filter((c) => c.estado === 'baja').length;
  const lista = ordenarComercios(r.comercios.filter((c) => (c.estado === 'baja') === verBajas), orden, invertido);
  const enlaceOrden = (k: string) => `/plataforma?orden=${k}${k === orden && !invertido ? '&inv=1' : ''}${verBajas ? '&bajas=1' : ''}`;
  const t = r.totales;
  const cifra = (titulo: string, valor: string, nota?: string) => (
    <div style={{ ...tarjeta, flex: '1 1 150px', marginBottom: 0 }}>
      <div style={{ fontSize: 12, color: '#5c6d66' }}>{titulo}</div>
      <div style={{ fontSize: 24, fontWeight: 700 }}>{valor}</div>
      {nota && <div style={{ fontSize: 12, color: '#8a9a93' }}>{nota}</div>}
    </div>
  );
  const th = { textAlign: 'left' as const, padding: '6px 8px', fontSize: 12, color: '#5c6d66', borderBottom: '1px solid #d3e6de', whiteSpace: 'nowrap' as const };
  const td = { padding: '6px 8px', borderBottom: '1px solid #eef5f2', fontSize: 13, verticalAlign: 'top' as const };
  const num = { ...td, textAlign: 'right' as const };
  return (
    <main style={{ maxWidth: 1280, margin: '0 auto', padding: 24 }}>
      <h1 style={{ fontFamily: 'Georgia, serif' }}>Comercios</h1>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
        {cifra('Comercios', numero(t.comercios), `${numero(t.altas30)} nuevos en 30 días`)}
        {cifra('Activos', numero(t.activos7), `en 7 días · ${numero(t.activos30)} en 30 días`)}
        {cifra('Ventas', numero(t.ventas30), 'cerradas en 30 días, entre todos')}
        {cifra('Datos', tamanoLegible(t.bytesDatos), `${numero(t.registros)} registros`)}
        {cifra('Base completa', tamanoLegible(r.bytesBase), 'con índices e historial')}
      </div>
      <div style={{ fontSize: 13, marginBottom: 8, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <span style={{ color: '#5c6d66' }}>Tocá un encabezado para ordenar; tocalo otra vez para invertir. Tocá un comercio para ver su ficha.</span>
        {verBajas ? <Link href="/plataforma" style={{ color: '#1c9764' }}>← Volver a los comercios</Link>
          : bajas > 0 && <Link href="/plataforma?bajas=1" style={{ color: '#1c9764' }}>Ver dados de baja ({bajas})</Link>}
      </div>
      <div style={{ overflowX: 'auto', background: '#fff', border: '1px solid #d3e6de', borderRadius: 12 }}>
        <table style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead>
            <tr>
              {Object.entries(COLUMNAS).map(([k, c]) => (
                <th key={k} style={{ ...th, textAlign: c.numero ? 'right' : 'left' }}>
                  <Link href={enlaceOrden(k)} style={{ color: k === orden ? '#1d2b25' : '#5c6d66', textDecoration: 'none', fontWeight: k === orden ? 700 : 400 }}>
                    {c.titulo}{k === orden && (invertido ? ' ▲' : ' ▼')}
                  </Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lista.map((c) => (
              <tr key={c.id}>
                <td style={td}><Link href={`/plataforma/comercios/${c.id}`} style={{ color: '#1c9764', fontWeight: 700, textDecoration: 'none' }}>{c.nombre}</Link>{c.id === s.tenantId && <span style={{ fontSize: 11, color: '#8a9a93' }}> (plataforma)</span>}<div style={{ fontSize: 12, color: '#8a9a93' }}>{c.slug} · {c.rubro}</div></td>
                <td style={td}>{fecha(c.creadoEn)}<div style={{ fontSize: 12, color: '#8a9a93' }}>{c.altaPublica ? 'prueba gratuita' : 'alta manual'}</div></td>
                <td style={{ ...td, color: c.estado === 'suspendido' || c.estado === 'baja' ? '#b4571a' : undefined }}>{ESTADOS_COMERCIO[c.estado as EstadoComercio] ?? c.estado}</td>
                <td style={td} title={fechaHora(c.ultimaActividad)}>{haceCuanto(c.ultimaActividad)}<div style={{ fontSize: 12, color: '#8a9a93' }}>ingreso: {haceCuanto(c.ultimoIngreso)}</div></td>
                <td style={num}>{c.diasActivos30}</td>
                <td style={num}>{numero(c.usuarios)}</td>
                <td style={num}>{numero(c.productos)}</td>
                <td style={num}>{numero(c.clientes)}</td>
                <td style={num}>{numero(c.proveedores)}</td>
                <td style={num}>{numero(c.ventas30)}</td>
                <td style={num}>{numero(c.ventas)}</td>
                <td style={num}>{numero(c.compras)}</td>
                <td style={num} title={`${numero(c.registros)} registros`}>{tamanoLegible(c.bytes)}</td>
                <td style={num}>{c.consultasAbiertas > 0 ? <Link href="/plataforma/consultas" style={{ color: '#e0663a', fontWeight: 600 }}>{c.consultasAbiertas}</Link> : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p style={{ fontSize: 12, color: '#8a9a93', marginTop: 10 }}>
        Solo cantidades y fechas: el panel no muestra ventas, clientes ni productos de ningún comercio. «Datos» es el tamaño aproximado
        de sus registros (sin índices). Actividad = cualquier operación registrada en la auditoría del comercio; los días se cuentan en hora de Argentina.
      </p>
    </main>
  );
}
