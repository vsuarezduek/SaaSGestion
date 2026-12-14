// Sumar a un comercio que ya opera los datos de otro gestor (D-073): por ejemplo, una línea de producción que se llevaba aparte.
// A diferencia de la puesta al día (D-071), acá el archivo NO es la referencia de todo el comercio:
//  - Lo nuevo se da de alta (proveedores, clientes con su saldo, insumos con su costo).
//  - Un producto que el archivo trae CON código tiene que existir: se le ponen al día solo las columnas con dato (costo, precios…).
//    Un código que no existe frena todo antes de guardar, para no crear un duplicado por un código mal copiado.
//  - Un producto SIN código es nuevo: toma el siguiente código numérico libre (o el del producto que ya tiene ese nombre).
//  - Las recetas del archivo quedan iguales a las del archivo; las demás no se tocan.
//  - El saldo de un cliente que ya existía se SUMA con un ajuste (no se iguala), una sola vez por origen.
// Nada de lo anterior se modifica ni se borra: saldos y stock son libros de solo agregar.
import { ErrorDeUsuario, type SesionActiva } from './auth.ts';
import { agregarComentario } from './comentarios.ts';
import { conTenant } from './db.ts';
import { importarLista, parsearCsv, type ResultadoImportacion } from './importar.ts';
import { exigir } from './permisos.ts';
import { registrarMovimiento } from './personas.ts';
import { igualarRecetas, type RecetaObjetivo, type ResultadoIgualar } from './puestaAlDia.ts';
import { normalizarImporte, siguienteCodigoNumerico } from '../../../packages/dominio/src/index.ts';

export interface NotaCliente { cliente: string; texto: string }
export interface CarpetaParaSumar {
  /** Nombre del gestor de origen: va en el concepto de los saldos y en las notas («Saldo traído de Primal»). */
  origen: string;
  proveedores?: string; clientes?: string; productos?: string;
  recetas?: RecetaObjetivo[];
  notas?: NotaCliente[];
}
export interface ResultadoSumar {
  proveedores?: ResultadoImportacion; clientes?: ResultadoImportacion; productos?: ResultadoImportacion;
  codigosAsignados: { nombre: string; codigo: string }[];
  /** Saldos registrados; `yaEstaba`: el cliente existía y el saldo se sumó con un ajuste. */
  saldosSumados: { cliente: string; importe: string; yaEstaba: boolean }[];
  saldosYaSumados: string[];
  recetas?: ResultadoIgualar;
  notas: number;
}

const minus = (s: string | null | undefined): string => (s ?? '').trim().toLowerCase();
const plano = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

export const conceptoSaldoTraido = (origen: string): string => `Saldo traído de ${origen}`;

function csvATexto(filas: string[][]): string {
  return filas.map((f) => f.map((x) => (/[;"\n\r]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x)).join(';')).join('\r\n') + '\r\n';
}

/**
 * Completa el código de los productos nuevos (sin código) y frena si un código del archivo no existe en el comercio.
 * Devuelve el CSV con los códigos puestos y el mapa nombre → código, para que las recetas encuentren a los nuevos.
 */
export async function prepararCodigos(s: SesionActiva, csv: string): Promise<{ csv: string; asignados: { nombre: string; codigo: string }[]; porNombre: Map<string, string> }> {
  const [enc, ...filas] = parsearCsv(csv);
  if (!enc) throw new ErrorDeUsuario('El archivo de productos está vacío');
  const iCod = enc.findIndex((h) => ['codigo', 'cod', 'sku'].includes(plano(h)));
  const iNom = enc.findIndex((h) => ['nombre', 'producto', 'descripcion'].includes(plano(h)));
  if (iCod < 0 || iNom < 0) throw new ErrorDeUsuario('El archivo de productos necesita las columnas «Código» y «Nombre»');
  const existentes = (await conTenant(s.tenantId, (c) => c.query<{ codigo: string | null; nombre: string }>('SELECT codigo, nombre FROM productos'))).rows;
  const codigos = new Set(existentes.map((p) => minus(p.codigo)).filter(Boolean));
  const usados = existentes.map((p) => p.codigo);
  const faltan = filas.filter((f) => (f[iCod] ?? '').trim() && !codigos.has(minus(f[iCod]))).map((f) => `${f[iCod]!.trim()} (${(f[iNom] ?? '').trim()})`);
  if (faltan.length) throw new ErrorDeUsuario(`Estos códigos no están en el comercio: ${faltan.join(' · ')}. Corregí el archivo antes de sumar.`);
  const asignados: { nombre: string; codigo: string }[] = [];
  const porNombre = new Map<string, string>();
  for (const f of filas) {
    const nombre = (f[iNom] ?? '').trim();
    if (!(f[iCod] ?? '').trim()) {
      const mismo = existentes.find((p) => p.codigo && minus(p.nombre) === minus(nombre));
      const codigo = mismo?.codigo ?? siguienteCodigoNumerico(usados);
      if (!mismo) { usados.push(codigo); asignados.push({ nombre, codigo }); }
      f[iCod] = codigo;
    }
    porNombre.set(minus(nombre), f[iCod]!.trim());
  }
  return { csv: csvATexto([enc, ...filas]), asignados, porNombre };
}

/** Saldos del archivo de clientes (nombre, CUIT e importe) y el mismo CSV sin la columna de saldo. */
function separarSaldos(csv: string): { csv: string; saldos: { nombre: string; cuit: string; importe: string }[] } {
  const [enc, ...filas] = parsearCsv(csv);
  if (!enc) return { csv, saldos: [] };
  const col = (claves: string[]) => enc.findIndex((h) => claves.includes(plano(h)));
  const iNom = col(['nombre', 'cliente']), iSaldo = col(['saldo', 'saldoinicial', 'deuda', 'saldocuentacorriente']), iCuit = col(['cuit', 'cuil', 'dni']);
  if (iSaldo < 0) return { csv, saldos: [] };
  const saldos: { nombre: string; cuit: string; importe: string }[] = [];
  for (const f of filas) {
    const txt = (f[iSaldo] ?? '').trim();
    if (!txt) continue;
    const importe = normalizarImporte(txt);
    if (importe === null) throw new ErrorDeUsuario(`Saldo "${txt}" de «${(f[iNom] ?? '').trim()}» no es un importe válido`);
    if (Number(importe) !== 0) saldos.push({ nombre: (f[iNom] ?? '').trim(), cuit: iCuit >= 0 ? (f[iCuit] ?? '').replace(/[-\s]/g, '') : '', importe });
  }
  const sin = (f: string[]) => f.filter((_, i) => i !== iSaldo);
  return { csv: csvATexto([sin(enc), ...filas.map(sin)]), saldos };
}

async function clientesPorClave(s: SesionActiva): Promise<{ id: string; nombre: string; cuit: string | null }[]> {
  return (await conTenant(s.tenantId, (c) => c.query<{ id: string; nombre: string; cuit: string | null }>(
    'SELECT id, nombre, cuit FROM clientes WHERE NOT es_consumidor_final ORDER BY activo DESC'))).rows;
}
const buscarCliente = <T extends { nombre: string; cuit: string | null }>(lista: T[], cuit: string, nombre: string): T | undefined =>
  (/^\d{11}$/.test(cuit) ? lista.find((x) => x.cuit === cuit) : undefined) ?? lista.find((x) => minus(x.nombre) === minus(nombre));

/** Suma los datos de la carpeta al comercio. Con `simular` no guarda nada (las importaciones se deshacen). */
export async function sumarCarpeta(s: SesionActiva, d: CarpetaParaSumar, simular = false): Promise<ResultadoSumar> {
  exigir(s, 'productos');
  if (!d.origen.trim()) throw new ErrorDeUsuario('Falta el nombre del gestor de origen');
  const res: ResultadoSumar = { codigosAsignados: [], saldosSumados: [], saldosYaSumados: [], notas: 0 };
  const concepto = conceptoSaldoTraido(d.origen.trim());

  // Productos: códigos primero, así un error de código frena antes de guardar cualquier otra cosa.
  const prod = d.productos ? await prepararCodigos(s, d.productos) : null;
  if (prod) res.codigosAsignados = prod.asignados;

  // Clientes: el saldo se registra aparte (abajo), así se puede correr de nuevo sin duplicarlo.
  const cli = d.clientes ? separarSaldos(d.clientes) : null;
  const antes = cli?.saldos.length ? await clientesPorClave(s) : [];

  if (d.proveedores) res.proveedores = await importarLista(s, 'proveedores', d.proveedores, { actualizar: false, simular });
  if (cli) res.clientes = await importarLista(s, 'clientes', cli.csv, { actualizar: false, simular });
  if (prod) res.productos = await importarLista(s, 'productos', prod.csv, { actualizar: true, simular });

  // Saldos: una sola vez por origen (si el cliente ya tiene un movimiento con este concepto, no se repite).
  // Cliente nuevo: saldo inicial. Cliente que ya estaba: ajuste que SUMA a lo que ya debía (no lo iguala).
  if (cli?.saldos.length) {
    const despues = simular ? antes : await clientesPorClave(s);
    for (const x of cli.saldos) {
      const previo = buscarCliente(antes, x.cuit, x.nombre);
      const actual = previo ?? buscarCliente(despues, x.cuit, x.nombre);
      if (!actual) { if (simular) res.saldosSumados.push({ cliente: x.nombre, importe: x.importe, yaEstaba: false }); continue; }
      const ya = await conTenant(s.tenantId, (k) => k.query('SELECT 1 FROM cuenta_corriente_movimientos WHERE cliente_id = $1 AND concepto = $2 LIMIT 1', [actual.id, concepto]));
      if (ya.rowCount) { res.saldosYaSumados.push(actual.nombre); continue; }
      if (!simular) await registrarMovimiento(s, { cliente: actual.id }, { tipo: previo ? 'ajuste' : 'saldo_inicial', importe: x.importe, concepto });
      res.saldosSumados.push({ cliente: actual.nombre, importe: x.importe, yaEstaba: !!previo });
    }
  }

  // Recetas: con los códigos asignados, para que encuentren a los insumos nuevos. En simulación los nuevos no existen todavía.
  if (d.recetas?.length && !simular) {
    const conCodigo = <T extends { codigo: string; nombre: string }>(x: T): T => ({ ...x, codigo: x.codigo || prod?.porNombre.get(minus(x.nombre)) || '' });
    const recetas = d.recetas.map((r) => ({ ...conCodigo(r), ingredientes: r.ingredientes.map(conCodigo) }));
    res.recetas = await igualarRecetas(s, recetas, false);
    res.recetas.soloEnSistema = []; // las demás recetas del comercio no son parte de lo que se suma
  }

  // Notas de los clientes (responsable, horarios, redes): una sola vez por texto.
  if (d.notas?.length && !simular) {
    const clientes = (await conTenant(s.tenantId, (c) => c.query<{ id: string; nombre: string }>('SELECT id, nombre FROM clientes WHERE activo AND NOT es_consumidor_final'))).rows;
    for (const n of d.notas) {
      const cli = clientes.find((x) => minus(x.nombre) === minus(n.cliente));
      if (!cli || !n.texto.trim()) continue;
      const ya = await conTenant(s.tenantId, (c) => c.query('SELECT 1 FROM persona_comentarios WHERE cliente_id = $1 AND texto = $2 LIMIT 1', [cli.id, n.texto.trim()]));
      if (ya.rowCount) continue;
      await agregarComentario(s, 'cliente', cli.id, n.texto.trim());
      res.notas++;
    }
  }
  return res;
}
