// Datos de la marca SaaS Gestión (la plataforma, no un comercio). Se muestran al pie de las pantallas y de los mails (D-062)
// y en los términos y condiciones (D-069), donde identifican al prestador del servicio.
export const MARCA = {
  nombre: 'SaaS Gestión',
  web: 'https://saasgestion.com.ar',
  webCorta: 'saasgestion.com.ar',
  contacto: 'saasgestion.arg@gmail.com',
  titular: 'Valentin Suarez Duek',
  cuit: '20-34068404-5',
  domicilio: 'Mendoza, Argentina',
  /** Versión publicada (docs/VERSIONES.md): cada lote sube el número del medio; un arreglo urgente, el último. */
  version: '1.6',
} as const;
