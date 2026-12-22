// IVA como costo (D-074). Un comercio que no toma el IVA de sus compras como crédito fiscal (por ejemplo, monotributo) lo activa en
// Ajustes → Precios e IVA. Desde ese momento:
//  - el precio de venta es costo × (1 + utilidad): el IVA ya no se suma encima (los precios guardados no cambian; la utilidad se recalcula);
//  - una compra con factura A o B pone como costo del producto el costo con el IVA integrado;
//  - la rentabilidad de Estadísticas es precio − costo.
// Al activarlo se hace, una sola vez, el ajuste de los costos ya cargados: a los productos elegidos (de entrada, los que tienen su
// última compra con factura A o B) se les suma el IVA al costo, sin tocar el precio. Queda en el historial del producto como «masiva».
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { auditar, ErrorDeUsuario, type SesionActiva } from './auth.ts';
import { conTenant, marcarOrigen } from './db.ts';
import { exigir } from './permisos.ts';
import { aCentavos, costoConIva, deCentavos, discriminaIva, normalizarCondicionEmpresa } from '../../../packages/dominio/src/index.ts';

/**
 * Si el comercio tiene el IVA en el costo (false si todavía no cargó la empresa). D-097: un comercio monotributista o exento
 * (no discrimina IVA) lo tiene siempre, aunque no haya activado el interruptor: así la rentabilidad nunca lleva un 21 % escondido.
 */
export async function ivaEnCostoEn(c: PoolClient): Promise<boolean> {
  const r = await c.query<{ iva_en_costo: boolean; condicion_iva: string | null }>('SELECT iva_en_costo, condicion_iva FROM empresa');
  const f = r.rows[0];
  if (!f) return false;
  return f.iva_en_costo || porCondicionFiscal(f.condicion_iva);
}

/** El comercio no discrimina IVA (monotributo, exento): el IVA de sus compras es siempre un costo. */
function porCondicionFiscal(condicion: string | null): boolean {
  const k = normalizarCondicionEmpresa(condicion);
  return k !== null && !discriminaIva(k);
}

/** Para las pantallas que calculan precio o utilidad (productos, compras): cualquier usuario del comercio puede leerlo. */
export async function ivaEnCosto(s: SesionActiva): Promise<boolean> {
  return conTenant(s.tenantId, (c) => ivaEnCostoEn(c));
}

export interface CandidatoIvaEnCosto {
  id: string; codigo: string | null; nombre: string; proveedor: string | null; iva: number;
  costo: string; costoConIva: string;
  /** Comprobante de la última compra no anulada del producto, si tiene. */
  ultimaCompra: string | null;
  /** Propuesto para el ajuste: la última compra fue con factura A o B. */
  propuesto: boolean;
}

export interface EstadoIvaEnCosto {
  activo: boolean; desde: Date | null; candidatos: CandidatoIvaEnCosto[];
  /** D-097: monotributo o exento. El IVA ya va al costo; si `activo` es false falta solo el ajuste único de los costos. */
  porCondicion: boolean;
}

/** Estado y, si no está activo, la vista previa del ajuste: productos activos con IVA y costo, con su costo con IVA. */
export async function estadoIvaEnCosto(s: SesionActiva): Promise<EstadoIvaEnCosto> {
  exigir(s, 'ajustes');
  return conTenant(s.tenantId, async (c) => {
    const e = await c.query<{ iva_en_costo: boolean; iva_en_costo_desde: Date | null; condicion_iva: string | null }>('SELECT iva_en_costo, iva_en_costo_desde, condicion_iva FROM empresa');
    const activo = Boolean(e.rows[0]?.iva_en_costo);
    const porCondicion = porCondicionFiscal(e.rows[0]?.condicion_iva ?? null);
    if (activo) return { activo, desde: e.rows[0]!.iva_en_costo_desde, candidatos: [], porCondicion };
    const r = await c.query<{ id: string; codigo: string | null; nombre: string; proveedor: string | null; iva: string; costo: string; ultima: string | null }>(
      `SELECT p.id, p.codigo, p.nombre, pv.nombre AS proveedor, p.iva::text, p.costo::text,
              (SELECT co.comprobante FROM compra_renglones cr JOIN compras co ON co.id = cr.compra_id
                WHERE cr.producto_id = p.id AND co.estado = 'cerrada' ORDER BY co.fecha DESC, co.numero DESC LIMIT 1) AS ultima
         FROM productos p LEFT JOIN proveedores pv ON pv.id = p.proveedor_id
        WHERE p.activo AND p.iva > 0 AND p.costo > 0
        ORDER BY lower(COALESCE(pv.nombre, '')), lower(p.nombre), p.id`);
    return {
      activo, desde: null, porCondicion,
      candidatos: r.rows.map((f) => ({
        id: f.id, codigo: f.codigo, nombre: f.nombre, proveedor: f.proveedor, iva: Number(f.iva), costo: f.costo,
        costoConIva: deCentavos(costoConIva(aCentavos(f.costo), Number(f.iva))), ultimaCompra: f.ultima,
        propuesto: f.ultima === 'factura_a',   // la factura B ya trae el IVA en el costo cargado (D-081)
      })),
    };
  });
}

const esquemaActivar = z.object({ productoIds: z.array(z.string().uuid()).max(20000) });

/**
 * Activa el IVA como costo y hace el ajuste único: a cada producto elegido le suma el IVA al costo. Los precios no se tocan.
 * Todo en una transacción; si ya estaba activo no hace nada (no se puede sumar el IVA dos veces).
 */
export async function activarIvaEnCosto(s: SesionActiva, entrada: unknown): Promise<{ ajustados: number }> {
  exigir(s, 'ajustes');
  const v = esquemaActivar.safeParse(entrada);
  if (!v.success) throw new ErrorDeUsuario('La lista de productos no es válida');
  const ids = [...new Set(v.data.productoIds)];
  return conTenant(s.tenantId, async (c) => {
    // La fila de empresa se bloquea para que dos activaciones a la vez no sumen el IVA dos veces.
    await c.query('INSERT INTO empresa (tenant_id) VALUES (app.tenant_id()) ON CONFLICT (tenant_id) DO NOTHING');
    const e = await c.query<{ iva_en_costo: boolean }>('SELECT iva_en_costo FROM empresa FOR UPDATE');
    if (e.rows[0]?.iva_en_costo) throw new ErrorDeUsuario('El IVA ya está en el costo: el ajuste se hizo al activarlo');
    const r = ids.length
      ? await c.query<{ id: string; nombre: string; iva: string; costo: string }>(
        'SELECT id, nombre, iva::text, costo::text FROM productos WHERE id = ANY($1::uuid[]) AND activo FOR UPDATE', [ids])
      : { rows: [] };
    if (r.rows.length !== ids.length) throw new ErrorDeUsuario('Algún producto elegido no existe o está archivado');
    await marcarOrigen(c, s.usuarioId, 'masiva');
    const cambios: { id: string; antes: string; despues: string }[] = [];
    for (const p of r.rows) {
      const nuevo = deCentavos(costoConIva(aCentavos(p.costo), Number(p.iva)));
      if (nuevo === p.costo) continue;
      await c.query('UPDATE productos SET costo = $2 WHERE id = $1', [p.id, nuevo]);
      cambios.push({ id: p.id, antes: p.costo, despues: nuevo });
    }
    await c.query('UPDATE empresa SET iva_en_costo = true, iva_en_costo_desde = now(), actualizado_en = now()');
    await auditar(c, s.usuarioId, 'modificar', 'iva_en_costo', { activo: true, ajustados: cambios.length, cambios }, { antes: { activo: false } });
    return { ajustados: cambios.length };
  });
}

/** Vuelve a sumar el IVA al precio. Los costos no se revierten (se corrigen desde cada producto o con la modificación masiva). */
export async function desactivarIvaEnCosto(s: SesionActiva): Promise<void> {
  exigir(s, 'ajustes');
  await conTenant(s.tenantId, async (c) => {
    if (porCondicionFiscal(await condicionDe(c))) throw new ErrorDeUsuario('Un comercio monotributista o exento no toma el IVA de sus compras: el IVA va siempre al costo');
    const r = await c.query("UPDATE empresa SET iva_en_costo = false, actualizado_en = now() WHERE iva_en_costo");
    if (r.rowCount === 0) throw new ErrorDeUsuario('El IVA como costo no está activo');
    await auditar(c, s.usuarioId, 'modificar', 'iva_en_costo', { activo: false }, { antes: { activo: true } });
  });
}

async function condicionDe(c: PoolClient): Promise<string | null> {
  const r = await c.query<{ condicion_iva: string | null }>('SELECT condicion_iva FROM empresa');
  return r.rows[0]?.condicion_iva ?? null;
}
