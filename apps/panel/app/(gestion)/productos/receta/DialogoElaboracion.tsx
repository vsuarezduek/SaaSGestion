'use client';
// Registrar elaboración en un emergente (D-085): muestra todo lo que se va a descontar, se marca la cantidad y se acepta.
// Lo usan la receta de la ficha del producto y la lista de producción del Inicio.
import { useEffect, useState, useTransition } from 'react';
import { formatearCantidad } from '../../../../../../packages/dominio/src/index.ts';
import { boton, botonSecundario, campo, error as estiloError } from '../../../../lib/estilos.ts';
import Emergente from '../../Emergente.tsx';
import { previewElaboracionAccion } from './acciones.ts';

const celda = { padding: '5px 8px', borderBottom: '1px solid #d3e6de', textAlign: 'left' as const };

export default function DialogoElaboracion({ productoId, nombre, unidad, cantidadInicial, registrar, onCerrar, onHecho }: {
  productoId: string; nombre: string; unidad: string; cantidadInicial: string;
  registrar: (clave: string, cantidad: string) => Promise<{ error?: string; aviso?: string }>;
  onCerrar: () => void; onHecho: (aviso: string) => void;
}) {
  const [cant, setCant] = useState(formatearCantidad(cantidadInicial));
  const [clave] = useState(() => crypto.randomUUID());   // un doble clic no registra dos veces
  const [prev, setPrev] = useState<{ nombre: string; usa: string; stock: string; queda: string }[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [pend, iniciar] = useTransition();
  useEffect(() => {
    const t = setTimeout(() => { previewElaboracionAccion(productoId, cant).then(setPrev, () => setPrev([])); }, 200);
    return () => clearTimeout(t);
  }, [productoId, cant]);
  const aceptar = () => iniciar(async () => {
    setMsg(null);
    const r = await registrar(clave, cant);
    if (r.error) setMsg(r.error); else onHecho(r.aviso ?? `Elaboración de ${nombre} registrada`);
  });
  return (
    <Emergente titulo={`Registrar elaboración de ${nombre}`} onCerrar={onCerrar}>
      <label style={{ display: 'block', fontSize: 12, color: '#5c6d66', marginBottom: 8 }}>Cantidad que salió ({unidad})
        <input style={{ ...campo, maxWidth: 160 }} inputMode="decimal" autoFocus value={cant} onChange={(e) => setCant(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && prev.length > 0 && !pend) { e.preventDefault(); aceptar(); } }} />
      </label>
      <b style={{ fontSize: 13 }}>Se va a descontar del stock</b>
      <table style={{ width: '100%', borderCollapse: 'collapse', margin: '6px 0 10px', fontSize: 13 }}>
        <thead><tr><th style={celda}>Ingrediente</th><th style={celda}>Descuenta</th><th style={celda}>Stock</th><th style={celda}>Queda</th></tr></thead>
        <tbody>
          {prev.map((p) => (
            <tr key={p.nombre}>
              <td style={celda}>{p.nombre}</td><td style={celda}><b>−{formatearCantidad(p.usa)}</b></td>
              <td style={celda}>{formatearCantidad(p.stock)}</td>
              <td style={{ ...celda, color: Number(p.queda) < 0 ? '#b4571a' : undefined }}>{formatearCantidad(p.queda)}{Number(p.queda) < 0 ? ' ⚠' : ''}</td>
            </tr>
          ))}
          {prev.length === 0 && (<tr><td style={celda} colSpan={4}>Cargá una cantidad válida.</td></tr>)}
        </tbody>
      </table>
      <div style={{ fontSize: 13, color: '#5c6d66', marginBottom: 10 }}>Entra al stock: <b>+{cant || '0'} {unidad}</b> de {nombre}.</div>
      {msg && <div style={estiloError}>{msg}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" style={boton} disabled={pend || prev.length === 0} onClick={aceptar}>{pend ? 'Registrando…' : 'Aceptar'}</button>
        <button type="button" style={botonSecundario} disabled={pend} onClick={onCerrar}>Cancelar</button>
      </div>
    </Emergente>
  );
}
