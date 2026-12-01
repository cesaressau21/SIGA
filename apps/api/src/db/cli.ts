import { mkdirSync } from 'node:fs';
import { passwordSchema } from '@siga/shared';
import { loadEnv } from '../config/env';
import { createDatabase } from './client';
import { migrate } from './migrate';
import { seedDemo, upsertUsuario } from './seed';

/**
 * Uso:
 *   tsx src/db/cli.ts migrate         aplica migraciones pendientes
 *   tsx src/db/cli.ts seed            datos de demostración (sólo desarrollo; usa DEMO_PASSWORD)
 *   tsx src/db/cli.ts create-admin    crea el administrador inicial (ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NOMBRE)
 */
async function main() {
  const cmd = process.argv[2];
  const env = loadEnv();
  if (!env.DATABASE_URL) mkdirSync(env.PGLITE_DATA_DIR, { recursive: true });
  const db = await createDatabase({ databaseUrl: env.DATABASE_URL, pgliteDir: env.PGLITE_DATA_DIR });
  try {
    const m = await migrate(db);
    console.log(`Migraciones aplicadas: ${m.applied.length ? m.applied.join(', ') : 'ninguna pendiente'}`);
    if (cmd === 'seed') {
      const pwd = process.env.DEMO_PASSWORD;
      if (!pwd) throw new Error('Defina DEMO_PASSWORD en apps/api/.env');
      const r = await seedDemo(db, env, pwd);
      console.log(
        r.omitido
          ? `Usuarios demo actualizados; ya existían productores y cosechas. Jornadas demo nuevas: ${r.jornadas}.`
          : `Demo creada: ${JSON.stringify(r)}`,
      );
    } else if (cmd === 'create-admin') {
      const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password, ADMIN_NOMBRE: nombre = 'Administrador' } = process.env;
      if (!email || !password) throw new Error('Defina ADMIN_EMAIL y ADMIN_PASSWORD');
      passwordSchema.parse(password);
      await upsertUsuario({ db, env }, { nombre, email, password, rol: 'administrador' });
      console.log(`Administrador ${email} listo.`);
    } else if (cmd !== 'migrate') {
      throw new Error(`Comando desconocido: ${cmd}`);
    }
  } finally {
    await db.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
