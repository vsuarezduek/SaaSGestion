'use server';
import { revalidatePath } from 'next/cache';
import { ErrorDeUsuario } from '../../../../lib/auth.ts';
import { activarIvaEnCosto, desactivarIvaEnCosto } from '../../../../lib/ivaEnCosto.ts';
import { ErrorDePermiso } from '../../../../lib/permisos.ts';
import { sesionObligatoria } from '../../../../lib/sesion.ts';

export async function activarIvaEnCostoAccion(productoIds: string[]): Promise<{ error?: string; ajustados?: number }> {
  const s = await sesionObligatoria();
  try {
    const r = await activarIvaEnCosto(s, { productoIds });
    revalidatePath('/ajustes/iva');
    return { ajustados: r.ajustados };
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
}

export async function desactivarIvaEnCostoAccion(): Promise<{ error?: string }> {
  const s = await sesionObligatoria();
  try {
    await desactivarIvaEnCosto(s);
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  revalidatePath('/ajustes/iva');
  return {};
}
