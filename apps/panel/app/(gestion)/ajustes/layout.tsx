import type { ReactNode } from 'react';
import { esAdminPlataforma } from '../../../lib/plataforma.ts';
import { sesionObligatoria } from '../../../lib/sesion.ts';
import Secciones from './Secciones.tsx';
import { seccionesDeAjustes } from './secciones.ts';

/** Todas las pantallas de Ajustes llevan arriba los botones de sección, como el prototipo. */
export default async function LayoutAjustes({ children }: { children: ReactNode }) {
  const s = await sesionObligatoria();
  // La plataforma solo usa Ajustes → Correo (D-106): sin los botones de las demás secciones.
  if (await esAdminPlataforma(s)) return <>{children}</>;
  return (
    <>
      <Secciones secciones={seccionesDeAjustes(s)} />
      {children}
    </>
  );
}
