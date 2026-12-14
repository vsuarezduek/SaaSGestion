// Ventas abiertas: borradores que se guardan solos. Todos los usuarios del comercio ven y pueden retomar las de todos
// (si un turno termina sin cerrar, otro la continúa). No mueven caja, stock ni cuenta corriente: eso pasa recién al cerrar la venta.
import { auditar, ErrorDeUsuario, type SesionActiva } from './auth.ts';
import { conTenant } from './db.ts';
import { exigir } from './permisos.ts';
import { esquemaBorrador, primerError, type Borrador } from './validacion.ts';
import { normalizarImporte } from '../../../packages/dominio/src/index.ts';
import { aClienteParaVenta, type ClienteParaVenta } from './ventas.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ConflictoDeVersion extends ErrorDeUsuario {}

export interface FilaAbierta { id: string; clienteId: string; cliente: string; renglones: number; total: string; creadaPor: string | null; modificadaPor: string | null; modificadoEn: Date; creadoEn: Date }

export async function listarAbiertas(s: SesionActiva): Promise<FilaAbierta[]> {
  exigir(s, 'ventas');
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query(
      `SELECT a.id, a.cliente_id, cl.nombre AS cliente, a.renglones, a.total::text, uc.nombre AS creada_por, um.nombre AS modificada_por, a.modificado_en, a.creado_en
         FROM ventas_abiertas a JOIN clientes cl ON cl.id = a.cliente_id
         LEFT JOIN usuarios uc ON uc.id = a.creada_por LEFT JOIN usuarios um ON um.id = a.modificada_por
        WHERE a.estado = 'abierta' AND NOT a.es_pedido ORDER BY a.modificado_en DESC LIMIT 100`);
    return r.rows.map((f) => ({ id: f.id, clienteId: f.cliente_id, cliente: f.cliente, renglones: f.renglones, total: f.total, creadaPor: f.creada_por, modificadaPor: f.modificada_por, modificadoEn: f.modificado_en, creadoEn: f.creado_en }));
  });
}

export interface FilaPedido { id: string; clienteId: string; cliente: string; renglones: number; total: string; entrega: string | null; nota: string; items: string[]; creadoPor: string | null; creadoEn: Date }

const SELECT_PEDIDOS = `SELECT a.id, a.cliente_id, cl.nombre AS cliente, a.renglones, a.total::text, a.entrega::text AS entrega, COALESCE(a.datos->>'nota', '') AS nota,
         (SELECT COALESCE(array_agg((r->>'cantidad') || ' × ' || COALESCE(NULLIF(r->>'descripcion', ''), 'Producto') ORDER BY ord), '{}'::text[])
            FROM jsonb_array_elements(a.datos->'renglones') WITH ORDINALITY AS t(r, ord)) AS items,
         uc.nombre AS creado_por, a.creado_en
    FROM ventas_abiertas a JOIN clientes cl ON cl.id = a.cliente_id LEFT JOIN usuarios uc ON uc.id = a.creada_por
   WHERE a.estado = 'abierta' AND a.es_pedido`;
const aPedido = (f: Record<string, any>): FilaPedido => ({ id: f.id, clienteId: f.cliente_id, cliente: f.cliente, renglones: f.renglones, total: f.total, entrega: f.entrega, nota: f.nota, items: f.items, creadoPor: f.creado_por, creadoEn: f.creado_en }); // eslint-disable-line @typescript-eslint/no-explicit-any

/** Pedidos pendientes de entrega, en el orden de prioridad que se les dio en el Inicio (D-076). Los ven todos los usuarios. */
export async function listarPedidos(s: SesionActiva, clienteId?: string): Promise<FilaPedido[]> {
  exigir(s, 'ventas');
  if (clienteId !== undefined && !UUID.test(clienteId)) return [];
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query(`${SELECT_PEDIDOS}${clienteId ? ' AND a.cliente_id = $1' : ''} ORDER BY a.prioridad NULLS LAST, a.entrega NULLS LAST, a.creado_en LIMIT 200`, clienteId ? [clienteId] : []);
    return r.rows.map(aPedido);
  });
}

/** Ventas abiertas (no pedidos) de un cliente, para mostrarlas en su ficha. */
export async function listarAbiertasDeCliente(s: SesionActiva, clienteId: string): Promise<FilaAbierta[]> {
  return (await listarAbiertas(s)).filter((a) => a.clienteId === clienteId);
}

export interface VentaAbierta { id: string; version: number; datos: Borrador; cliente: ClienteParaVenta }

export async function obtenerAbierta(s: SesionActiva, id: string): Promise<VentaAbierta | null> {
  exigir(s, 'ventas');
  if (!UUID.test(id)) return null;
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query<{ id: string; version: number; datos: unknown }>("SELECT id, version, datos FROM ventas_abiertas WHERE id = $1 AND estado = 'abierta'", [id]);
    const f = r.rows[0];
    if (!f) return null;
    const datos = esquemaBorrador.safeParse(f.datos);
    if (!datos.success) return null;
    const cl = await c.query(
      `SELECT c.id, c.nombre, c.es_consumidor_final, c.permite_revendedor, k.nombre AS categoria, k.lista_id, COALESCE(k.descuento, 0)::text AS descuento, COALESCE(k.cuenta_corriente, false) AS cc,
              COALESCE((SELECT sum(m.importe) FROM cuenta_corriente_movimientos m WHERE m.cliente_id = c.id), 0)::numeric(14,2)::text AS saldo
         FROM clientes c LEFT JOIN categorias_cliente k ON k.tenant_id = c.tenant_id AND k.id = c.categoria_id WHERE c.id = $1`, [datos.data.clienteId]);
    const x = cl.rows[0];
    if (!x) return null;
    return {
      id: f.id, version: f.version, datos: datos.data,
      cliente: aClienteParaVenta(x),
    };
  });
}

/** Crea (id = null) o actualiza una venta abierta. Si otra persona la modificó mientras tanto, avisa en vez de pisarla. */
export async function guardarAbierta(s: SesionActiva, id: string | null, version: number, entrada: unknown): Promise<{ id: string; version: number }> {
  exigir(s, 'ventas');
  const v = esquemaBorrador.safeParse(entrada);
  if (!v.success) throw new ErrorDeUsuario(primerError(v.error));
  const d = v.data;
  if (d.renglones.length === 0) throw new ErrorDeUsuario('Cargá al menos un producto para dejar la venta abierta');
  const total = normalizarImporte(d.total || '0') ?? '0';
  return conTenant(s.tenantId, async (c) => {
    try {
      if (!id) {
        const r = await c.query<{ id: string; version: number }>(
          `INSERT INTO ventas_abiertas (tenant_id, cliente_id, datos, renglones, total, creada_por, modificada_por, es_pedido, entrega, prioridad)
           VALUES (app.tenant_id(), $1, $2::jsonb, $3, $4, $5, $5, $6, $7, CASE WHEN $6 THEN (SELECT COALESCE(max(x.prioridad), 0) + 1 FROM ventas_abiertas x WHERE x.es_pedido AND x.estado = 'abierta') END) RETURNING id, version`, [d.clienteId, JSON.stringify(d), d.renglones.length, total, s.usuarioId, d.pedido, d.pedido && d.entrega ? d.entrega : null]);
        await auditar(c, s.usuarioId, 'abrir', 'venta_abierta', { cliente: d.clienteId, renglones: d.renglones.length }, { entidadId: r.rows[0]!.id });
        return r.rows[0]!;
      }
      if (!UUID.test(id)) throw new ErrorDeUsuario('La venta abierta no existe');
      const r = await c.query<{ id: string; version: number }>(
        `UPDATE ventas_abiertas SET cliente_id = $2, datos = $3::jsonb, renglones = $4, total = $5, modificada_por = $6, modificado_en = now(), version = version + 1, es_pedido = $8, entrega = $9,
                prioridad = CASE WHEN $8 THEN COALESCE(prioridad, (SELECT COALESCE(max(x.prioridad), 0) + 1 FROM ventas_abiertas x WHERE x.es_pedido AND x.estado = 'abierta')) END
          WHERE id = $1 AND estado = 'abierta' AND version = $7 RETURNING id, version`, [id, d.clienteId, JSON.stringify(d), d.renglones.length, total, s.usuarioId, version, d.pedido, d.pedido && d.entrega ? d.entrega : null]);
      if (r.rows[0]) return r.rows[0];
      const e = await c.query<{ estado: string }>('SELECT estado FROM ventas_abiertas WHERE id = $1', [id]);
      if (!e.rows[0]) throw new ErrorDeUsuario('La venta abierta no existe');
      if (e.rows[0].estado !== 'abierta') throw new ErrorDeUsuario('Esta venta ya fue cerrada o descartada por otra persona');
      throw new ConflictoDeVersion('Otra persona modificó esta venta abierta mientras la editabas. Volvé a abrirla para ver los cambios.');
    } catch (e) {
      if ((e as { code?: string }).code === '23503') throw new ErrorDeUsuario('El cliente no existe');
      throw e;
    }
  });
}

/**
 * Sube o baja un pedido en la lista del Inicio (D-076): lo cambia de lugar con el de al lado y renumera la lista 1..n,
 * así el orden queda siempre completo y sin huecos. No toca el pedido (ni su versión): solo el orden.
 */
export async function moverPedido(s: SesionActiva, id: string, direccion: 'arriba' | 'abajo'): Promise<void> {
  exigir(s, 'ventas');
  if (!UUID.test(id) || (direccion !== 'arriba' && direccion !== 'abajo')) throw new ErrorDeUsuario('El pedido no existe');
  await conTenant(s.tenantId, async (c) => {
    const r = await c.query<{ id: string }>(
      "SELECT id FROM ventas_abiertas WHERE estado = 'abierta' AND es_pedido ORDER BY prioridad NULLS LAST, entrega NULLS LAST, creado_en FOR UPDATE");
    const ids = r.rows.map((f) => f.id);
    const i = ids.indexOf(id);
    if (i < 0) throw new ErrorDeUsuario('El pedido no existe o ya se entregó');
    const j = direccion === 'arriba' ? i - 1 : i + 1;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    await c.query(
      `UPDATE ventas_abiertas v SET prioridad = o.n FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, n)
        WHERE v.id = o.id AND v.prioridad IS DISTINCT FROM o.n`, [ids]);
    await auditar(c, s.usuarioId, 'ordenar', 'pedido', { direccion, posicion: j + 1 }, { entidadId: id });
  });
}

/** Descarta una venta abierta (queda registrada como descartada, no se borra). */
export async function descartarAbierta(s: SesionActiva, id: string): Promise<void> {
  exigir(s, 'ventas');
  if (!UUID.test(id)) throw new ErrorDeUsuario('La venta abierta no existe');
  await conTenant(s.tenantId, async (c) => {
    const r = await c.query<{ estado: string }>('SELECT estado FROM ventas_abiertas WHERE id = $1 FOR UPDATE', [id]);
    if (!r.rows[0]) throw new ErrorDeUsuario('La venta abierta no existe');
    if (r.rows[0].estado !== 'abierta') throw new ErrorDeUsuario('Esta venta ya fue cerrada o descartada');
    await c.query("UPDATE ventas_abiertas SET estado = 'descartada', modificada_por = $2, modificado_en = now() WHERE id = $1", [id, s.usuarioId]);
    await auditar(c, s.usuarioId, 'descartar', 'venta_abierta', {}, { entidadId: id });
  });
}
