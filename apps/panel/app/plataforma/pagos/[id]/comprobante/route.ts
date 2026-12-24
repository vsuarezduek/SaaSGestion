import { comprobantePlataforma, respuestaComprobante } from '../../../../../lib/suscripcion.ts';
import { sesionActual } from '../../../../../lib/sesion.ts';

export const dynamic = 'force-dynamic';

/** Comprobante de un pago informado, para la plataforma. Aislado: sin scripts ni nada que lo rodee. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const s = await sesionActual();
  if (!s) return new Response('Ingresá para ver el comprobante', { status: 401 });
  let c;
  try { c = await comprobantePlataforma(s, (await params).id); } catch { return new Response('No encontrado', { status: 404 }); }
  if (!c) return new Response('No encontrado', { status: 404 });
  return respuestaComprobante(c);
}
