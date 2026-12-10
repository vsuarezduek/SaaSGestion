// Factura electrónica (D-064): emisión con CAE contra un ARCA simulado, numeración, rechazos, cortes de comunicación sin
// facturar dos veces, notas de crédito asociadas, bloqueo de anular/editar y protección de lo emitido en la base.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guardarArca, verificarArca } from '../lib/arca.ts';
import { crearComercio, ErrorDeUsuario, type SesionActiva } from '../lib/auth.ts';
import { abrirCaja, guardarCaja } from '../lib/cajas.ts';
import { guardarProducto, listasDePrecios } from '../lib/catalogo.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { guardarEmpresa } from '../lib/empresa.ts';
import { bloqueoFiscal, comprobanteFiscal, emitirEnArca, emitirSiCorresponde } from '../lib/facturacion.ts';
import { guardarCliente } from '../lib/personas.ts';
import { anularVenta, buscarClientesParaVenta, cerrarVenta, datosParaEditar, datosParaNotaCredito, emitirNotaCredito, emitirNotaCreditoLibre, guardarMedioDePago } from '../lib/ventas.ts';

const sufijo = Date.now().toString(36);
const dir = mkdtempSync(join(tmpdir(), 'arca-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'), '-days', '2', '-subj', '/CN=saasgestion'], { stdio: 'ignore' });
const ENV = {
  ARCA_AMBIENTE: 'produccion', ARCA_CUIT: '20340684045', ARCA_CIFRADO: randomBytes(32).toString('base64'),
  ARCA_CERT: readFileSync(join(dir, 'c.pem'), 'utf8'), ARCA_CLAVE: readFileSync(join(dir, 'k.pem'), 'utf8'),
} as unknown as NodeJS.ProcessEnv;
const CUIT_COMERCIO = '33693450239';
const PV = 4;

let A: SesionActiva, B: SesionActiva;
let caja = '', medio = '', lista = '', cafe = '', consumidor = '', inscripto = '';

// ───────── ARCA simulado ─────────
type Modo = 'aprobar' | 'rechazar' | 'cortar_despues' | 'cortar_antes';
const arca = {
  modo: 'aprobar' as Modo,
  ultimos: new Map<string, number>(),                         // "pv:tipo" → último autorizado
  autorizados: new Map<string, { cae: string; total: string; doc: string; fecha: string }>(), // "pv:tipo:nro"
  pedidos: [] as string[],                                    // cuerpos de FECAESolicitar
  consultas: 0,
};
const sobre = (c: string) => new Response(`<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${c}</soap:Body></soap:Envelope>`);
const tag = (x: string, n: string) => new RegExp(`<ar:${n}>([^<]*)</ar:${n}>`).exec(x)?.[1] ?? '';
const simulado: typeof fetch = async (url, init) => {
  const b = String(init?.body);
  if (String(url).includes('LoginCms')) {
    const ta = `<loginTicketResponse><header><expirationTime>${new Date(Date.now() + 12 * 3600_000).toISOString()}</expirationTime></header><credentials><token>T</token><sign>S</sign></credentials></loginTicketResponse>`;
    return sobre(`<loginCmsReturn>${ta.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</loginCmsReturn>`);
  }
  assert.equal(tag(b, 'Cuit'), CUIT_COMERCIO, 'siempre a nombre del comercio');
  if (b.includes('FEParamGetPtosVenta')) return sobre(`<ResultGet><PtoVenta><Nro>${PV}</Nro><EmisionTipo>CAE</EmisionTipo><Bloqueado>N</Bloqueado><FchBaja>NULL</FchBaja></PtoVenta></ResultGet>`);
  if (b.includes('FECompUltimoAutorizado')) return sobre(`<CbteNro>${arca.ultimos.get(`${tag(b, 'PtoVta')}:${tag(b, 'CbteTipo')}`) ?? 0}</CbteNro>`);
  if (b.includes('FECompConsultar')) {
    arca.consultas++;
    const x = arca.autorizados.get(`${tag(b, 'PtoVta')}:${tag(b, 'CbteTipo')}:${tag(b, 'CbteNro')}`);
    if (!x) return sobre('<Errors><Err><Code>602</Code><Msg>No existen datos en nuestros registros para los parametros ingresados.</Msg></Err></Errors>');
    return sobre(`<ResultGet><Resultado>A</Resultado><CodAutorizacion>${x.cae}</CodAutorizacion><FchVto>20261220</FchVto><ImpTotal>${x.total}</ImpTotal><DocNro>${x.doc}</DocNro><CbteFch>${x.fecha}</CbteFch></ResultGet>`);
  }
  if (b.includes('FECAESolicitar')) {
    if (arca.modo === 'cortar_antes') throw new TypeError('fetch failed');
    arca.pedidos.push(b);
    const clave = `${tag(b, 'PtoVta')}:${tag(b, 'CbteTipo')}`;
    const nro = Number(tag(b, 'CbteDesde'));
    if (arca.modo === 'rechazar') {
      return sobre(`<FECAESolicitarResult><FeCabResp><Resultado>R</Resultado></FeCabResp><FeDetResp><FECAEDetResponse><Resultado>R</Resultado><Observaciones><Obs><Code>10015</Code><Msg>Factura B: DocNro invalido</Msg></Obs></Observaciones></FECAEDetResponse></FeDetResp></FECAESolicitarResult>`);
    }
    assert.equal(nro, (arca.ultimos.get(clave) ?? 0) + 1, 'número correlativo');
    const cae = String(76000000000000 + arca.pedidos.length);
    arca.ultimos.set(clave, nro);
    arca.autorizados.set(`${clave}:${nro}`, { cae, total: tag(b, 'ImpTotal'), doc: tag(b, 'DocNro'), fecha: tag(b, 'CbteFch') });
    if (arca.modo === 'cortar_despues') throw new TypeError('fetch failed'); // ARCA lo autorizó pero la respuesta no llegó
    return sobre(`<FECAESolicitarResult><FeCabResp><Resultado>A</Resultado></FeCabResp><FeDetResp><FECAEDetResponse><Resultado>A</Resultado><CAE>${cae}</CAE><CAEFchVto>20261220</CAEFchVto><CbteDesde>${nro}</CbteDesde></FECAEDetResponse></FeDetResp></FECAESolicitarResult>`);
  }
  throw new Error('pedido inesperado: ' + b.slice(0, 200));
};
const dep = (extra: { ahora?: Date } = {}) => ({ env: ENV, fetch: simulado, ...extra });

async function sesionDe(slug: string): Promise<SesionActiva> {
  const email = `${slug}@ejemplo.test`;
  const tenantId = await crearComercio({ slug, nombre: slug, email, nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: slug, nombre: 'Admin', email, rol: 'administrador', permisos: [] };
}
const vender = (comprobante: string, clienteId = consumidor, s = A) => cerrarVenta(s, {
  clave: randomUUID(), clienteId, comprobante, nroComprobante: '', listaId: lista, fecha: '', descuentoTotalPct: 0, nota: '',
  renglones: [{ productoId: cafe, descripcion: '', cantidad: '2', precio: '1250', descuentoPct: 0, iva: 21 }],
  cobro: { tipo: 'caja', medioPagoId: medio, cajaId: caja },
});
const empresa = (s: SesionActiva, condicionIva: string) => guardarEmpresa(s, { nombre: s.comercio, razonSocial: '', cuit: CUIT_COMERCIO, condicionIva, domicilio: '', localidad: '', telefono: '', email: '', web: '', color: '#1c9764' });

before(async () => {
  A = await sesionDe(`fe-a-${sufijo}`);
  B = await sesionDe(`fe-b-${sufijo}`);
  lista = (await listasDePrecios(A))[0]!.id;
  caja = await guardarCaja(A, null, { nombre: 'Efectivo', tipo: 'efectivo', impuestoTransaccion: 0 });
  await abrirCaja(A, caja, { contado: '0' });
  medio = await guardarMedioDePago(A, null, { nombre: 'Efectivo', comisionPct: 0, ivaComision: 21, cajaIds: [caja] });
  cafe = await guardarProducto(A, null, { codigo: '', nombre: 'Café', rubroId: null, tipo: '', unidad: 'unidad', costo: '100', iva: 21, vendible: true, comprable: true, integrable: false, publicadoWeb: false, urlWeb: '', precios: { [lista]: '1250' }, stockMinimo: '', stockIdeal: '' });
  consumidor = (await buscarClientesParaVenta(A, 'consumidor'))[0]!.id;
  inscripto = await guardarCliente(A, null, { nombre: 'Empresa SA', telefono: '', email: '', domicilio: 'Calle 1', localidad: '', cuit: '30-71234567-1', condicionIva: 'responsable_inscripto', categoriaId: null });
  await empresa(A, 'Responsable inscripto');
  await guardarArca(A, { cuit: CUIT_COMERCIO, puntoVenta: PV });
  assert.equal((await verificarArca(A, dep())).ok, true);
});
after(async () => {
  await cerrarPool();
});

test('factura B a consumidor final: se emite sola al cerrar, con CAE, IVA discriminado y QR', async () => {
  const v = await vender('factura_b');
  const r = await emitirSiCorresponde(A, v.id, dep());
  assert.equal(r.error, null);
  const f = r.emitido!;
  assert.equal(f.estado, 'emitido');
  assert.equal(f.nombre, 'Factura B');
  assert.equal(f.numeroTexto, '0004-00000001');
  assert.match(f.cae!, /^\d{14}$/);
  assert.equal(f.total, '2500.00');
  assert.deepEqual(f.alicuotas, [{ alicuota: '21', base: '2066.12', iva: '433.88' }]);
  assert.match(f.qr!, /^https:\/\/www\.afip\.gob\.ar\/fe\/qr\/\?p=/);
  const pedido = arca.pedidos.at(-1)!;
  for (const [k, val] of Object.entries({ CbteTipo: '6', DocTipo: '99', DocNro: '0', CondicionIVAReceptorId: '5', ImpTotal: '2500.00', ImpNeto: '2066.12', ImpIVA: '433.88', MonId: 'PES' })) {
    assert.equal(tag(pedido, k), val, k);
  }
  assert.match(pedido, /<ar:AlicIva><ar:Id>5<\/ar:Id><ar:BaseImp>2066.12<\/ar:BaseImp><ar:Importe>433.88<\/ar:Importe><\/ar:AlicIva>/);
  // Volver a emitir devuelve lo mismo sin pedir otro CAE.
  const n = arca.pedidos.length;
  assert.equal((await emitirEnArca(A, v.id, dep())).cae, f.cae);
  assert.equal(arca.pedidos.length, n);
  assert.equal((await comprobanteFiscal(A, v.id, ENV))?.cae, f.cae);
});

test('factura A: exige cliente con CUIT inscripto; numera aparte de la B', async () => {
  const mal = await vender('factura_a');
  await assert.rejects(emitirEnArca(A, mal.id, dep()), (e: Error) => e instanceof ErrorDeUsuario && /CUIT del cliente/.test(e.message));
  const v = await vender('factura_a', inscripto);
  const f = await emitirEnArca(A, v.id, dep());
  assert.equal(f.numeroTexto, '0004-00000001');
  const p = arca.pedidos.at(-1)!;
  assert.equal(tag(p, 'CbteTipo'), '1');
  assert.equal(tag(p, 'DocTipo'), '80');
  assert.equal(tag(p, 'DocNro'), '30712345671');
  assert.equal(tag(p, 'CondicionIVAReceptorId'), '1');
});

test('rechazo de ARCA: queda con el motivo y al reintentar usa el mismo número', async () => {
  const v = await vender('factura_b');
  arca.modo = 'rechazar';
  const r = await emitirEnArca(A, v.id, dep());
  arca.modo = 'aprobar';
  assert.equal(r.estado, 'rechazado');
  assert.match(r.detalle!, /DocNro invalido \(10015\)/);
  const f = await emitirEnArca(A, v.id, dep());
  assert.equal(f.estado, 'emitido');
  assert.equal(f.numero, r.numero, 'el rechazo no consumió el número');
});

test('corte después de que ARCA autorizó: al reintentar se confirma con ARCA y no se factura dos veces', async () => {
  const v = await vender('factura_b');
  arca.modo = 'cortar_despues';
  await assert.rejects(emitirEnArca(A, v.id, dep()), /quedó pendiente/);
  arca.modo = 'aprobar';
  assert.equal((await comprobanteFiscal(A, v.id, ENV))?.estado, 'pendiente');
  await assert.rejects(emitirEnArca(A, v.id, dep()), /otro comprobante emitiéndose/, 'un pendiente reciente puede estar en curso');
  const pedidos = arca.pedidos.length;
  const f = await emitirEnArca(A, v.id, dep({ ahora: new Date(Date.now() + 3 * 60_000) }));
  assert.equal(f.estado, 'emitido');
  assert.equal(arca.pedidos.length, pedidos, 'no pidió otro CAE');
  assert.match(f.detalle!, /confirmado después de un corte/);
});

test('corte antes de llegar a ARCA: el pendiente se descarta y se emite con ese número', async () => {
  const v = await vender('factura_b');
  arca.modo = 'cortar_antes';
  await assert.rejects(emitirEnArca(A, v.id, dep()), /quedó pendiente/);
  arca.modo = 'aprobar';
  const pendiente = await comprobanteFiscal(A, v.id, ENV);
  const f = await emitirEnArca(A, v.id, dep({ ahora: new Date(Date.now() + 3 * 60_000) }));
  assert.equal(f.estado, 'emitido');
  assert.equal(f.numero, pendiente!.numero);
  const filas = await conTenant(A.tenantId, (c) => c.query<{ estado: string; detalle: string }>('SELECT estado, detalle FROM comprobantes_arca WHERE venta_id = $1 ORDER BY creado_en', [v.id]));
  assert.deepEqual(filas.rows.map((x) => x.estado), ['rechazado', 'emitido']);
  assert.match(filas.rows[0]!.detalle, /no llegó a ARCA/);
});

test('nota de crédito: la de una factura emitida va asociada a ella; sin origen, con período', async () => {
  const sinEmitir = await vender('factura_b');
  // Se emite la nota de una factura sin CAE: se explica.
  const [r0] = (await datosParaNotaCredito(A, sinEmitir.id))!.renglones;
  const n0 = await emitirNotaCredito(A, { clave: randomUUID(), ventaOrigenId: sinEmitir.id, fecha: '', nota: '', renglones: [{ renglonOrigenId: r0!.id, cantidad: '1' }], cobro: { tipo: 'caja', medioPagoId: medio, cajaId: caja } });
  await assert.rejects(emitirEnArca(A, n0.id, dep()), /Primero emití en ARCA la factura/);

  const v = await vender('factura_b');
  const fv = await emitirEnArca(A, v.id, dep());
  const [r] = (await datosParaNotaCredito(A, v.id))!.renglones;
  const n = await emitirNotaCredito(A, { clave: randomUUID(), ventaOrigenId: v.id, fecha: '', nota: '', renglones: [{ renglonOrigenId: r!.id, cantidad: '1' }], cobro: { tipo: 'caja', medioPagoId: medio, cajaId: caja } });
  const fn = await emitirEnArca(A, n.id, dep());
  assert.equal(fn.nombre, 'Nota de crédito B');
  assert.equal(fn.total, '1250.00');
  const p = arca.pedidos.at(-1)!;
  assert.equal(tag(p, 'CbteTipo'), '8');
  assert.match(p, new RegExp(`<ar:CbtesAsoc><ar:CbteAsoc><ar:Tipo>6</ar:Tipo><ar:PtoVta>${PV}</ar:PtoVta><ar:Nro>${fv.numero}</ar:Nro><ar:Cuit>${CUIT_COMERCIO}</ar:Cuit>`));

  const libre = await emitirNotaCreditoLibre(A, { clave: randomUUID(), clienteId: inscripto, fecha: '', nota: '', renglones: [{ productoId: cafe, descripcion: '', cantidad: '1', precio: '1210', descuentoPct: 0, iva: 21 }], cobro: { tipo: 'caja', medioPagoId: medio, cajaId: caja } });
  const fl = await emitirEnArca(A, libre.id, dep());
  assert.equal(fl.nombre, 'Nota de crédito A', 'sin origen, a un inscripto: A');
  assert.match(arca.pedidos.at(-1)!, /<ar:PeriodoAsoc><ar:FchDesde>\d{6}01<\/ar:FchDesde><ar:FchHasta>\d{8}<\/ar:FchHasta><\/ar:PeriodoAsoc>/);
});

test('lo emitido no se anula ni se edita (se corrige con nota de crédito); un remito no se emite', async () => {
  const v = await vender('factura_b');
  await emitirEnArca(A, v.id, dep());
  await assert.rejects(anularVenta(A, v.id, 'error de carga'), /ya tiene CAE.*nota de crédito/);
  assert.equal(await datosParaEditar(A, v.id), null);
  const remito = await vender('remito');
  assert.deepEqual(await emitirSiCorresponde(A, remito.id, dep()), { emitido: null, error: null });
  await assert.rejects(emitirEnArca(A, remito.id, dep()), /solo facturas y notas de crédito/);
});

test('una prueba de homologación no traba la venta cuando la instalación vuelve a producción (D-068)', async () => {
  const prod = { VERCEL_ENV: 'production' } as unknown as NodeJS.ProcessEnv;
  const prueba = { VERCEL_ENV: 'production', ARCA_AMBIENTE: 'homologacion' } as unknown as NodeJS.ProcessEnv;
  const real = await vender('factura_b');
  await emitirEnArca(A, real.id, dep());
  assert.match(String(await conTenant(A.tenantId, (c) => bloqueoFiscal(c, real.id, prueba))), /ya tiene CAE/, 'lo de producción traba siempre');
  const v = await vender('factura_b');
  await conTenant(A.tenantId, (c) => c.query(
    `INSERT INTO comprobantes_arca (tenant_id, venta_id, ambiente, cuit, punto_venta, tipo, numero, fecha, doc_tipo, doc_nro, condicion_receptor, total, neto, iva)
     VALUES (app.tenant_id(), $1, 'homologacion', '20340684045', 1, 6, 1, '20261210', 99, '0', 5, 2500, 2066.12, 433.88)`, [v.id]));
  assert.match(String(await conTenant(A.tenantId, (c) => bloqueoFiscal(c, v.id, prueba))), /se está emitiendo/, 'en el mismo ambiente traba');
  assert.equal(await conTenant(A.tenantId, (c) => bloqueoFiscal(c, v.id, prod)), null, 'de vuelta en producción, la prueba no traba');
});

test('en la base, lo emitido no se modifica ni se borra', async () => {
  const v = await vender('factura_b');
  await emitirEnArca(A, v.id, dep());
  await assert.rejects(conTenant(A.tenantId, (c) => c.query("UPDATE comprobantes_arca SET cae = '11111111111111' WHERE venta_id = $1", [v.id])), /no se modifica/);
  await assert.rejects(conTenant(A.tenantId, (c) => c.query('DELETE FROM comprobantes_arca WHERE venta_id = $1', [v.id])), /no se borran|permission denied/);
  const otro = await conTenant(B.tenantId, (c) => c.query('SELECT 1 FROM comprobantes_arca'));
  assert.equal(otro.rowCount, 0, 'otro comercio no ve los comprobantes');
});

test('un comercio sin ARCA conectado vende igual y no emite nada', async () => {
  const caja2 = await guardarCaja(B, null, { nombre: 'Efectivo', tipo: 'efectivo', impuestoTransaccion: 0 });
  await abrirCaja(B, caja2, { contado: '0' });
  const medio2 = await guardarMedioDePago(B, null, { nombre: 'Efectivo', comisionPct: 0, ivaComision: 21, cajaIds: [caja2] });
  const lista2 = (await listasDePrecios(B))[0]!.id;
  const cf2 = (await buscarClientesParaVenta(B, 'consumidor'))[0]!.id;
  const v = await cerrarVenta(B, { clave: randomUUID(), clienteId: cf2, comprobante: 'factura_b', nroComprobante: '', listaId: lista2, fecha: '', descuentoTotalPct: 0, nota: '',
    renglones: [{ productoId: null, descripcion: 'Algo', cantidad: '1', precio: '100', descuentoPct: 0, iva: 21 }], cobro: { tipo: 'caja', medioPagoId: medio2, cajaId: caja2 } });
  assert.deepEqual(await emitirSiCorresponde(B, v.id, dep()), { emitido: null, error: null });
  await assert.rejects(emitirEnArca(B, v.id, dep()), /Conectá y verificá ARCA/);
});
