'use server';
import { revalidatePath } from 'next/cache';
import { ErrorDeUsuario } from '../../lib/auth.ts';
import { agregarComentario, editarComentario, eliminarComentario, type TipoPersona } from '../../lib/comentarios.ts';
import { ErrorDePermiso } from '../../lib/permisos.ts';
import { sesionObligatoria } from '../../lib/sesion.ts';

const tipoValido = (t: string): TipoPersona => (t === 'proveedor' ? 'proveedor' : 'cliente');

async function correr(tipo: string, personaId: string, fn: (t: TipoPersona) => Promise<unknown>): Promise<{ error?: string }> {
  const t = tipoValido(tipo);
  try {
    await fn(t);
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  revalidatePath(`/${t === 'cliente' ? 'clientes' : 'proveedores'}/${personaId}`);
  return {};
}

export async function agregarComentarioAccion(tipo: string, personaId: string, texto: string) {
  const s = await sesionObligatoria();
  return correr(tipo, personaId, (t) => agregarComentario(s, t, personaId, texto));
}
export async function editarComentarioAccion(tipo: string, personaId: string, id: string, texto: string) {
  const s = await sesionObligatoria();
  return correr(tipo, personaId, (t) => editarComentario(s, t, id, texto));
}
export async function eliminarComentarioAccion(tipo: string, personaId: string, id: string) {
  const s = await sesionObligatoria();
  return correr(tipo, personaId, (t) => eliminarComentario(s, t, id));
}
