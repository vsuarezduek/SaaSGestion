import Link from 'next/link';
import { puede, type Rol } from '../../../../packages/seguridad/src/index.ts';
import type { ReactNode } from 'react';
import { obtenerEmpresa } from '../../lib/empresa.ts';
import { sesionObligatoria } from '../../lib/sesion.ts';
import PieMarca from '../PieMarca.tsx';
import { fraseDelDia } from '../../lib/inicio.ts';
import Historial from './Historial.tsx';
import css from './layout.module.css';

export const dynamic = 'force-dynamic';

export default async function Gestion({ children }: { children: ReactNode }) {
  const s = await sesionObligatoria();
  const empresa = await obtenerEmpresa(s);
  const frase = fraseDelDia();
  const enlace = { color: '#1c9764', textDecoration: 'none', fontWeight: 600 as const };
  return (
    <div>
      <nav style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center', padding: '12px 24px', background: '#fff', borderBottom: '1px solid #d3e6de' }}>
        {empresa.tieneLogo && <img src="/empresa/logo" alt="" style={{ height: 44, maxWidth: 180, objectFit: 'contain' }} />}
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
        <span className={css.frase}>«{frase.texto}» — {frase.autor}</span>
      </nav>
      {/* ← → debajo del menú, para no cargar la barra (D-084) */}
      <div style={{ padding: '6px 24px 0' }}><Historial /></div>
      {children}
      <PieMarca />
    </div>
  );
}
