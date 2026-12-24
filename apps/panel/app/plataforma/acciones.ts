'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { ErrorDeUsuario } from '../../lib/auth.ts';
import { ErrorDePermiso } from '../../lib/permisos.ts';
import { cambiarEstadoComercio, cambiarEstadoConsultaPlataforma, publicarComunicado, responderConsulta, retirarComunicado } from '../../lib/plataforma.ts';
import { sesionObligatoria } from '../../lib/sesion.ts';

// Cada acción vuelve a validar en el servidor que quien llama sea administrador de la plataforma (lib/plataforma.ts).
async function correr(destino: string, fn: () => Promise<unknown>, ok?: string): Promise<never> {
  let url = destino;
  try {
    await fn();
    if (ok) url += `${destino.includes('?') ? '&' : '?'}ok=${encodeURIComponent(ok)}`;
  } catch (e) {
    if (!(e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso)) throw e;
    url += `${destino.includes('?') ? '&' : '?'}error=${encodeURIComponent(e.message)}`;
  }
  revalidatePath('/plataforma', 'layout');
  redirect(url);
}

const campo = (d: FormData, n: string): string => String(d.get(n) ?? '');

export async function responderAccion(datos: FormData): Promise<void> {
  const s = await sesionObligatoria();
  const id = campo(datos, 'id');
  await correr(`/plataforma/consultas/${encodeURIComponent(id)}`, () => responderConsulta(s, id, campo(datos, 'texto')), 'Respuesta enviada');
}

export async function estadoConsultaAccion(datos: FormData): Promise<void> {
  const s = await sesionObligatoria();
  const id = campo(datos, 'id');
  await correr(`/plataforma/consultas/${encodeURIComponent(id)}`, () => cambiarEstadoConsultaPlataforma(s, id, campo(datos, 'estado')));
}

export async function publicarAccion(datos: FormData): Promise<void> {
  const s = await sesionObligatoria();
  await correr('/plataforma/comunicados', () =>
    publicarComunicado(s, { tipo: campo(datos, 'tipo'), titulo: campo(datos, 'titulo'), cuerpo: campo(datos, 'cuerpo'), comercio: campo(datos, 'comercio'), version: campo(datos, 'version') }),
  'Comunicado publicado');
}

export async function retirarAccion(datos: FormData): Promise<void> {
  const s = await sesionObligatoria();
  await correr('/plataforma/comunicados', () => retirarComunicado(s, campo(datos, 'id')), 'Comunicado retirado');
}

const AVISOS_ESTADO: Record<string, string> = {
  suspendido: 'Comercio suspendido: ya no puede ingresar',
  baja: 'Comercio dado de baja: sin acceso y fuera de la lista. Sus datos quedan guardados',
};

export async function estadoComercioAccion(datos: FormData): Promise<void> {
  const s = await sesionObligatoria();
  const id = campo(datos, 'id');
  const estado = campo(datos, 'estado');
  await correr(`/plataforma/comercios/${encodeURIComponent(id)}`, async () => {
    // La baja pide escribir el identificador, para que no se haga por un toque equivocado.
    if (estado === 'baja' && campo(datos, 'confirmar').trim().toLowerCase() !== campo(datos, 'slug').toLowerCase()) {
      throw new ErrorDeUsuario('Para dar de baja escribí el identificador del comercio tal cual');
    }
    await cambiarEstadoComercio(s, id, estado);
  }, AVISOS_ESTADO[estado] ?? 'Estado actualizado');
}
