import { mkdirSync } from 'node:fs';
import { createApp } from './app';
import { loadEnv } from './config/env';
import { createDatabase } from './db/client';
import { migrate } from './db/migrate';

async function main() {
  const env = loadEnv();
  if (!env.DATABASE_URL) {
    mkdirSync(env.PGLITE_DATA_DIR, { recursive: true });
    console.warn(`[db] Sin DATABASE_URL: usando PGlite en ${env.PGLITE_DATA_DIR} (sólo para desarrollo)`);
  }
  const db = await createDatabase({ databaseUrl: env.DATABASE_URL, pgliteDir: env.PGLITE_DATA_DIR });
  const m = await migrate(db);
  if (m.applied.length) console.log(`[db] Migraciones aplicadas: ${m.applied.join(', ')}`);

  const app = createApp({ db, env });
  const server = app.listen(env.PORT, () => {
    console.log(`[api] SIGA escuchando en http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });

  const shutdown = async (signal: string) => {
    console.log(`[api] ${signal} recibido, cerrando…`);
    server.close();
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
