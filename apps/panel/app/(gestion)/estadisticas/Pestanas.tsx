import Link from 'next/link';
import { botonSecundario } from '../../../lib/estilos.ts';
import type { Tema } from '../../../lib/estadisticas.ts';

/** Estadísticas por tema (D-090). Cada tema tiene sus indicadores y gráficos, y el informe detallado donde corresponde. */
export const TEMAS: [Tema, string][] = [
  ['resumen', 'Resumen'], ['ventas', 'Ventas'], ['productos', 'Productos'], ['clientes', 'Clientes'], ['compras', 'Compras y proveedores'], ['caja', 'Caja'],
];

/** `periodo`: la consulta del período elegido (p, desde, hasta), para no perderlo al cambiar de tema. */
export default function Pestanas({ activa, periodo = '' }: { activa: Tema; periodo?: string }) {
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
      {TEMAS.map(([clave, texto]) => (
        <Link key={clave} href={`/estadisticas?tema=${clave}${periodo ? `&${periodo}` : ''}`}
          style={{ ...botonSecundario, textDecoration: 'none', padding: '6px 12px', ...(clave === activa ? { background: '#1c9764', color: '#fff' } : {}) }}>{texto}</Link>
      ))}
    </div>
  );
}
