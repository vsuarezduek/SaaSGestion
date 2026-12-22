// Lista de producción del Inicio (D-077): qué productos elaborados (con receta) hay que producir y en qué orden.
// Se arma sola con el stock, el mínimo, el ideal y lo comprometido en pedidos pendientes; se puede agregar a mano y reordenar.
// Producir se registra con la elaboración de siempre (mueve stock con su libro); al registrarla se descuenta lo agregado a mano.
import type { PoolClient } from 'pg';
import { auditar, ErrorDeUsuario, type SesionActiva } from './auth.ts';
import { conTenant } from './db.ts';
import { exigir } from './permisos.ts';
import { aMilesimas, deMilesimas, faltaProducir, normalizarCantidad } from '../../../packages/dominio/src/index.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface FilaProduccion {
  productoId: string; nombre: string; unidad: string;
  /** Total a producir (texto con 3 decimales). */
  cantidad: string;
  stock: string; minimo: string; ideal: string;
  /** Comprometido en pedidos pendientes. */
  pedidos: string;
  /** Agregado a mano (null si no). */
  manual: string | null;
  porStock: string;
}

/** Cantidad de cada producto en los pedidos pendientes (de sus renglones guardados), en milésimas. */
async function comprometidoEnPedidos(c: PoolClient): Promise<Map<string, number>> {
  const r = await c.query<{ producto_id: string; cantidad: string }>(
    `SELECT r->>'productoId' AS producto_id, r->>'cantidad' AS cantidad
       FROM ventas_abiertas a, jsonb_array_elements(a.datos->'renglones') AS r
      WHERE a.estado = 'abierta' AND a.es_pedido AND r->>'productoId' IS NOT NULL`);
  const m = new Map<string, number>();
  for (const f of r.rows) if (UUID.test(f.producto_id)) m.set(f.producto_id, (m.get(f.producto_id) ?? 0) + Math.max(0, aMilesimas(f.cantidad)));
  return m;
}

/** La lista, en el orden guardado (lo que nunca se ordenó va al final, por nombre). Solo lo que tiene algo para producir. */
export async function listaDeProduccion(s: SesionActiva): Promise<FilaProduccion[]> {
  exigir(s, 'productos');
  return conTenant(s.tenantId, async (c) => {
    const pedidos = await comprometidoEnPedidos(c);
    const r = await c.query<{ id: string; nombre: string; unidad: string; minimo: string; ideal: string; stock: string; manual: string | null; prioridad: number | null }>(
      `SELECT p.id, p.nombre, p.unidad, p.stock_minimo::text AS minimo, p.stock_ideal::text AS ideal,
              (SELECT COALESCE(sum(sm.cantidad), 0) FROM stock_movimientos sm WHERE sm.producto_id = p.id)::numeric(14,3)::text AS stock,
              pl.cantidad_manual::text AS manual, pl.prioridad
         FROM productos p LEFT JOIN produccion_lista pl ON pl.producto_id = p.id
        WHERE p.activo AND p.compuesto AND EXISTS (SELECT 1 FROM receta_ingredientes ri WHERE ri.producto_id = p.id)
        ORDER BY pl.prioridad NULLS LAST, lower(p.nombre), p.id`);
    return r.rows.flatMap((f) => {
      const comprometido = pedidos.get(f.id) ?? 0;
      const falta = faltaProducir({ stock: f.stock, minimo: f.minimo, ideal: f.ideal, pedidos: deMilesimas(comprometido), manual: f.manual });
      if (falta.total <= 0) return [];
      return [{
        productoId: f.id, nombre: f.nombre, unidad: f.unidad, cantidad: deMilesimas(falta.total), stock: f.stock, minimo: f.minimo, ideal: f.ideal,
        pedidos: deMilesimas(comprometido), manual: f.manual, porStock: deMilesimas(falta.porStock),
      }];
    });
  });
}

/** Productos con receta para agregar a mano (buscador del Inicio). */
export async function elaboradosParaProducir(s: SesionActiva): Promise<{ id: string; nombre: string }[]> {
  exigir(s, 'productos');
  return conTenant(s.tenantId, async (c) => (await c.query<{ id: string; nombre: string }>(
    `SELECT p.id, p.nombre FROM productos p WHERE p.activo AND p.compuesto AND EXISTS (SELECT 1 FROM receta_ingredientes ri WHERE ri.producto_id = p.id)
      ORDER BY lower(p.nombre), p.id LIMIT 1000`)).rows);
}

async function elaboradoExiste(c: PoolClient, productoId: string): Promise<void> {
  const r = await c.query('SELECT 1 FROM productos p WHERE p.id = $1 AND p.activo AND p.compuesto AND EXISTS (SELECT 1 FROM receta_ingredientes ri WHERE ri.producto_id = p.id)', [productoId]);
  if (r.rowCount === 0) throw new ErrorDeUsuario('El producto no existe o no tiene receta');
}

/** Agrega a mano una cantidad a producir (se suma a lo que ya estaba agregado). Va al final de la lista si no tenía lugar. */
export async function agregarAProduccion(s: SesionActiva, productoId: string, cantidad: string): Promise<void> {
  exigir(s, 'productos');
  if (!UUID.test(productoId)) throw new ErrorDeUsuario('El producto no existe o no tiene receta');
  const n = normalizarCantidad(cantidad);
  if (n === null || aMilesimas(n) <= 0) throw new ErrorDeUsuario('La cantidad tiene que ser mayor a cero');
  if (aMilesimas(n) > 1_000_000_000) throw new ErrorDeUsuario('La cantidad es demasiado grande');
  await conTenant(s.tenantId, async (c) => {
    await elaboradoExiste(c, productoId);
    await c.query(
      `INSERT INTO produccion_lista (tenant_id, producto_id, cantidad_manual, prioridad, actualizado_por)
       VALUES (app.tenant_id(), $1, $2, (SELECT COALESCE(max(prioridad), 0) + 1 FROM produccion_lista), $3)
       ON CONFLICT (tenant_id, producto_id) DO UPDATE SET cantidad_manual = COALESCE(produccion_lista.cantidad_manual, 0) + EXCLUDED.cantidad_manual,
         prioridad = COALESCE(produccion_lista.prioridad, EXCLUDED.prioridad), actualizado_en = now(), actualizado_por = $3`,
      [productoId, n, s.usuarioId]);
    await auditar(c, s.usuarioId, 'agregar', 'produccion', { cantidad: n }, { entidadId: productoId });
  });
}

/** Quita lo agregado a mano (lo que pida el stock o los pedidos sigue en la lista). */
export async function quitarManualDeProduccion(s: SesionActiva, productoId: string): Promise<void> {
  exigir(s, 'productos');
  if (!UUID.test(productoId)) throw new ErrorDeUsuario('El producto no está en la lista');
  await conTenant(s.tenantId, async (c) => {
    const r = await c.query('UPDATE produccion_lista SET cantidad_manual = NULL, actualizado_en = now(), actualizado_por = $2 WHERE producto_id = $1 AND cantidad_manual IS NOT NULL', [productoId, s.usuarioId]);
    if (r.rowCount === 0) throw new ErrorDeUsuario('Ese producto no tiene nada agregado a mano');
    await auditar(c, s.usuarioId, 'quitar', 'produccion', null, { entidadId: productoId });
  });
}

/** Sube o baja un producto en la lista: lo cambia de lugar con el de al lado (en la lista que se ve) y renumera 1..n. */
export async function moverProduccion(s: SesionActiva, productoId: string, direccion: 'arriba' | 'abajo'): Promise<void> {
  exigir(s, 'productos');
  if (!UUID.test(productoId) || (direccion !== 'arriba' && direccion !== 'abajo')) throw new ErrorDeUsuario('El producto no está en la lista');
  const ids = (await listaDeProduccion(s)).map((f) => f.productoId);
  const i = ids.indexOf(productoId);
  if (i < 0) throw new ErrorDeUsuario('El producto ya no está en la lista');
  const j = direccion === 'arriba' ? i - 1 : i + 1;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  await conTenant(s.tenantId, async (c) => {
    await c.query(
      `INSERT INTO produccion_lista (tenant_id, producto_id, prioridad, actualizado_por)
       SELECT app.tenant_id(), o.id, o.n, $2 FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, n)
       ON CONFLICT (tenant_id, producto_id) DO UPDATE SET prioridad = EXCLUDED.prioridad, actualizado_en = now(), actualizado_por = $2`,
      [ids, s.usuarioId]);
    await auditar(c, s.usuarioId, 'ordenar', 'produccion', { direccion, posicion: j + 1 }, { entidadId: productoId });
  });
}

/** Al registrar una elaboración, lo producido descuenta lo agregado a mano (dentro de la misma transacción). */
export async function descontarProducido(c: PoolClient, productoId: string, cantidad: string): Promise<void> {
  await c.query(
    `UPDATE produccion_lista SET cantidad_manual = CASE WHEN cantidad_manual > $2::numeric THEN cantidad_manual - $2::numeric END, actualizado_en = now()
      WHERE producto_id = $1 AND cantidad_manual IS NOT NULL`, [productoId, cantidad]);
}
