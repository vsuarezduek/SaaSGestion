import { MARCA } from '../lib/marca.ts';
import Logo from './Logo.tsx';

/** Pie sutil con la marca y el contacto, al final de cada pantalla del sistema (D-062). */
export default function PieMarca() {
  const enlace = { color: 'inherit', textDecoration: 'none' };
  return (
    <footer style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '28px 16px 22px', fontSize: 12, color: '#8a9a93' }}>
      <a href={MARCA.web} style={{ ...enlace, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <Logo tamano={16} simple id="logo-pie-marca" /> {MARCA.nombre}
      </a>
      <span>v{MARCA.version}</span>
      <span aria-hidden="true">·</span>
      <span>
        ¿Consultas? <a href={`mailto:${MARCA.contacto}`} style={{ ...enlace, textDecoration: 'underline' }}>{MARCA.contacto}</a>
      </span>
      <span aria-hidden="true">·</span>
      <a href="/terminos" style={{ ...enlace, textDecoration: 'underline' }}>Términos y condiciones</a>
    </footer>
  );
}
