import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { puede, type Rol } from '../../../../packages/seguridad/src/index.ts';
import type { ReactNode } from 'react';
import { obtenerEmpresa } from '../../lib/empresa.ts';
import { esAdminPlataforma } from '../../lib/plataforma.ts';
import { rutaPermitidaAPlataforma } from '../../lib/rutasPlataforma.ts';
import { pendientesDelComercio } from '../../lib/soporte.ts';
import { cartelDeSuscripcion } from '../../lib/suscripcion.ts';
import { sesionObligatoria } from '../../lib/sesion.ts';
import PieMarca from '../PieMarca.tsx';
import Historial from './Historial.tsx';

export const dynamic = 'force-dynamic';

export default async function Gestion({ children }: { children: ReactNode }) {
  const s = await sesionObligatoria();
  // La administración de la plataforma ve solo su panel (D-106), salvo el correo de avisos y su cuenta.
  if (await esAdminPlataforma(s)) {
    const ruta = (await headers()).get('x-ruta') ?? '';
    if (!rutaPermitidaAPlataforma(ruta)) redirect('/plataforma');
    return (
      <div>
        <nav style={{ display: 'flex', gap: 16, alignItems: 'center', padding: '8px 24px', background: '#1d2b25', color: '#fff' }}>
          <b style={{ fontFamily: 'Georgia, serif' }}>SaaS Gestión · Plataforma</b>
          <Link href="/plataforma" style={{ color: '#9fe0c3', textDecoration: 'none', fontWeight: 600 }}>← Volver al panel</Link>
        </nav>
        {children}
        <PieMarca />
      </div>
    );
  }
  const [empresa, pendientes, cartel] = await Promise.all([obtenerEmpresa(s), pendientesDelComercio(s), cartelDeSuscripcion(s)]);
  const enlace = { color: '#1c9764', textDecoration: 'none', fontWeight: 600 as const };
  return (
    <div>
      <nav style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px', alignItems: 'center', padding: '8px 24px', background: '#fff', borderBottom: '1px solid #d3e6de' }}>
        {empresa.tieneLogo && <img src="/empresa/logo" alt="" style={{ height: 56, maxWidth: 220, objectFit: 'contain' }} />}
        <b style={{ fontFamily: 'Georgia, serif', color: empresa.color }}>{empresa.nombre}</b>
        <Link href="/panel" style={enlace}>Inicio</Link>
        <Link href="/ventas" style={enlace}>Ventas</Link>
        <Link href="/clientes" style={enlace}>Clientes</Link>
        <Link href="/compras" style={enlace}>Compras</Link>
        <Link href="/proveedores" style={enlace}>Proveedores</Link>
        <Link href="/cajas" style={enlace}>Cajas</Link>
        <Link href="/productos" style={enlace}>Productos</Link>
        {puede({ rol: s.rol as Rol, permisos: s.permisos, activo: true, cajasVisibles: null }, 'informes') && <Link href="/estadisticas" style={enlace}>Estadísticas</Link>}
        <Link href="/ajustes" style={enlace}>Ajustes</Link>
        <span style={{ flex: 1 }} />
        <Link href="/novedades" style={enlace} title="Comunicados de SaaS Gestión">Novedades{pendientes.comunicados > 0 && <Globo n={pendientes.comunicados} />}</Link>
        <Link href="/soporte" style={enlace} title="Escribinos una consulta">Soporte{pendientes.respuestas > 0 && <Globo n={pendientes.respuestas} />}</Link>
      </nav>
      {pendientes.importantes > 0 && (
        <div style={{ background: '#fbeae0', color: '#8a3f10', padding: '8px 24px', fontSize: 14 }}>
          Hay {pendientes.importantes === 1 ? 'un comunicado importante' : `${pendientes.importantes} comunicados importantes`} de SaaS Gestión sin leer. <Link href="/novedades" style={{ color: 'inherit', fontWeight: 600 }}>Leer</Link>
        </div>
      )}
      {cartel && (
        <div style={{ background: cartel.urgente ? '#fbeae0' : '#d9f1f2', color: cartel.urgente ? '#8a3f10' : '#1b5f63', padding: '8px 24px', fontSize: 14 }}>
          {cartel.texto} <Link href="/suscripcion" style={{ color: 'inherit', fontWeight: 600 }}>Mi suscripción</Link>
        </div>
      )}
      {/* ← → debajo del menú, para no cargar la barra (D-084) */}
      <div style={{ padding: '6px 24px 0' }}><Historial /></div>
      {children}
      <PieMarca />
    </div>
  );
}

function Globo({ n }: { n: number }) {
  return <span style={{ marginLeft: 5, background: '#e0663a', color: '#fff', borderRadius: 10, padding: '0 7px', fontSize: 12 }}>{n}</span>;
}
