// Carga en un comercio los datos exportados del prototipo con scripts/prototipo/exportar.mjs:
// datos extras, categorías de cliente, proveedores, clientes, productos y saldo inicial de cada caja.
// Al final compara los totales del sistema con los del prototipo (config.json → control).
//
// Uso (desde apps/panel):
//   node scripts/cargar-prototipo.ts --carpeta <salida de exportar.mjs> --comercio <slug> [--simular]
//   Para crear el comercio en el mismo paso: --crear --nombre "<nombre>" --email <admin> --admin "<nombre admin>"
//   y la contraseña del administrador en la variable CLAVE_ADMIN (nunca en la línea de comandos).
//
// Base: la misma regla que la app (lib/db.ts). Fuera de Vercel usa DATABASE_URL_LOCAL o DATABASE_URL_STAGING.
// Producción solo con --produccion y VERCEL_ENV=production, y solo con datos NO anonimizados; en cualquier otro entorno
// se exigen datos anonimizados (CLAUDE.md: staging nunca con datos reales de clientes).
// Se puede correr de nuevo: lo que ya existe se omite (no duplica personas, productos, stock ni saldos).
//
// Puesta al día (D-071), el día del corte, sobre un comercio que ya se cargó antes y siguió usando el prototipo:
//   node scripts/cargar-prototipo.ts --carpeta <salida de exportar.mjs del día> --comercio <slug> --poner-al-dia [--simular]
//   Da de alta lo nuevo, actualiza datos, costos y precios de lo que ya está, deja las recetas iguales a las del prototipo
//   e iguala saldos de cuenta corriente, stock y cajas con movimientos de ajuste (nunca toca un movimiento anterior).
//   Lo que está en el sistema y no en el prototipo no se toca: se lista para que el dueño decida.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { comercioPorSlug, crearComercio, type SesionActiva } from '../lib/auth.ts';
import { abrirCaja, guardarCaja, listarCajasParaAjustes, movimientoManual, movimientosDeCaja } from '../lib/cajas.ts';
import { listasDePrecios } from '../lib/catalogo.ts';
import { cerrarPool, conTenant, nombreVariable } from '../lib/db.ts';
import { crearDatoExtra, listarDatosExtra } from '../lib/extras.ts';
import { importarLista, type TipoImportacion } from '../lib/importar.ts';
import { guardarCategoria, listarCategorias } from '../lib/personas.ts';
import { conceptoPuestaAlDia, igualarCajas, igualarRecetas, igualarSaldos, igualarStock, type ResultadoIgualar } from '../lib/puestaAlDia.ts';
import { agregarIngrediente, fijarCantidadIngrediente, guardarInstrucciones, guardarRinde } from '../lib/recetas.ts';

interface Receta {
  codigo: string; nombre: string; rinde: number; instrucciones: string;
  ingredientes: { codigo: string; nombre: string; cantidad: number }[];
}
interface Config {
  anonimizado: boolean;
  datosExtra: string[];
  categorias: { nombre: string; lista: string; descuento: number; ventaACosto: boolean; cuentaCorriente: boolean }[];
  cajas: { nombre: string; tipo: 'efectivo' | 'digital'; saldo: string }[];
  control: { proveedores: number; clientes: number; productos: number; recetas?: number; lineasReceta?: number; saldoClientes: string; saldoProveedores: string; unidadesStock: string; valorStockCosto: string };
}

const args = process.argv.slice(2);
const opt = (n: string): string | undefined => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const flag = (n: string): boolean => args.includes(n);

async function main(): Promise<number> {
  const carpeta = opt('--carpeta'), slug = opt('--comercio');
  if (!carpeta || !slug) { console.error('Faltan --carpeta y --comercio'); return 1; }
  const cfg = JSON.parse(readFileSync(join(carpeta, 'config.json'), 'utf8')) as Config;
  const simular = flag('--simular');
  let errores = 0;
  const ponerAlDia = flag('--poner-al-dia');
  if (ponerAlDia && flag('--crear')) { console.error('--poner-al-dia es para un comercio que ya existe: no va con --crear.'); return 1; }
  const concepto = conceptoPuestaAlDia('el prototipo');
  const informar = (que: string, r: ResultadoIgualar): void => {
    console.log(`✓ ${que}: ${r.revisados} revisados · ${r.ajustados} ${simular ? 'a ajustar' : 'ajustados'} · ${r.noEncontrados.length} no están en el sistema · ${r.soloEnSistema.length} solo en el sistema · ${r.errores.length} con error`);
    errores += r.errores.length;
    for (const e of r.errores) console.log(`   ${e}`);
    if (r.noEncontrados.length) console.log(`   No están en el sistema: ${r.noEncontrados.slice(0, 20).join(' · ')}${r.noEncontrados.length > 20 ? ' …' : ''}`);
    if (r.soloEnSistema.length) console.log(`   Solo en el sistema (no se tocan): ${r.soloEnSistema.slice(0, 20).join(' · ')}${r.soloEnSistema.length > 20 ? ' …' : ''}`);
  };

  const variable = nombreVariable();
  if (variable === 'DATABASE_URL' && !flag('--produccion')) { console.error('Esto apunta a producción: hace falta --produccion (y el OK del dueño).'); return 1; }
  if (variable === 'DATABASE_URL' && cfg.anonimizado) { console.error('En producción se cargan los datos reales, no los anonimizados.'); return 1; }
  if (variable !== 'DATABASE_URL' && !cfg.anonimizado) { console.error('Fuera de producción solo se cargan datos anonimizados (exportar.mjs --anonimizar).'); return 1; }
  console.log(`Base: ${variable} · comercio: ${slug}${ponerAlDia ? ' · PUESTA AL DÍA' : ''}${simular ? ' · SIMULACIÓN (no guarda nada)' : ''}`);

  // Comercio y sesión del administrador
  let tenantId = (await comercioPorSlug(slug))?.id;
  if (!tenantId) {
    if (ponerAlDia) { console.error(`No existe el comercio «${slug}»: la puesta al día es sobre un comercio ya cargado.`); return 1; }
    if (!flag('--crear')) { console.error(`No existe el comercio «${slug}». Usá --crear para darlo de alta.`); return 1; }
    if (simular) { console.error('Con --simular no se crea el comercio.'); return 1; }
    const contrasena = process.env.CLAVE_ADMIN ?? '';
    tenantId = await crearComercio({ slug, nombre: opt('--nombre') ?? slug, email: opt('--email') ?? '', nombreAdmin: opt('--admin') ?? '', contrasena });
    console.log(`✓ Comercio creado: ${slug}`);
  }
  const adm = (await conTenant(tenantId, (c) => c.query<{ id: string; nombre: string; email: string }>(
    "SELECT id, nombre, email FROM usuarios WHERE rol = 'administrador' AND activo ORDER BY creado_en LIMIT 1"))).rows[0];
  if (!adm) { console.error('El comercio no tiene un administrador activo'); return 1; }
  const s: SesionActiva = { usuarioId: adm.id, tenantId, comercio: slug, nombre: adm.nombre, email: adm.email, rol: 'administrador', permisos: [] };

  if (!simular) {
    // Datos extras y categorías: tienen que existir antes de importar productos y clientes.
    const extras = new Set((await listarDatosExtra(s)).map((x) => x.nombre.toLowerCase()));
    for (const n of cfg.datosExtra) if (!extras.has(n.toLowerCase())) { await crearDatoExtra(s, n); console.log(`✓ Dato extra: ${n}`); }
    const listas = await listasDePrecios(s);
    const cats = new Set((await listarCategorias(s)).map((x) => x.nombre.toLowerCase()));
    for (const c of cfg.categorias) {
      if (cats.has(c.nombre.toLowerCase())) continue;
      const lista = listas.find((l) => l.nombre.toLowerCase() === c.lista.toLowerCase());
      await guardarCategoria(s, null, { nombre: c.nombre, listaId: lista?.id ?? null, cuentaCorriente: c.cuentaCorriente, descuento: c.descuento, ventaACosto: c.ventaACosto });
      console.log(`✓ Categoría: ${c.nombre}`);
    }
  }

  // Listas por CSV, en orden: los productos buscan su proveedor por nombre.
  const pasos: [TipoImportacion, string][] = [['proveedores', '1-proveedores.csv'], ['clientes', '2-clientes.csv'], ['productos', '3-productos.csv']];
  for (const [tipo, archivo] of pasos) {
    const r = await importarLista(s, tipo, readFileSync(join(carpeta, archivo), 'utf8'), { actualizar: ponerAlDia, simular });
    errores += r.erroresTotales;
    console.log(`✓ ${tipo}: ${r.total} filas · ${r.creados} nuevos · ${ponerAlDia ? `${r.actualizados} ya estaban (datos y precios actualizados)` : `${r.omitidos} ya estaban`} · ${r.erroresTotales} con error`);
    for (const e of r.errores) console.log(`   fila ${e.fila}: ${e.mensaje}`);
  }

  // Recetas: después de los productos, porque cada ingrediente es un producto. Una receta que ya tiene ingredientes no se toca.
  const archivoRecetas = join(carpeta, '4-recetas.json');
  if (ponerAlDia) {
    // Saldos y stock: la importación no los toca en lo que ya existía; se igualan con ajustes.
    informar('saldos de proveedores', await igualarSaldos(s, 'proveedores', readFileSync(join(carpeta, '1-proveedores.csv'), 'utf8'), concepto, simular));
    informar('saldos de clientes', await igualarSaldos(s, 'clientes', readFileSync(join(carpeta, '2-clientes.csv'), 'utf8'), concepto, simular));
    informar('stock', await igualarStock(s, readFileSync(join(carpeta, '3-productos.csv'), 'utf8'), concepto, simular));
    if (existsSync(archivoRecetas)) informar('recetas', await igualarRecetas(s, JSON.parse(readFileSync(archivoRecetas, 'utf8')) as Receta[], simular));
    informar('cajas', await igualarCajas(s, cfg.cajas, concepto, simular));
  } else if (!simular && existsSync(archivoRecetas)) {
    const recetas = JSON.parse(readFileSync(archivoRecetas, 'utf8')) as Receta[];
    const ids = (await conTenant(tenantId, (c) => c.query<{ id: string; codigo: string | null; nombre: string; con_receta: boolean }>(
      'SELECT id, codigo, nombre, EXISTS (SELECT 1 FROM receta_ingredientes r WHERE r.producto_id = p.id) AS con_receta FROM productos p WHERE activo'))).rows;
    const porCodigo = new Map(ids.filter((p) => p.codigo).map((p) => [p.codigo!.toLowerCase(), p]));
    const porNombre = new Map(ids.filter((p) => !p.codigo).map((p) => [p.nombre.toLowerCase(), p]));
    const buscar = (k: { codigo: string; nombre: string }) => (k.codigo ? porCodigo.get(k.codigo.toLowerCase()) : porNombre.get(k.nombre.toLowerCase()));
    let cargadas = 0, yaEstaban = 0;
    for (const r of recetas) {
      const prod = buscar(r);
      if (!prod) { errores++; console.log(`   receta de «${r.nombre}»: el producto no está en el sistema`); continue; }
      if (prod.con_receta) { yaEstaban++; continue; }
      try {
        for (const i of r.ingredientes) {
          const ing = buscar(i);
          if (!ing) throw new Error(`el ingrediente «${i.nombre}» no está en el sistema`);
          await agregarIngrediente(s, prod.id, ing.id);
          await fijarCantidadIngrediente(s, prod.id, ing.id, String(i.cantidad));
        }
        await guardarRinde(s, prod.id, String(r.rinde));
        if (r.instrucciones) await guardarInstrucciones(s, prod.id, r.instrucciones);
        cargadas++;
      } catch (e) {
        errores++;
        console.log(`   receta de «${r.nombre}»: ${(e as Error).message}`);
      }
    }
    console.log(`✓ recetas: ${recetas.length} · ${cargadas} cargadas · ${yaEstaban} ya estaban`);
  }

  // Cajas: se crean si faltan, se abren y reciben su saldo inicial (una sola vez).
  if (!simular && !ponerAlDia) {
    for (const k of cfg.cajas) {
      let caja = (await listarCajasParaAjustes(s)).find((x) => x.nombre.toLowerCase() === k.nombre.toLowerCase());
      if (!caja) { await guardarCaja(s, null, { nombre: k.nombre, tipo: k.tipo, impuestoTransaccion: 0 }); caja = (await listarCajasParaAjustes(s)).find((x) => x.nombre.toLowerCase() === k.nombre.toLowerCase())!; }
      if (!caja.turnoId) await abrirCaja(s, caja.id, { contado: '0' });
      const yaCargada = (await movimientosDeCaja(s, caja.id, 50)).some((m) => m.concepto === 'Saldo inicial (prototipo)');
      if (!yaCargada && Number(k.saldo) !== 0) {
        const negativo = k.saldo.startsWith('-');
        await movimientoManual(s, caja.id, { tipo: negativo ? 'egreso' : 'ingreso', importe: k.saldo.replace('-', ''), concepto: 'Saldo inicial (prototipo)' });
      }
      console.log(`✓ Caja ${k.nombre}: saldo inicial ${k.saldo}${yaCargada ? ' (ya estaba)' : ''}`);
    }
  }

  // Control: lo que quedó en el sistema contra lo que había en el prototipo.
  if (simular) { console.log(errores ? `\n${errores} filas con error` : '\nSimulación sin errores'); return errores ? 2 : 0; }
  const t = (await conTenant(tenantId, (c) => c.query<Record<string, string>>(`
    SELECT (SELECT count(*) FROM proveedores WHERE activo)::text AS proveedores,
           (SELECT count(*) FROM clientes WHERE activo AND NOT es_consumidor_final)::text AS clientes,
           (SELECT count(*) FROM productos WHERE activo)::text AS productos,
           (SELECT COALESCE(sum(importe), 0) FROM cuenta_corriente_movimientos WHERE cliente_id IS NOT NULL)::numeric(14,2)::text AS "saldoClientes",
           (SELECT COALESCE(sum(importe), 0) FROM cuenta_corriente_movimientos WHERE proveedor_id IS NOT NULL)::numeric(14,2)::text AS "saldoProveedores",
           (SELECT count(DISTINCT producto_id) FROM receta_ingredientes)::text AS recetas,
           (SELECT count(*) FROM receta_ingredientes)::text AS "lineasReceta",
           (SELECT COALESCE(sum(cantidad), 0) FROM stock_movimientos)::numeric(14,3)::text AS "unidadesStock",
           (SELECT COALESCE(sum(round(greatest(st.cantidad, 0) * p.costo, 2)), 0) FROM productos p
              JOIN (SELECT producto_id, sum(cantidad) AS cantidad FROM stock_movimientos GROUP BY producto_id) st ON st.producto_id = p.id)::numeric(14,2)::text AS "valorStockCosto"`))).rows[0]!;
  let difs = 0;
  console.log('\nControl                     Prototipo          Sistema');
  for (const [k, esperado] of Object.entries(cfg.control)) {
    const ok = Number(t[k]) === Number(esperado);
    if (!ok) difs++;
    console.log(`${ok ? '✓' : '✗'} ${k.padEnd(24)} ${String(esperado).padStart(16)} ${String(t[k]).padStart(16)}`);
  }
  const cajasSistema = await listarCajasParaAjustes(s);
  for (const k of cfg.cajas) {
    const real = cajasSistema.find((x) => x.nombre.toLowerCase() === k.nombre.toLowerCase())?.saldo ?? '(no está)';
    const ok = Number(real) === Number(k.saldo);
    if (!ok) difs++;
    console.log(`${ok ? '✓' : '✗'} ${('caja ' + k.nombre).padEnd(24)} ${k.saldo.padStart(16)} ${real.padStart(16)}`);
  }
  if (ponerAlDia && difs) console.log('\nEn una puesta al día, lo que está solo en el sistema (ver arriba) también suma en los totales.');
  console.log(difs || errores ? `\n${difs} totales distintos y ${errores} filas con error: revisar antes de seguir.` : '\nTodo coincide con el prototipo.');
  return difs || errores ? 2 : 0;
}

main().then(async (codigo) => { await cerrarPool(); process.exit(codigo); }, async (e) => { console.error(e); await cerrarPool(); process.exit(1); });
