// Formatos de fecha del panel de la plataforma: se muestra en hora de Argentina.
const ZONA = 'America/Argentina/Buenos_Aires';

export const fecha = (d: Date | null): string =>
  d ? d.toLocaleDateString('es-AR', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';

export const fechaHora = (d: Date | null): string =>
  d ? d.toLocaleString('es-AR', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '—';

/** «hoy», «hace 3 días», o la fecha. */
export function haceCuanto(d: Date | null, ahora: Date = new Date()): string {
  if (!d) return 'nunca';
  const dia = (x: Date) => x.toLocaleDateString('en-CA', { timeZone: ZONA });
  const dias = Math.round((Date.parse(dia(ahora)) - Date.parse(dia(d))) / 86_400_000);
  if (dias <= 0) return 'hoy';
  if (dias === 1) return 'ayer';
  if (dias < 60) return `hace ${dias} días`;
  return fecha(d);
}

export const numero = (n: number): string => n.toLocaleString('es-AR');
