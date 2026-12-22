'use client';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { aCentavos, deCentavos, normalizarCantidad, ivaDelPrecio, normalizarImporte, precioDesdeUtilidad, utilidadDesdePrecio } from '../../../../../packages/dominio/src/index.ts';
import { boton, botonSecundario, campo, error as estiloError, etiqueta, tarjeta } from '../../../lib/estilos.ts';
import { archivarProductoAccion, eliminarProductoAccion, guardarProductoAccion } from './acciones.ts';
import { BotonEditar, Campos } from '../Edicion.tsx';

export interface Inicial {
  id: string | null;
  codigo: string; nombre: string; rubroId: string; tipo: string; unidad: string; costo: string; iva: number;
  vendible: boolean; comprable: boolean; integrable: boolean; publicadoWeb: boolean; urlWeb: string;
  activo: boolean; precios: Record<string, string>; stockMinimo: string; stockIdeal: string;
  /** Stock actual: al guardar, si cambió, se registra un ajuste por la diferencia (D-082). */
  stock?: string;
  proveedorId: string; extras: Record<string, string>;
  /** D-098 y D-099. */
  descripcion: string; compuesto: boolean;
}
interface Props {
  inicial: Inicial;
  listas: { id: string; nombre: string }[];
  rubros: { id: string; ruta: string }[];
  proveedores: { id: string; nombre: string }[];
  datosExtra: { id: string; nombre: string; valores: string[] }[];
  /** Desde la ficha (vista de resumen, «✏️ Editar»): se abre editando, con la barra fija Guardar / Cancelar; al terminar vuelve a la vista. */
  onTerminar?: () => void;
  /** IVA como costo (D-074): el costo ya trae el IVA y el precio no lo vuelve a sumar. */
  ivaEnCosto?: boolean;
}

const NUEVO = '__nuevo__';

export default function FormularioProducto({ inicial, listas, rubros, proveedores, datosExtra, onTerminar, ivaEnCosto = false }: Props) {
  const [d, setD] = useState(inicial);
  // Un producto existente se ve primero tal cual está; «Editar» habilita los campos y «Cancelar» vuelve a lo último guardado.
  const esNuevo = inicial.id === null;
  const [editando, setEditando] = useState(esNuevo || !!onTerminar);
  const [base, setBase] = useState(inicial);
  const [msg, setMsg] = useState<string | null>(null);
  const [creado, setCreado] = useState<{ id: string; nombre: string } | null>(null);
  const [pend, iniciar] = useTransition();
  const set = <K extends keyof Inicial>(k: K, v: Inicial[K]) => setD((x) => ({ ...x, [k]: v }));

  const costoN = normalizarImporte(d.costo || '0');
  const utilidad = (lista: string): string => {
    const p = normalizarImporte(d.precios[lista] ?? '');
    if (costoN === null || p === null || p === '0') return '';
    const u = utilidadDesdePrecio(aCentavos(costoN), aCentavos(p), ivaDelPrecio(d.iva, ivaEnCosto));
    return u === null ? '' : String(u);
  };
  const ponerUtilidad = (lista: string, texto: string) => {
    const u = Number(texto.replace(',', '.'));
    if (costoN === null || !Number.isFinite(u)) return;
    set('precios', { ...d.precios, [lista]: deCentavos(precioDesdeUtilidad(aCentavos(costoN), u, ivaDelPrecio(d.iva, ivaEnCosto))) });
  };

  const guardar = () =>
    iniciar(async () => {
      setMsg(null);
      const stockCambio = (d.stock ?? '').trim() !== '' && Number(normalizarCantidad(d.stock ?? '') ?? NaN) !== Number(normalizarCantidad(base.stock || '0') ?? 0);
      const r = await guardarProductoAccion(d.id, {
        codigo: d.codigo, nombre: d.nombre, rubroId: d.rubroId || null, tipo: d.tipo, unidad: d.unidad, costo: d.costo, iva: d.iva,
        stockMinimo: d.stockMinimo, stockIdeal: d.stockIdeal, vendible: d.vendible, comprable: d.comprable, integrable: d.integrable, publicadoWeb: d.publicadoWeb, urlWeb: d.urlWeb,
        precios: Object.fromEntries(Object.entries(d.precios).filter(([, v]) => v.trim() !== '')),
        proveedorId: d.proveedorId || null,
        extras: Object.fromEntries(datosExtra.map((x) => [x.id, d.extras[x.id] ?? ''])),
        descripcion: d.descripcion, compuesto: d.compuesto,
      }, stockCambio ? d.stock : undefined);
      if (r?.error) { setMsg(r.error); return; }
      if (esNuevo) {
        // Se queda en «Nuevo producto», listo para el siguiente (conserva rubro, tipo, unidad, IVA y proveedor), sin ir al listado.
        setCreado(r.id ? { id: r.id, nombre: d.nombre } : null);
        setD({ ...inicial, rubroId: d.rubroId, tipo: d.tipo, unidad: d.unidad, iva: d.iva, proveedorId: d.proveedorId });
        window.scrollTo({ top: 0 });
        return;
      }
      setBase(d);
      // La acción ya devolvió la ficha actualizada (revalidatePath): no se vuelve a pedir la página.
      if (onTerminar) { onTerminar(); return; }
      setEditando(false);
    });
  const cancelar = () => { if (onTerminar) { onTerminar(); return; } setD(base); setMsg(null); setEditando(false); };

  const casilla = (k: 'vendible' | 'comprable' | 'integrable' | 'compuesto' | 'publicadoWeb', texto: string) => (
    <label style={{ marginRight: 14, fontSize: 14 }}>
      <input type="checkbox" checked={d[k]} onChange={(e) => set(k, e.target.checked)} /> {texto}
    </label>
  );

  return (
    <>
    {onTerminar && (
      <div style={{ ...tarjeta, position: 'sticky', top: 0, zIndex: 5, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <b style={{ flex: 1 }}>Modificando producto</b>
        <button type="button" style={boton} disabled={pend} onClick={guardar}>{pend ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" style={botonSecundario} disabled={pend} onClick={cancelar}>Cancelar</button>
      </div>
    )}
    <div style={tarjeta}>
      {msg && <div style={estiloError}>{msg}</div>}
      {creado && (
        <div style={{ background: '#d9f1e6', color: '#1c6b4a', borderRadius: 8, padding: '8px 12px', marginBottom: 10, fontSize: 14 }}>
          ✓ Se creó «{creado.nombre}». Podés cargar el siguiente. <Link href={`/productos/${creado.id}`} style={{ color: '#1c9764', fontWeight: 600 }}>Ver su ficha</Link> · <Link href="/productos" style={{ color: '#1c9764' }}>Ir a Productos</Link>
        </div>
      )}
      <Campos editando={editando}>
      <label style={etiqueta}>Nombre<input style={campo} value={d.nombre} onChange={(e) => set('nombre', e.target.value)} /></label>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <label style={{ ...etiqueta, flex: '1 1 120px' }}>Código<input style={campo} value={d.codigo} placeholder={esNuevo ? 'Automático' : ''} title={esNuevo ? 'Si lo dejás vacío, toma el siguiente número libre' : undefined} onChange={(e) => set('codigo', e.target.value)} /></label>
        <label style={{ ...etiqueta, flex: '2 1 200px' }}>Rubro
          <select style={campo} value={d.rubroId} onChange={(e) => set('rubroId', e.target.value)}>
            <option value="">Sin rubro</option>
            {rubros.map((r) => (<option key={r.id} value={r.id}>{r.ruta}</option>))}
          </select>
        </label>
        <label style={{ ...etiqueta, flex: '1 1 120px' }}>Tipo<input style={campo} value={d.tipo} onChange={(e) => set('tipo', e.target.value)} /></label>
        <label style={{ ...etiqueta, flex: '1 1 90px' }}>Unidad<input style={campo} value={d.unidad} onChange={(e) => set('unidad', e.target.value)} /></label>
      </div>
      <label style={etiqueta}>Proveedor
        <select style={campo} value={d.proveedorId} onChange={(e) => set('proveedorId', e.target.value)}>
          <option value="">Sin proveedor</option>
          {proveedores.map((p) => (<option key={p.id} value={p.id}>{p.nombre}</option>))}
        </select>
      </label>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <label style={{ ...etiqueta, flex: '1 1 140px' }}>Costo<input style={campo} inputMode="decimal" value={d.costo} onChange={(e) => set('costo', e.target.value)} /></label>
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <label style={{ ...etiqueta, flex: '1 1 140px' }}>{esNuevo ? 'Stock inicial' : 'Stock actual'}<input style={campo} inputMode="decimal" value={d.stock ?? ''} placeholder="0" onChange={(e) => set('stock', e.target.value)} /></label>
        <label style={{ ...etiqueta, flex: '1 1 140px' }}>Stock mínimo (avisa si baja de acá)<input style={campo} inputMode="decimal" value={d.stockMinimo} onChange={(e) => set('stockMinimo', e.target.value)} /></label>
        <label style={{ ...etiqueta, flex: '1 1 140px' }}>Stock ideal (para armar compras)<input style={campo} inputMode="decimal" value={d.stockIdeal} onChange={(e) => set('stockIdeal', e.target.value)} /></label>
      </div>
      <b style={{ fontSize: 14 }}>Precios de venta (finales)</b>
      {listas.map((l) => (
        <div key={l.id} style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap' }}>
          <label style={{ ...etiqueta, flex: '1 1 140px' }}>{l.nombre}
            <input style={campo} inputMode="decimal" value={d.precios[l.id] ?? ''} onChange={(e) => set('precios', { ...d.precios, [l.id]: e.target.value })} />
          </label>
          <label style={{ ...etiqueta, flex: '0 1 110px' }}>Utilidad %
            <input style={campo} inputMode="decimal" value={utilidad(l.id)} onChange={(e) => ponerUtilidad(l.id, e.target.value)} />
          </label>
        </div>
      ))}
      {!ivaEnCosto && d.iva > 0 && listas.length > 0 && (
        <p style={{ fontSize: 12, color: '#5c6d66', margin: '0 0 6px' }}>La utilidad se calcula sin el IVA: el precio suma {String(d.iva).replace('.', ',')} % de IVA encima. Para que no lo sume (monotributo), Ajustes → Precios e IVA.</p>
      )}
      <div style={{ margin: '10px 0' }}>
        {casilla('vendible', 'Se vende')}{casilla('comprable', 'Se compra')}{casilla('integrable', 'Para integrar otros productos')}{casilla('compuesto', 'Compuesto por otros productos (la receta se carga en la ficha)')}{casilla('publicadoWeb', 'Publicado en la tienda')}
      </div>
      <label style={etiqueta}>Descripción (opcional: medidas, materiales, enlaces…)
        <textarea style={{ ...campo, minHeight: 80, fontFamily: 'inherit' }} maxLength={2000} value={d.descripcion} onChange={(e) => set('descripcion', e.target.value)} />
      </label>
      <label style={etiqueta}>Enlace en la tienda online (opcional)<input style={campo} value={d.urlWeb} onChange={(e) => set('urlWeb', e.target.value)} /></label>
      {datosExtra.length > 0 && (
        <>
          <b style={{ fontSize: 14 }}>Datos extras</b>
          {datosExtra.map((x) => {
            const actual = d.extras[x.id] ?? '';
            const enLista = actual === '' || x.valores.includes(actual);
            return (
              <div key={x.id} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <label style={{ ...etiqueta, flex: '1 1 180px' }}>{x.nombre}
                  <select style={campo} value={enLista ? actual : NUEVO} onChange={(e) => set('extras', { ...d.extras, [x.id]: e.target.value === NUEVO ? ' ' : e.target.value })}>
                    <option value="">–</option>
                    {x.valores.map((v) => (<option key={v} value={v}>{v}</option>))}
                    <option value={NUEVO}>Otro valor…</option>
                  </select>
                </label>
                {!enLista && (
                  <label style={{ ...etiqueta, flex: '1 1 180px' }}>Nuevo valor
                    <input style={campo} autoFocus value={actual.trimStart()} onChange={(e) => set('extras', { ...d.extras, [x.id]: e.target.value })} />
                  </label>
                )}
              </div>
            );
          })}
        </>
      )}
      </Campos>
      {!onTerminar && <div style={{ display: 'flex', gap: 10 }}>
        {editando ? (
          <>
            <button type="button" style={boton} disabled={pend} onClick={guardar}>{pend ? 'Guardando…' : 'Guardar'}</button>
            {!esNuevo && <button type="button" style={botonSecundario} disabled={pend} onClick={cancelar}>Cancelar</button>}
          </>
        ) : (
          <BotonEditar onClick={() => setEditando(true)} />
        )}
        {d.id && !editando && !d.activo && (
          <button type="button" style={botonSecundario} disabled={pend} onClick={() => iniciar(() => archivarProductoAccion(d.id!, true))}>Restaurar</button>
        )}
        {d.id && !editando && (
          <button type="button" style={{ ...botonSecundario, color: '#b4571a' }} disabled={pend}
            onClick={() => {
              if (!window.confirm(`¿Eliminar «${d.nombre}»? No se puede deshacer.`)) return;
              iniciar(async () => { setMsg(null); const r = await eliminarProductoAccion(d.id!); if (r?.error) setMsg(r.error); });
            }}>
            Eliminar
          </button>
        )}
      </div>}
      {onTerminar && (
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" style={boton} disabled={pend} onClick={guardar}>{pend ? 'Guardando…' : 'Guardar'}</button>
          <button type="button" style={botonSecundario} disabled={pend} onClick={cancelar}>Cancelar</button>
        </div>
      )}
    </div>
    </>
  );
}
