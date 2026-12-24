import Link from 'next/link';
import { aCentavos, formatearPesos } from '../../../../packages/dominio/src/index.ts';
import { aviso, boton, campo, error, etiqueta, tarjeta } from '../../lib/estilos.ts';
import { sesionParaSuscripcion } from '../../lib/sesion.ts';
import { fechaCorta, MAX_COMPROBANTE_BYTES, miSuscripcion, NOMBRES_SITUACION, PLANES, PLAZOS, type Plan } from '../../lib/suscripcion.ts';
import { MARCA } from '../../lib/marca.ts';
import { TERMINOS_VERSION } from '../../lib/terminos.ts';
import { informarPagoAccion } from './acciones.ts';
import Copiar from './Copiar.tsx';

export const dynamic = 'force-dynamic';

const pesos = (v: string | null) => (v ? formatearPesos(aCentavos(v)) : '—');
const fechaHora = (d: Date | null) => d ? d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '—';

export default async function MiSuscripcion({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { sesion, suspendido } = await sesionParaSuscripcion();
  const q = await searchParams;
  const admin = sesion.rol === 'administrador';
  const m = await miSuscripcion(sesion);
  const { estado: e, situacion: sit, cobro } = m;
  const nombre = NOMBRES_SITUACION[sit.tipo];
  const planes = (Object.keys(PLANES) as Plan[]).filter((p) => cobro.precios[p]);
  const pendiente = m.pagos.find((p) => p.decision === null);
  const resumen = (() => {
    switch (sit.tipo) {
      case 'sin_cargo': return 'Tu cuenta es sin cargo: no tenés que pagar nada.';
      case 'prueba': return `Estás en la prueba gratuita hasta el ${fechaCorta(e.cubiertoHasta)}${sit.diasRestantes === 0 ? ' (termina hoy)' : ` (faltan ${sit.diasRestantes} días)`}. Para seguir después, elegí un plan y pagalo por transferencia.`;
      case 'al_dia': return `Tu suscripción está paga hasta el ${fechaCorta(e.cubiertoHasta)}${e.plan ? ` (plan ${PLANES[e.plan].toLowerCase()})` : ''}. Podés pagar el próximo período cuando quieras: se suma a continuación.`;
      case 'atrasado': case 'para_suspender': return `Tu suscripción venció el ${fechaCorta(e.cubiertoHasta)} y no tenemos registrado el pago. Si no se cancela, la cuenta será suspendida a partir del ${fechaCorta(sit.suspendeDesde)}.`;
      case 'suspendido': return 'La cuenta está suspendida. Informá el pago y se reactiva apenas lo confirmemos. Tus datos están guardados.';
      case 'baja': return 'La cuenta está dada de baja.';
    }
  })();
  const fila = (k: string, v: string | null, copiar = false) => v && (
    <div style={{ display: 'flex', gap: 8, padding: '4px 0', borderBottom: '1px solid #eef5f2', alignItems: 'center' }}>
      <span style={{ color: '#5c6d66', minWidth: 110, fontSize: 13 }}>{k}</span><b style={{ overflowWrap: 'anywhere' }}>{v}</b>{copiar && <Copiar texto={v} />}
    </div>
  );
  return (
    <main style={{ maxWidth: 680, margin: '0 auto', padding: 24 }}>
      <h1 style={{ fontFamily: 'Georgia, serif' }}>Mi suscripción</h1>
      {q.ok && <div style={aviso}>{q.ok}</div>}
      {q.error && <div style={error}>{q.error}</div>}
      <div style={{ ...tarjeta, borderColor: ['atrasado', 'para_suspender', 'suspendido'].includes(sit.tipo) ? '#e8b597' : '#d3e6de' }}>
        <div style={{ fontSize: 13, color: '#5c6d66' }}>Estado</div>
        <div style={{ fontSize: 22, fontWeight: 700, color: nombre.color }}>{nombre.texto}</div>
        <p style={{ marginBottom: 0 }}>{resumen}</p>
        {pendiente && <p style={{ marginBottom: 0, color: '#1b5f63' }}>Estamos revisando el pago que informaste el {fechaHora(pendiente.creadoEn)}. Te avisamos por mail.</p>}
      </div>

      {!admin && sit.tipo !== 'sin_cargo' && <div style={tarjeta}>Los pagos los informa un administrador del comercio.</div>}

      {admin && sit.tipo !== 'sin_cargo' && sit.tipo !== 'baja' && (
        <>
          <div style={tarjeta}>
            <h2 style={{ fontSize: 17, marginTop: 0 }}>Cómo pagar</h2>
            <p style={{ fontSize: 14, marginTop: 0 }}>Transferí el importe del plan que elijas a esta cuenta y después informalo abajo con el comprobante.</p>
            {planes.map((p) => fila(`Plan ${PLANES[p].toLowerCase()}`, pesos(cobro.precios[p])))}
            {fila('Alias', cobro.alias, true)}
            {fila('CBU / CVU', cobro.cbu, true)}
            {fila('Titular', cobro.titular)}
            {fila('Banco', cobro.banco)}
            {fila('CUIT', cobro.cuit)}
            {!cobro.alias && !cobro.cbu && <p style={{ color: '#b4571a', fontSize: 14 }}>Todavía no cargamos la cuenta para transferir. Escribinos por Soporte.</p>}
          </div>

          {planes.length > 0 && (
            <form action={informarPagoAccion} style={tarjeta}>
              <h2 style={{ fontSize: 17, marginTop: 0 }}>Informar pago</h2>
              <input type="hidden" name="terminos" value={TERMINOS_VERSION} />
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                <label style={{ ...etiqueta, flex: '1 1 180px' }}>Plan
                  <select name="plan" defaultValue={e.plan ?? 'mensual'} style={campo}>
                    {planes.map((p) => <option key={p} value={p}>{PLANES[p]}: {pesos(cobro.precios[p])}</option>)}
                  </select>
                </label>
                <label style={{ ...etiqueta, flex: '1 1 140px' }}>Importe transferido ($)<input name="importe" required inputMode="decimal" style={campo} /></label>
                <label style={{ ...etiqueta, flex: '1 1 150px' }}>Fecha de la transferencia<input name="fecha" type="date" required max={m.hoy} defaultValue={m.hoy} style={campo} /></label>
              </div>
              <label style={etiqueta}>Comprobante (foto o PDF, hasta {Math.round(MAX_COMPROBANTE_BYTES / 1024 / 1024)} MB)
                <input name="comprobante" type="file" required accept="image/png,image/jpeg,application/pdf" style={campo} />
              </label>
              <label style={etiqueta}>Nota (opcional)<textarea name="nota" maxLength={1000} rows={2} style={campo} /></label>
              <label style={{ display: 'flex', gap: 8, fontSize: 13, marginBottom: 12 }}>
                <input type="checkbox" name="acepto" value="si" required />
                <span>Acepto el plan elegido, con su precio y período, y los <Link href="/terminos" target="_blank" style={{ color: '#1c9764' }}>términos y condiciones</Link>.</span>
              </label>
              <button style={boton}>Informar pago</button>
            </form>
          )}
        </>
      )}

      {admin && m.pagos.length > 0 && (
        <div style={tarjeta}>
          <h2 style={{ fontSize: 17, marginTop: 0 }}>Pagos informados</h2>
          {m.pagos.map((p) => (
            <div key={p.id} style={{ padding: '8px 0', borderBottom: '1px solid #eef5f2', fontSize: 14 }}>
              <div>
                {fechaCorta(p.fechaTransferencia)} · plan {PLANES[p.plan].toLowerCase()} · {pesos(p.importe)} ·{' '}
                <a href={`/suscripcion/comprobante/${p.id}`} target="_blank" rel="noopener" style={{ color: '#1c9764' }}>comprobante</a>
              </div>
              <div style={{ fontSize: 13 }}>
                {p.decision === null && <span style={{ color: '#1b5f63' }}>En revisión</span>}
                {p.decision === 'confirmado' && <span style={{ color: '#1c9764' }}>Confirmado: cubre del {fechaCorta(p.periodoDesde)} al {fechaCorta(p.periodoHasta)}</span>}
                {p.decision === 'rechazado' && <span style={{ color: '#b4571a' }}>No lo pudimos confirmar: {p.motivo}</span>}
                {p.decision === 'anulado' && <span style={{ color: '#8a9a93' }}>Confirmación anulada: {p.motivo}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      <p style={{ fontSize: 13, color: '#5c6d66' }}>
        ¿Dudas con el pago? {suspendido ? <>Escribinos a <a href={`mailto:${MARCA.contacto}`} style={{ color: '#1c9764' }}>{MARCA.contacto}</a>.</> : <>Escribinos por <Link href="/soporte" style={{ color: '#1c9764' }}>Soporte</Link>.</>}
      </p>
      <p style={{ fontSize: 12, color: '#8a9a93' }}>Si falta un pago, avisamos por mail y la cuenta se puede suspender a los {PLAZOS.suspension} días de atraso.</p>
    </main>
  );
}
