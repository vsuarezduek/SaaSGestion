// Alta pública con prueba gratuita (D-060), contra una base real (DATABASE_URL_LOCAL o DATABASE_URL_STAGING).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { comercioPorSlug, ErrorDeUsuario, ingresar } from '../lib/auth.ts';
import { crearComercioDePrueba, MAX_ALTAS_POR_IP, pruebaGratuitaAbierta } from '../lib/altaPrueba.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';

const sufijo = Date.now().toString(36);
const ipNueva = (): string => `10.${randomBytes(3).join('.')}`;
const datos = (nombre: string, ip: string) => ({
  nombre,
  rubro: 'Kiosco',
  nombreAdmin: 'Rosa Prueba',
  email: 'rosa@ejemplo.test',
  contrasena: 'una-clave-larga',
  acepta: true,
  ip,
});

after(async () => {
  await cerrarPool();
});

test('crea el comercio en prueba con el identificador sacado del nombre, y el administrador puede ingresar', async () => {
  const ip = ipNueva();
  const a = await crearComercioDePrueba(datos(`Kiosco Doña Rosa ${sufijo}`, ip));
  assert.equal(a.slug, `kiosco-dona-rosa-${sufijo}`);
  const c = await comercioPorSlug(a.slug);
  assert.equal(c?.id, a.id);
  assert.equal(c?.estado, 'prueba');
  const r = await ingresar({ slug: a.slug, email: 'ROSA@ejemplo.test', contrasena: 'una-clave-larga', ip });
  assert.equal(r.ok, true);
  const t = await conTenant(a.id, (cl) => cl.query<{ rubro: string; rol: string }>(
    'SELECT t.rubro, u.rol FROM tenants t JOIN usuarios u ON u.tenant_id = t.id',
  ));
  assert.deepEqual(t.rows, [{ rubro: 'Kiosco', rol: 'administrador' }]);
});

test('si el identificador ya existe, usa el siguiente con sufijo', async () => {
  const nombre = `Repetido ${sufijo}`;
  const a = await crearComercioDePrueba(datos(nombre, ipNueva()));
  const b = await crearComercioDePrueba(datos(nombre, ipNueva()));
  assert.equal(a.slug, `repetido-${sufijo}`);
  assert.equal(b.slug, `repetido-${sufijo}-2`);
  assert.notEqual(a.id, b.id);
});

test('limita las altas por IP en 24 horas', async () => {
  const ip = ipNueva();
  for (let i = 0; i < MAX_ALTAS_POR_IP; i++) await crearComercioDePrueba(datos(`Limite ${i} ${sufijo}`, ip));
  await assert.rejects(crearComercioDePrueba(datos(`Limite extra ${sufijo}`, ip)), ErrorDeUsuario);
  assert.equal(await comercioPorSlug(`limite-extra-${sufijo}`), null);
  // Otra IP sigue pudiendo.
  await crearComercioDePrueba(datos(`Limite otra ${sufijo}`, ipNueva()));
});

test('valida los datos: aceptar las condiciones, contraseña y correo', async () => {
  await assert.rejects(crearComercioDePrueba({ ...datos(`Sin aceptar ${sufijo}`, ipNueva()), acepta: false }), ErrorDeUsuario);
  await assert.rejects(crearComercioDePrueba({ ...datos(`Corta ${sufijo}`, ipNueva()), contrasena: 'corta' }), ErrorDeUsuario);
  await assert.rejects(crearComercioDePrueba({ ...datos(`Mail ${sufijo}`, ipNueva()), email: 'no-es-mail' }), ErrorDeUsuario);
  await assert.rejects(crearComercioDePrueba({ ...datos('   ', ipNueva()) }), ErrorDeUsuario);
  assert.equal(await comercioPorSlug(`sin-aceptar-${sufijo}`), null);
});

test('un rubro que no está en la lista queda como «general»', async () => {
  const a = await crearComercioDePrueba({ ...datos(`Rubro raro ${sufijo}`, ipNueva()), rubro: '<script>' });
  const r = await conTenant(a.id, (c) => c.query<{ rubro: string }>('SELECT rubro FROM tenants'));
  assert.equal(r.rows[0]?.rubro, 'general');
});

test('el registro del alta es del comercio nuevo: otro comercio no lo ve', async () => {
  const a = await crearComercioDePrueba(datos(`Aislado A ${sufijo}`, ipNueva()));
  const b = await crearComercioDePrueba(datos(`Aislado B ${sufijo}`, ipNueva()));
  const desdeB = await conTenant(b.id, (c) => c.query<{ tenant_id: string }>('SELECT tenant_id FROM altas_prueba'));
  assert.deepEqual(desdeB.rows.map((f) => f.tenant_id), [b.id]);
  assert.ok(!desdeB.rows.some((f) => f.tenant_id === a.id));
});

test('en producción solo se abre con PRUEBA_GRATUITA=activa', () => {
  const antes = { v: process.env.VERCEL_ENV, p: process.env.PRUEBA_GRATUITA };
  try {
    process.env.VERCEL_ENV = 'preview';
    delete process.env.PRUEBA_GRATUITA;
    assert.equal(pruebaGratuitaAbierta(), true);
    process.env.VERCEL_ENV = 'production';
    assert.equal(pruebaGratuitaAbierta(), false);
    process.env.PRUEBA_GRATUITA = 'activa';
    assert.equal(pruebaGratuitaAbierta(), true);
  } finally {
    if (antes.v === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = antes.v;
    if (antes.p === undefined) delete process.env.PRUEBA_GRATUITA; else process.env.PRUEBA_GRATUITA = antes.p;
  }
});
