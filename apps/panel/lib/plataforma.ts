// Panel de la plataforma (D-105): lo usa solo el dueño de SaaS Gestión. Ve los comercios con cantidades y fechas de uso,
// responde las consultas de soporte y publica comunicados. Nunca ve el contenido (ventas, clientes, productos) de un comercio.
//
// Quién es «la plataforma»: los administradores del comercio cuyo identificador está en la variable de entorno
// PLATAFORMA_COMERCIO (nunca en el código). Sin esa variable no hay panel. Se valida en el servidor en cada operación;
// la base además separa los roles (conPlataforma corre como plataforma_user, que app_user no puede usar).
import { z } from 'zod';
import { comercioPorSlug, ErrorDeUsuario, type SesionActiva } from './auth.ts';
import { conPlataforma, esUuid } from './db.ts';
import { ErrorDePermiso } from './permisos.ts';

/** Identificador del comercio de la plataforma, o null si no está configurado. */
export function comercioPlataforma(env: NodeJS.ProcessEnv = process.env): string | null {
  const slug = (env.PLATAFORMA_COMERCIO ?? '').trim().toLowerCase();
  return slug || null;
}

// El id de un comercio no cambia: se resuelve una vez por proceso.
const idPorSlug = new Map<string, string | null>();

export async function esAdminPlataforma(s: SesionActiva | null, env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  if (!s || s.rol !== 'administrador') return false;
  const slug = comercioPlataforma(env);
  if (!slug) return false;
  if (!idPorSlug.has(slug)) idPorSlug.set(slug, (await comercioPorSlug(slug))?.id ?? null);
  return idPorSlug.get(slug) === s.tenantId;
}

export async function exigirPlataforma(s: SesionActiva, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  if (!(await esAdminPlataforma(s, env))) throw new ErrorDePermiso('Esta sección es solo para la administración de SaaS Gestión');
}

// ───────── Comercios y uso ─────────

export interface ComercioUso {
  id: string;
  slug: string;
  nombre: string;
  rubro: string;
  estado: string;
  creadoEn: Date;
  altaPublica: boolean;
  usuarios: number;
  ultimoIngreso: Date | null;
  ultimaActividad: Date | null;
  diasActivos30: number;
  productos: number;
  clientes: number;
  proveedores: number;
  ventas: number;
  ventas30: number;
  compras: number;
  consultasAbiertas: number;
  registros: number;
  bytes: number;
}

export interface ResumenPlataforma {
  comercios: ComercioUso[];
  totales: { comercios: number; activos7: number; activos30: number; altas30: number; ventas30: number; registros: number; bytesDatos: number };
  bytesBase: number;
}

const DIA = 86_400_000;

/** Totales del resumen. Activo = con alguna actividad registrada en los últimos N días. */
export function totalizar(comercios: ComercioUso[], ahora: Date = new Date()): ResumenPlataforma['totales'] {
  const desde = (dias: number) => ahora.getTime() - dias * DIA;
  const activo = (c: ComercioUso, dias: number) => (c.ultimaActividad?.getTime() ?? 0) > desde(dias);
  return {
    comercios: comercios.length,
    activos7: comercios.filter((c) => activo(c, 7)).length,
    activos30: comercios.filter((c) => activo(c, 30)).length,
    altas30: comercios.filter((c) => c.creadoEn.getTime() > desde(30)).length,
    ventas30: comercios.reduce((a, c) => a + c.ventas30, 0),
    registros: comercios.reduce((a, c) => a + c.registros, 0),
    bytesDatos: comercios.reduce((a, c) => a + c.bytes, 0),
  };
}

export async function resumenPlataforma(s: SesionActiva, env: NodeJS.ProcessEnv = process.env): Promise<ResumenPlataforma> {
  await exigirPlataforma(s, env);
  return conPlataforma(async (c) => {
    const [r, d, b] = await Promise.all([
      c.query('SELECT * FROM app.plataforma_comercios()'),
      c.query<{ tenant_id: string; registros: string; bytes: string }>('SELECT tenant_id, registros::text, bytes::text FROM app.plataforma_datos()'),
      c.query<{ b: string }>('SELECT app.plataforma_tamano_base()::text AS b'),
    ]);
    const datos = new Map(d.rows.map((x) => [x.tenant_id, x]));
    const comercios: ComercioUso[] = r.rows.map((x) => ({
      id: x.id, slug: x.slug, nombre: x.nombre, rubro: x.rubro, estado: x.estado, creadoEn: x.creado_en, altaPublica: x.alta_publica,
      usuarios: x.usuarios, ultimoIngreso: x.ultimo_ingreso, ultimaActividad: x.ultima_actividad, diasActivos30: x.dias_activos_30,
      productos: x.productos, clientes: x.clientes, proveedores: x.proveedores, ventas: x.ventas, ventas30: x.ventas_30, compras: x.compras,
      consultasAbiertas: x.consultas_abiertas,
      registros: Number(datos.get(x.id)?.registros ?? 0), bytes: Number(datos.get(x.id)?.bytes ?? 0),
    }));
    return { comercios, totales: totalizar(comercios), bytesBase: Number(b.rows[0]!.b) };
  });
}

// ───────── Consultas ─────────

export type EstadoConsulta = 'abierta' | 'respondida' | 'cerrada';

export interface ConsultaPlataforma {
  id: string; tenantId: string; comercio: string; slug: string; asunto: string; estado: EstadoConsulta; autor: string;
  creadoEn: Date; actualizadaEn: Date; mensajes: number; sinLeer: number;
}
export interface MensajeConsulta { id: string; dePlataforma: boolean; autor: string; texto: string; creadoEn: Date }

export async function consultasPlataforma(s: SesionActiva, env: NodeJS.ProcessEnv = process.env): Promise<ConsultaPlataforma[]> {
  await exigirPlataforma(s, env);
  const r = await conPlataforma((c) => c.query('SELECT * FROM app.plataforma_consultas()'));
  return r.rows.map((x) => ({
    id: x.id, tenantId: x.tenant_id, comercio: x.comercio, slug: x.slug, asunto: x.asunto, estado: x.estado, autor: x.autor_nombre,
    creadoEn: x.creado_en, actualizadaEn: x.actualizada_en, mensajes: x.mensajes, sinLeer: x.sin_leer,
  }));
}

/** Cuántas consultas tienen mensajes del comercio sin leer (para el aviso del menú). */
export async function consultasSinLeerPlataforma(s: SesionActiva, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  return (await consultasPlataforma(s, env)).filter((q) => q.sinLeer > 0).length;
}

/** La consulta con su conversación. Al abrirla queda leída por la plataforma. */
export async function consultaPlataforma(s: SesionActiva, id: string, env: NodeJS.ProcessEnv = process.env): Promise<{ consulta: ConsultaPlataforma; mensajes: MensajeConsulta[] } | null> {
  await exigirPlataforma(s, env);
  if (!esUuid(id)) return null;
  const todas = await consultasPlataforma(s, env);
  const consulta = todas.find((q) => q.id === id);
  if (!consulta) return null;
  const r = await conPlataforma((c) => c.query('SELECT * FROM app.plataforma_mensajes($1)', [id]));
  return {
    consulta: { ...consulta, sinLeer: 0 },
    mensajes: r.rows.map((x) => ({ id: x.id, dePlataforma: x.de_plataforma, autor: x.autor_nombre, texto: x.texto, creadoEn: x.creado_en })),
  };
}

export const textoMensaje = z.string().trim().min(1, 'Escribí el mensaje').max(5000, 'El mensaje es demasiado largo (máximo 5000 caracteres)');

export async function responderConsulta(s: SesionActiva, id: string, entrada: unknown, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  await exigirPlataforma(s, env);
  const t = textoMensaje.safeParse(entrada);
  if (!t.success) throw new ErrorDeUsuario(t.error.issues[0]?.message ?? 'Mensaje inválido');
  if (!esUuid(id)) throw new ErrorDeUsuario('La consulta no existe');
  try {
    await conPlataforma((c) => c.query('SELECT app.plataforma_responder($1, $2, $3)', [id, `${s.nombre} (SaaS Gestión)`, t.data]));
  } catch (e) {
    if ((e as { code?: string }).code === 'P0002') throw new ErrorDeUsuario('La consulta no existe');
    throw e;
  }
}

export async function cambiarEstadoConsultaPlataforma(s: SesionActiva, id: string, estado: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  await exigirPlataforma(s, env);
  const e = z.enum(['abierta', 'respondida', 'cerrada']).safeParse(estado);
  if (!e.success || !esUuid(id)) throw new ErrorDeUsuario('Estado inválido');
  try {
    await conPlataforma((c) => c.query('SELECT app.plataforma_estado_consulta($1, $2)', [id, e.data]));
  } catch (err) {
    if ((err as { code?: string }).code === 'P0002') throw new ErrorDeUsuario('La consulta no existe');
    throw err;
  }
}

// ───────── Comunicados ─────────

export const TIPOS_COMUNICADO = { novedad: 'Novedad', actualizacion: 'Actualización', importante: 'Importante' } as const;
export type TipoComunicado = keyof typeof TIPOS_COMUNICADO;

const entradaComunicado = z.object({
  tipo: z.enum(['novedad', 'actualizacion', 'importante'], { message: 'Elegí el tipo de comunicado' }),
  titulo: z.string().trim().min(1, 'Falta el título').max(150, 'El título es demasiado largo (máximo 150 caracteres)'),
  cuerpo: z.string().trim().min(1, 'Falta el texto').max(10000, 'El texto es demasiado largo (máximo 10.000 caracteres)'),
  // '' = para todos los comercios
  comercio: z.string().trim().default('').refine((v) => v === '' || esUuid(v), 'Comercio inválido'),
});

export interface ComunicadoPlataforma {
  id: string; tipo: TipoComunicado; titulo: string; cuerpo: string; tenantId: string | null; comercio: string | null; autor: string;
  publicadoEn: Date; retiradoEn: Date | null; lectores: number; comerciosLectores: number;
}

export async function publicarComunicado(s: SesionActiva, entrada: unknown, env: NodeJS.ProcessEnv = process.env): Promise<string> {
  await exigirPlataforma(s, env);
  const d = entradaComunicado.safeParse(entrada);
  if (!d.success) throw new ErrorDeUsuario(d.error.issues[0]?.message ?? 'Comunicado inválido');
  try {
    const r = await conPlataforma((c) =>
      c.query<{ id: string }>('SELECT app.plataforma_publicar($1, $2, $3, $4, $5) AS id', [d.data.tipo, d.data.titulo, d.data.cuerpo, d.data.comercio || null, s.nombre]));
    return r.rows[0]!.id;
  } catch (e) {
    if ((e as { code?: string }).code === '23503') throw new ErrorDeUsuario('El comercio no existe');
    throw e;
  }
}

export async function retirarComunicado(s: SesionActiva, id: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  await exigirPlataforma(s, env);
  if (!esUuid(id)) throw new ErrorDeUsuario('El comunicado no existe');
  await conPlataforma((c) => c.query('SELECT app.plataforma_retirar($1)', [id]));
}

export async function comunicadosPlataforma(s: SesionActiva, env: NodeJS.ProcessEnv = process.env): Promise<ComunicadoPlataforma[]> {
  await exigirPlataforma(s, env);
  const r = await conPlataforma((c) => c.query('SELECT * FROM app.plataforma_comunicados()'));
  return r.rows.map((x) => ({
    id: x.id, tipo: x.tipo, titulo: x.titulo, cuerpo: x.cuerpo, tenantId: x.tenant_id, comercio: x.comercio, autor: x.autor_nombre,
    publicadoEn: x.publicado_en, retiradoEn: x.retirado_en, lectores: x.lectores, comerciosLectores: x.comercios_lectores,
  }));
}

/** «1,2 MB» para mostrar tamaños. */
export function tamanoLegible(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const u = ['KB', 'MB', 'GB', 'TB'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toLocaleString('es-AR', { maximumFractionDigits: v < 10 ? 1 : 0 })} ${u[i]}`;
}
