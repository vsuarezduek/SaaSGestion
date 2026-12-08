import { ErrorDeUsuario } from '../../../../../lib/auth.ts';
import { aCsv } from '../../../../../lib/csv.ts';
import { exigir, ErrorDePermiso } from '../../../../../lib/permisos.ts';
import { resumenRevendedor } from '../../../../../lib/revendedores.ts';
import { sesionActual } from '../../../../../lib/sesion.ts';

export const dynamic = 'force-dynamic';

const fecha = (d: Date) => new Date(d).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });

/** GET /proveedores/:id/comisiones → comisiones del revendedor por venta (D-047). Pide el permiso «descargar». */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const s = await sesionActual();
  if (!s) return new Response('Ingresá para descargar', { status: 401 });
  try {
    exigir(s, 'descargar');
    const { id } = await params;
    const r = await resumenRevendedor(s, id);
    if (!r) return new Response('El proveedor no existe', { status: 404 });
    const csv = aCsv([
      ['fecha', 'venta', 'cliente', 'total', 'devuelto', 'base', 'sobre', 'porcentaje', 'comision', 'acreditada', 'pendiente'],
      ...r.ventas.map((v) => [fecha(v.fecha), String(v.numero), v.cliente, v.total, v.devuelto, v.baseImponible, v.base === 'con_iva' ? 'con IVA' : 'sin IVA', v.pct, v.generada, v.acreditada, v.pendiente]),
    ]);
    return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="comisiones.csv"', 'cache-control': 'no-store' } });
  } catch (e) {
    if (e instanceof ErrorDePermiso || e instanceof ErrorDeUsuario) return new Response(e.message, { status: 403 });
    throw e;
  }
}
