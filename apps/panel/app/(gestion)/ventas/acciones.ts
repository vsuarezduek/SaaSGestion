'use server';
import { revalidatePath } from 'next/cache';
import { ErrorDeUsuario } from '../../../lib/auth.ts';
import { ErrorDePermiso } from '../../../lib/permisos.ts';
import { sesionObligatoria } from '../../../lib/sesion.ts';
import { emitirEnArca, emitirSiCorresponde } from '../../../lib/facturacion.ts';
import { ConflictoDeVersion, descartarAbierta, guardarAbierta } from '../../../lib/ventasAbiertas.ts';
import {
  anularVenta, separarComoRecibo, buscarClientesParaVenta, buscarProductosParaVenta, cerrarVenta, emitirNotaCredito, emitirNotaCreditoLibre, guardarMedioDePago, productosFrecuentesDeCliente,
  type ClienteParaVenta, type ProductoFrecuente, type ProductoParaVenta,
} from '../../../lib/ventas.ts';

export interface ResultadoCierre { error?: string; id?: string; numero?: number; avisosStock?: string[] }

/** Emite en ARCA desde el detalle de la venta (o reintenta un rechazo). */
export async function emitirEnArcaAccion(id: string): Promise<{ error?: string }> {
  const s = await sesionObligatoria();
  try {
    const r = await emitirEnArca(s, id);
    revalidatePath('/ventas', 'layout');
    return r.estado === 'rechazado' ? { error: `ARCA rechazó el comprobante: ${r.detalle ?? ''}` } : {};
  } catch (e) {
    revalidatePath('/ventas', 'layout');
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
}

export async function buscarClientesAccion(q: string): Promise<ClienteParaVenta[]> {
  return buscarClientesParaVenta(await sesionObligatoria(), q);
}

export async function buscarProductosAccion(q: string, listaId: string | null, ids?: string[]): Promise<ProductoParaVenta[]> {
  return buscarProductosParaVenta(await sesionObligatoria(), q, listaId, ids);
}

export async function productosFrecuentesAccion(clienteId: string, listaId: string | null): Promise<ProductoFrecuente[]> {
  return productosFrecuentesDeCliente(await sesionObligatoria(), clienteId, listaId);
}

export async function cerrarVentaAccion(datos: unknown): Promise<ResultadoCierre> {
  const s = await sesionObligatoria();
  try {
    const r = await cerrarVenta(s, datos);
    if (!r.repetida) await emitirSiCorresponde(s, r.id); // D-064: con ARCA conectado se emite sola; si falla, se reintenta desde la venta
    revalidatePath('/ventas', 'layout');
    revalidatePath('/cajas', 'layout');
    revalidatePath('/productos', 'layout');
    return { id: r.id, numero: r.numero, avisosStock: r.avisosStock };
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
}

export async function guardarMedioAccion(id: string | null, datos: unknown): Promise<{ error?: string }> {
  const s = await sesionObligatoria();
  try {
    await guardarMedioDePago(s, id, datos);
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  revalidatePath('/ventas', 'layout');
  return {};
}

export async function anularVentaAccion(id: string, motivo: string): Promise<{ error?: string }> {
  const s = await sesionObligatoria();
  try {
    await anularVenta(s, id, motivo);
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  for (const r of ['/ventas', '/cajas', '/productos', '/clientes']) revalidatePath(r, 'layout');
  return {};
}

export async function separarComoReciboAccion(id: string): Promise<{ error?: string; ventaId?: string; reciboId?: string }> {
  const s = await sesionObligatoria();
  let r;
  try {
    r = await separarComoRecibo(s, id);
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  for (const x of ['/ventas', '/cajas', '/productos', '/clientes']) revalidatePath(x, 'layout');
  return { ventaId: r.ventaId, reciboId: r.recibos[0]?.id };
}

export async function guardarAbiertaAccion(id: string | null, version: number, datos: unknown): Promise<{ id?: string; version?: number; error?: string; conflicto?: boolean }> {
  const s = await sesionObligatoria();
  try {
    const r = await guardarAbierta(s, id, version, datos);
    return { id: r.id, version: r.version };
  } catch (e) {
    if (e instanceof ConflictoDeVersion) return { error: e.message, conflicto: true };
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
}

export async function descartarAbiertaAccion(id: string): Promise<{ error?: string }> {
  const s = await sesionObligatoria();
  try {
    await descartarAbierta(s, id);
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  revalidatePath('/ventas', 'layout');
  revalidatePath('/clientes', 'layout'); // también se descarta desde la ficha del cliente (D-056)
  return {};
}

export async function emitirNotaCreditoAccion(datos: unknown): Promise<{ error?: string; id?: string }> {
  const s = await sesionObligatoria();
  let id: string;
  try {
    id = (await emitirNotaCredito(s, datos)).id;
    await emitirSiCorresponde(s, id);
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  for (const r of ['/ventas', '/cajas', '/productos', '/clientes']) revalidatePath(r, 'layout');
  return { id };
}

export async function emitirNotaCreditoLibreAccion(datos: unknown): Promise<{ error?: string; id?: string }> {
  const s = await sesionObligatoria();
  let id: string;
  try {
    id = (await emitirNotaCreditoLibre(s, datos)).id;
    await emitirSiCorresponde(s, id);
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  for (const r of ['/ventas', '/cajas', '/productos', '/clientes']) revalidatePath(r, 'layout');
  return { id };
}
