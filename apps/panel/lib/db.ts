import { ErrorDeUsuario } from './errores.ts';
import { Pool, type PoolClient } from 'pg';

/**
 * Acceso a la base. Regla de entornos (CLAUDE.md): staging y pruebas NUNCA usan la base de producción.
 *  - Producción de Vercel  → DATABASE_URL            (rama "main" de Neon, reservada)
 *  - Cualquier otro entorno → DATABASE_URL_STAGING    (rama "staging"), o DATABASE_URL_LOCAL fuera de Vercel
 * No hay "plan B": si falta la variable correcta, se corta con un error claro.
 */
export function nombreVariable(): string {
  const vercel = process.env.VERCEL_ENV;
  if (vercel === 'production') return 'DATABASE_URL';
  if (vercel) return 'DATABASE_URL_STAGING';
  return process.env.DATABASE_URL_LOCAL ? 'DATABASE_URL_LOCAL' : 'DATABASE_URL_STAGING';
}

export function urlBase(): string {
  const nombre = nombreVariable();
  const url = process.env[nombre];
  if (!url) throw new Error(`Falta la variable de entorno ${nombre}`);
  return url;
}

declare global {
  // eslint-disable-next-line no-var
  var __poolSaasGestion: Pool | undefined;
}

export function pool(): Pool {
  globalThis.__poolSaasGestion ??= new Pool({
    connectionString: urlBase(),
    // Las páginas piden varias cosas en paralelo: con 3 conexiones quedaban en fila. Las conexiones ociosas se
    // conservan 60 s para no repetir el saludo TLS con la base en cada click.
    max: 6,
    idleTimeoutMillis: 60_000,
  });
  return globalThis.__poolSaasGestion;
}

export async function cerrarPool(): Promise<void> {
  const p = globalThis.__poolSaasGestion;
  globalThis.__poolSaasGestion = undefined;
  if (p) await p.end();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const esUuid = (s: string): boolean => UUID.test(s);

/**
 * Abre la transacción y fija rol y comercio en UNA sola ida y vuelta a la base (antes eran tres).
 * Con la base lejos de la función cada viaje cuesta, así que se agrupan. `inicio` nunca lleva datos del usuario:
 * solo el UUID del comercio, ya validado.
 */
async function enTransaccion<T>(inicio: string, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const cliente = await pool().connect();
  try {
    await cliente.query(inicio);
    const resultado = await fn(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (e) {
    await cliente.query('ROLLBACK').catch(() => undefined);
    // Las reglas de la base que la persona puede encontrarse usando el sistema (no errores de programación) se muestran tal cual.
    const err = e as { code?: string; message?: string };
    if (err.code === '23001' && /conciliad/.test(err.message ?? '')) throw new ErrorDeUsuario(err.message!);
    throw e;
  } finally {
    cliente.release();
  }
}

/**
 * Ejecuta `fn` dentro de una transacción como el rol de la aplicación (app_user, sin permiso para saltear
 * Row Level Security) y con el comercio fijado. Toda consulta de negocio debe pasar por acá.
 * Si `fn` devuelve normalmente se confirma (COMMIT); si lanza un error se deshace (ROLLBACK).
 */
export async function conTenant<T>(tenantId: string, fn: (cliente: PoolClient) => Promise<T>): Promise<T> {
  if (!esUuid(tenantId)) throw new Error('tenant_id inválido');
  // El UUID ya está validado arriba: no hay forma de inyectar texto en la consulta.
  return enTransaccion(`BEGIN; SET LOCAL ROLE app_user; SELECT set_config('app.tenant_id', '${tenantId.toLowerCase()}', true)`, fn);
}

/**
 * Para lo que ocurre antes de conocer el comercio (resolver el comercio por su identificador, crear uno nuevo).
 * Corre como app_user, sin comercio fijado: solo puede usar las funciones de entrada de la base.
 */
export async function sinTenant<T>(fn: (cliente: PoolClient) => Promise<T>): Promise<T> {
  return enTransaccion('BEGIN; SET LOCAL ROLE app_user', fn);
}

/**
 * Para el panel de la plataforma (D-105): corre como plataforma_user, un rol sin acceso a ninguna tabla que solo puede
 * llamar a las funciones app.plataforma_* (cantidades entre comercios, consultas y comunicados). app_user no puede
 * llamarlas. Quién puede entrar acá lo decide `esAdminPlataforma` (lib/plataforma.ts), siempre en el servidor.
 */
export async function conPlataforma<T>(fn: (cliente: PoolClient) => Promise<T>): Promise<T> {
  return enTransaccion('BEGIN; SET LOCAL ROLE plataforma_user', fn);
}

/** Origen de un cambio en un producto, para su historial (D-054): el trigger de la base lo lee junto con el usuario. Vale solo en esta transacción. */
export type OrigenCambio = 'manual' | 'compra' | 'masiva' | 'importacion' | 'receta';
export async function marcarOrigen(c: PoolClient, usuarioId: string | null, origen: OrigenCambio): Promise<void> {
  await c.query("SELECT set_config('app.usuario_id', $1, true), set_config('app.origen', $2, true)", [usuarioId ?? '', origen]);
}
