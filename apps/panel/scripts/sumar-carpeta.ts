// Suma a un comercio que ya opera los datos de otro gestor (D-073): proveedores y clientes nuevos (con su saldo),
// insumos nuevos, costos y precios de productos que ya existen, y recetas. Ver lib/sumarCarpeta.ts.
//
// Uso (desde apps/panel):
//   node --no-warnings scripts/sumar-carpeta.ts --carpeta <carpeta> --comercio <slug> [--simular]
// La carpeta trae config.json ({ "origen": "<gestor>", "anonimizado": true|false }) y, si corresponde,
// 1-proveedores.csv, 2-clientes.csv, 3-productos.csv, 4-recetas.json y 5-notas.json ([{ "cliente", "texto" }]).
//
// Base: la misma regla que la app (lib/db.ts). Producción solo con --produccion y VERCEL_ENV=production, y solo con
// datos NO anonimizados; en cualquier otro entorno se exigen datos anonimizados (CLAUDE.md).
// Se puede correr de nuevo: no duplica personas, productos, saldos, recetas ni notas.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { comercioPorSlug, type SesionActiva } from '../lib/auth.ts';
import { cerrarPool, conTenant, nombreVariable } from '../lib/db.ts';
import type { ResultadoImportacion } from '../lib/importar.ts';
import type { RecetaObjetivo } from '../lib/puestaAlDia.ts';
import { sumarCarpeta, type NotaCliente } from '../lib/sumarCarpeta.ts';

const args = process.argv.slice(2);
const opt = (n: string): string | undefined => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const flag = (n: string): boolean => args.includes(n);

async function main(): Promise<number> {
  const carpeta = opt('--carpeta'), slug = opt('--comercio');
  if (!carpeta || !slug) { console.error('Faltan --carpeta y --comercio'); return 1; }
  const cfg = JSON.parse(readFileSync(join(carpeta, 'config.json'), 'utf8')) as { origen: string; anonimizado: boolean };
  const simular = flag('--simular');
  const variable = nombreVariable();
  if (variable === 'DATABASE_URL' && !flag('--produccion')) { console.error('Esto apunta a producción: hace falta --produccion (y el OK del dueño).'); return 1; }
  if (variable === 'DATABASE_URL' && cfg.anonimizado) { console.error('En producción se cargan los datos reales, no los anonimizados.'); return 1; }
  if (variable !== 'DATABASE_URL' && !cfg.anonimizado) { console.error('Fuera de producción solo se cargan datos anonimizados.'); return 1; }
  console.log(`Base: ${variable} · comercio: ${slug} · origen: ${cfg.origen}${simular ? ' · SIMULACIÓN (no guarda nada)' : ''}`);

  const tenantId = (await comercioPorSlug(slug))?.id;
  if (!tenantId) { console.error(`No existe el comercio «${slug}»`); return 1; }
  const adm = (await conTenant(tenantId, (c) => c.query<{ id: string; nombre: string; email: string }>(
    "SELECT id, nombre, email FROM usuarios WHERE rol = 'administrador' AND activo ORDER BY creado_en LIMIT 1"))).rows[0];
  if (!adm) { console.error('El comercio no tiene un administrador activo'); return 1; }
  const s: SesionActiva = { usuarioId: adm.id, tenantId, comercio: slug, nombre: adm.nombre, email: adm.email, rol: 'administrador', permisos: [] };

  const leer = (n: string) => (existsSync(join(carpeta, n)) ? readFileSync(join(carpeta, n), 'utf8') : undefined);
  const json = <T>(n: string) => { const t = leer(n); return t ? (JSON.parse(t) as T) : undefined; };
  const r = await sumarCarpeta(s, {
    origen: cfg.origen, proveedores: leer('1-proveedores.csv'), clientes: leer('2-clientes.csv'), productos: leer('3-productos.csv'),
    recetas: json<RecetaObjetivo[]>('4-recetas.json'), notas: json<NotaCliente[]>('5-notas.json'),
  }, simular);

  let errores = 0;
  const lista = (que: string, x?: ResultadoImportacion) => {
    if (!x) return;
    errores += x.erroresTotales;
    console.log(`✓ ${que}: ${x.total} filas · ${x.creados} nuevos · ${x.actualizados} puestos al día · ${x.omitidos} ya estaban · ${x.erroresTotales} con error`);
    for (const d of x.detalle) if (d.accion !== 'omitir' && d.cambios.length) console.log(`   ${d.accion === 'crear' ? '+' : '~'} ${d.nombre}: ${d.cambios.join(' · ')}`);
    for (const e of x.errores) console.log(`   fila ${e.fila}: ${e.mensaje}`);
  };
  lista('proveedores', r.proveedores);
  lista('clientes', r.clientes);
  for (const c of r.codigosAsignados) console.log(`   código ${c.codigo} → ${c.nombre}`);
  lista('productos', r.productos);
  for (const x of r.saldosSumados) console.log(`✓ saldo ${x.cliente}: ${x.importe} (${x.yaEstaba ? 'se suma a lo que ya debía' : 'saldo inicial'})`);
  if (r.saldosYaSumados.length) console.log(`  saldos ya sumados antes: ${r.saldosYaSumados.join(' · ')}`);
  if (r.recetas) {
    errores += r.recetas.errores.length + r.recetas.noEncontrados.length;
    console.log(`✓ recetas: ${r.recetas.revisados} revisadas · ${r.recetas.ajustados} cargadas o corregidas · ${r.recetas.errores.length} con error`);
    for (const e of r.recetas.errores) console.log(`   ${e}`);
    if (r.recetas.noEncontrados.length) console.log(`   No están en el sistema: ${r.recetas.noEncontrados.join(' · ')}`);
  } else if (simular) console.log('  (recetas y notas no se simulan: necesitan los insumos ya creados)');
  if (r.notas) console.log(`✓ notas de clientes: ${r.notas}`);
  if (simular && errores) console.log('  En la simulación, un producto cuyo proveedor es nuevo da error: el proveedor recién se crea al cargar de verdad.');
  console.log(errores ? `\n${errores} con error: revisar.` : '\nSin errores.');
  return errores ? 2 : 0;
}

main().then(async (codigo) => { await cerrarPool(); process.exit(codigo); }, async (e) => { console.error((e as Error).message ?? e); await cerrarPool(); process.exit(1); });
