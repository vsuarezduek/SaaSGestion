import Link from 'next/link';
import { notFound } from 'next/navigation';
import { aCentavos, formatearPesos } from '../../../../../../packages/dominio/src/index.ts';
import { aviso, botonSecundario, campo, error, tarjeta } from '../../../../lib/estilos.ts';
import { ESTADOS_COMERCIO, fichaComercio, tamanoLegible, type EstadoComercio } from '../../../../lib/plataforma.ts';
import { sesionObligatoria } from '../../../../lib/sesion.ts';
import { estadoComercioAccion } from '../../acciones.ts';
import { fecha, fechaHora, haceCuanto, numero } from '../../formato.ts';
import { nombreEntidad, nombreAccion } from './nombres.ts';

export const dynamic = 'force-dynamic';

const ROLES: Record<string, string> = { administrador: 'Administrador', encargada: 'Encargada', atencion: 'Atención al público', cocina: 'Cocina', marketing: 'Marketing' };
// Un formulario por botón, con el estado en un campo oculto: el valor del botón no siempre viaja en el envío.
function botonesDeEstado(estado: string): [string, string][] {
  if (estado === 'suspendido' || estado === 'baja') return [['prueba', 'Reactivar (en prueba)'], ['activo', 'Reactivar (activo)']];
  return [['suspendido', 'Suspender'], ...(estado === 'activo' ? [['prueba', 'Volver a prueba']] : [['activo', 'Marcar activo']]) as [string, string][]];
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export default async function FichaComercio({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const s = await sesionObligatoria();
  const { id } = await params;
  const q = await searchParams;
  const f = await fichaComercio(s, id);
  if (!f) notFound();
  const c = f.comercio;
  const esPlataforma = c.id === s.tenantId;
  const th = { textAlign: 'left' as const, padding: '5px 8px', fontSize: 12, color: '#5c6d66', borderBottom: '1px solid #d3e6de' };
  const td = { padding: '5px 8px', borderBottom: '1px solid #eef5f2', fontSize: 13 };
  const num = { ...td, textAlign: 'right' as const };
  const cifra = (titulo: string, valor: string) => (
    <div style={{ ...tarjeta, flex: '1 1 120px', marginBottom: 0, padding: 12 }}>
      <div style={{ fontSize: 12, color: '#5c6d66' }}>{titulo}</div>
      <div style={{ fontSize: 20, fontWeight: 700 }}>{valor}</div>
    </div>
  );
  const maxDia = Math.max(1, ...f.diaria.map((d) => d.operaciones));
  const maxMes = Math.max(1, ...f.mensual.map((m) => m.ventas));
  const cf = f.configuracion;
  const si = (b: boolean) => (b ? 'Sí' : 'No');
  return (
    <main style={{ maxWidth: 1100, margin: '0 auto', padding: 24 }}>
      <p><Link href="/plataforma" style={{ color: '#1c9764' }}>← Comercios</Link></p>
      <h1 style={{ fontFamily: 'Georgia, serif', marginBottom: 4 }}>{c.nombre}</h1>
      <p style={{ marginTop: 0, color: '#5c6d66', fontSize: 14 }}>
        {c.slug} · {c.rubro} · alta {fecha(c.creadoEn)} ({c.altaPublica ? 'prueba gratuita' : 'alta manual'}) · <b style={{ color: c.estado === 'suspendido' || c.estado === 'baja' ? '#b4571a' : '#1d2b25' }}>{ESTADOS_COMERCIO[c.estado as EstadoComercio] ?? c.estado}</b>
      </p>
      {q.ok && <div style={aviso}>{q.ok}</div>}
      {q.error && <div style={error}>{q.error}</div>}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
        {cifra('Última actividad', haceCuanto(c.ultimaActividad))}
        {cifra('Días activos (30)', String(c.diasActivos30))}
        {cifra('Ventas (30 d)', numero(c.ventas30))}
        {cifra('Productos', numero(c.productos))}
        {cifra('Clientes', numero(c.clientes))}
        {cifra('Proveedores', numero(c.proveedores))}
        {cifra('Datos', tamanoLegible(c.bytes))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(480px, 1fr))', gap: 14 }}>
        <section style={tarjeta}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Usuarios</h2>
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead><tr><th style={th}>Usuario</th><th style={th}>Rol</th><th style={th}>Último ingreso</th><th style={{ ...th, textAlign: 'right' }}>Operaciones (30 d)</th><th style={{ ...th, textAlign: 'right' }}>Ventas (30 d)</th></tr></thead>
            <tbody>
              {f.usuarios.map((u, i) => (
                <tr key={i} style={{ opacity: u.activo ? 1 : 0.5 }}>
                  <td style={td}><b>{u.nombre}</b>{!u.activo && ' (inactivo)'}{u.email && <div style={{ fontSize: 12, color: '#8a9a93' }}>{u.email}</div>}</td>
                  <td style={td}>{ROLES[u.rol] ?? u.rol}</td>
                  <td style={td} title={fechaHora(u.ultimoIngreso)}>{haceCuanto(u.ultimoIngreso)}<div style={{ fontSize: 12, color: '#8a9a93' }}>última operación: {haceCuanto(u.ultimaAccion)}</div></td>
                  <td style={num}>{numero(u.acciones30)}</td>
                  <td style={num}>{numero(u.ventas30)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section style={tarjeta}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Qué usa (últimos 30 días)</h2>
          {f.actividad.length === 0 && <p style={{ color: '#8a9a93' }}>Sin operaciones en los últimos 30 días.</p>}
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <tbody>
              {f.actividad.slice(0, 15).map((a, i) => (
                <tr key={i}><td style={td}>{nombreEntidad(a.entidad)}</td><td style={td}>{nombreAccion(a.accion)}</td><td style={num}>{numero(a.cantidad)}</td><td style={{ ...td, color: '#8a9a93' }}>{haceCuanto(a.ultima)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>

        <section style={tarjeta}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Operaciones por día (30 días)</h2>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 110 }}>
            {f.diaria.map((d) => (
              <div key={d.dia} title={`${d.dia.split('-').reverse().join('/')}: ${d.operaciones} operaciones de ${d.usuarios} usuario(s)`}
                style={{ flex: 1, background: '#1c9764', borderRadius: '3px 3px 0 0', height: `${Math.max(4, (d.operaciones / maxDia) * 100)}%` }} />
            ))}
          </div>
          <p style={{ fontSize: 12, color: '#8a9a93', marginBottom: 0 }}>{f.diaria.length} días con actividad. Pasá el mouse por una barra para ver el día.</p>
        </section>

        <section style={tarjeta}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Ventas y compras por mes</h2>
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead><tr><th style={th}>Mes</th><th style={th}></th><th style={{ ...th, textAlign: 'right' }}>Ventas</th><th style={{ ...th, textAlign: 'right' }}>Total vendido</th><th style={{ ...th, textAlign: 'right' }}>Compras</th><th style={{ ...th, textAlign: 'right' }}>Total comprado</th></tr></thead>
            <tbody>
              {f.mensual.map((m) => {
                const [a, mm] = m.mes.split('-');
                return (
                  <tr key={m.mes}>
                    <td style={td}>{MESES[Number(mm) - 1]} {a}</td>
                    <td style={{ ...td, width: '30%' }}><div style={{ background: '#9fe0c3', height: 8, borderRadius: 4, width: `${(m.ventas / maxMes) * 100}%` }} /></td>
                    <td style={num}>{numero(m.ventas)}</td><td style={num}>{formatearPesos(aCentavos(m.totalVentas))}</td>
                    <td style={num}>{numero(m.compras)}</td><td style={num}>{formatearPesos(aCentavos(m.totalCompras))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <section style={tarjeta}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Configuración y funciones</h2>
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <tbody>
              {([
                ['Cajas', numero(cf.cajas)], ['Medios de pago', numero(cf.mediosPago)], ['Listas de precios', numero(cf.listas)],
                ['Rubros', numero(cf.rubros)], ['Productos con receta', numero(cf.recetas)], ['Revendedores', numero(cf.revendedores)],
                ['Condición fiscal', cf.condicionIva ?? 'sin cargar'], ['Logo propio', si(cf.tieneLogo)],
                ['Correo conectado', cf.correo ? (cf.correo === 'google' ? 'Gmail' : 'Outlook') : 'No'], ['Mails enviados', numero(cf.mailsEnviados)],
                ['Facturación ARCA', cf.arca ?? 'No'], ['Comprobantes ARCA', numero(cf.comprobantesArca)],
              ] as [string, string][]).map(([k, v]) => <tr key={k}><td style={td}>{k}</td><td style={{ ...td, fontWeight: 600 }}>{v}</td></tr>)}
            </tbody>
          </table>
        </section>

        <section style={tarjeta}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Datos por tabla</h2>
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead><tr><th style={th}>Tabla</th><th style={{ ...th, textAlign: 'right' }}>Registros</th><th style={{ ...th, textAlign: 'right' }}>Tamaño</th></tr></thead>
            <tbody>
              {f.tablas.slice(0, 15).map((t) => <tr key={t.tabla}><td style={td}>{t.tabla}</td><td style={num}>{numero(t.registros)}</td><td style={num}>{tamanoLegible(t.bytes)}</td></tr>)}
            </tbody>
          </table>
        </section>

        <section style={tarjeta}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Últimas operaciones</h2>
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <tbody>
              {f.ultimas.map((o, i) => (
                <tr key={i}><td style={{ ...td, color: '#8a9a93', whiteSpace: 'nowrap' }}>{fechaHora(o.creadoEn)}</td><td style={td}>{nombreEntidad(o.entidad)}: {nombreAccion(o.accion)}</td><td style={td}>{o.usuario ?? 'sistema'}</td></tr>
              ))}
            </tbody>
          </table>
        </section>

        <section style={tarjeta}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Estado de la cuenta</h2>
          {esPlataforma ? <p style={{ color: '#5c6d66' }}>Es el comercio de la plataforma: su estado no se cambia desde acá.</p> : (
            <>
              <p style={{ fontSize: 13, color: '#5c6d66', marginTop: 0 }}>
                Suspender corta el acceso y cierra las sesiones abiertas; se puede reactivar. Dar de baja además lo saca de la lista, pero
                sus datos quedan guardados y también se puede reactivar.
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                {botonesDeEstado(c.estado).map(([estado, texto]) => (
                  <form key={estado} action={estadoComercioAccion}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="estado" value={estado} />
                    <button style={botonSecundario}>{texto}</button>
                  </form>
                ))}
              </div>
              {c.estado !== 'baja' && (
                <form action={estadoComercioAccion} style={{ borderTop: '1px solid #eef5f2', paddingTop: 10 }}>
                  <input type="hidden" name="id" value={c.id} />
                  <input type="hidden" name="slug" value={c.slug} />
                  <input type="hidden" name="estado" value="baja" />
                  <label style={{ fontSize: 13, color: '#5c6d66' }}>Para dar de baja, escribí <b>{c.slug}</b>
                    <input name="confirmar" required autoComplete="off" style={campo} />
                  </label>
                  <div style={{ marginTop: 8 }}><button style={{ ...botonSecundario, color: '#b4571a', borderColor: '#e0a37f' }}>Dar de baja</button></div>
                </form>
              )}
            </>
          )}
        </section>
      </div>
      <p style={{ fontSize: 12, color: '#8a9a93', marginTop: 10 }}>
        Se ven cantidades, totales, usuarios y qué secciones usa. No se ven clientes, productos ni el detalle de los comprobantes.
      </p>
    </main>
  );
}
