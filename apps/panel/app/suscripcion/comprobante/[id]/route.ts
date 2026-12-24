import { sesionActual, sesionSuspendida } from '../../../../lib/sesion.ts';
import { comprobanteDelComercio, respuestaComprobante } from '../../../../lib/suscripcion.ts';

export const dynamic = 'force-dynamic';

/** El comprobante de un pago propio, para el administrador del comercio (también si está suspendido). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const s = (await sesionActual()) ?? (await sesionSuspendida());
  if (!s) return new Response('Ingresá para ver el comprobante', { status: 401 });
  const c = await comprobanteDelComercio(s, (await params).id);
  if (!c) return new Response('No encontrado', { status: 404 });
  return respuestaComprobante(c);
}
