import { formatearPesos } from '../../../../../packages/dominio/src/index.ts';
import type { ReactNode } from 'react';
import type { Serie } from '../../../lib/estadisticas.ts';

/** Si la marca tiene enlace, tocarla lleva a sus comprobantes (o a la caja o al cliente). */
const Marca = ({ enlace, children }: { enlace?: string; children: ReactNode }) =>
  enlace ? <a href={enlace} style={{ cursor: 'pointer' }}>{children}</a> : <>{children}</>;

// Gráfico en SVG dibujado en el servidor: una sola serie, sin ejes dobles; cada marca lleva su valor al pasar el mouse (<title>).
const VERDE = '#1c9764';

export const valorTexto = (v: number, formato: Serie['formato']): string =>
  formato === 'pesos' ? formatearPesos(v) : (v / 1000).toLocaleString('es-AR', { maximumFractionDigits: 3 });

export default function Grafico({ serie }: { serie: Serie }) {
  const { puntos, formato } = serie;
  if (puntos.length === 0 || puntos.every((p) => p.valor === 0)) return <p style={{ color: '#5c6d66', margin: 0 }}>Sin datos en el período.</p>;
  if (serie.forma === 'lineas' && serie.lineas) return <Lineas serie={serie} />;
  const max = Math.max(...puntos.map((p) => p.valor), 1);

  if (serie.forma === 'barras') {
    const alto = 22, ancho = 480, izq = 150;
    return (
      <svg viewBox={`0 0 ${ancho} ${puntos.length * alto + 4}`} width="100%" role="img" aria-label={serie.titulo}>
        {puntos.map((p, i) => {
          const w = Math.max(2, ((ancho - izq - 90) * Math.max(p.valor, 0)) / max);
          return (
            <Marca key={p.etiqueta + i} enlace={p.enlace}><g>
              <title>{`${p.etiqueta}: ${valorTexto(p.valor, formato)}${p.enlace ? ' · tocá para ver el detalle' : ''}`}</title>
              <text x={izq - 6} y={i * alto + 15} textAnchor="end" fontSize="11" fill="#33443d">{p.etiqueta.length > 22 ? p.etiqueta.slice(0, 21) + '…' : p.etiqueta}</text>
              <rect x={izq} y={i * alto + 3} width={w} height={alto - 6} rx="3" fill={VERDE} />
              <text x={izq + w + 5} y={i * alto + 15} fontSize="11" fill="#5c6d66">{valorTexto(p.valor, formato)}</text>
            </g></Marca>
          );
        })}
      </svg>
    );
  }
  const ancho = 480, alto = 150, base = alto - 22, paso = ancho / puntos.length, cadaN = Math.ceil(puntos.length / 12);
  return (
    <svg viewBox={`0 0 ${ancho} ${alto}`} width="100%" role="img" aria-label={serie.titulo}>
      <line x1="0" x2={ancho} y1={base} y2={base} stroke="#d3e6de" />
      {puntos.map((p, i) => {
        const h = (Math.max(p.valor, 0) / max) * (base - 14);
        return (
          <Marca key={p.etiqueta + i} enlace={p.enlace}><g>
            <title>{`${p.etiqueta}: ${valorTexto(p.valor, formato)}${p.enlace ? ' · tocá para ver las ventas' : ''}`}</title>
            <rect x={i * paso + paso * 0.15} y={base - h} width={paso * 0.7} height={h} rx="2" fill={VERDE} />
            {i % cadaN === 0 && <text x={i * paso + paso / 2} y={alto - 6} textAnchor="middle" fontSize="9" fill="#5c6d66">{p.etiqueta}</text>}
          </g></Marca>
        );
      })}
    </svg>
  );
}

/** Varias líneas sobre el mismo eje (ingresos, egresos y ganancia), con leyenda y una línea en cero si hay negativos. */
function Lineas({ serie }: { serie: Serie }) {
  const lineas = serie.lineas!;
  const todos = lineas.flatMap((l) => l.puntos.map((p) => p.valor));
  const max = Math.max(...todos, 1), min = Math.min(...todos, 0);
  const ancho = 480, alto = 170, arriba = 8, base = alto - 22, n = serie.puntos.length;
  const x = (i: number) => (n === 1 ? ancho / 2 : 10 + (i * (ancho - 20)) / (n - 1));
  const y = (v: number) => arriba + ((max - v) / (max - min)) * (base - arriba);
  const cadaN = Math.ceil(n / 12);
  return (
    <div>
      <div style={{ display: 'flex', gap: 14, fontSize: 12, marginBottom: 4 }}>
        {lineas.map((l) => <span key={l.nombre}><span style={{ display: 'inline-block', width: 12, height: 3, background: l.color, verticalAlign: 'middle', marginRight: 4 }} />{l.nombre}</span>)}
      </div>
      <svg viewBox={`0 0 ${ancho} ${alto}`} width="100%" role="img" aria-label={serie.titulo}>
        <line x1="0" x2={ancho} y1={y(0)} y2={y(0)} stroke="#d3e6de" />
        {lineas.map((l) => (
          <g key={l.nombre}>
            <polyline fill="none" stroke={l.color} strokeWidth="2" points={l.puntos.map((p, i) => `${x(i)},${y(p.valor)}`).join(' ')} />
            {l.puntos.map((p, i) => (
              <circle key={i} cx={x(i)} cy={y(p.valor)} r="3" fill={l.color}><title>{`${l.nombre} ${p.etiqueta}: ${valorTexto(p.valor, serie.formato)}`}</title></circle>
            ))}
          </g>
        ))}
        {serie.puntos.map((p, i) => i % cadaN === 0 && <text key={i} x={x(i)} y={alto - 6} textAnchor="middle" fontSize="9" fill="#5c6d66">{p.etiqueta}</text>)}
      </svg>
    </div>
  );
}
