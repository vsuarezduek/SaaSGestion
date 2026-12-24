import type { ComercioUso } from '../../lib/plataforma.ts';

type Columna = { titulo: string; valor: (c: ComercioUso) => number | string; numero?: boolean };

// Columnas de la tabla: tocar un encabezado ordena por esa columna; tocarlo otra vez invierte el orden.
export const COLUMNAS: Record<string, Columna> = {
  comercio: { titulo: 'Comercio', valor: (c) => c.nombre.toLocaleLowerCase('es') },
  alta: { titulo: 'Alta', valor: (c) => c.creadoEn.getTime() },
  estado: { titulo: 'Estado', valor: (c) => c.estado },
  actividad: { titulo: 'Última actividad', valor: (c) => c.ultimaActividad?.getTime() ?? 0 },
  dias: { titulo: 'Días activos (30)', valor: (c) => c.diasActivos30, numero: true },
  usuarios: { titulo: 'Usuarios', valor: (c) => c.usuarios, numero: true },
  productos: { titulo: 'Productos', valor: (c) => c.productos, numero: true },
  clientes: { titulo: 'Clientes', valor: (c) => c.clientes, numero: true },
  proveedores: { titulo: 'Proveedores', valor: (c) => c.proveedores, numero: true },
  ventas30: { titulo: 'Ventas (30 d)', valor: (c) => c.ventas30, numero: true },
  ventas: { titulo: 'Ventas', valor: (c) => c.ventas, numero: true },
  compras: { titulo: 'Compras', valor: (c) => c.compras, numero: true },
  datos: { titulo: 'Datos', valor: (c) => c.bytes, numero: true },
  consultas: { titulo: 'Consultas', valor: (c) => c.consultasAbiertas, numero: true },
};

/** Ordena por la columna pedida; los textos de A a Z y los números y fechas de mayor a menor, salvo que se invierta. */
export function ordenarComercios(lista: ComercioUso[], col: string, invertido: boolean): ComercioUso[] {
  const c = COLUMNAS[col] ?? COLUMNAS.actividad!;
  return [...lista].sort((a, b) => {
    const x = c.valor(a);
    const y = c.valor(b);
    const d = typeof x === 'string' ? x.localeCompare(String(y), 'es') : (y as number) - x;
    return invertido ? -d : d;
  });
}

