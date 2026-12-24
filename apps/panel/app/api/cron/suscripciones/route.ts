import { correrCobro, cronAutorizado } from '../../../../lib/suscripcion.ts';

export const dynamic = 'force-dynamic';

/**
 * Corrida diaria del cobro (D-107): la llama el cron de Vercel (vercel.json) con `Authorization: Bearer <CRON_SECRET>`.
 * Pone al día los estados y manda los avisos de vencimiento. Sin CRON_SECRET no corre.
 */
export async function GET(req: Request): Promise<Response> {
  if (!cronAutorizado(req.headers.get('authorization'))) return new Response('No autorizado', { status: 401 });
  const r = await correrCobro();
  const enviados = r.avisos.filter((a) => a.resultado === 'enviado').length;
  console.log(`[cron suscripciones] estados cambiados: ${r.estadosCambiados}, avisos: ${r.avisos.length} (enviados: ${enviados})`);
  return Response.json({ estadosCambiados: r.estadosCambiados, avisos: r.avisos.length, enviados });
}
