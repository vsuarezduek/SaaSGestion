// Conexión del comercio con ARCA para facturar desde el gestor (D-063).
// El comercio delega en ARCA el servicio «Facturación electrónica» al CUIT de SaaS Gestión y crea un punto de venta
// para web services. Acá se guarda su CUIT y su punto de venta, y se verifica contra ARCA que la delegación y el punto
// de venta funcionen. Todavía no se emiten comprobantes: eso es lo siguiente de la etapa 3, probado en homologación.
import { z } from 'zod';
import { auditar, ErrorDeUsuario, type SesionActiva } from './auth.ts';
import { cifrar, descifrar } from './correoCifrado.ts';
import { ambienteArca, configArca, ErrorDeArca, pedirTicket, puntosDeVenta, TIPOS_COMPROBANTE, ultimoAutorizado, type AmbienteArca, type ConfigArca, type Ticket } from './arcaWs.ts';
import { fetchArca } from './arcaHttp.ts';
import { conTenant, sinTenant } from './db.ts';
import { exigir } from './permisos.ts';
import { primerError } from './validacion.ts';
import { cuitValido, discriminaIva, normalizarCondicionEmpresa } from '../../../packages/dominio/src/index.ts';

export type EstadoConexion = 'pendiente' | 'conectado' | 'error';

export interface ConexionArca {
  cuit: string; puntoVenta: number; estado: EstadoConexion; ambiente: AmbienteArca | null; detalle: string | null;
  /** Último número autorizado por comprobante (Factura A, B, C y sus notas de crédito), de la última verificación. */
  ultimos: Record<string, number> | null; verificadoEn: Date | null;
}

export interface EstadoArca {
  /** Si esta instalación tiene cargado el certificado de SaaS Gestión (si no, no se puede verificar). */
  disponible: boolean;
  /** CUIT al que el comercio delega el servicio: el de SaaS Gestión. */
  cuitPlataforma: string | null;
  ambiente: AmbienteArca;
  conexion: ConexionArca | null;
  /** CUIT cargado en Empresa, para proponerlo. */
  cuitEmpresa: string | null;
}

const NOMBRES_TIPO: Record<keyof typeof TIPOS_COMPROBANTE, string> = {
  factura_a: 'Factura A', nota_credito_a: 'Nota de crédito A', factura_b: 'Factura B', nota_credito_b: 'Nota de crédito B', factura_c: 'Factura C', nota_credito_c: 'Nota de crédito C',
};
export const nombreTipo = (t: string): string => NOMBRES_TIPO[t as keyof typeof TIPOS_COMPROBANTE] ?? t;

/** Clave para cifrar el ticket de acceso guardado en la base (32 bytes en base64). */
export function claveArca(env: NodeJS.ProcessEnv = process.env): Buffer | null {
  const k = env.ARCA_CIFRADO ? Buffer.from(env.ARCA_CIFRADO, 'base64') : null;
  return k && k.length === 32 ? k : null;
}

export async function obtenerArca(s: SesionActiva, env: NodeJS.ProcessEnv = process.env): Promise<EstadoArca> {
  exigir(s, 'ajustes');
  const cfg = configArca(env);
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query('SELECT cuit, punto_venta, estado, ambiente, detalle, ultimos, verificado_en FROM arca_conexion WHERE tenant_id = app.tenant_id()');
    const e = await c.query<{ cuit: string | null }>('SELECT cuit FROM empresa WHERE tenant_id = app.tenant_id()');
    const f = r.rows[0];
    return {
      disponible: Boolean(cfg && claveArca(env)),
      cuitPlataforma: cfg?.cuit ?? null,
      ambiente: ambienteArca(env),
      cuitEmpresa: e.rows[0]?.cuit ?? null,
      conexion: f ? {
        cuit: f.cuit, puntoVenta: f.punto_venta, estado: f.estado, ambiente: f.ambiente, detalle: f.detalle, ultimos: f.ultimos, verificadoEn: f.verificado_en,
      } : null,
    };
  });
}

const esquema = z.object({
  cuit: z.string().trim().transform((t) => t.replace(/[-\s.]/g, '')).refine((t) => /^\d{11}$/.test(t), 'El CUIT debe tener 11 números').refine(cuitValido, 'El CUIT no es válido: revisá el último número'),
  puntoVenta: z.coerce.number({ invalid_type_error: 'Indicá el número de punto de venta' }).int('El punto de venta es un número entero').min(1, 'El punto de venta va de 1 a 99998').max(99998, 'El punto de venta va de 1 a 99998'),
});

/** Guarda CUIT y punto de venta. Cambiar cualquiera de los dos deja la conexión pendiente de verificar. */
export async function guardarArca(s: SesionActiva, entrada: unknown): Promise<void> {
  exigir(s, 'ajustes');
  const v = esquema.safeParse(entrada);
  if (!v.success) throw new ErrorDeUsuario(primerError(v.error));
  const { cuit, puntoVenta } = v.data;
  await conTenant(s.tenantId, async (c) => {
    await c.query(
      `INSERT INTO arca_conexion (tenant_id, cuit, punto_venta, actualizado_por) VALUES (app.tenant_id(), $1, $2, $3)
       ON CONFLICT (tenant_id) DO UPDATE SET cuit = $1, punto_venta = $2, actualizado_por = $3, actualizado_en = now(),
         estado = CASE WHEN arca_conexion.cuit = $1 AND arca_conexion.punto_venta = $2 THEN arca_conexion.estado ELSE 'pendiente' END,
         detalle = CASE WHEN arca_conexion.cuit = $1 AND arca_conexion.punto_venta = $2 THEN arca_conexion.detalle ELSE NULL END,
         ultimos = CASE WHEN arca_conexion.cuit = $1 AND arca_conexion.punto_venta = $2 THEN arca_conexion.ultimos ELSE NULL END,
         verificado_en = CASE WHEN arca_conexion.cuit = $1 AND arca_conexion.punto_venta = $2 THEN arca_conexion.verificado_en ELSE NULL END`,
      [cuit, puntoVenta, s.usuarioId]);
    await auditar(c, s.usuarioId, 'modificar', 'arca_conexion', { cuit, puntoVenta });
  });
}

/** Ticket de acceso de la plataforma: el guardado si sigue vigente; si no, uno nuevo que se guarda cifrado para todos. */
export async function ticketDeAcceso(cfg: ConfigArca, clave: Buffer, f: typeof fetch = fetchArca, ahora: Date = new Date()): Promise<Ticket> {
  const aad = `arca:${cfg.ambiente}:wsfe:${cfg.cuit}`;
  const leer = () => sinTenant(async (c) => {
    const r = await c.query<{ cifrado: string; vence_en: Date }>('SELECT cifrado, vence_en FROM app.arca_ticket_leer($1, $2)', [cfg.ambiente, 'wsfe']);
    const fila = r.rows[0];
    if (!fila) return null;
    try {
      const t = JSON.parse(descifrar(fila.cifrado, aad, clave)) as { token: string; sign: string };
      return { token: t.token, sign: t.sign, vence: fila.vence_en };
    } catch {
      return null; // cambió la clave o el CUIT de la plataforma: se pide uno nuevo
    }
  });
  const guardado = await leer();
  if (guardado) return guardado;
  try {
    const t = await pedirTicket(cfg, 'wsfe', f, ahora);
    await sinTenant((c) => c.query('SELECT app.arca_ticket_guardar($1, $2, $3, $4)', [cfg.ambiente, 'wsfe', cifrar(JSON.stringify({ token: t.token, sign: t.sign }), aad, clave), t.vence]));
    return t;
  } catch (e) {
    // Otro pedido al mismo tiempo pudo haberlo conseguido y guardado.
    if (e instanceof ErrorDeArca && e.codigo === 'ta_vigente') {
      const otro = await leer();
      if (otro) return otro;
    }
    throw e;
  }
}

export interface ResultadoVerificacion { ok: boolean; mensaje: string }

/**
 * Comprueba contra ARCA que SaaS Gestión puede facturar a nombre del comercio en su punto de venta:
 * que la delegación existe, que el punto de venta está dado de alta para web services y cuál es el último número
 * de cada comprobante que el comercio emite. Guarda el resultado (conectado o error) y lo audita.
 * En homologación ARCA no ve las delegaciones ni los puntos de venta reales: se consulta con el CUIT de SaaS Gestión
 * para probar que el certificado y la comunicación andan.
 */
export async function verificarArca(s: SesionActiva, opciones: { env?: NodeJS.ProcessEnv; fetch?: typeof fetch; ahora?: Date } = {}): Promise<ResultadoVerificacion> {
  exigir(s, 'ajustes');
  const env = opciones.env ?? process.env;
  const f = opciones.fetch ?? fetchArca;
  const cfg = configArca(env);
  const clave = claveArca(env);
  if (!cfg || !clave) throw new ErrorDeUsuario('La facturación con ARCA todavía no está habilitada en esta instalación (falta el certificado de SaaS Gestión, ver docs/ARCA.md).');
  const datos = await conTenant(s.tenantId, async (c) => {
    const r = await c.query<{ cuit: string; punto_venta: number }>('SELECT cuit, punto_venta FROM arca_conexion WHERE tenant_id = app.tenant_id()');
    const e = await c.query<{ condicion_iva: string | null }>('SELECT condicion_iva FROM empresa WHERE tenant_id = app.tenant_id()');
    return { conexion: r.rows[0], condicion: normalizarCondicionEmpresa(e.rows[0]?.condicion_iva) };
  });
  if (!datos.conexion) throw new ErrorDeUsuario('Primero cargá el CUIT y el punto de venta');
  const { punto_venta: pv } = datos.conexion;
  const homologacion = cfg.ambiente === 'homologacion';
  const cuitConsulta = homologacion ? cfg.cuit : datos.conexion.cuit;
  const tipos = discriminaIva(datos.condicion)
    ? (['factura_a', 'factura_b', 'nota_credito_a', 'nota_credito_b'] as const)
    : (['factura_c', 'nota_credito_c'] as const);

  let resultado: { estado: EstadoConexion; detalle: string; ultimos: Record<string, number> | null };
  try {
    const ticket = await ticketDeAcceso(cfg, clave, f, opciones.ahora);
    const pvs = await puntosDeVenta(cfg, ticket, cuitConsulta, f);
    const elegido = pvs.find((p) => p.numero === pv);
    if (!homologacion && !elegido) {
      const otros = pvs.filter((p) => !p.baja && !p.bloqueado).map((p) => p.numero);
      throw new ErrorDeArca(`El punto de venta ${pv} no está dado de alta para web services en ARCA (paso 2).`
        + (otros.length ? ` Los que tenés habilitados son: ${otros.join(', ')}.` : ''), 'sin_punto_venta');
    }
    if (elegido?.baja) throw new ErrorDeArca(`El punto de venta ${pv} está dado de baja en ARCA desde el ${elegido.baja}.`, 'punto_venta_baja');
    if (elegido?.bloqueado) throw new ErrorDeArca(`El punto de venta ${pv} está bloqueado en ARCA.`, 'punto_venta_bloqueado');
    const ultimos: Record<string, number> = {};
    for (const t of tipos) ultimos[t] = await ultimoAutorizado(cfg, ticket, cuitConsulta, pv, TIPOS_COMPROBANTE[t], f);
    resultado = {
      estado: 'conectado', ultimos,
      detalle: homologacion
        ? 'Comunicación con ARCA de prueba (homologación) correcta. La delegación y el punto de venta reales se verifican en producción.'
        : `Conectado: SaaS Gestión puede facturar a nombre del CUIT ${datos.conexion.cuit} en el punto de venta ${pv}.`,
    };
  } catch (e) {
    if (!(e instanceof ErrorDeArca)) throw e;
    resultado = { estado: 'error', detalle: e.message.slice(0, 1000), ultimos: null };
  }
  await conTenant(s.tenantId, async (c) => {
    await c.query(
      `UPDATE arca_conexion SET estado = $1, detalle = $2, ultimos = $3, ambiente = $4, verificado_en = now()
        WHERE tenant_id = app.tenant_id() AND cuit = $5 AND punto_venta = $6`,
      [resultado.estado, resultado.detalle, resultado.ultimos ? JSON.stringify(resultado.ultimos) : null, cfg.ambiente, datos.conexion!.cuit, pv]);
    await auditar(c, s.usuarioId, 'verificar', 'arca_conexion', { estado: resultado.estado, ambiente: cfg.ambiente, puntoVenta: pv });
  });
  return { ok: resultado.estado === 'conectado', mensaje: resultado.detalle };
}
