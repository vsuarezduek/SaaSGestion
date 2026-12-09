// Historial de un producto: en qué ventas y compras participó (las más recientes primero).
import { conTenant } from './db.ts';
import { exigir } from './permisos.ts';
import type { SesionActiva } from './auth.ts';
import { aCentavos, formatearCantidad, formatearPesos } from '../../../packages/dominio/src/index.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface MovimientoHistorial { id: string; numero: number; fecha: Date; contraparte: string; comprobante: string; cantidad: string; importe: string; estado: string }
export interface HistorialProducto { ventas: MovimientoHistorial[]; compras: MovimientoHistorial[]; totalVendido: string; totalComprado: string }

export async function historialDeProducto(s: SesionActiva, productoId: string, limite = 30): Promise<HistorialProducto> {
  exigir(s, 'productos');
  if (!UUID.test(productoId)) return { ventas: [], compras: [], totalVendido: '0', totalComprado: '0' };
  const n = Math.min(Math.max(limite, 1), 200);
  return conTenant(s.tenantId, async (c) => {
    const v = await c.query<{ id: string; numero: number; fecha: Date; contraparte: string; comprobante: string; cantidad: string; importe: string; estado: string }>(
      `SELECT v.id, v.numero, v.fecha, COALESCE(cl.nombre, '') AS contraparte, v.comprobante, r.cantidad::text AS cantidad, r.total::text AS importe, v.estado
         FROM venta_renglones r JOIN ventas v ON v.tenant_id = r.tenant_id AND v.id = r.venta_id LEFT JOIN clientes cl ON cl.tenant_id = v.tenant_id AND cl.id = v.cliente_id
        WHERE r.producto_id = $1 AND v.estado <> 'abierta' ORDER BY v.fecha DESC, v.numero DESC LIMIT ${n}`, [productoId]);
    const k = await c.query<{ id: string; numero: number; fecha: Date; contraparte: string; comprobante: string; cantidad: string; importe: string; estado: string }>(
      `SELECT k.id, k.numero, k.fecha, COALESCE(pv.nombre, '') AS contraparte, k.comprobante, r.cantidad::text AS cantidad, r.neto::text AS importe, k.estado
         FROM compra_renglones r JOIN compras k ON k.tenant_id = r.tenant_id AND k.id = r.compra_id LEFT JOIN proveedores pv ON pv.tenant_id = k.tenant_id AND pv.id = k.proveedor_id
        WHERE r.producto_id = $1 ORDER BY k.fecha DESC, k.numero DESC LIMIT ${n}`, [productoId]);
    const tv = await c.query<{ t: string }>(
      `SELECT COALESCE(sum(CASE WHEN v.comprobante = 'nota_credito' THEN -r.cantidad ELSE r.cantidad END), 0)::text AS t
         FROM venta_renglones r JOIN ventas v ON v.tenant_id = r.tenant_id AND v.id = r.venta_id WHERE r.producto_id = $1 AND v.estado = 'cerrada'`, [productoId]);
    const tc = await c.query<{ t: string }>(
      `SELECT COALESCE(sum(r.cantidad), 0)::text AS t FROM compra_renglones r JOIN compras k ON k.tenant_id = r.tenant_id AND k.id = r.compra_id WHERE r.producto_id = $1 AND k.estado = 'cerrada'`, [productoId]);
    return { ventas: v.rows, compras: k.rows, totalVendido: tv.rows[0]!.t, totalComprado: tc.rows[0]!.t };
  });
}

// ───────── Historial completo (D-054) ─────────
export type ClaseHistorial = 'venta' | 'compra' | 'stock' | 'precio' | 'dato';
export interface EntradaHistorial {
  clave: string; fecha: Date; clase: ClaseHistorial; titulo: string; detalle: string; usuario: string | null; origen: string | null; enlace: string | null; anulado: boolean;
}

const CAMPOS: Record<string, string> = {
  alta: 'Alta del producto', codigo: 'Código', nombre: 'Nombre', rubro: 'Rubro', tipo: 'Tipo', unidad: 'Unidad', costo: 'Costo', iva: 'IVA', vendible: 'Se vende',
  comprable: 'Se compra', activo: 'Activo', stock_minimo: 'Stock mínimo', stock_ideal: 'Stock ideal', proveedor: 'Proveedor', datos_extra: 'Datos extras',
  publicado_web: 'Publicado en la web', precio: 'Precio',
};
export const ORIGENES: Record<string, string> = { manual: 'Edición manual', compra: 'Compra', masiva: 'Modificación masiva', importacion: 'Importación', receta: 'Receta', sistema: 'Sistema' };
const TIPOS_STOCK: Record<string, string> = {
  ajuste: 'Ajuste de stock', saldo_inicial: 'Saldo inicial', elaboracion: 'Elaboración', reversion: 'Anulación de stock', devolucion_venta: 'Devolución de venta',
  devolucion_compra: 'Devolución a proveedor', venta: 'Venta', compra: 'Compra',
};

const pesos = (t: string | null) => (t === null || t === '' ? '—' : formatearPesos(aCentavos(t)));
const legible = (campo: string, t: string | null): string => {
  if (t === null || t === '') return '—';
  if (campo === 'costo' || campo === 'precio') return pesos(t);
  if (['vendible', 'comprable', 'activo', 'publicado_web'].includes(campo)) return t === 'true' ? 'Sí' : 'No';
  if (campo === 'iva') return `${Number(t)}%`;
  if (campo === 'stock_minimo' || campo === 'stock_ideal') return formatearCantidad(t);
  return t;
};

/**
 * Todo lo que le pasó a un producto, del más nuevo al más viejo: ventas, compras, movimientos de stock propios
 * (ajustes, saldo inicial, elaboraciones, devoluciones; los de venta y compra ya figuran como tales) y cambios de
 * precio, costo y datos, con quién lo hizo y de dónde vino.
 */
export async function historialCompleto(s: SesionActiva, productoId: string, limite = 300): Promise<EntradaHistorial[]> {
  exigir(s, 'productos');
  if (!UUID.test(productoId)) return [];
  const n = Math.min(Math.max(limite, 1), 1000);
  return conTenant(s.tenantId, async (c) => {
    const v = await c.query<{ id: string; numero: number; fecha: Date; quien: string; nota: boolean; cantidad: string; importe: string; estado: string; usuario: string | null }>(
      `SELECT v.id, v.numero, v.fecha, COALESCE(cl.nombre, '') AS quien, v.comprobante = 'nota_credito' AS nota, r.cantidad::text, r.total::text AS importe, v.estado, u.nombre AS usuario
         FROM venta_renglones r JOIN ventas v ON v.tenant_id = r.tenant_id AND v.id = r.venta_id LEFT JOIN clientes cl ON cl.id = v.cliente_id LEFT JOIN usuarios u ON u.id = v.usuario_id
        WHERE r.producto_id = $1 AND v.estado <> 'abierta' ORDER BY v.fecha DESC LIMIT ${n}`, [productoId]);
    const k = await c.query<{ id: string; numero: number; fecha: Date; quien: string; cantidad: string; importe: string; estado: string; usuario: string | null }>(
      `SELECT k.id, k.numero, k.fecha, COALESCE(pv.nombre, '') AS quien, r.cantidad::text, r.neto::text AS importe, k.estado, u.nombre AS usuario
         FROM compra_renglones r JOIN compras k ON k.tenant_id = r.tenant_id AND k.id = r.compra_id LEFT JOIN proveedores pv ON pv.id = k.proveedor_id LEFT JOIN usuarios u ON u.id = k.usuario_id
        WHERE r.producto_id = $1 ORDER BY k.fecha DESC LIMIT ${n}`, [productoId]);
    const st = await c.query<{ id: string; tipo: string; cantidad: string; concepto: string | null; fecha: Date; usuario: string | null; revertido: boolean }>(
      `SELECT m.id::text, m.tipo, m.cantidad::text, m.concepto, m.creado_en AS fecha, u.nombre AS usuario,
              EXISTS (SELECT 1 FROM stock_movimientos x WHERE x.revierte_id = m.id) AS revertido
         FROM stock_movimientos m LEFT JOIN usuarios u ON u.id = m.usuario_id
        WHERE m.producto_id = $1 AND m.tipo NOT IN ('venta', 'compra') ORDER BY m.id DESC LIMIT ${n}`, [productoId]);
    const ca = await c.query<{ id: string; fecha: Date; campo: string; lista: string | null; antes: string | null; despues: string | null; origen: string; usuario: string | null }>(
      `SELECT pc.id, pc.fecha, pc.campo, l.nombre AS lista, pc.antes, pc.despues, pc.origen, u.nombre AS usuario
         FROM producto_cambios pc LEFT JOIN listas_precios l ON l.id = pc.lista_id LEFT JOIN usuarios u ON u.id = pc.usuario_id
        WHERE pc.producto_id = $1 ORDER BY pc.fecha DESC LIMIT ${n}`, [productoId]);

    const defs = new Map((await c.query<{ id: string; nombre: string }>('SELECT id::text, nombre FROM datos_extra')).rows.map((x) => [x.id, x.nombre]));
    // Datos extras: se guardan como JSON {id: valor}; se muestra solo lo que cambió, con el nombre del dato.
    const difExtras = (a: string | null, b: string | null): string => {
      const pa = JSON.parse(a ?? '{}') as Record<string, string>, pb = JSON.parse(b ?? '{}') as Record<string, string>;
      return [...new Set([...Object.keys(pa), ...Object.keys(pb)])].filter((x) => pa[x] !== pb[x])
        .map((x) => `${defs.get(x) ?? 'Dato'}: ${pa[x] ?? '—'} → ${pb[x] ?? '—'}`).join(' · ');
    };
    const todo: EntradaHistorial[] = [
      ...v.rows.map((x): EntradaHistorial => ({
        clave: `v${x.id}${x.cantidad}`, fecha: x.fecha, clase: 'venta', titulo: `${x.nota ? 'Nota de crédito' : 'Venta'} N° ${x.numero}`,
        detalle: `${x.nota ? '+' : '−'}${formatearCantidad(x.cantidad)} · ${formatearPesos(aCentavos(x.importe))}${x.quien ? ` · ${x.quien}` : ''}`,
        usuario: x.usuario, origen: null, enlace: `/ventas/${x.id}`, anulado: x.estado === 'anulada',
      })),
      ...k.rows.map((x): EntradaHistorial => ({
        clave: `c${x.id}${x.cantidad}`, fecha: x.fecha, clase: 'compra', titulo: `Compra N° ${x.numero}`,
        detalle: `+${formatearCantidad(x.cantidad)} · ${formatearPesos(aCentavos(x.importe))} neto${x.quien ? ` · ${x.quien}` : ''}`,
        usuario: x.usuario, origen: null, enlace: `/compras/${x.id}`, anulado: x.estado === 'anulada',
      })),
      ...st.rows.map((x): EntradaHistorial => ({
        clave: `s${x.id}`, fecha: x.fecha, clase: 'stock', titulo: TIPOS_STOCK[x.tipo] ?? x.tipo,
        detalle: `${Number(x.cantidad) > 0 ? '+' : ''}${formatearCantidad(x.cantidad)}${x.concepto ? ` · ${x.concepto}` : ''}`,
        usuario: x.usuario, origen: null, enlace: null, anulado: x.revertido,
      })),
      ...ca.rows.map((x): EntradaHistorial => ({
        clave: `p${x.id}`, fecha: x.fecha, clase: x.campo === 'precio' || x.campo === 'costo' ? 'precio' : 'dato',
        titulo: x.campo === 'precio' ? `Precio ${x.lista ?? ''}`.trim() : CAMPOS[x.campo] ?? x.campo,
        detalle: x.campo === 'alta' ? (x.despues ?? '') : x.campo === 'datos_extra' ? difExtras(x.antes, x.despues) : `${legible(x.campo, x.antes)} → ${legible(x.campo, x.despues)}`,
        usuario: x.usuario, origen: ORIGENES[x.origen] ?? x.origen, enlace: null, anulado: false,
      })),
    ];
    return todo.sort((a, b) => b.fecha.getTime() - a.fecha.getTime()).slice(0, n);
  });
}
