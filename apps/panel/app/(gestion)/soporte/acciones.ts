'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { ErrorDeUsuario } from '../../../lib/auth.ts';
import { avisarConsulta, cerrarConsulta, crearConsulta, escribirEnConsulta } from '../../../lib/soporte.ts';
import { sesionObligatoria } from '../../../lib/sesion.ts';

const campo = (d: FormData, n: string): string => String(d.get(n) ?? '');

export async function crearConsultaAccion(datos: FormData): Promise<void> {
  const s = await sesionObligatoria();
  let destino: string;
  try {
    const q = await crearConsulta(s, { asunto: campo(datos, 'asunto'), mensaje: campo(datos, 'mensaje') });
    // El aviso por mail sale después de responder y nunca frena la consulta (como el de altas, D-104).
    after(() => avisarConsulta(q, true));
    destino = `/soporte/${q.id}?ok=${encodeURIComponent('Recibimos tu consulta. Te respondemos acá mismo.')}`;
  } catch (e) {
    if (!(e instanceof ErrorDeUsuario)) throw e;
    destino = `/soporte?error=${encodeURIComponent(e.message)}`;
  }
  revalidatePath('/', 'layout');
  redirect(destino);
}

export async function escribirAccion(datos: FormData): Promise<void> {
  const s = await sesionObligatoria();
  const id = campo(datos, 'id');
  let destino = `/soporte/${encodeURIComponent(id)}`;
  try {
    const q = await escribirEnConsulta(s, id, campo(datos, 'texto'));
    after(() => avisarConsulta(q, false));
  } catch (e) {
    if (!(e instanceof ErrorDeUsuario)) throw e;
    destino += `?error=${encodeURIComponent(e.message)}`;
  }
  revalidatePath('/', 'layout');
  redirect(destino);
}

export async function cerrarConsultaAccion(datos: FormData): Promise<void> {
  const s = await sesionObligatoria();
  const id = campo(datos, 'id');
  let destino = `/soporte/${encodeURIComponent(id)}`;
  try {
    await cerrarConsulta(s, id);
  } catch (e) {
    if (!(e instanceof ErrorDeUsuario)) throw e;
    destino += `?error=${encodeURIComponent(e.message)}`;
  }
  revalidatePath('/', 'layout');
  redirect(destino);
}
