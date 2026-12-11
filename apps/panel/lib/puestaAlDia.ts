// Puesta al día de un comercio que ya está cargado con los datos de otro sistema (el prototipo), el día del corte (D-071).
// La importación con «actualizar» ya da de alta lo nuevo y pone al día datos, costos y precios. Acá se iguala lo que vive
// en libros de solo agregar (saldos de cuenta corriente, stock y cajas): se registra la diferencia como un movimiento de
// ajuste nuevo, con su concepto. Nunca se modifica ni se borra un movimiento anterior. También iguala las recetas.
// Lo que está en el sistema y no en el archivo no se toca: se informa para que el dueño decida.
import { ErrorDeUsuario, type SesionActiva } from './auth.ts';
import { abrirCaja, guardarCaja, listarCajasParaAjustes, movimientoManual } from './cajas.ts';
import { conTenant } from './db.ts';
import { parsearCsv } from './importar.ts';
import { exigir } from './permisos.ts';
import { registrarMovimiento } from './personas.ts';
import { agregarIngrediente, fijarCantidadIngrediente, guardarInstrucciones, guardarRinde, quitarIngrediente } from './recetas.ts';
import { registrarStock } from './stock.ts';
import { ajusteParaIgualar, normalizarCantidad, normalizarImporte } from '../../../packages/dominio/src/index.ts';

export interface ResultadoIgualar {
  revisados: number;
  ajustados: number;
  /** Filas del archivo que no están en el sistema (nombre). */
  noEncontrados: string[];
  /** Activos en el sistema que el archivo no trae (nombre): no se tocan. */
  soloEnSistema: string[];
  errores: string[];
}

export interface RecetaObjetivo {
  codigo: string; nombre: string; rinde: number | string; instrucciones: string;
  ingredientes: { codigo: string; nombre: string; cantidad: number | string }[];
}

export interface CajaObjetivo { nombre: string; tipo: 'efectivo' | 'digital'; saldo: string }

const plano = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const minus = (s: string | null | undefined): string => (s ?? '').trim().toLowerCase();

function resultado(): ResultadoIgualar { return { revisados: 0, ajustados: 0, noEncontrados: [], soloEnSistema: [], errores: [] }; }

/** Filas del CSV como objetos por encabezado (sin acentos ni signos: «Condición IVA» → «condicioniva»). */
function filasCsv(texto: string): Record<string, string>[] {
  const [enc, ...filas] = parsearCsv(texto);
  if (!enc) return [];
  const claves = enc.map(plano);
  return filas.map((f) => Object.fromEntries(claves.map((k, i) => [k, (f[i] ?? '').trim()])));
}

/** Busca como la importación: primero por CUIT, después por nombre; entre iguales, el activo. */
function buscarPersona<T extends { cuit: string | null; nombre: string; activo: boolean }>(lista: T[], cuit: string | null, nombre: string): T | undefined {
  const activoPrimero = (a: T, b: T) => Number(b.activo) - Number(a.activo);
  if (cuit) { const x = lista.filter((p) => p.cuit === cuit).sort(activoPrimero)[0]; if (x) return x; }
  return lista.filter((p) => minus(p.nombre) === minus(nombre)).sort(activoPrimero)[0];
}

/** Busca como la importación: por código si lo trae (o por nombre entre los que no tienen código), si no por nombre. */
function buscarProducto<T extends { codigo: string | null; nombre: string; activo: boolean }>(lista: T[], codigo: string, nombre: string): T | undefined {
  const activoPrimero = (a: T, b: T) => Number(b.activo) - Number(a.activo);
  const c = minus(codigo);
  return lista.filter((p) => (c ? minus(p.codigo) === c || (!p.codigo && minus(p.nombre) === minus(nombre)) : !p.codigo && minus(p.nombre) === minus(nombre)))
    .sort(activoPrimero)[0];
}

/** Iguala el saldo de cuenta corriente de cada cliente o proveedor del archivo (columna «Saldo») con un ajuste. */
export async function igualarSaldos(s: SesionActiva, tipo: 'clientes' | 'proveedores', csv: string, concepto: string, simular = false): Promise<ResultadoIgualar> {
  exigir(s, tipo);
  const esCliente = tipo === 'clientes';
  const col = esCliente ? 'cliente_id' : 'proveedor_id';
  const personas = (await conTenant(s.tenantId, (c) => c.query<{ id: string; nombre: string; cuit: string | null; activo: boolean; saldo: string }>(
    `SELECT p.id, p.nombre, p.cuit, p.activo,
            COALESCE((SELECT sum(m.importe) FROM cuenta_corriente_movimientos m WHERE m.${col} = p.id), 0)::numeric(14,2)::text AS saldo
       FROM ${tipo} p ${esCliente ? 'WHERE NOT p.es_consumidor_final' : ''}`))).rows;
  const r = resultado();
  const vistos = new Set<string>();
  for (const f of filasCsv(csv)) {
    const nombre = f.nombre ?? '';
    if (!nombre) continue;
    r.revisados++;
    const cuit = (f.cuit ?? '').replace(/[-\s]/g, '');
    const p = buscarPersona(personas, /^\d{11}$/.test(cuit) ? cuit : null, nombre);
    if (!p) { r.noEncontrados.push(nombre); continue; }
    vistos.add(p.id);
    try {
      const objetivo = f.saldo ? normalizarImporte(f.saldo) : '0.00';
      if (objetivo === null) throw new ErrorDeUsuario(`saldo "${f.saldo}" no es un importe válido`);
      const ajuste = ajusteParaIgualar(objetivo, p.saldo, 2);
      if (!ajuste) continue;
      if (!simular) await registrarMovimiento(s, esCliente ? { cliente: p.id } : { proveedor: p.id }, { tipo: 'ajuste', importe: ajuste, concepto });
      r.ajustados++;
    } catch (e) {
      r.errores.push(`${nombre}: ${(e as Error).message}`);
    }
  }
  r.soloEnSistema = personas.filter((p) => p.activo && !vistos.has(p.id)).map((p) => p.nombre);
  return r;
}

/** Iguala el stock de cada producto del archivo (columna «Stock») con un movimiento de ajuste. */
export async function igualarStock(s: SesionActiva, csv: string, concepto: string, simular = false): Promise<ResultadoIgualar> {
  exigir(s, 'productos');
  const productos = (await conTenant(s.tenantId, (c) => c.query<{ id: string; codigo: string | null; nombre: string; activo: boolean; stock: string }>(
    `SELECT p.id, p.codigo, p.nombre, p.activo,
            COALESCE((SELECT sum(m.cantidad) FROM stock_movimientos m WHERE m.producto_id = p.id), 0)::numeric(14,3)::text AS stock
       FROM productos p`))).rows;
  const r = resultado();
  const vistos = new Set<string>();
  for (const f of filasCsv(csv)) {
    const nombre = f.nombre ?? '';
    if (!nombre) continue;
    r.revisados++;
    const p = buscarProducto(productos, f.codigo ?? '', nombre);
    if (!p) { r.noEncontrados.push(nombre); continue; }
    vistos.add(p.id);
    try {
      const objetivo = f.stock ? normalizarCantidad(f.stock) : '0.000';
      if (objetivo === null) throw new ErrorDeUsuario(`stock "${f.stock}" no es una cantidad válida`);
      const ajuste = ajusteParaIgualar(objetivo, p.stock, 3);
      if (!ajuste) continue;
      if (!simular) await registrarStock(s, p.id, { tipo: 'ajuste', cantidad: ajuste, concepto });
      r.ajustados++;
    } catch (e) {
      r.errores.push(`${nombre}: ${(e as Error).message}`);
    }
  }
  r.soloEnSistema = productos.filter((p) => p.activo && !vistos.has(p.id)).map((p) => p.nombre);
  return r;
}

/**
 * Deja cada receta igual a la del archivo: quita los ingredientes que ya no van, suma los nuevos, corrige cantidades,
 * rinde e instrucciones. Las recetas del sistema que el archivo no trae no se tocan.
 */
export async function igualarRecetas(s: SesionActiva, recetas: RecetaObjetivo[], simular = false): Promise<ResultadoIgualar> {
  exigir(s, 'productos');
  const productos = (await conTenant(s.tenantId, (c) => c.query<{ id: string; codigo: string | null; nombre: string; activo: boolean; rinde: string; instrucciones: string | null }>(
    'SELECT id, codigo, nombre, activo, rinde::text, instrucciones FROM productos'))).rows;
  const actuales = (await conTenant(s.tenantId, (c) => c.query<{ producto_id: string; ingrediente_id: string; cantidad: string }>(
    'SELECT producto_id, ingrediente_id, cantidad::text FROM receta_ingredientes'))).rows;
  const r = resultado();
  const vistos = new Set<string>();
  for (const rec of recetas) {
    r.revisados++;
    const p = buscarProducto(productos, rec.codigo, rec.nombre);
    if (!p) { r.noEncontrados.push(rec.nombre); continue; }
    vistos.add(p.id);
    try {
      const objetivo = new Map<string, string>();
      for (const i of rec.ingredientes) {
        const ing = buscarProducto(productos, i.codigo, i.nombre);
        if (!ing) throw new ErrorDeUsuario(`el ingrediente «${i.nombre}» no está en el sistema`);
        const cant = normalizarCantidad(String(i.cantidad));
        if (cant === null) throw new ErrorDeUsuario(`cantidad "${i.cantidad}" de «${i.nombre}» no válida`);
        objetivo.set(ing.id, cant);
      }
      const hoy = new Map(actuales.filter((a) => a.producto_id === p.id).map((a) => [a.ingrediente_id, a.cantidad]));
      const quitar = [...hoy.keys()].filter((id) => !objetivo.has(id));
      const sumar = [...objetivo.keys()].filter((id) => !hoy.has(id));
      const corregir = [...objetivo].filter(([id, cant]) => hoy.has(id) && ajusteParaIgualar(cant, hoy.get(id)!, 3) !== null);
      const rinde = normalizarCantidad(String(rec.rinde));
      const cambiaRinde = rinde !== null && ajusteParaIgualar(rinde, p.rinde, 3) !== null;
      const cambiaInstrucciones = (rec.instrucciones ?? '').trim() !== (p.instrucciones ?? '').trim() && (rec.instrucciones ?? '').trim() !== '';
      if (!quitar.length && !sumar.length && !corregir.length && !cambiaRinde && !cambiaInstrucciones) continue;
      if (!simular) {
        for (const id of quitar) await quitarIngrediente(s, p.id, id);   // primero quitar: evita una receta circular transitoria
        for (const id of sumar) { await agregarIngrediente(s, p.id, id); await fijarCantidadIngrediente(s, p.id, id, objetivo.get(id)!); }
        for (const [id, cant] of corregir) await fijarCantidadIngrediente(s, p.id, id, cant);
        if (cambiaRinde) await guardarRinde(s, p.id, rinde!);
        if (cambiaInstrucciones) await guardarInstrucciones(s, p.id, rec.instrucciones);
      }
      r.ajustados++;
    } catch (e) {
      r.errores.push(`receta de «${rec.nombre}»: ${(e as Error).message}`);
    }
  }
  const conReceta = new Set(actuales.map((a) => a.producto_id));
  r.soloEnSistema = productos.filter((p) => p.activo && conReceta.has(p.id) && !vistos.has(p.id)).map((p) => p.nombre);
  return r;
}

/**
 * Iguala el saldo de cada caja con un ingreso o egreso de ajuste. Si la caja no existe se crea; si está cerrada se abre
 * contando su saldo actual (sin diferencia de apertura), porque una caja cerrada no admite movimientos.
 */
export async function igualarCajas(s: SesionActiva, cajas: CajaObjetivo[], concepto: string, simular = false): Promise<ResultadoIgualar> {
  exigir(s, 'cajas');
  const r = resultado();
  const existentes = await listarCajasParaAjustes(s);
  const vistas = new Set<string>();
  for (const k of cajas) {
    r.revisados++;
    try {
      const objetivo = normalizarImporte(k.saldo);
      if (objetivo === null) throw new ErrorDeUsuario(`saldo "${k.saldo}" no es un importe válido`);
      let caja = existentes.find((x) => minus(x.nombre) === minus(k.nombre));
      if (caja) vistas.add(caja.id);
      const ajuste = ajusteParaIgualar(objetivo, caja?.saldo ?? '0.00', 2);
      if (!ajuste && caja) continue;
      if (simular) { if (ajuste) r.ajustados++; continue; }
      if (!caja) {
        const id = await guardarCaja(s, null, { nombre: k.nombre, tipo: k.tipo, impuestoTransaccion: 0 });
        vistas.add(id);
        caja = (await listarCajasParaAjustes(s)).find((x) => x.id === id)!;
      }
      if (!ajuste) continue;
      if (!caja.turnoId) {
        // Se abre contando el saldo que ya tiene (una caja con saldo negativo se abre en 0 y la apertura registra la diferencia).
        await abrirCaja(s, caja.id, { contado: caja.saldo.startsWith('-') ? '0' : caja.saldo });
        caja = (await listarCajasParaAjustes(s)).find((x) => x.id === caja!.id)!;
      }
      const falta = ajusteParaIgualar(objetivo, caja.saldo, 2);
      if (!falta) continue;
      const negativo = falta.startsWith('-');
      await movimientoManual(s, caja.id, { tipo: negativo ? 'egreso' : 'ingreso', importe: negativo ? falta.slice(1) : falta, concepto });
      r.ajustados++;
    } catch (e) {
      r.errores.push(`caja ${k.nombre}: ${(e as Error).message}`);
    }
  }
  r.soloEnSistema = existentes.filter((x) => x.activa && !vistas.has(x.id)).map((x) => x.nombre);
  return r;
}

/** Concepto de los ajustes: «Puesta al día con el prototipo (11/12/2026)», con la fecha de Buenos Aires. */
export function conceptoPuestaAlDia(origen: string, fecha = new Date()): string {
  const dia = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric' }).format(fecha);
  return `Puesta al día con ${origen} (${dia})`;
}
