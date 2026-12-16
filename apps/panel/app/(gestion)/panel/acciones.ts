'use server';
import { revalidatePath } from 'next/cache';
import { ErrorDePermiso } from '../../../lib/permisos.ts';
import { ErrorDeUsuario } from '../../../lib/auth.ts';
import { agregarMercaderiaManual, quitarDelPedido, quitarMercaderiaManual } from '../../../lib/aPedir.ts';
import { sesionObligatoria } from '../../../lib/sesion.ts';
import { moverPedido } from '../../../lib/ventasAbiertas.ts';
import { agregarAProduccion, moverProduccion, quitarManualDeProduccion } from '../../../lib/produccion.ts';
import { registrarElaboracion } from '../../../lib/recetas.ts';

type Resultado = { error?: string };

async function intentar(f: () => Promise<unknown>): Promise<Resultado> {
  try { await f(); } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  revalidatePath('/panel');
  return {};
}

export async function agregarMercaderiaAccion(datos: { descripcion: string; cantidad: string; proveedorId: string | null }): Promise<Resultado> {
  const s = await sesionObligatoria();
  return intentar(() => agregarMercaderiaManual(s, datos));
}

export async function quitarMercaderiaAccion(id: string): Promise<Resultado> {
  const s = await sesionObligatoria();
  return intentar(() => quitarMercaderiaManual(s, id));
}

/** Quitar un producto del catálogo del pedido pendiente (D-088). */
export async function quitarDelPedidoAccion(productoId: string): Promise<Resultado> {
  const s = await sesionObligatoria();
  return intentar(() => quitarDelPedido(s, productoId));
}

/** Orden de los pedidos y de la producción: la pantalla ya lo cambió, así que no se vuelve a armar el Inicio. */
async function sinRecargar(f: () => Promise<unknown>): Promise<Resultado> {
  try { await f(); } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  return {};
}

export async function moverPedidoAccion(id: string, direccion: 'arriba' | 'abajo'): Promise<Resultado> {
  const s = await sesionObligatoria();
  return sinRecargar(() => moverPedido(s, id, direccion));
}

export async function moverProduccionAccion(productoId: string, direccion: 'arriba' | 'abajo'): Promise<Resultado> {
  const s = await sesionObligatoria();
  return sinRecargar(() => moverProduccion(s, productoId, direccion));
}

export async function agregarProduccionAccion(productoId: string, cantidad: string): Promise<Resultado> {
  const s = await sesionObligatoria();
  return intentar(() => agregarAProduccion(s, productoId, cantidad));
}

export async function quitarProduccionManualAccion(productoId: string): Promise<Resultado> {
  const s = await sesionObligatoria();
  return intentar(() => quitarManualDeProduccion(s, productoId));
}

/** «Elaborar» desde la lista de producción: la misma elaboración que en la ficha del producto (mueve stock con su libro). */
export async function elaborarDesdeInicioAccion(productoId: string, clave: string, cantidad: string): Promise<Resultado & { aviso?: string }> {
  const s = await sesionObligatoria();
  let aviso: string | undefined;
  const r = await intentar(async () => {
    const e = await registrarElaboracion(s, { clave, productoId, cantidad, fecha: '', nota: 'Desde la lista de producción' });
    if (e.faltantes.length) aviso = `Quedó stock negativo en: ${e.faltantes.map((f) => f.nombre).join(', ')}`;
  });
  if (!r.error) revalidatePath('/productos', 'layout');
  return { ...r, aviso };
}
