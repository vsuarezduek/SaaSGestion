// Alta pública de un comercio con prueba gratuita, desde la página principal (D-060).
// Sin dependencias de Next: se prueba con node --test.
import { z } from 'zod';
import { candidatosDeIdentificador } from '../../../packages/dominio/src/index.ts';
import { hashear, validarContrasena } from '../../../packages/seguridad/src/index.ts';
import type { PoolClient } from 'pg';
import { auditar, ErrorDeUsuario, hashIp, normalizarEmail } from './auth.ts';
import { sinTenant } from './db.ts';
import { TERMINOS_VERSION } from './terminos.ts';

/** Límites contra altas automáticas. Por IP y en total, en una ventana de 24 horas. */
export const MAX_ALTAS_POR_IP = 3;
export const MAX_ALTAS_POR_DIA = 50;
const VENTANA_HORAS = 24;

/** Rubros que se ofrecen en el formulario. Es texto libre en la base: sirve para plantillas futuras. */
export const RUBROS = [
  'Dietética y almacén natural',
  'Almacén y despensa',
  'Kiosco',
  'Ferretería',
  'Indumentaria',
  'Librería',
  'Farmacia y perfumería',
  'Distribuidora',
  'Otro',
] as const;

const texto = (max: number, falta: string) => z.string().trim().min(1, falta).max(max, `Máximo ${max} caracteres`);

const Entrada = z.object({
  nombre: texto(80, 'Falta el nombre del comercio'),
  rubro: z.string().trim().max(60).optional().default(''),
  nombreAdmin: texto(80, 'Falta tu nombre'),
  email: z.string().trim().max(200).email('El correo no es válido'),
  contrasena: z.string(),
  acepta: z.literal(true, { errorMap: () => ({ message: 'Tenés que aceptar los términos y condiciones' }) }),
  // La versión que la persona vio en el formulario (D-069). Si cambió mientras tenía la página abierta, vuelve a leer.
  terminos: z.literal(TERMINOS_VERSION, {
    errorMap: () => ({ message: 'Actualizamos los términos y condiciones. Recargá la página, leelos y volvé a aceptar.' }),
  }),
});

export type AltaPrueba = Omit<z.input<typeof Entrada>, 'acepta' | 'terminos'> & { acepta: boolean; terminos: string; ip: string };

/**
 * Desde la v2.0 el alta está abierta en todos los entornos (D-103).
 * PRUEBA_GRATUITA=cerrada la cierra (en cualquier entorno) sin volver a desplegar código, por si hay abuso.
 */
export function pruebaGratuitaAbierta(): boolean {
  return process.env.PRUEBA_GRATUITA !== 'cerrada';
}

/**
 * Configuración con la que arranca un comercio de prueba (D-103), para poder hacer la primera venta sin pasar por Ajustes.
 * Es genérica (no es de ningún comercio) y se cambia, archiva o completa desde Ajustes como cualquier otra.
 * Cada medio lleva las cajas en orden: la primera es la caja por defecto (D-095).
 */
export const CAJAS_INICIALES = [
  { nombre: 'Efectivo', tipo: 'efectivo' },
  { nombre: 'Banco', tipo: 'digital' },
] as const;

export const MEDIOS_INICIALES = [
  { nombre: 'Efectivo', cajas: ['Efectivo'] },
  { nombre: 'Transferencia', cajas: ['Banco'] },
  { nombre: 'Débito', cajas: ['Banco'] },
  { nombre: 'Crédito', cajas: ['Banco'] },
] as const;

/** Carga cajas (abiertas en $ 0) y medios de pago en el comercio fijado en la transacción. Las listas de precios ya se crean solas al primer uso (catalogo.ts). */
async function cargarConfiguracionInicial(c: PoolClient, usuarioId: string): Promise<void> {
  const cajas = new Map<string, string>();
  for (const [i, k] of CAJAS_INICIALES.entries()) {
    const r = await c.query<{ id: string }>(
      'INSERT INTO cajas (tenant_id, nombre, tipo, orden) VALUES (app.tenant_id(), $1, $2, $3) RETURNING id',
      [k.nombre, k.tipo, i + 1],
    );
    const id = r.rows[0]!.id;
    cajas.set(k.nombre, id);
    // Abierta con $ 0 contados: sin diferencia, así que no genera movimientos en el libro de caja.
    await c.query(
      'INSERT INTO caja_turnos (tenant_id, caja_id, abierto_por, apertura_esperada, apertura_contada) VALUES (app.tenant_id(), $1, $2, 0, 0)',
      [id, usuarioId],
    );
  }
  for (const [i, m] of MEDIOS_INICIALES.entries()) {
    const r = await c.query<{ id: string }>(
      'INSERT INTO medios_pago (tenant_id, nombre, orden) VALUES (app.tenant_id(), $1, $2) RETURNING id',
      [m.nombre, i + 1],
    );
    for (const [orden, caja] of m.cajas.entries()) {
      await c.query('INSERT INTO medio_pago_cajas (tenant_id, medio_id, caja_id, orden) VALUES (app.tenant_id(), $1, $2, $3)', [
        r.rows[0]!.id,
        cajas.get(caja)!,
        orden,
      ]);
    }
  }
  await auditar(c, usuarioId, 'crear', 'configuracion_inicial', {
    cajas: CAJAS_INICIALES.map((k) => k.nombre),
    medios: MEDIOS_INICIALES.map((m) => m.nombre),
  });
}

/**
 * Crea el comercio (estado «prueba») con su administrador y devuelve el identificador elegido.
 * El identificador sale del nombre; si ya existe, prueba con sufijo (-2, -3…).
 * Todo en una sola transacción: el comercio, el registro del alta, la aceptación de los términos y la configuración inicial
 * entran juntos o no entra nada.
 */
export async function crearComercioDePrueba(a: AltaPrueba): Promise<{ id: string; slug: string; rubro: string }> {
  const p = Entrada.safeParse(a);
  if (!p.success) throw new ErrorDeUsuario(p.error.issues[0]?.message ?? 'Revisá los datos');
  const d = p.data;
  const errorClave = validarContrasena(d.contrasena);
  if (errorClave) throw new ErrorDeUsuario(errorClave);
  const rubro = (RUBROS as readonly string[]).includes(d.rubro) ? d.rubro : 'general';
  const email = normalizarEmail(d.email);
  const ipHash = hashIp(a.ip);
  const hash = await hashear(d.contrasena);

  return sinTenant(async (c) => {
    const lim = await c.query<{ ip: number; total: number }>(
      'SELECT app.altas_prueba_recientes($1, $2) AS ip, app.altas_prueba_recientes(NULL, $2) AS total',
      [ipHash, VENTANA_HORAS],
    );
    if (lim.rows[0]!.ip >= MAX_ALTAS_POR_IP) {
      throw new ErrorDeUsuario('Ya se crearon varios comercios desde esta conexión. Probá de nuevo mañana o escribinos.');
    }
    if (lim.rows[0]!.total >= MAX_ALTAS_POR_DIA) {
      throw new ErrorDeUsuario('Hoy recibimos muchas altas. Probá de nuevo en unas horas.');
    }

    let creado: { id: string; slug: string } | null = null;
    for (const slug of candidatosDeIdentificador(d.nombre)) {
      await c.query('SAVEPOINT alta');
      try {
        const r = await c.query<{ id: string }>('SELECT app.crear_comercio($1, $2, $3, $4, $5, $6) AS id', [
          slug,
          d.nombre,
          rubro,
          email,
          d.nombreAdmin,
          hash,
        ]);
        await c.query('RELEASE SAVEPOINT alta');
        creado = { id: r.rows[0]!.id, slug };
        break;
      } catch (e) {
        await c.query('ROLLBACK TO SAVEPOINT alta');
        if ((e as { code?: string }).code !== '23505') throw e;
      }
    }
    if (!creado) throw new ErrorDeUsuario('No encontramos un identificador libre para ese nombre. Probá con otro nombre.');

    // El registro del alta queda dentro del comercio nuevo (RLS), con el comercio fijado solo para este insert.
    await c.query("SELECT set_config('app.tenant_id', $1, true)", [creado.id]);
    await c.query('INSERT INTO altas_prueba (tenant_id, ip_hash) VALUES ($1, $2)', [creado.id, ipHash]);
    // Constancia de la aceptación de los términos (D-069): versión, administrador, fecha y hash de la IP.
    const admin = await c.query<{ id: string }>("SELECT id FROM usuarios WHERE tenant_id = $1 AND rol = 'administrador'", [creado.id]);
    const adminId = admin.rows[0]!.id;
    await c.query('INSERT INTO aceptaciones_terminos (tenant_id, usuario_id, version, ip_hash) VALUES ($1, $2, $3, $4)', [
      creado.id,
      adminId,
      d.terminos,
      ipHash,
    ]);
    await cargarConfiguracionInicial(c, adminId);
    await c.query("SELECT set_config('app.tenant_id', '', true)");
    return { ...creado, rubro };
  });
}
