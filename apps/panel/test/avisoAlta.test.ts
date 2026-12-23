// Aviso al dueño por cada alta de prueba (D-104): configuración por entorno, mensaje escapado, envío desde la casilla
// del comercio elegido y que un problema nunca frene el alta.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { crearComercio, type SesionActiva } from '../lib/auth.ts';
import { avisarAlta, configAviso, mensajeDeAviso, type DatosAlta } from '../lib/avisoAlta.ts';
import { guardarConexion } from '../lib/correo.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';

process.env.CORREO_CLAVE = randomBytes(32).toString('base64');
process.env.GOOGLE_CLIENT_ID = 'gid';
process.env.GOOGLE_CLIENT_SECRET = 'gsec';
process.env.CORREO_URL_BASE = 'https://app.ejemplo.test';

const sufijo = Date.now().toString(36);
let P: SesionActiva; // comercio de la plataforma, con casilla conectada
let Q: SesionActiva; // sin casilla

const alta: DatosAlta = {
  nombre: 'Kiosco <b>Rosa</b>', slug: 'kiosco-rosa', rubro: 'Kiosco', nombreAdmin: 'Rosa', email: 'rosa@ejemplo.test',
  fecha: new Date('2026-12-23T18:05:00Z'),
};

async function sesionDe(slug: string): Promise<SesionActiva> {
  const tenantId = await crearComercio({ slug, nombre: slug, email: 'admin@ejemplo.test', nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: slug, nombre: 'Admin', email: 'admin@ejemplo.test', rol: 'administrador', permisos: [] };
}

interface Llamada { url: string; cuerpo: string }
function servidorFalso(llamadas: Llamada[], envio = 200): typeof fetch {
  return (async (url: string, init?: RequestInit) => {
    llamadas.push({ url, cuerpo: String(init?.body ?? '') });
    const r = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('oauth2.googleapis.com/token')) return r({ access_token: 'ACCESO' });
    return r({ error: { message: 'falla' } }, envio);
  }) as unknown as typeof fetch;
}
const env = (desde: string, para = 'duenio@ejemplo.test') => ({ AVISO_ALTAS_DESDE: desde, AVISO_ALTAS_PARA: para }) as unknown as NodeJS.ProcessEnv;
const auditados = (S: SesionActiva) =>
  conTenant(S.tenantId, (c) => c.query<{ accion: string }>("SELECT accion FROM auditoria WHERE entidad = 'aviso_alta' ORDER BY creado_en"));

before(async () => {
  P = await sesionDe(`plat-${sufijo}`);
  Q = await sesionDe(`plat-sin-${sufijo}`);
  await guardarConexion(P, 'google', 'plataforma@gmail.com', 'REFRESCO');
});
after(async () => { await cerrarPool(); });

test('sin las dos variables, o con un destino inválido, no hay aviso', async () => {
  assert.equal(configAviso({} as unknown as NodeJS.ProcessEnv), null);
  assert.equal(configAviso(env('x', 'no-es-mail')), null);
  assert.equal(configAviso({ AVISO_ALTAS_PARA: 'a@b.test' } as unknown as NodeJS.ProcessEnv), null);
  assert.deepEqual(configAviso(env(' Plat ', ' Duenio@Ejemplo.test ')), { desde: 'plat', para: 'duenio@ejemplo.test' });
  const llamadas: Llamada[] = [];
  assert.equal(await avisarAlta(alta, servidorFalso(llamadas), {} as unknown as NodeJS.ProcessEnv), 'sin_configurar');
  assert.equal(llamadas.length, 0);
});

test('el mensaje trae los datos del alta, con hora de Argentina y el HTML escapado', () => {
  const m = mensajeDeAviso(alta);
  assert.equal(m.asunto, 'Nuevo comercio en prueba: Kiosco <b>Rosa</b>');
  assert.match(m.texto, /Identificador: kiosco-rosa/);
  assert.match(m.texto, /Correo: rosa@ejemplo\.test/);
  assert.match(m.texto, /23\/12\/2026, 15:05/);
  assert.ok(m.html.includes('Kiosco &lt;b&gt;Rosa&lt;/b&gt;'));
  assert.ok(!m.html.includes('Kiosco <b>'));
});

test('sale desde la casilla del comercio elegido hacia el destino y queda en su auditoría', async () => {
  const llamadas: Llamada[] = [];
  assert.equal(await avisarAlta(alta, servidorFalso(llamadas), env(P.comercio)), 'enviado');
  const envio = llamadas.find((l) => l.url.includes('gmail.googleapis.com'));
  assert.ok(envio);
  const mime = Buffer.from(JSON.parse(envio.cuerpo).raw, 'base64url').toString();
  assert.match(mime, /To: duenio@ejemplo\.test/);
  assert.match(mime, /plataforma@gmail\.com/);
  assert.deepEqual((await auditados(P)).rows.map((r) => r.accion), ['enviar']);
  assert.equal((await auditados(Q)).rowCount, 0);
});

test('si el envío falla, el comercio no existe o no tiene casilla, no lanza', async () => {
  assert.equal(await avisarAlta(alta, servidorFalso([], 500), env(P.comercio)), 'error');
  assert.deepEqual((await auditados(P)).rows.map((r) => r.accion), ['enviar', 'error_envio']);
  assert.equal(await avisarAlta(alta, servidorFalso([]), env(`no-existe-${sufijo}`)), 'error');
  assert.equal(await avisarAlta(alta, servidorFalso([]), env(Q.comercio)), 'error');
});
