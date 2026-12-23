import { aviso, boton, botonSecundario, campo, error, etiqueta, tarjeta } from '../../../lib/estilos.ts';
import { comunicadosPlataforma, resumenPlataforma, TIPOS_COMUNICADO } from '../../../lib/plataforma.ts';
import { sesionObligatoria } from '../../../lib/sesion.ts';
import { publicarAccion, retirarAccion } from '../acciones.ts';
import { fechaHora } from '../formato.ts';

export const dynamic = 'force-dynamic';

export default async function Comunicados({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const s = await sesionObligatoria();
  const q = await searchParams;
  const [lista, resumen] = await Promise.all([comunicadosPlataforma(s), resumenPlataforma(s)]);
  const comercios = [...resumen.comercios].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return (
    <main style={{ maxWidth: 760, margin: '0 auto', padding: 24 }}>
      <h1 style={{ fontFamily: 'Georgia, serif' }}>Comunicados</h1>
      <p style={{ color: '#5c6d66', fontSize: 14, marginTop: 0 }}>
        Actualizaciones, novedades e información importante. Cada usuario los ve en «Novedades» del menú, con un aviso hasta que los lee.
      </p>
      {q.ok && <div style={aviso}>{q.ok}</div>}
      {q.error && <div style={error}>{q.error}</div>}
      <form action={publicarAccion} style={tarjeta}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Nuevo comunicado</h2>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <label style={{ ...etiqueta, flex: '1 1 160px' }}>Tipo
            <select name="tipo" defaultValue="novedad" style={campo}>
              {Object.entries(TIPOS_COMUNICADO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label style={{ ...etiqueta, flex: '2 1 240px' }}>Para
            <select name="comercio" defaultValue="" style={campo}>
              <option value="">Todos los comercios</option>
              {comercios.map((c) => <option key={c.id} value={c.id}>{c.nombre} ({c.slug})</option>)}
            </select>
          </label>
        </div>
        <label style={etiqueta}>Título<input name="titulo" required maxLength={150} style={campo} /></label>
        <label style={etiqueta}>Texto<textarea name="cuerpo" required maxLength={10000} rows={7} style={campo} /></label>
        <button style={boton}>Publicar</button>
      </form>
      <h2 style={{ fontSize: 16 }}>Publicados</h2>
      {lista.length === 0 && <div style={tarjeta}>Todavía no hay comunicados.</div>}
      {lista.map((c) => (
        <div key={c.id} style={{ ...tarjeta, opacity: c.retiradoEn ? 0.6 : 1 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <b>{c.titulo}</b>
            <span style={{ fontSize: 12, color: c.tipo === 'importante' ? '#b4571a' : '#5c6d66' }}>{TIPOS_COMUNICADO[c.tipo]}</span>
          </div>
          <div style={{ fontSize: 12, color: '#5c6d66', margin: '2px 0 8px' }}>
            {c.comercio ? `Solo para ${c.comercio}` : 'Para todos'} · {fechaHora(c.publicadoEn)} · {c.autor} · leído por {c.lectores} usuario{c.lectores === 1 ? '' : 's'} de {c.comerciosLectores} comercio{c.comerciosLectores === 1 ? '' : 's'}
            {c.retiradoEn && ` · retirado el ${fechaHora(c.retiradoEn)}`}
          </div>
          <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 14 }}>{c.cuerpo}</div>
          {!c.retiradoEn && (
            <form action={retirarAccion} style={{ marginTop: 10 }}>
              <input type="hidden" name="id" value={c.id} />
              <button style={botonSecundario}>Retirar (deja de verse)</button>
            </form>
          )}
        </div>
      ))}
    </main>
  );
}
