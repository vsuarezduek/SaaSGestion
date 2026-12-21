// Clientes, proveedores, categorías de cliente y libro de cuenta corriente (solo agregar).
import type { PoolClient } from 'pg';
import { auditar, ErrorDeUsuario, type SesionActiva } from './auth.ts';
import { conTenant } from './db.ts';
import { exigir } from './permisos.ts';
import {
  esquemaCategoriaCliente, esquemaCliente, esquemaMovimiento, esquemaProveedor, primerError,
  type DatosCliente, type DatosProveedor,
} from './validacion.ts';
import { aCentavos, escaparLike, terminosDeBusqueda } from '../../../packages/dominio/src/index.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type Estado = 'activos' | 'archivados' | 'todos';

function mapearError(e: unknown): never {
  const codigo = (e as { code?: string }).code;
  if (codigo === '23503') throw new ErrorDeUsuario('La categoría o la lista de precios no existe');
  if (codigo === '23505') throw new ErrorDeUsuario('Ya existe un registro con ese nombre');
  throw e;
}

/** Condición de búsqueda por partes, sin tildes ni mayúsculas, en cualquier orden. */
function buscar(q: string | undefined, columnas: string, params: unknown[]): string[] {
  return terminosDeBusqueda(q ?? '').map((t) => {
    params.push('%' + escaparLike(t) + '%');
    return `unaccent(lower(${columnas})) LIKE $${params.length} ESCAPE '\\'`;
  });
}

// ───────── Categorías de cliente ─────────
export interface CategoriaCliente {
  id: string;
  nombre: string;
  listaId: string | null;
  cuentaCorriente: boolean;
  descuento: number;
  ventaACosto: boolean;
  activa: boolean;
}

const mapCategoria = (f: { id: string; nombre: string; lista_id: string | null; cuenta_corriente: boolean; descuento: string; venta_a_costo: boolean; activa: boolean }): CategoriaCliente => ({
  id: f.id, nombre: f.nombre, listaId: f.lista_id, cuentaCorriente: f.cuenta_corriente, descuento: Number(f.descuento), ventaACosto: f.venta_a_costo, activa: f.activa,
});

export async function listarCategorias(s: SesionActiva): Promise<CategoriaCliente[]> {
  exigir(s, 'clientes');
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query('SELECT id, nombre, lista_id, cuenta_corriente, descuento::text, venta_a_costo, activa FROM categorias_cliente ORDER BY lower(nombre)');
    return r.rows.map(mapCategoria);
  });
}

export async function guardarCategoria(s: SesionActiva, id: string | null, entrada: unknown): Promise<string> {
  exigir(s, 'clientes');
  const v = esquemaCategoriaCliente.safeParse(entrada);
  if (!v.success) throw new ErrorDeUsuario(primerError(v.error));
  const d = v.data;
  try {
    return await conTenant(s.tenantId, async (c) => {
      const valores = [d.nombre, d.listaId, d.cuentaCorriente, d.descuento, d.ventaACosto];
      let cid = id;
      let antes: unknown = null;
      if (id) {
        const a = await c.query('SELECT nombre, lista_id, cuenta_corriente, descuento::text, venta_a_costo FROM categorias_cliente WHERE id = $1', [id]);
        if (!a.rows[0]) throw new ErrorDeUsuario('La categoría no existe');
        antes = a.rows[0];
        await c.query('UPDATE categorias_cliente SET nombre=$2, lista_id=$3, cuenta_corriente=$4, descuento=$5, venta_a_costo=$6 WHERE id=$1', [id, ...valores]);
      } else {
        const r = await c.query<{ id: string }>(
          'INSERT INTO categorias_cliente (tenant_id, nombre, lista_id, cuenta_corriente, descuento, venta_a_costo) VALUES (app.tenant_id(),$1,$2,$3,$4,$5) RETURNING id',
          valores,
        );
        cid = r.rows[0]!.id;
      }
      await auditar(c, s.usuarioId, id ? 'modificar' : 'crear', 'categoria_cliente', d, { entidadId: cid!, antes });
      return cid!;
    });
  } catch (e) {
    if (e instanceof ErrorDeUsuario) throw e;
    return mapearError(e);
  }
}

// ───────── Clientes ─────────
export interface FilaCliente {
  id: string; nombre: string; categoria: string | null; telefono: string | null; localidad: string | null;
  email: string | null; domicilio: string | null; cuit: string | null;
  activo: boolean; esConsumidorFinal: boolean; saldo: string;
  /** Lo que da la categoría: descuento automático (%) y si puede comprar en cuenta corriente. */
  descuento: number; cuentaCorriente: boolean;
}

export async function asegurarConsumidorFinal(c: PoolClient): Promise<void> {
  await c.query(
    `INSERT INTO clientes (tenant_id, nombre, es_consumidor_final) VALUES (app.tenant_id(), 'Consumidor Final', true)
     ON CONFLICT DO NOTHING`,
  );
}

export async function listarClientes(s: SesionActiva, f: { q?: string; estado?: Estado; limite?: number } = {}): Promise<{ filas: FilaCliente[]; total: number }> {
  exigir(s, 'clientes');
  const params: unknown[] = [];
  const cond: string[] = [];
  if ((f.estado ?? 'activos') === 'activos') cond.push('c.activo');
  if (f.estado === 'archivados') cond.push('NOT c.activo');
  // También busca en los comentarios vigentes del cliente (D-055).
  cond.push(...buscar(f.q, "c.nombre || ' ' || coalesce((SELECT k2.nombre FROM categorias_cliente k2 WHERE k2.id = c.categoria_id),'') || ' ' || coalesce(c.cuit,'') || ' ' || coalesce(c.telefono,'') || ' ' || coalesce(c.localidad,'') || ' ' || coalesce(c.email::text,'') || ' ' || coalesce((SELECT string_agg(pc.texto, ' ') FROM persona_comentarios pc WHERE pc.cliente_id = c.id AND pc.eliminado_en IS NULL), '')", params));
  const donde = cond.length ? 'WHERE ' + cond.join(' AND ') : '';
  const limite = Math.min(Math.max(f.limite ?? 50, 1), 5000);
  return conTenant(s.tenantId, async (c) => {
    await asegurarConsumidorFinal(c);
    const total = await c.query<{ n: string }>(`SELECT count(*)::text AS n FROM clientes c ${donde}`, params);
    const r = await c.query(
      `SELECT c.id, c.nombre, k.nombre AS categoria, COALESCE(k.descuento, 0)::text AS descuento, COALESCE(k.cuenta_corriente, false) AS cuenta_corriente, c.telefono, c.localidad, c.email::text AS email, c.domicilio, c.cuit, c.activo, c.es_consumidor_final,
              COALESCE((SELECT sum(m.importe) FROM cuenta_corriente_movimientos m WHERE m.cliente_id = c.id), 0)::text AS saldo
         FROM clientes c LEFT JOIN categorias_cliente k ON k.tenant_id = c.tenant_id AND k.id = c.categoria_id
         ${donde} ORDER BY lower(c.nombre), c.id LIMIT ${limite}`,
      params,
    );
    return {
      total: Number(total.rows[0]!.n),
      filas: r.rows.map((x) => ({ id: x.id, nombre: x.nombre, categoria: x.categoria, telefono: x.telefono, localidad: x.localidad, email: x.email, domicilio: x.domicilio, cuit: x.cuit, activo: x.activo, esConsumidorFinal: x.es_consumidor_final, saldo: x.saldo, descuento: Number(x.descuento), cuentaCorriente: x.cuenta_corriente })),
    };
  });
}

export interface UltimoCliente { clienteId: string; nombre: string; ventaId: string; numero: number; fecha: Date; comprobante: string; total: string }

/** Pantalla Clientes sin búsqueda: los últimos 10 clientes con operaciones, con su última venta (como el prototipo). */
export async function ultimosClientesConOperaciones(s: SesionActiva): Promise<UltimoCliente[]> {
  exigir(s, 'clientes');
  return conTenant(s.tenantId, async (c) => {
    // Se miran las últimas ventas (no todas) y se queda la más reciente de cada cliente.
    const r = await c.query(
      `SELECT DISTINCT ON (v.cliente_id) v.cliente_id, c.nombre, v.id, v.numero, v.fecha, v.comprobante, v.total::text AS total
         FROM (SELECT id, numero, fecha, cliente_id, comprobante, total FROM ventas WHERE estado <> 'anulada' ORDER BY numero DESC LIMIT 300) v
         JOIN clientes c ON c.id = v.cliente_id
        ORDER BY v.cliente_id, v.numero DESC`,
    );
    return r.rows
      .map((x) => ({ clienteId: x.cliente_id, nombre: x.nombre, ventaId: x.id, numero: x.numero, fecha: x.fecha, comprobante: x.comprobante, total: x.total }))
      .sort((a, b) => b.numero - a.numero)
      .slice(0, 10);
  });
}

export interface DetalleCliente extends DatosCliente {
  id: string; activo: boolean; esConsumidorFinal: boolean; saldo: string; permiteRevendedor: boolean;
}

async function clienteEn(c: PoolClient, id: string): Promise<DetalleCliente | null> {
  const r = await c.query(
    `SELECT c.*, COALESCE((SELECT sum(m.importe) FROM cuenta_corriente_movimientos m WHERE m.cliente_id = c.id), 0)::text AS saldo FROM clientes c WHERE c.id = $1`,
    [id],
  );
  const f = r.rows[0];
  if (!f) return null;
  return {
    id: f.id, nombre: f.nombre, categoriaId: f.categoria_id, telefono: f.telefono, email: f.email, domicilio: f.domicilio, localidad: f.localidad,
    cuit: f.cuit, condicionIva: f.condicion_iva, activo: f.activo, esConsumidorFinal: f.es_consumidor_final, saldo: f.saldo,
    permiteRevendedor: Boolean(f.permite_revendedor),
  };
}

export async function obtenerCliente(s: SesionActiva, id: string): Promise<DetalleCliente | null> {
  exigir(s, 'clientes');
  if (!UUID.test(id)) return null;
  return conTenant(s.tenantId, (c) => clienteEn(c, id));
}

export async function guardarCliente(s: SesionActiva, id: string | null, entrada: unknown): Promise<string> {
  exigir(s, 'clientes');
  const v = esquemaCliente.safeParse(entrada);
  if (!v.success) throw new ErrorDeUsuario(primerError(v.error));
  const d = v.data;
  try {
    return await conTenant(s.tenantId, async (c) => {
      const valores = [d.nombre, d.categoriaId, d.telefono, d.email, d.domicilio, d.localidad, d.cuit, d.condicionIva];
      let cid = id;
      let antes: DetalleCliente | null = null;
      if (id) {
        antes = await clienteEn(c, id);
        if (!antes) throw new ErrorDeUsuario('El cliente no existe');
        await c.query('UPDATE clientes SET nombre=$2, categoria_id=$3, telefono=$4, email=$5, domicilio=$6, localidad=$7, cuit=$8, condicion_iva=$9, permite_revendedor=$10 WHERE id=$1',
          [id, ...valores, d.permiteRevendedor ?? antes.permiteRevendedor]);
      } else {
        const r = await c.query<{ id: string }>(
          'INSERT INTO clientes (tenant_id, nombre, categoria_id, telefono, email, domicilio, localidad, cuit, condicion_iva, permite_revendedor) VALUES (app.tenant_id(),$1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
          [...valores, d.permiteRevendedor ?? false],
        );
        cid = r.rows[0]!.id;
      }
      await auditar(c, s.usuarioId, id ? 'modificar' : 'crear', 'cliente', d, { entidadId: cid!, antes });
      return cid!;
    });
  } catch (e) {
    if (e instanceof ErrorDeUsuario) throw e;
    return mapearError(e);
  }
}

/** Se oculta pero conserva su historial (regla 15). El Consumidor Final no se puede archivar. */
export async function archivarCliente(s: SesionActiva, id: string, activo: boolean): Promise<void> {
  exigir(s, 'clientes');
  await conTenant(s.tenantId, async (c) => {
    const r = await c.query('UPDATE clientes SET activo = $2 WHERE id = $1 AND NOT es_consumidor_final', [id, activo]);
    if (r.rowCount === 0) throw new ErrorDeUsuario('No se puede archivar este cliente');
    await auditar(c, s.usuarioId, activo ? 'restaurar' : 'archivar', 'cliente', undefined, { entidadId: id });
  });
}

/** Cambia solo la categoría del cliente (desde la ficha, sin abrir el formulario completo). */
export async function cambiarCategoriaCliente(s: SesionActiva, id: string, categoriaId: string | null): Promise<void> {
  exigir(s, 'clientes');
  if (!UUID.test(id) || (categoriaId !== null && !UUID.test(categoriaId))) throw new ErrorDeUsuario('Datos inválidos');
  await conTenant(s.tenantId, async (c) => {
    if (categoriaId !== null) {
      const k = await c.query('SELECT 1 FROM categorias_cliente WHERE id = $1 AND activa', [categoriaId]);
      if (k.rowCount === 0) throw new ErrorDeUsuario('La categoría no existe o está desactivada');
    }
    const a = await c.query<{ categoria_id: string | null }>('SELECT categoria_id FROM clientes WHERE id = $1 FOR UPDATE', [id]);
    if (!a.rows[0]) throw new ErrorDeUsuario('El cliente no existe');
    await c.query('UPDATE clientes SET categoria_id = $2 WHERE id = $1', [id, categoriaId]);
    await auditar(c, s.usuarioId, 'modificar', 'cliente', { categoriaId }, { entidadId: id, antes: { categoriaId: a.rows[0].categoria_id } });
  });
}

// ───────── Proveedores ─────────
export interface FilaProveedor {
  id: string; nombre: string; contacto: string | null; categoria: string | null; telefono: string | null;
  email: string | null; domicilio: string | null; localidad: string | null; cuit: string | null; activo: boolean; saldo: string;
}

export async function listarProveedores(s: SesionActiva, f: { q?: string; estado?: Estado; limite?: number } = {}): Promise<{ filas: FilaProveedor[]; total: number }> {
  exigir(s, 'proveedores');
  const params: unknown[] = [];
  const cond: string[] = [];
  if ((f.estado ?? 'activos') === 'activos') cond.push('p.activo');
  if (f.estado === 'archivados') cond.push('NOT p.activo');
  // También busca en los comentarios vigentes del proveedor (D-055).
  cond.push(...buscar(f.q, "p.nombre || ' ' || coalesce(p.contacto,'') || ' ' || coalesce(p.categoria,'') || ' ' || coalesce(p.cuit,'') || ' ' || coalesce(p.telefono,'') || ' ' || coalesce(p.email::text,'') || ' ' || coalesce((SELECT string_agg(pc.texto, ' ') FROM persona_comentarios pc WHERE pc.proveedor_id = p.id AND pc.eliminado_en IS NULL), '')", params));
  const donde = cond.length ? 'WHERE ' + cond.join(' AND ') : '';
  const limite = Math.min(Math.max(f.limite ?? 50, 1), 5000);
  return conTenant(s.tenantId, async (c) => {
    const total = await c.query<{ n: string }>(`SELECT count(*)::text AS n FROM proveedores p ${donde}`, params);
    const r = await c.query(
      `SELECT p.id, p.nombre, p.contacto, p.categoria, p.telefono, p.email::text AS email, p.domicilio, p.localidad, p.cuit, p.activo,
              COALESCE((SELECT sum(m.importe) FROM cuenta_corriente_movimientos m WHERE m.proveedor_id = p.id), 0)::text AS saldo
         FROM proveedores p ${donde} ORDER BY lower(p.nombre), p.id LIMIT ${limite}`,
      params,
    );
    return { total: Number(total.rows[0]!.n), filas: r.rows };
  });
}

export interface UltimoProveedor { proveedorId: string; nombre: string; compraId: string; numero: number; fecha: Date; comprobante: string; total: string }

/** Pantalla Proveedores sin búsqueda: los últimos 10 proveedores con compras, con su última compra (como el prototipo). */
export async function ultimosProveedoresConOperaciones(s: SesionActiva): Promise<UltimoProveedor[]> {
  exigir(s, 'proveedores');
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query(
      `SELECT DISTINCT ON (k.proveedor_id) k.proveedor_id, p.nombre, k.id, k.numero, k.fecha, k.comprobante, k.total::text AS total
         FROM (SELECT id, numero, fecha, proveedor_id, comprobante, total FROM compras WHERE estado <> 'anulada' ORDER BY numero DESC LIMIT 300) k
         JOIN proveedores p ON p.id = k.proveedor_id
        ORDER BY k.proveedor_id, k.numero DESC`,
    );
    return r.rows
      .map((x) => ({ proveedorId: x.proveedor_id, nombre: x.nombre, compraId: x.id, numero: x.numero, fecha: x.fecha, comprobante: x.comprobante, total: x.total }))
      .sort((a, b) => b.numero - a.numero)
      .slice(0, 10);
  });
}

export interface DetalleProveedor extends Omit<DatosProveedor, 'esRevendedor' | 'comisionRevendedorPct'> { id: string; activo: boolean; saldo: string; esRevendedor: boolean; comisionRevendedorPct: number }

async function proveedorEn(c: PoolClient, id: string): Promise<DetalleProveedor | null> {
  const r = await c.query(
    `SELECT p.*, COALESCE((SELECT sum(m.importe) FROM cuenta_corriente_movimientos m WHERE m.proveedor_id = p.id), 0)::text AS saldo FROM proveedores p WHERE p.id = $1`,
    [id],
  );
  const f = r.rows[0];
  if (!f) return null;
  return {
    id: f.id, nombre: f.nombre, contacto: f.contacto, categoria: f.categoria, telefono: f.telefono, email: f.email, domicilio: f.domicilio,
    localidad: f.localidad, cuit: f.cuit, condicionIva: f.condicion_iva, activo: f.activo, saldo: f.saldo,
    esRevendedor: f.es_revendedor, comisionRevendedorPct: Number(f.comision_revendedor_pct),
  };
}

export async function obtenerProveedor(s: SesionActiva, id: string): Promise<DetalleProveedor | null> {
  exigir(s, 'proveedores');
  if (!UUID.test(id)) return null;
  return conTenant(s.tenantId, (c) => proveedorEn(c, id));
}

export async function categoriasDeProveedor(s: SesionActiva): Promise<string[]> {
  exigir(s, 'proveedores');
  const r = await conTenant(s.tenantId, (c) => c.query<{ categoria: string }>('SELECT DISTINCT categoria FROM proveedores WHERE categoria IS NOT NULL ORDER BY categoria'));
  return r.rows.map((f) => f.categoria);
}

export async function guardarProveedor(s: SesionActiva, id: string | null, entrada: unknown): Promise<string> {
  exigir(s, 'proveedores');
  const v = esquemaProveedor.safeParse(entrada);
  if (!v.success) throw new ErrorDeUsuario(primerError(v.error));
  const d = v.data;
  return conTenant(s.tenantId, async (c) => {
    let pid = id;
    const antes: DetalleProveedor | null = id ? await proveedorEn(c, id) : null;
    if (id && !antes) throw new ErrorDeUsuario('El proveedor no existe');
    const esRevendedor = d.esRevendedor ?? antes?.esRevendedor ?? false;
    const pct = d.comisionRevendedorPct ?? antes?.comisionRevendedorPct ?? 0;
    const valores = [d.nombre, d.contacto, d.categoria, d.telefono, d.email, d.domicilio, d.localidad, d.cuit, d.condicionIva, esRevendedor, pct.toFixed(2)];
    if (id) {
      await c.query('UPDATE proveedores SET nombre=$2, contacto=$3, categoria=$4, telefono=$5, email=$6, domicilio=$7, localidad=$8, cuit=$9, condicion_iva=$10, es_revendedor=$11, comision_revendedor_pct=$12 WHERE id=$1', [id, ...valores]);
    } else {
      const r = await c.query<{ id: string }>(
        'INSERT INTO proveedores (tenant_id, nombre, contacto, categoria, telefono, email, domicilio, localidad, cuit, condicion_iva, es_revendedor, comision_revendedor_pct) VALUES (app.tenant_id(),$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id',
        valores,
      );
      pid = r.rows[0]!.id;
    }
    await auditar(c, s.usuarioId, id ? 'modificar' : 'crear', 'proveedor', d, { entidadId: pid!, antes });
    return pid!;
  });
}

export async function archivarProveedor(s: SesionActiva, id: string, activo: boolean): Promise<void> {
  exigir(s, 'proveedores');
  await conTenant(s.tenantId, async (c) => {
    const r = await c.query('UPDATE proveedores SET activo = $2 WHERE id = $1', [id, activo]);
    if (r.rowCount === 0) throw new ErrorDeUsuario('El proveedor no existe');
    await auditar(c, s.usuarioId, activo ? 'restaurar' : 'archivar', 'proveedor', undefined, { entidadId: id });
  });
}

// ───────── Cuenta corriente (libro de solo agregar) ─────────
export type Titular = { cliente: string } | { proveedor: string };

export interface Movimiento {
  id: string; tipo: string; importe: string; concepto: string | null; revierteId: string | null; revertido: boolean; creadoEn: Date; usuario: string | null;
  saldo: string; ventaId: string | null; reciboId: string | null; devolucionId: string | null; compraId: string | null; ordenPagoId: string | null; notaCreditoCompraId: string | null; // saldo = lo que quedó después de este movimiento
}

export async function movimientosDe(s: SesionActiva, t: Titular, limite = 50): Promise<Movimiento[]> {
  exigir(s, 'cliente' in t ? 'clientes' : 'proveedores');
  const [col, id] = 'cliente' in t ? ['cliente_id', t.cliente] : ['proveedor_id', t.proveedor];
  if (!UUID.test(id)) return [];
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query(
      `SELECT * FROM (
         SELECT m.id, m.id::text AS id_t, m.tipo, m.importe::text, m.concepto, m.revierte_id::text, m.creado_en, u.nombre AS usuario, m.venta_id, m.recibo_id, m.devolucion_id, m.compra_id, m.orden_pago_id, m.nota_credito_compra_id,
                sum(m.importe) OVER (ORDER BY m.id)::numeric(14,2)::text AS saldo,
                EXISTS (SELECT 1 FROM cuenta_corriente_movimientos x WHERE x.revierte_id = m.id) AS revertido
           FROM cuenta_corriente_movimientos m LEFT JOIN usuarios u ON u.id = m.usuario_id
          WHERE m.${col} = $1) t
        ORDER BY id DESC LIMIT ${Math.min(Math.max(limite, 1), 500)}`,
      [id],
    );
    return r.rows.map((f) => ({ id: f.id_t, tipo: f.tipo, importe: f.importe, concepto: f.concepto, revierteId: f.revierte_id, revertido: f.revertido, creadoEn: f.creado_en, usuario: f.usuario, saldo: f.saldo, ventaId: f.venta_id, reciboId: f.recibo_id, devolucionId: f.devolucion_id, compraId: f.compra_id, ordenPagoId: f.orden_pago_id, notaCreditoCompraId: f.nota_credito_compra_id }));
  });
}

/** Un renglón del historial del cliente: un movimiento de su cuenta corriente o una venta (o nota de crédito) cobrada en caja. */
export interface OperacionCliente extends Movimiento {
  /** Número de la venta o nota de crédito de la operación, si la hay. */
  ventaNumero: number | null;
  /** La operación es una nota de crédito (por la cuenta corriente o devuelta en caja). */
  esNota: boolean;
  /** Ventas cobradas en caja: con qué medio (o medios) se cobró. */
  cobro: string | null;
}

/**
 * Historial completo del cliente (D-092): los movimientos de la cuenta corriente y, además, las ventas y notas de crédito
 * que se cobraron o devolvieron en caja (no tocan la cuenta corriente, por eso antes no aparecían). Cada renglón lleva el
 * saldo de la cuenta corriente en ese momento: para un movimiento, el que quedó después de él; para una venta en caja,
 * el que tenía el cliente cuando se cargó. Lo más nuevo primero.
 */
export async function historialCliente(s: SesionActiva, clienteId: string, limite = 200): Promise<OperacionCliente[]> {
  exigir(s, 'clientes');
  if (!UUID.test(clienteId)) return [];
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query(
      `WITH cc AS (
         SELECT m.id, m.tipo, m.importe, m.concepto, m.revierte_id, m.creado_en, m.usuario_id, m.venta_id, m.recibo_id, m.devolucion_id,
                sum(m.importe) OVER (ORDER BY m.id) AS saldo
           FROM cuenta_corriente_movimientos m WHERE m.cliente_id = $1
       )
       SELECT * FROM (
         SELECT cc.id::text AS id_t, cc.id AS orden, cc.tipo, cc.importe::text, cc.concepto, cc.revierte_id::text, cc.creado_en, u.nombre AS usuario,
                cc.saldo::numeric(14,2)::text AS saldo, cc.venta_id, cc.recibo_id, cc.devolucion_id,
                EXISTS (SELECT 1 FROM cuenta_corriente_movimientos x WHERE x.revierte_id = cc.id) AS revertido,
                v.numero, v.comprobante = 'nota_credito' AS es_nota, NULL::text AS cobro
           FROM cc LEFT JOIN usuarios u ON u.id = cc.usuario_id LEFT JOIN ventas v ON v.id = cc.venta_id
         UNION ALL
         SELECT 'v' || v.id::text, 0, CASE WHEN v.comprobante = 'nota_credito' THEN 'nota_credito_caja' ELSE 'venta_caja' END,
                (CASE WHEN v.comprobante = 'nota_credito' THEN -v.total ELSE v.total END)::text,
                CASE WHEN v.comprobante = 'nota_credito' THEN 'Nota de crédito N° ' ELSE 'Venta N° ' END || v.numero, NULL, v.creado_en, u.nombre,
                (SELECT COALESCE(sum(cc.importe), 0) FROM cc WHERE cc.creado_en <= v.creado_en)::numeric(14,2)::text,
                v.id, NULL, NULL, v.estado = 'anulada', v.numero, v.comprobante = 'nota_credito',
                COALESCE((SELECT string_agg(mp.nombre, ' + ' ORDER BY p.orden) FROM venta_pagos p JOIN medios_pago mp ON mp.id = p.medio_pago_id WHERE p.venta_id = v.id),
                         (SELECT mp.nombre FROM medios_pago mp WHERE mp.id = v.medio_pago_id))
           FROM ventas v LEFT JOIN usuarios u ON u.id = v.usuario_id
          WHERE v.cliente_id = $1 AND v.estado IN ('cerrada', 'anulada')
            AND NOT EXISTS (SELECT 1 FROM cuenta_corriente_movimientos x WHERE x.venta_id = v.id AND x.cliente_id = v.cliente_id)
       ) t
       ORDER BY creado_en DESC, orden DESC LIMIT ${Math.min(Math.max(limite, 1), 1000)}`,
      [clienteId],
    );
    return r.rows.map((f) => ({
      id: f.id_t, tipo: f.tipo, importe: f.importe, concepto: f.concepto, revierteId: f.revierte_id, revertido: f.revertido, creadoEn: f.creado_en, usuario: f.usuario, saldo: f.saldo,
      ventaId: f.venta_id, reciboId: f.recibo_id, devolucionId: f.devolucion_id, compraId: null, ordenPagoId: null, notaCreditoCompraId: null,
      ventaNumero: f.numero ?? null, esNota: f.es_nota === true, cobro: f.cobro ?? null,
    }));
  });
}

/**
 * Crédito por mercadería a retirar (D-093) que el cliente todavía no retiró: lo acreditado por ventas «a retirar» (menos lo devuelto
 * o anulado), tope el saldo a favor actual. Cuando retira, la venta en cuenta corriente baja el saldo a favor y, con él, este pendiente.
 * En centavos; 0 si no tiene.
 */
export async function creditoARetirar(s: SesionActiva, clienteId: string): Promise<number> {
  exigir(s, 'clientes');
  if (!UUID.test(clienteId)) return 0;
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query<{ credito: string; saldo: string }>(
      `SELECT COALESCE(-sum(m.importe) FILTER (WHERE m.tipo = 'credito_a_retirar'
                 OR (m.tipo = 'reversion' AND EXISTS (SELECT 1 FROM cuenta_corriente_movimientos o WHERE o.id = m.revierte_id AND o.tipo = 'credito_a_retirar'))), 0)::text AS credito,
              COALESCE(sum(m.importe), 0)::text AS saldo
         FROM cuenta_corriente_movimientos m WHERE m.cliente_id = $1`, [clienteId]);
    const f = r.rows[0]!;
    return Math.max(0, Math.min(aCentavos(f.credito), -aCentavos(f.saldo)));
  });
}

async function insertarMovimiento(c: PoolClient, s: SesionActiva, t: Titular, tipo: string, importe: string, concepto: string | null, revierteId: string | null): Promise<string> {
  const cliente = 'cliente' in t ? t.cliente : null;
  const proveedor = 'proveedor' in t ? t.proveedor : null;
  const r = await c.query<{ id: string }>(
    `INSERT INTO cuenta_corriente_movimientos (tenant_id, cliente_id, proveedor_id, tipo, importe, concepto, revierte_id, usuario_id)
     VALUES (app.tenant_id(), $1, $2, $3, $4, $5, $6, $7) RETURNING id::text`,
    [cliente, proveedor, tipo, importe, concepto, revierteId, s.usuarioId],
  );
  return r.rows[0]!.id;
}

/** Saldo inicial o ajuste manual. Positivo aumenta la deuda; negativo la reduce. Nunca modifica un movimiento anterior. */
export async function registrarMovimiento(s: SesionActiva, t: Titular, entrada: unknown): Promise<string> {
  exigir(s, 'cliente' in t ? 'clientes' : 'proveedores');
  const v = esquemaMovimiento.safeParse(entrada);
  if (!v.success) throw new ErrorDeUsuario(primerError(v.error));
  try {
    return await conTenant(s.tenantId, async (c) => {
      const id = await insertarMovimiento(c, s, t, v.data.tipo, v.data.importe, v.data.concepto, null);
      await auditar(c, s.usuarioId, 'movimiento', 'cuenta_corriente', { ...t, ...v.data }, { entidadId: id });
      return id;
    });
  } catch (e) {
    if ((e as { code?: string }).code === '23503') throw new ErrorDeUsuario('El cliente o proveedor no existe');
    throw e;
  }
}

/** Corrige generando el movimiento inverso que referencia al original. */
export async function revertirMovimiento(s: SesionActiva, t: Titular, movimientoId: string, concepto?: string): Promise<string> {
  exigir(s, 'cliente' in t ? 'clientes' : 'proveedores');
  const col = 'cliente' in t ? 'cliente_id' : 'proveedor_id';
  const titular = 'cliente' in t ? t.cliente : t.proveedor;
  if (!/^\d+$/.test(movimientoId) || !UUID.test(titular)) throw new ErrorDeUsuario('El movimiento no existe');
  return conTenant(s.tenantId, async (c) => {
    const o = await c.query<{ importe: string; tipo: string }>(`SELECT importe::text, tipo FROM cuenta_corriente_movimientos WHERE id = $1 AND ${col} = $2`, [movimientoId, titular]);
    const orig = o.rows[0];
    if (!orig) throw new ErrorDeUsuario('El movimiento no existe');
    if (orig.tipo === 'reversion') throw new ErrorDeUsuario('Una reversión no se puede revertir');
    if (['venta', 'recibo', 'nota_credito', 'devolucion_pago', 'compra', 'orden_pago', 'nota_credito_compra', 'comision_revendedor', 'credito_a_retirar'].includes(orig.tipo)) throw new ErrorDeUsuario('Este movimiento viene de un comprobante (venta, compra, recibo, orden de pago, nota de crédito, devolución o comisión de revendedor): se anula desde ahí');
    try {
      const inverso = orig.importe.startsWith('-') ? orig.importe.slice(1) : '-' + orig.importe;
      const id = await insertarMovimiento(c, s, t, 'reversion', inverso, concepto?.trim().slice(0, 200) || 'Reversión', movimientoId);
      await auditar(c, s.usuarioId, 'revertir', 'cuenta_corriente', { revierte: movimientoId }, { entidadId: id });
      return id;
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw new ErrorDeUsuario('Ese movimiento ya fue revertido');
      throw e;
    }
  });
}
