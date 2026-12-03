'use client';
// Edición con lápiz (D-043): los datos guardados se ven en solo lectura y se habilitan con «✏️ Editar».
// Mientras se edita aparecen Guardar y Cancelar; Cancelar vuelve a lo último guardado.
// Es solo interfaz: los permisos se siguen validando en el servidor.
import type { CSSProperties, ReactNode } from 'react';
import { boton, botonSecundario } from '../../lib/estilos.ts';

/** Los campos deshabilitados se ven como texto, no como un formulario gris. */
const CSS_SOLO_LECTURA = `
fieldset.solo-lectura input:not([type=checkbox]):not([type=radio]):not([type=color]):not([type=file]),
fieldset.solo-lectura select, fieldset.solo-lectura textarea {
  background: transparent !important; border-color: transparent !important; color: inherit !important;
  -webkit-text-fill-color: currentColor; opacity: 1; appearance: none; -webkit-appearance: none; padding-left: 0 !important; cursor: default;
}
fieldset.solo-lectura input[type=checkbox], fieldset.solo-lectura input[type=radio] { opacity: .8; cursor: default; }`;

export function BotonEditar({ onClick, disabled, texto = 'Editar', estilo }: { onClick: () => void; disabled?: boolean; texto?: string; estilo?: CSSProperties }) {
  return (
    <button type="button" style={{ ...botonSecundario, ...estilo }} disabled={disabled} onClick={onClick} title={texto} aria-label={texto}>
      <span aria-hidden="true">✏️</span> {texto}
    </button>
  );
}

/** Envuelve los campos: deshabilitados y con aspecto de lectura cuando no se edita. */
export function Campos({ editando, children, estilo }: { editando: boolean; children: ReactNode; estilo?: CSSProperties }) {
  return (
    <fieldset disabled={!editando} className={editando ? undefined : 'solo-lectura'} style={{ border: 0, margin: 0, padding: 0, minWidth: 0, ...estilo }}>
      <style>{CSS_SOLO_LECTURA}</style>
      {children}
    </fieldset>
  );
}

export function GuardarCancelar({ pend, onGuardar, onCancelar, textoGuardar = 'Guardar', children }: { pend: boolean; onGuardar: () => void; onCancelar?: () => void; textoGuardar?: string; children?: ReactNode }) {
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
      <button type="button" style={boton} disabled={pend} onClick={onGuardar}>{pend ? 'Guardando…' : textoGuardar}</button>
      {onCancelar && <button type="button" style={botonSecundario} disabled={pend} onClick={onCancelar}>Cancelar</button>}
      {children}
    </div>
  );
}
