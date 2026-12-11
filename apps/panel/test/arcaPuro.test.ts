// ARCA (D-063), partes sin base de datos: firma CMS del pedido de acceso, lectura de respuestas del WSAA y del WSFE
// y traducción de los errores que puede encontrarse el comercio. ARCA se simula: no sale nada a la red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emisorYSerie, firmarCms, pemADer } from '../lib/arcaCms.ts';
import { armarTra, causaDeRed, configArca, ErrorDeArca, pedirTicket, puntosDeVenta, ultimoAutorizado, URLS, type ConfigArca } from '../lib/arcaWs.ts';

/** Certificado de prueba hecho con openssl (en CI está instalado). */
function certificadoDePrueba(): { cert: string; clave: string; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'arca-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'), '-days', '2', '-subj', '/C=AR/O=Prueba/CN=saasgestion/serialNumber=CUIT 20111111112'], { stdio: 'ignore' });
  return { cert: readFileSync(join(dir, 'c.pem'), 'utf8'), clave: readFileSync(join(dir, 'k.pem'), 'utf8'), dir };
}
const { cert, clave, dir } = certificadoDePrueba();
const cfg: ConfigArca = { ambiente: 'homologacion', cuit: '20111111112', cert, clave };
const xml = (cuerpo: string, status = 200) => new Response(cuerpo, { status, headers: { 'content-type': 'text/xml' } });
const sobre = (cuerpo: string) => `<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${cuerpo}</soap:Body></soap:Envelope>`;
const ticket = { token: 'TOK', sign: 'SIG', vence: new Date(Date.now() + 3600_000) };

test('firma CMS: openssl la verifica, lleva el contenido y el certificado firmante', () => {
  const contenido = Buffer.from(armarTra('wsfe', new Date('2026-12-09T12:00:00Z')));
  const cms = firmarCms(contenido, cert, clave);
  writeFileSync(join(dir, 's.der'), cms);
  const salida = execFileSync('openssl', ['cms', '-verify', '-inform', 'DER', '-in', join(dir, 's.der'), '-CAfile', join(dir, 'c.pem'), '-purpose', 'any'], { stdio: ['ignore', 'pipe', 'ignore'] });
  assert.equal(salida.toString(), contenido.toString());
  assert.ok(cms.includes(pemADer(cert)), 'incluye el certificado');
  assert.ok(cms.includes(emisorYSerie(pemADer(cert))), 'identifica al firmante por emisor y serie');
});

test('firma CMS: una clave que no es la del certificado se rechaza', () => {
  const otro = certificadoDePrueba();
  assert.throws(() => firmarCms(Buffer.from('x'), cert, otro.clave), /no corresponde/);
  assert.throws(() => firmarCms(Buffer.from('x'), 'basura', clave), /PEM/);
});

test('TRA: servicio, ventana de ±10 minutos con hora argentina', () => {
  const t = armarTra('wsfe', new Date('2026-12-09T12:00:00Z'));
  assert.match(t, /<uniqueId>\d+<\/uniqueId>/);
  assert.match(t, /<generationTime>2026-12-09T08:50:00-03:00<\/generationTime>/);
  assert.match(t, /<expirationTime>2026-12-09T09:10:00-03:00<\/expirationTime>/);
  assert.match(t, /<service>wsfe<\/service>/);
});

test('configuración: producción de Vercel va a producción de ARCA; el resto a homologación; sin certificado no hay', () => {
  const base = { ARCA_CUIT: '20-11111111-2', ARCA_CERT: Buffer.from(cert).toString('base64'), ARCA_CLAVE: clave.replace(/\n/g, '\\n') };
  assert.equal(configArca({ ...base, VERCEL_ENV: 'production' } as unknown as NodeJS.ProcessEnv)?.ambiente, 'produccion');
  assert.equal(configArca({ ...base, VERCEL_ENV: 'preview' } as unknown as NodeJS.ProcessEnv)?.ambiente, 'homologacion');
  assert.equal(configArca({ ...base, VERCEL_ENV: 'preview', ARCA_AMBIENTE: 'produccion' } as unknown as NodeJS.ProcessEnv)?.ambiente, 'homologacion', 'un Preview nunca factura de verdad');
  assert.equal(configArca({ ...base, VERCEL_ENV: 'production', ARCA_AMBIENTE: 'homologacion' } as unknown as NodeJS.ProcessEnv)?.ambiente, 'homologacion', 'producción se puede bajar a prueba');
  assert.equal(configArca({ ...base, VERCEL_ENV: 'production', ARCA_AMBIENTE: 'otra cosa' } as unknown as NodeJS.ProcessEnv)?.ambiente, 'produccion');
  const c = configArca(base as unknown as NodeJS.ProcessEnv)!;
  assert.equal(c.cuit, '20111111112');
  assert.equal(c.cert.trim(), cert.trim(), 'acepta el PEM en base64');
  assert.equal(c.clave.trim(), clave.trim(), 'acepta el PEM con \\n escapados');
  assert.equal(configArca({ ARCA_CUIT: '20111111112' } as unknown as NodeJS.ProcessEnv), null);
});

test('WSAA: devuelve token, sign y vencimiento; lo rechazado se explica', async () => {
  let pedido: { url: string; cuerpo: string } | null = null;
  const ok: typeof fetch = async (url, init) => {
    pedido = { url: String(url), cuerpo: String(init?.body) };
    const ta = '<?xml version="1.0"?><loginTicketResponse><header><expirationTime>2026-12-10T00:00:00.000-03:00</expirationTime></header><credentials><token>T&amp;1</token><sign>S2</sign></credentials></loginTicketResponse>';
    return xml(sobre(`<ns1:loginCmsResponse xmlns:ns1="x"><ns1:loginCmsReturn>${ta.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</ns1:loginCmsReturn></ns1:loginCmsResponse>`));
  };
  const t = await pedirTicket(cfg, 'wsfe', ok);
  assert.equal(t.token, 'T&1');
  assert.equal(t.sign, 'S2');
  assert.equal(t.vence.toISOString(), '2026-12-10T03:00:00.000Z');
  assert.equal(pedido!.url, URLS.homologacion.wsaa);
  assert.match(pedido!.cuerpo, /<wsaa:in0>[A-Za-z0-9+/=]+<\/wsaa:in0>/);

  const vigente: typeof fetch = async () => xml(sobre('<soapenv:Fault><faultcode>ns1:coe.alreadyAuthenticated</faultcode><faultstring>El CEE ya posee un TA valido para el acceso al WSN solicitado</faultstring></soapenv:Fault>'), 500);
  await assert.rejects(pedirTicket(cfg, 'wsfe', vigente), (e: ErrorDeArca) => e.codigo === 'ta_vigente');
  const caido: typeof fetch = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(pedirTicket(cfg, 'wsfe', caido), (e: ErrorDeArca) => e.codigo === 'red' && /No se pudo comunicar/.test(e.message));
});

test('WSFE: puntos de venta, sin delegación y numeración', async () => {
  let cuerpo = '';
  const pvs: typeof fetch = async (_u, init) => {
    cuerpo = String(init?.body);
    return xml(sobre('<FEParamGetPtosVentaResponse><FEParamGetPtosVentaResult><ResultGet>'
      + '<PtoVenta><Nro>2</Nro><EmisionTipo>CAE - RECE</EmisionTipo><Bloqueado>N</Bloqueado><FchBaja>NULL</FchBaja></PtoVenta>'
      + '<PtoVenta><Nro>5</Nro><EmisionTipo>CAE</EmisionTipo><Bloqueado>S</Bloqueado><FchBaja>20260101</FchBaja></PtoVenta>'
      + '</ResultGet></FEParamGetPtosVentaResult></FEParamGetPtosVentaResponse>'));
  };
  assert.deepEqual(await puntosDeVenta(cfg, ticket, '20111111112', pvs), [
    { numero: 2, tipo: 'CAE - RECE', bloqueado: false, baja: null },
    { numero: 5, tipo: 'CAE', bloqueado: true, baja: '20260101' },
  ]);
  assert.match(cuerpo, /<ar:Token>TOK<\/ar:Token><ar:Sign>SIG<\/ar:Sign><ar:Cuit>20111111112<\/ar:Cuit>/);

  const vacio: typeof fetch = async () => xml(sobre('<FEParamGetPtosVentaResult><Errors><Err><Code>602</Code><Msg>Sin Resultados</Msg></Err></Errors></FEParamGetPtosVentaResult>'));
  assert.deepEqual(await puntosDeVenta(cfg, ticket, '20111111112', vacio), [], '«sin resultados» es una lista vacía');

  const sinDelegar: typeof fetch = async () => xml(sobre('<FEParamGetPtosVentaResult><Errors><Err><Code>600</Code><Msg>ValidacionDeToken: No aparecio CUIT en lista de relaciones: 20111111112</Msg></Err></Errors></FEParamGetPtosVentaResult>'));
  await assert.rejects(puntosDeVenta(cfg, ticket, '30712345678', sinDelegar), (e: ErrorDeArca) => e.codigo === 'sin_delegacion' && /delegaste/.test(e.message));

  let pedido = '';
  const ultimo: typeof fetch = async (_u, init) => { pedido = String(init?.body); return xml(sobre('<FECompUltimoAutorizadoResult><PtoVta>2</PtoVta><CbteTipo>6</CbteTipo><CbteNro>154</CbteNro></FECompUltimoAutorizadoResult>')); };
  assert.equal(await ultimoAutorizado(cfg, ticket, '20111111112', 2, 6, ultimo), 154);
  assert.match(pedido, /<ar:PtoVta>2<\/ar:PtoVta><ar:CbteTipo>6<\/ar:CbteTipo>/);
});

test('QR fiscal: se arma la matriz y el PDF del comprobante lo dibuja junto al CAE', async () => {
  const { matrizQr, svgQr } = await import('../lib/qr.ts');
  const { pdfDeComprobante } = await import('../lib/comprobantePdf.ts');
  const url = 'https://www.afip.gob.ar/fe/qr/?p=eyJ2ZXIiOjF9';
  const m = matrizQr(url);
  assert.ok(m.length >= 21 && m.every((f) => f.length === m.length));
  assert.match(svgQr(url), /^<svg [^>]+><rect [^>]+\/><path d="M/);
  assert.doesNotMatch(svgQr(url), /script/i);
  const pdf = await pdfDeComprobante({
    titulo: 'Factura B N° 0004-00000001', subtitulo: 'Venta N° 1', contraparte: { etiqueta: 'Cliente', nombre: 'Consumidor final' },
    renglones: [{ descripcion: 'Café', cantidad: '2', importe: '$ 2.500,00' }], totales: [{ etiqueta: 'Total', valor: '$ 2.500,00' }],
    saludo: '', cierre: 'Gracias', fiscal: { lineas: ['Factura B N° 0004-00000001', 'CAE N° 76000000000001', 'Comprobante autorizado por ARCA'], qr: url },
  }, { nombre: 'Comercio', razonSocial: null, cuit: '33693450239', domicilio: null, telefono: null, email: null, web: null, color: '#1c9764' } as never);
  assert.ok(pdf.length > 1000);
});

test('corte de red: se muestra un dato técnico corto para diagnosticarlo', () => {
  assert.equal(causaDeRed(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ERR_SSL_DH_KEY_TOO_SMALL', reason: 'dh key too small' } })), 'ERR_SSL_DH_KEY_TOO_SMALL, dh key too small');
  assert.equal(causaDeRed(Object.assign(new Error('x'), { code: 'ECONNRESET' })), 'ECONNRESET');
  assert.equal(causaDeRed(new DOMException('t', 'TimeoutError')), 'sin respuesta en 20 segundos');
  assert.equal(causaDeRed(null), '');
});
