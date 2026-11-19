import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Database } from './client';

/** Localiza database/migrations tanto desde src/ (tsx) como desde dist/ o Docker. */
export function migrationsDir(): string {
  if (process.env.MIGRATIONS_DIR) return path.resolve(process.env.MIGRATIONS_DIR);
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, '../../../../database/migrations'), // apps/api/src/db
    path.resolve(here, '../../../database/migrations'), // apps/api/dist
    path.resolve(process.cwd(), 'database/migrations'),
  ];
  const found = candidates.find((c) => {
    try {
      return readdirSync(c).length > 0;
    } catch {
      return false;
    }
  });
  if (!found) throw new Error('No se encontró el directorio database/migrations');
  return found;
}

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

export async function migrate(db: Database, dir = migrationsDir()): Promise<MigrationResult> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      nombre     varchar(200) PRIMARY KEY,
      checksum   char(64) NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);

  const files = readdirSync(dir)
    .filter((f) => /^\d+_.+\.sql$/.test(f))
    .sort();
  const { rows } = await db.query<{ nombre: string; checksum: string }>(
    'SELECT nombre, checksum FROM schema_migrations',
  );
  const done = new Map(rows.map((r) => [r.nombre, r.checksum.trim()]));
  const result: MigrationResult = { applied: [], skipped: [] };

  for (const file of files) {
    // Se normalizan los saltos de línea para que el checksum no dependa del sistema operativo.
    const sql = readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const previous = done.get(file);
    if (previous) {
      if (previous !== checksum) {
        throw new Error(`La migración ${file} ya aplicada fue modificada. Cree una migración nueva.`);
      }
      result.skipped.push(file);
      continue;
    }
    await db.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.query('INSERT INTO schema_migrations (nombre, checksum) VALUES ($1, $2)', [file, checksum]);
    });
    result.applied.push(file);
  }
  return result;
}
