'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { CONDICIONES_EMPRESA, condicionSugerida, discriminaIva, errorCondicionFiscal, esPersonaJuridica, NOMBRES_CONDICION_EMPRESA, normalizarCondicionEmpresa } from '../../../../../../packages/dominio/src/index.ts';
import { botonSecundario, campo, error as estiloError, etiqueta, tarjeta } from '../../../../lib/estilos.ts';
import { BotonEditar, Campos, GuardarCancelar } from '../../Edicion.tsx';
import { guardarEmpresaAccion, quitarLogoAccion, subirLogoAccion } from './acciones.ts';

export interface DatosForm { nombre: string; razonSocial: string; cuit: string; condicionIva: string; domicilio: string; localidad: string; telefono: string; email: string; web: string; color: string; ingresosBrutos: string; inicioActividades: string }

export default function FormEmpresa({ inicial, tieneLogo }: { inicial: DatosForm; tieneLogo: boolean }) {
  const router = useRouter();
  const [d, setD] = useState(inicial);
  const [base, setBase] = useState(inicial);
  // Se ve en solo lectura; «✏️ Editar» habilita los campos y el logo (D-043).
  const [editando, setEditando] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [pend, iniciar] = useTransition();
  const campoTexto = (k: keyof DatosForm, titulo: string, max = 120) => (
    <label style={etiqueta}>{titulo}<input style={campo} value={d[k]} placeholder={editando ? undefined : '–'} maxLength={max} onChange={(e) => setD({ ...d, [k]: e.target.value })} /></label>
  );
  const guardar = () => iniciar(async () => {
    setMsg(null); setOk(false);
    const r = await guardarEmpresaAccion(d);
    if (r.error) { setMsg(r.error); return; }
    setOk(true); setBase(d); setEditando(false); router.refresh();
  });
  const cancelar = () => { setD(base); setMsg(null); setEditando(false); };
  const editar = () => { setOk(false); setMsg(null); setEditando(true); };
  const condicion = normalizarCondicionEmpresa(d.condicionIva);
  const sugerida = condicionSugerida(d.cuit);
  const avisoFiscal = errorCondicionFiscal(d.cuit, condicion);
  const subir = (f: FormData) => {
    const archivo = f.get('logo');
    if (!(archivo instanceof File) || archivo.size === 0) { setMsg('Elegí una imagen'); return; }
    // Se controla acá porque, pasado el límite de subida, el servidor corta la subida con un error genérico antes de poder avisar.
    if (archivo.size > 1_000_000) { setMsg(`El logo pesa ${Math.round(archivo.size / 1000)} KB; el máximo es 1 MB. Probá achicarlo o exportarlo con menos resolución.`); return; }
    if (archivo.type !== 'image/png' && archivo.type !== 'image/jpeg') { setMsg('El logo tiene que ser una imagen PNG o JPG'); return; }
    iniciar(async () => {
      setMsg(null);
      try {
        const r = await subirLogoAccion(f);
        if (r.error) setMsg(r.error); else router.refresh();
      } catch {
        setMsg('No se pudo subir el logo. Probá con una imagen PNG o JPG más chica.');
      }
    });
  };
  const quitar = () => iniciar(async () => { setMsg(null); const r = await quitarLogoAccion(); if (r.error) setMsg(r.error); else router.refresh(); });
  return (
    <>
      {msg && <div style={estiloError}>{msg}</div>}
      {!editando && <div style={{ marginBottom: 14 }}><BotonEditar onClick={editar} /></div>}
      <div style={tarjeta}>
        <b>Logo</b>
        <div style={{ margin: '8px 0' }}>{tieneLogo ? <img suppressHydrationWarning src={`/empresa/logo?${Date.now()}`} alt="Logo" style={{ maxHeight: 90, maxWidth: '100%' }} /> : <span style={{ color: '#5c6d66' }}>Sin logo</span>}</div>
        {editando && <form action={subir} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input type="file" name="logo" accept="image/png,image/jpeg" />
          <button style={botonSecundario} disabled={pend}>Subir (PNG o JPG, hasta 1 MB)</button>
          {tieneLogo && <button type="button" style={botonSecundario} disabled={pend} onClick={quitar}>Quitar</button>}
        </form>}
      </div>
      <div style={tarjeta}>
        {ok && <div style={{ background: '#d9f1f2', color: '#1b5f63', borderRadius: 8, padding: '8px 12px', marginBottom: 12 }}>Guardado.</div>}
        <Campos editando={editando}>
        {campoTexto('nombre', 'Nombre del comercio')}
        {campoTexto('razonSocial', 'Razón social')}
        {campoTexto('cuit', 'CUIT', 13)}
        <label style={etiqueta}>Condición frente al IVA
          <select style={campo} value={condicion ?? ''} onChange={(e) => setD({ ...d, condicionIva: e.target.value })}>
            <option value="">{d.condicionIva && !condicion ? `«${d.condicionIva}» (elegí una)` : 'Sin cargar'}</option>
            {CONDICIONES_EMPRESA.map((c) => (
              <option key={c} value={c} disabled={c === 'monotributo' && esPersonaJuridica(d.cuit)}>{NOMBRES_CONDICION_EMPRESA[c]}</option>
            ))}
          </select>
        </label>
        <div style={{ fontSize: 13, marginTop: -4, marginBottom: 12, color: avisoFiscal ? '#b4571a' : '#5c6d66' }}>
          {avisoFiscal ?? (discriminaIva(condicion)
            ? `Discrimina el IVA: las ventas se hacen con Factura A o B y el comprobante muestra el neto gravado y el IVA por alícuota.${condicion ? '' : ' (Sin cargar se toma así.)'}`
            : 'No discrimina el IVA: las ventas se hacen con Factura C y el comprobante muestra solo el total (los precios ya incluyen el IVA).')}
          {editando && sugerida && condicion !== sugerida && !avisoFiscal && (
            <> El CUIT es de una sociedad (SRL, SAS, SA): lo habitual es <button type="button" style={{ ...botonSecundario, padding: '2px 8px', fontSize: 12 }} onClick={() => setD({ ...d, condicionIva: sugerida })}>{NOMBRES_CONDICION_EMPRESA[sugerida]}</button></>
          )}
        </div>
        {campoTexto('ingresosBrutos', 'Ingresos brutos (N° de inscripción)', 40)}
        <div style={{ fontSize: 13, marginTop: -4, marginBottom: 12, color: '#5c6d66' }}>Sale en la factura electrónica. Si lo dejás vacío se imprime el CUIT, que en muchas provincias es el mismo número.</div>
        <label style={etiqueta}>Inicio de actividades
          <input type="date" style={campo} value={d.inicioActividades} onChange={(e) => setD({ ...d, inicioActividades: e.target.value })} />
        </label>
        <div style={{ fontSize: 13, marginTop: -4, marginBottom: 12, color: '#5c6d66' }}>La fecha de la constancia de inscripción de ARCA. Sale en la factura electrónica.</div>
        {campoTexto('domicilio', 'Domicilio', 160)}
        {campoTexto('localidad', 'Localidad', 80)}
        {campoTexto('telefono', 'Teléfono', 40)}
        {campoTexto('email', 'Mail')}
        {campoTexto('web', 'Sitio web')}
        <label style={etiqueta}>Color de la marca <input type="color" value={d.color} onChange={(e) => setD({ ...d, color: e.target.value })} style={{ verticalAlign: 'middle' }} /> {d.color}</label>
        </Campos>
        {editando && <GuardarCancelar pend={pend} onGuardar={guardar} onCancelar={cancelar} />}
      </div>
    </>
  );
}
