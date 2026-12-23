'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { ErrorDeUsuario, ingresar } from '../../lib/auth.ts';
import { crearComercioDePrueba, pruebaGratuitaAbierta } from '../../lib/altaPrueba.ts';
import { avisarAlta } from '../../lib/avisoAlta.ts';
import { COOKIE_SESION, ipDe } from '../../lib/sesion.ts';

const conError = (mensaje: string): never => redirect(`/?prueba=${encodeURIComponent(mensaje)}#prueba`);

/** Alta de prueba gratuita desde la página principal (D-060): crea el comercio, abre la sesión y lleva a la bienvenida. */
export async function crearPruebaAccion(datos: FormData): Promise<void> {
  if (!pruebaGratuitaAbierta()) conError('El alta de comercios todavía no está abierta. Escribinos y te damos acceso.');
  const campo = (n: string): string => String(datos.get(n) ?? '');
  // Campo trampa: invisible para las personas, los robots lo completan.
  if (campo('sitio_web')) conError('No se pudo crear el comercio.');

  const ip = ipDe(await headers());
  let slug = '';
  let rubro = '';
  try {
    ({ slug, rubro } = await crearComercioDePrueba({
      nombre: campo('nombre'),
      rubro: campo('rubro'),
      nombreAdmin: campo('nombreAdmin'),
      email: campo('email'),
      contrasena: campo('contrasena'),
      acepta: datos.get('acepta') === 'si',
      terminos: campo('terminos'),
      ip,
    }));
  } catch (e) {
    if (!(e instanceof ErrorDeUsuario)) throw e;
    conError(e.message);
  }

  // Aviso al dueño de la plataforma (D-104): sale después de responder, así no demora el alta, y si falla no la frena.
  const aviso = { nombre: campo('nombre').trim(), slug, rubro, nombreAdmin: campo('nombreAdmin').trim(), email: campo('email').trim(), fecha: new Date() };
  after(() => avisarAlta(aviso));

  const r = await ingresar({ slug, email: campo('email'), contrasena: campo('contrasena'), ip });
  if (!r.ok) redirect(`/ingresar?creado=${encodeURIComponent(slug)}`);
  (await cookies()).set(COOKIE_SESION, r.cookie, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: r.expiraEn,
  });
  redirect(`/bienvenida?comercio=${encodeURIComponent(slug)}`);
}
