// La administración de la plataforma usa SaaS Gestión solo como panel (D-106): de su propio comercio conserva lo que el
// panel necesita, la casilla que manda los avisos (Ajustes → Correo) y su cuenta. Todo lo demás la lleva a /plataforma.
export const RUTAS_DEL_COMERCIO_PLATAFORMA = ['/ajustes/correo', '/cuenta'];

export function rutaPermitidaAPlataforma(ruta: string): boolean {
  return RUTAS_DEL_COMERCIO_PLATAFORMA.some((r) => ruta === r || ruta.startsWith(`${r}/`));
}
