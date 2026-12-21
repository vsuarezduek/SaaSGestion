// Ventas: cerrar una venta genera, en una sola transacción, la venta con sus renglones, el cobro en caja (más la comisión)
// o el movimiento de cuenta corriente, y el descuento de stock. Si algo falla, no queda nada a medias.
import { ambienteDe, bloqueoFiscal } from './facturacion.ts';
import type { PoolClient } from 'pg';
import { auditar, ErrorDeUsuario, type SesionActiva } from './auth.ts';
import { cajaEn } from './cajas.ts';
import { conTenant } from './db.ts';
import { exigir } from './permisos.ts';
import { esquemaMedioPago, esquemaNotaCredito, esquemaNotaCreditoLibre, esquemaVenta, primerError, type Borrador } from './validacion.ts';
import { aCentavos, calcularVenta, comisionDeCobro, repartirCobro, comprobantesDeVenta, deCentavos, formatearPesos, discriminaIva, escaparLike, terminosDeBusqueda } from '../../../packages/dominio/src/index.ts';
import { condicionDelComercio } from './empresa.ts';
import { revendedorDeVenta, sincronizarComision } from './revendedores.ts';
import { insertarRecibo } from './recibos.ts';
import { randomUUID } from 'node:crypto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ───────── Medios de pago (configuración) ─────────
export interface MedioPago { id: string; nombre: string; comisionPct: number; ivaComision: number; activo: boolean; cajaIds: string[] }

export async function listarMediosDePago(s: SesionActiva): Promise<MedioPago[]> {
  exigir(s, 'ventas');
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query(
      `SELECT m.id, m.nombre, m.comision_pct::text, m.iva_comision::text, m.activo,
              COALESCE((SELECT array_agg(x.caja_id ORDER BY x.orden, x.caja_id) FROM medio_pago_cajas x WHERE x.medio_id = m.id), '{}') AS cajas
         FROM medios_pago m ORDER BY m.orden, lower(m.nombre)`,
    );
    return r.rows.map((f) => ({ id: f.id, nombre: f.nombre, comisionPct: Number(f.comision_pct), ivaComision: Number(f.iva_comision), activo: f.activo, cajaIds: f.cajas }));
  });
}

export async function guardarMedioDePago(s: SesionActiva, id: string | null, entrada: unknown): Promise<string> {
  exigir(s, 'ajustes');
  const v = esquemaMedioPago.safeParse(entrada);
  if (!v.success) throw new ErrorDeUsuario(primerError(v.error));
  const d = v.data;
  try {
    return await conTenant(s.tenantId, async (c) => {
      let mid = id;
      if (id) {
        const r = await c.query('UPDATE medios_pago SET nombre=$2, comision_pct=$3, iva_comision=$4 WHERE id=$1', [id, d.nombre, d.comisionPct, d.ivaComision]);
        if (r.rowCount === 0) throw new ErrorDeUsuario('El medio de pago no existe');
        await c.query('DELETE FROM medio_pago_cajas WHERE medio_id = $1', [id]);
      } else {
        const r = await c.query<{ id: string }>(
          `INSERT INTO medios_pago (tenant_id, nombre, comision_pct, iva_comision, orden)
           VALUES (app.tenant_id(), $1, $2, $3, (SELECT COALESCE(max(orden), 0) + 1 FROM medios_pago)) RETURNING id`,
          [d.nombre, d.comisionPct, d.ivaComision],
        );
        mid = r.rows[0]!.id;
      }
      // El orden en que se eligieron las cajas queda guardado: la primera es la que se propone al cobrar con este medio.
      let orden = 0;
      for (const cajaId of new Set(d.cajaIds)) {
        await c.query('INSERT INTO medio_pago_cajas (tenant_id, medio_id, caja_id, orden) VALUES (app.tenant_id(), $1, $2, $3)', [mid, cajaId, orden++]);
      }
      await auditar(c, s.usuarioId, id ? 'modificar' : 'crear', 'medio_pago', d, { entidadId: mid! });
      return mid!;
    });
  } catch (e) {
    if (e instanceof ErrorDeUsuario) throw e;
    const codigo = (e as { code?: string }).code;
    if (codigo === '23505') throw new ErrorDeUsuario('Ya hay un medio de pago con ese nombre');
    if (codigo === '23503') throw new ErrorDeUsuario('Una de las cajas no existe');
    throw e;
  }
}

// ───────── Datos para armar la venta ─────────
export interface ClienteParaVenta {
  id: string; nombre: string; saldo: string; listaId: string | null; descuento: number; cuentaCorriente: boolean; esConsumidorFinal: boolean;
  /** Nombre de su categoría, para mostrarlo junto al cliente en la venta. */
  categoria: string | null;
  /** Se le puede cargar un revendedor (D-075). */
  permiteRevendedor: boolean;
}

/** De una fila con las columnas de cliente que usa la venta (c.*, categoría k, saldo) al cliente para la venta. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const aClienteParaVenta = (f: Record<string, any>): ClienteParaVenta => ({
  id: f.id, nombre: f.nombre, saldo: f.saldo, listaId: f.lista_id, descuento: Number(f.descuento), cuentaCorriente: f.cc && !f.es_consumidor_final,
  esConsumidorFinal: f.es_consumidor_final, categoria: f.categoria ?? null, permiteRevendedor: Boolean(f.permite_revendedor),
});

export async function buscarClientesParaVenta(s: SesionActiva, q: string): Promise<ClienteParaVenta[]> {
  exigir(s, 'ventas');
  const params: unknown[] = [];
  const cond = terminosDeBusqueda(q).map((t) => {
    params.push('%' + escaparLike(t) + '%');
    return `unaccent(lower(c.nombre || ' ' || coalesce(c.cuit,'') || ' ' || coalesce(c.telefono,''))) LIKE $${params.length} ESCAPE '\\'`;
  });
  return conTenant(s.tenantId, async (c) => {
    // El Consumidor Final siempre existe (se crea la primera vez).
    await c.query(`INSERT INTO clientes (tenant_id, nombre, es_consumidor_final) VALUES (app.tenant_id(), 'Consumidor Final', true) ON CONFLICT DO NOTHING`);
    const r = await c.query(
      `SELECT c.id, c.nombre, c.es_consumidor_final, c.permite_revendedor, k.nombre AS categoria, k.lista_id, COALESCE(k.descuento, 0)::text AS descuento, COALESCE(k.cuenta_corriente, false) AS cc,
              COALESCE((SELECT sum(m.importe) FROM cuenta_corriente_movimientos m WHERE m.cliente_id = c.id), 0)::numeric(14,2)::text AS saldo
         FROM clientes c LEFT JOIN categorias_cliente k ON k.tenant_id = c.tenant_id AND k.id = c.categoria_id
        WHERE c.activo ${cond.length ? 'AND ' + cond.join(' AND ') : ''}
        ORDER BY c.es_consumidor_final DESC, lower(c.nombre) LIMIT 15`,
      params,
    );
    return r.rows.map(aClienteParaVenta);
  });
}

/** Un cliente puntual (para llegar a una venta nueva desde su ficha o desde el buscador de Ventas). null si no existe o no es de este comercio. */
export async function clienteParaVenta(s: SesionActiva, id: string): Promise<ClienteParaVenta | null> {
  exigir(s, 'ventas');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query(
      `SELECT c.id, c.nombre, c.es_consumidor_final, c.permite_revendedor, k.nombre AS categoria, k.lista_id, COALESCE(k.descuento, 0)::text AS descuento, COALESCE(k.cuenta_corriente, false) AS cc,
              COALESCE((SELECT sum(m.importe) FROM cuenta_corriente_movimientos m WHERE m.cliente_id = c.id), 0)::numeric(14,2)::text AS saldo
         FROM clientes c LEFT JOIN categorias_cliente k ON k.tenant_id = c.tenant_id AND k.id = c.categoria_id
        WHERE c.activo AND c.id = $1`, [id]);
    const f = r.rows[0];
    return f ? aClienteParaVenta(f) : null;
  });
}

export interface ProductoParaVenta { id: string; nombre: string; codigo: string | null; unidad: string; precio: string; iva: number; stock: string }

/** Productos vendibles con el precio de la lista elegida (también sirve para "Actualizar precios"). */
export async function buscarProductosParaVenta(s: SesionActiva, q: string, listaId: string | null, ids?: string[]): Promise<ProductoParaVenta[]> {
  exigir(s, 'ventas');
  const params: unknown[] = [listaId && UUID.test(listaId) ? listaId : null];
  const cond: string[] = ['p.activo', 'p.vendible'];
  if (ids) {
    params.push(ids.filter((i) => UUID.test(i)));
    cond.push(`p.id = ANY($${params.length}::uuid[])`);
  }
  for (const t of terminosDeBusqueda(q)) {
    params.push('%' + escaparLike(t) + '%');
    cond.push(`unaccent(lower(p.nombre || ' ' || coalesce(p.codigo,'') || ' ' || coalesce(p.tipo,''))) LIKE $${params.length} ESCAPE '\\'`);
  }
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query(
      `SELECT p.id, p.nombre, p.codigo, p.unidad, p.iva::text, COALESCE(pp.precio, 0)::text AS precio,
              (SELECT COALESCE(sum(sm.cantidad), 0)::numeric(14,3) FROM stock_movimientos sm WHERE sm.producto_id = p.id)::text AS stock
         FROM productos p LEFT JOIN producto_precios pp ON pp.producto_id = p.id AND pp.lista_id = $1
        WHERE ${cond.join(' AND ')} ORDER BY lower(p.nombre) LIMIT ${ids ? 200 : 15}`,
      params,
    );
    return r.rows.map((f) => ({ id: f.id, nombre: f.nombre, codigo: f.codigo, unidad: f.unidad, precio: f.precio, iva: Number(f.iva), stock: f.stock }));
  });
}

export interface ProductoFrecuente extends ProductoParaVenta { unidades: string }

/**
 * Los 5 productos que más compró un cliente (por unidades), para sugerirlos en la venta (D-079). Cuentan sus ventas cerradas
 * (las anuladas no) y las notas de crédito restan. Solo productos que se siguen vendiendo, con el precio de la lista elegida.
 */
export async function productosFrecuentesDeCliente(s: SesionActiva, clienteId: string, listaId: string | null): Promise<ProductoFrecuente[]> {
  exigir(s, 'ventas');
  if (!UUID.test(clienteId)) return [];
  const top = await conTenant(s.tenantId, async (c) => (await c.query<{ producto_id: string; unidades: string }>(
    `SELECT r.producto_id, sum(CASE WHEN v.comprobante = 'nota_credito' THEN -r.cantidad ELSE r.cantidad END)::numeric(14,3)::text AS unidades
       FROM ventas v JOIN venta_renglones r ON r.tenant_id = v.tenant_id AND r.venta_id = v.id JOIN productos p ON p.id = r.producto_id
      WHERE v.cliente_id = $1 AND v.estado = 'cerrada' AND p.activo AND p.vendible
      GROUP BY r.producto_id HAVING sum(CASE WHEN v.comprobante = 'nota_credito' THEN -r.cantidad ELSE r.cantidad END) > 0
      ORDER BY sum(CASE WHEN v.comprobante = 'nota_credito' THEN -r.cantidad ELSE r.cantidad END) DESC, r.producto_id LIMIT 5`, [clienteId])).rows);
  if (top.length === 0) return [];
  const datos = new Map((await buscarProductosParaVenta(s, '', listaId, top.map((f) => f.producto_id))).map((p) => [p.id, p]));
  return top.flatMap((f) => { const p = datos.get(f.producto_id); return p ? [{ ...p, unidades: f.unidades }] : []; });
}

// ───────── Cerrar una venta ─────────
export interface ResultadoVenta { id: string; numero: number; total: string; comision: string; avisosStock: string[]; repetida: boolean }

async function siguienteNumero(c: PoolClient): Promise<number> {
  await c.query("SELECT pg_advisory_xact_lock(hashtext(app.tenant_id()::text || ':ventas'))");
  const r = await c.query<{ n: number }>('SELECT COALESCE(max(numero), 0) + 1 AS n FROM ventas');
  return r.rows[0]!.n;
}

export async function cerrarVenta(s: SesionActiva, entrada: unknown): Promise<ResultadoVenta> {
  exigir(s, 'ventas');
  const v = esquemaVenta.safeParse(entrada);
  if (!v.success) throw new ErrorDeUsuario(primerError(v.error));
  const d = v.data;
  return conTenant(s.tenantId, async (c) => {
    // Doble clic o reintento: la misma clave devuelve la venta ya cerrada, sin duplicar nada.
    const previa = await c.query<{ id: string; numero: number; total: string; comision: string }>('SELECT id, numero, total::text, comision::text FROM ventas WHERE clave = $1', [d.clave]);
    if (previa.rows[0]) return { ...previa.rows[0], avisosStock: [], repetida: true };

    // El comprobante tiene que corresponder a la condición fiscal del comercio (D-043): Factura A/B solo si discrimina IVA, Factura C solo si no.
    const condicion = await condicionDelComercio(c);
    if (!(comprobantesDeVenta(condicion) as string[]).includes(d.comprobante)) {
      throw new ErrorDeUsuario(discriminaIva(condicion)
        ? 'La Factura C es para comercios que no discriminan IVA: elegí Factura A o B (o cambiá la condición en Ajustes → Empresa)'
        : 'El comercio no discrimina IVA (Ajustes → Empresa): elegí Factura C, remito o sin comprobante');
    }

    // Si sale de una venta abierta, se bloquea para que dos personas no la cierren a la vez.
    if (d.abiertaId) {
      const ab = await c.query<{ estado: string }>('SELECT estado FROM ventas_abiertas WHERE id = $1 FOR UPDATE', [d.abiertaId]);
      if (!ab.rows[0]) throw new ErrorDeUsuario('La venta abierta no existe');
      if (ab.rows[0].estado !== 'abierta') throw new ErrorDeUsuario('Esa venta abierta ya fue cerrada o descartada por otra persona');
    }

    // El saldo se calcula sin los movimientos de la venta que se está editando (esa se anula en esta misma transacción).
    const cli = await c.query<{ activo: boolean; es_cf: boolean; cc: boolean | null; permite_revendedor: boolean; saldo: string }>(
      `SELECT c.activo, c.es_consumidor_final AS es_cf, k.cuenta_corriente AS cc, c.permite_revendedor,
              COALESCE((SELECT sum(m.importe) FROM cuenta_corriente_movimientos m WHERE m.cliente_id = c.id AND m.venta_id IS DISTINCT FROM $2::uuid), 0)::numeric(14,2)::text AS saldo
         FROM clientes c LEFT JOIN categorias_cliente k ON k.tenant_id = c.tenant_id AND k.id = c.categoria_id WHERE c.id = $1`, [d.clienteId, d.reemplazaVentaId]);
    if (!cli.rows[0] || !cli.rows[0].activo) throw new ErrorDeUsuario('El cliente no existe o está archivado');
    if (d.listaId) {
      const l = await c.query('SELECT 1 FROM listas_precios WHERE id = $1', [d.listaId]);
      if (l.rowCount === 0) throw new ErrorDeUsuario('La lista de precios no existe');
    }

    // Los productos del catálogo aportan su nombre e IVA reales; el ítem libre trae los suyos.
    const ids = [...new Set(d.renglones.map((r) => r.productoId).filter((x): x is string => x !== null))];
    const prods = new Map<string, { nombre: string; iva: number }>();
    if (ids.length) {
      const pr = await c.query<{ id: string; nombre: string; iva: string }>('SELECT id, nombre, iva::text FROM productos WHERE id = ANY($1::uuid[]) AND activo AND vendible', [ids]);
      for (const f of pr.rows) prods.set(f.id, { nombre: f.nombre, iva: Number(f.iva) });
      if (prods.size !== ids.length) throw new ErrorDeUsuario('Un producto no existe, está archivado o no se vende');
    }
    const lineas = d.renglones.map((r) => {
      const p = r.productoId ? prods.get(r.productoId)! : null;
      const descripcion = p ? p.nombre : r.descripcion;
      if (!descripcion) throw new ErrorDeUsuario('El ítem libre necesita una descripción');
      return { ...r, descripcion };   // la alícuota la elige el renglón (de entrada, la del producto): D-083
    });
    const entrada = lineas.map((r) => ({ cantidad: r.cantidad, precio: aCentavos(r.precio), descuentoPct: r.descuentoPct, iva: r.iva }));
    // Un solo descuento: por porcentaje o por total final. Si es por total, el porcentaje que se guarda es el equivalente (informativo).
    let calc;
    try {
      calc = calcularVenta(entrada, d.totalFinal !== null ? { totalFinal: aCentavos(d.totalFinal) } : d.descuentoTotalPct);
    } catch (e) {
      if (d.totalFinal !== null) throw new ErrorDeUsuario('El total final no es válido para estos productos');
      throw e;
    }
    // Por total final se guarda el porcentaje equivalente: negativo si es un recargo (D-091).
    const descuentoPctGuardado = d.totalFinal !== null ? (calc.subtotal > 0 ? Math.round((calc.descuentoTotal / calc.subtotal) * 10000) / 100 : 0) : d.descuentoTotalPct;
    if (descuentoPctGuardado < -999.99) throw new ErrorDeUsuario('El recargo no puede superar el 999 % del subtotal');

    // Forma de cobro: cuenta corriente, o uno o dos pagos (D-046), cada uno con su medio, su caja (abierta) y su comisión.
    type Pago = { medioId: string; caja: Awaited<ReturnType<typeof cajaEn>>; importe: number; comision: number };
    const pagos: Pago[] = [];
    const aRetirar = d.cobro.tipo === 'caja' && d.cobro.aRetirar;
    if (aRetirar) {
      // Crédito por mercadería a retirar (D-093): se cobra ahora y el total queda a favor del cliente; la mercadería sale después.
      if (cli.rows[0].es_cf) throw new ErrorDeUsuario('El crédito por mercadería a retirar queda en la cuenta del cliente: elegí o creá el cliente (no Consumidor Final)');
      if (lineas.some((r) => r.productoId)) throw new ErrorDeUsuario('El crédito por mercadería a retirar lleva ítems libres (por ejemplo «Almuerzo»): los productos se cargan en la venta del retiro, que descuenta el stock');
      if (d.revendedor) throw new ErrorDeUsuario('El crédito por mercadería a retirar no lleva revendedor: cargalo en la venta del retiro');
      if (calc.total <= 0) throw new ErrorDeUsuario('El crédito por mercadería a retirar tiene que ser mayor a $ 0');
    }
    if (d.cobro.tipo === 'cuenta_corriente') {
      // Sin cuenta corriente habilitada, igual se puede dejar en cuenta corriente lo que cubre su saldo a favor (el retiro de un crédito, D-093).
      const aFavor = -aCentavos(cli.rows[0].saldo);
      if (!cli.rows[0].cc && (cli.rows[0].es_cf || aFavor < calc.total)) {
        throw new ErrorDeUsuario(aFavor > 0 && !cli.rows[0].es_cf
          ? `La categoría de este cliente no tiene cuenta corriente habilitada y su saldo a favor (${formatearPesos(aFavor)}) no alcanza para esta venta`
          : 'La categoría de este cliente no tiene cuenta corriente habilitada');
      }
    } else {
      const pedidos: { medioPagoId: string; cajaId: string; importe: number }[] = [];
      if (d.cobro.segundo) {
        let partes: [number, number];
        try { partes = repartirCobro(calc.total, aCentavos(d.cobro.segundo.importe)); }
        catch (e) { throw new ErrorDeUsuario(e instanceof Error ? e.message : 'El 2.º pago es inválido'); }
        pedidos.push({ medioPagoId: d.cobro.medioPagoId, cajaId: d.cobro.cajaId, importe: partes[0] });
        pedidos.push({ medioPagoId: d.cobro.segundo.medioPagoId, cajaId: d.cobro.segundo.cajaId, importe: partes[1] });
        if (d.cobro.segundo.medioPagoId === d.cobro.medioPagoId && d.cobro.segundo.cajaId === d.cobro.cajaId) {
          throw new ErrorDeUsuario('Los 2 pagos tienen el mismo medio y la misma caja: cobralo como un solo pago');
        }
      } else {
        pedidos.push({ medioPagoId: d.cobro.medioPagoId, cajaId: d.cobro.cajaId, importe: calc.total });
      }
      for (const [i, x] of pedidos.entries()) {
        const cual = pedidos.length > 1 ? ` (${i + 1}.º pago)` : '';
        const m = await c.query<{ id: string; comision_pct: string; iva_comision: string }>(
          `SELECT m.id, m.comision_pct::text, m.iva_comision::text FROM medios_pago m
            WHERE m.id = $1 AND m.activo AND EXISTS (SELECT 1 FROM medio_pago_cajas x WHERE x.medio_id = m.id AND x.caja_id = $2)`,
          [x.medioPagoId, x.cajaId]);
        if (!m.rows[0]) throw new ErrorDeUsuario(`Ese medio de pago no está habilitado para esa caja${cual}`);
        const caja = await cajaEn(c, s, x.cajaId);
        if (!caja.turnoId) throw new ErrorDeUsuario(`La caja ${caja.nombre} está cerrada: abrila para cobrar`);
        pagos.push({ medioId: m.rows[0].id, caja, importe: x.importe, comision: comisionDeCobro(x.importe, Number(m.rows[0].comision_pct), Number(m.rows[0].iva_comision)) });
      }
    }
    const comision = pagos.reduce((a, p) => a + p.comision, 0);
    // Revendedor solo en clientes que lo permiten (D-075). Al editar una venta que ya lo tenía, se conserva aunque el cliente no esté tildado.
    if (d.revendedor && !cli.rows[0].permite_revendedor) {
      const yaLoTenia = d.reemplazaVentaId
        ? (await c.query('SELECT 1 FROM ventas WHERE id = $1 AND revendedor_id = $2', [d.reemplazaVentaId, d.revendedor.id])).rowCount !== 0
        : false;
      if (!yaLoTenia) throw new ErrorDeUsuario('Este cliente no permite revendedor: tildá «Permite revendedor» en su ficha');
    }
    const reventa = await revendedorDeVenta(c, d.revendedor);

    const numero = await siguienteNumero(c);
    // Edición de una venta cerrada: la vieja se anula (con sus movimientos inversos) y esta la reemplaza, en la misma transacción.
    let reemplazada: number | null = null;
    if (d.reemplazaVentaId) {
      const ant = await c.query<{ numero: number }>('SELECT numero FROM ventas WHERE id = $1', [d.reemplazaVentaId]);
      if (!ant.rows[0]) throw new ErrorDeUsuario('La venta que se quiere editar no existe');
      reemplazada = ant.rows[0].numero;
      await anularEnTransaccion(c, s, d.reemplazaVentaId, `Modificada: reemplazada por la venta N° ${numero}`);
    }
    const vr = await c.query<{ id: string }>(
      `INSERT INTO ventas (tenant_id, numero, estado, clave, cliente_id, comprobante, nro_comprobante, lista_id, fecha, descuento_pct, subtotal, descuento_total,
                           total, iva_incluido, en_cuenta_corriente, medio_pago_id, caja_id, comision, nota, usuario_id,
                           revendedor_id, revendedor_pct, revendedor_base, revendedor_acredita, a_retirar)
       VALUES (app.tenant_id(), $1, 'cerrada', $2, $3, $4, $5, $6, COALESCE($7::timestamptz, now()), $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23) RETURNING id`,
      [numero, d.clave, d.clienteId, d.comprobante, d.nroComprobante, d.listaId, d.fecha, descuentoPctGuardado, deCentavos(calc.subtotal), deCentavos(calc.descuentoTotal),
       deCentavos(calc.total), deCentavos(calc.ivaIncluido), d.cobro.tipo === 'cuenta_corriente', pagos[0]?.medioId ?? null, pagos[0]?.caja.id ?? null, deCentavos(comision), d.nota, s.usuarioId,
       reventa?.id ?? null, reventa?.pct ?? null, reventa?.base ?? null, reventa?.acredita ?? null, aRetirar],
    );
    const ventaId = vr.rows[0]!.id;
    if (d.abiertaId) {
      await c.query(`UPDATE ventas_abiertas SET estado = 'cerrada', venta_id = $2, cerrada_en = now(), modificada_por = $3, modificado_en = now() WHERE id = $1`, [d.abiertaId, ventaId, s.usuarioId]);
    }

    for (const [i, r] of lineas.entries()) {
      const k = calc.renglones[i]!;
      await c.query(
        `INSERT INTO venta_renglones (tenant_id, venta_id, orden, producto_id, descripcion, cantidad, precio, descuento_pct, iva, subtotal, total, iva_incluido)
         VALUES (app.tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [ventaId, i + 1, r.productoId, r.descripcion, r.cantidad, r.precio, r.descuentoPct, r.iva, deCentavos(k.subtotal), deCentavos(k.total), deCentavos(k.iva)],
      );
      // El stock baja por cada producto del catálogo (puede quedar negativo; se avisa abajo).
      if (r.productoId) {
        await c.query(
          `INSERT INTO stock_movimientos (tenant_id, producto_id, tipo, cantidad, concepto, usuario_id, venta_id)
           VALUES (app.tenant_id(), $1, 'venta', $2, $3, $4, $5)`,
          [r.productoId, '-' + r.cantidad, `Venta N° ${numero}`, s.usuarioId, ventaId],
        );
      }
    }

    for (const [i, p] of pagos.entries()) {
      await c.query(
        `INSERT INTO venta_pagos (tenant_id, venta_id, orden, medio_pago_id, caja_id, importe, comision) VALUES (app.tenant_id(), $1, $2, $3, $4, $5, $6)`,
        [ventaId, i + 1, p.medioId, p.caja.id, deCentavos(p.importe), deCentavos(p.comision)]);
    }
    if (pagos.length && calc.total > 0) { // una venta de $0 (todo descontado) no mueve la caja
      const fecha = d.fecha;
      for (const [i, p] of pagos.entries()) {
        const cual = pagos.length > 1 ? ` (${i + 1}.º pago)` : '';
        await c.query(
          `INSERT INTO caja_movimientos (tenant_id, caja_id, turno_id, tipo, importe, concepto, usuario_id, venta_id, fecha)
           VALUES (app.tenant_id(), $1, $2, 'cobro_venta', $3, $4, $5, $6, COALESCE($7::timestamptz, now()))`,
          [p.caja.id, p.caja.turnoId, deCentavos(p.importe), `Venta N° ${numero}${cual}`, s.usuarioId, ventaId, fecha],
        );
        if (p.comision > 0) {
          await c.query(
            `INSERT INTO caja_movimientos (tenant_id, caja_id, turno_id, tipo, importe, concepto, usuario_id, venta_id, fecha)
             VALUES (app.tenant_id(), $1, $2, 'comision_venta', $3, $4, $5, $6, COALESCE($7::timestamptz, now()))`,
            [p.caja.id, p.caja.turnoId, deCentavos(-p.comision), `Comisión venta N° ${numero}${cual}`, s.usuarioId, ventaId, fecha],
          );
        }
      }
    } else if (calc.total > 0) {
      await c.query(
        `INSERT INTO cuenta_corriente_movimientos (tenant_id, cliente_id, tipo, importe, concepto, usuario_id, venta_id)
         VALUES (app.tenant_id(), $1, 'venta', $2, $3, $4, $5)`,
        [d.clienteId, deCentavos(calc.total), `Venta N° ${numero}`, s.usuarioId, ventaId],
      );
    }
    // Lo cobrado queda a favor del cliente hasta que retire la mercadería (D-093): la caja ya lo recibió una sola vez, arriba.
    if (aRetirar) {
      await c.query(
        `INSERT INTO cuenta_corriente_movimientos (tenant_id, cliente_id, tipo, importe, concepto, usuario_id, venta_id)
         VALUES (app.tenant_id(), $1, 'credito_a_retirar', $2, $3, $4, $5)`,
        [d.clienteId, deCentavos(-calc.total), `Crédito por mercadería a retirar · Venta N° ${numero}`, s.usuarioId, ventaId],
      );
    }

    // Comisión del revendedor (D-047): si se acredita al vender, o si la venta se cobró en caja, queda acreditada ahora.
    if (reventa) await sincronizarComision(c, s, ventaId, '');

    const neg = ids.length
      ? await c.query<{ nombre: string }>(
          `SELECT p.nombre FROM productos p WHERE p.id = ANY($1::uuid[])
             AND (SELECT COALESCE(sum(sm.cantidad), 0) FROM stock_movimientos sm WHERE sm.producto_id = p.id) < 0 ORDER BY lower(p.nombre)`, [ids])
      : { rows: [] as { nombre: string }[] };

    await auditar(c, s.usuarioId, 'cerrar', 'venta', { numero, cliente: d.clienteId, total: deCentavos(calc.total), comprobante: d.comprobante, cobro: d.cobro.tipo, pagos: pagos.length, reemplaza: reemplazada, revendedor: reventa?.id ?? null, aRetirar }, { entidadId: ventaId });
    return { id: ventaId, numero, total: deCentavos(calc.total), comision: deCentavos(comision), avisosStock: neg.rows.map((f) => f.nombre), repetida: false };
  });
}

// ───────── Consultas ─────────
export interface FilaVenta { id: string; numero: number; fecha: Date; cliente: string; comprobante: string; total: string; estado: string; cobro: string }

export async function listarVentas(s: SesionActiva, f: { q?: string; limite?: number } = {}): Promise<FilaVenta[]> {
  exigir(s, 'ventas');
  const params: unknown[] = [];
  const cond = terminosDeBusqueda(f.q ?? '').map((t) => {
    params.push('%' + escaparLike(t) + '%');
    return `unaccent(lower(c.nombre || ' ' || v.numero::text || ' ' || coalesce(v.nro_comprobante,''))) LIKE $${params.length} ESCAPE '\\'`;
  });
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query(
      `SELECT v.id, v.numero, v.fecha, c.nombre AS cliente, v.comprobante, v.total::text, v.estado,
              CASE WHEN v.en_cuenta_corriente THEN 'Cuenta corriente' ELSE COALESCE(m.nombre, '') || ' · ' || COALESCE(k.nombre, '') END AS cobro,
              (SELECT json_agg(json_build_object('medio', pm.nombre, 'caja', pk.nombre, 'importe', p.importe::text, 'comision', p.comision::text) ORDER BY p.orden)
                 FROM venta_pagos p JOIN medios_pago pm ON pm.id = p.medio_pago_id JOIN cajas pk ON pk.id = p.caja_id WHERE p.venta_id = v.id) AS pagos
         FROM ventas v JOIN clientes c ON c.id = v.cliente_id LEFT JOIN medios_pago m ON m.id = v.medio_pago_id LEFT JOIN cajas k ON k.id = v.caja_id
        ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY v.numero DESC LIMIT ${Math.min(Math.max(f.limite ?? 10, 1), 200)}`,
      params,
    );
    return r.rows.map((x) => ({ id: x.id, numero: x.numero, fecha: x.fecha, cliente: x.cliente, comprobante: x.comprobante, total: x.total, estado: x.estado, cobro: textoCobro(x.cobro, x.pagos) }));
  });
}

export interface PagoVenta { medio: string; caja: string; importe: string; comision: string }
const pagosDe = (x: unknown): PagoVenta[] => (Array.isArray(x) ? (x as PagoVenta[]) : []);
/** «Efectivo · Caja» con un pago; con 2 medios (D-046), cada uno con su importe: «Efectivo · Caja $ 1.000,00 + Tarjeta · Banco $ 500,00». */
function textoCobro(base: string, pagos: unknown): string {
  const L = pagosDe(pagos);
  if (L.length < 2) return base;
  return L.map((p) => `${p.medio} · ${p.caja} ${formatearPesos(aCentavos(p.importe))}`).join(' + ');
}

export interface DetalleVenta extends FilaVenta {
  /** Los pagos de la venta (uno o dos), vacío si quedó en cuenta corriente. */
  pagos: PagoVenta[];
  nroComprobante: string | null; subtotal: string; descuentoTotal: string; descuentoPct: string; ivaIncluido: string; comision: string; nota: string | null; usuario: string | null;
  clienteId: string; lista: string | null; motivoAnulacion: string | null; anuladaEn: Date | null;
  origen: { id: string; numero: number } | null; notasCredito: { id: string; numero: number; total: string }[];
  /** Revendedor que hizo la venta (D-047): su %, sobre qué y la comisión acreditada hasta hoy en su cuenta corriente. */
  revendedor: { id: string; nombre: string; pct: string; base: string; acredita: string; acreditada: string } | null;
  /** Recibos imputados a esta venta (también los anulados, marcados) y lo que falta cobrar si quedó en cuenta corriente. */
  recibos: { id: string; numero: number; fecha: Date; importe: string; estado: string; cobro: string }[];
  enCuentaCorriente: boolean; pendienteDeCobro: string | null;
  /** Crédito por mercadería a retirar (D-093): se cobró y el total quedó a favor del cliente. */
  aRetirar: boolean;
  renglones: { descripcion: string; cantidad: string; precio: string; descuentoPct: string; iva: string; total: string; ivaIncluido: string }[];
}

export async function obtenerVenta(s: SesionActiva, id: string): Promise<DetalleVenta | null> {
  exigir(s, 'ventas');
  if (!UUID.test(id)) return null;
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query(
      `SELECT v.*, v.total::text AS total_t, v.subtotal::text AS subtotal_t, v.descuento_total::text AS dtotal_t, v.descuento_pct::text AS dpct_t, v.iva_incluido::text AS iva_t, v.comision::text AS com_t,
              c.nombre AS cliente, u.nombre AS usuario, l.nombre AS lista, rv.nombre AS revendedor, v.revendedor_pct::text AS rpct_t,
              COALESCE((SELECT sum(x.importe) FROM cuenta_corriente_movimientos x WHERE x.venta_id = v.id AND x.proveedor_id = v.revendedor_id), 0)::text AS racreditada,
              CASE WHEN v.en_cuenta_corriente THEN 'Cuenta corriente' ELSE COALESCE(m.nombre, '') || ' · ' || COALESCE(k.nombre, '') END AS cobro,
              (SELECT json_agg(json_build_object('medio', pm.nombre, 'caja', pk.nombre, 'importe', p.importe::text, 'comision', p.comision::text) ORDER BY p.orden)
                 FROM venta_pagos p JOIN medios_pago pm ON pm.id = p.medio_pago_id JOIN cajas pk ON pk.id = p.caja_id WHERE p.venta_id = v.id) AS pagos
         FROM ventas v JOIN clientes c ON c.id = v.cliente_id LEFT JOIN usuarios u ON u.id = v.usuario_id LEFT JOIN listas_precios l ON l.id = v.lista_id
         LEFT JOIN medios_pago m ON m.id = v.medio_pago_id LEFT JOIN cajas k ON k.id = v.caja_id LEFT JOIN proveedores rv ON rv.id = v.revendedor_id WHERE v.id = $1`, [id]);
    const f = r.rows[0];
    if (!f) return null;
    const rg = await c.query(
      `SELECT descripcion, cantidad::text, precio::text, descuento_pct::text, iva::text, total::text, iva_incluido::text FROM venta_renglones WHERE venta_id = $1 ORDER BY orden`, [id]);
    const origen = f.venta_origen_id ? (await c.query<{ id: string; numero: number }>('SELECT id, numero FROM ventas WHERE id = $1', [f.venta_origen_id])).rows[0] ?? null : null;
    const ncs = await c.query<{ id: string; numero: number; total: string }>("SELECT id, numero, total::text FROM ventas WHERE venta_origen_id = $1 AND estado = 'cerrada' ORDER BY numero", [id]);
    const rc = await c.query<{ id: string; numero: number; fecha: Date; importe: string; estado: string; cobro: string }>(
      `SELECT r.id, r.numero, r.fecha, r.importe::text, r.estado, COALESCE(m.nombre, '') || ' · ' || COALESCE(k.nombre, '') AS cobro
         FROM recibos r LEFT JOIN medios_pago m ON m.id = r.medio_pago_id LEFT JOIN cajas k ON k.id = r.caja_id WHERE r.venta_id = $1 ORDER BY r.numero`, [id]);
    const cobrado = rc.rows.filter((x) => x.estado === 'cerrado').reduce((a, x) => a + aCentavos(x.importe), 0);
    const devuelto = ncs.rows.reduce((a, x) => a + aCentavos(x.total), 0);
    return {
      origen, notasCredito: ncs.rows, recibos: rc.rows, enCuentaCorriente: f.en_cuenta_corriente, aRetirar: f.a_retirar === true,
      pendienteDeCobro: f.en_cuenta_corriente && f.estado === 'cerrada' && f.comprobante !== 'nota_credito' ? deCentavos(Math.max(0, aCentavos(f.total_t) - devuelto - cobrado)) : null,
      revendedor: f.revendedor_id ? { id: f.revendedor_id, nombre: f.revendedor, pct: f.rpct_t, base: f.revendedor_base, acredita: f.revendedor_acredita, acreditada: f.racreditada } : null,
      id: f.id, numero: f.numero, fecha: f.fecha, cliente: f.cliente, clienteId: f.cliente_id, comprobante: f.comprobante, total: f.total_t, estado: f.estado, cobro: textoCobro(f.cobro, f.pagos), pagos: pagosDe(f.pagos),
      nroComprobante: f.nro_comprobante, subtotal: f.subtotal_t, descuentoTotal: f.dtotal_t, descuentoPct: f.dpct_t, ivaIncluido: f.iva_t, comision: f.com_t, nota: f.nota, usuario: f.usuario, lista: f.lista, motivoAnulacion: f.motivo_anulacion, anuladaEn: f.anulada_en,
      renglones: rg.rows.map((x) => ({ descripcion: x.descripcion, cantidad: x.cantidad, precio: x.precio, descuentoPct: x.descuento_pct, iva: x.iva, total: x.total, ivaIncluido: x.iva_incluido })),
    };
  });
}

// ───────── Anular una venta ─────────
/** Anula una venta cerrada. No borra nada: genera el movimiento inverso de cada movimiento de caja, de stock y de cuenta corriente
 *  que dejó la venta (cada uno referencia al original) y marca la venta como anulada con quién, cuándo y por qué. Todo o nada. */
export async function anularVenta(s: SesionActiva, id: string, motivo: string): Promise<void> {
  exigir(s, 'ventas');
  const m = String(motivo ?? '').trim();
  if (m.length < 3) throw new ErrorDeUsuario('Indicá el motivo de la anulación');
  if (m.length > 200) throw new ErrorDeUsuario('El motivo es demasiado largo (máximo 200 caracteres)');
  if (!UUID.test(id)) throw new ErrorDeUsuario('La venta no existe');
  await conTenant(s.tenantId, (c) => anularEnTransaccion(c, s, id, m));
}

/** El cuerpo de la anulación, para poder hacerla dentro de otra transacción (editar una venta = anular la vieja + crear la nueva, todo o nada). */
async function anularEnTransaccion(c: PoolClient, s: SesionActiva, id: string, m: string): Promise<void> {
  const v = await c.query<{ numero: number; estado: string; comprobante: string; origen: string | null }>('SELECT numero, estado, comprobante, venta_origen_id AS origen FROM ventas WHERE id = $1 FOR UPDATE', [id]);
  const venta = v.rows[0];
  if (!venta) throw new ErrorDeUsuario('La venta no existe');
  if (venta.estado === 'anulada') throw new ErrorDeUsuario('La venta ya está anulada');
  if (venta.estado !== 'cerrada') throw new ErrorDeUsuario('Solo se anulan ventas cerradas');
  const fiscal = await bloqueoFiscal(c, id); // D-064: lo emitido en ARCA se corrige con nota de crédito
  if (fiscal) throw new ErrorDeUsuario(fiscal);
  const esNota = venta.comprobante === 'nota_credito';
  if (!esNota) {
    const nc = await c.query<{ numero: number }>("SELECT numero FROM ventas WHERE venta_origen_id = $1 AND estado = 'cerrada' ORDER BY numero LIMIT 1", [id]);
    if (nc.rows[0]) throw new ErrorDeUsuario(`Esta venta tiene la nota de crédito N° ${nc.rows[0].numero}: anulala primero`);
  }
  const concepto = `${esNota ? 'Anulación nota de crédito' : 'Anulación venta'} N° ${venta.numero}`;
  // Una reversión de caja se permite aunque la caja ya esté cerrada (queda en el libro, sin turno).
  await c.query(
    `INSERT INTO caja_movimientos (tenant_id, caja_id, turno_id, tipo, importe, concepto, revierte_id, usuario_id, venta_id)
     SELECT app.tenant_id(), caja_id, NULL, 'reversion', -importe, $2, id, $3, venta_id FROM caja_movimientos
      WHERE venta_id = $1 AND NOT EXISTS (SELECT 1 FROM caja_movimientos x WHERE x.revierte_id = caja_movimientos.id) AND tipo IN ('cobro_venta', 'comision_venta', 'devolucion_venta') ORDER BY id`, [id, concepto, s.usuarioId]);
  await c.query(
    `INSERT INTO stock_movimientos (tenant_id, producto_id, tipo, cantidad, concepto, revierte_id, usuario_id, venta_id)
     SELECT app.tenant_id(), producto_id, 'reversion', -cantidad, $2, id, $3, venta_id FROM stock_movimientos
      WHERE venta_id = $1 AND NOT EXISTS (SELECT 1 FROM stock_movimientos x WHERE x.revierte_id = stock_movimientos.id) AND tipo IN ('venta', 'devolucion_venta') ORDER BY id`, [id, concepto, s.usuarioId]);
  await c.query(
    `INSERT INTO cuenta_corriente_movimientos (tenant_id, cliente_id, proveedor_id, tipo, importe, concepto, revierte_id, usuario_id, venta_id)
     SELECT app.tenant_id(), cliente_id, proveedor_id, 'reversion', -importe, $2, id, $3, venta_id FROM cuenta_corriente_movimientos
      WHERE venta_id = $1 AND NOT EXISTS (SELECT 1 FROM cuenta_corriente_movimientos x WHERE x.revierte_id = cuenta_corriente_movimientos.id) AND tipo IN ('venta', 'nota_credito', 'comision_revendedor', 'credito_a_retirar') ORDER BY id`, [id, concepto, s.usuarioId]);
  await c.query(`UPDATE ventas SET estado = 'anulada', anulada_en = now(), anulada_por = $2, motivo_anulacion = $3 WHERE id = $1`, [id, s.usuarioId, m]);
  // Si se anula una nota de crédito, al revendedor de la venta de origen le vuelve a corresponder esa parte (D-047).
  if (esNota && venta.origen) await sincronizarComision(c, s, venta.origen, concepto);
  await auditar(c, s.usuarioId, 'anular', esNota ? 'nota_credito' : 'venta', { numero: venta.numero, motivo: m }, { entidadId: id, antes: { estado: 'cerrada' } });
}

// ───────── Nota de crédito (devolución de una venta) ─────────
export interface DatosParaNotaCredito {
  venta: { id: string; numero: number; clienteId: string; cliente: string; descuentoPct: string; total: string };
  renglones: { id: string; descripcion: string; cantidad: string; disponible: string; precio: string; descuentoPct: string; iva: string }[];
  /** true si ya se devolvió algo de esta venta (la devolución total exacta solo vale la primera vez). */
  conDevoluciones: boolean;
  cuentaCorriente: boolean;
}

/** Lo que hace falta para armar la nota de crédito de una venta cerrada: sus renglones con lo que todavía se puede devolver. */
export async function datosParaNotaCredito(s: SesionActiva, ventaId: string): Promise<DatosParaNotaCredito | null> {
  exigir(s, 'ventas');
  if (!UUID.test(ventaId)) return null;
  return conTenant(s.tenantId, async (c) => {
    const v = await c.query(
      `SELECT v.id, v.numero, v.cliente_id, c.nombre AS cliente, v.descuento_pct::text, v.total::text, COALESCE(k.cuenta_corriente, false) AS cc, c.es_consumidor_final AS cf, v.a_retirar
         FROM ventas v JOIN clientes c ON c.id = v.cliente_id LEFT JOIN categorias_cliente k ON k.tenant_id = c.tenant_id AND k.id = c.categoria_id
        WHERE v.id = $1 AND v.estado = 'cerrada' AND v.comprobante <> 'nota_credito'`, [ventaId]);
    const f = v.rows[0];
    if (!f) return null;
    const r = await c.query(
      `SELECT r.id::text, r.descripcion, r.cantidad::text, r.precio::text, r.descuento_pct::text, r.iva::text,
              (r.cantidad - COALESCE((SELECT sum(x.cantidad) FROM venta_renglones x JOIN ventas nv ON nv.id = x.venta_id AND nv.estado = 'cerrada' WHERE x.renglon_origen_id = r.id), 0))::text AS disponible
         FROM venta_renglones r WHERE r.venta_id = $1 ORDER BY r.orden`, [ventaId]);
    const renglones = r.rows.map((x) => ({ id: x.id, descripcion: x.descripcion, cantidad: x.cantidad, disponible: x.disponible, precio: x.precio, descuentoPct: x.descuento_pct, iva: x.iva }));
    return {
      venta: { id: f.id, numero: f.numero, clienteId: f.cliente_id, cliente: f.cliente, descuentoPct: f.descuento_pct, total: f.total },
      renglones, conDevoluciones: renglones.some((x) => Number(x.disponible) !== Number(x.cantidad)), cuentaCorriente: f.cc && !f.cf && !f.a_retirar, // la de un crédito a retirar devuelve desde una caja (D-093)
    };
  });
}

export interface ResultadoNotaCredito { id: string; numero: number; total: string; repetida: boolean }
const milesimas = (n: string) => Math.round(Number(n) * 1000);

/** Emite la nota de crédito de una venta cerrada: devuelve stock, devuelve la plata (caja, sin comisión) o baja la deuda del cliente.
 *  Los precios, descuentos e IVA salen de la venta original. No se puede devolver más de lo vendido (descontando devoluciones anteriores). */
export async function emitirNotaCredito(s: SesionActiva, entrada: unknown): Promise<ResultadoNotaCredito> {
  exigir(s, 'ventas');
  const v = esquemaNotaCredito.safeParse(entrada);
  if (!v.success) throw new ErrorDeUsuario(primerError(v.error));
  const d = v.data;
  if (new Set(d.renglones.map((r) => r.renglonOrigenId)).size !== d.renglones.length) throw new ErrorDeUsuario('Un producto está repetido en la devolución');
  return conTenant(s.tenantId, async (c) => {
    const previa = await c.query<{ id: string; numero: number; total: string }>('SELECT id, numero, total::text FROM ventas WHERE clave = $1', [d.clave]);
    if (previa.rows[0]) return { ...previa.rows[0], repetida: true };

    // Se bloquea la venta de origen: dos devoluciones a la vez no pueden pasarse del total vendido.
    const o = await c.query<{ id: string; numero: number; estado: string; comprobante: string; cliente_id: string; descuento_pct: string; total: string; a_retirar: boolean }>(
      'SELECT id, numero, estado, comprobante, cliente_id, descuento_pct::text, total::text, a_retirar FROM ventas WHERE id = $1 FOR UPDATE', [d.ventaOrigenId]);
    const origen = o.rows[0];
    if (!origen) throw new ErrorDeUsuario('La venta de origen no existe');
    if (origen.estado !== 'cerrada') throw new ErrorDeUsuario('Solo se hace nota de crédito de ventas cerradas (no anuladas)');
    if (origen.comprobante === 'nota_credito') throw new ErrorDeUsuario('No se hace una nota de crédito de otra nota de crédito');
    // La nota de crédito de un crédito a retirar (D-093) devuelve la plata y cancela esa parte del saldo a favor.
    if (origen.a_retirar && d.cobro.tipo !== 'caja') throw new ErrorDeUsuario('Es un crédito por mercadería a retirar: la nota de crédito devuelve el dinero desde una caja y descuenta ese crédito');

    const rg = await c.query<{ id: string; orden: number; producto_id: string | null; descripcion: string; cantidad: string; precio: string; descuento_pct: string; iva: string; disponible: string }>(
      `SELECT r.id::text, r.orden, r.producto_id, r.descripcion, r.cantidad::text, r.precio::text, r.descuento_pct::text, r.iva::text,
              (r.cantidad - COALESCE((SELECT sum(x.cantidad) FROM venta_renglones x JOIN ventas nv ON nv.id = x.venta_id AND nv.estado = 'cerrada' WHERE x.renglon_origen_id = r.id), 0))::text AS disponible
         FROM venta_renglones r WHERE r.venta_id = $1 ORDER BY r.orden`, [origen.id]);
    const porId = new Map(rg.rows.map((x) => [x.id, x]));
    const lineas = d.renglones.map((r) => {
      const o2 = porId.get(r.renglonOrigenId);
      if (!o2) throw new ErrorDeUsuario('Un renglón no pertenece a esa venta');
      if (milesimas(r.cantidad) > milesimas(o2.disponible)) {
        throw new ErrorDeUsuario(`No se puede devolver más de lo vendido: de "${o2.descripcion}" quedan ${o2.disponible} por devolver`);
      }
      return { ...o2, devuelve: r.cantidad };
    });

    const cli = await c.query<{ cc: boolean | null; cf: boolean }>(
      `SELECT k.cuenta_corriente AS cc, c.es_consumidor_final AS cf FROM clientes c LEFT JOIN categorias_cliente k ON k.tenant_id = c.tenant_id AND k.id = c.categoria_id WHERE c.id = $1`, [origen.cliente_id]);

    // Devolución total y exacta (todo lo vendido, sin devoluciones previas): se devuelve exactamente lo cobrado, sin diferencias de centavos por redondeo del descuento.
    const esTotal = lineas.length === rg.rows.length && lineas.every((l) => milesimas(l.devuelve) === milesimas(l.cantidad) && milesimas(l.disponible) === milesimas(l.cantidad));
    const calc = calcularVenta(
      lineas.map((l) => ({ cantidad: l.devuelve, precio: aCentavos(l.precio), descuentoPct: Number(l.descuento_pct), iva: Number(l.iva) })),
      esTotal ? { totalFinal: aCentavos(origen.total) } : Number(origen.descuento_pct),
    );

    return registrarNotaCredito(c, s, {
      clienteId: origen.cliente_id, cli: cli.rows[0], origen: { id: origen.id, numero: origen.numero }, d, calc, aRetirar: origen.a_retirar,
      lineas: lineas.map((l) => ({ productoId: l.producto_id, descripcion: l.descripcion, cantidad: l.devuelve, precio: l.precio, descuentoPct: l.descuento_pct, iva: l.iva, renglonOrigenId: l.id })),
    });
  });
}

interface DatosRegistro {
  clienteId: string;
  cli: { cc: boolean | null; cf: boolean } | undefined;
  origen: { id: string; numero: number } | null;
  d: { clave: string; fecha: string | null; nota: string | null; cobro: { tipo: 'caja'; medioPagoId: string; cajaId: string } | { tipo: 'cuenta_corriente' } };
  calc: ReturnType<typeof calcularVenta>;
  /** La venta de origen es un crédito por mercadería a retirar (D-093). */
  aRetirar?: boolean;
  lineas: { productoId: string | null; descripcion: string; cantidad: string; precio: string; descuentoPct: string; iva: string; renglonOrigenId: string | null }[];
}

/** Lo que tienen en común las dos notas de crédito (con venta de origen y libre): la nota, sus renglones, el stock que vuelve y la plata que se devuelve. */
async function registrarNotaCredito(c: PoolClient, s: SesionActiva, p: DatosRegistro): Promise<ResultadoNotaCredito> {
  const { d, calc, origen, lineas } = p;
  let cajaDestino: Awaited<ReturnType<typeof cajaEn>> | null = null;
  let medioId: string | null = null;
  if (d.cobro.tipo === 'cuenta_corriente') {
    if (!p.cli?.cc || p.cli.cf) throw new ErrorDeUsuario('La categoría de este cliente no tiene cuenta corriente habilitada');
  } else {
    const m = await c.query<{ id: string }>(
      `SELECT m.id FROM medios_pago m WHERE m.id = $1 AND m.activo AND EXISTS (SELECT 1 FROM medio_pago_cajas x WHERE x.medio_id = m.id AND x.caja_id = $2)`,
      [d.cobro.medioPagoId, d.cobro.cajaId]);
    if (!m.rows[0]) throw new ErrorDeUsuario('Ese medio de pago no está habilitado para esa caja');
    medioId = m.rows[0].id;
    cajaDestino = await cajaEn(c, s, d.cobro.cajaId);
    if (!cajaDestino.turnoId) throw new ErrorDeUsuario(`La caja ${cajaDestino.nombre} está cerrada: abrila para devolver el dinero`);
  }

  const numero = await siguienteNumero(c);
  const ref = origen ? ` (venta N° ${origen.numero})` : '';
  const pct = calc.subtotal > 0 ? Math.round((calc.descuentoTotal / calc.subtotal) * 10000) / 100 : 0;
  const vr = await c.query<{ id: string }>(
    `INSERT INTO ventas (tenant_id, numero, estado, clave, cliente_id, comprobante, fecha, descuento_pct, subtotal, descuento_total, total, iva_incluido,
                         en_cuenta_corriente, medio_pago_id, caja_id, comision, nota, usuario_id, venta_origen_id, a_retirar)
     VALUES (app.tenant_id(), $1, 'cerrada', $2, $3, 'nota_credito', COALESCE($4::timestamptz, now()), $5, $6, $7, $8, $9, $10, $11, $12, 0, $13, $14, $15, $16) RETURNING id`,
    [numero, d.clave, p.clienteId, d.fecha, pct, deCentavos(calc.subtotal), deCentavos(calc.descuentoTotal), deCentavos(calc.total), deCentavos(calc.ivaIncluido),
     d.cobro.tipo === 'cuenta_corriente', medioId, cajaDestino?.id ?? null, d.nota, s.usuarioId, origen?.id ?? null, p.aRetirar === true],
  );
  const ncId = vr.rows[0]!.id;
  if (cajaDestino && medioId) {
    await c.query(`INSERT INTO venta_pagos (tenant_id, venta_id, orden, medio_pago_id, caja_id, importe, comision) VALUES (app.tenant_id(), $1, 1, $2, $3, $4, 0)`,
      [ncId, medioId, cajaDestino.id, deCentavos(calc.total)]);
  }
  for (const [i, l] of lineas.entries()) {
    const k = calc.renglones[i]!;
    await c.query(
      `INSERT INTO venta_renglones (tenant_id, venta_id, orden, producto_id, descripcion, cantidad, precio, descuento_pct, iva, subtotal, total, iva_incluido, renglon_origen_id)
       VALUES (app.tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [ncId, i + 1, l.productoId, l.descripcion, l.cantidad, l.precio, l.descuentoPct, l.iva, deCentavos(k.subtotal), deCentavos(k.total), deCentavos(k.iva), l.renglonOrigenId],
    );
    if (l.productoId) {
      await c.query(
        `INSERT INTO stock_movimientos (tenant_id, producto_id, tipo, cantidad, concepto, usuario_id, venta_id)
         VALUES (app.tenant_id(), $1, 'devolucion_venta', $2, $3, $4, $5)`,
        [l.productoId, l.cantidad, `Nota de crédito N° ${numero}`, s.usuarioId, ncId],
      );
    }
  }
  if (calc.total > 0) { // una nota de $0 no mueve plata
    if (cajaDestino) {
      await c.query(
        `INSERT INTO caja_movimientos (tenant_id, caja_id, turno_id, tipo, importe, concepto, usuario_id, venta_id, fecha)
         VALUES (app.tenant_id(), $1, $2, 'devolucion_venta', $3, $4, $5, $6, COALESCE($7::timestamptz, now()))`,
        [cajaDestino.id, cajaDestino.turnoId, deCentavos(-calc.total), `Nota de crédito N° ${numero}${ref}`, s.usuarioId, ncId, d.fecha],
      );
    } else {
      await c.query(
        `INSERT INTO cuenta_corriente_movimientos (tenant_id, cliente_id, tipo, importe, concepto, usuario_id, venta_id)
         VALUES (app.tenant_id(), $1, 'nota_credito', $2, $3, $4, $5)`,
        [p.clienteId, deCentavos(-calc.total), `Nota de crédito N° ${numero}${ref}`, s.usuarioId, ncId],
      );
    }
    // Lo devuelto de un crédito a retirar deja de estar a favor del cliente (D-093).
    if (p.aRetirar) {
      await c.query(
        `INSERT INTO cuenta_corriente_movimientos (tenant_id, cliente_id, tipo, importe, concepto, usuario_id, venta_id)
         VALUES (app.tenant_id(), $1, 'credito_a_retirar', $2, $3, $4, $5)`,
        [p.clienteId, deCentavos(calc.total), `Devolución del crédito a retirar · Nota de crédito N° ${numero}${ref}`, s.usuarioId, ncId],
      );
    }
  }
  // Lo devuelto deja de comisionar: al revendedor de la venta de origen se le descuenta la parte (D-047).
  if (origen) await sincronizarComision(c, s, origen.id, `nota de crédito N° ${numero}`);
  await auditar(c, s.usuarioId, 'emitir', 'nota_credito', { numero, origen: origen?.numero ?? null, total: deCentavos(calc.total), cobro: d.cobro.tipo }, { entidadId: ncId });
  return { id: ncId, numero, total: deCentavos(calc.total), repetida: false };

}

/** Nota de crédito sin venta de origen: quien la emite elige el cliente, los productos y el precio que se devuelve (no hay tope contra una venta anterior).
 *  Igual que la otra: el stock vuelve y la plata sale de una caja (sin comisión) o baja la deuda del cliente. */
export async function emitirNotaCreditoLibre(s: SesionActiva, entrada: unknown): Promise<ResultadoNotaCredito> {
  exigir(s, 'ventas');
  const v = esquemaNotaCreditoLibre.safeParse(entrada);
  if (!v.success) throw new ErrorDeUsuario(primerError(v.error));
  const d = v.data;
  return conTenant(s.tenantId, async (c) => {
    const previa = await c.query<{ id: string; numero: number; total: string }>('SELECT id, numero, total::text FROM ventas WHERE clave = $1', [d.clave]);
    if (previa.rows[0]) return { ...previa.rows[0], repetida: true };

    const cli = await c.query<{ cc: boolean | null; cf: boolean }>(
      `SELECT k.cuenta_corriente AS cc, c.es_consumidor_final AS cf FROM clientes c LEFT JOIN categorias_cliente k ON k.tenant_id = c.tenant_id AND k.id = c.categoria_id WHERE c.id = $1 AND c.activo`, [d.clienteId]);
    if (!cli.rows[0]) throw new ErrorDeUsuario('El cliente no existe o está archivado');

    const ids = [...new Set(d.renglones.map((r) => r.productoId).filter((x): x is string => x !== null))];
    const prods = new Map<string, string>();
    if (ids.length) {
      const pr = await c.query<{ id: string; nombre: string }>('SELECT id, nombre FROM productos WHERE id = ANY($1::uuid[])', [ids]);
      for (const f of pr.rows) prods.set(f.id, f.nombre);
      if (prods.size !== ids.length) throw new ErrorDeUsuario('Un producto no existe');
    }
    const lineas = d.renglones.map((r) => {
      const descripcion = r.productoId ? prods.get(r.productoId)! : r.descripcion;
      if (!descripcion) throw new ErrorDeUsuario('El ítem libre necesita una descripción');
      return { productoId: r.productoId, descripcion, cantidad: r.cantidad, precio: r.precio, descuentoPct: String(r.descuentoPct), iva: String(r.iva), renglonOrigenId: null };
    });
    const calc = calcularVenta(lineas.map((l) => ({ cantidad: l.cantidad, precio: aCentavos(l.precio), descuentoPct: Number(l.descuentoPct), iva: Number(l.iva) })), 0);
    return registrarNotaCredito(c, s, { clienteId: d.clienteId, cli: cli.rows[0], origen: null, d, calc, lineas });
  });
}

// ───────── Separar como recibo (D-052) ─────────
export interface ResultadoSeparar { ventaId: string; numero: number; recibos: { id: string; numero: number }[] }

/**
 * Una venta cobrada en caja pasa a cuenta corriente y su cobro queda como recibo imputado a ella, para poder darle al cliente
 * el comprobante del pago. Todo en una transacción: la venta original se anula (movimientos inversos de caja y stock), se rehace
 * igual pero en cuenta corriente con número nuevo, y cada pago se registra como recibo con su medio, caja y la misma comisión.
 * El neto de la caja, el stock y el saldo del cliente quedan como estaban.
 */
export async function separarComoRecibo(s: SesionActiva, ventaId: string): Promise<ResultadoSeparar> {
  exigir(s, 'ventas');
  exigir(s, 'clientes');
  if (!UUID.test(ventaId)) throw new ErrorDeUsuario('La venta no existe');
  return conTenant(s.tenantId, async (c) => {
    const v = await c.query<{ numero: number; estado: string; comprobante: string; cc: boolean; total: string; fecha: Date; cliente_id: string; es_cf: boolean; activo: boolean; a_retirar: boolean }>(
      `SELECT v.numero, v.estado, v.comprobante, v.en_cuenta_corriente AS cc, v.total::text, v.fecha, v.cliente_id, cl.es_consumidor_final AS es_cf, cl.activo, v.a_retirar
         FROM ventas v JOIN clientes cl ON cl.id = v.cliente_id WHERE v.id = $1 FOR UPDATE OF v`, [ventaId]);
    const o = v.rows[0];
    if (!o) throw new ErrorDeUsuario('La venta no existe');
    if (o.estado !== 'cerrada') throw new ErrorDeUsuario('Solo se separan ventas cerradas');
    if (o.comprobante === 'nota_credito') throw new ErrorDeUsuario('Una nota de crédito no se separa como recibo');
    if (o.cc) throw new ErrorDeUsuario('La venta ya está en cuenta corriente: el cobro se registra con un recibo');
    if (o.a_retirar) throw new ErrorDeUsuario('Es un crédito por mercadería a retirar: el cobro ya quedó a favor del cliente');
    if (aCentavos(o.total) <= 0) throw new ErrorDeUsuario('Una venta de $0 no tiene cobro para separar');
    if (o.es_cf) throw new ErrorDeUsuario('El Consumidor Final no tiene cuenta corriente: elegí el cliente en la venta antes de separar el recibo');
    if (!o.activo) throw new ErrorDeUsuario('El cliente está archivado');
    const pg = await c.query<{ medio_pago_id: string; caja_id: string; importe: string; comision: string }>(
      'SELECT medio_pago_id, caja_id, importe::text, comision::text FROM venta_pagos WHERE venta_id = $1 ORDER BY orden', [ventaId]);
    if (!pg.rows.length) throw new ErrorDeUsuario('La venta no tiene pagos registrados');
    // El recibo entra en el turno abierto de cada caja; la venta original se revierte aunque su turno ya esté cerrado.
    const cajas = [];
    for (const p of pg.rows) {
      const caja = await cajaEn(c, s, p.caja_id);
      if (!caja.turnoId) throw new ErrorDeUsuario(`La caja ${caja.nombre} está cerrada: abrila para registrar el recibo`);
      cajas.push(caja);
    }

    const numero = await siguienteNumero(c);
    await anularEnTransaccion(c, s, ventaId, `Separada como recibo: reemplazada por la venta N° ${numero}`);
    const nv = await c.query<{ id: string }>(
      `INSERT INTO ventas (tenant_id, numero, estado, clave, cliente_id, comprobante, nro_comprobante, lista_id, fecha, descuento_pct, subtotal, descuento_total,
                           total, iva_incluido, en_cuenta_corriente, medio_pago_id, caja_id, comision, nota, usuario_id,
                           revendedor_id, revendedor_pct, revendedor_base, revendedor_acredita)
       SELECT tenant_id, $2, 'cerrada', $3, cliente_id, comprobante, nro_comprobante, lista_id, fecha, descuento_pct, subtotal, descuento_total,
              total, iva_incluido, true, NULL, NULL, 0, nota, $4, revendedor_id, revendedor_pct, revendedor_base, revendedor_acredita
         FROM ventas WHERE id = $1 RETURNING id`, [ventaId, numero, randomUUID(), s.usuarioId]);
    const nuevaId = nv.rows[0]!.id;
    await c.query(
      `INSERT INTO venta_renglones (tenant_id, venta_id, orden, producto_id, descripcion, cantidad, precio, descuento_pct, iva, subtotal, total, iva_incluido)
       SELECT tenant_id, $2, orden, producto_id, descripcion, cantidad, precio, descuento_pct, iva, subtotal, total, iva_incluido FROM venta_renglones WHERE venta_id = $1`,
      [ventaId, nuevaId]);
    await c.query(
      `INSERT INTO stock_movimientos (tenant_id, producto_id, tipo, cantidad, concepto, usuario_id, venta_id)
       SELECT app.tenant_id(), producto_id, 'venta', -cantidad, $2, $3, $4 FROM venta_renglones WHERE venta_id = $1 AND producto_id IS NOT NULL ORDER BY orden`,
      [ventaId, `Venta N° ${numero}`, s.usuarioId, nuevaId]);
    await c.query(
      `INSERT INTO cuenta_corriente_movimientos (tenant_id, cliente_id, tipo, importe, concepto, usuario_id, venta_id)
       VALUES (app.tenant_id(), $1, 'venta', $2, $3, $4, $5)`,
      [o.cliente_id, o.total, `Venta N° ${numero}`, s.usuarioId, nuevaId]);

    const recibos = [];
    for (const [i, p] of pg.rows.entries()) {
      recibos.push(await insertarRecibo(c, s, {
        clave: randomUUID(), clienteId: o.cliente_id, ventaId: nuevaId, importe: p.importe, medioPagoId: p.medio_pago_id, cajaId: p.caja_id,
        turnoId: cajas[i]!.turnoId!, comision: p.comision, fecha: o.fecha.toISOString(), nota: `Cobro de la venta N° ${o.numero}`,
      }));
    }
    await sincronizarComision(c, s, nuevaId, `cobro recibo N° ${recibos.map((r) => r.numero).join(', ')}`);
    await auditar(c, s.usuarioId, 'separar_recibo', 'venta', { numero, original: o.numero, recibos: recibos.map((r) => r.numero) }, { entidadId: nuevaId });
    return { ventaId: nuevaId, numero, recibos };
  });
}

// ───────── Editar una venta cerrada ─────────
export interface DatosParaEditar { numero: number; datos: Borrador; cliente: ClienteParaVenta }

const ARG = (f: Date) => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(f).reduce<Record<string, string>>((a, x) => { a[x.type] = x.value; return a; }, {});
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};

/** Arma el formulario de venta con los datos de una venta cerrada, para corregirla. Al cerrarlo, la original se anula y la nueva la reemplaza. */
export async function datosParaEditar(s: SesionActiva, ventaId: string): Promise<DatosParaEditar | null> {
  exigir(s, 'ventas');
  if (!UUID.test(ventaId)) return null;
  return conTenant(s.tenantId, async (c) => {
    const v = await c.query(
      `SELECT v.*, v.total::text AS total_t, v.descuento_pct::text AS dpct_t FROM ventas v
        WHERE v.id = $1 AND v.estado = 'cerrada' AND v.comprobante <> 'nota_credito'
          AND NOT EXISTS (SELECT 1 FROM ventas n WHERE n.venta_origen_id = v.id AND n.estado = 'cerrada')
          AND NOT EXISTS (SELECT 1 FROM comprobantes_arca a WHERE a.venta_id = v.id AND a.estado <> 'rechazado'
                            AND (a.ambiente = 'produccion' OR a.ambiente = $2))`, [ventaId, ambienteDe(process.env)]);
    const f = v.rows[0];
    if (!f) return null;
    const rg = await c.query(
      `SELECT r.producto_id, r.descripcion, r.cantidad::text, r.precio::text, r.descuento_pct::text, r.iva::text,
              (SELECT COALESCE(sum(sm.cantidad), 0) FROM stock_movimientos sm WHERE sm.producto_id = r.producto_id)::numeric(14,3)::text AS stock
         FROM venta_renglones r WHERE r.venta_id = $1 ORDER BY r.orden`, [ventaId]);
    const cl = await c.query(
      `SELECT c.id, c.nombre, c.es_consumidor_final, c.permite_revendedor, k.nombre AS categoria, k.lista_id, COALESCE(k.descuento, 0)::text AS descuento, COALESCE(k.cuenta_corriente, false) AS cc,
              COALESCE((SELECT sum(m.importe) FROM cuenta_corriente_movimientos m WHERE m.cliente_id = c.id), 0)::numeric(14,2)::text AS saldo
         FROM clientes c LEFT JOIN categorias_cliente k ON k.tenant_id = c.tenant_id AND k.id = c.categoria_id WHERE c.id = $1`, [f.cliente_id]);
    const x = cl.rows[0];
    if (!x) return null;
    const pct = String(Number(f.dpct_t));
    const conRecargo = Number(f.dpct_t) < 0;   // una venta con recargo (D-091) se edita por total final
    const pg = await c.query<{ medio_pago_id: string; caja_id: string; importe: string }>(
      'SELECT medio_pago_id, caja_id, importe::text FROM venta_pagos WHERE venta_id = $1 AND orden = 2', [ventaId]);
    const p2 = pg.rows[0];
    const datos: Borrador = {
      clienteId: f.cliente_id, comprobante: f.comprobante, nroComprobante: f.nro_comprobante ?? '', listaId: f.lista_id, fecha: ARG(f.fecha),
      modoDesc: conRecargo ? 'total' : 'pct', descTotal: conRecargo ? '0' : pct, totalFinal: conRecargo ? f.total_t : '', cobroTipo: f.en_cuenta_corriente ? 'cuenta_corriente' : 'caja',
      medioId: f.medio_pago_id ?? '', cajaId: f.caja_id ?? '', nota: f.nota ?? '', total: f.total_t, pedido: false, entrega: '',
      pago2Medio: p2?.medio_pago_id ?? '', pago2Caja: p2?.caja_id ?? '', pago2Importe: p2?.importe ?? '',
      revendedorId: f.revendedor_id ?? '', revendedorPct: f.revendedor_pct === null ? '' : String(Number(f.revendedor_pct)), aRetirar: f.a_retirar === true,
      // Al anular la original, lo vendido vuelve al stock: el aviso de stock negativo se calcula con eso ya devuelto.
      renglones: rg.rows.map((r) => ({
        productoId: r.producto_id, descripcion: r.descripcion, cantidad: r.cantidad, precio: r.precio, descuentoPct: String(Number(r.descuento_pct)), iva: Number(r.iva),
        stock: r.producto_id ? String(Number(r.stock) + Number(r.cantidad)) : null,
      })),
    };
    const cliente: ClienteParaVenta = aClienteParaVenta(x);
    return { numero: f.numero, datos, cliente };
  });
}

/** Nombre del comercio, para los comprobantes. */
export async function nombreDelComercio(s: SesionActiva): Promise<string> {
  return conTenant(s.tenantId, async (c) => (await c.query<{ nombre: string }>('SELECT nombre FROM tenants WHERE id = app.tenant_id()')).rows[0]?.nombre ?? s.comercio);
}
