import { listarRubros } from '../../../../lib/catalogo.ts';
import { tarjeta } from '../../../../lib/estilos.ts';
import { sesionObligatoria } from '../../../../lib/sesion.ts';
import FilaRubro from './FilaRubro.tsx';
import NuevoRubro from './NuevoRubro.tsx';

export const dynamic = 'force-dynamic';

export default async function Rubros() {
  const s = await sesionObligatoria();
  const rubros = await listarRubros(s);
  return (
    <main style={{ maxWidth: 760, margin: '0 auto', padding: 24 }}>
      <h1 style={{ fontFamily: 'Georgia, serif' }}>Rubros</h1>
      <NuevoRubro rubros={rubros.filter((r) => r.activo)} />
      <div style={tarjeta}>
        {rubros.length === 0 && <p>Todavía no hay rubros.</p>}
        {rubros.map((r) => (<FilaRubro key={r.id} r={r} />))}
      </div>
    </main>
  );
}
