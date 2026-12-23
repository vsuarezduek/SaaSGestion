import Link from 'next/link';
import { tarjeta } from '../../lib/estilos.ts';
import { resumenPlataforma, tamanoLegible, type ComercioUso } from '../../lib/plataforma.ts';
import { sesionObligatoria } from '../../lib/sesion.ts';
import { fecha, fechaHora, haceCuanto, numero } from './formato.ts';

export const dynamic = 'force-dynamic';

const ORDENES: Record<string, { nombre: string; fn: (a: ComercioUso, b: ComercioUso) => number }> = {
  actividad: { nombre: 'Última actividad', fn: (a, b) => (b.ultimaActividad?.getTime() ?? 0) - (a.ultimaActividad?.getTime() ?? 0) },
  alta: { nombre: 'Más nuevos', fn: (a, b) => b.creadoEn.getTime() - a.creadoEn.getTime() },
  datos: { nombre: 'Más datos', fn: (a, b) => b.bytes - a.bytes },
  ventas: { nombre: 'Más ventas (30 días)', fn: (a, b) => b.ventas30 - a.ventas30 },
};

const ESTADOS: Record<string, string> = { prueba: 'En prueba', activo: 'Activo', atrasado: 'Atrasado', suspendido: 'Suspendido' };

export default async function Comercios({ searchParams }: { searchParams: Promise<{ orden?: string }> }) {
  const s = await sesionObligatoria();
  const { orden: o } = await searchParams;
  const orden = o && ORDENES[o] ? o : 'actividad';
  const r = await resumenPlataforma(s);
  const lista = [...r.comercios].sort(ORDENES[orden]!.fn);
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
      <div style={{ fontSize: 13, marginBottom: 8 }}>
        Ordenar por:{' '}
        {Object.entries(ORDENES).map(([k, v], i) => (
          <span key={k}>{i > 0 && ' · '}{k === orden ? <b>{v.nombre}</b> : <Link href={`/plataforma?orden=${k}`} style={{ color: '#1c9764' }}>{v.nombre}</Link>}</span>
        ))}
      </div>
      <div style={{ overflowX: 'auto', background: '#fff', border: '1px solid #d3e6de', borderRadius: 12 }}>
        <table style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead>
            <tr>
              <th style={th}>Comercio</th><th style={th}>Alta</th><th style={th}>Estado</th>
              <th style={th}>Última actividad</th><th style={{ ...th, textAlign: 'right' }}>Días activos (30)</th>
              <th style={{ ...th, textAlign: 'right' }}>Usuarios</th><th style={{ ...th, textAlign: 'right' }}>Productos</th>
              <th style={{ ...th, textAlign: 'right' }}>Clientes</th><th style={{ ...th, textAlign: 'right' }}>Proveedores</th>
              <th style={{ ...th, textAlign: 'right' }}>Ventas (30 d)</th><th style={{ ...th, textAlign: 'right' }}>Ventas</th>
              <th style={{ ...th, textAlign: 'right' }}>Compras</th><th style={{ ...th, textAlign: 'right' }}>Datos</th>
              <th style={{ ...th, textAlign: 'right' }}>Consultas</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((c) => (
              <tr key={c.id}>
                <td style={td}><b>{c.nombre}</b><div style={{ fontSize: 12, color: '#8a9a93' }}>{c.slug} · {c.rubro}</div></td>
                <td style={td}>{fecha(c.creadoEn)}<div style={{ fontSize: 12, color: '#8a9a93' }}>{c.altaPublica ? 'prueba gratuita' : 'alta manual'}</div></td>
                <td style={td}>{ESTADOS[c.estado] ?? c.estado}</td>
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
