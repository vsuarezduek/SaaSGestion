// Análisis de Estadísticas por tema (D-090): ABC de productos, productos sin movimiento y clientes (nuevos, recurrentes
// y los que dejaron de comprar). Ventas cerradas; las notas de crédito restan. Importes en centavos enteros.
import { clasificarAbc, type ClaseAbc } from '../../../packages/dominio/src/index.ts';
import { ErrorDeUsuario, type SesionActiva } from './auth.ts';
import { conTenant } from './db.ts';
import { exigir } from './permisos.ts';
import { hoyArgentina, type Periodo } from './estadisticas.ts';

const TZ = 'America/Argentina/Buenos_Aires';
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const SIGNO = `(CASE WHEN v.comprobante = 'nota_credito' THEN -1 ELSE 1 END)`;
const EN_PERIODO = `v.fecha >= ($1::date::timestamp AT TIME ZONE '${TZ}') AND v.fecha < (($2::date + 1)::timestamp AT TIME ZONE '${TZ}')`;
const centavos = (n: string | number | null): number => Math.round(Number(n ?? 0));

function validar(p: Periodo): void {
  if (!FECHA.test(p.desde) || !FECHA.test(p.hasta)) throw new ErrorDeUsuario('Las fechas no son válidas');
}

export interface FilaAbc { id: string; nombre: string; valor: number; clase: ClaseAbc; acumuladoPct: number }
export interface Abc { filas: FilaAbc[]; resumen: Record<ClaseAbc, { productos: number; valor: number }> }

/** Análisis ABC de productos por lo vendido en el período. */
export async function abcDeProductos(s: SesionActiva, periodo: Periodo): Promise<Abc> {
  exigir(s, 'informes');
  validar(periodo);
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query<{ id: string; nombre: string; t: string }>(
      `SELECT pr.id, pr.nombre, sum(r.total * ${SIGNO}) * 100 AS t
         FROM ventas v JOIN venta_renglones r ON r.tenant_id = v.tenant_id AND r.venta_id = v.id JOIN productos pr ON pr.id = r.producto_id
        WHERE v.estado = 'cerrada' AND NOT v.a_retirar AND ${EN_PERIODO} GROUP BY pr.id, pr.nombre`, [periodo.desde, periodo.hasta]);
    const filas = clasificarAbc(r.rows.map((f) => ({ item: { id: f.id, nombre: f.nombre }, valor: centavos(f.t) })))
      .map((x) => ({ ...x.item, valor: x.valor, clase: x.clase, acumuladoPct: x.acumuladoPct }));
    const resumen = { A: { productos: 0, valor: 0 }, B: { productos: 0, valor: 0 }, C: { productos: 0, valor: 0 } };
    for (const f of filas) { resumen[f.clase].productos++; resumen[f.clase].valor += f.valor; }
    return { filas, resumen };
  });
}

export interface SinMovimiento { id: string; nombre: string; stock: string; unidad: string; valorCosto: number; ultimaVenta: string | null }

/** Productos con stock que no se vendieron en los últimos `dias` días (plata parada), del que más inmoviliza al que menos. */
export async function productosSinMovimiento(s: SesionActiva, dias = 60, hoy: string = hoyArgentina()): Promise<SinMovimiento[]> {
  exigir(s, 'informes');
  if (!Number.isInteger(dias) || dias < 1 || dias > 3650) throw new ErrorDeUsuario('Cantidad de días inválida');
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query<{ id: string; nombre: string; stock: string; unidad: string; valor: string; ultima: string | null }>(
      `SELECT * FROM (
         SELECT p.id, p.nombre, p.unidad,
                (SELECT COALESCE(sum(sm.cantidad), 0) FROM stock_movimientos sm WHERE sm.producto_id = p.id)::numeric(14,3)::text AS stock,
                round((SELECT COALESCE(sum(sm.cantidad), 0) FROM stock_movimientos sm WHERE sm.producto_id = p.id) * p.costo * 100) AS valor,
                (SELECT to_char(max(v.fecha) AT TIME ZONE '${TZ}', 'YYYY-MM-DD') FROM venta_renglones r JOIN ventas v ON v.tenant_id = r.tenant_id AND v.id = r.venta_id
                  WHERE r.producto_id = p.id AND v.estado = 'cerrada' AND NOT v.a_retirar AND v.comprobante <> 'nota_credito') AS ultima
           FROM productos p WHERE p.activo AND p.vendible) t
        WHERE stock::numeric > 0 AND (ultima IS NULL OR ultima < to_char(($1::date - $2::int), 'YYYY-MM-DD'))
        ORDER BY valor DESC, lower(nombre) LIMIT 100`, [hoy, dias]);
    return r.rows.map((f) => ({ id: f.id, nombre: f.nombre, stock: f.stock, unidad: f.unidad, valorCosto: centavos(f.valor), ultimaVenta: f.ultima }));
  });
}

export interface ClienteInactivo { id: string; nombre: string; ultimaCompra: string; compras: number; total: number }

/** Clientes que compraban (2 compras o más) y no compran hace más de `dias` días, de los que más compraron. */
export async function clientesQueDejaron(s: SesionActiva, dias = 60, hoy: string = hoyArgentina()): Promise<ClienteInactivo[]> {
  exigir(s, 'informes');
  if (!Number.isInteger(dias) || dias < 1 || dias > 3650) throw new ErrorDeUsuario('Cantidad de días inválida');
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query<{ id: string; nombre: string; ultima: string; n: string; t: string }>(
      `SELECT cl.id, cl.nombre, to_char(max(v.fecha) AT TIME ZONE '${TZ}', 'YYYY-MM-DD') AS ultima,
              count(*) FILTER (WHERE v.comprobante <> 'nota_credito') AS n, sum(v.total * ${SIGNO}) * 100 AS t
         FROM ventas v JOIN clientes cl ON cl.id = v.cliente_id
        WHERE v.estado = 'cerrada' AND NOT v.a_retirar AND NOT cl.es_consumidor_final AND cl.activo
        GROUP BY cl.id, cl.nombre
       HAVING count(*) FILTER (WHERE v.comprobante <> 'nota_credito') >= 2
          AND max(v.fecha) < (($1::date - $2::int)::timestamp AT TIME ZONE '${TZ}')
        ORDER BY 5 DESC LIMIT 50`, [hoy, dias]);
    return r.rows.map((f) => ({ id: f.id, nombre: f.nombre, ultimaCompra: f.ultima, compras: Number(f.n), total: centavos(f.t) }));
  });
}

export interface NuevosYRecurrentes { nuevos: number; recurrentes: number; ventasNuevos: number; ventasRecurrentes: number }

/** Clientes que compraron en el período: nuevos (su primera compra es del período) y los que ya venían comprando. */
export async function clientesNuevosYRecurrentes(s: SesionActiva, periodo: Periodo): Promise<NuevosYRecurrentes> {
  exigir(s, 'informes');
  validar(periodo);
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query<{ nuevo: boolean; n: string; t: string }>(
      `WITH primera AS (SELECT v.cliente_id, min(v.fecha) AS f FROM ventas v WHERE v.estado = 'cerrada' AND NOT v.a_retirar AND v.comprobante <> 'nota_credito' GROUP BY v.cliente_id)
       SELECT (pm.f >= ($1::date::timestamp AT TIME ZONE '${TZ}')) AS nuevo, count(DISTINCT v.cliente_id) AS n, sum(v.total * ${SIGNO}) * 100 AS t
         FROM ventas v JOIN clientes cl ON cl.id = v.cliente_id JOIN primera pm ON pm.cliente_id = v.cliente_id
        WHERE v.estado = 'cerrada' AND NOT v.a_retirar AND NOT cl.es_consumidor_final AND ${EN_PERIODO}
        GROUP BY 1`, [periodo.desde, periodo.hasta]);
    const de = (nuevo: boolean) => r.rows.find((f) => f.nuevo === nuevo);
    return { nuevos: Number(de(true)?.n ?? 0), recurrentes: Number(de(false)?.n ?? 0), ventasNuevos: centavos(de(true)?.t ?? 0), ventasRecurrentes: centavos(de(false)?.t ?? 0) };
  });
}
