// Aplica packages/db/migraciones en orden, una vez cada una (mismo criterio que scripts/db-migrar.sh).
// Una migración ya aplicada NO se edita: si su contenido cambió, falla.
// En producción NO corre solo: se aplica a mano y con cuidado. Ahí solo comprueba que estén todas, y si falta alguna no deja publicar.
import pg from 'pg';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const vercel = process.env.VERCEL_ENV;
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../packages/db/migraciones');
const archivos = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
const hashDe = (f) => createHash('sha256').update(readFileSync(path.join(dir, f), 'utf8')).digest('hex');

if (vercel === 'production') {
  // En producción NO se aplican solas, pero tampoco se publica un panel que necesita una migración que falta (D-066):
  // si falta alguna, la compilación falla y Vercel deja en línea la versión anterior.
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('ERROR: falta DATABASE_URL en producción: no se puede comprobar que las migraciones estén aplicadas.');
    process.exit(1);
  }
  const cliente = new pg.Client({ connectionString: url });
  await cliente.connect();
  try {
    const hay = await cliente.query("SELECT to_regclass('public._migraciones') IS NOT NULL AS hay");
    const aplicadas = new Map(hay.rows[0].hay ? (await cliente.query('SELECT nombre, sha256 FROM _migraciones')).rows.map((r) => [r.nombre, r.sha256]) : []);
    const faltan = archivos.filter((f) => !aplicadas.has(f));
    const cambiadas = archivos.filter((f) => aplicadas.has(f) && aplicadas.get(f) !== hashDe(f));
    if (faltan.length || cambiadas.length) {
      if (faltan.length) console.error(`ERROR: faltan aplicar en producción: ${faltan.join(', ')}.`);
      if (cambiadas.length) console.error(`ERROR: estas migraciones cambiaron después de aplicarse: ${cambiadas.join(', ')}.`);
      console.error('Aplicalas a mano (scripts/db-migrar.sh con la base de producción) y volvé a desplegar. La versión en línea no cambia.');
      process.exit(1);
    }
    console.log(`Producción: las ${archivos.length} migraciones están aplicadas.`);
  } finally {
    await cliente.end();
  }
  process.exit(0);
}
const nombre = vercel ? 'DATABASE_URL_STAGING' : process.env.DATABASE_URL_LOCAL ? 'DATABASE_URL_LOCAL' : 'DATABASE_URL_STAGING';
const url = process.env[nombre];
if (!url) {
  if (vercel) {
    console.error(`ERROR: falta la variable ${nombre} en este entorno de Vercel.`);
    process.exit(1);
  }
  console.log(`Sin ${nombre}: no se aplican migraciones.`);
  process.exit(0);
}

const cliente = new pg.Client({ connectionString: url });
await cliente.connect();
try {
  await cliente.query(`CREATE TABLE IF NOT EXISTS _migraciones (
    nombre text PRIMARY KEY, sha256 text NOT NULL, aplicada_en timestamptz NOT NULL DEFAULT now())`);
  for (const f of archivos) {
    const sql = readFileSync(path.join(dir, f), 'utf8');
    const hash = createHash('sha256').update(sql).digest('hex');
    const previo = await cliente.query('SELECT sha256 FROM _migraciones WHERE nombre = $1', [f]);
    if (previo.rowCount) {
      if (previo.rows[0].sha256 !== hash) {
        throw new Error(`La migración ${f} ya fue aplicada y su contenido cambió. Crear una migración nueva en vez de editarla.`);
      }
      console.log(`= ${f} (ya aplicada)`);
      continue;
    }
    console.log(`+ ${f}`);
    try {
      await cliente.query(`BEGIN;\n${sql}\nINSERT INTO _migraciones (nombre, sha256) VALUES ('${f}', '${hash}');\nCOMMIT;`);
    } catch (e) {
      await cliente.query('ROLLBACK').catch(() => undefined);
      throw e;
    }
  }
  console.log('Migraciones al día.');
} finally {
  await cliente.end();
}
