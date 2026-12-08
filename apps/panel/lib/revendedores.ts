// Revendedores (D-047): un proveedor marcado como revendedor vende por nosotros y cobra un % de comisión sobre lo vendido.
// La comisión es lo que le debemos: se acredita en su cuenta corriente como movimiento 'comision_revendedor', atado a la venta.
// El libro es de solo agregar: cuando cambia lo que corresponde (se cobra una parte, una nota de crédito, se anula un recibo),
// sincronizarComision agrega la diferencia. Se le paga con una orden de pago, como a cualquier proveedor.
import type { PoolClient } from 'pg';
import { auditar, ErrorDeUsuario, type SesionActiva } from './auth.ts';
import { conTenant } from './db.ts';
import { exigir } from './permisos.ts';
import { esquemaConfigRevendedores, primerError, type ConfigRevendedores } from './validacion.ts';
import { aCentavos, comisionRevendedor, deCentavos } from '../../../packages/dominio/src/index.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const CONFIG_REVENDEDORES_POR_DEFECTO: ConfigRevendedores = { base: 'sin_iva', acredita: 'cobro' };

/** La configuración del comercio (o la de por defecto si todavía no cargó la empresa). */
export async function configEn(c: PoolClient): Promise<ConfigRevendedores> {
  const r = await c.query<{ revendedor_base: 'sin_iva' | 'con_iva'; revendedor_acredita: 'cobro' | 'venta' }>('SELECT revendedor_base, revendedor_acredita FROM empresa');
  const f = r.rows[0];
  return f ? { base: f.revendedor_base, acredita: f.revendedor_acredita } : { ...CONFIG_REVENDEDORES_POR_DEFECTO };
}

export async function obtenerConfigRevendedores(s: SesionActiva): Promise<ConfigRevendedores> {
  exigir(s, 'ajustes');
  return conTenant(s.tenantId, (c) => configEn(c));
}

/** Cambia la configuración. Vale para las ventas que se carguen desde ahora: cada venta guarda las reglas con que se vendió. */
export async function guardarConfigRevendedores(s: SesionActiva, entrada: unknown): Promise<void> {
  exigir(s, 'ajustes');
  const v = esquemaConfigRevendedores.safeParse(entrada);
  if (!v.success) throw new ErrorDeUsuario(primerError(v.error));
  const d = v.data;
  await conTenant(s.tenantId, async (c) => {
    const antes = await configEn(c);
    await c.query(
      `INSERT INTO empresa (tenant_id, revendedor_base, revendedor_acredita) VALUES (app.tenant_id(), $1, $2)
       ON CONFLICT (tenant_id) DO UPDATE SET revendedor_base = $1, revendedor_acredita = $2, actualizado_en = now()`, [d.base, d.acredita]);
    await auditar(c, s.usuarioId, 'modificar', 'config_revendedores', d, { antes });
  });
}

export interface RevendedorParaVenta { id: string; nombre: string; pct: string }

/** Revendedores activos, para elegir en la venta (con el % de su ficha como propuesta), y las reglas vigentes para estimar la comisión. */
export async function revendedoresParaVenta(s: SesionActiva): Promise<{ lista: RevendedorParaVenta[]; config: ConfigRevendedores }> {
  exigir(s, 'ventas');
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query<RevendedorParaVenta>(
      'SELECT id, nombre, comision_revendedor_pct::text AS pct FROM proveedores WHERE es_revendedor AND activo ORDER BY lower(nombre), id');
    return { lista: r.rows, config: await configEn(c) };
  });
}

/** Valida el revendedor elegido en una venta y devuelve lo que la venta guarda (el % y las reglas vigentes). */
export async function revendedorDeVenta(c: PoolClient, r: { id: string; pct: number } | null): Promise<{ id: string; pct: string; base: string; acredita: string } | null> {
  if (!r) return null;
  const p = await c.query<{ es_revendedor: boolean; activo: boolean }>('SELECT es_revendedor, activo FROM proveedores WHERE id = $1', [r.id]);
  if (!p.rows[0] || !p.rows[0].activo) throw new ErrorDeUsuario('El revendedor no existe o está archivado');
  if (!p.rows[0].es_revendedor) throw new ErrorDeUsuario('Ese proveedor no está marcado como revendedor');
  const cfg = await configEn(c);
  return { id: r.id, pct: r.pct.toFixed(2), base: cfg.base, acredita: cfg.acredita };
}

/** Lo que le corresponde hoy al revendedor por una venta, según sus reglas, lo devuelto y lo cobrado. */
async function comisionQueCorresponde(c: PoolClient, ventaId: string) {
  const v = await c.query<{ numero: number; estado: string; total: string; iva: string; cc: boolean; rid: string | null; pct: string | null; base: 'sin_iva' | 'con_iva' | null; acredita: 'cobro' | 'venta' | null }>(
    `SELECT numero, estado, total::text, iva_incluido::text AS iva, en_cuenta_corriente AS cc, revendedor_id AS rid, revendedor_pct::text AS pct,
            revendedor_base AS base, revendedor_acredita AS acredita FROM ventas WHERE id = $1`, [ventaId]);
  const f = v.rows[0];
  if (!f || !f.rid || f.pct === null || !f.base || !f.acredita) return null;
  const nc = await c.query<{ total: string; iva: string }>(
    `SELECT COALESCE(sum(total), 0)::text AS total, COALESCE(sum(iva_incluido), 0)::text AS iva FROM ventas WHERE venta_origen_id = $1 AND estado = 'cerrada'`, [ventaId]);
  const cob = await c.query<{ n: string }>(`SELECT COALESCE(sum(importe), 0)::text AS n FROM recibos WHERE venta_id = $1 AND estado = 'cerrado'`, [ventaId]);
  const objetivo = f.estado !== 'cerrada' ? 0 : comisionRevendedor({
    total: aCentavos(f.total), iva: aCentavos(f.iva), devuelto: aCentavos(nc.rows[0]!.total), ivaDevuelto: aCentavos(nc.rows[0]!.iva),
    pct: Number(f.pct), base: f.base, acredita: f.acredita, enCuentaCorriente: f.cc, cobrado: aCentavos(cob.rows[0]!.n),
  });
  return { numero: f.numero, revendedorId: f.rid, pct: f.pct, objetivo };
}

/** Deja acreditada en la cuenta corriente del revendedor exactamente la comisión que corresponde a la venta: agrega la diferencia
 *  (positiva o negativa) como un movimiento nuevo. No hace nada si la venta no tiene revendedor o si no cambió nada. */
export async function sincronizarComision(c: PoolClient, s: SesionActiva, ventaId: string, motivo: string): Promise<void> {
  // Se bloquea la venta: dos recibos a la vez no pueden acreditar dos veces la misma diferencia.
  await c.query('SELECT 1 FROM ventas WHERE id = $1 FOR UPDATE', [ventaId]);
  const q = await comisionQueCorresponde(c, ventaId);
  if (!q) return;
  const act = await c.query<{ n: string }>(
    'SELECT COALESCE(sum(importe), 0)::text AS n FROM cuenta_corriente_movimientos WHERE venta_id = $1 AND proveedor_id = $2', [ventaId, q.revendedorId]);
  const delta = q.objetivo - aCentavos(act.rows[0]!.n);
  if (delta === 0) return;
  await c.query(
    `INSERT INTO cuenta_corriente_movimientos (tenant_id, proveedor_id, tipo, importe, concepto, usuario_id, venta_id)
     VALUES (app.tenant_id(), $1, 'comision_revendedor', $2, $3, $4, $5)`,
    [q.revendedorId, deCentavos(delta), `Comisión ${Number(q.pct)}% venta N° ${q.numero}${motivo ? ' · ' + motivo : ''}`, s.usuarioId, ventaId]);
}

// ───────── Ficha del revendedor ─────────
export interface VentaDeRevendedor {
  id: string; numero: number; fecha: Date; cliente: string; total: string; devuelto: string; baseImponible: string; pct: string;
  base: string; acredita: string; generada: string; acreditada: string; pendiente: string;
}
export interface ResumenRevendedor {
  esRevendedor: boolean; pct: string; vendidoSinIva: string; vendido: string; generada: string; acreditada: string; pendiente: string; pagado: string; saldo: string;
  ventas: VentaDeRevendedor[];
}

/** Resumen de lo que vendió un revendedor y lo que se le debe, con el detalle por venta (las ventas anuladas no cuentan). */
export async function resumenRevendedor(s: SesionActiva, proveedorId: string, f: { desde?: string | null; hasta?: string | null } = {}): Promise<ResumenRevendedor | null> {
  exigir(s, 'proveedores');
  if (!UUID.test(proveedorId)) return null;
  return conTenant(s.tenantId, async (c) => {
    const p = await c.query<{ es_revendedor: boolean; pct: string; saldo: string; pagado: string }>(
      `SELECT p.es_revendedor, p.comision_revendedor_pct::text AS pct,
              COALESCE((SELECT sum(m.importe) FROM cuenta_corriente_movimientos m WHERE m.proveedor_id = p.id), 0)::text AS saldo,
              COALESCE((SELECT -sum(m.importe) FROM cuenta_corriente_movimientos m WHERE m.proveedor_id = p.id AND (m.orden_pago_id IS NOT NULL)), 0)::text AS pagado
         FROM proveedores p WHERE p.id = $1`, [proveedorId]);
    const pr = p.rows[0];
    if (!pr) return null;
    const params: unknown[] = [proveedorId];
    const cond: string[] = [];
    if (f.desde) { params.push(f.desde); cond.push(`v.fecha >= ($${params.length}::date)::timestamp AT TIME ZONE 'America/Argentina/Buenos_Aires'`); }
    if (f.hasta) { params.push(f.hasta); cond.push(`v.fecha < ($${params.length}::date + 1)::timestamp AT TIME ZONE 'America/Argentina/Buenos_Aires'`); }
    const r = await c.query(
      `SELECT v.id, v.numero, v.fecha, cl.nombre AS cliente, v.total::text, v.iva_incluido::text AS iva, v.en_cuenta_corriente AS cc,
              v.revendedor_pct::text AS pct, v.revendedor_base AS base, v.revendedor_acredita AS acredita,
              COALESCE((SELECT sum(n.total) FROM ventas n WHERE n.venta_origen_id = v.id AND n.estado = 'cerrada'), 0)::text AS dev,
              COALESCE((SELECT sum(n.iva_incluido) FROM ventas n WHERE n.venta_origen_id = v.id AND n.estado = 'cerrada'), 0)::text AS dev_iva,
              COALESCE((SELECT sum(m.importe) FROM cuenta_corriente_movimientos m WHERE m.venta_id = v.id AND m.proveedor_id = v.revendedor_id), 0)::text AS acreditada
         FROM ventas v JOIN clientes cl ON cl.id = v.cliente_id
        WHERE v.revendedor_id = $1 AND v.estado = 'cerrada' ${cond.length ? 'AND ' + cond.join(' AND ') : ''}
        ORDER BY v.numero DESC`, params);
    let vendido = 0, sinIva = 0, generada = 0, acreditada = 0;
    const ventas: VentaDeRevendedor[] = r.rows.map((x) => {
      const total = aCentavos(x.total), iva = aCentavos(x.iva), dev = aCentavos(x.dev), devIva = aCentavos(x.dev_iva);
      const neto = Math.max(0, total - dev), netoSinIva = Math.max(0, total - iva - (dev - devIva));
      const gen = comisionRevendedor({ total, iva, devuelto: dev, ivaDevuelto: devIva, pct: Number(x.pct), base: x.base, acredita: 'venta', enCuentaCorriente: x.cc, cobrado: 0 });
      const acr = aCentavos(x.acreditada);
      vendido += neto; sinIva += netoSinIva; generada += gen; acreditada += acr;
      return {
        id: x.id, numero: x.numero, fecha: x.fecha, cliente: x.cliente, total: x.total, devuelto: x.dev, baseImponible: deCentavos(x.base === 'con_iva' ? neto : netoSinIva),
        pct: x.pct, base: x.base, acredita: x.acredita, generada: deCentavos(gen), acreditada: deCentavos(acr), pendiente: deCentavos(gen - acr),
      };
    });
    return {
      esRevendedor: pr.es_revendedor, pct: pr.pct, vendido: deCentavos(vendido), vendidoSinIva: deCentavos(sinIva), generada: deCentavos(generada),
      acreditada: deCentavos(acreditada), pendiente: deCentavos(generada - acreditada), pagado: pr.pagado, saldo: pr.saldo, ventas,
    };
  });
}

/** Revendedores para Ajustes → Revendedores: su % y lo que se les debe. */
export async function listarRevendedores(s: SesionActiva): Promise<{ id: string; nombre: string; pct: string; activo: boolean; saldo: string }[]> {
  exigir(s, 'ajustes');
  const r = await conTenant(s.tenantId, (c) => c.query(
    `SELECT p.id, p.nombre, p.comision_revendedor_pct::text AS pct, p.activo,
            COALESCE((SELECT sum(m.importe) FROM cuenta_corriente_movimientos m WHERE m.proveedor_id = p.id), 0)::text AS saldo
       FROM proveedores p WHERE p.es_revendedor ORDER BY NOT p.activo, lower(p.nombre), p.id`));
  return r.rows;
}
