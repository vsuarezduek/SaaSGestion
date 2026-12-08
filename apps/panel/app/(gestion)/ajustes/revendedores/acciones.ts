'use server';
import { revalidatePath } from 'next/cache';
import { ErrorDeUsuario } from '../../../../lib/auth.ts';
import { ErrorDePermiso } from '../../../../lib/permisos.ts';
import { guardarConfigRevendedores } from '../../../../lib/revendedores.ts';
import { sesionObligatoria } from '../../../../lib/sesion.ts';

export async function guardarConfigRevendedoresAccion(d: unknown): Promise<{ error?: string }> {
  const s = await sesionObligatoria();
  try {
    await guardarConfigRevendedores(s, d);
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  revalidatePath('/ajustes/revendedores');
  return {};
}
