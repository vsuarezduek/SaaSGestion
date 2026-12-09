// Conciliación de cajas digitales (D-048). La app o el banco liquida los cobros de una caja digital ya con sus descuentos:
// se tildan los movimientos que liquidó, se carga lo que acreditó de verdad (neto) y la diferencia queda con su motivo.
// Si la caja tiene destino, el neto pasa a esa caja. Todo con movimientos nuevos en el libro de caja; deshacer los revierte.
import type { PoolClient } from 'pg';
import { auditar, ErrorDeUsuario, type SesionActiva } from './auth.ts';
import { cajaEn } from './cajas.ts';
import { conTenant } from './db.ts';
import { exigir } from './permisos.ts';
import { esquemaConciliacion, esquemaConfigConciliacion, primerError } from './validacion.ts';
import { aCentavos, deCentavos } from '../../../packages/dominio/src/index.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type Frecuencia = 'diaria' | 'semanal' | 'quincenal' | 'mensual';
export const DIAS_FRECUENCIA: Record<Frecuencia, number> = { diaria: 1, semanal: 7, quincenal: 15, mensual: 30 };
export const NOMBRE_FRECUENCIA: Record<Frecuencia, string> = { diaria: 'Diaria', semanal: 'Semanal', quincenal: 'Quincenal', mensual: 'Mensual' };
/** Los movimientos que genera la propia conciliación: no se concilian. */
const PROPIOS = `('reversion', 'conciliacion_diferencia', 'conciliacion_salida', 'conciliacion_entrada')`;
/** Movimiento pendiente: de la caja, no es una reversión ni fue revertido, y no está en una conciliación vigente. */
const PENDIENTE = `m.tipo NOT IN ${PROPIOS}
  AND NOT EXISTS (SELECT 1 FROM caja_movimientos x WHERE x.revierte_id = m.id)
  AND NOT EXISTS (SELECT 1 FROM conciliacion_movimientos cm JOIN conciliaciones k ON k.tenant_id = cm.tenant_id AND k.id = cm.conciliacion_id
                   WHERE cm.movimiento_id = m.id AND k.estado = 'vigente')`;

export interface ConfigConciliacion { destinoId: string | null; destino: string | null; frecuencia: Frecuencia | null }
export interface MovimientoPendiente { id: string; tipo: string; importe: string; concepto: string | null; fecha: Date; usuario: string | null }
export interface DatosConciliar {
  caja: { id: string; nombre: string; tipo: string; saldo: string; abierta: boolean };
  config: ConfigConciliacion;
  pendientes: MovimientoPendiente[];
  ultima: Date | null;
  /** Cajas a las que puede ir el neto (activas, distintas de esta). */
  destinos: { id: string; nombre: string }[];
}

/** Lo que hace falta para conciliar una caja: sus movimientos pendientes, la configuración y la última conciliación. */
export async function datosParaConciliar(s: SesionActiva, cajaId: string): Promise<DatosConciliar | null> {
  exigir(s, 'cajas');
  if (!UUID.test(cajaId)) return null;
  return conTenant(s.tenantId, async (c) => {
    let caja;
    try { caja = await cajaEn(c, s, cajaId); } catch (e) { if (e instanceof ErrorDeUsuario) return null; throw e; }
    const cf = await c.query<{ destino_id: string | null; destino: string | null; frecuencia: Frecuencia | null }>(
      `SELECT k.conciliar_destino_id AS destino_id, d.nombre AS destino, k.conciliar_frecuencia AS frecuencia FROM cajas k LEFT JOIN cajas d ON d.id = k.conciliar_destino_id WHERE k.id = $1`, [cajaId]);
    const p = await c.query(
      `SELECT m.id::text, m.tipo, m.importe::text, m.concepto, m.fecha, u.nombre AS usuario FROM caja_movimientos m LEFT JOIN usuarios u ON u.id = m.usuario_id
        WHERE m.caja_id = $1 AND ${PENDIENTE} ORDER BY m.fecha, m.id LIMIT 2000`, [cajaId]);
    const u = await c.query<{ fecha: Date }>(`SELECT max(fecha) AS fecha FROM conciliaciones WHERE caja_id = $1 AND estado = 'vigente'`, [cajaId]);
    const d = await c.query<{ id: string; nombre: string }>('SELECT id, nombre FROM cajas WHERE activa AND id <> $1 ORDER BY orden, lower(nombre)', [cajaId]);
    const f = cf.rows[0]!;
    return {
      caja: { id: caja.id, nombre: caja.nombre, tipo: caja.tipo, saldo: caja.saldo, abierta: caja.abierta },
      config: { destinoId: f.destino_id, destino: f.destino, frecuencia: f.frecuencia },
      pendientes: p.rows.map((x) => ({ id: x.id, tipo: x.tipo, importe: x.importe, concepto: x.concepto, fecha: x.fecha, usuario: x.usuario })),
      ultima: u.rows[0]?.fecha ?? null, destinos: d.rows,
    };
  });
}

/** Caja destino y frecuencia con que se concilia (configuración: requiere permiso de ajustes). */
export async function guardarConfigConciliacion(s: SesionActiva, cajaId: string, entrada: unknown): Promise<void> {
  exigir(s, 'ajustes');
  const v = esquemaConfigConciliacion.safeParse(entrada);
  if (!v.success) throw new ErrorDeUsuario(primerError(v.error));
  const d = v.data;
  if (!UUID.test(cajaId)) throw new ErrorDeUsuario('La caja no existe');
  if (d.destinoId === cajaId) throw new ErrorDeUsuario('La caja destino tiene que ser otra');
  await conTenant(s.tenantId, async (c) => {
    const k = await c.query<{ tipo: string }>('SELECT tipo FROM cajas WHERE id = $1', [cajaId]);
    if (!k.rows[0]) throw new ErrorDeUsuario('La caja no existe');
    if (k.rows[0].tipo !== 'digital') throw new ErrorDeUsuario('Solo se concilian las cajas digitales');
    if (d.destinoId) {
      const x = await c.query('SELECT 1 FROM cajas WHERE id = $1 AND activa', [d.destinoId]);
      if (x.rowCount === 0) throw new ErrorDeUsuario('La caja destino no existe o está archivada');
    }
    await c.query('UPDATE cajas SET conciliar_destino_id = $2, conciliar_frecuencia = $3 WHERE id = $1', [cajaId, d.destinoId, d.frecuencia]);
    await auditar(c, s.usuarioId, 'modificar', 'caja', { conciliacion: d }, { entidadId: cajaId });
  });
}

async function insertarMovimiento(c: PoolClient, s: SesionActiva, caja: { id: string; turnoId: string | null; nombre: string }, tipo: string, importe: number, concepto: string, conciliacionId: string, fecha: string | null): Promise<void> {
  if (!caja.turnoId) throw new ErrorDeUsuario(`La caja ${caja.nombre} está cerrada: abrila para conciliar`);
  await c.query(
    `INSERT INTO caja_movimientos (tenant_id, caja_id, turno_id, tipo, importe, concepto, usuario_id, conciliacion_id, fecha)
     VALUES (app.tenant_id(), $1, $2, $3, $4, $5, $6, $7, COALESCE($8::timestamptz, now()))`,
    [caja.id, caja.turnoId, tipo, deCentavos(importe), concepto.slice(0, 200), s.usuarioId, conciliacionId, fecha]);
}

export interface ResultadoConciliacion { id: string; numero: number; esperado: string; neto: string; diferencia: string; ajusteApp: string }

/** Concilia los movimientos tildados contra lo que la app acreditó. Todo o nada. */
export async function conciliar(s: SesionActiva, entrada: unknown): Promise<ResultadoConciliacion> {
  exigir(s, 'cajas');
  const v = esquemaConciliacion.safeParse(entrada);
  if (!v.success) throw new ErrorDeUsuario(primerError(v.error));
  const d = v.data;
  const ids = [...new Set(d.movimientos)];
  return conTenant(s.tenantId, async (c) => {
    // Se bloquea la caja: dos personas no pueden conciliar los mismos movimientos a la vez.
    await c.query('SELECT 1 FROM cajas WHERE id = $1 FOR UPDATE', [d.cajaId]);
    const caja = await cajaEn(c, s, d.cajaId);
    if (caja.tipo !== 'digital') throw new ErrorDeUsuario('Solo se concilian las cajas digitales');
    const cfg = (await c.query<{ destino_id: string | null }>('SELECT conciliar_destino_id AS destino_id FROM cajas WHERE id = $1', [d.cajaId])).rows[0]!;
    const m = await c.query<{ id: string; importe: string }>(
      `SELECT m.id::text, m.importe::text FROM caja_movimientos m WHERE m.id = ANY($1::bigint[]) AND m.caja_id = $2 AND ${PENDIENTE}`, [ids, d.cajaId]);
    if (m.rows.length !== ids.length) throw new ErrorDeUsuario('Un movimiento tildado no es de esta caja, fue anulado o ya está conciliado: actualizá la pantalla');
    const esperado = m.rows.reduce((a, x) => a + aCentavos(x.importe), 0);
    const neto = aCentavos(d.neto);
    const diferencia = neto - esperado;
    if (diferencia !== 0 && !d.motivo) throw new ErrorDeUsuario('Hay diferencia entre lo esperado y lo acreditado: indicá el motivo');
    if (d.ajustarASaldoApp && d.saldoApp === null) throw new ErrorDeUsuario('Para ajustar la caja al saldo de la app, cargá ese saldo');
    const destino = cfg.destino_id && neto !== 0 ? await cajaEn(c, s, cfg.destino_id) : null;

    await c.query("SELECT pg_advisory_xact_lock(hashtext(app.tenant_id()::text || ':conciliaciones'))");
    const numero = (await c.query<{ n: number }>('SELECT COALESCE(max(numero), 0) + 1 AS n FROM conciliaciones')).rows[0]!.n;
    const r = await c.query<{ id: string }>(
      `INSERT INTO conciliaciones (tenant_id, numero, caja_id, destino_id, fecha, esperado, neto, diferencia, motivo, saldo_app, nota, usuario_id)
       VALUES (app.tenant_id(), $1, $2, $3, COALESCE($4::timestamptz, now()), $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [numero, d.cajaId, destino?.id ?? null, d.fecha, deCentavos(esperado), deCentavos(neto), deCentavos(diferencia), diferencia !== 0 ? d.motivo : null, d.saldoApp, d.nota, s.usuarioId]);
    const id = r.rows[0]!.id;
    await c.query('INSERT INTO conciliacion_movimientos (tenant_id, conciliacion_id, movimiento_id) SELECT app.tenant_id(), $1, unnest($2::bigint[])', [id, ids]);
    if (diferencia !== 0) await insertarMovimiento(c, s, caja, 'conciliacion_diferencia', diferencia, `Conciliación N° ${numero}: ${d.motivo}`, id, d.fecha);
    if (destino) {
      await insertarMovimiento(c, s, caja, 'conciliacion_salida', -neto, `Conciliación N° ${numero} → ${destino.nombre}`, id, d.fecha);
      await insertarMovimiento(c, s, destino, 'conciliacion_entrada', neto, `Conciliación N° ${numero} ← ${caja.nombre}`, id, d.fecha);
    }
    // Opcional: la caja queda con el mismo saldo que muestra la app (la diferencia se registra, con el saldo de la app en el concepto).
    let ajusteApp = 0;
    if (d.ajustarASaldoApp && d.saldoApp !== null) {
      const sal = (await c.query<{ s: string }>('SELECT COALESCE(sum(importe), 0)::text AS s FROM caja_movimientos WHERE caja_id = $1', [d.cajaId])).rows[0]!.s;
      ajusteApp = aCentavos(d.saldoApp) - aCentavos(sal);
      if (ajusteApp !== 0) await insertarMovimiento(c, s, caja, 'conciliacion_diferencia', ajusteApp, `Conciliación N° ${numero}: ajuste al saldo de la app (${d.saldoApp})`, id, d.fecha);
    }
    await auditar(c, s.usuarioId, 'registrar', 'conciliacion', { numero, caja: d.cajaId, movimientos: ids.length, esperado: deCentavos(esperado), neto: d.neto }, { entidadId: id });
    return { id, numero, esperado: deCentavos(esperado), neto: deCentavos(neto), diferencia: deCentavos(diferencia), ajusteApp: deCentavos(ajusteApp) };
  });
}

/** Deshace una conciliación: revierte sus movimientos (diferencia y traspaso) y los movimientos tildados vuelven a quedar pendientes. */
export async function deshacerConciliacion(s: SesionActiva, id: string, motivo: string): Promise<void> {
  exigir(s, 'cajas');
  const m = String(motivo ?? '').trim();
  if (m.length < 3) throw new ErrorDeUsuario('Indicá por qué se deshace');
  if (m.length > 200) throw new ErrorDeUsuario('El motivo es demasiado largo (máximo 200 caracteres)');
  if (!UUID.test(id)) throw new ErrorDeUsuario('La conciliación no existe');
  await conTenant(s.tenantId, async (c) => {
    const k = await c.query<{ numero: number; estado: string; caja_id: string }>('SELECT numero, estado, caja_id FROM conciliaciones WHERE id = $1 FOR UPDATE', [id]);
    const f = k.rows[0];
    if (!f) throw new ErrorDeUsuario('La conciliación no existe');
    await cajaEn(c, s, f.caja_id);   // quien no ve la caja no la toca
    if (f.estado === 'deshecha') throw new ErrorDeUsuario('La conciliación ya está deshecha');
    await c.query(
      `INSERT INTO caja_movimientos (tenant_id, caja_id, turno_id, tipo, importe, concepto, revierte_id, usuario_id, conciliacion_id)
       SELECT app.tenant_id(), caja_id, NULL, 'reversion', -importe, $2, id, $3, conciliacion_id FROM caja_movimientos
        WHERE conciliacion_id = $1 AND tipo <> 'reversion' AND NOT EXISTS (SELECT 1 FROM caja_movimientos x WHERE x.revierte_id = caja_movimientos.id) ORDER BY id`,
      [id, `Conciliación N° ${f.numero} deshecha`, s.usuarioId]);
    await c.query(`UPDATE conciliaciones SET estado = 'deshecha', deshecha_en = now(), deshecha_por = $2, motivo_deshacer = $3 WHERE id = $1`, [id, s.usuarioId, m]);
    await auditar(c, s.usuarioId, 'anular', 'conciliacion', { numero: f.numero, motivo: m }, { entidadId: id, antes: { estado: 'vigente' } });
  });
}

export interface FilaConciliacion {
  id: string; numero: number; fecha: Date; caja: string; cajaId: string; destino: string | null; esperado: string; neto: string; diferencia: string;
  motivo: string | null; saldoApp: string | null; movimientos: number; usuario: string | null; estado: string; motivoDeshacer: string | null;
}

/** Historial de conciliaciones de una caja (las deshechas también, marcadas). */
export async function historialDeConciliaciones(s: SesionActiva, cajaId: string, limite = 50): Promise<FilaConciliacion[]> {
  exigir(s, 'cajas');
  if (!UUID.test(cajaId)) return [];
  return conTenant(s.tenantId, async (c) => {
    await cajaEn(c, s, cajaId);
    const r = await c.query(
      `SELECT k.id, k.numero, k.fecha, cj.nombre AS caja, k.caja_id, d.nombre AS destino, k.esperado::text, k.neto::text, k.diferencia::text, k.motivo, k.saldo_app::text,
              (SELECT count(*)::int FROM conciliacion_movimientos cm WHERE cm.conciliacion_id = k.id) AS movimientos, u.nombre AS usuario, k.estado, k.motivo_deshacer
         FROM conciliaciones k JOIN cajas cj ON cj.id = k.caja_id LEFT JOIN cajas d ON d.id = k.destino_id LEFT JOIN usuarios u ON u.id = k.usuario_id
        WHERE k.caja_id = $1 ORDER BY k.numero DESC LIMIT ${Math.min(Math.max(limite, 1), 5000)}`, [cajaId]);
    return r.rows.map((x) => ({
      id: x.id, numero: x.numero, fecha: x.fecha, caja: x.caja, cajaId: x.caja_id, destino: x.destino, esperado: x.esperado, neto: x.neto, diferencia: x.diferencia,
      motivo: x.motivo, saldoApp: x.saldo_app, movimientos: x.movimientos, usuario: x.usuario, estado: x.estado, motivoDeshacer: x.motivo_deshacer,
    }));
  });
}

export interface DetalleConciliacion extends FilaConciliacion { nota: string | null; deshechaEn: Date | null; items: MovimientoPendiente[]; ajusteApp: string }

export async function obtenerConciliacion(s: SesionActiva, id: string): Promise<DetalleConciliacion | null> {
  exigir(s, 'cajas');
  if (!UUID.test(id)) return null;
  return conTenant(s.tenantId, async (c) => {
    const k = await c.query<{ caja_id: string; nota: string | null; deshecha_en: Date | null }>('SELECT caja_id, nota, deshecha_en FROM conciliaciones WHERE id = $1', [id]);
    const f = k.rows[0];
    if (!f) return null;
    try { await cajaEn(c, s, f.caja_id); } catch (e) { if (e instanceof ErrorDeUsuario) return null; throw e; }
    const r = await c.query(
      `SELECT k.id, k.numero, k.fecha, cj.nombre AS caja, k.caja_id, d.nombre AS destino, k.esperado::text, k.neto::text, k.diferencia::text, k.motivo, k.saldo_app::text,
              u.nombre AS usuario, k.estado, k.motivo_deshacer
         FROM conciliaciones k JOIN cajas cj ON cj.id = k.caja_id LEFT JOIN cajas d ON d.id = k.destino_id LEFT JOIN usuarios u ON u.id = k.usuario_id WHERE k.id = $1`, [id]);
    const x = r.rows[0];
    const aj = await c.query<{ t: string }>(
      `SELECT COALESCE(sum(importe), 0)::text AS t FROM caja_movimientos WHERE conciliacion_id = $1 AND tipo = 'conciliacion_diferencia'`, [id]);
    const it = await c.query(
      `SELECT m.id::text, m.tipo, m.importe::text, m.concepto, m.fecha, u.nombre AS usuario FROM conciliacion_movimientos cm JOIN caja_movimientos m ON m.id = cm.movimiento_id
         LEFT JOIN usuarios u ON u.id = m.usuario_id WHERE cm.conciliacion_id = $1 ORDER BY m.fecha, m.id`, [id]);
    return {
      id: x.id, numero: x.numero, fecha: x.fecha, caja: x.caja, cajaId: x.caja_id, destino: x.destino, esperado: x.esperado, neto: x.neto, diferencia: x.diferencia,
      motivo: x.motivo, saldoApp: x.saldo_app, movimientos: it.rows.length, usuario: x.usuario, estado: x.estado, motivoDeshacer: x.motivo_deshacer,
      ajusteApp: deCentavos(aCentavos(aj.rows[0]!.t) - aCentavos(x.diferencia)),
      nota: f.nota, deshechaEn: f.deshecha_en, items: it.rows.map((m) => ({ id: m.id, tipo: m.tipo, importe: m.importe, concepto: m.concepto, fecha: m.fecha, usuario: m.usuario })),
    };
  });
}

export interface AvisoConciliacion { cajaId: string; caja: string; pendientes: number; importe: string; desde: Date; frecuencia: Frecuencia }

/** Para el Inicio: cajas digitales con frecuencia cuyo movimiento pendiente más viejo ya pasó el plazo. */
export async function avisosDeConciliacion(s: SesionActiva, ahora: Date = new Date()): Promise<AvisoConciliacion[]> {
  exigir(s, 'cajas');
  return conTenant(s.tenantId, async (c) => {
    const r = await c.query<{ id: string; nombre: string; frecuencia: Frecuencia; n: number; importe: string; desde: Date | null }>(
      `SELECT k.id, k.nombre, k.conciliar_frecuencia AS frecuencia, count(m.id)::int AS n, COALESCE(sum(m.importe), 0)::text AS importe, min(m.fecha) AS desde
         FROM cajas k LEFT JOIN caja_movimientos m ON m.caja_id = k.id AND ${PENDIENTE}
        WHERE k.activa AND k.tipo = 'digital' AND k.conciliar_frecuencia IS NOT NULL GROUP BY k.id, k.nombre, k.conciliar_frecuencia, k.orden ORDER BY k.orden`);
    const ok = new Set<string>();
    for (const f of r.rows) {
      try { await cajaEn(c, s, f.id); ok.add(f.id); } catch (e) { if (!(e instanceof ErrorDeUsuario)) throw e; }
    }
    return r.rows
      .filter((f) => ok.has(f.id) && f.n > 0 && f.desde && ahora.getTime() - new Date(f.desde).getTime() >= DIAS_FRECUENCIA[f.frecuencia] * 86400000)
      .map((f) => ({ cajaId: f.id, caja: f.nombre, pendientes: f.n, importe: f.importe, desde: f.desde!, frecuencia: f.frecuencia }));
  });
}
