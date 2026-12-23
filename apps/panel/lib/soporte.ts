// Soporte y comunicados del lado de cada comercio (D-105). Cualquier usuario del comercio puede escribir una consulta,
// seguir la conversación y leer los comunicados de SaaS Gestión. Todo pasa por conTenant (RLS): un comercio solo ve
// lo suyo y los comunicados generales. Las respuestas de la plataforma entran por lib/plataforma.ts.
import { z } from 'zod';
import { auditar, ErrorDeUsuario, type SesionActiva } from './auth.ts';
import { enviarAvisoPlataforma, fechaHoraAr, type ResultadoAviso } from './avisoAlta.ts';
import { esc } from './comprobanteMail.ts';
import { conTenant, esUuid } from './db.ts';
import { textoMensaje, type EstadoConsulta, type MensajeConsulta, type TipoComunicado } from './plataforma.ts';
import type { Fetch } from './correoOauth.ts';

/** Consultas nuevas que un comercio puede abrir por día (para que un error o un abuso no llene la bandeja). */
export const MAX_CONSULTAS_POR_DIA = 10;

const entradaConsulta = z.object({
  asunto: z.string().trim().min(1, 'Falta el asunto').max(150, 'El asunto es demasiado largo (máximo 150 caracteres)'),
  mensaje: textoMensaje,
});

export interface Consulta {
  id: string; asunto: string; estado: EstadoConsulta; autor: string; creadoEn: Date; actualizadaEn: Date; sinLeer: number;
}

export interface ConsultaCreada { id: string; asunto: string; mensaje: string; comercio: string; autor: string; email: string | null; fecha: Date }

export async function crearConsulta(s: SesionActiva, entrada: unknown): Promise<ConsultaCreada> {
  const d = entradaConsulta.safeParse(entrada);
  if (!d.success) throw new ErrorDeUsuario(d.error.issues[0]?.message ?? 'Consulta inválida');
  return conTenant(s.tenantId, async (c) => {
    const n = await c.query<{ n: number }>("SELECT count(*)::int AS n FROM consultas WHERE creado_en > now() - interval '24 hours'");
    if (n.rows[0]!.n >= MAX_CONSULTAS_POR_DIA) {
      throw new ErrorDeUsuario(`Ya enviaste ${MAX_CONSULTAS_POR_DIA} consultas en las últimas 24 horas. Podés seguir escribiendo en una de ellas.`);
    }
    const r = await c.query<{ id: string; creado_en: Date }>(
      'INSERT INTO consultas (tenant_id, usuario_id, autor_nombre, asunto) VALUES (app.tenant_id(), $1, $2, $3) RETURNING id, creado_en',
      [s.usuarioId, s.nombre, d.data.asunto]);
    const id = r.rows[0]!.id;
    await c.query('INSERT INTO consulta_mensajes (tenant_id, consulta_id, usuario_id, autor_nombre, texto) VALUES (app.tenant_id(), $1, $2, $3, $4)',
      [id, s.usuarioId, s.nombre, d.data.mensaje]);
    await auditar(c, s.usuarioId, 'crear', 'consulta', { asunto: d.data.asunto }, { entidadId: id });
    return { id, asunto: d.data.asunto, mensaje: d.data.mensaje, comercio: s.comercio, autor: s.nombre, email: s.email, fecha: r.rows[0]!.creado_en };
  });
}

export async function listarConsultas(s: SesionActiva): Promise<Consulta[]> {
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query(
      `SELECT q.id, q.asunto, q.estado, q.autor_nombre, q.creado_en, q.actualizada_en,
              (SELECT count(*)::int FROM consulta_mensajes m WHERE m.consulta_id = q.id AND m.de_plataforma AND m.creado_en > q.vista_comercio_en) AS sin_leer
         FROM consultas q ORDER BY q.actualizada_en DESC`);
    return r.rows.map((x) => ({ id: x.id, asunto: x.asunto, estado: x.estado, autor: x.autor_nombre, creadoEn: x.creado_en, actualizadaEn: x.actualizada_en, sinLeer: x.sin_leer }));
  });
}

/** La consulta con su conversación. Al abrirla, las respuestas quedan leídas. */
export async function verConsulta(s: SesionActiva, id: string): Promise<{ consulta: Consulta; mensajes: MensajeConsulta[] } | null> {
  if (!esUuid(id)) return null;
  return conTenant(s.tenantId, async (c) => {
    const q = await c.query('SELECT id, asunto, estado, autor_nombre, creado_en, actualizada_en FROM consultas WHERE id = $1', [id]);
    const x = q.rows[0];
    if (!x) return null;
    const m = await c.query('SELECT id, de_plataforma, autor_nombre, texto, creado_en FROM consulta_mensajes WHERE consulta_id = $1 ORDER BY creado_en, id', [id]);
    await c.query('UPDATE consultas SET vista_comercio_en = now() WHERE id = $1', [id]);
    return {
      consulta: { id: x.id, asunto: x.asunto, estado: x.estado, autor: x.autor_nombre, creadoEn: x.creado_en, actualizadaEn: x.actualizada_en, sinLeer: 0 },
      mensajes: m.rows.map((y) => ({ id: y.id, dePlataforma: y.de_plataforma, autor: y.autor_nombre, texto: y.texto, creadoEn: y.creado_en })),
    };
  });
}

/** Otro mensaje del comercio en la misma consulta: la vuelve a dejar abierta (aunque estuviera respondida o cerrada). */
export async function escribirEnConsulta(s: SesionActiva, id: string, entrada: unknown): Promise<ConsultaCreada> {
  const t = textoMensaje.safeParse(entrada);
  if (!t.success) throw new ErrorDeUsuario(t.error.issues[0]?.message ?? 'Mensaje inválido');
  if (!esUuid(id)) throw new ErrorDeUsuario('La consulta no existe');
  return conTenant(s.tenantId, async (c) => {
    const q = await c.query<{ asunto: string }>("UPDATE consultas SET estado = 'abierta', actualizada_en = now(), vista_comercio_en = now() WHERE id = $1 RETURNING asunto", [id]);
    if (q.rowCount === 0) throw new ErrorDeUsuario('La consulta no existe');
    const r = await c.query<{ creado_en: Date }>(
      'INSERT INTO consulta_mensajes (tenant_id, consulta_id, usuario_id, autor_nombre, texto) VALUES (app.tenant_id(), $1, $2, $3, $4) RETURNING creado_en',
      [id, s.usuarioId, s.nombre, t.data]);
    await auditar(c, s.usuarioId, 'escribir', 'consulta', null, { entidadId: id });
    return { id, asunto: q.rows[0]!.asunto, mensaje: t.data, comercio: s.comercio, autor: s.nombre, email: s.email, fecha: r.rows[0]!.creado_en };
  });
}

/** El comercio da la consulta por resuelta. */
export async function cerrarConsulta(s: SesionActiva, id: string): Promise<void> {
  if (!esUuid(id)) throw new ErrorDeUsuario('La consulta no existe');
  await conTenant(s.tenantId, async (c) => {
    const q = await c.query("UPDATE consultas SET estado = 'cerrada', actualizada_en = now() WHERE id = $1", [id]);
    if (q.rowCount === 0) throw new ErrorDeUsuario('La consulta no existe');
    await auditar(c, s.usuarioId, 'cerrada', 'consulta', null, { entidadId: id });
  });
}

// ───────── Comunicados ─────────

export interface Comunicado { id: string; tipo: TipoComunicado; titulo: string; cuerpo: string; publicadoEn: Date; leido: boolean; soloParaMi: boolean }

export async function listarComunicados(s: SesionActiva): Promise<Comunicado[]> {
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query(
      `SELECT k.id, k.tipo, k.titulo, k.cuerpo, k.publicado_en, k.tenant_id IS NOT NULL AS solo,
              EXISTS (SELECT 1 FROM comunicados_leidos l WHERE l.comunicado_id = k.id AND l.usuario_id = $1) AS leido
         FROM comunicados k ORDER BY k.publicado_en DESC LIMIT 100`, [s.usuarioId]);
    return r.rows.map((x) => ({ id: x.id, tipo: x.tipo, titulo: x.titulo, cuerpo: x.cuerpo, publicadoEn: x.publicado_en, leido: x.leido, soloParaMi: x.solo }));
  });
}

/** Deja leídos, para este usuario, todos los comunicados que ve. */
export async function marcarComunicadosLeidos(s: SesionActiva): Promise<void> {
  await conTenant(s.tenantId, (c) =>
    c.query(
      `INSERT INTO comunicados_leidos (tenant_id, usuario_id, comunicado_id)
       SELECT app.tenant_id(), $1, k.id FROM comunicados k ON CONFLICT DO NOTHING`, [s.usuarioId]));
}

/** Lo que el menú muestra como nuevo: comunicados sin leer (de este usuario) y consultas con respuestas sin leer. */
export async function pendientesDelComercio(s: SesionActiva): Promise<{ comunicados: number; importantes: number; respuestas: number }> {
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query<{ comunicados: number; importantes: number; respuestas: number }>(
      `SELECT (SELECT count(*)::int FROM comunicados k WHERE NOT EXISTS (SELECT 1 FROM comunicados_leidos l WHERE l.comunicado_id = k.id AND l.usuario_id = $1)) AS comunicados,
              (SELECT count(*)::int FROM comunicados k WHERE k.tipo = 'importante' AND NOT EXISTS (SELECT 1 FROM comunicados_leidos l WHERE l.comunicado_id = k.id AND l.usuario_id = $1)) AS importantes,
              (SELECT count(*)::int FROM consultas q WHERE EXISTS (SELECT 1 FROM consulta_mensajes m WHERE m.consulta_id = q.id AND m.de_plataforma AND m.creado_en > q.vista_comercio_en)) AS respuestas`,
      [s.usuarioId]);
    return r.rows[0]!;
  });
}

// ───────── Aviso por mail al dueño de la plataforma ─────────

/** Asunto, texto y HTML del aviso de una consulta. Lo que escribió el comercio se escapa en el HTML. */
export function mensajeDeConsulta(q: ConsultaCreada, nueva: boolean): { asunto: string; texto: string; html: string } {
  const filas: [string, string][] = [
    ['Comercio', q.comercio],
    ['Escribió', q.email ? `${q.autor} <${q.email}>` : q.autor],
    ['Asunto', q.asunto],
    ['Fecha', `${fechaHoraAr(q.fecha)} (hora de Argentina)`],
  ];
  const titulo = nueva ? 'Consulta nueva de soporte' : 'Mensaje nuevo en una consulta de soporte';
  const asunto = `${titulo}: ${q.comercio} · ${q.asunto}`.replace(/[\r\n]+/g, ' ').slice(0, 200);
  const pie = 'Respondé desde el panel de la plataforma (Plataforma → Consultas).';
  const texto = [`${titulo}.`, '', ...filas.map(([k, v]) => `${k}: ${v}`), '', q.mensaje, '', pie].join('\n');
  const html =
    '<div style="font-family:Arial,sans-serif;color:#1d2b25">' +
    `<p>${esc(titulo)}.</p>` +
    '<table style="border-collapse:collapse">' +
    filas.map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#5b7268">${esc(k)}</td><td style="padding:4px 0"><b>${esc(v)}</b></td></tr>`).join('') +
    '</table>' +
    `<p style="white-space:pre-wrap;background:#f0f8f5;padding:10px;border-radius:8px">${esc(q.mensaje)}</p>` +
    `<p style="color:#5b7268">${esc(pie)}</p></div>`;
  return { asunto, texto, html };
}

/** Avisa por mail (misma casilla y destino que el aviso de altas, D-104). Nunca lanza. */
export function avisarConsulta(q: ConsultaCreada, nueva: boolean, f: Fetch = fetch, env: NodeJS.ProcessEnv = process.env): Promise<ResultadoAviso> {
  return enviarAvisoPlataforma(mensajeDeConsulta(q, nueva), 'aviso_consulta', { consulta: q.id, comercio: q.comercio }, f, env);
}
