// Emisión de la factura electrónica de una venta o nota de crédito en ARCA (D-064).
// Se emite solo si el comercio conectó ARCA (D-063) y la verificación dio «conectado» en este ambiente.
// Nunca se factura dos veces: antes de pedir el CAE se guarda el pedido como «pendiente» con su número; si algo se corta,
// el siguiente intento le pregunta a ARCA por ese número antes de pedir otro.
import type { PoolClient } from 'pg';
import { ErrorDeUsuario, type SesionActiva } from './auth.ts';
import { claveArca, ticketDeAcceso } from './arca.ts';
import { ambienteArca, configArca, consultarComprobante, ErrorDeArca, solicitarCae, ultimoAutorizado, type AmbienteArca, type ConfigArca, type PedidoCae, type Ticket } from './arcaWs.ts';
import { fetchArca } from './arcaHttp.ts';
import { conTenant, esUuid } from './db.ts';
import { exigir } from './permisos.ts';
import {
  aCentavos, CODIGO_COMPROBANTE, deCentavos, discriminaIva, fechaArca, importesArca, letraDeComprobante, letraNotaCredito, NOMBRE_CODIGO,
  normalizarCondicionEmpresa, numeroFiscal, receptorDe, urlQrFiscal, type CondicionCliente, type LetraComprobante,
} from '../../../packages/dominio/src/index.ts';

export type EstadoFiscal = 'pendiente' | 'emitido' | 'rechazado';

export interface ComprobanteFiscal {
  estado: EstadoFiscal; ambiente: AmbienteArca; tipo: number; nombre: string; puntoVenta: number; numero: number; numeroTexto: string;
  fecha: string; cae: string | null; caeVence: string | null; detalle: string | null; total: string; neto: string; iva: string;
  alicuotas: { alicuota: string; base: string; iva: string }[]; cuit: string; qr: string | null;
}

export interface Dependencias { env?: NodeJS.ProcessEnv; fetch?: typeof fetch; ahora?: Date }

/** Un pendiente más joven que esto puede estar todavía esperando la respuesta de ARCA en otro pedido. */
const PENDIENTE_EN_CURSO_MS = 90_000;

const fechaLegible = (f: string) => `${f.slice(6, 8)}/${f.slice(4, 6)}/${f.slice(0, 4)}`;
export { fechaLegible };

function aComprobante(f: Record<string, unknown>): ComprobanteFiscal {
  const tipo = Number(f.tipo);
  const emitido = f.estado === 'emitido';
  return {
    estado: f.estado as EstadoFiscal, ambiente: f.ambiente as AmbienteArca, tipo, nombre: NOMBRE_CODIGO[tipo] ?? `Comprobante ${tipo}`,
    puntoVenta: Number(f.punto_venta), numero: Number(f.numero), numeroTexto: numeroFiscal(Number(f.punto_venta), Number(f.numero)),
    fecha: String(f.fecha), cae: (f.cae as string) ?? null, caeVence: (f.cae_vence as string) ?? null, detalle: (f.detalle as string) ?? null,
    total: String(f.total_t), neto: String(f.neto_t), iva: String(f.iva_t), cuit: String(f.cuit),
    alicuotas: ((f.alicuotas as { alicuota: string; base: string; iva: string }[]) ?? []).map((a) => ({ alicuota: a.alicuota, base: a.base, iva: a.iva })),
    qr: emitido ? urlQrFiscal({
      fecha: String(f.fecha), cuit: String(f.cuit), puntoVenta: Number(f.punto_venta), tipo, numero: Number(f.numero), total: aCentavos(String(f.total_t)),
      docTipo: Number(f.doc_tipo), docNro: String(f.doc_nro), cae: String(f.cae),
    }) : null,
  };
}

const COLUMNAS = `id, estado, ambiente, tipo, punto_venta, numero, fecha, cae, cae_vence, detalle, total::text AS total_t, neto::text AS neto_t, iva::text AS iva_t,
                  alicuotas, cuit, doc_tipo, doc_nro, creado_en`;

/** El comprobante fiscal vigente de la venta en este ambiente (emitido o pendiente) o, si no hay, el último rechazo. */
export async function comprobanteFiscal(s: SesionActiva, ventaId: string, env: NodeJS.ProcessEnv = process.env): Promise<ComprobanteFiscal | null> {
  exigir(s, 'ventas');
  if (!esUuid(ventaId)) return null;
  const ambiente = ambienteDe(env);
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query(
      `SELECT ${COLUMNAS} FROM comprobantes_arca WHERE venta_id = $1 AND ambiente = $2
        ORDER BY (estado <> 'rechazado') DESC, creado_en DESC LIMIT 1`, [ventaId, ambiente]);
    return r.rows[0] ? aComprobante(r.rows[0]) : null;
  });
}

export function ambienteDe(env: NodeJS.ProcessEnv): AmbienteArca {
  return ambienteArca(env);
}

/** Si el comercio tiene ARCA conectado en este ambiente (para ofrecer «Emitir» y emitir solo al cerrar). */
export async function arcaConectado(s: SesionActiva, env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  const cfg = configArca(env);
  if (!cfg || !claveArca(env)) return false;
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query("SELECT 1 FROM arca_conexion WHERE estado = 'conectado' AND ambiente = $1", [cfg.ambiente]);
    return (r.rowCount ?? 0) > 0;
  });
}

/** Si este comprobante del gestor se puede emitir en ARCA (facturas A/B/C y notas de crédito). */
export const esFiscal = (comprobante: string) => letraDeComprobante(comprobante) !== null || comprobante === 'nota_credito';

interface Preparado { pedido: Omit<PedidoCae, 'numero'>; asociadoId: string | null; alicuotasGuardadas: { id: number; alicuota: string; base: string; iva: string }[] }

/** Arma el pedido a ARCA con los datos de la venta. Los errores de datos se explican antes de llamar a ARCA. */
async function preparar(c: PoolClient, ventaId: string, cfg: ConfigArca, puntoVenta: number, ahora: Date): Promise<Preparado> {
  const v = await c.query<{ estado: string; comprobante: string; origen: string | null; condicion: CondicionCliente; cuit: string | null; cf: boolean }>(
    `SELECT v.estado, v.comprobante, v.venta_origen_id AS origen, c.condicion_iva AS condicion, c.cuit, c.es_consumidor_final AS cf
       FROM ventas v JOIN clientes c ON c.id = v.cliente_id WHERE v.id = $1`, [ventaId]);
  const venta = v.rows[0];
  if (!venta) throw new ErrorDeUsuario('La venta no existe');
  if (venta.estado !== 'cerrada') throw new ErrorDeUsuario('Solo se emiten en ARCA ventas cerradas (no anuladas)');
  if (!esFiscal(venta.comprobante)) throw new ErrorDeUsuario('Este comprobante no se emite en ARCA: solo facturas y notas de crédito');
  const e = await c.query<{ condicion_iva: string | null }>('SELECT condicion_iva FROM empresa WHERE tenant_id = app.tenant_id()');
  const discrimina = discriminaIva(normalizarCondicionEmpresa(e.rows[0]?.condicion_iva));
  const fecha = fechaArca(ahora);

  let letra: LetraComprobante;
  let asociado: PedidoCae['asociado'] = null;
  let asociadoId: string | null = null;
  let periodo: PedidoCae['periodo'] = null;
  const esNota = venta.comprobante === 'nota_credito';
  if (esNota) {
    if (venta.origen) {
      const o = await c.query<{ comprobante: string }>('SELECT comprobante FROM ventas WHERE id = $1', [venta.origen]);
      const letraOrigen = letraDeComprobante(o.rows[0]?.comprobante ?? '');
      if (!letraOrigen) throw new ErrorDeUsuario('La venta de origen no es una factura: esta nota de crédito no se emite en ARCA');
      const fo = await c.query<{ id: string; tipo: number; punto_venta: number; numero: number; cuit: string; fecha: string }>(
        "SELECT id, tipo, punto_venta, numero, cuit, fecha FROM comprobantes_arca WHERE venta_id = $1 AND ambiente = $2 AND estado = 'emitido'", [venta.origen, cfg.ambiente]);
      const fiscal = fo.rows[0];
      if (!fiscal) throw new ErrorDeUsuario('Primero emití en ARCA la factura de la venta de origen');
      letra = letraOrigen;
      asociadoId = fiscal.id;
      asociado = { tipo: fiscal.tipo, puntoVenta: fiscal.punto_venta, numero: fiscal.numero, cuit: fiscal.cuit, fecha: fiscal.fecha };
    } else {
      letra = letraNotaCredito(null, discrimina, venta);
      periodo = { desde: `${fecha.slice(0, 6)}01`, hasta: fecha }; // ARCA pide período o comprobante asociado
    }
  } else {
    letra = letraDeComprobante(venta.comprobante)!;
  }
  if ((letra === 'C') === discrimina) {
    throw new ErrorDeUsuario(letra === 'C' ? 'El comercio discrimina IVA: no emite factura C (revisá Ajustes → Empresa)' : 'El comercio no discrimina IVA: emite factura C (revisá Ajustes → Empresa)');
  }
  const rg = await c.query<{ total: string; iva: string }>('SELECT total::text, iva::text FROM venta_renglones WHERE venta_id = $1 ORDER BY orden', [ventaId]);
  let imp, receptor;
  try {
    imp = importesArca(letra, rg.rows.map((r) => ({ total: aCentavos(r.total), iva: Number(r.iva) })));
    receptor = receptorDe(letra, { condicion: venta.condicion, cuit: venta.cuit, esConsumidorFinal: venta.cf }, imp.total);
  } catch (err) {
    throw new ErrorDeUsuario((err as Error).message);
  }
  if (imp.total <= 0) throw new ErrorDeUsuario('Un comprobante en cero no se emite en ARCA');
  const alicuotas = imp.alicuotas.map((a) => ({ id: a.id, alicuota: a.alicuota, base: deCentavos(a.base), iva: deCentavos(a.iva) }));
  return {
    asociadoId, alicuotasGuardadas: alicuotas,
    pedido: {
      puntoVenta, tipo: CODIGO_COMPROBANTE[esNota ? 'nota_credito' : 'factura'][letra], fecha,
      docTipo: receptor.docTipo, docNro: receptor.docNro, condicionReceptor: receptor.condicion,
      total: deCentavos(imp.total), neto: deCentavos(imp.neto), iva: deCentavos(imp.iva),
      alicuotas: alicuotas.map(({ id, base, iva }) => ({ id, base, iva })), asociado, periodo,
    },
  };
}

/** Resuelve los pedidos que quedaron pendientes (corte de red, caída): ARCA dice si llegó a autorizarlos. */
async function resolverPendientes(s: SesionActiva, cfg: ConfigArca, ticket: Ticket, f: typeof fetch, ahora: Date): Promise<void> {
  const p = await conTenant(s.tenantId, (c) => c.query<{ id: string; cuit: string; punto_venta: number; tipo: number; numero: number; total: string; doc_nro: string; creado_en: Date }>(
    "SELECT id, cuit, punto_venta, tipo, numero, total::text, doc_nro, creado_en FROM comprobantes_arca WHERE estado = 'pendiente' AND ambiente = $1 ORDER BY creado_en", [cfg.ambiente]));
  for (const x of p.rows) {
    if (ahora.getTime() - x.creado_en.getTime() < PENDIENTE_EN_CURSO_MS) {
      throw new ErrorDeUsuario('Hay otro comprobante emitiéndose en ARCA en este momento. Probá de nuevo en un minuto.');
    }
    const cuitConsulta = cfg.ambiente === 'homologacion' ? cfg.cuit : x.cuit;
    const enArca = await consultarComprobante(cfg, ticket, cuitConsulta, x.punto_venta, x.tipo, x.numero, f);
    await conTenant(s.tenantId, async (c) => {
      if (enArca && aCentavos(Number(enArca.total).toFixed(2)) === aCentavos(x.total)) {
        await c.query("UPDATE comprobantes_arca SET estado = 'emitido', cae = $2, cae_vence = $3, detalle = $4, resuelto_en = now() WHERE id = $1",
          [x.id, enArca.cae, enArca.vence, 'Autorizado por ARCA (confirmado después de un corte de comunicación)']);
      } else if (enArca) {
        // El número lo usó otro sistema con otro importe: el pedido nuestro no se autorizó.
        await c.query("UPDATE comprobantes_arca SET estado = 'rechazado', detalle = $2, resuelto_en = now() WHERE id = $1",
          [x.id, `El número ${numeroFiscal(x.punto_venta, x.numero)} ya está usado en ARCA por otro comprobante. ¿El punto de venta lo usa otro sistema?`]);
      } else {
        await c.query("UPDATE comprobantes_arca SET estado = 'rechazado', detalle = $2, resuelto_en = now() WHERE id = $1",
          [x.id, 'El pedido no llegó a ARCA (corte de comunicación). Se puede volver a emitir.']);
      }
    });
  }
}

/**
 * Emite en ARCA la venta o nota de crédito y devuelve su comprobante fiscal. Si ya estaba emitida, devuelve ese.
 * Un rechazo de ARCA queda guardado con su motivo y se puede reintentar después de corregir los datos.
 */
export async function emitirEnArca(s: SesionActiva, ventaId: string, d: Dependencias = {}): Promise<ComprobanteFiscal> {
  exigir(s, 'ventas');
  if (!esUuid(ventaId)) throw new ErrorDeUsuario('La venta no existe');
  const env = d.env ?? process.env;
  const f = d.fetch ?? fetchArca;
  const cfg = configArca(env);
  const clave = claveArca(env);
  if (!cfg || !clave) throw new ErrorDeUsuario('La facturación con ARCA no está habilitada en esta instalación');

  // El bloqueo de la conexión del comercio ordena las emisiones: una a la vez por comercio, así la numeración no se pisa.
  return conTenant(s.tenantId, async (bloqueo) => {
    await bloqueo.query("SET LOCAL lock_timeout = '40s'");
    const cx = await bloqueo.query<{ cuit: string; punto_venta: number; estado: string; ambiente: string | null }>(
      'SELECT cuit, punto_venta, estado, ambiente FROM arca_conexion WHERE tenant_id = app.tenant_id() FOR UPDATE');
    const conexion = cx.rows[0];
    if (!conexion || conexion.estado !== 'conectado' || conexion.ambiente !== cfg.ambiente) {
      throw new ErrorDeUsuario('Conectá y verificá ARCA en Ajustes → ARCA antes de emitir');
    }
    const ahora = d.ahora ?? new Date();
    const yaEmitido = async () => {
      const r = await conTenant(s.tenantId, (c) => c.query(`SELECT ${COLUMNAS} FROM comprobantes_arca WHERE venta_id = $1 AND ambiente = $2 AND estado = 'emitido'`, [ventaId, cfg.ambiente]));
      return r.rows[0] ? aComprobante(r.rows[0]) : null;
    };
    const previo = await yaEmitido();
    if (previo) return previo;

    const preparado = await conTenant(s.tenantId, (c) => preparar(c, ventaId, cfg, conexion.punto_venta, ahora));
    const cuitConsulta = cfg.ambiente === 'homologacion' ? cfg.cuit : conexion.cuit;
    let ticket: Ticket;
    try {
      ticket = await ticketDeAcceso(cfg, clave, f, ahora);
      await resolverPendientes(s, cfg, ticket, f, ahora);
    } catch (e) {
      if (e instanceof ErrorDeArca) throw new ErrorDeUsuario(e.message);
      throw e;
    }
    const despuesDeResolver = await yaEmitido();
    if (despuesDeResolver) return despuesDeResolver;

    let numero: number;
    try {
      numero = (await ultimoAutorizado(cfg, ticket, cuitConsulta, conexion.punto_venta, preparado.pedido.tipo, f)) + 1;
    } catch (e) {
      if (e instanceof ErrorDeArca) throw new ErrorDeUsuario(e.message);
      throw e;
    }
    const p = preparado.pedido;
    // Se guarda el pedido ANTES de llamar a ARCA (transacción propia, confirmada).
    const pendienteId = await conTenant(s.tenantId, async (c) => {
      const r = await c.query<{ id: string }>(
        `INSERT INTO comprobantes_arca (tenant_id, venta_id, ambiente, cuit, punto_venta, tipo, numero, fecha, doc_tipo, doc_nro, condicion_receptor,
                                        total, neto, iva, alicuotas, asociado_id, usuario_id)
         VALUES (app.tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
        [ventaId, cfg.ambiente, cuitConsulta, p.puntoVenta, p.tipo, numero, p.fecha, p.docTipo, p.docNro, p.condicionReceptor,
          p.total, p.neto, p.iva, JSON.stringify(preparado.alicuotasGuardadas), preparado.asociadoId, s.usuarioId]);
      return r.rows[0]!.id;
    });

    let respuesta;
    try {
      respuesta = await solicitarCae(cfg, ticket, cuitConsulta, { ...p, numero }, f);
    } catch (e) {
      if (e instanceof ErrorDeArca) {
        // Queda pendiente: el próximo intento le pregunta a ARCA si lo autorizó.
        throw new ErrorDeUsuario(`${e.message} El comprobante quedó pendiente: al reintentar se verifica en ARCA antes de pedirlo de nuevo.`);
      }
      throw e;
    }
    await conTenant(s.tenantId, async (c) => {
      if (respuesta.resultado === 'A') {
        await c.query("UPDATE comprobantes_arca SET estado = 'emitido', cae = $2, cae_vence = $3, detalle = $4, resuelto_en = now() WHERE id = $1",
          [pendienteId, respuesta.cae, respuesta.vence, respuesta.observaciones.join(' · ').slice(0, 2000) || null]);
      } else {
        await c.query("UPDATE comprobantes_arca SET estado = 'rechazado', detalle = $2, resuelto_en = now() WHERE id = $1",
          [pendienteId, respuesta.observaciones.join(' · ').slice(0, 2000)]);
      }
      await c.query(
        `INSERT INTO auditoria (tenant_id, usuario_id, accion, entidad, entidad_id, despues)
         VALUES (app.tenant_id(), $1, $2, 'comprobante_arca', $3, $4::jsonb)`,
        [s.usuarioId, respuesta.resultado === 'A' ? 'emitir' : 'rechazo_arca', ventaId,
          JSON.stringify({ tipo: p.tipo, numero: numeroFiscal(p.puntoVenta, numero), total: p.total, cae: respuesta.cae, ambiente: cfg.ambiente })]);
    });
    const r = await conTenant(s.tenantId, (c) => c.query(`SELECT ${COLUMNAS} FROM comprobantes_arca WHERE id = $1`, [pendienteId]));
    return aComprobante(r.rows[0]);
  });
}

/** Al cerrar una venta o nota de crédito: si el comercio tiene ARCA conectado y el comprobante es fiscal, se emite. Nunca frena la venta. */
export async function emitirSiCorresponde(s: SesionActiva, ventaId: string, d: Dependencias = {}): Promise<{ emitido: ComprobanteFiscal | null; error: string | null }> {
  try {
    if (!(await arcaConectado(s, d.env))) return { emitido: null, error: null };
    const v = await conTenant(s.tenantId, (c) => c.query<{ comprobante: string }>('SELECT comprobante FROM ventas WHERE id = $1', [ventaId]));
    if (!v.rows[0] || !esFiscal(v.rows[0].comprobante)) return { emitido: null, error: null };
    const r = await emitirEnArca(s, ventaId, d);
    return { emitido: r, error: r.estado === 'rechazado' ? (r.detalle ?? 'ARCA rechazó el comprobante') : null };
  } catch (e) {
    return { emitido: null, error: e instanceof Error ? e.message : 'No se pudo emitir en ARCA' };
  }
}

/** Para anular o editar: una venta con comprobante fiscal emitido o en curso no se toca; se corrige con nota de crédito. */
/**
 * Por qué no se puede anular ni editar la venta, o null. Bloquea un comprobante de producción o uno del ambiente
 * actual; uno de prueba (homologación) que quedó de otro ambiente no tiene validez fiscal y no traba la venta (D-068).
 */
export async function bloqueoFiscal(c: PoolClient, ventaId: string, env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  const r = await c.query<{ estado: string; tipo: number; punto_venta: number; numero: number }>(
    `SELECT estado, tipo, punto_venta, numero FROM comprobantes_arca
      WHERE venta_id = $1 AND estado <> 'rechazado' AND (ambiente = 'produccion' OR ambiente = $2) LIMIT 1`, [ventaId, ambienteDe(env)]);
  const x = r.rows[0];
  if (!x) return null;
  const nombre = `${NOMBRE_CODIGO[x.tipo] ?? 'El comprobante'} ${numeroFiscal(x.punto_venta, x.numero)}`;
  return x.estado === 'emitido'
    ? `${nombre} ya tiene CAE de ARCA: no se puede anular ni modificar. Para corregirla hacé una nota de crédito.`
    : `${nombre} se está emitiendo en ARCA: esperá a que termine.`;
}
