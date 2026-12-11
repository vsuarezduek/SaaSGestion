'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { boton, botonSecundario, campo, tarjeta } from '../../../lib/estilos.ts';
import type { Estado, FilaCliente } from '../../../lib/personas.ts';
import { aCentavos, formatearPesos } from '../../../../../packages/dominio/src/index.ts';
import ModalNuevoCliente from '../ModalNuevoCliente.tsx';
import { Desplegable, Th, useOrden } from '../Orden.tsx';
import { buscarClientesAccion, listadoClientesAccion } from '../personas.ts';

interface Ultimo { clienteId: string; nombre: string; ventaId: string; detalle: string; total: string }
interface Props {
  categorias: { id: string; nombre: string }[];
  ultimos: Ultimo[];
  puedeDescargar: boolean;
  puedeInformes: boolean;
}

const fila = { display: 'flex', gap: 8, alignItems: 'center', padding: '7px 4px', borderBottom: '1px solid #d3e6de', fontSize: 14 } as const;
const gris = { fontSize: 12, color: '#5c6d66' } as const;
const celda = { padding: '6px 8px', borderBottom: '1px solid #d3e6de', textAlign: 'left' as const, fontSize: 14 };
const enlace = { color: '#1c9764', textDecoration: 'none' } as const;
const igual = { fontSize: 14, fontFamily: 'inherit' } as const; // botones y enlaces del mismo tamaño
const condiciones = (f: { descuento: number; cuentaCorriente: boolean }) => [f.descuento ? `${f.descuento}% desc.` : '', f.cuentaCorriente ? 'cuenta corriente' : ''].filter(Boolean).join(' · ');
const saldoTexto = (s: string) => formatearPesos(aCentavos(s));

export default function PantallaClientes({ categorias, ultimos, puedeDescargar, puedeInformes }: Props) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [res, setRes] = useState<FilaCliente[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [modal, setModal] = useState<string | null>(null); // nombre propuesto, o null si está cerrada
  const [abrirUltimos, setAbrirUltimos] = useState(true);
  const [abrirListado, setAbrirListado] = useState(false);
  const [estado, setEstado] = useState<Estado>('activos');
  const [listado, setListado] = useState<{ filas: FilaCliente[]; total: number } | null>(null);
  const turno = useRef(0);

  useEffect(() => {
    const mio = ++turno.current;
    if (q.trim() === '') { setRes(null); setBuscando(false); return; }
    setBuscando(true);
    const t = setTimeout(async () => {
      const r = await buscarClientesAccion(q);
      if (mio === turno.current) { setRes(r); setBuscando(false); }
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  // El listado completo se pide recién cuando se despliega (o cambia el filtro).
  useEffect(() => {
    if (!abrirListado) return;
    let vigente = true;
    setListado(null);
    listadoClientesAccion(estado).then((r) => { if (vigente) setListado(r); });
    return () => { vigente = false; };
  }, [abrirListado, estado]);

  const { ordenadas, orden, alternar } = useOrden(listado?.filas ?? [], {
    nombre: (f) => f.nombre, categoria: (f) => f.categoria, telefono: (f) => f.telefono, localidad: (f) => f.localidad, saldo: (f) => Number(f.saldo),
  }, { col: 'nombre', dir: 'asc' });

  return (
    <>
      <div style={tarjeta}>
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, CUIT, teléfono o mail" style={{ ...campo, marginTop: 0 }} />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '10px 0 4px' }}>
          <button type="button" style={{ ...boton, ...igual }} onClick={() => setModal('')}>+ Nuevo</button>
          <button type="button" style={{ ...botonSecundario, ...igual }} onClick={() => { setAbrirListado((a) => !a); setQ(''); }}>{abrirListado ? 'Ocultar listado' : 'Ver listado completo'}</button>
          {puedeDescargar && <a href="/clientes/csv" style={{ ...botonSecundario, ...igual, textDecoration: 'none' }}>Descargar lista</a>}
          <Link href="/clientes/categorias" style={{ ...botonSecundario, ...igual, textDecoration: 'none' }}>Categorías</Link>
        </div>
        {q.trim() !== '' && (
          <div style={{ marginTop: 6 }}>
            {res === null || buscando ? <div style={gris}>Buscando…</div> : null}
            {res && res.length > 8 && <div style={gris}>{res.length === 40 ? 'Más de 40' : res.length} resultados</div>}
            {res?.map((c) => (
              <Link key={c.id} href={`/clientes/${c.id}`} style={{ ...fila, ...enlace, color: 'inherit', opacity: c.activo ? 1 : 0.55 }}>
                <span style={{ flex: 1 }}><b style={{ color: '#1c9764' }}>{c.nombre}</b><div style={gris}>{[c.categoria ?? 'Sin categoría', condiciones(c), c.telefono, c.localidad].filter(Boolean).join(' · ')}{c.activo ? '' : ' · archivado'}</div></span>
                {aCentavos(c.saldo) !== 0 && <span style={{ color: aCentavos(c.saldo) > 0 ? '#b4571a' : '#1b5f63', fontSize: 13 }}>{aCentavos(c.saldo) > 0 ? 'Debe ' : 'A favor '}{formatearPesos(Math.abs(aCentavos(c.saldo)))}</span>}
              </Link>
            ))}
            {res && res.length === 0 && !buscando && (
              <button type="button" onClick={() => setModal(q)} style={{ ...fila, width: '100%', background: '#f0f8f5', border: '1px dashed #1c9764', borderRadius: 8, cursor: 'pointer', color: '#1c9764', fontWeight: 600, marginTop: 4 }}>
                + Crear cliente «{q.trim()}»
              </button>
            )}
          </div>
        )}
      </div>

      {q.trim() === '' && !abrirListado && (
        <Desplegable titulo="Últimos 10 con operaciones" abierto={abrirUltimos} onCambiar={setAbrirUltimos} estilo={tarjeta}>
          {ultimos.map((u) => (
            <div key={u.clienteId} style={fila}>
              <Link href={`/clientes/${u.clienteId}`} style={{ ...enlace, flex: 1, fontWeight: 600 }}>{u.nombre}</Link>
              <Link href={`/ventas/${u.ventaId}`} style={{ ...enlace, color: '#5c6d66' }}>{u.detalle}</Link>
              <Link href={`/ventas/${u.ventaId}`} style={{ ...enlace, minWidth: 90, textAlign: 'right' }}>{u.total}</Link>
            </div>
          ))}
          {ultimos.length === 0 && <div style={gris}>Todavía no hay ventas.</div>}
        </Desplegable>
      )}

      {abrirListado && (
        <Desplegable titulo={`Listado completo${listado ? ` (${listado.total})` : ''}`} abierto onCambiar={setAbrirListado} estilo={{ ...tarjeta, overflowX: 'auto' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
            <span style={gris}>Mostrar</span>
            <select value={estado} onChange={(e) => setEstado(e.target.value as Estado)} style={{ ...campo, marginTop: 0, width: 'auto', padding: 6 }}>
              <option value="activos">Activos</option><option value="archivados">Archivados</option><option value="todos">Todos</option>
            </select>
            <span style={gris}>· Click en una columna para ordenar</span>
          </div>
          {listado === null ? <div style={gris}>Cargando…</div> : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>
                <Th col="nombre" orden={orden} alternar={alternar} estilo={celda}>Cliente</Th>
                <Th col="categoria" orden={orden} alternar={alternar} estilo={celda}>Categoría</Th>
                <Th col="telefono" orden={orden} alternar={alternar} estilo={celda}>Teléfono</Th>
                <Th col="localidad" orden={orden} alternar={alternar} estilo={celda}>Localidad</Th>
                <Th col="saldo" orden={orden} alternar={alternar} estilo={{ ...celda, textAlign: 'right' }}>Saldo</Th>
                <th style={celda}></th>
              </tr></thead>
              <tbody>
                {ordenadas.map((f) => (
                  <tr key={f.id} style={{ opacity: f.activo ? 1 : 0.55 }}>
                    <td style={celda}><Link href={`/clientes/${f.id}`} style={enlace}>{f.nombre}</Link></td>
                    <td style={celda}>{f.categoria ?? 'Sin categoría'}<div style={gris}>{condiciones(f) || 'Sin descuento ni cuenta corriente'}</div></td><td style={celda}>{f.telefono ?? ''}</td><td style={celda}>{f.localidad ?? ''}</td>
                    <td style={{ ...celda, textAlign: 'right', color: aCentavos(f.saldo) > 0 ? '#b4571a' : undefined }}>{saldoTexto(f.saldo)}</td>
                    <td style={celda}><Link href={`/clientes/${f.id}`} style={{ ...botonSecundario, textDecoration: 'none', padding: '4px 10px', fontSize: 13 }}>Editar</Link></td>
                  </tr>
                ))}
                {ordenadas.length === 0 && (<tr><td style={celda} colSpan={6}>No hay clientes con ese filtro.</td></tr>)}
              </tbody>
            </table>
          )}
          {listado && listado.filas.length < listado.total && <p style={gris}>Mostrando {listado.filas.length} de {listado.total}. Usá el buscador para el resto.</p>}
        </Desplegable>
      )}

      {puedeInformes && (
        <div style={tarjeta}>
          <Link href="/estadisticas/personas" style={{ ...enlace, fontWeight: 700 }}>Informes de clientes →</Link>
          <div style={gris}>Total comprado, cantidad de compras, ticket promedio, saldo y última compra por período (también solo deudores).</div>
        </div>
      )}

      {modal !== null && (
        <ModalNuevoCliente
          nombreInicial={modal} categorias={categorias}
          onCerrar={() => setModal(null)}
          onCreado={(c) => { setModal(null); router.push(`/clientes/${c.id}`); }}
        />
      )}
    </>
  );
}
