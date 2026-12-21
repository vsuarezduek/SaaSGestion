// Informes dentro de Ventas y Compras (ítem 6, D-051): resumen del período y totales agrupados por medio, caja, usuario,
// cliente o proveedor, producto y tipo de producto. Cada total trae sus comprobantes, para abrirlos desde el informe.
// Las notas de crédito restan. Fechas en hora de Argentina, «hasta» incluido.
import { ErrorDeUsuario, type SesionActiva } from './auth.ts';
import { conTenant } from './db.ts';
import type { Periodo } from './estadisticas.ts';
import { exigir } from './permisos.ts';
import { aCentavos, deCentavos } from '../../../packages/dominio/src/index.ts';

const TZ = 'America/Argentina/Buenos_Aires';
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MAX_COMPROBANTES = 100;

export interface ComprobanteInforme { id: string; numero: number; fecha: Date; quien: string; total: string; esNota: boolean }
export interface FilaInforme { etiqueta: string; cantidad: number; total: string; comprobantes: ComprobanteInforme[] }
export interface GrupoInforme { clave: string; titulo: string; filas: FilaInforme[] }
export interface Informe { periodo: Periodo; resumen: { etiqueta: string; valor: string; pesos: boolean }[]; grupos: GrupoInforme[] }

type Base = { id: string; numero: number; fecha: Date; quien: string; total: number; esNota: boolean };

/** Arma un grupo: suma por etiqueta y junta los comprobantes de cada una (sin repetir), de mayor a menor total. */
function agrupar(clave: string, titulo: string, partes: { etiqueta: string; importe: number; c: Base }[]): GrupoInforme {
  const m = new Map<string, { total: number; comps: Map<string, Base> }>();
  for (const p of partes) {
    const g = m.get(p.etiqueta) ?? { total: 0, comps: new Map() };
    g.total += p.importe; g.comps.set(p.c.id, p.c);
    m.set(p.etiqueta, g);
  }
  const filas = [...m].map(([etiqueta, g]) => {
    const comps = [...g.comps.values()].sort((a, b) => b.numero - a.numero);
    return {
      etiqueta, total: deCentavos(g.total), cantidad: comps.filter((c) => !c.esNota).length,
      comprobantes: comps.slice(0, MAX_COMPROBANTES).map((c) => ({ id: c.id, numero: c.numero, fecha: c.fecha, quien: c.quien, total: deCentavos(c.total), esNota: c.esNota })),
    };
  }).filter((f) => aCentavos(f.total) !== 0 || f.cantidad > 0).sort((a, b) => aCentavos(b.total) - aCentavos(a.total));
  return { clave, titulo, filas };
}

function validar(p: Periodo): void {
  if (!FECHA.test(p.desde) || !FECHA.test(p.hasta)) throw new ErrorDeUsuario('Las fechas no son válidas');
  if (p.desde > p.hasta) throw new ErrorDeUsuario('La fecha «desde» no puede ser posterior a «hasta»');
}
const enPeriodo = (col: string) => `${col} >= ($1::date::timestamp AT TIME ZONE '${TZ}') AND ${col} < (($2::date + 1)::timestamp AT TIME ZONE '${TZ}')`;

export async function informeVentas(s: SesionActiva, periodo: Periodo): Promise<Informe> {
  exigir(s, 'ventas');
  exigir(s, 'informes');
  validar(periodo);
  return conTenant(s.tenantId, async (c) => {
    const p = [periodo.desde, periodo.hasta];
    const v = await c.query<{ id: string; numero: number; fecha: Date; cliente: string; nota: boolean; total: string; descuento: string; comision: string; cc: boolean; usuario: string | null }>(
      `SELECT v.id, v.numero, v.fecha, cl.nombre AS cliente, v.comprobante = 'nota_credito' AS nota, v.total::text, v.descuento_total::text AS descuento, v.comision::text,
              v.en_cuenta_corriente AS cc, u.nombre AS usuario
         FROM ventas v JOIN clientes cl ON cl.id = v.cliente_id LEFT JOIN usuarios u ON u.id = v.usuario_id
        WHERE v.estado = 'cerrada' AND NOT v.a_retirar AND ${enPeriodo('v.fecha')} ORDER BY v.numero`, p);
    const base = new Map<string, Base>(v.rows.map((x) => [x.id, { id: x.id, numero: x.numero, fecha: x.fecha, quien: x.cliente, esNota: x.nota, total: (x.nota ? -1 : 1) * aCentavos(x.total) }]));
    const sg = (id: string) => (base.get(id)!.esNota ? -1 : 1);
    const pg = await c.query<{ venta_id: string; medio: string; caja: string; importe: string }>(
      `SELECT p.venta_id, mp.nombre AS medio, k.nombre AS caja, p.importe::text FROM venta_pagos p JOIN ventas v ON v.id = p.venta_id
         JOIN medios_pago mp ON mp.id = p.medio_pago_id JOIN cajas k ON k.id = p.caja_id WHERE v.estado = 'cerrada' AND NOT v.a_retirar AND ${enPeriodo('v.fecha')}`, p);
    const rg = await c.query<{ venta_id: string; producto: string; tipo: string | null; total: string }>(
      `SELECT r.venta_id, COALESCE(pr.nombre, r.descripcion) AS producto, pr.tipo, r.total::text FROM venta_renglones r JOIN ventas v ON v.id = r.venta_id
         LEFT JOIN productos pr ON pr.id = r.producto_id WHERE v.estado = 'cerrada' AND NOT v.a_retirar AND ${enPeriodo('v.fecha')}`, p);

    const ventas = v.rows.filter((x) => !x.nota);
    const total = [...base.values()].reduce((a, b) => a + b.total, 0);
    const suma = (f: (x: (typeof v.rows)[number]) => number) => v.rows.reduce((a, x) => a + (x.nota ? -1 : 1) * f(x), 0);
    const cc = v.rows.filter((x) => x.cc);
    const pagos = pg.rows.map((x) => ({ ...x, importe: sg(x.venta_id) * aCentavos(x.importe), c: base.get(x.venta_id)! }));
    const ccPartes = cc.map((x) => ({ etiqueta: 'Cuenta corriente', importe: base.get(x.id)!.total, c: base.get(x.id)! }));
    return {
      periodo,
      resumen: [
        { etiqueta: 'Ventas', valor: String(ventas.length), pesos: false },
        { etiqueta: 'Total vendido', valor: deCentavos(total), pesos: true },
        { etiqueta: 'Promedio por venta', valor: deCentavos(ventas.length ? Math.round(total / ventas.length) : 0), pesos: true },
        { etiqueta: 'Descuentos', valor: deCentavos(suma((x) => aCentavos(x.descuento))), pesos: true },
        { etiqueta: 'Comisiones', valor: deCentavos(suma((x) => aCentavos(x.comision))), pesos: true },
        { etiqueta: 'En cuenta corriente', valor: deCentavos(cc.reduce((a, x) => a + base.get(x.id)!.total, 0)), pesos: true },
        { etiqueta: 'Notas de crédito', valor: String(v.rows.length - ventas.length), pesos: false },
      ],
      grupos: [
        agrupar('medio', 'Por medio de pago', [...pagos.map((x) => ({ etiqueta: x.medio, importe: x.importe, c: x.c })), ...ccPartes]),
        agrupar('caja', 'Por caja', [...pagos.map((x) => ({ etiqueta: x.caja, importe: x.importe, c: x.c })), ...ccPartes]),
        agrupar('usuario', 'Por usuario', v.rows.map((x) => ({ etiqueta: x.usuario ?? 'Sin usuario', importe: base.get(x.id)!.total, c: base.get(x.id)! }))),
        agrupar('cliente', 'Por cliente', v.rows.map((x) => ({ etiqueta: x.cliente, importe: base.get(x.id)!.total, c: base.get(x.id)! }))),
        agrupar('producto', 'Por producto', rg.rows.map((x) => ({ etiqueta: x.producto, importe: sg(x.venta_id) * aCentavos(x.total), c: base.get(x.venta_id)! }))),
        agrupar('tipo', 'Por tipo de producto', rg.rows.map((x) => ({ etiqueta: x.tipo || 'Sin tipo', importe: sg(x.venta_id) * aCentavos(x.total), c: base.get(x.venta_id)! }))),
      ],
    };
  });
}

export async function informeCompras(s: SesionActiva, periodo: Periodo): Promise<Informe> {
  exigir(s, 'compras');
  exigir(s, 'informes');
  validar(periodo);
  return conTenant(s.tenantId, async (c) => {
    const p = [periodo.desde, periodo.hasta];
    const k = await c.query<{ id: string; numero: number; fecha: Date; proveedor: string; total: string; descuento: string; impuesto: string; cc: boolean; caja: string | null; categoria: string; usuario: string | null }>(
      `SELECT k.id, k.numero, k.fecha, pv.nombre AS proveedor, k.total::text, k.descuento_total::text AS descuento, k.impuesto::text, k.en_cuenta_corriente AS cc,
              cj.nombre AS caja, k.categoria, u.nombre AS usuario
         FROM compras k JOIN proveedores pv ON pv.id = k.proveedor_id LEFT JOIN cajas cj ON cj.id = k.caja_id LEFT JOIN usuarios u ON u.id = k.usuario_id
        WHERE k.estado = 'cerrada' AND ${enPeriodo('k.fecha')} ORDER BY k.numero`, p);
    const base = new Map<string, Base>(k.rows.map((x) => [x.id, { id: x.id, numero: x.numero, fecha: x.fecha, quien: x.proveedor, esNota: false, total: aCentavos(x.total) }]));
    const rg = await c.query<{ compra_id: string; producto: string; tipo: string | null; total: string }>(
      `SELECT r.compra_id, COALESCE(pr.nombre, r.descripcion) AS producto, pr.tipo, (r.neto + r.iva_monto)::text AS total FROM compra_renglones r JOIN compras k ON k.id = r.compra_id
         LEFT JOIN productos pr ON pr.id = r.producto_id WHERE k.estado = 'cerrada' AND ${enPeriodo('k.fecha')}`, p);
    const total = k.rows.reduce((a, x) => a + aCentavos(x.total), 0);
    const de = (id: string) => base.get(id)!;
    return {
      periodo,
      resumen: [
        { etiqueta: 'Compras', valor: String(k.rows.length), pesos: false },
        { etiqueta: 'Total comprado', valor: deCentavos(total), pesos: true },
        { etiqueta: 'Promedio por compra', valor: deCentavos(k.rows.length ? Math.round(total / k.rows.length) : 0), pesos: true },
        { etiqueta: 'Descuentos', valor: deCentavos(k.rows.reduce((a, x) => a + aCentavos(x.descuento), 0)), pesos: true },
        { etiqueta: 'Impuestos por transacción', valor: deCentavos(k.rows.reduce((a, x) => a + aCentavos(x.impuesto), 0)), pesos: true },
        { etiqueta: 'En cuenta corriente', valor: deCentavos(k.rows.filter((x) => x.cc).reduce((a, x) => a + aCentavos(x.total), 0)), pesos: true },
      ],
      grupos: [
        agrupar('caja', 'Por caja', k.rows.map((x) => ({ etiqueta: x.cc ? 'Cuenta corriente' : x.caja ?? '–', importe: aCentavos(x.total), c: de(x.id) }))),
        agrupar('categoria', 'Por categoría', k.rows.map((x) => ({ etiqueta: x.categoria, importe: aCentavos(x.total), c: de(x.id) }))),
        agrupar('usuario', 'Por usuario', k.rows.map((x) => ({ etiqueta: x.usuario ?? 'Sin usuario', importe: aCentavos(x.total), c: de(x.id) }))),
        agrupar('proveedor', 'Por proveedor', k.rows.map((x) => ({ etiqueta: x.proveedor, importe: aCentavos(x.total), c: de(x.id) }))),
        agrupar('producto', 'Por producto', rg.rows.map((x) => ({ etiqueta: x.producto, importe: aCentavos(x.total), c: de(x.compra_id) }))),
        agrupar('tipo', 'Por tipo de producto', rg.rows.map((x) => ({ etiqueta: x.tipo || 'Sin tipo', importe: aCentavos(x.total), c: de(x.compra_id) }))),
      ],
    };
  });
}
