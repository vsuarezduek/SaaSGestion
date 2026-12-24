// Utilidades de sesión que usan Next (cookies y encabezados). La lógica está en auth.ts.
import { cookies } from 'next/headers';
import { cache } from 'react';
import { sesionDesdeCookie, sesionSuspendidaDesdeCookie, type SesionActiva } from './auth.ts';

export const COOKIE_SESION = 'sg_sesion';

/**
 * La sesión se consulta una sola vez por pedido: el menú (layout) y la página la comparten.
 * Antes cada uno iba a la base por su cuenta.
 */
export const sesionActual = cache(async (): Promise<SesionActiva | null> => {
  const c = await cookies();
  return sesionDesdeCookie(c.get(COOKIE_SESION)?.value);
});

/** IP del visitante según Vercel (primer valor de x-forwarded-for). */
export function ipDe(h: Headers): string {
  return h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'desconocida';
}

/** Para páginas y acciones del panel: devuelve la sesión o manda a ingresar. */
export async function sesionObligatoria(): Promise<SesionActiva> {
  const { redirect } = await import('next/navigation');
  const s = await sesionActual();
  if (!s) redirect((await sesionSuspendida()) ? '/suscripcion' : '/ingresar');
  return s as SesionActiva;
}

/** Administrador de un comercio suspendido (D-107): solo para «Mi suscripción». */
export const sesionSuspendida = cache(async (): Promise<SesionActiva | null> => {
  const c = await cookies();
  return sesionSuspendidaDesdeCookie(c.get(COOKIE_SESION)?.value);
});

/** Para «Mi suscripción»: la sesión normal o, si el comercio está suspendido, la de su administrador. */
export async function sesionParaSuscripcion(): Promise<{ sesion: SesionActiva; suspendido: boolean }> {
  const { redirect } = await import('next/navigation');
  const s = await sesionActual();
  if (s) return { sesion: s, suspendido: false };
  const x = await sesionSuspendida();
  if (!x) redirect('/ingresar');
  return { sesion: x as SesionActiva, suspendido: true };
}
