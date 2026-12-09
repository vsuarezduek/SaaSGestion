'use server';
import { revalidatePath } from 'next/cache';
import { ErrorDeUsuario } from '../../../lib/auth.ts';
import { conciliar, deshacerConciliacion, guardarConfigConciliacion } from '../../../lib/conciliaciones.ts';
import { ErrorDePermiso } from '../../../lib/permisos.ts';
import { sesionObligatoria } from '../../../lib/sesion.ts';

async function intentar<T>(fn: (s: Awaited<ReturnType<typeof sesionObligatoria>>) => Promise<T>): Promise<{ error?: string; dato?: T }> {
  const s = await sesionObligatoria();
  try {
    const dato = await fn(s);
    revalidatePath('/cajas', 'layout');
    revalidatePath('/panel');
    return { dato };
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
}

export async function conciliarAccion(d: unknown) {
  const r = await intentar((s) => conciliar(s, d));
  return { error: r.error, id: r.dato?.id };
}
export async function deshacerConciliacionAccion(id: string, motivo: string) {
  const r = await intentar((s) => deshacerConciliacion(s, id, motivo));
  return { error: r.error };
}
export async function configConciliacionAccion(cajaId: string, d: unknown) {
  const r = await intentar((s) => guardarConfigConciliacion(s, cajaId, d));
  return { error: r.error };
}
