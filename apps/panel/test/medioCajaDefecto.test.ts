// Caja por defecto de cada medio de pago (D-095): la primera caja guardada es la que se propone al cobrar con ese medio.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { crearComercio, type SesionActiva } from '../lib/auth.ts';
import { guardarCaja } from '../lib/cajas.ts';
import { cerrarPool, conTenant } from '../lib/db.ts';
import { guardarMedioDePago, listarMediosDePago } from '../lib/ventas.ts';

const sufijo = Date.now().toString(36);
let A: SesionActiva;

before(async () => {
  const tenantId = await crearComercio({ slug: `mcd-${sufijo}`, nombre: 'mcd', email: 'a@ejemplo.test', nombreAdmin: 'Admin', contrasena: 'clave-larga-123' });
  const u = await conTenant(tenantId, (c) => c.query<{ id: string }>('SELECT id FROM usuarios LIMIT 1'));
  A = { usuarioId: u.rows[0]!.id, tenantId, comercio: 'mcd', nombre: 'Admin', email: 'a@ejemplo.test', rol: 'administrador', permisos: [] };
});
after(async () => {
  await cerrarPool();
});

test('la caja por defecto del medio es la primera y se puede cambiar', async () => {
  const efectivo = await guardarCaja(A, null, { nombre: 'Efectivo', tipo: 'efectivo', impuestoTransaccion: 0 });
  const banco = await guardarCaja(A, null, { nombre: 'Banco', tipo: 'digital', impuestoTransaccion: 0 });
  const id = await guardarMedioDePago(A, null, { nombre: 'Transferencia', comisionPct: 0, ivaComision: 21, cajaIds: [efectivo, banco] });
  assert.deepEqual((await listarMediosDePago(A)).find((m) => m.id === id)?.cajaIds, [efectivo, banco]);
  await guardarMedioDePago(A, id, { nombre: 'Transferencia', comisionPct: 0, ivaComision: 21, cajaIds: [banco, efectivo] });
  assert.deepEqual((await listarMediosDePago(A)).find((m) => m.id === id)?.cajaIds, [banco, efectivo]);
});
