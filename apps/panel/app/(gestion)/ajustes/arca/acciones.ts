'use server';
import { revalidatePath } from 'next/cache';
import { guardarArca, verificarArca } from '../../../../lib/arca.ts';
import { ErrorDeUsuario } from '../../../../lib/auth.ts';
import { ErrorDePermiso } from '../../../../lib/permisos.ts';
import { sesionObligatoria } from '../../../../lib/sesion.ts';

export interface Resultado { error?: string; ok?: string }

export async function guardarArcaAccion(d: unknown): Promise<Resultado> {
  const s = await sesionObligatoria();
  try {
    await guardarArca(s, d);
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  revalidatePath('/ajustes/arca');
  return { ok: 'Guardado. Ahora verificá la conexión.' };
}

export async function verificarArcaAccion(): Promise<Resultado> {
  const s = await sesionObligatoria();
  try {
    const r = await verificarArca(s);
    revalidatePath('/ajustes/arca');
    return r.ok ? { ok: r.mensaje } : { error: r.mensaje };
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
}
