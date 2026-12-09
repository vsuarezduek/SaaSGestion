'use client';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { aCentavos, formatearPesos, normalizarImporte } from '../../../../../../../packages/dominio/src/index.ts';
import { boton, botonSecundario, campo, error as estiloError, etiqueta, tarjeta } from '../../../../../lib/estilos.ts';
import { conciliarAccion, configConciliacionAccion } from '../../conciliaciones-acciones.ts';

type Frecuencia = 'diaria' | 'semanal' | 'quincenal' | 'mensual';
interface Props {
  caja: { id: string; nombre: string; saldo: string; abierta: boolean };
  config: { destinoId: string | null; destino: string | null; frecuencia: Frecuencia | null };
  destinos: { id: string; nombre: string }[];
  esAdmin: boolean;
  ultima: string | null;
  pendientes: { id: string; fecha: string; dia: string; tipo: string; concepto: string; importe: string; usuario: string }[];
}
const TIPOS: Record<string, string> = {
  ingreso: 'Ingreso', egreso: 'Egreso', transferencia_salida: 'Transferencia', transferencia_entrada: 'Transferencia', apertura_diferencia: 'Dif. apertura',
  cierre_diferencia: 'Dif. cierre', traspaso_salida: 'Traspaso', traspaso_entrada: 'Traspaso', cobro_venta: 'Venta', comision_venta: 'Comisión', cobro_recibo: 'Recibo',
  comision_recibo: 'Comisión', devolucion_venta: 'Nota de crédito', devolucion_pago: 'Devolución', pago_compra: 'Compra', impuesto_compra: 'Impuesto', pago_orden: 'Orden de pago', impuesto_orden: 'Impuesto',
};
const FRECUENCIAS: [Frecuencia, string][] = [['diaria', 'Diaria'], ['semanal', 'Semanal'], ['quincenal', 'Quincenal'], ['mensual', 'Mensual']];
const gris = { fontSize: 12, color: '#5c6d66' } as const;

export default function Conciliar({ caja, config, destinos, esAdmin, ultima, pendientes }: Props) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [pend, iniciar] = useTransition();
  const [cfg, setCfg] = useState({ destinoId: config.destinoId ?? '', frecuencia: config.frecuencia ?? '' });
  const [tildados, setTildados] = useState<Set<string>>(new Set());
  const [neto, setNeto] = useState('');
  const [motivo, setMotivo] = useState('');
  const [saldoApp, setSaldoApp] = useState('');
  const [nota, setNota] = useState('');
  const [ajustar, setAjustar] = useState(false);
  const [hasta, setHasta] = useState('');

  const esperado = useMemo(() => pendientes.filter((m) => tildados.has(m.id)).reduce((a, m) => a + aCentavos(m.importe), 0), [pendientes, tildados]);
  const netoC = neto.trim() === '' ? null : (() => { const n = normalizarImporte(neto); return n === null ? NaN : aCentavos(n); })();
  const diferencia = netoC === null || Number.isNaN(netoC) ? null : netoC - esperado;
  const alternar = (id: string) => setTildados((t) => { const n = new Set(t); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const $ = (c: number) => formatearPesos(c);
  const celda = { padding: '6px 8px', borderBottom: '1px solid #d3e6de', fontSize: 14, textAlign: 'left' as const };

  const guardarCfg = () => iniciar(async () => {
    const r = await configConciliacionAccion(caja.id, { destinoId: cfg.destinoId || null, frecuencia: cfg.frecuencia || null });
    setMsg(r.error ? { ok: false, texto: r.error } : { ok: true, texto: 'Configuración guardada.' });
    if (!r.error) router.refresh();
  });
  const confirmar = () => iniciar(async () => {
    setMsg(null);
    if (tildados.size === 0) { setMsg({ ok: false, texto: 'Tildá los movimientos que la app liquidó' }); return; }
    if (netoC === null || Number.isNaN(netoC)) { setMsg({ ok: false, texto: 'Cargá el neto que acreditó la app o el banco' }); return; }
    if (diferencia !== 0 && motivo.trim() === '') { setMsg({ ok: false, texto: 'Hay diferencia: indicá el motivo (comisión, retención, contracargo…)' }); return; }
    const r = await conciliarAccion({ cajaId: caja.id, movimientos: [...tildados], neto, motivo, saldoApp, nota, fecha: '', ajustarASaldoApp: ajustar });
    if (r.error) { setMsg({ ok: false, texto: r.error }); return; }
    router.push(`/cajas/conciliaciones/${r.id}`);
  });

  return (
    <>
      {msg && <div style={msg.ok ? { color: '#1c9764', marginBottom: 8 } : estiloError}>{msg.texto}</div>}
      <div style={tarjeta}>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 14 }}>
          <span>Saldo en el sistema: <b>{caja.saldo}</b></span>
          <span>Última conciliación: <b>{ultima ?? 'nunca'}</b></span>
          <span>Destino: <b>{config.destino ?? 'el dinero queda en esta caja'}</b></span>
          <span>Frecuencia: <b>{FRECUENCIAS.find(([f]) => f === config.frecuencia)?.[1] ?? 'sin aviso'}</b></span>
        </div>
        {esAdmin && (
          <details style={{ marginTop: 8 }}>
            <summary style={{ cursor: 'pointer', color: '#1c9764', fontSize: 13 }}>Configurar destino y frecuencia</summary>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', marginTop: 8 }}>
              <label style={{ ...etiqueta, flex: '1 1 200px', marginBottom: 0 }}>Caja destino del neto
                <select style={campo} value={cfg.destinoId} onChange={(e) => setCfg({ ...cfg, destinoId: e.target.value })}>
                  <option value="">Ninguna (queda en esta caja)</option>
                  {destinos.map((d) => (<option key={d.id} value={d.id}>{d.nombre}</option>))}
                </select>
              </label>
              <label style={{ ...etiqueta, flex: '1 1 160px', marginBottom: 0 }}>Frecuencia (aviso en el Inicio)
                <select style={campo} value={cfg.frecuencia} onChange={(e) => setCfg({ ...cfg, frecuencia: e.target.value })}>
                  <option value="">Sin aviso</option>
                  {FRECUENCIAS.map(([f, t]) => (<option key={f} value={f}>{t}</option>))}
                </select>
              </label>
              <button type="button" style={botonSecundario} disabled={pend} onClick={guardarCfg}>Guardar</button>
            </div>
          </details>
        )}
      </div>

      <div style={{ ...tarjeta, overflowX: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <b>Movimientos pendientes ({pendientes.length})</b>
          {pendientes.length > 0 && (
            <span style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <button type="button" style={botonSecundario} onClick={() => setTildados(new Set(pendientes.map((m) => m.id)))}>Todos</button>
              <button type="button" style={botonSecundario} onClick={() => setTildados(new Set())}>Ninguno</button>
              <input type="date" style={{ ...campo, marginTop: 0, width: 150 }} value={hasta} onChange={(e) => setHasta(e.target.value)} aria-label="Hasta la fecha" />
              <button type="button" style={botonSecundario} disabled={!hasta} onClick={() => setTildados(new Set(pendientes.filter((m) => m.dia <= hasta).map((m) => m.id)))}>Hasta esa fecha</button>
            </span>
          )}
        </div>
        <div style={gris}>Tildá los que la app o el banco ya liquidó. Los conciliados no se pueden anular hasta deshacer la conciliación.</div>
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}>
          <thead><tr><th style={celda}></th><th style={celda}>Fecha</th><th style={celda}>Tipo</th><th style={celda}>Concepto</th><th style={celda}>Importe</th></tr></thead>
          <tbody>
            {pendientes.map((m) => (
              <tr key={m.id} onClick={() => alternar(m.id)} style={{ cursor: 'pointer', background: tildados.has(m.id) ? '#f0f8f5' : undefined }}>
                <td style={celda}><input type="checkbox" checked={tildados.has(m.id)} onChange={() => alternar(m.id)} onClick={(e) => e.stopPropagation()} /></td>
                <td style={celda}>{m.fecha}</td><td style={celda}>{TIPOS[m.tipo] ?? m.tipo}</td><td style={celda}>{m.concepto}</td>
                <td style={{ ...celda, textAlign: 'right' }}>{$(aCentavos(m.importe))}</td>
              </tr>
            ))}
            {pendientes.length === 0 && <tr><td style={celda} colSpan={5}>No hay movimientos pendientes de conciliar.</td></tr>}
          </tbody>
        </table>
      </div>

      {pendientes.length > 0 && (
        <div style={tarjeta}>
          <div style={{ fontSize: 15 }}>Esperado ({tildados.size} mov.): <b>{$(esperado)}</b></div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', marginTop: 8 }}>
            <label style={{ ...etiqueta, flex: '1 1 180px', marginBottom: 0 }}>Neto acreditado
              <input style={campo} inputMode="decimal" value={neto} onChange={(e) => setNeto(e.target.value)} placeholder={(esperado / 100).toFixed(2).replace('.', ',')} />
            </label>
            <button type="button" style={botonSecundario} onClick={() => setNeto((esperado / 100).toFixed(2).replace('.', ','))}>Igual a lo esperado</button>
            <label style={{ ...etiqueta, flex: '1 1 180px', marginBottom: 0 }}>Saldo que muestra la app (opcional)
              <input style={campo} inputMode="decimal" value={saldoApp} onChange={(e) => setSaldoApp(e.target.value)} />
            </label>
          </div>
          {diferencia !== null && (
            <div style={{ marginTop: 8, fontSize: 14, color: diferencia === 0 ? '#1c9764' : '#b4571a' }}>
              {diferencia === 0 ? 'Sin diferencia.' : `Diferencia ${$(diferencia)} (${diferencia < 0 ? 'acreditó menos' : 'acreditó más'} de lo esperado): queda registrada en la caja.`}
            </div>
          )}
          {diferencia !== null && diferencia !== 0 && (
            <label style={{ ...etiqueta, marginTop: 8 }}>Motivo de la diferencia
              <input style={campo} value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} placeholder="Comisión, retención, contracargo…" />
            </label>
          )}
          {saldoApp.trim() !== '' && (
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, marginTop: 8 }}>
              <input type="checkbox" checked={ajustar} onChange={(e) => setAjustar(e.target.checked)} /> Ajustar la caja al saldo de la app (registra la diferencia que quede)
            </label>
          )}
          <label style={{ ...etiqueta, marginTop: 8 }}>Nota (opcional)
            <input style={campo} value={nota} maxLength={500} onChange={(e) => setNota(e.target.value)} />
          </label>
          <div style={gris}>
            {config.destino ? `Al confirmar, el neto pasa de ${caja.nombre} a ${config.destino}.` : 'Al confirmar, el neto queda en esta caja (configurá un destino para traspasarlo).'}
            {!caja.abierta && ' La caja está cerrada: abrila para conciliar.'}
          </div>
          <button type="button" style={{ ...boton, marginTop: 10 }} disabled={pend || tildados.size === 0} onClick={confirmar}>{pend ? 'Conciliando…' : 'Conciliar'}</button>
        </div>
      )}
    </>
  );
}
