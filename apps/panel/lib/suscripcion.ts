// Cobro de la suscripción por transferencia (D-107). Sin dependencias de Next: se prueba con node --test.
//
// El comercio transfiere al alias de la plataforma y lo informa desde «Mi suscripción» con el comprobante. El dueño lo
// ve en Plataforma → Pagos y marca si le llegó o no. Confirmar cubre un período (un mes o un año) y deja el comercio
// activo; si nadie paga, al vencer pasa solo a «atrasado» y se le avisa por mail; la suspensión la hace el dueño a mano.
//
// Del lado del comercio todo pasa por conTenant (RLS). Del lado de la plataforma, por conPlataforma y las funciones
// app.plataforma_* de la migración 0050. Fechas de calendario como texto 'AAAA-MM-DD' (días de Argentina).
import { z } from 'zod';
import { aCentavos, formatearPesos, normalizarImporte } from '../../../packages/dominio/src/index.ts';
import { auditar, ErrorDeUsuario, hashIp, type SesionActiva } from './auth.ts';
import { enviarAvisoPlataforma, enviarDesdePlataforma, fechaHoraAr, type ResultadoAviso } from './avisoAlta.ts';
import { esc } from './comprobanteMail.ts';
import type { Fetch } from './correoOauth.ts';
import { conPlataforma, conTenant, esUuid, sinTenant } from './db.ts';
import { MARCA } from './marca.ts';
import { ErrorDePermiso } from './permisos.ts';
import { exigirPlataforma } from './plataforma.ts';
import { TERMINOS_VERSION } from './terminos.ts';

// ───────── Reglas (iguales para todos los comercios: son de la plataforma, no de un comercio) ─────────

export const PLAZOS = {
  /** Días antes del fin de la prueba en que sale el aviso (términos, punto 3). */
  avisoFinPrueba: 15,
  /** Días antes del vencimiento de un período pago en que sale el recordatorio. */
  avisoVencimiento: 5,
  /** Días de atraso en que sale el aviso de suspensión. */
  avisoSuspension: 10,
  /** Días de atraso desde los que el dueño puede suspender (términos, punto 4). */
  suspension: 15,
} as const;

// Vercel corta los pedidos de más de 4,5 MB: el comprobante llega hasta 4 MB.
export const MAX_COMPROBANTE_BYTES = 4 * 1024 * 1024;
/** Pagos que un comercio puede informar por día (para que un error o un abuso no llene la bandeja). */
export const MAX_PAGOS_POR_DIA = 5;

export const PLANES = { mensual: 'Mensual', anual: 'Anual' } as const;
export type Plan = keyof typeof PLANES;

// ───────── Fechas de calendario ('AAAA-MM-DD') ─────────

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const aUtc = (f: string): number => Date.UTC(Number(f.slice(0, 4)), Number(f.slice(5, 7)) - 1, Number(f.slice(8, 10)));
const deUtc = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export const esFecha = (f: string): boolean => FECHA.test(f) && deUtc(aUtc(f)) === f;
export const sumarDias = (f: string, n: number): string => deUtc(aUtc(f) + n * 86_400_000);
export const diasEntre = (desde: string, hasta: string): number => Math.round((aUtc(hasta) - aUtc(desde)) / 86_400_000);
/** Suma meses como Postgres: el 31/01 más un mes es el 28/02 (o 29). */
export function sumarMeses(f: string, n: number): string {
  const a = Number(f.slice(0, 4)); const m = Number(f.slice(5, 7)) - 1 + n; const d = Number(f.slice(8, 10));
  const ano = a + Math.floor(m / 12); const mes = ((m % 12) + 12) % 12;
  const ultimo = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
  return deUtc(Date.UTC(ano, mes, Math.min(d, ultimo)));
}
/** Hoy en Argentina. */
export const hoyAr = (ahora: Date = new Date()): string => ahora.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
/** «24/12/2026». */
export const fechaCorta = (f: string | null): string => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : '—');

// ───────── Situación de una suscripción ─────────

export interface EstadoSuscripcion {
  sinCargo: boolean;
  pruebaHasta: string;
  pagadoHasta: string | null;
  cubiertoHasta: string;
  plan: Plan | null;
  pendientes: number;
  estadoComercio: string;
}

export type TipoSituacion = 'sin_cargo' | 'prueba' | 'al_dia' | 'atrasado' | 'para_suspender' | 'suspendido' | 'baja';

export interface Situacion {
  tipo: TipoSituacion;
  /** Días que faltan para el vencimiento (0 = vence hoy). Solo en prueba o al día. */
  diasRestantes: number | null;
  /** Días desde el vencimiento. */
  diasAtraso: number;
  /** Primer día en que se puede suspender, si está atrasado. */
  suspendeDesde: string | null;
}

export function situacion(e: EstadoSuscripcion, hoy: string): Situacion {
  if (e.estadoComercio === 'baja') return { tipo: 'baja', diasRestantes: null, diasAtraso: 0, suspendeDesde: null };
  const atraso = Math.max(0, diasEntre(e.cubiertoHasta, hoy));
  if (e.estadoComercio === 'suspendido') return { tipo: 'suspendido', diasRestantes: null, diasAtraso: e.sinCargo ? 0 : atraso, suspendeDesde: null };
  if (e.sinCargo) return { tipo: 'sin_cargo', diasRestantes: null, diasAtraso: 0, suspendeDesde: null };
  if (atraso === 0) {
    const pago = e.pagadoHasta !== null && e.pagadoHasta >= e.pruebaHasta;
    return { tipo: pago ? 'al_dia' : 'prueba', diasRestantes: diasEntre(hoy, e.cubiertoHasta), diasAtraso: 0, suspendeDesde: null };
  }
  return {
    tipo: atraso >= PLAZOS.suspension ? 'para_suspender' : 'atrasado',
    diasRestantes: null, diasAtraso: atraso, suspendeDesde: sumarDias(e.cubiertoHasta, PLAZOS.suspension),
  };
}

/** Cómo se muestra cada situación. */
export const NOMBRES_SITUACION: Record<TipoSituacion, { texto: string; color: string }> = {
  sin_cargo: { texto: 'Sin cargo', color: '#5c6d66' },
  prueba: { texto: 'En prueba', color: '#1b5f63' },
  al_dia: { texto: 'Al día', color: '#1c9764' },
  atrasado: { texto: 'Atrasado', color: '#b4571a' },
  para_suspender: { texto: 'Para suspender', color: '#a3261b' },
  suspendido: { texto: 'Suspendido', color: '#a3261b' },
  baja: { texto: 'Dado de baja', color: '#8a9a93' },
};

export type TipoAviso = 'fin_prueba' | 'por_vencer' | 'vencido' | 'aviso_suspension';

/** Qué aviso por mail le corresponde hoy al comercio, si alguno. La referencia es el vencimiento al que se refiere. */
export function avisoQueCorresponde(e: EstadoSuscripcion, hoy: string): { tipo: TipoAviso; referencia: string } | null {
  const s = situacion(e, hoy);
  const ref = e.cubiertoHasta;
  if (s.tipo === 'prueba' && s.diasRestantes !== null && s.diasRestantes < PLAZOS.avisoFinPrueba) return { tipo: 'fin_prueba', referencia: ref };
  if (s.tipo === 'al_dia' && s.diasRestantes !== null && s.diasRestantes < PLAZOS.avisoVencimiento) return { tipo: 'por_vencer', referencia: ref };
  // Con un pago informado esperando revisión no se le reclama nada.
  if ((s.tipo === 'atrasado' || s.tipo === 'para_suspender') && e.pendientes === 0) {
    return { tipo: s.diasAtraso >= PLAZOS.avisoSuspension ? 'aviso_suspension' : 'vencido', referencia: ref };
  }
  return null;
}

/**
 * Período que propone confirmar un pago: sigue al último día cubierto, así no quedan huecos. Si el comercio estaba
 * suspendido (no tuvo el servicio), arranca hoy. Un mes o un año, con «hasta» inclusivo.
 */
export function periodoSugerido(e: EstadoSuscripcion, plan: Plan, hoy: string): { desde: string; hasta: string } {
  const desde = e.estadoComercio === 'suspendido' && e.cubiertoHasta < hoy ? hoy : sumarDias(e.cubiertoHasta, 1);
  return { desde, hasta: sumarDias(sumarMeses(desde, plan === 'anual' ? 12 : 1), -1) };
}

// ───────── Comprobante ─────────

const TIPOS_COMPROBANTE = { 'image/png': 'PNG', 'image/jpeg': 'JPG', 'application/pdf': 'PDF' } as const;
export type TipoComprobante = keyof typeof TIPOS_COMPROBANTE;

/** Tipo del comprobante por su contenido (no por el nombre ni por lo que diga el navegador). */
export function tipoDeComprobante(b: Uint8Array): TipoComprobante | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return 'application/pdf';
  return null;
}

const nombreLimpio = (n: string): string => n.replace(/[\u0000-\u001f"\\/]+/g, '_').trim().slice(0, 200) || 'comprobante';

/** Respuesta HTTP para ver un comprobante: aislado (sin scripts) y sin guardarse en caché. */
export function respuestaComprobante(c: { tipo: string; nombre: string; bytes: Buffer }): Response {
  return new Response(new Uint8Array(c.bytes), {
    headers: {
      'content-type': c.tipo, 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store',
      'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(c.nombre)}`, 'content-security-policy': "default-src 'none'; sandbox",
    },
  });
}

// ───────── Del lado del comercio ─────────

export interface DatosCobro {
  precios: Record<Plan, string | null>;   // "35000.00"
  alias: string | null; cbu: string | null; titular: string | null; banco: string | null; cuit: string | null;
}

export interface PagoInformado {
  id: string; plan: Plan; precioPlan: string; importe: string; fechaTransferencia: string; comprobanteTipo: TipoComprobante;
  comprobanteNombre: string; comprobanteBytes: number; nota: string | null; autor: string; creadoEn: Date;
  decision: 'confirmado' | 'rechazado' | 'anulado' | null; motivo: string | null; periodoDesde: string | null; periodoHasta: string | null;
  decididoEn: Date | null;
}

export interface MiSuscripcion { estado: EstadoSuscripcion; situacion: Situacion; cobro: DatosCobro; pagos: PagoInformado[]; hoy: string }

const COLUMNAS_PAGO = `p.id, p.plan, p.precio_plan::text AS precio_plan, p.importe::text AS importe, p.fecha_transferencia::text AS fecha_transferencia,
  p.comprobante_tipo, p.comprobante_nombre, octet_length(p.comprobante) AS comprobante_bytes, p.nota, p.autor_nombre, p.creado_en`;

function filaAPago(x: Record<string, any>): PagoInformado {
  return {
    id: x.id, plan: x.plan, precioPlan: x.precio_plan, importe: x.importe, fechaTransferencia: x.fecha_transferencia,
    comprobanteTipo: x.comprobante_tipo, comprobanteNombre: x.comprobante_nombre, comprobanteBytes: Number(x.comprobante_bytes),
    nota: x.nota, autor: x.autor_nombre, creadoEn: x.creado_en, decision: x.decision ?? null, motivo: x.motivo ?? null,
    periodoDesde: x.periodo_desde ?? null, periodoHasta: x.periodo_hasta ?? null, decididoEn: x.decidido_en ?? null,
  };
}

function filaAEstado(x: Record<string, any>): EstadoSuscripcion {
  return {
    sinCargo: x.sin_cargo, pruebaHasta: x.prueba_hasta, pagadoHasta: x.pagado_hasta ?? null, cubiertoHasta: x.cubierto_hasta,
    plan: x.plan ?? null, pendientes: x.pendientes, estadoComercio: x.estado ?? x.estado_comercio,
  };
}

const COLUMNAS_ESTADO = `sin_cargo, prueba_hasta::text AS prueba_hasta, pagado_hasta::text AS pagado_hasta, cubierto_hasta::text AS cubierto_hasta,
  plan, pendientes`;

export async function miSuscripcion(s: SesionActiva, ahora: Date = new Date()): Promise<MiSuscripcion> {
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query(`SELECT ${COLUMNAS_ESTADO}, estado_comercio, precio_mensual::text AS precio_mensual, precio_anual::text AS precio_anual,
                                    alias, cbu, titular, banco, cuit FROM app.mi_suscripcion()`);
    const x = r.rows[0];
    if (!x) throw new Error('El comercio no tiene suscripción');
    const p = await c.query(
      `SELECT ${COLUMNAS_PAGO}, d.decision, d.motivo, d.periodo_desde::text AS periodo_desde, d.periodo_hasta::text AS periodo_hasta, d.creado_en AS decidido_en
         FROM pagos_suscripcion p
         LEFT JOIN LATERAL (SELECT * FROM pagos_suscripcion_decisiones x WHERE x.pago_id = p.id ORDER BY x.creado_en DESC, x.id DESC LIMIT 1) d ON true
        ORDER BY p.creado_en DESC`);
    const estado = filaAEstado(x);
    const hoy = hoyAr(ahora);
    return {
      estado, situacion: situacion(estado, hoy), hoy,
      cobro: { precios: { mensual: x.precio_mensual, anual: x.precio_anual }, alias: x.alias, cbu: x.cbu, titular: x.titular, banco: x.banco, cuit: x.cuit },
      pagos: p.rows.map(filaAPago),
    };
  });
}

/** Lo mínimo para el cartel de arriba de las pantallas. */
export async function situacionDelComercio(s: SesionActiva, ahora: Date = new Date()): Promise<{ estado: EstadoSuscripcion; situacion: Situacion }> {
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query(`SELECT ${COLUMNAS_ESTADO}, estado_comercio FROM app.mi_suscripcion()`);
    const estado = filaAEstado(r.rows[0]!);
    return { estado, situacion: situacion(estado, hoyAr(ahora)) };
  });
}

/**
 * Cartel de arriba de las pantallas, solo para administradores: cuando la prueba o el período está por terminar, o
 * cuando está atrasado (con la fecha de suspensión). Nunca lanza: un problema acá no puede tapar el sistema.
 */
export async function cartelDeSuscripcion(s: SesionActiva, ahora: Date = new Date()): Promise<{ texto: string; urgente: boolean } | null> {
  if (s.rol !== 'administrador') return null;
  try {
    const { estado: e, situacion: t } = await situacionDelComercio(s, ahora);
    const quedan = t.diasRestantes === 0 ? 'hoy' : `en ${t.diasRestantes} día${t.diasRestantes === 1 ? '' : 's'}`;
    if (t.tipo === 'prueba' && t.diasRestantes !== null && t.diasRestantes < PLAZOS.avisoFinPrueba) {
      return { texto: `Tu prueba gratuita termina ${quedan} (${fechaCorta(e.cubiertoHasta)}).${e.pendientes ? ' Estamos revisando tu pago.' : ' Elegí un plan para seguir.'}`, urgente: false };
    }
    if (t.tipo === 'al_dia' && t.diasRestantes !== null && t.diasRestantes < PLAZOS.avisoVencimiento) {
      return { texto: `Tu suscripción vence ${quedan} (${fechaCorta(e.cubiertoHasta)}).${e.pendientes ? ' Estamos revisando tu pago.' : ''}`, urgente: false };
    }
    if (t.tipo === 'atrasado' || t.tipo === 'para_suspender') {
      return {
        texto: e.pendientes
          ? `Tu suscripción venció el ${fechaCorta(e.cubiertoHasta)}. Estamos revisando el pago que informaste.`
          : `Tu suscripción venció el ${fechaCorta(e.cubiertoHasta)}. Si no se cancela, la cuenta será suspendida a partir del ${fechaCorta(t.suspendeDesde)}.`,
        urgente: true,
      };
    }
    return null;
  } catch (err) {
    console.error('[suscripcion] No se pudo armar el cartel', err);
    return null;
  }
}

const entradaPago = z.object({
  plan: z.enum(['mensual', 'anual'], { message: 'Elegí el plan' }),
  importe: z.string().transform((v, ctx) => {
    const n = normalizarImporte(v);
    if (n === null || aCentavos(n) <= 0) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'El importe transferido no es válido' }); return z.NEVER; }
    return n;
  }),
  fecha: z.string().refine(esFecha, 'La fecha de la transferencia no es válida'),
  nota: z.string().trim().max(1000, 'La nota es demasiado larga (máximo 1000 caracteres)').default('').transform((v) => v || null),
  acepto: z.literal('si', { errorMap: () => ({ message: 'Para pagar tenés que aceptar el plan y los términos' }) }),
  terminos: z.literal(TERMINOS_VERSION, { errorMap: () => ({ message: 'Los términos cambiaron: volvé a cargar la página y leelos antes de pagar' }) }),
});

export interface Archivo { nombre: string; bytes: Uint8Array }

export interface PagoCreado { id: string; comercio: string; slug: string | null; plan: Plan; importe: string; fecha: string; autor: string; creadoEn: Date }

/** Informar una transferencia con su comprobante. Solo un administrador del comercio. */
export async function informarPago(s: SesionActiva, entrada: unknown, archivo: Archivo | null, ip: string, ahora: Date = new Date()): Promise<PagoCreado> {
  if (s.rol !== 'administrador') throw new ErrorDePermiso('Solo un administrador puede informar pagos');
  const d = entradaPago.safeParse(entrada);
  if (!d.success) throw new ErrorDeUsuario(d.error.issues[0]?.message ?? 'Datos inválidos');
  const hoy = hoyAr(ahora);
  if (d.data.fecha > hoy) throw new ErrorDeUsuario('La fecha de la transferencia no puede ser futura');
  if (diasEntre(d.data.fecha, hoy) > 90) throw new ErrorDeUsuario('La fecha de la transferencia es de hace más de 90 días');
  if (!archivo || archivo.bytes.length === 0) throw new ErrorDeUsuario('Adjuntá el comprobante de la transferencia');
  if (archivo.bytes.length > MAX_COMPROBANTE_BYTES) throw new ErrorDeUsuario('El comprobante pesa demasiado (máximo 4 MB)');
  const tipo = tipoDeComprobante(archivo.bytes);
  if (!tipo) throw new ErrorDeUsuario('El comprobante tiene que ser una imagen (PNG o JPG) o un PDF');

  return conTenant(s.tenantId, async (c) => {
    const e = await c.query(`SELECT sin_cargo, estado_comercio, precio_mensual::text AS precio_mensual, precio_anual::text AS precio_anual FROM app.mi_suscripcion()`);
    const x = e.rows[0]!;
    if (x.sin_cargo) throw new ErrorDeUsuario('Tu cuenta es sin cargo: no hace falta pagar');
    const precio: string | null = d.data.plan === 'anual' ? x.precio_anual : x.precio_mensual;
    if (!precio) throw new ErrorDeUsuario('Ese plan todavía no tiene precio. Escribinos por Soporte.');
    const n = await c.query<{ n: number }>("SELECT count(*)::int AS n FROM pagos_suscripcion WHERE creado_en > now() - interval '24 hours'");
    if (n.rows[0]!.n >= MAX_PAGOS_POR_DIA) throw new ErrorDeUsuario(`Ya informaste ${MAX_PAGOS_POR_DIA} pagos en las últimas 24 horas. Si hay un problema, escribinos por Soporte.`);
    const r = await c.query<{ id: string; creado_en: Date }>(
      `INSERT INTO pagos_suscripcion (tenant_id, plan, precio_plan, importe, fecha_transferencia, comprobante, comprobante_tipo,
                                      comprobante_nombre, nota, terminos_version, usuario_id, autor_nombre)
       VALUES (app.tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id, creado_en`,
      [d.data.plan, precio, d.data.importe, d.data.fecha, Buffer.from(archivo.bytes), tipo, nombreLimpio(archivo.nombre), d.data.nota,
       TERMINOS_VERSION, s.usuarioId, s.nombre]);
    const id = r.rows[0]!.id;
    // La aceptación expresa del plan y de los términos (términos, punto 4) queda en el mismo libro que la del alta.
    await c.query('INSERT INTO aceptaciones_terminos (tenant_id, usuario_id, version, ip_hash) VALUES (app.tenant_id(), $1, $2, $3)',
      [s.usuarioId, TERMINOS_VERSION, hashIp(ip)]);
    await auditar(c, s.usuarioId, 'informar', 'pago_suscripcion',
      { plan: d.data.plan, precio_plan: precio, importe: d.data.importe, fecha: d.data.fecha, comprobante: tipo, bytes: archivo.bytes.length }, { entidadId: id });
    return { id, comercio: s.comercio, slug: null, plan: d.data.plan, importe: d.data.importe, fecha: d.data.fecha, autor: s.nombre, creadoEn: r.rows[0]!.creado_en };
  });
}

/** El comprobante de un pago propio (RLS: otro comercio no lo encuentra). */
export async function comprobanteDelComercio(s: SesionActiva, id: string): Promise<{ tipo: string; nombre: string; bytes: Buffer } | null> {
  if (s.rol !== 'administrador' || !esUuid(id)) return null;
  const r = await conTenant(s.tenantId, (c) =>
    c.query<{ comprobante: Buffer; comprobante_tipo: string; comprobante_nombre: string }>(
      'SELECT comprobante, comprobante_tipo, comprobante_nombre FROM pagos_suscripcion WHERE id = $1', [id]));
  const f = r.rows[0];
  return f ? { tipo: f.comprobante_tipo, nombre: f.comprobante_nombre, bytes: f.comprobante } : null;
}

/** Mail al dueño por cada pago informado. Nunca lanza. */
export async function avisarPagoInformado(p: PagoCreado, f: Fetch = fetch, env: NodeJS.ProcessEnv = process.env): Promise<ResultadoAviso> {
  const importe = formatearPesos(aCentavos(p.importe));
  const asunto = `Pago informado: ${p.comercio} · ${importe}`.replace(/[\r\n]+/g, ' ').slice(0, 200);
  const filas: [string, string][] = [
    ['Comercio', p.comercio], ['Plan', PLANES[p.plan]], ['Importe transferido', importe],
    ['Fecha de la transferencia', fechaCorta(p.fecha)], ['Informó', p.autor], ['Fecha', `${fechaHoraAr(p.creadoEn)} (hora de Argentina)`],
  ];
  const texto = ['Un comercio informó un pago de la suscripción. Revisalo en Plataforma → Pagos.', '', ...filas.map(([k, v]) => `${k}: ${v}`)].join('\n');
  const html = '<div style="font-family:Arial,sans-serif;color:#1d2b25"><p>Un comercio informó un pago de la suscripción. Revisalo en <b>Plataforma → Pagos</b>.</p><table style="border-collapse:collapse">' +
    filas.map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#5b7268">${esc(k)}</td><td style="padding:4px 0"><b>${esc(v)}</b></td></tr>`).join('') + '</table></div>';
  return enviarAvisoPlataforma({ asunto, texto, html }, 'aviso_pago', { pago: p.id }, f, env);
}

// ───────── Del lado de la plataforma ─────────

export interface CobroPlataforma extends DatosCobro { mesesPrueba: number; actualizadoEn: Date }

export async function cobroPlataforma(s: SesionActiva, env: NodeJS.ProcessEnv = process.env): Promise<CobroPlataforma> {
  await exigirPlataforma(s, env);
  const r = await conPlataforma((c) => c.query(
    'SELECT precio_mensual::text AS precio_mensual, precio_anual::text AS precio_anual, meses_prueba, alias, cbu, titular, banco, cuit, actualizado_en FROM app.plataforma_cobro()'));
  const x = r.rows[0]!;
  return { precios: { mensual: x.precio_mensual, anual: x.precio_anual }, mesesPrueba: x.meses_prueba, alias: x.alias, cbu: x.cbu,
    titular: x.titular, banco: x.banco, cuit: x.cuit, actualizadoEn: x.actualizado_en };
}

const precioOpcional = (campo: string) => z.string().trim().transform((v, ctx) => {
  if (v === '') return null;
  const n = normalizarImporte(v);
  if (n === null || aCentavos(n) <= 0) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${campo}: importe inválido` }); return z.NEVER; }
  return n;
});
const textoOpcional = (max: number, campo: string) => z.string().trim().max(max, `${campo} es demasiado largo`).transform((v) => v || null);
const soloDigitos = (largo: number, campo: string) => z.string().transform((v) => v.replace(/[\s.-]/g, ''))
  .refine((v) => v === '' || new RegExp(`^\\d{${largo}}$`).test(v), `${campo} tiene que tener ${largo} números`).transform((v) => v || null);

const entradaCobro = z.object({
  mensual: precioOpcional('Precio mensual'),
  anual: precioOpcional('Precio anual'),
  meses: z.coerce.number({ message: 'Meses de prueba inválidos' }).int('Meses de prueba inválidos').min(0, 'Meses de prueba inválidos').max(24, 'Máximo 24 meses de prueba'),
  alias: textoOpcional(60, 'El alias'),
  cbu: soloDigitos(22, 'El CBU o CVU'),
  titular: textoOpcional(120, 'El titular'),
  banco: textoOpcional(80, 'El banco'),
  cuit: soloDigitos(11, 'El CUIT'),
});

export async function guardarCobro(s: SesionActiva, entrada: unknown, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  await exigirPlataforma(s, env);
  const d = entradaCobro.safeParse(entrada);
  if (!d.success) throw new ErrorDeUsuario(d.error.issues[0]?.message ?? 'Datos inválidos');
  const v = d.data;
  await conPlataforma((c) => c.query('SELECT app.plataforma_guardar_cobro($1, $2, $3, $4, $5, $6, $7, $8)',
    [v.mensual, v.anual, v.meses, v.alias, v.cbu, v.titular, v.banco, v.cuit]));
}

export interface SuscripcionComercio { tenantId: string; nombre: string; slug: string; estado: EstadoSuscripcion; situacion: Situacion }

export async function suscripcionesPlataforma(s: SesionActiva, env: NodeJS.ProcessEnv = process.env, ahora: Date = new Date()): Promise<SuscripcionComercio[]> {
  await exigirPlataforma(s, env);
  return leerSuscripciones(hoyAr(ahora));
}

async function leerSuscripciones(hoy: string): Promise<SuscripcionComercio[]> {
  const r = await conPlataforma((c) => c.query(`SELECT tenant_id, nombre, slug, estado, ${COLUMNAS_ESTADO} FROM app.plataforma_suscripciones()`));
  return r.rows.map((x) => {
    const estado = filaAEstado(x);
    return { tenantId: x.tenant_id, nombre: x.nombre, slug: x.slug, estado, situacion: situacion(estado, hoy) };
  });
}

const entradaSuscripcion = z.object({
  sinCargo: z.boolean(),
  pruebaHasta: z.string().refine(esFecha, 'La fecha de fin de la prueba no es válida'),
});

export async function guardarSuscripcion(s: SesionActiva, tenantId: string, entrada: unknown, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  await exigirPlataforma(s, env);
  const d = entradaSuscripcion.safeParse(entrada);
  if (!d.success) throw new ErrorDeUsuario(d.error.issues[0]?.message ?? 'Datos inválidos');
  if (!esUuid(tenantId)) throw new ErrorDeUsuario('El comercio no existe');
  try {
    await conPlataforma(async (c) => {
      await c.query('SELECT app.plataforma_guardar_suscripcion($1, $2, $3, $4)', [tenantId, d.data.sinCargo, d.data.pruebaHasta, s.nombre]);
      await c.query('SELECT app.plataforma_sincronizar_estados()');
    });
  } catch (e) {
    if ((e as { code?: string }).code === 'P0002') throw new ErrorDeUsuario('El comercio no existe');
    throw e;
  }
}

export interface PagoPlataforma extends PagoInformado { tenantId: string; comercio: string; slug: string; decididoPor: string | null }

export async function pagosPlataforma(s: SesionActiva, env: NodeJS.ProcessEnv = process.env): Promise<PagoPlataforma[]> {
  await exigirPlataforma(s, env);
  const r = await conPlataforma((c) => c.query(
    `SELECT id, tenant_id, comercio, slug, plan, precio_plan::text AS precio_plan, importe::text AS importe, fecha_transferencia::text AS fecha_transferencia,
            comprobante_tipo, comprobante_nombre, comprobante_bytes, nota, autor_nombre, creado_en, decision, motivo,
            periodo_desde::text AS periodo_desde, periodo_hasta::text AS periodo_hasta, decidido_en, decidido_por
       FROM app.plataforma_pagos()`));
  return r.rows.map((x) => ({ ...filaAPago(x), tenantId: x.tenant_id, comercio: x.comercio, slug: x.slug, decididoPor: x.decidido_por ?? null }));
}

/** Cuántos pagos esperan revisión (para el aviso del menú). */
export async function pagosPorRevisar(s: SesionActiva, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  return (await pagosPlataforma(s, env)).filter((p) => p.decision === null).length;
}

export async function comprobantePlataforma(s: SesionActiva, id: string, env: NodeJS.ProcessEnv = process.env): Promise<{ tipo: string; nombre: string; bytes: Buffer } | null> {
  await exigirPlataforma(s, env);
  if (!esUuid(id)) return null;
  const r = await conPlataforma((c) => c.query('SELECT * FROM app.plataforma_comprobante($1)', [id]));
  const f = r.rows[0];
  return f ? { tipo: f.comprobante_tipo, nombre: f.comprobante_nombre, bytes: f.comprobante } : null;
}

const entradaDecision = z.discriminatedUnion('decision', [
  z.object({
    decision: z.literal('confirmado'),
    desde: z.string().refine(esFecha, 'La fecha «desde» no es válida'),
    hasta: z.string().refine(esFecha, 'La fecha «hasta» no es válida'),
  }),
  z.object({ decision: z.enum(['rechazado', 'anulado']), motivo: z.string().trim().min(1, 'Escribí el motivo: el comercio lo va a ver').max(500, 'El motivo es demasiado largo (máximo 500 caracteres)') }),
], { errorMap: () => ({ message: 'Decisión inválida' }) });

export interface Decision { pagoId: string; tenantId: string; comercio: string; decision: 'confirmado' | 'rechazado' | 'anulado'; motivo: string | null; desde: string | null; hasta: string | null }

/** «Me llegó» (confirmar con el período), «No me llegó» (rechazar con motivo) o anular una confirmación. */
export async function decidirPago(s: SesionActiva, id: string, entrada: unknown, env: NodeJS.ProcessEnv = process.env): Promise<Decision> {
  await exigirPlataforma(s, env);
  const d = entradaDecision.safeParse(entrada);
  if (!d.success) throw new ErrorDeUsuario(d.error.issues[0]?.message ?? 'Decisión inválida');
  if (!esUuid(id)) throw new ErrorDeUsuario('El pago no existe');
  const v = d.data;
  if (v.decision === 'confirmado' && v.hasta < v.desde) throw new ErrorDeUsuario('El período termina antes de empezar');
  const desde = v.decision === 'confirmado' ? v.desde : null;
  const hasta = v.decision === 'confirmado' ? v.hasta : null;
  const motivo = v.decision === 'confirmado' ? null : v.motivo;
  try {
    return await conPlataforma(async (c) => {
      await c.query('SELECT app.plataforma_decidir_pago($1, $2, $3, $4, $5, $6)', [id, v.decision, motivo, desde, hasta, s.nombre]);
      // Anular puede dejar al comercio sin cubrir: el estado se pone al día en el momento.
      await c.query('SELECT app.plataforma_sincronizar_estados()');
      const p = await c.query<{ tenant_id: string; comercio: string }>('SELECT tenant_id, comercio FROM app.plataforma_pagos() WHERE id = $1', [id]);
      return { pagoId: id, tenantId: p.rows[0]!.tenant_id, comercio: p.rows[0]!.comercio, decision: v.decision, motivo, desde, hasta };
    });
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.code === 'P0002') throw new ErrorDeUsuario('El pago no existe');
    if (err.code === '23514' && err.message && !/violates/.test(err.message)) throw new ErrorDeUsuario(err.message);
    throw e;
  }
}

// ───────── Avisos por mail al comercio ─────────

interface DatosMail { comercio: string; cubiertoHasta: string; cobro: DatosCobro; desde?: string | null; hasta?: string | null; motivo?: string | null }

function datosParaTransferir(c: DatosCobro): [string, string][] {
  const f: [string, string][] = [];
  if (c.precios.mensual) f.push(['Plan mensual', formatearPesos(aCentavos(c.precios.mensual))]);
  if (c.precios.anual) f.push(['Plan anual', formatearPesos(aCentavos(c.precios.anual))]);
  if (c.alias) f.push(['Alias', c.alias]);
  if (c.cbu) f.push(['CBU / CVU', c.cbu]);
  if (c.titular) f.push(['Titular', c.titular]);
  if (c.banco) f.push(['Banco', c.banco]);
  if (c.cuit) f.push(['CUIT', c.cuit]);
  return f;
}

export type TipoMail = TipoAviso | 'pago_confirmado' | 'pago_rechazado' | 'pago_anulado';

/** Asunto, texto y HTML de cada aviso al comercio. Todo dato se escapa en el HTML. */
export function mensajeAlComercio(tipo: TipoMail, m: DatosMail): { asunto: string; texto: string; html: string } {
  const vence = fechaCorta(m.cubiertoHasta);
  const suspende = fechaCorta(sumarDias(m.cubiertoHasta, PLAZOS.suspension));
  const pagar = `Para pagar, transferí y avisanos con el comprobante desde ${MARCA.nombre}: Ajustes → Mi suscripción → «Informar pago».`;
  const textos: Record<TipoMail, { asunto: string; parrafos: string[]; transferir: boolean }> = {
    fin_prueba: { asunto: `Tu prueba de ${MARCA.nombre} termina el ${vence}`, transferir: true,
      parrafos: [`La prueba gratuita de ${m.comercio} termina el ${vence}. Para seguir usando el sistema después de esa fecha, elegí un plan y pagalo por transferencia.`, pagar] },
    por_vencer: { asunto: `Tu suscripción a ${MARCA.nombre} vence el ${vence}`, transferir: true,
      parrafos: [`La suscripción de ${m.comercio} está paga hasta el ${vence}. Para seguir sin interrupciones, pagá el próximo período antes de esa fecha.`, pagar] },
    vencido: { asunto: `Tu suscripción a ${MARCA.nombre} está vencida`, transferir: true,
      parrafos: [`La suscripción de ${m.comercio} venció el ${vence} y no tenemos registrado el pago. El sistema sigue funcionando, pero si no se regulariza, la cuenta se suspende a partir del ${suspende}.`, pagar] },
    aviso_suspension: { asunto: `Tu cuenta de ${MARCA.nombre} se suspende el ${suspende}`, transferir: true,
      parrafos: [`La suscripción de ${m.comercio} venció el ${vence} y no tenemos registrado el pago. Si no se cancela, la cuenta será suspendida a partir del ${suspende}.`,
        'Mientras esté suspendida, el administrador puede ingresar solo para informar el pago, y la cuenta se reactiva apenas lo confirmamos. Tus datos se conservan.', pagar] },
    pago_confirmado: { asunto: `Recibimos tu pago de ${MARCA.nombre}`, transferir: false,
      parrafos: [`Confirmamos el pago de ${m.comercio}. Cubre del ${fechaCorta(m.desde ?? null)} al ${fechaCorta(m.hasta ?? null)}. ¡Gracias!`] },
    pago_rechazado: { asunto: `No pudimos confirmar tu pago de ${MARCA.nombre}`, transferir: true,
      parrafos: [`No pudimos confirmar el pago que informó ${m.comercio}. Motivo: ${m.motivo ?? '—'}.`, 'Revisalo y volvé a informarlo desde Ajustes → Mi suscripción. Si tenés dudas, escribinos por Soporte.'] },
    pago_anulado: { asunto: `Anulamos la confirmación de tu pago de ${MARCA.nombre}`, transferir: true,
      parrafos: [`Anulamos la confirmación de un pago de ${m.comercio}. Motivo: ${m.motivo ?? '—'}.`, 'Si tenés dudas, escribinos por Soporte.'] },
  };
  const t = textos[tipo];
  const filas = t.transferir ? datosParaTransferir(m.cobro) : [];
  const asunto = t.asunto.replace(/[\r\n]+/g, ' ').slice(0, 200);
  const texto = [...t.parrafos, ...(filas.length ? ['', ...filas.map(([k, v]) => `${k}: ${v}`)] : []), '', MARCA.web].join('\n');
  const html = '<div style="font-family:Arial,sans-serif;color:#1d2b25">' + t.parrafos.map((p) => `<p>${esc(p)}</p>`).join('') +
    (filas.length ? '<table style="border-collapse:collapse">' + filas.map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#5b7268">${esc(k)}</td><td style="padding:4px 0"><b>${esc(v)}</b></td></tr>`).join('') + '</table>' : '') +
    `<p style="color:#5b7268;font-size:13px">${esc(MARCA.nombre)} · ${esc(MARCA.webCorta)}</p></div>`;
  return { asunto, texto, html };
}

async function datosCobroPlataforma(): Promise<DatosCobro> {
  const r = await conPlataforma((c) => c.query('SELECT precio_mensual::text AS precio_mensual, precio_anual::text AS precio_anual, alias, cbu, titular, banco, cuit FROM app.plataforma_cobro()'));
  const x = r.rows[0]!;
  return { precios: { mensual: x.precio_mensual, anual: x.precio_anual }, alias: x.alias, cbu: x.cbu, titular: x.titular, banco: x.banco, cuit: x.cuit };
}

/** Manda un aviso a los administradores del comercio. Nunca lanza. */
async function mandarAlComercio(tenantId: string, tipo: TipoMail, m: DatosMail, f: Fetch, env: NodeJS.ProcessEnv): Promise<'enviado' | 'error' | 'sin_correo'> {
  try {
    const r = await conPlataforma((c) => c.query<{ email: string }>('SELECT email FROM app.plataforma_correos_admin($1)', [tenantId]));
    if (r.rows.length === 0) return 'sin_correo';
    const msj = mensajeAlComercio(tipo, m);
    let ok = false; let algunError = false;
    for (const { email } of r.rows) {
      const res = await enviarDesdePlataforma(msj, email, 'aviso_suscripcion', { comercio: tenantId, tipo }, f, env);
      if (res === 'enviado') ok = true; else algunError = true;
    }
    return ok ? 'enviado' : algunError ? 'error' : 'sin_correo';
  } catch (e) {
    console.error('[aviso_suscripcion] Error inesperado', e);
    return 'error';
  }
}

/** Avisa al comercio lo que se decidió sobre su pago. Nunca lanza. */
export async function avisarDecision(d: Decision, f: Fetch = fetch, env: NodeJS.ProcessEnv = process.env): Promise<'enviado' | 'error' | 'sin_correo'> {
  try {
    const cobro = await datosCobroPlataforma();
    const tipo: TipoMail = d.decision === 'confirmado' ? 'pago_confirmado' : d.decision === 'rechazado' ? 'pago_rechazado' : 'pago_anulado';
    return await mandarAlComercio(d.tenantId, tipo, { comercio: d.comercio, cubiertoHasta: d.hasta ?? hoyAr(), cobro, desde: d.desde, hasta: d.hasta, motivo: d.motivo }, f, env);
  } catch (e) {
    console.error('[aviso_suscripcion] Error inesperado', e);
    return 'error';
  }
}

export interface ResultadoCorrida { estadosCambiados: number; avisos: { tenantId: string; comercio: string; tipo: TipoAviso; resultado: string }[] }

/**
 * Corrida diaria (cron de Vercel, o el botón de Plataforma → Pagos): pone al día los estados (atrasado / activo) y
 * manda los avisos que correspondan hoy, una sola vez cada uno. No suspende a nadie.
 */
export async function correrCobro(f: Fetch = fetch, env: NodeJS.ProcessEnv = process.env, ahora: Date = new Date()): Promise<ResultadoCorrida> {
  const hoy = hoyAr(ahora);
  const estadosCambiados = await conPlataforma(async (c) => (await c.query<{ n: number }>('SELECT app.plataforma_sincronizar_estados() AS n')).rows[0]!.n);
  const cobro = await datosCobroPlataforma();
  const avisos: ResultadoCorrida['avisos'] = [];
  for (const sc of await leerSuscripciones(hoy)) {
    const a = avisoQueCorresponde(sc.estado, hoy);
    if (!a) continue;
    const ya = await conPlataforma((c) => c.query<{ ya: boolean }>('SELECT app.plataforma_aviso_enviado($1, $2, $3) AS ya', [sc.tenantId, a.tipo, a.referencia]));
    if (ya.rows[0]!.ya) continue;
    const resultado = await mandarAlComercio(sc.tenantId, a.tipo, { comercio: sc.nombre, cubiertoHasta: sc.estado.cubiertoHasta, cobro }, f, env);
    await conPlataforma((c) => c.query('SELECT app.plataforma_registrar_aviso($1, $2, $3, $4)', [sc.tenantId, a.tipo, a.referencia, resultado]));
    avisos.push({ tenantId: sc.tenantId, comercio: sc.nombre, tipo: a.tipo, resultado });
  }
  return { estadosCambiados, avisos };
}

export async function correrCobroPlataforma(s: SesionActiva, f: Fetch = fetch, env: NodeJS.ProcessEnv = process.env): Promise<ResultadoCorrida> {
  await exigirPlataforma(s, env);
  return correrCobro(f, env);
}

/** El cron de Vercel manda `Authorization: Bearer <CRON_SECRET>`. Sin la variable, no corre. */
export function cronAutorizado(encabezado: string | null, env: NodeJS.ProcessEnv = process.env): boolean {
  const secreto = (env.CRON_SECRET ?? '').trim();
  return secreto.length >= 16 && encabezado === `Bearer ${secreto}`;
}

/** Meses de prueba para mostrar en la página principal. */
export async function mesesDePrueba(): Promise<number> {
  const r = await sinTenant((c) => c.query<{ m: number }>('SELECT app.meses_prueba() AS m'));
  return r.rows[0]!.m;
}

// ───────── Precios para la página principal (D-108) ─────────

export interface PreciosPublicos {
  /** Importes como texto de numeric ('35000.00'): nunca float. */
  mensual: string;
  anual: string;
  mesesPrueba: number;
}

/** Precio mensual, anual y meses de prueba que carga el dueño en Plataforma → Pagos. Nunca la cuenta para transferir. */
export async function preciosPublicos(): Promise<PreciosPublicos> {
  const r = await sinTenant((c) =>
    c.query<{ precio_mensual: string; precio_anual: string; meses_prueba: number }>(
      'SELECT precio_mensual::text AS precio_mensual, precio_anual::text AS precio_anual, meses_prueba FROM app.precios_publicos()',
    ));
  const x = r.rows[0]!;
  return { mensual: x.precio_mensual, anual: x.precio_anual, mesesPrueba: x.meses_prueba };
}

/** Cuánto se ahorra con el plan anual frente a doce meses, en pesos y en meses enteros (los que el anual regala). */
export function ahorroAnual(p: Pick<PreciosPublicos, 'mensual' | 'anual'>): { ahorro: string; meses: number } | null {
  const mensual = aCentavos(p.mensual);
  const ahorro = mensual * 12 - aCentavos(p.anual);
  if (mensual <= 0 || ahorro <= 0) return null;
  return { ahorro: formatearPesos(ahorro), meses: Math.floor(ahorro / mensual) };
}

/** «$ 35.000» (sin centavos cuando son cero), para mostrar un precio en la página. */
export function precioRedondo(importe: string): string {
  const t = formatearPesos(aCentavos(importe));
  return t.endsWith(',00') ? t.slice(0, -3) : t;
}
