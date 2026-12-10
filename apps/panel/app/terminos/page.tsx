import { TERMINOS, TERMINOS_VERSION } from '../../lib/terminos.ts';
import { MARCA } from '../../lib/marca.ts';
import Logo from '../Logo.tsx';
import PieMarca from '../PieMarca.tsx';

// Página pública con los términos y condiciones del servicio (D-067). Sin sesión.
export const metadata = {
  title: 'Términos y condiciones · SaaS Gestión',
  description: 'Términos y condiciones del servicio SaaS Gestión, para la prueba gratuita y los planes pagos.',
};

const fecha = (v: string): string => {
  const [a, m, d] = v.split('-');
  return `${d}/${m}/${a}`;
};

export default function Terminos() {
  return (
    <main style={{ maxWidth: 760, margin: '0 auto', padding: '24px 20px', color: '#212021', lineHeight: 1.6 }}>
      <a href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: '#212021', fontWeight: 700 }}>
        <Logo tamano={36} id="logo-terminos" /> {MARCA.nombre}
      </a>
      <h1 style={{ fontFamily: 'Georgia, serif', marginBottom: 4 }}>Términos y condiciones del servicio</h1>
      <p style={{ color: '#5c6d66', marginTop: 0 }}>
        Versión del {fecha(TERMINOS_VERSION)}. Para guardarlos, usá «Imprimir» del navegador y elegí «Guardar como PDF».
      </p>
      {TERMINOS.map((s) => (
        <section key={s.titulo}>
          <h2 style={{ fontSize: 18, marginTop: 28 }}>{s.titulo}</h2>
          {s.parrafos.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </section>
      ))}
      <p style={{ marginTop: 32, color: '#5c6d66', fontSize: 14 }}>
        {MARCA.titular} · CUIT {MARCA.cuit} · {MARCA.domicilio} · <a href={`mailto:${MARCA.contacto}`}>{MARCA.contacto}</a>
        <br />
        Versión vigente: {TERMINOS_VERSION}
      </p>
      <PieMarca />
    </main>
  );
}
