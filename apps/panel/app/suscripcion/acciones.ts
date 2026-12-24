'use server';
import { headers } from 'next/headers';
import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { ErrorDeUsuario } from '../../lib/auth.ts';
import { ErrorDePermiso } from '../../lib/permisos.ts';
import { ipDe, sesionParaSuscripcion } from '../../lib/sesion.ts';
import { avisarPagoInformado, informarPago } from '../../lib/suscripcion.ts';

const campo = (d: FormData, n: string): string => String(d.get(n) ?? '');

/** Informar una transferencia con su comprobante. También para un comercio suspendido (D-107). */
export async function informarPagoAccion(datos: FormData): Promise<void> {
  const { sesion } = await sesionParaSuscripcion();
  const archivo = datos.get('comprobante');
  let url = '/suscripcion';
  try {
    const p = await informarPago(sesion, {
      plan: campo(datos, 'plan'), importe: campo(datos, 'importe'), fecha: campo(datos, 'fecha'), nota: campo(datos, 'nota'),
      acepto: campo(datos, 'acepto'), terminos: campo(datos, 'terminos'),
    }, archivo instanceof File && archivo.size > 0 ? { nombre: archivo.name, bytes: new Uint8Array(await archivo.arrayBuffer()) } : null,
    ipDe(await headers()));
    after(() => avisarPagoInformado(p).then(() => undefined));
    url += `?ok=${encodeURIComponent('Recibimos el aviso de tu pago. Te avisamos por mail cuando lo confirmemos.')}`;
  } catch (e) {
    if (!(e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso)) throw e;
    url += `?error=${encodeURIComponent(e.message)}`;
  }
  revalidatePath('/suscripcion');
  redirect(url);
}
