'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { marcarParaPedir } from '../../../lib/aPedir.ts';
import { archivarProducto, duplicarProducto, eliminarProducto, guardarProducto, listarProductos, type FilaProducto } from '../../../lib/catalogo.ts';
import { ErrorDeUsuario } from '../../../lib/auth.ts';
import { ErrorDePermiso } from '../../../lib/permisos.ts';
import { fijarStockDesdeFicha, registrarStock, revertirStock } from '../../../lib/stock.ts';
import { modificacionMasiva, type EntradaMasiva, type ResultadoMasiva } from '../../../lib/masiva.ts';
import { sesionObligatoria } from '../../../lib/sesion.ts';

export interface Resultado {
  error?: string;
}

/**
 * Guarda y se queda en la pantalla, sin volver a cargar nada más (D-078): un producto existente devuelve su ficha actualizada
 * en la misma respuesta; uno nuevo devuelve su id, y el formulario queda listo para cargar el siguiente.
 */
export async function guardarProductoAccion(id: string | null, datos: unknown): Promise<Resultado & { id?: string }> {
  const s = await sesionObligatoria();
  let guardado: string;
  try {
    guardado = await guardarProducto(s, id, datos);
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  if (id !== null) revalidatePath(`/productos/${id}`);
  return { id: guardado };
}

export async function archivarProductoAccion(id: string, activo: boolean): Promise<void> {
  const s = await sesionObligatoria();
  await archivarProducto(s, id, activo);
  redirect('/productos');
}

/** Duplicar producto (D-057): crea la copia y abre su ficha para revisarla. */
export async function duplicarProductoAccion(id: string): Promise<Resultado> {
  const s = await sesionObligatoria();
  let nuevo: string;
  try {
    nuevo = await duplicarProducto(s, id);
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  revalidatePath('/productos', 'layout');
  redirect(`/productos/${nuevo}?duplicado=1`);
}

export async function eliminarProductoAccion(id: string): Promise<Resultado> {
  const s = await sesionObligatoria();
  try {
    await eliminarProducto(s, id);
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  revalidatePath('/productos', 'layout');
  redirect('/productos');
}

export async function movimientoStockAccion(productoId: string, datos: unknown): Promise<Resultado> {
  const s = await sesionObligatoria();
  try {
    await registrarStock(s, productoId, datos);
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  revalidatePath(`/productos/${productoId}`);
  return {};
}

/** Stock actual, ideal o mínimo editado en la ficha (D-082). Devuelve los tres valores como quedaron. */
export async function fijarStockAccion(productoId: string, datos: unknown): Promise<Resultado & { valores?: { stock: string; ideal: string; minimo: string } }> {
  const s = await sesionObligatoria();
  let valores: { stock: string; ideal: string; minimo: string };
  try {
    valores = await fijarStockDesdeFicha(s, productoId, datos);
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  revalidatePath(`/productos/${productoId}`);   // el libro de stock de abajo muestra el ajuste
  return { valores };
}

export async function revertirStockAccion(productoId: string, movimientoId: string): Promise<Resultado> {
  const s = await sesionObligatoria();
  try {
    await revertirStock(s, productoId, movimientoId);
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  revalidatePath(`/productos/${productoId}`);
  return {};
}

export async function masivaAccion(entrada: EntradaMasiva, simular: boolean): Promise<{ error?: string; resultado?: ResultadoMasiva }> {
  const s = await sesionObligatoria();
  try {
    const resultado = await modificacionMasiva(s, entrada, { simular });
    if (!simular) revalidatePath('/productos', 'layout');
    return { resultado };
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
}

export async function marcarParaPedirAccion(id: string, marcado: boolean): Promise<Resultado> {
  const s = await sesionObligatoria();
  try {
    await marcarParaPedir(s, id, marcado);
  } catch (e) {
    if (e instanceof ErrorDeUsuario || e instanceof ErrorDePermiso) return { error: e.message };
    throw e;
  }
  revalidatePath('/', 'layout');   // la ficha y el Inicio
  return {};
}

/** Buscador de la pantalla Productos (como el prototipo): resultados mientras se escribe, por nombre o código y tipo. */
export async function buscarProductosAccion(q: string, tipo: string): Promise<FilaProducto[]> {
  return (await listarProductos(await sesionObligatoria(), { q, tipo: tipo || undefined, limite: 40 })).filas;
}
