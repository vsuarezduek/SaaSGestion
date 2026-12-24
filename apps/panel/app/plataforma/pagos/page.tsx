import Link from 'next/link';
import { aCentavos, formatearPesos } from '../../../../../packages/dominio/src/index.ts';
import { aviso, boton, botonSecundario, campo, error, etiqueta, tarjeta } from '../../../lib/estilos.ts';
import {
  cobroPlataforma, fechaCorta, hoyAr, pagosPlataforma, periodoSugerido, PLANES, PLAZOS, suscripcionesPlataforma,
  NOMBRES_SITUACION, type SuscripcionComercio, type TipoSituacion,
} from '../../../lib/suscripcion.ts';
import { tamanoLegible } from '../../../lib/plataforma.ts';
import { sesionObligatoria } from '../../../lib/sesion.ts';
import { fechaHora } from '../formato.ts';
import { correrCobroAccion, decidirPagoAccion, guardarCobroAccion, guardarSuscripcionAccion } from './acciones.ts';

export const dynamic = 'force-dynamic';


const pesos = (v: string | null) => (v ? formatearPesos(aCentavos(v)) : '—');

export default async function Pagos({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const s = await sesionObligatoria();
  const q = await searchParams;
  const [cobro, pagos, susc] = await Promise.all([cobroPlataforma(s), pagosPlataforma(s), suscripcionesPlataforma(s)]);
  const hoy = hoyAr();
  const porComercio = new Map(susc.map((x) => [x.tenantId, x]));
  const pendientes = pagos.filter((p) => p.decision === null);
  const historial = pagos.filter((p) => p.decision !== null);
  const visibles = susc.filter((x) => x.situacion.tipo !== 'baja');
  const orden: TipoSituacion[] = ['para_suspender', 'atrasado', 'suspendido', 'prueba', 'al_dia', 'sin_cargo', 'baja'];
  visibles.sort((a, b) => orden.indexOf(a.situacion.tipo) - orden.indexOf(b.situacion.tipo) || a.nombre.localeCompare(b.nombre, 'es'));
  const paraSuspender = visibles.filter((x) => x.situacion.tipo === 'para_suspender').length;
  const th = { textAlign: 'left' as const, padding: '6px 8px', fontSize: 12, color: '#5c6d66', borderBottom: '1px solid #d3e6de', whiteSpace: 'nowrap' as const };
  const td = { padding: '6px 8px', borderBottom: '1px solid #eef5f2', fontSize: 13, verticalAlign: 'middle' as const };
  return (
    <main style={{ maxWidth: 1100, margin: '0 auto', padding: 24 }}>
      <h1 style={{ fontFamily: 'Georgia, serif' }}>Pagos</h1>
      <p style={{ color: '#5c6d66', fontSize: 14, marginTop: 0 }}>
        Los comercios transfieren y te mandan el comprobante desde «Mi suscripción». Acá marcás si te llegó o no.
        Al vencer sin pago pasan solos a «Atrasado» y reciben un mail; a los {PLAZOS.avisoSuspension} días, el aviso de que se suspende, y desde los {PLAZOS.suspension} los podés suspender desde su ficha.
      </p>
      {q.ok && <div style={aviso}>{q.ok}</div>}
      {q.error && <div style={error}>{q.error}</div>}
      {paraSuspender > 0 && (
        <div style={error}>{paraSuspender === 1 ? 'Hay un comercio' : `Hay ${paraSuspender} comercios`} con {PLAZOS.suspension} días o más de atraso, para suspender.</div>
      )}

      <h2 style={{ fontSize: 17 }}>Por revisar {pendientes.length > 0 && `(${pendientes.length})`}</h2>
      {pendientes.length === 0 && <div style={tarjeta}>No hay pagos esperando revisión.</div>}
      {pendientes.map((p) => {
        const sc = porComercio.get(p.tenantId);
        const sug = sc ? periodoSugerido(sc.estado, p.plan, hoy) : { desde: hoy, hasta: hoy };
        const distinto = aCentavos(p.importe) !== aCentavos(p.precioPlan);
        return (
          <div key={p.id} style={tarjeta}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <b><Link href={`/plataforma/comercios/${p.tenantId}`} style={{ color: '#1d2b25' }}>{p.comercio}</Link> <span style={{ fontWeight: 400, color: '#5c6d66' }}>({p.slug})</span></b>
              <span style={{ fontSize: 13, color: '#5c6d66' }}>Informado el {fechaHora(p.creadoEn)} por {p.autor}</span>
            </div>
            <div style={{ fontSize: 14, margin: '6px 0' }}>
              Plan <b>{PLANES[p.plan]}</b> ({pesos(p.precioPlan)}) · transfirió <b style={{ color: distinto ? '#b4571a' : undefined }}>{pesos(p.importe)}</b>
              {distinto && <span style={{ color: '#b4571a' }}> (no coincide con el precio)</span>} el {fechaCorta(p.fechaTransferencia)} ·{' '}
              <a href={`/plataforma/pagos/${p.id}/comprobante`} target="_blank" rel="noopener" style={{ color: '#1c9764', fontWeight: 600 }}>Ver comprobante</a>
              <span style={{ fontSize: 12, color: '#8a9a93' }}> ({tamanoLegible(p.comprobanteBytes)})</span>
            </div>
            {p.nota && <div style={{ fontSize: 13, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', background: '#f0f8f5', borderRadius: 8, padding: '6px 10px', marginBottom: 8 }}>{p.nota}</div>}
            {sc && <div style={{ fontSize: 12, color: '#5c6d66', marginBottom: 8 }}>Hoy: {NOMBRES_SITUACION[sc.situacion.tipo].texto}, cubierto hasta el {fechaCorta(sc.estado.cubiertoHasta)}.</div>}
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <form action={decidirPagoAccion} style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                <input type="hidden" name="id" value={p.id} />
                <input type="hidden" name="decision" value="confirmado" />
                <label style={{ ...etiqueta, marginBottom: 0 }}>Cubre desde<input type="date" name="desde" defaultValue={sug.desde} required style={campo} /></label>
                <label style={{ ...etiqueta, marginBottom: 0 }}>hasta<input type="date" name="hasta" defaultValue={sug.hasta} required style={campo} /></label>
                <button style={boton}>Me llegó</button>
              </form>
              <form action={decidirPagoAccion} style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flex: '1 1 260px' }}>
                <input type="hidden" name="id" value={p.id} />
                <input type="hidden" name="decision" value="rechazado" />
                <label style={{ ...etiqueta, marginBottom: 0, flex: 1 }}>Motivo (lo ve el comercio)<input name="motivo" required maxLength={500} placeholder="Por ejemplo: no figura en la cuenta" style={campo} /></label>
                <button style={{ ...botonSecundario, color: '#b4571a' }}>No me llegó</button>
              </form>
            </div>
          </div>
        );
      })}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h2 style={{ fontSize: 17 }}>Comercios</h2>
        <form action={correrCobroAccion}><button style={botonSecundario} title="Se hace solo todos los días; esto lo adelanta">Poner al día estados y avisos</button></form>
      </div>
      <div style={{ ...tarjeta, overflowX: 'auto', padding: 0 }}>
        <table style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead><tr>
            <th style={th}>Comercio</th><th style={th}>Situación</th><th style={th}>Cubierto hasta</th><th style={th}>Plan</th>
            <th style={th}>Prueba hasta · sin cargo</th>
          </tr></thead>
          <tbody>{visibles.map((x) => <Fila key={x.tenantId} x={x} td={td} />)}</tbody>
        </table>
      </div>

      <form action={guardarCobroAccion} style={tarjeta}>
        <h2 style={{ fontSize: 17, marginTop: 0 }}>Datos de cobro</h2>
        <p style={{ fontSize: 13, color: '#5c6d66', marginTop: 0 }}>
          Los ven los comercios en «Mi suscripción» y en los mails. Un cambio de precio rige para los pagos que se informen después;
          los términos piden avisarlo por mail con 30 días de anticipación (podés usar un comunicado). Los meses de prueba valen para las altas nuevas.
          Última modificación: {fechaHora(cobro.actualizadoEn)}.
        </p>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <label style={{ ...etiqueta, flex: '1 1 150px' }}>Precio mensual ($)<input name="mensual" inputMode="decimal" defaultValue={cobro.precios.mensual ?? ''} style={campo} /></label>
          <label style={{ ...etiqueta, flex: '1 1 150px' }}>Precio anual ($)<input name="anual" inputMode="decimal" defaultValue={cobro.precios.anual ?? ''} style={campo} /></label>
          <label style={{ ...etiqueta, flex: '1 1 120px' }}>Meses de prueba<input name="meses" type="number" min={0} max={24} defaultValue={cobro.mesesPrueba} style={campo} /></label>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <label style={{ ...etiqueta, flex: '1 1 200px' }}>Alias<input name="alias" maxLength={60} defaultValue={cobro.alias ?? ''} style={campo} /></label>
          <label style={{ ...etiqueta, flex: '2 1 260px' }}>CBU o CVU<input name="cbu" inputMode="numeric" defaultValue={cobro.cbu ?? ''} style={campo} /></label>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <label style={{ ...etiqueta, flex: '2 1 220px' }}>Titular<input name="titular" maxLength={120} defaultValue={cobro.titular ?? ''} style={campo} /></label>
          <label style={{ ...etiqueta, flex: '1 1 160px' }}>Banco o billetera<input name="banco" maxLength={80} defaultValue={cobro.banco ?? ''} style={campo} /></label>
          <label style={{ ...etiqueta, flex: '1 1 150px' }}>CUIT<input name="cuit" inputMode="numeric" defaultValue={cobro.cuit ?? ''} style={campo} /></label>
        </div>
        <button style={boton}>Guardar</button>
      </form>

      <h2 style={{ fontSize: 17 }}>Historial</h2>
      {historial.length === 0 && <div style={tarjeta}>Todavía no hay pagos revisados.</div>}
      {historial.length > 0 && (
        <div style={{ ...tarjeta, overflowX: 'auto', padding: 0 }}>
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead><tr>
              <th style={th}>Comercio</th><th style={th}>Plan</th><th style={th}>Importe</th><th style={th}>Transferencia</th>
              <th style={th}>Resultado</th><th style={th}>Comprobante</th><th style={th}></th>
            </tr></thead>
            <tbody>
              {historial.map((p) => (
                <tr key={p.id}>
                  <td style={td}>{p.comercio}</td>
                  <td style={td}>{PLANES[p.plan]}</td>
                  <td style={td}>{pesos(p.importe)}</td>
                  <td style={td}>{fechaCorta(p.fechaTransferencia)}</td>
                  <td style={td}>
                    {p.decision === 'confirmado' && <span style={{ color: '#1c9764' }}>Me llegó · {fechaCorta(p.periodoDesde)} al {fechaCorta(p.periodoHasta)}</span>}
                    {p.decision === 'rechazado' && <span style={{ color: '#b4571a' }}>No me llegó: {p.motivo}</span>}
                    {p.decision === 'anulado' && <span style={{ color: '#8a9a93' }}>Confirmación anulada: {p.motivo}</span>}
                    <div style={{ fontSize: 11, color: '#8a9a93' }}>{fechaHora(p.decididoEn)} · {p.decididoPor}</div>
                  </td>
                  <td style={td}><a href={`/plataforma/pagos/${p.id}/comprobante`} target="_blank" rel="noopener" style={{ color: '#1c9764' }}>Ver</a></td>
                  <td style={td}>
                    {p.decision === 'confirmado' && (
                      <details>
                        <summary style={{ cursor: 'pointer', fontSize: 12, color: '#b4571a' }}>Anular</summary>
                        <form action={decidirPagoAccion} style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                          <input type="hidden" name="id" value={p.id} />
                          <input type="hidden" name="decision" value="anulado" />
                          <input name="motivo" required maxLength={500} placeholder="Motivo" style={{ ...campo, marginTop: 0, padding: 6 }} />
                          <button style={{ ...botonSecundario, padding: '6px 10px' }}>Anular</button>
                        </form>
                      </details>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

function Fila({ x, td }: { x: SuscripcionComercio; td: React.CSSProperties }) {
  const sit = NOMBRES_SITUACION[x.situacion.tipo];
  const detalle = x.situacion.diasAtraso > 0 ? `${x.situacion.diasAtraso} día${x.situacion.diasAtraso === 1 ? '' : 's'} de atraso`
    : x.situacion.diasRestantes !== null ? (x.situacion.diasRestantes === 0 ? 'vence hoy' : `faltan ${x.situacion.diasRestantes} días`) : '';
  return (
    <tr>
      <td style={td}><Link href={`/plataforma/comercios/${x.tenantId}`} style={{ color: '#1d2b25', fontWeight: 600 }}>{x.nombre}</Link> <span style={{ color: '#8a9a93' }}>{x.slug}</span></td>
      <td style={td}>
        <b style={{ color: sit.color }}>{sit.texto}</b>
        {detalle && <span style={{ color: '#5c6d66' }}> · {detalle}</span>}
        {x.estado.pendientes > 0 && <span style={{ color: '#1b5f63' }}> · {x.estado.pendientes} pago{x.estado.pendientes === 1 ? '' : 's'} por revisar</span>}
        {x.situacion.tipo === 'para_suspender' && <> · <Link href={`/plataforma/comercios/${x.tenantId}`} style={{ color: '#a3261b' }}>suspender</Link></>}
      </td>
      <td style={td}>{x.estado.sinCargo ? '—' : fechaCorta(x.estado.cubiertoHasta)}</td>
      <td style={td}>{x.estado.plan ? PLANES[x.estado.plan] : '—'}</td>
      <td style={td}>
        <form action={guardarSuscripcionAccion} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input type="hidden" name="tenant" value={x.tenantId} />
          <input type="date" name="pruebaHasta" defaultValue={x.estado.pruebaHasta} required style={{ ...campo, marginTop: 0, padding: 5, width: 150 }} />
          <label style={{ fontSize: 13, whiteSpace: 'nowrap' }}><input type="checkbox" name="sinCargo" value="si" defaultChecked={x.estado.sinCargo} /> Sin cargo</label>
          <button style={{ ...botonSecundario, padding: '5px 10px' }}>Guardar</button>
        </form>
      </td>
    </tr>
  );
}
