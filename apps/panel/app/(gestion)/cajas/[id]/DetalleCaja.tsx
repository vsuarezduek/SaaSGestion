'use client';
import Link from 'next/link';
import type { ResumenPorConcepto } from '../../../../lib/cajas.ts';
import ResumenConceptos from '../ResumenConceptos.tsx';
import { useState, useTransition, type ComponentProps } from 'react';
import Emergente from '../../Emergente.tsx';
import Conciliar from './conciliar/Conciliar.tsx';
import { boton, botonSecundario, campo, error as estiloError, etiqueta, tarjeta } from '../../../../lib/estilos.ts';
import { abrirCajaAccion, anularAccion, cerrarCajaAccion, movimientoCajaAccion, reabrirCajaAccion, transferirAccion } from '../acciones.ts';

interface Props {
  caja: { id: string; nombre: string; tipo: string; abierta: boolean; saldo: string; saldoCrudo: string };
  resumen: { apertura: string; ingresos: string; egresos: string; movimientos: number; porConcepto?: ResumenPorConcepto } | null;
  otras: { id: string; nombre: string; abierta: boolean }[];
  movimientos: { id: string; fecha: string; tipo: string; concepto: string; importe: string; usuario: string; revertido: boolean; origen: string | null; conciliado?: boolean }[];
  verTodos: boolean;
  reabrible: string | null;
  /** Datos para conciliar en la ventana emergente (solo cajas digitales). */
  conciliar?: ComponentProps<typeof Conciliar> | null;
}
type Ventana = 'abrir' | 'reabrir' | 'movimiento' | 'transferir' | 'cerrar' | 'conciliar';
const TIPOS: Record<string, string> = {
  ingreso: 'Ingreso', egreso: 'Egreso', transferencia_salida: 'Transferencia', transferencia_entrada: 'Transferencia', apertura_diferencia: 'Dif. apertura',
  cierre_diferencia: 'Dif. cierre', traspaso_salida: 'Traspaso', traspaso_entrada: 'Traspaso', reversion: 'Anulación',
  conciliacion_diferencia: 'Dif. conciliación', conciliacion_salida: 'Conciliación', conciliacion_entrada: 'Conciliación',
};

export default function DetalleCaja({ caja, resumen, otras, movimientos, verTodos, reabrible, conciliar }: Props) {
  const [motivo, setMotivo] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [pend, iniciar] = useTransition();
  const [ventana, setVentana] = useState<Ventana | null>(null);
  const [apertura, setApertura] = useState('');
  const [mov, setMov] = useState({ tipo: 'ingreso', importe: '', concepto: '', fecha: '' });
  const [tr, setTr] = useState({ destinoId: '', importe: '', concepto: '' });
  const [cierre, setCierre] = useState({ contado: '', cambioDejado: '', destinoId: '' });
  const celda = { padding: '6px 8px', borderBottom: '1px solid #d3e6de', fontSize: 14, textAlign: 'left' as const };
  const correr = (fn: () => Promise<{ error?: string }>, alTerminar?: () => void) =>
    iniciar(async () => {
      setMsg(null);
      const r = await fn();
      if (r.error) setMsg(r.error); else alTerminar?.();
    });

  const abrirVentana = (v: Ventana) => { setMsg(null); setVentana(v); };
  const cerrarVentana = () => { setMsg(null); setVentana(null); };
  const enVentana = (fn: () => Promise<{ error?: string }>, alTerminar?: () => void) => correr(fn, () => { alTerminar?.(); setVentana(null); });
  const abiertas = otras.filter((o) => o.abierta);
  const nota = { fontSize: 13, color: '#5c6d66', marginTop: 0 } as const;
  const columna = { display: 'flex', flexDirection: 'column' as const, gap: 10 };
  const error = msg && ventana ? <div style={estiloError}>{msg}</div> : null;

  return (
    <>
      {msg && !ventana && <div style={estiloError}>{msg}</div>}
      <div style={tarjeta}>
        <b style={{ fontSize: 22 }}>{caja.saldo}</b> <span style={{ color: '#5c6d66' }}>saldo · {caja.tipo === 'digital' ? 'digital' : 'efectivo'} · {caja.abierta ? 'abierta' : 'cerrada'}</span>
        {resumen && (
          <p style={{ fontSize: 13, color: '#5c6d66', marginBottom: 0 }}>
            Turno: apertura {resumen.apertura} · ingresos {resumen.ingresos} · egresos {resumen.egresos} · {resumen.movimientos} movimientos
          </p>
        )}
        {resumen?.porConcepto && (
          <details style={{ marginTop: 6 }}>
            <summary style={{ cursor: 'pointer', color: '#1c9764', fontSize: 13 }}>Resumen del turno por concepto</summary>
            <ResumenConceptos r={resumen.porConcepto} />
          </details>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
          {!caja.abierta && <button type="button" style={boton} onClick={() => abrirVentana('abrir')}>🔓 Abrir caja</button>}
          {!caja.abierta && reabrible && <button type="button" style={botonSecundario} onClick={() => abrirVentana('reabrir')}>Reabrir el cierre de hoy</button>}
          {caja.abierta && <>
            <button type="button" style={boton} onClick={() => abrirVentana('movimiento')}>+ Movimiento manual</button>
            <button type="button" style={botonSecundario} onClick={() => abrirVentana('transferir')}>⇄ Transferir</button>
          </>}
          {caja.tipo === 'digital' && (conciliar
            ? <button type="button" style={botonSecundario} onClick={() => abrirVentana('conciliar')}>Conciliar</button>
            : <Link href={`/cajas/${caja.id}/conciliar`} style={{ ...botonSecundario, textDecoration: 'none' }}>Conciliar</Link>)}
          {caja.abierta && <button type="button" style={botonSecundario} onClick={() => abrirVentana('cerrar')}>🔒 Cerrar caja</button>}
          {caja.tipo === 'digital' && <Link href={`/cajas/${caja.id}/conciliar`} style={{ color: '#1c9764', fontSize: 13, alignSelf: 'center' }}>Historial de conciliaciones</Link>}
        </div>
      </div>

      {ventana === 'reabrir' && (
        <Emergente titulo="Reabrir el cierre de hoy" onCerrar={cerrarVentana}>
          <div style={columna}>
            {error}
            <p style={nota}>Se anulan la diferencia de arqueo y el traspaso del cierre y la caja sigue con su saldo. Queda registrado con el motivo. Solo administración.</p>
            <label style={etiqueta}>Motivo<input style={campo} value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} /></label>
            <button type="button" style={boton} disabled={pend || !motivo.trim()} onClick={() => enVentana(() => reabrirCajaAccion(caja.id, motivo), () => setMotivo(''))}>Reabrir caja</button>
          </div>
        </Emergente>
      )}
      {ventana === 'abrir' && (
        <Emergente titulo={`Abrir ${caja.nombre}`} onCerrar={cerrarVentana}>
          <form style={columna} onSubmit={(e) => { e.preventDefault(); enVentana(() => abrirCajaAccion(caja.id, { contado: apertura }), () => setApertura('')); }}>
            {error}
            <p style={nota}>{caja.tipo === 'digital' ? 'Cargá el saldo según la app o el banco.' : 'Contá el efectivo.'} Si no coincide con {caja.saldo}, la diferencia queda registrada.</p>
            <label style={etiqueta}>{caja.tipo === 'digital' ? 'Saldo real' : 'Efectivo contado'}<input style={campo} inputMode="decimal" value={apertura} onChange={(e) => setApertura(e.target.value)} /></label>
            <button type="submit" style={boton} disabled={pend}>Abrir</button>
          </form>
        </Emergente>
      )}
      {ventana === 'movimiento' && (
        <Emergente titulo="Movimiento manual" onCerrar={cerrarVentana}>
          <form style={columna} onSubmit={(e) => { e.preventDefault(); enVentana(() => movimientoCajaAccion(caja.id, mov), () => setMov({ ...mov, importe: '', concepto: '', fecha: '' })); }}>
            {error}
            <label style={etiqueta}>Tipo<select style={campo} value={mov.tipo} onChange={(e) => setMov({ ...mov, tipo: e.target.value })}><option value="ingreso">Ingreso</option><option value="egreso">Egreso</option></select></label>
            <label style={etiqueta}>Importe<input style={campo} inputMode="decimal" value={mov.importe} onChange={(e) => setMov({ ...mov, importe: e.target.value })} /></label>
            <label style={etiqueta}>Concepto<input style={campo} value={mov.concepto} onChange={(e) => setMov({ ...mov, concepto: e.target.value })} /></label>
            <label style={etiqueta}>Fecha y hora (opcional)<input style={campo} type="datetime-local" value={mov.fecha} onChange={(e) => setMov({ ...mov, fecha: e.target.value })} /></label>
            <button type="submit" style={boton} disabled={pend}>Registrar</button>
          </form>
        </Emergente>
      )}
      {ventana === 'transferir' && (
        <Emergente titulo="Transferir a otra caja" onCerrar={cerrarVentana}>
          <form style={columna} onSubmit={(e) => { e.preventDefault(); enVentana(() => transferirAccion({ origenId: caja.id, destinoId: tr.destinoId, importe: tr.importe.trim() === '' ? null : tr.importe, concepto: tr.concepto }), () => setTr({ ...tr, importe: '', concepto: '' })); }}>
            {error}
            <label style={etiqueta}>Destino
              <select style={campo} value={tr.destinoId} onChange={(e) => setTr({ ...tr, destinoId: e.target.value })}>
                <option value="">Elegir…</option>{abiertas.map((o) => (<option key={o.id} value={o.id}>{o.nombre}</option>))}
              </select>
            </label>
            <label style={etiqueta}>Importe (vacío = todo el saldo, {caja.saldo})<input style={campo} inputMode="decimal" value={tr.importe} onChange={(e) => setTr({ ...tr, importe: e.target.value })} /></label>
            <label style={etiqueta}>Concepto<input style={campo} value={tr.concepto} onChange={(e) => setTr({ ...tr, concepto: e.target.value })} /></label>
            <button type="submit" style={boton} disabled={pend}>Transferir</button>
          </form>
        </Emergente>
      )}
      {ventana === 'cerrar' && (
        <Emergente titulo={`Cerrar ${caja.nombre} (arqueo)`} onCerrar={cerrarVentana}>
          <form style={columna} onSubmit={(e) => {
            e.preventDefault();
            if (window.confirm('¿Cerrar la caja? Quedará bloqueada hasta abrirla de nuevo.')) enVentana(() => cerrarCajaAccion(caja.id, { contado: cierre.contado, cambioDejado: cierre.cambioDejado, destinoId: cierre.destinoId || null }), () => setCierre({ contado: '', cambioDejado: '', destinoId: '' }));
          }}>
            {error}
            <p style={nota}>Esperado: {caja.saldo}. Si lo contado difiere, el sobrante o faltante queda registrado. Lo que no dejes de cambio se traspasa a la caja elegida.</p>
            <label style={etiqueta}>{caja.tipo === 'digital' ? 'Saldo real' : 'Contado'}<input style={campo} inputMode="decimal" value={cierre.contado} onChange={(e) => setCierre({ ...cierre, contado: e.target.value })} /></label>
            <label style={etiqueta}>Dejar de cambio<input style={campo} inputMode="decimal" value={cierre.cambioDejado} onChange={(e) => setCierre({ ...cierre, cambioDejado: e.target.value })} /></label>
            <label style={etiqueta}>Traspasar el resto a
              <select style={campo} value={cierre.destinoId} onChange={(e) => setCierre({ ...cierre, destinoId: e.target.value })}>
                <option value="">No traspasar</option>{abiertas.map((o) => (<option key={o.id} value={o.id}>{o.nombre}</option>))}
              </select>
            </label>
            <button type="submit" style={boton} disabled={pend}>Cerrar caja</button>
          </form>
        </Emergente>
      )}
      {ventana === 'conciliar' && conciliar && (
        <Emergente titulo={`Conciliar ${caja.nombre}`} onCerrar={cerrarVentana} ancho={900}>
          <Conciliar {...conciliar} />
        </Emergente>
      )}

      <div style={{ ...tarjeta, overflowX: 'auto' }}>
        <b>Movimientos</b>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={celda}>Fecha</th><th style={celda}>Tipo</th><th style={celda}>Concepto</th><th style={celda}>Importe</th><th style={celda}>Usuario</th><th style={celda}></th></tr></thead>
          <tbody>
            {movimientos.map((m) => (
              <tr key={m.id} style={{ opacity: m.revertido ? 0.5 : 1 }}>
                <td style={celda}>{m.fecha}</td><td style={celda}>{TIPOS[m.tipo] ?? m.tipo}{m.revertido ? ' (anulado)' : ''}{m.conciliado && !m.revertido ? ' ✓ conciliado' : ''}</td><td style={celda}>{m.origen ? <a href={m.origen} style={{ color: '#1c9764' }}>{m.concepto || 'Ver detalle'}</a> : m.concepto}</td>
                <td style={celda}>{m.importe}</td><td style={celda}>{m.usuario}</td>
                <td style={celda}>{!m.revertido && m.tipo !== 'reversion' && !m.origen && !m.conciliado && (<button type="button" style={botonSecundario} disabled={pend} onClick={() => correr(() => anularAccion(caja.id, m.id))}>Anular</button>)}</td>
              </tr>
            ))}
            {movimientos.length === 0 && (<tr><td style={celda} colSpan={6}>Sin movimientos.</td></tr>)}
          </tbody>
        </table>
        {!verTodos && movimientos.length >= 10 && (<Link href={`/cajas/${caja.id}?todos=1`} style={{ color: '#1c9764' }}>Mostrar todos</Link>)}
      </div>
    </>
  );
}
