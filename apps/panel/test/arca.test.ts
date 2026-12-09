// Conexión del comercio con ARCA (D-063): datos, validación, permisos, aislamiento entre comercios, verificación
// contra un ARCA simulado y ticket de acceso de la plataforma guardado cifrado y reutilizado.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guardarArca, obtenerArca, verificarArca } from '../lib/arca.ts';
import { crearComercio, ErrorDeUsuario, type SesionActiva } from '../lib/auth.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { guardarEmpresa } from '../lib/empresa.ts';
import { ErrorDePermiso } from '../lib/permisos.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;
let B: SesionActiva;
const dir = mkdtempSync(join(tmpdir(), 'arca-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'), '-days', '2', '-subj', '/CN=saasgestion'], { stdio: 'ignore' });
const ENV = {
  ARCA_AMBIENTE: 'produccion', ARCA_CUIT: '20111111112', ARCA_CIFRADO: randomBytes(32).toString('base64'),
  ARCA_CERT: readFileSync(join(dir, 'c.pem'), 'utf8'), ARCA_CLAVE: readFileSync(join(dir, 'k.pem'), 'utf8'),
} as unknown as NodeJS.ProcessEnv;

async function comercio(slug: string): Promise<SesionActiva> {
  const email = `${slug}@ejemplo.test`;
  const tenantId = await crearComercio({ slug, nombre: slug, email, nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: slug, nombre: 'Admin', email, rol: 'administrador', permisos: [] };
}
before(async () => {
  A = await comercio(`arca-a-${sufijo}`);
  B = await comercio(`arca-b-${sufijo}`);
});
after(async () => {
  await cerrarPool();
});

/** ARCA simulado: cuenta los pedidos de acceso y responde según el CUIT consultado. */
function arcaSimulado(opciones: { delegados: string[]; puntos: number[] }) {
  const llamadas = { wsaa: 0, wsfe: [] as string[] };
  const envolver = (c: string) => new Response(`<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${c}</soap:Body></soap:Envelope>`);
  const f: typeof fetch = async (url, init) => {
    const cuerpo = String(init?.body);
    if (String(url).includes('LoginCms')) {
      llamadas.wsaa++;
      const ta = `<loginTicketResponse><header><expirationTime>${new Date(Date.now() + 12 * 3600_000).toISOString()}</expirationTime></header><credentials><token>TOK${llamadas.wsaa}</token><sign>SIG</sign></credentials></loginTicketResponse>`;
      return envolver(`<loginCmsReturn>${ta.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</loginCmsReturn>`);
    }
    const cuit = /<ar:Cuit>(\d+)<\/ar:Cuit>/.exec(cuerpo)![1]!;
    const metodo = /<ar:(FE\w+)>/.exec(cuerpo)![1]!;
    llamadas.wsfe.push(`${metodo}:${cuit}:${/<ar:Token>(\w+)</.exec(cuerpo)![1]}`);
    if (!opciones.delegados.includes(cuit)) return envolver(`<Errors><Err><Code>600</Code><Msg>ValidacionDeToken: No aparecio CUIT en lista de relaciones: ${ENV.ARCA_CUIT}</Msg></Err></Errors>`);
    if (metodo === 'FEParamGetPtosVenta') return envolver(`<ResultGet>${opciones.puntos.map((n) => `<PtoVenta><Nro>${n}</Nro><EmisionTipo>CAE</EmisionTipo><Bloqueado>N</Bloqueado><FchBaja>NULL</FchBaja></PtoVenta>`).join('')}</ResultGet>`);
    const tipo = /<ar:CbteTipo>(\d+)</.exec(cuerpo)![1];
    return envolver(`<CbteNro>${Number(tipo) * 10}</CbteNro>`);
  };
  return { f, llamadas };
}

test('datos: CUIT con dígito verificador y punto de venta entre 1 y 99998', async () => {
  await assert.rejects(guardarArca(A, { cuit: '20-11111111-3', puntoVenta: 2 }), (e: Error) => e instanceof ErrorDeUsuario && /no es válido/.test(e.message));
  await assert.rejects(guardarArca(A, { cuit: '2011', puntoVenta: 2 }), /11 números/);
  await assert.rejects(guardarArca(A, { cuit: '20111111112', puntoVenta: 0 }), /1 a 99998/);
  await assert.rejects(guardarArca(A, { cuit: '20111111112', puntoVenta: 'abc' }), ErrorDeUsuario);
  const antes = await obtenerArca(A, ENV);
  assert.equal(antes.conexion, null);
  assert.equal(antes.cuitPlataforma, '20111111112');
  assert.equal(antes.disponible, true);
  await guardarArca(A, { cuit: '33-69345023-9', puntoVenta: '7' });
  const d = await obtenerArca(A, ENV);
  assert.equal(d.conexion?.cuit, '33693450239');
  assert.equal(d.conexion?.puntoVenta, 7);
  assert.equal(d.conexion?.estado, 'pendiente');
});

test('permisos y aislamiento: sin el permiso de ajustes no se ve ni se cambia; otro comercio no la ve', async () => {
  const atencion = { ...A, rol: 'atencion', permisos: [] } as SesionActiva;
  await assert.rejects(obtenerArca(atencion, ENV), ErrorDePermiso);
  await assert.rejects(guardarArca(atencion, { cuit: '20111111112', puntoVenta: 1 }), ErrorDePermiso);
  await assert.rejects(verificarArca(atencion, { env: ENV }), ErrorDePermiso);
  assert.equal((await obtenerArca(B, ENV)).conexion, null);
  const filas = await conTenant(B.tenantId, (c) => c.query('SELECT 1 FROM arca_conexion'));
  assert.equal(filas.rowCount, 0);
  await assert.rejects(conTenant(B.tenantId, (c) => c.query('SELECT * FROM arca_tickets')), /permission denied/, 'el ticket de la plataforma no se lee directo');
});

test('verificar: sin delegación queda con problemas y lo explica', async () => {
  const arca = arcaSimulado({ delegados: [], puntos: [] });
  const r = await verificarArca(A, { env: ENV, fetch: arca.f });
  assert.equal(r.ok, false);
  assert.match(r.mensaje, /delegaste/);
  const d = await obtenerArca(A, ENV);
  assert.equal(d.conexion?.estado, 'error');
  assert.equal(d.conexion?.ambiente, 'produccion');
  assert.ok(d.conexion?.verificadoEn);
});

test('verificar: punto de venta que no es de web services avisa cuáles hay', async () => {
  const arca = arcaSimulado({ delegados: ['33693450239'], puntos: [1, 3] });
  const r = await verificarArca(A, { env: ENV, fetch: arca.f });
  assert.equal(r.ok, false);
  assert.match(r.mensaje, /punto de venta 7 no está dado de alta.*1, 3/);
});

test('verificar: conectado guarda la numeración según la condición fiscal y reutiliza el ticket', async () => {
  const arca = arcaSimulado({ delegados: ['33693450239'], puntos: [7] });
  const r = await verificarArca(A, { env: ENV, fetch: arca.f });
  assert.equal(r.ok, true, r.mensaje);
  const d = await obtenerArca(A, ENV);
  assert.equal(d.conexion?.estado, 'conectado');
  assert.deepEqual(d.conexion?.ultimos, { factura_a: 10, factura_b: 60, nota_credito_a: 30, nota_credito_b: 80 });
  assert.ok(arca.llamadas.wsfe.every((l) => l.includes(':33693450239:')), 'consulta a nombre del comercio');
  // Otro comercio (monotributista) verifica: usa el mismo ticket, sin pedir otro acceso.
  await guardarEmpresa(B, { nombre: 'B', razonSocial: '', cuit: '20111111112', condicionIva: 'Monotributo', domicilio: '', localidad: '', telefono: '', email: '', web: '', color: '#1c9764' });
  await guardarArca(B, { cuit: '20111111112', puntoVenta: 7 });
  const arca2 = arcaSimulado({ delegados: ['20111111112'], puntos: [7] });
  assert.equal((await verificarArca(B, { env: ENV, fetch: arca2.f })).ok, true);
  assert.equal(arca2.llamadas.wsaa, 0, 'el ticket guardado se reutiliza');
  assert.deepEqual((await obtenerArca(B, ENV)).conexion?.ultimos, { factura_c: 110, nota_credito_c: 130 });
});

test('cambiar el CUIT o el punto de venta deja la conexión pendiente; guardar lo mismo la conserva', async () => {
  await guardarArca(A, { cuit: '33693450239', puntoVenta: 7 });
  assert.equal((await obtenerArca(A, ENV)).conexion?.estado, 'conectado');
  await guardarArca(A, { cuit: '33693450239', puntoVenta: 8 });
  const d = await obtenerArca(A, ENV);
  assert.equal(d.conexion?.estado, 'pendiente');
  assert.equal(d.conexion?.ultimos, null);
});

test('homologación: se consulta con el CUIT de SaaS Gestión y no se exige el punto de venta real', async () => {
  const homo = { ...ENV, ARCA_AMBIENTE: 'homologacion' } as NodeJS.ProcessEnv;
  const arca = arcaSimulado({ delegados: ['20111111112'], puntos: [] });
  const r = await verificarArca(A, { env: homo, fetch: arca.f });
  assert.equal(r.ok, true, r.mensaje);
  assert.match(r.mensaje, /homologación/);
  assert.ok(arca.llamadas.wsfe.every((l) => l.includes(':20111111112:')));
  assert.equal((await obtenerArca(A, homo)).conexion?.ambiente, 'homologacion');
});

test('sin certificado de la plataforma no se puede verificar, pero sí cargar los datos', async () => {
  const sin = { } as NodeJS.ProcessEnv;
  assert.equal((await obtenerArca(A, sin)).disponible, false);
  await assert.rejects(verificarArca(A, { env: sin }), /todavía no está habilitada/);
});
