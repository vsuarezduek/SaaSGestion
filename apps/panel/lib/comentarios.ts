// Comentarios en clientes y proveedores (ítem 9, D-055): notas libres con fecha y usuario. Editar guarda quién y cuándo;
// eliminar los oculta (no se borra la fila). El permiso es el de la sección de la persona.
import { z } from 'zod';
import { auditar, ErrorDeUsuario, type SesionActiva } from './auth.ts';
import { conTenant } from './db.ts';
import { exigir } from './permisos.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const texto = z.string().trim().min(1, 'Escribí el comentario').max(1000, 'El comentario es demasiado largo (máximo 1000 caracteres)');

export type TipoPersona = 'cliente' | 'proveedor';
export interface Comentario { id: string; texto: string; usuario: string | null; creadoEn: Date; editadoEn: Date | null; editadoPor: string | null }

const columna = (t: TipoPersona) => (t === 'cliente' ? 'cliente_id' : 'proveedor_id');
const permiso = (t: TipoPersona) => (t === 'cliente' ? 'clientes' : 'proveedores');

export async function listarComentarios(s: SesionActiva, tipo: TipoPersona, personaId: string): Promise<Comentario[]> {
  exigir(s, permiso(tipo));
  if (!UUID.test(personaId)) return [];
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query<{ id: string; texto: string; usuario: string | null; creado_en: Date; editado_en: Date | null; editado_por: string | null }>(
      `SELECT pc.id, pc.texto, u.nombre AS usuario, pc.creado_en, pc.editado_en, e.nombre AS editado_por
         FROM persona_comentarios pc LEFT JOIN usuarios u ON u.id = pc.usuario_id LEFT JOIN usuarios e ON e.id = pc.editado_por
        WHERE pc.${columna(tipo)} = $1 AND pc.eliminado_en IS NULL ORDER BY pc.creado_en DESC`, [personaId]);
    return r.rows.map((x) => ({ id: x.id, texto: x.texto, usuario: x.usuario, creadoEn: x.creado_en, editadoEn: x.editado_en, editadoPor: x.editado_por }));
  });
}

export async function agregarComentario(s: SesionActiva, tipo: TipoPersona, personaId: string, entrada: unknown): Promise<string> {
  exigir(s, permiso(tipo));
  const t = texto.safeParse(entrada);
  if (!t.success) throw new ErrorDeUsuario(t.error.issues[0]?.message ?? 'Comentario inválido');
  if (!UUID.test(personaId)) throw new ErrorDeUsuario(`El ${tipo} no existe`);
  return conTenant(s.tenantId, async (c) => {
    const p = await c.query(`SELECT 1 FROM ${tipo === 'cliente' ? 'clientes' : 'proveedores'} WHERE id = $1`, [personaId]);
    if (p.rowCount === 0) throw new ErrorDeUsuario(`El ${tipo} no existe`);
    const r = await c.query<{ id: string }>(
      `INSERT INTO persona_comentarios (tenant_id, ${columna(tipo)}, texto, usuario_id) VALUES (app.tenant_id(), $1, $2, $3) RETURNING id`, [personaId, t.data, s.usuarioId]);
    const id = r.rows[0]!.id;
    await auditar(c, s.usuarioId, 'crear', 'comentario', { [tipo]: personaId, texto: t.data }, { entidadId: id });
    return id;
  });
}

async function validarComentario(s: SesionActiva, tipo: TipoPersona, id: string) {
  exigir(s, permiso(tipo));
  if (!UUID.test(id)) throw new ErrorDeUsuario('El comentario no existe');
}

export async function editarComentario(s: SesionActiva, tipo: TipoPersona, id: string, entrada: unknown): Promise<void> {
  await validarComentario(s, tipo, id);
  const t = texto.safeParse(entrada);
  if (!t.success) throw new ErrorDeUsuario(t.error.issues[0]?.message ?? 'Comentario inválido');
  await conTenant(s.tenantId, async (c) => {
    const a = await c.query<{ texto: string }>(`SELECT texto FROM persona_comentarios WHERE id = $1 AND ${columna(tipo)} IS NOT NULL AND eliminado_en IS NULL FOR UPDATE`, [id]);
    if (!a.rows[0]) throw new ErrorDeUsuario('El comentario no existe');
    if (a.rows[0].texto === t.data) return;
    await c.query('UPDATE persona_comentarios SET texto = $2, editado_en = now(), editado_por = $3 WHERE id = $1', [id, t.data, s.usuarioId]);
    await auditar(c, s.usuarioId, 'modificar', 'comentario', { texto: t.data }, { entidadId: id, antes: { texto: a.rows[0].texto } });
  });
}

export async function eliminarComentario(s: SesionActiva, tipo: TipoPersona, id: string): Promise<void> {
  await validarComentario(s, tipo, id);
  await conTenant(s.tenantId, async (c) => {
    const a = await c.query<{ texto: string }>(`SELECT texto FROM persona_comentarios WHERE id = $1 AND ${columna(tipo)} IS NOT NULL AND eliminado_en IS NULL FOR UPDATE`, [id]);
    if (!a.rows[0]) throw new ErrorDeUsuario('El comentario no existe');
    await c.query('UPDATE persona_comentarios SET eliminado_en = now(), eliminado_por = $2 WHERE id = $1', [id, s.usuarioId]);
    await auditar(c, s.usuarioId, 'eliminar', 'comentario', undefined, { entidadId: id, antes: { texto: a.rows[0].texto } });
  });
}
