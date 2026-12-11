'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { aviso, boton, botonSecundario, campo, error as estiloError, etiqueta } from '../../../../lib/estilos.ts';
import { guardarArcaAccion, verificarArcaAccion } from './acciones.ts';

export default function FormArca({ cuit, puntoVenta, puedeVerificar }: { cuit: string; puntoVenta: number | null; puedeVerificar: boolean }) {
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pend, iniciar] = useTransition();
  const router = useRouter();
  // Al guardar o verificar se vuelve a leer la página: aparece «Verificar conexión» y el estado nuevo sin salir y volver a entrar.
  const correr = (accion: () => Promise<{ ok?: string; error?: string }>) => iniciar(async () => { setMsg(await accion()); router.refresh(); });
  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      const d = new FormData(e.currentTarget);
      correr(() => guardarArcaAccion({ cuit: String(d.get('cuit') ?? ''), puntoVenta: String(d.get('puntoVenta') ?? '') }));
    }}>
      {msg.ok && <div style={aviso}>{msg.ok}</div>}
      {msg.error && <div style={estiloError}>{msg.error}</div>}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <label style={{ ...etiqueta, flex: '1 1 200px' }}>CUIT que factura
          <input name="cuit" defaultValue={cuit} inputMode="numeric" placeholder="20-12345678-9" style={campo} required />
        </label>
        <label style={{ ...etiqueta, flex: '0 1 160px' }}>Punto de venta
          <input name="puntoVenta" defaultValue={puntoVenta ?? ''} inputMode="numeric" placeholder="Ej.: 3" style={campo} required />
        </label>
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button type="submit" style={boton} disabled={pend}>{pend ? 'Un momento…' : 'Guardar'}</button>
        {puedeVerificar && (
          <button type="button" style={botonSecundario} disabled={pend} onClick={() => correr(verificarArcaAccion)}>
            {pend ? 'Consultando a ARCA…' : 'Verificar conexión'}
          </button>
        )}
      </div>
    </form>
  );
}
