// Aviso al dueño de la plataforma por cada comercio que se da de alta con la prueba gratuita (D-104).
// Sale desde la casilla conectada (Ajustes → Correo) del comercio que se elija con AVISO_ALTAS_DESDE (identificador),
// hacia AVISO_ALTAS_PARA. Las dos son variables de entorno: ningún dato de un comercio ni dirección va en el código.
// Sin dependencias de Next: se prueba con node --test.
import { auditar, comercioPorSlug } from './auth.ts';
import { esc } from './comprobanteMail.ts';
import { descifrar } from './correoCifrado.ts';
import { ErrorDeCorreo, enviarMensaje, tokenDeAcceso, type Fetch, type ProveedorCorreo } from './correoOauth.ts';
import { conTenant } from './db.ts';
import { esMailValido } from './mime.ts';

export interface DatosAlta {
  nombre: string;
  slug: string;
  rubro: string;
  nombreAdmin: string;
  email: string;
  fecha: Date;
}

export interface ConfigAviso {
  desde: string;
  para: string;
}

/** Lee la configuración del aviso. Sin las dos variables (o con un correo inválido) no hay aviso. */
export function configAviso(env: NodeJS.ProcessEnv = process.env): ConfigAviso | null {
  const desde = (env.AVISO_ALTAS_DESDE ?? '').trim().toLowerCase();
  const para = (env.AVISO_ALTAS_PARA ?? '').trim().toLowerCase();
  if (!desde || !esMailValido(para)) return null;
  return { desde, para };
}

export const fechaHoraAr = (d: Date): string =>
  d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Asunto, texto y HTML del aviso. Todo dato que escribió la persona que se dio de alta se escapa en el HTML. */
export function mensajeDeAviso(a: DatosAlta): { asunto: string; texto: string; html: string } {
  const filas: [string, string][] = [
    ['Comercio', a.nombre],
    ['Identificador', a.slug],
    ['Rubro', a.rubro],
    ['Administrador', a.nombreAdmin],
    ['Correo', a.email],
    ['Fecha', `${fechaHoraAr(a.fecha)} (hora de Argentina)`],
  ];
  const asunto = `Nuevo comercio en prueba: ${a.nombre}`.replace(/[\r\n]+/g, ' ').slice(0, 200);
  const texto = ['Se dio de alta un comercio con la prueba gratuita.', '', ...filas.map(([k, v]) => `${k}: ${v}`)].join('\n');
  const html =
    '<div style="font-family:Arial,sans-serif;color:#1d2b25">' +
    '<p>Se dio de alta un comercio con la prueba gratuita.</p>' +
    '<table style="border-collapse:collapse">' +
    filas.map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#5b7268">${esc(k)}</td><td style="padding:4px 0"><b>${esc(v)}</b></td></tr>`).join('') +
    '</table></div>';
  return { asunto, texto, html };
}

/**
 * Manda el aviso. Nunca lanza: el alta ya quedó hecha y un problema con el correo no puede frenarla.
 * Devuelve qué pasó, deja constancia en la auditoría del comercio que envía y los errores también en el log del servidor.
 */
export async function avisarAlta(a: DatosAlta, f: Fetch = fetch, env: NodeJS.ProcessEnv = process.env): Promise<ResultadoAviso> {
  return enviarAvisoPlataforma(mensajeDeAviso(a), 'aviso_alta', { comercio: a.slug }, f, env);
}

export type ResultadoAviso = 'enviado' | 'sin_configurar' | 'error';

/**
 * Manda un aviso al dueño de la plataforma (alta de un comercio, consulta de soporte…) con la configuración de arriba.
 * Nunca lanza. Deja constancia en la auditoría del comercio que envía, con `entidad` y los datos de `constancia`.
 */
export async function enviarAvisoPlataforma(
  m: { asunto: string; texto: string; html: string },
  entidad: string,
  constancia: Record<string, unknown>,
  f: Fetch = fetch,
  env: NodeJS.ProcessEnv = process.env,
): Promise<ResultadoAviso> {
  const cfg = configAviso(env);
  if (!cfg) return 'sin_configurar';
  return enviarDesdePlataforma(m, cfg.para, entidad, constancia, f, env);
}

/**
 * Manda un mail desde la casilla de la plataforma (`AVISO_ALTAS_DESDE`) a `para`: por ejemplo, los avisos de la
 * suscripción a un comercio (D-107). Nunca lanza. Deja constancia en la auditoría del comercio que envía.
 */
export async function enviarDesdePlataforma(
  m: { asunto: string; texto: string; html: string },
  para: string,
  entidad: string,
  constancia: Record<string, unknown>,
  f: Fetch = fetch,
  env: NodeJS.ProcessEnv = process.env,
): Promise<ResultadoAviso> {
  const desde = (env.AVISO_ALTAS_DESDE ?? '').trim().toLowerCase();
  if (!desde || !esMailValido(para)) return 'sin_configurar';
  const cfg = { desde, para };
  try {
    const remitente = await comercioPorSlug(cfg.desde);
    if (!remitente) {
      console.error(`[${entidad}] No existe el comercio ${cfg.desde} (AVISO_ALTAS_DESDE)`);
      return 'error';
    }
    const cx = await conTenant(remitente.id, async (c) => {
      const r = await c.query<{ proveedor: ProveedorCorreo; cuenta: string; token_cifrado: string }>('SELECT proveedor, cuenta, token_cifrado FROM correo_conexion');
      return r.rows[0] ?? null;
    });
    if (!cx) {
      console.error(`[${entidad}] El comercio ${cfg.desde} no tiene casilla conectada en Ajustes → Correo`);
      return 'error';
    }
    let resultado: 'enviado' | 'error' = 'enviado';
    let detalle: string | null = null;
    try {
      const acceso = await tokenDeAcceso(cx.proveedor, descifrar(cx.token_cifrado, remitente.id), f);
      await enviarMensaje(cx.proveedor, acceso, { de: cx.cuenta, nombreDe: 'SaaS Gestión', para: cfg.para, asunto: m.asunto, texto: m.texto, html: m.html }, f);
    } catch (e) {
      resultado = 'error';
      detalle = e instanceof ErrorDeCorreo ? e.message.slice(0, 300) : 'Error inesperado al enviar';
      console.error(`[${entidad}] No se pudo enviar`, e);
    }
    await conTenant(remitente.id, (c) =>
      auditar(c, null, resultado === 'enviado' ? 'enviar' : 'error_envio', entidad, { para: cfg.para, ...constancia, detalle }),
    );
    return resultado;
  } catch (e) {
    console.error(`[${entidad}] Error inesperado`, e);
    return 'error';
  }
}
