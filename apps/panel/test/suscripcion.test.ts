// Cobro de la suscripción por transferencia (D-107): reglas de vencimiento, atraso y avisos; el comercio informa el
// pago con el comprobante; la plataforma confirma, rechaza o anula; estados que se ponen al día solos; avisos por mail.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { crearComercio, ErrorDeUsuario, type SesionActiva } from '../lib/auth.ts';
import { guardarConexion } from '../lib/correo.ts';
import { cerrarPool, conPlataforma, conTenant } from '../lib/db.ts';
import { ErrorDePermiso } from '../lib/permisos.ts';
import {
  avisarPagoInformado, avisoQueCorresponde, cobroPlataforma, comprobanteDelComercio, comprobantePlataforma, correrCobro,
  cronAutorizado, decidirPago, diasEntre, guardarCobro, guardarSuscripcion, hoyAr, informarPago, mensajeAlComercio,
  miSuscripcion, pagosPlataforma, periodoSugerido, PLAZOS, situacion, sumarDias, sumarMeses, suscripcionesPlataforma,
  tipoDeComprobante, type EstadoSuscripcion,
} from '../lib/suscripcion.ts';
import { TERMINOS_VERSION } from '../lib/terminos.ts';

process.env.CORREO_CLAVE = randomBytes(32).toString('base64');
process.env.GOOGLE_CLIENT_ID = 'gid';
process.env.GOOGLE_CLIENT_SECRET = 'gsec';
process.env.CORREO_URL_BASE = 'https://app.ejemplo.test';

const sufijo = Date.now().toString(36);
let P: SesionActiva; // administrador de la plataforma (y casilla que envía)
let A: SesionActiva; // comercio que paga
let A2: SesionActiva; // usuario de A que no es administrador
let B: SesionActiva; // otro comercio
let env: NodeJS.ProcessEnv;

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const PDF = new Uint8Array([...Buffer.from('%PDF-1.4\n')]);
const hoy = hoyAr();

async function sesionDe(slug: string, email = 'admin@ejemplo.test'): Promise<SesionActiva> {
  const tenantId = await crearComercio({ slug, nombre: `Comercio ${slug}`, email, nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  return { usuarioId: u.rows[0]!.id, tenantId, comercio: `Comercio ${slug}`, nombre: 'Admin', email, rol: 'administrador', permisos: [] };
}

interface Llamada { url: string; cuerpo: string }
function servidorFalso(llamadas: Llamada[]): typeof fetch {
  return (async (url: string, init?: RequestInit) => {
    llamadas.push({ url, cuerpo: String(init?.body ?? '') });
    const r = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.includes('oauth2.googleapis.com/token')) return r({ access_token: 'ACCESO' });
    return r({ id: 'ok' });
  }) as unknown as typeof fetch;
}
const destinatarios = (ll: Llamada[]) => ll.filter((l) => l.url.includes('gmail.googleapis.com'))
  .map((l) => /To: (.+)/.exec(Buffer.from(JSON.parse(l.cuerpo).raw, 'base64url').toString())![1]!.trim());

// La suspensión la hace el dueño desde la ficha del comercio (D-106).
const estadoComo = (id: string, e: string) => conPlataforma((c) => c.query('SELECT app.plataforma_estado_comercio($1, $2, $3)', [id, e, 'Test']));

const pago = (extra: Record<string, unknown> = {}) => ({ plan: 'mensual', importe: '35000', fecha: hoy, nota: '', acepto: 'si', terminos: TERMINOS_VERSION, ...extra });

before(async () => {
  P = await sesionDe(`sg-cobro-${sufijo}`);
  A = await sesionDe(`sg-paga-${sufijo}`, 'dueno-a@ejemplo.test');
  B = await sesionDe(`sg-otro-${sufijo}`);
  const u = await conTenant(A.tenantId, (c) =>
    c.query<{ id: string }>("INSERT INTO usuarios (tenant_id, nombre, rol) VALUES (app.tenant_id(), 'Lula', 'atencion') RETURNING id"));
  A2 = { ...A, usuarioId: u.rows[0]!.id, nombre: 'Lula', rol: 'atencion', email: null };
  env = { PLATAFORMA_COMERCIO: P.comercio.replace('Comercio ', ''), AVISO_ALTAS_DESDE: P.comercio.replace('Comercio ', ''), AVISO_ALTAS_PARA: 'duenio@ejemplo.test' } as unknown as NodeJS.ProcessEnv;
  await guardarConexion(P, 'google', 'plataforma@gmail.com', 'REFRESCO');
  await guardarCobro(P, { mensual: '35000', anual: '350000', meses: '2', alias: 'saas.gestion.mp', cbu: '', titular: 'Titular de prueba', banco: '', cuit: '' }, env);
});
after(async () => { await cerrarPool(); });

// ───────── Reglas puras ─────────

const estado = (x: Partial<EstadoSuscripcion> = {}): EstadoSuscripcion => ({
  sinCargo: false, pruebaHasta: '2027-02-23', pagadoHasta: null, cubiertoHasta: '2027-02-23', plan: null, pendientes: 0, estadoComercio: 'prueba', ...x,
});

test('fechas de calendario: meses como Postgres y días entre fechas', () => {
  assert.equal(sumarMeses('2026-12-24', 2), '2027-02-24');
  assert.equal(sumarMeses('2027-01-31', 1), '2027-02-28');
  assert.equal(sumarMeses('2027-11-15', 12), '2028-11-15');
  assert.equal(sumarDias('2027-02-28', 1), '2027-03-01');
  assert.equal(diasEntre('2027-02-23', '2027-03-10'), 15);
});

test('situación: prueba, al día, atrasado, para suspender y sin cargo', () => {
  assert.deepEqual(situacion(estado(), '2027-02-20'), { tipo: 'prueba', diasRestantes: 3, diasAtraso: 0, suspendeDesde: null });
  assert.equal(situacion(estado(), '2027-02-23').tipo, 'prueba'); // el último día todavía está cubierto
  assert.deepEqual(situacion(estado(), '2027-02-24'), { tipo: 'atrasado', diasRestantes: null, diasAtraso: 1, suspendeDesde: '2027-03-10' });
  assert.equal(situacion(estado(), '2027-03-09').tipo, 'atrasado');
  assert.equal(situacion(estado(), '2027-03-10').tipo, 'para_suspender'); // 15 días de atraso
  assert.equal(situacion(estado({ pagadoHasta: '2027-03-23', cubiertoHasta: '2027-03-23', estadoComercio: 'activo' }), '2027-03-01').tipo, 'al_dia');
  assert.equal(situacion(estado({ sinCargo: true }), '2030-01-01').tipo, 'sin_cargo');
  assert.equal(situacion(estado({ estadoComercio: 'suspendido' }), '2027-04-01').tipo, 'suspendido');
  assert.equal(situacion(estado({ estadoComercio: 'baja' }), '2027-04-01').tipo, 'baja');
  assert.equal(PLAZOS.suspension, 15);
});

test('avisos: 15 días antes del fin de la prueba, 5 antes de vencer, vencido y aviso de suspensión a los 10 días', () => {
  assert.equal(avisoQueCorresponde(estado(), '2027-02-08'), null);
  assert.deepEqual(avisoQueCorresponde(estado(), '2027-02-09'), { tipo: 'fin_prueba', referencia: '2027-02-23' });
  const pagado = estado({ pagadoHasta: '2027-03-23', cubiertoHasta: '2027-03-23', estadoComercio: 'activo' });
  assert.equal(avisoQueCorresponde(pagado, '2027-03-18'), null);
  assert.deepEqual(avisoQueCorresponde(pagado, '2027-03-19'), { tipo: 'por_vencer', referencia: '2027-03-23' });
  assert.deepEqual(avisoQueCorresponde(estado(), '2027-02-24'), { tipo: 'vencido', referencia: '2027-02-23' });
  assert.deepEqual(avisoQueCorresponde(estado(), '2027-03-05'), { tipo: 'aviso_suspension', referencia: '2027-02-23' });
  assert.deepEqual(avisoQueCorresponde(estado(), '2027-03-20'), { tipo: 'aviso_suspension', referencia: '2027-02-23' });
  // Con un pago esperando revisión no se reclama; a los sin cargo y suspendidos tampoco.
  assert.equal(avisoQueCorresponde(estado({ pendientes: 1 }), '2027-03-05'), null);
  assert.equal(avisoQueCorresponde(estado({ sinCargo: true }), '2027-03-05'), null);
  assert.equal(avisoQueCorresponde(estado({ estadoComercio: 'suspendido' }), '2027-03-20'), null);
});

test('período sugerido: sigue al último día cubierto; si estaba suspendido, arranca hoy', () => {
  assert.deepEqual(periodoSugerido(estado(), 'mensual', '2027-02-26'), { desde: '2027-02-24', hasta: '2027-03-23' });
  assert.deepEqual(periodoSugerido(estado(), 'anual', '2027-02-10'), { desde: '2027-02-24', hasta: '2028-02-23' });
  assert.deepEqual(periodoSugerido(estado({ estadoComercio: 'suspendido' }), 'mensual', '2027-04-10'), { desde: '2027-04-10', hasta: '2027-05-09' });
});

test('el comprobante se reconoce por su contenido', () => {
  assert.equal(tipoDeComprobante(PNG), 'image/png');
  assert.equal(tipoDeComprobante(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(tipoDeComprobante(PDF), 'application/pdf');
  assert.equal(tipoDeComprobante(new Uint8Array([...Buffer.from('<html>')])), null);
});

test('los mails al comercio traen los datos para transferir, escapados', () => {
  const m = mensajeAlComercio('aviso_suspension', { comercio: 'Kiosco <b>', cubiertoHasta: '2027-02-23', cobro: { precios: { mensual: '35000.00', anual: '350000.00' }, alias: 'mi.alias', cbu: null, titular: 'T', banco: null, cuit: null } });
  assert.match(m.asunto, /se suspende el 10\/03\/2027/);
  assert.match(m.texto, /será suspendida a partir del 10\/03\/2027/);
  assert.match(m.texto, /Plan mensual: \$ 35\.000,00/);
  assert.match(m.texto, /Alias: mi\.alias/);
  assert.ok(m.html.includes('Kiosco &lt;b&gt;') && !m.html.includes('Kiosco <b>'));
  assert.ok(cronAutorizado('Bearer 0123456789abcdef', { CRON_SECRET: '0123456789abcdef' } as unknown as NodeJS.ProcessEnv));
  assert.ok(!cronAutorizado('Bearer x', { CRON_SECRET: '0123456789abcdef' } as unknown as NodeJS.ProcessEnv));
  assert.ok(!cronAutorizado('Bearer ', {} as unknown as NodeJS.ProcessEnv));
});

// ───────── Con la base ─────────

test('cada comercio nuevo arranca con 2 meses de prueba', async () => {
  const m = await miSuscripcion(A);
  assert.equal(m.estado.sinCargo, false);
  assert.equal(m.estado.pruebaHasta, sumarDias(sumarMeses(hoy, 2), -1));
  assert.equal(m.situacion.tipo, 'prueba');
  assert.equal(m.cobro.precios.mensual, '35000.00');
  assert.equal(m.cobro.alias, 'saas.gestion.mp');
});

test('solo la plataforma ve y cambia el cobro, las suscripciones y los pagos', async () => {
  await assert.rejects(cobroPlataforma(A, env), ErrorDePermiso);
  await assert.rejects(guardarCobro(A, {}, env), ErrorDePermiso);
  await assert.rejects(suscripcionesPlataforma(A, env), ErrorDePermiso);
  await assert.rejects(decidirPago(A, '00000000-0000-4000-8000-000000000000', { decision: 'confirmado', desde: hoy, hasta: hoy }, env), ErrorDePermiso);
  await assert.rejects(guardarSuscripcion(A, A.tenantId, { sinCargo: true, pruebaHasta: hoy }, env), ErrorDePermiso);
  await assert.rejects(guardarCobro(P, { mensual: '-5', anual: '', meses: '2', alias: '', cbu: '', titular: '', banco: '', cuit: '' }, env), ErrorDeUsuario);
  await assert.rejects(guardarCobro(P, { mensual: '1', anual: '', meses: '2', alias: '', cbu: '123', titular: '', banco: '', cuit: '' }, env), /22 números/);
});

test('informar un pago: solo un administrador, con comprobante válido y aceptando el plan', async () => {
  await assert.rejects(informarPago(A2, pago(), { nombre: 'c.png', bytes: PNG }, '1.1.1.1'), ErrorDePermiso);
  await assert.rejects(informarPago(A, pago(), null, '1.1.1.1'), /Adjuntá el comprobante/);
  await assert.rejects(informarPago(A, pago(), { nombre: 'c.html', bytes: new Uint8Array([...Buffer.from('<html>')]) }, '1.1.1.1'), /PNG o JPG/);
  await assert.rejects(informarPago(A, pago({ acepto: '' }), { nombre: 'c.png', bytes: PNG }, '1.1.1.1'), /aceptar el plan/);
  await assert.rejects(informarPago(A, pago({ terminos: '2020-01-01' }), { nombre: 'c.png', bytes: PNG }, '1.1.1.1'), /términos cambiaron/);
  await assert.rejects(informarPago(A, pago({ fecha: sumarDias(hoy, 1) }), { nombre: 'c.png', bytes: PNG }, '1.1.1.1'), /futura/);
  await assert.rejects(informarPago(A, pago({ importe: '0' }), { nombre: 'c.png', bytes: PNG }, '1.1.1.1'), /importe/);

  const p = await informarPago(A, pago(), { nombre: 'transferencia.png', bytes: PNG }, '1.1.1.1');
  const m = await miSuscripcion(A);
  assert.equal(m.pagos.length, 1);
  assert.equal(m.pagos[0]!.precioPlan, '35000.00');
  assert.equal(m.pagos[0]!.decision, null);
  assert.equal(m.estado.pendientes, 1);
  // Quedó la aceptación de los términos y la constancia en la auditoría.
  const ac = await conTenant(A.tenantId, (c) => c.query('SELECT version FROM aceptaciones_terminos'));
  assert.deepEqual(ac.rows.map((r) => r.version), [TERMINOS_VERSION]);
  // El comprobante lo ve el comercio y la plataforma, nunca otro comercio.
  assert.equal((await comprobanteDelComercio(A, p.id))!.tipo, 'image/png');
  assert.equal(await comprobanteDelComercio(B, p.id), null);
  assert.equal(await comprobanteDelComercio(A2, p.id), null);
  assert.deepEqual([...(await comprobantePlataforma(P, p.id, env))!.bytes], [...PNG]);
  // Y es un libro: no se edita ni se borra.
  await assert.rejects(conTenant(A.tenantId, (c) => c.query("UPDATE pagos_suscripcion SET importe = 1")));
  await assert.rejects(conTenant(A.tenantId, (c) => c.query('DELETE FROM pagos_suscripcion')));
  // Aviso al dueño.
  const ll: Llamada[] = [];
  assert.equal(await avisarPagoInformado(p, servidorFalso(ll), env), 'enviado');
  assert.deepEqual(destinatarios(ll), ['duenio@ejemplo.test']);
});

test('«No me llegó» pide motivo y el comercio lo ve; «Me llegó» cubre el período y deja el comercio activo', async () => {
  const [p] = (await pagosPlataforma(P, env)).filter((x) => x.tenantId === A.tenantId);
  assert.ok(p);
  await assert.rejects(decidirPago(P, p.id, { decision: 'rechazado', motivo: '' }, env), /motivo/);
  await decidirPago(P, p.id, { decision: 'rechazado', motivo: 'No figura en el banco' }, env);
  let m = await miSuscripcion(A);
  assert.equal(m.pagos[0]!.decision, 'rechazado');
  assert.equal(m.pagos[0]!.motivo, 'No figura en el banco');
  assert.equal(m.estado.pendientes, 0);

  // Lo vuelve a mandar y esta vez llegó.
  const q = await informarPago(A, pago({ plan: 'anual', importe: '350000' }), { nombre: 'c.pdf', bytes: PDF }, '1.1.1.1');
  m = await miSuscripcion(A);
  const sug = periodoSugerido(m.estado, 'anual', hoy);
  await assert.rejects(decidirPago(P, q.id, { decision: 'confirmado', desde: sug.hasta, hasta: sug.desde }, env), /antes de empezar/);
  const d = await decidirPago(P, q.id, { decision: 'confirmado', ...sug }, env);
  assert.equal(d.tenantId, A.tenantId);
  m = await miSuscripcion(A);
  assert.equal(m.estado.pagadoHasta, sug.hasta);
  assert.equal(m.estado.cubiertoHasta, sug.hasta);
  assert.equal(m.estado.plan, 'anual');
  assert.equal(m.estado.estadoComercio, 'activo');
  assert.equal(m.situacion.tipo, 'al_dia');
  // Confirmado no se vuelve a confirmar ni se rechaza: se anula, con motivo, y vuelve a quedar sin cubrir.
  await assert.rejects(decidirPago(P, q.id, { decision: 'rechazado', motivo: 'x' }, env), /anulá la confirmación/);
  await decidirPago(P, q.id, { decision: 'anulado', motivo: 'Se acreditó otro importe' }, env);
  m = await miSuscripcion(A);
  assert.equal(m.estado.pagadoHasta, null);
  await assert.rejects(decidirPago(P, q.id, { decision: 'anulado', motivo: 'otra vez' }, env), /Solo se puede anular/);
  // El comercio no puede decidir por su cuenta.
  await assert.rejects(conTenant(A.tenantId, (c) => c.query(
    "INSERT INTO pagos_suscripcion_decisiones (tenant_id, pago_id, decision, periodo_desde, periodo_hasta, autor_nombre) VALUES (app.tenant_id(), $1, 'confirmado', now(), now(), 'yo')", [q.id])));
  // Se reconfirma para lo que sigue.
  await decidirPago(P, q.id, { decision: 'confirmado', ...sug }, env);
});

test('al vencer pasa solo a atrasado, se avisa una vez por mail, y al pagar vuelve a activo; nunca suspende solo', async () => {
  // B: la prueba terminó hace 11 días.
  await guardarSuscripcion(P, B.tenantId, { sinCargo: false, pruebaHasta: sumarDias(hoy, -11) }, env);
  const ll: Llamada[] = [];
  const r = await correrCobro(servidorFalso(ll), env);
  const deB = r.avisos.filter((a) => a.tenantId === B.tenantId);
  assert.deepEqual(deB.map((a) => [a.tipo, a.resultado]), [['aviso_suspension', 'enviado']]);
  assert.ok(destinatarios(ll).includes('admin@ejemplo.test'));
  let b = (await suscripcionesPlataforma(P, env)).find((x) => x.tenantId === B.tenantId)!;
  assert.equal(b.estado.estadoComercio, 'atrasado');
  assert.equal(b.situacion.tipo, 'atrasado');
  // La segunda corrida no repite el aviso.
  const r2 = await correrCobro(servidorFalso([]), env);
  assert.equal(r2.avisos.filter((a) => a.tenantId === B.tenantId).length, 0);
  // A los 20 días está para suspender, pero sigue atrasado hasta que el dueño lo suspenda.
  await guardarSuscripcion(P, B.tenantId, { sinCargo: false, pruebaHasta: sumarDias(hoy, -20) }, env);
  await correrCobro(servidorFalso([]), env);
  b = (await suscripcionesPlataforma(P, env)).find((x) => x.tenantId === B.tenantId)!;
  assert.equal(b.situacion.tipo, 'para_suspender');
  assert.equal(b.estado.estadoComercio, 'atrasado');
  // Suspendido por el dueño: paga y se reactiva, con el período desde hoy.
  await estadoComo(B.tenantId, 'suspendido');
  const p = await informarPago(B, pago(), { nombre: 'c.png', bytes: PNG }, '2.2.2.2');
  const sb = await miSuscripcion(B);
  assert.equal(sb.situacion.tipo, 'suspendido');
  const sug = periodoSugerido(sb.estado, 'mensual', hoy);
  assert.equal(sug.desde, hoy);
  await decidirPago(P, p.id, { decision: 'confirmado', ...sug }, env);
  b = (await suscripcionesPlataforma(P, env)).find((x) => x.tenantId === B.tenantId)!;
  assert.equal(b.estado.estadoComercio, 'activo');
  // Marcado sin cargo, nunca queda atrasado.
  await guardarSuscripcion(P, B.tenantId, { sinCargo: true, pruebaHasta: sumarDias(hoy, -400) }, env);
  b = (await suscripcionesPlataforma(P, env)).find((x) => x.tenantId === B.tenantId)!;
  assert.equal(b.situacion.tipo, 'sin_cargo');
  assert.equal(b.estado.estadoComercio, 'activo');
});

test('suspendido: solo el administrador entra, y solo con la sesión para pagar', async () => {
  const C = await sesionDe(`sg-susp-${sufijo}`);
  await conTenant(C.tenantId, async (c) => {
    const { hashear } = await import('../../../packages/seguridad/src/index.ts');
    await c.query("INSERT INTO usuarios (tenant_id, nombre, email, rol, password_hash) VALUES (app.tenant_id(), 'Caja', 'caja@ejemplo.test', 'encargada', $1)", [await hashear('clave-larga-456')]);
  });
  await estadoComo(C.tenantId, 'suspendido');
  const slug = `sg-susp-${sufijo}`;
  const { ingresar, sesionDesdeCookie, sesionSuspendidaDesdeCookie } = await import('../lib/auth.ts');
  assert.deepEqual(await ingresar({ slug, email: 'caja@ejemplo.test', contrasena: 'clave-larga-456', ip: '3.3.3.3' }), { ok: false, motivo: 'suspendido' });
  const r = await ingresar({ slug, email: 'admin@ejemplo.test', contrasena: 'clave-larga-123', ip: '3.3.3.3' });
  assert.ok(r.ok && r.suspendido);
  assert.equal(await sesionDesdeCookie(r.ok ? r.cookie : ''), null);
  assert.equal((await sesionSuspendidaDesdeCookie(r.ok ? r.cookie : ''))!.tenantId, C.tenantId);
  await estadoComo(C.tenantId, 'baja');
  assert.deepEqual(await ingresar({ slug, email: 'admin@ejemplo.test', contrasena: 'clave-larga-123', ip: '3.3.3.3' }), { ok: false, motivo: 'credenciales' });
});
