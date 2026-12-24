'use server';
import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { ErrorDeUsuario } from '../../../lib/auth.ts';
import { ErrorDePermiso } from '../../../lib/permisos.ts';
import { avisarDecision, correrCobroPlataforma, decidirPago, guardarCobro, guardarSuscripcion, type Decision } from '../../../lib/suscripcion.ts';
import { sesionObligatoria } from '../../../lib/sesion.ts';

// Cada acción vuelve a validar en el servidor que quien llama sea de la plataforma (lib/suscripcion.ts → exigirPlataforma).
async function correr(destino: string, fn: () => Promise<unknown>, ok?: string | ((r: unknown) => string)): Promise<never> {
  let url = destino;
  try {
    const r = await fn();
    const texto = typeof ok === 'function' ? ok(r) : ok;
    if (texto) url += `${destino.includes('?') ? '&' : '?'}ok=${encodeURIComponent(texto)}`;
  } catch (e) {
    if (!(e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso)) throw e;
    url += `${destino.includes('?') ? '&' : '?'}error=${encodeURIComponent(e.message)}`;
  }
  revalidatePath('/plataforma', 'layout');
  redirect(url);
}

const campo = (d: FormData, n: string): string => String(d.get(n) ?? '');

export async function guardarCobroAccion(datos: FormData): Promise<void> {
  const s = await sesionObligatoria();
  await correr('/plataforma/pagos', () => guardarCobro(s, {
    mensual: campo(datos, 'mensual'), anual: campo(datos, 'anual'), meses: campo(datos, 'meses'), alias: campo(datos, 'alias'),
    cbu: campo(datos, 'cbu'), titular: campo(datos, 'titular'), banco: campo(datos, 'banco'), cuit: campo(datos, 'cuit'),
  }), 'Datos de cobro guardados');
}

export async function decidirPagoAccion(datos: FormData): Promise<void> {
  const s = await sesionObligatoria();
  const id = campo(datos, 'id');
  const decision = campo(datos, 'decision');
  const entrada = decision === 'confirmado'
    ? { decision, desde: campo(datos, 'desde'), hasta: campo(datos, 'hasta') }
    : { decision, motivo: campo(datos, 'motivo') };
  await correr('/plataforma/pagos', async () => {
    const d = await decidirPago(s, id, entrada);
    // El mail al comercio sale después de responder: un problema con el correo no frena la decisión.
    after(() => avisarDecision(d as Decision).then(() => undefined));
    return d;
  }, decision === 'confirmado' ? 'Pago confirmado: el comercio quedó al día' : decision === 'rechazado' ? 'Pago marcado como no recibido' : 'Confirmación anulada');
}

export async function guardarSuscripcionAccion(datos: FormData): Promise<void> {
  const s = await sesionObligatoria();
  const id = campo(datos, 'tenant');
  await correr('/plataforma/pagos', () => guardarSuscripcion(s, id, { sinCargo: campo(datos, 'sinCargo') === 'si', pruebaHasta: campo(datos, 'pruebaHasta') }), 'Suscripción guardada');
}

export async function correrCobroAccion(): Promise<void> {
  const s = await sesionObligatoria();
  await correr('/plataforma/pagos', () => correrCobroPlataforma(s), (r) => {
    const x = r as Awaited<ReturnType<typeof correrCobroPlataforma>>;
    const enviados = x.avisos.filter((a) => a.resultado === 'enviado').length;
    return `Estados al día (${x.estadosCambiados} cambio${x.estadosCambiados === 1 ? '' : 's'}). Avisos enviados: ${enviados}${x.avisos.length > enviados ? `, con problemas: ${x.avisos.length - enviados}` : ''}.`;
  });
}
