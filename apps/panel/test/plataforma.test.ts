// Panel de la plataforma, soporte y comunicados (D-105): quién entra, qué ve (solo cantidades), la conversación de una
// consulta de los dos lados, comunicados generales y para un comercio, leídos por usuario y el aviso por mail.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { crearComercio, ErrorDeUsuario, type SesionActiva } from '../lib/auth.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { ErrorDePermiso } from '../lib/permisos.ts';
import {
  cambiarEstadoConsultaPlataforma, comunicadosPlataforma, consultaPlataforma, consultasPlataforma, esAdminPlataforma,
  publicarComunicado, responderConsulta, resumenPlataforma, retirarComunicado, tamanoLegible, totalizar, type ComercioUso,
} from '../lib/plataforma.ts';
import {
  avisarConsulta, cerrarConsulta, crearConsulta, escribirEnConsulta, listarComunicados, listarConsultas, marcarComunicadosLeidos,
  MAX_CONSULTAS_POR_DIA, mensajeDeConsulta, pendientesDelComercio, verConsulta,
} from '../lib/soporte.ts';

const sufijo = Date.now().toString(36);
let P: SesionActiva; // administrador de la plataforma
let A: SesionActiva; // comercio A
let A2: SesionActiva; // otro usuario de A (no administrador)
let B: SesionActiva; // comercio B
let env: NodeJS.ProcessEnv;

async function sesionDe(slug: string): Promise<SesionActiva> {
  const tenantId = await crearComercio({ slug, nombre: `Comercio ${slug}`, email: 'admin@ejemplo.test', nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: `Comercio ${slug}`, nombre: 'Admin', email: 'admin@ejemplo.test', rol: 'administrador', permisos: [] };
}

before(async () => {
  P = await sesionDe(`sg-plat-${sufijo}`);
  A = await sesionDe(`sg-a-${sufijo}`);
  B = await sesionDe(`sg-b-${sufijo}`);
  const u = await conTenant(A.tenantId, (c) =>
    c.query<{ id: string }>("INSERT INTO usuarios (tenant_id, nombre, rol) VALUES (app.tenant_id(), 'Lula', 'atencion') RETURNING id"));
  A2 = { ...A, usuarioId: u.rows[0]!.id, nombre: 'Lula', rol: 'atencion', email: null };
  env = { PLATAFORMA_COMERCIO: `SG-PLAT-${sufijo} ` } as unknown as NodeJS.ProcessEnv;
});
after(async () => { await cerrarPool(); });

test('solo los administradores del comercio de la plataforma entran, y solo si está configurado', async () => {
  assert.equal(await esAdminPlataforma(P, {} as unknown as NodeJS.ProcessEnv), false);
  assert.equal(await esAdminPlataforma(P, env), true);
  assert.equal(await esAdminPlataforma(A, env), false);
  assert.equal(await esAdminPlataforma({ ...P, rol: 'encargada' }, env), false);
  assert.equal(await esAdminPlataforma(null, env), false);
  // Cada operación lo valida en el servidor, no solo la pantalla.
  await assert.rejects(resumenPlataforma(A, env), ErrorDePermiso);
  await assert.rejects(publicarComunicado(A, { tipo: 'novedad', titulo: 'x', cuerpo: 'y' }, env), ErrorDePermiso);
  await assert.rejects(consultasPlataforma({ ...P, rol: 'atencion' }, env), ErrorDePermiso);
});

test('el resumen trae cantidades y tamaño por comercio, sin contenido', async () => {
  await conTenant(A.tenantId, (c) => c.query("INSERT INTO clientes (tenant_id, nombre) VALUES (app.tenant_id(), 'Cliente Secreto')"));
  const r = await resumenPlataforma(P, env);
  const a = r.comercios.find((c) => c.id === A.tenantId)!;
  assert.equal(a.clientes, 1);
  assert.equal(a.usuarios, 2);
  assert.equal(a.altaPublica, false);
  assert.ok(a.registros >= 4 && a.bytes > 0);
  assert.ok(a.ultimaActividad);
  assert.ok(r.bytesBase > 0);
  assert.ok(!JSON.stringify(r).includes('Cliente Secreto'));
});

test('totales: activos, altas y datos', () => {
  const ahora = new Date('2026-12-23T12:00:00Z');
  const c = (dias: number | null, alta: number, bytes: number): ComercioUso => ({
    id: String(Math.random()), slug: 'x', nombre: 'x', rubro: 'g', estado: 'prueba', creadoEn: new Date(ahora.getTime() - alta * 86_400_000), altaPublica: true,
    usuarios: 1, ultimoIngreso: null, ultimaActividad: dias === null ? null : new Date(ahora.getTime() - dias * 86_400_000), diasActivos30: 0,
    productos: 0, clientes: 0, proveedores: 0, ventas: 0, ventas30: 2, compras: 0, consultasAbiertas: 0, registros: 10, bytes,
  });
  assert.deepEqual(totalizar([c(1, 100, 1000), c(10, 5, 500), c(null, 40, 0)], ahora),
    { comercios: 3, activos7: 1, activos30: 2, altas30: 1, ventas30: 6, registros: 30, bytesDatos: 1500 });
  assert.equal(tamanoLegible(512), '512 B');
  assert.equal(tamanoLegible(1536), '1,5 KB');
  assert.equal(tamanoLegible(5 * 1024 * 1024 * 1024), '5 GB');
});

test('una consulta va y vuelve: el comercio escribe, la plataforma responde y cada lado ve lo nuevo', async () => {
  await assert.rejects(crearConsulta(A, { asunto: ' ', mensaje: 'hola' }), ErrorDeUsuario);
  const q = await crearConsulta(A2, { asunto: 'No cierra la caja', mensaje: 'Me da error al cerrar' });
  assert.equal(q.comercio, A.comercio);

  // B no la ve; la plataforma sí, sin leer.
  assert.equal((await listarConsultas(B)).length, 0);
  assert.equal(await verConsulta(B, q.id), null);
  const enPlataforma = (await consultasPlataforma(P, env)).find((x) => x.id === q.id)!;
  assert.equal(enPlataforma.sinLeer, 1);
  assert.equal(enPlataforma.estado, 'abierta');
  assert.equal((await resumenPlataforma(P, env)).comercios.find((c) => c.id === A.tenantId)!.consultasAbiertas, 1);

  // La plataforma la abre (queda leída) y responde.
  const vista = await consultaPlataforma(P, q.id, env);
  assert.equal(vista!.mensajes.length, 1);
  assert.equal((await consultasPlataforma(P, env)).find((x) => x.id === q.id)!.sinLeer, 0);
  await assert.rejects(responderConsulta(P, q.id, '   ', env), ErrorDeUsuario);
  await responderConsulta(P, q.id, 'Probá recargar la página', env);

  // Todo el comercio ve la respuesta nueva; al abrirla deja de ser nueva.
  assert.equal((await pendientesDelComercio(A)).respuestas, 1);
  const [l] = await listarConsultas(A);
  assert.equal(l!.estado, 'respondida');
  assert.equal(l!.sinLeer, 1);
  const v = await verConsulta(A, q.id);
  assert.deepEqual(v!.mensajes.map((m) => m.dePlataforma), [false, true]);
  assert.match(v!.mensajes[1]!.autor, /SaaS Gestión/);
  assert.equal((await pendientesDelComercio(A)).respuestas, 0);

  // Escribir de nuevo la reabre; cerrarla la cierra; la plataforma puede reabrirla.
  await escribirEnConsulta(A, q.id, 'Sigue igual');
  assert.equal((await consultasPlataforma(P, env)).find((x) => x.id === q.id)!.estado, 'abierta');
  await cerrarConsulta(A, q.id);
  assert.equal((await listarConsultas(A))[0]!.estado, 'cerrada');
  await cambiarEstadoConsultaPlataforma(P, q.id, 'abierta', env);
  assert.equal((await listarConsultas(A))[0]!.estado, 'abierta');
  await assert.rejects(escribirEnConsulta(B, q.id, 'intruso'), ErrorDeUsuario);
  await assert.rejects(cerrarConsulta(B, q.id), ErrorDeUsuario);
});

test(`un comercio abre hasta ${MAX_CONSULTAS_POR_DIA} consultas por día`, async () => {
  for (let i = 0; i < MAX_CONSULTAS_POR_DIA; i++) await crearConsulta(B, { asunto: `Consulta ${i}`, mensaje: 'x' });
  await assert.rejects(crearConsulta(B, { asunto: 'Una más', mensaje: 'x' }), /24 horas/);
});

test('comunicados: generales para todos, uno para un comercio, leídos por usuario y retirados', async () => {
  await assert.rejects(publicarComunicado(P, { tipo: 'otro', titulo: 'x', cuerpo: 'y' }, env), ErrorDeUsuario);
  const general = await publicarComunicado(P, { tipo: 'importante', titulo: `Corte programado ${sufijo}`, cuerpo: 'El domingo a la noche.', comercio: '' }, env);
  const soloB = await publicarComunicado(P, { tipo: 'novedad', titulo: `Para B ${sufijo}`, cuerpo: 'Hola B', comercio: B.tenantId }, env);

  const deA = (await listarComunicados(A)).filter((c) => c.titulo.endsWith(sufijo));
  const deB = (await listarComunicados(B)).filter((c) => c.titulo.endsWith(sufijo));
  assert.deepEqual(deA.map((c) => c.id), [general]);
  assert.deepEqual(deB.map((c) => c.id).sort(), [general, soloB].sort());
  assert.equal(deB.find((c) => c.id === soloB)!.soloParaMi, true);

  // Leídos por usuario: A2 lee, A todavía no.
  const antes = await pendientesDelComercio(A);
  assert.ok(antes.comunicados >= 1 && antes.importantes >= 1);
  await marcarComunicadosLeidos(A2);
  assert.equal((await pendientesDelComercio(A2)).comunicados, 0);
  assert.equal((await pendientesDelComercio(A)).comunicados, antes.comunicados);
  const p = (await comunicadosPlataforma(P, env)).find((c) => c.id === general)!;
  assert.equal(p.lectores, 1);
  assert.equal(p.comerciosLectores, 1);
  assert.equal(p.comercio, null);

  // Retirado: deja de verse en los comercios, la plataforma lo sigue viendo.
  await retirarComunicado(P, general, env);
  assert.ok(!(await listarComunicados(A)).some((c) => c.id === general));
  assert.ok((await comunicadosPlataforma(P, env)).find((c) => c.id === general)!.retiradoEn);
});

test('el aviso de una consulta escapa lo que escribió el comercio y sin configuración no sale', async () => {
  const q = { id: 'x', asunto: 'Error <script>', mensaje: 'Hola <b>', comercio: 'Kiosco & Cía', autor: 'Rosa', email: 'rosa@ejemplo.test', fecha: new Date('2026-12-23T18:05:00Z') };
  const m = mensajeDeConsulta(q, true);
  assert.equal(m.asunto, 'Consulta nueva de soporte: Kiosco & Cía · Error <script>');
  assert.match(m.texto, /23\/12\/2026, 15:05/);
  assert.ok(m.html.includes('Error &lt;script&gt;') && m.html.includes('Hola &lt;b&gt;') && !m.html.includes('<script>'));
  assert.match(mensajeDeConsulta(q, false).asunto, /^Mensaje nuevo/);
  let llamadas = 0;
  const f = (async () => { llamadas++; return new Response('{}'); }) as unknown as typeof fetch;
  assert.equal(await avisarConsulta(q, true, f, {} as unknown as NodeJS.ProcessEnv), 'sin_configurar');
  assert.equal(llamadas, 0);
});
