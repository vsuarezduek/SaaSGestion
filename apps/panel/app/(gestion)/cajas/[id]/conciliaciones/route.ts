import { ErrorDeUsuario } from '../../../../../lib/auth.ts';
import { historialDeConciliaciones } from '../../../../../lib/conciliaciones.ts';
import { aCsv } from '../../../../../lib/csv.ts';
import { exigir, ErrorDePermiso } from '../../../../../lib/permisos.ts';
import { sesionActual } from '../../../../../lib/sesion.ts';

export const dynamic = 'force-dynamic';

const fecha = (d: Date) => new Date(d).toLocaleString('es-AR', { hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' });

/** GET /cajas/:id/conciliaciones → historial de conciliaciones de la caja en CSV (D-048). Pide el permiso «descargar». */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const s = await sesionActual();
  if (!s) return new Response('Ingresá para descargar', { status: 401 });
  try {
    exigir(s, 'descargar');
    const { id } = await params;
    const filas = await historialDeConciliaciones(s, id, 5000);
    const csv = aCsv([
      ['numero', 'fecha', 'caja', 'destino', 'movimientos', 'esperado', 'neto', 'diferencia', 'motivo', 'saldo_app', 'usuario', 'estado', 'motivo_deshacer'],
      ...filas.map((f) => [String(f.numero), fecha(f.fecha), f.caja, f.destino ?? '', String(f.movimientos), f.esperado, f.neto, f.diferencia, f.motivo ?? '', f.saldoApp ?? '', f.usuario ?? '', f.estado, f.motivoDeshacer ?? '']),
    ]);
    return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="conciliaciones.csv"', 'cache-control': 'no-store' } });
  } catch (e) {
    if (e instanceof ErrorDePermiso || e instanceof ErrorDeUsuario) return new Response(e.message, { status: 403 });
    throw e;
  }
}
