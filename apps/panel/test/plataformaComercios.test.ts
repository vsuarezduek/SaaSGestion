// Correcciones del panel de la plataforma (D-106): suspender y dar de baja (reversible) con corte de sesiones, ficha de
// cada comercio sin contenido, orden de la tabla, comunicado de actualización armado por versión y vista única.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { crearComercio, ErrorDeUsuario, ingresar, sesionDesdeCookie, sesionSuspendidaDesdeCookie, type SesionActiva } from '../lib/auth.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { ErrorDePermiso } from '../lib/permisos.ts';
import {
  cambiarEstadoComercio, comunicadosPlataforma, fichaComercio, publicarComunicado, resumenPlataforma, retirarComunicado,
  ultimaVersionAvisada, type ComercioUso,
} from '../lib/plataforma.ts';
import { rutaPermitidaAPlataforma } from '../lib/rutasPlataforma.ts';
import { compararVersiones, textoDeActualizacion, versionesSinAvisar, VERSIONES, type Version } from '../lib/versiones.ts';
import { ordenarComercios } from '../app/plataforma/columnas.ts';

const sufijo = Date.now().toString(36);
let P: SesionActiva;
let A: SesionActiva;
let env: NodeJS.ProcessEnv;
const CLAVE = 'clave-larga-123';

async function sesionDe(slug: string): Promise<SesionActiva> {
  const tenantId = await crearComercio({ slug, nombre: `Comercio ${slug}`, email: 'admin@ejemplo.test', nombreAdmin: 'Admin', contrasena: CLAVE });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: `Comercio ${slug}`, nombre: 'Admin', email: 'admin@ejemplo.test', rol: 'administrador', permisos: [] };
}

before(async () => {
  P = await sesionDe(`sg2-plat-${sufijo}`);
  A = await sesionDe(`sg2-a-${sufijo}`);
  env = { PLATAFORMA_COMERCIO: `sg2-plat-${sufijo}` } as unknown as NodeJS.ProcessEnv;
});
after(async () => { await cerrarPool(); });

const entrar = (slug: string) => ingresar({ slug, email: 'admin@ejemplo.test', contrasena: CLAVE, ip: '10.0.0.9' });

test('suspender corta el acceso y las sesiones abiertas; reactivar lo devuelve', async () => {
  const r = await entrar(`sg2-a-${sufijo}`);
  assert.ok(r.ok);
  const cookie = r.ok ? r.cookie : '';
  assert.ok(await sesionDesdeCookie(cookie));

  await assert.rejects(cambiarEstadoComercio(A, P.tenantId, 'suspendido', env), ErrorDePermiso);
  await assert.rejects(cambiarEstadoComercio(P, P.tenantId, 'suspendido', env), /plataforma/);
  await assert.rejects(cambiarEstadoComercio(P, A.tenantId, 'borrado', env), ErrorDeUsuario);

  await cambiarEstadoComercio(P, A.tenantId, 'suspendido', env);
  assert.equal(await sesionDesdeCookie(cookie), null);
  // Suspendido (D-107): el administrador entra, pero solo con la sesión de «Mi suscripción», para pagar.
  const susp = await entrar(`sg2-a-${sufijo}`);
  assert.ok(susp.ok && susp.suspendido);
  assert.equal(await sesionDesdeCookie(susp.ok ? susp.cookie : ''), null);
  assert.ok(await sesionSuspendidaDesdeCookie(susp.ok ? susp.cookie : ''));

  await cambiarEstadoComercio(P, A.tenantId, 'activo', env);
  assert.equal(await sesionSuspendidaDesdeCookie(susp.ok ? susp.cookie : ''), null);
  assert.ok((await entrar(`sg2-a-${sufijo}`)).ok);
});

test('la baja es reversible: sin acceso, los datos quedan y se puede reactivar', async () => {
  await conTenant(A.tenantId, (c) => c.query("INSERT INTO clientes (tenant_id, nombre) VALUES (app.tenant_id(), 'Cliente Guardado')"));
  await cambiarEstadoComercio(P, A.tenantId, 'baja', env);
  assert.equal((await resumenPlataforma(P, env)).comercios.find((c) => c.id === A.tenantId)!.estado, 'baja');
  assert.deepEqual(await entrar(`sg2-a-${sufijo}`), { ok: false, motivo: 'credenciales' });
  const n = await conTenant(A.tenantId, (c) => c.query("SELECT count(*)::int AS n FROM clientes WHERE nombre = 'Cliente Guardado'"));
  assert.equal(n.rows[0].n, 1);
  await cambiarEstadoComercio(P, A.tenantId, 'prueba', env);
  assert.ok((await entrar(`sg2-a-${sufijo}`)).ok);
  const aud = await conTenant(A.tenantId, (c) => c.query("SELECT count(*)::int AS n FROM auditoria WHERE accion = 'cambiar_estado'"));
  assert.equal(aud.rows[0].n, 4);
});

test('la ficha muestra usuarios, uso, meses y datos, sin nombres de clientes', async () => {
  await assert.rejects(fichaComercio(A, A.tenantId, env), ErrorDePermiso);
  assert.equal(await fichaComercio(P, 'no-es-uuid', env), null);
  const f = await fichaComercio(P, A.tenantId, env);
  assert.ok(f);
  assert.equal(f.usuarios.length, 1);
  assert.equal(f.usuarios[0]!.rol, 'administrador');
  assert.ok(f.usuarios[0]!.ultimoIngreso);
  assert.equal(f.mensual.length, 12);
  assert.ok(f.actividad.some((a) => a.entidad === 'sesion'));
  assert.ok(f.tablas.some((t) => t.tabla === 'clientes' && t.registros === 1));
  assert.ok(f.ultimas.length > 0);
  assert.equal(f.configuracion.correo, null);
  assert.ok(!JSON.stringify(f).includes('Cliente Guardado'));
});

test('la tabla se ordena por cualquier columna, y al revés', () => {
  const c = (nombre: string, ventas: number, bytes: number): ComercioUso => ({
    id: nombre, slug: nombre, nombre, rubro: 'g', estado: 'prueba', creadoEn: new Date(), altaPublica: true, usuarios: 1, ultimoIngreso: null,
    ultimaActividad: null, diasActivos30: 0, productos: 0, clientes: 0, proveedores: 0, ventas, ventas30: ventas, compras: 0, consultasAbiertas: 0, registros: 0, bytes,
  });
  const l = [c('Beta', 5, 10), c('álamo', 1, 30), c('Cero', 9, 20)];
  assert.deepEqual(ordenarComercios(l, 'comercio', false).map((x) => x.nombre), ['álamo', 'Beta', 'Cero']);
  assert.deepEqual(ordenarComercios(l, 'comercio', true).map((x) => x.nombre), ['Cero', 'Beta', 'álamo']);
  assert.deepEqual(ordenarComercios(l, 'ventas', false).map((x) => x.nombre), ['Cero', 'Beta', 'álamo']);
  assert.deepEqual(ordenarComercios(l, 'datos', true).map((x) => x.nombre), ['Beta', 'Cero', 'álamo']);
  assert.equal(ordenarComercios(l, 'inventada', false).length, 3);
});

test('el comunicado de actualización se arma con las versiones que faltan avisar', async () => {
  assert.ok(compararVersiones('2.10', '2.9') > 0);
  assert.equal(compararVersiones('2.1', '2.1.0'), 0);
  const lista: Version[] = [
    { version: '2.2', fecha: '24/12', cambios: ['Tres'] },
    { version: '2.1', fecha: '23/12', cambios: ['Dos'] },
    { version: '2.0', fecha: '22/12', cambios: ['Uno'] },
  ];
  assert.deepEqual(versionesSinAvisar('2.0', lista, '2.2').map((v) => v.version), ['2.2', '2.1']);
  assert.deepEqual(versionesSinAvisar(null, lista, '2.1').map((v) => v.version), ['2.1', '2.0']); // no anuncia una versión no publicada
  const t = textoDeActualizacion([lista[2]!, lista[0]!])!;
  assert.equal(t.version, '2.2');
  assert.equal(t.titulo, 'Novedades hasta la versión 2.2');
  assert.ok(t.cuerpo.indexOf('Versión 2.2') < t.cuerpo.indexOf('Versión 2.0'));
  assert.match(t.cuerpo, /• Tres/);
  assert.equal(textoDeActualizacion([lista[1]!])!.titulo, 'Novedades de la versión 2.1');
  assert.equal(textoDeActualizacion([]), null);
  assert.ok(VERSIONES.every((v) => v.cambios.length > 0));

  // La versión queda guardada en el comunicado y define la última avisada (generales y no retirados).
  const id = await publicarComunicado(P, { tipo: 'actualizacion', titulo: `v ${sufijo}`, cuerpo: 'x', comercio: '', version: '9.1' }, env);
  await publicarComunicado(P, { tipo: 'novedad', titulo: `n ${sufijo}`, cuerpo: 'x', comercio: '', version: '9.9' }, env); // no es actualización: no guarda versión
  await assert.rejects(publicarComunicado(P, { tipo: 'actualizacion', titulo: 'x', cuerpo: 'y', version: 'dos' }, env), ErrorDeUsuario);
  let todos = await comunicadosPlataforma(P, env);
  assert.equal(todos.find((c) => c.id === id)!.version, '9.1');
  assert.equal(ultimaVersionAvisada(todos), '9.1');
  await retirarComunicado(P, id, env);
  todos = await comunicadosPlataforma(P, env);
  assert.notEqual(ultimaVersionAvisada(todos), '9.1');
});

test('la plataforma usa solo su panel, el correo de avisos y su cuenta', () => {
  assert.equal(rutaPermitidaAPlataforma('/ajustes/correo'), true);
  assert.equal(rutaPermitidaAPlataforma('/cuenta'), true);
  assert.equal(rutaPermitidaAPlataforma('/panel'), false);
  assert.equal(rutaPermitidaAPlataforma('/ventas'), false);
  assert.equal(rutaPermitidaAPlataforma('/ajustes'), false);
  assert.equal(rutaPermitidaAPlataforma('/cuentas-raras'), false);
});
