// Qué trajo cada versión, contado para quien usa el sistema (D-106). De acá sale el comunicado de actualización:
// la plataforma elige las versiones (por defecto, las que todavía no avisó) y el texto se arma solo.
// Al publicar una versión (docs/VERSIONES.md), agregar su entrada arriba de todo. Solo lo que un comercio nota.
import { MARCA } from './marca.ts';

export interface Version { version: string; fecha: string; cambios: string[] }

export const VERSIONES: Version[] = [
  {
    version: '2.3', fecha: '24/12/2026', cambios: [
      'Nueva sección «Mi suscripción» en Ajustes (para administradores): estado de tu cuenta, precios y datos para pagar por transferencia.',
      'Desde ahí informás cada pago con el comprobante, y te avisamos por mail cuando lo confirmamos.',
      'Las cuentas nuevas tienen 2 meses de prueba gratis. Antes de cada vencimiento te avisamos por mail y con un cartel arriba.',
      'Actualizamos los términos y condiciones: pago por transferencia con comprobante y 15 días de atraso antes de una suspensión.',
    ],
  },
  {
    version: '2.2', fecha: '24/12/2026', cambios: [
      'La administración de SaaS Gestión puede ver cómo se usa cada comercio para darte mejor soporte.',
    ],
  },
  {
    version: '2.1', fecha: '23/12/2026', cambios: [
      'Nuevo botón «Soporte» en el menú: escribinos una consulta y seguí la respuesta desde el sistema.',
      'Nueva sección «Novedades» con los comunicados de SaaS Gestión: actualizaciones e información importante.',
    ],
  },
  {
    version: '2.0', fecha: '23/12/2026', cambios: [
      'La venta ya no se guarda sola mientras cargás productos: se guarda al cerrarla, al dejarla abierta o al guardarla como pedido.',
      'La receta de un producto compuesto aparece plegada en la ficha y se edita desde «Editar».',
      'El stock de la ficha se cambia desde «Editar», junto al mínimo y el ideal.',
      'Nuevos comercios pueden crear una cuenta gratuita de prueba, con cajas y medios de pago listos para vender.',
    ],
  },
  {
    version: '1.6', fecha: '23/12/2026', cambios: [
      'La rentabilidad se calcula sobre el costo tal cual está: si sos monotributista, el IVA va siempre en el costo.',
      'Casilla «Compuesto por otros productos»: la receta y la elaboración aparecen solo en esos productos.',
      'Campo «Descripción» en los productos, con enlaces que se pueden tocar; también en el importador.',
    ],
  },
  {
    version: '1.5', fecha: '21/12/2026', cambios: [
      'Historial completo de cada cliente.',
      'Crédito por mercadería a retirar: se cobra por adelantado y queda como saldo a favor.',
      'Recibos y órdenes de pago en una ventana, sin salir de la pantalla.',
      'Caja por defecto para cada medio de pago.',
      'El número de versión se ve al pie de cada pantalla.',
    ],
  },
  {
    version: '1.4', fecha: '16/12/2026', cambios: [
      'Estadísticas ordenadas por tema.',
      'Recargo en las ventas y descuento por total en las compras.',
      'Ajustes en el Inicio.',
    ],
  },
  {
    version: '1.3', fecha: '15/12/2026', cambios: [
      'Compras con factura B: se carga el costo final, con el IVA incluido.',
      'El stock se edita desde «Editar» y la elaboración se registra en una ventana.',
    ],
  },
  {
    version: '1.2', fecha: '14/12/2026', cambios: [
      'Opción de IVA como costo.',
      'Pedidos de clientes ordenados por prioridad y lista de producción en el Inicio.',
    ],
  },
];

const partes = (v: string): number[] => v.split('.').map((n) => Number(n) || 0);

/** Compara dos versiones («2.10» va después de «2.9»). */
export function compararVersiones(a: string, b: string): number {
  const x = partes(a);
  const y = partes(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Versiones publicadas después de la última avisada (todas, si nunca se avisó ninguna), de la más nueva a la más vieja. */
export function versionesSinAvisar(ultimaAvisada: string | null, lista: Version[] = VERSIONES, actual: string = MARCA.version): Version[] {
  return lista
    .filter((v) => compararVersiones(v.version, actual) <= 0)
    .filter((v) => !ultimaAvisada || compararVersiones(v.version, ultimaAvisada) > 0);
}

/** Título y texto del comunicado de actualización para las versiones elegidas. */
export function textoDeActualizacion(elegidas: Version[]): { titulo: string; cuerpo: string; version: string } | null {
  if (elegidas.length === 0) return null;
  const orden = [...elegidas].sort((a, b) => compararVersiones(b.version, a.version));
  const nueva = orden[0]!.version;
  const titulo = orden.length === 1 ? `Novedades de la versión ${nueva}` : `Novedades hasta la versión ${nueva}`;
  const cuerpo = [
    orden.length === 1 ? `Ya está disponible la versión ${nueva} de SaaS Gestión. Esto es lo nuevo:` : `Ya está disponible la versión ${nueva} de SaaS Gestión. Esto es lo nuevo desde nuestro último aviso:`,
    '',
    ...orden.flatMap((v, i) => [...(orden.length > 1 ? [`Versión ${v.version} (${v.fecha})`] : []), ...v.cambios.map((c) => `• ${c}`), ...(i < orden.length - 1 ? [''] : [])]),
    '',
    'Si tenés dudas, escribinos desde «Soporte».',
  ].join('\n');
  return { titulo, cuerpo, version: nueva };
}
