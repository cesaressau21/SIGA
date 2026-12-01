import type { Rol } from '@siga/shared';
import request from 'supertest';
import { createApp } from '../src/app';
import { loadEnv } from '../src/config/env';
import { createPgliteDatabase, type Database } from '../src/db/client';
import { migrate } from '../src/db/migrate';
import { upsertUsuario } from '../src/db/seed';
import type { AppContext } from '../src/lib/context';

export const PASSWORD = 'Prueba12345';

export interface TestEnv {
  ctx: AppContext;
  db: Database;
  app: ReturnType<typeof createApp>;
  tokens: Record<Rol, string>;
  ids: Record<Rol, string>;
  api: (rol: Rol | null) => {
    get: (url: string) => request.Test;
    post: (url: string, body?: object) => request.Test;
    patch: (url: string, body?: object) => request.Test;
    put: (url: string, body?: object) => request.Test;
  };
  close: () => Promise<void>;
}

/** Levanta la API completa sobre un PostgreSQL embebido en memoria con todas las migraciones. */
export async function setup(): Promise<TestEnv> {
  const env = loadEnv({
    NODE_ENV: 'test',
    JWT_SECRET: 'x'.repeat(48),
    BCRYPT_ROUNDS: '4',
  } as NodeJS.ProcessEnv);
  const db = await createPgliteDatabase();
  await migrate(db);
  const ctx: AppContext = { db, env };
  const app = createApp(ctx);

  const roles: Rol[] = ['administrador', 'encargado', 'trabajador', 'consulta'];
  const tokens = {} as Record<Rol, string>;
  const ids = {} as Record<Rol, string>;
  for (const rol of roles) {
    ids[rol] = await upsertUsuario(ctx, { nombre: `Usuario ${rol}`, email: `${rol}@test.local`, password: PASSWORD, rol });
    const res = await request(app).post('/api/auth/login').send({ email: `${rol}@test.local`, password: PASSWORD });
    if (res.status !== 200) throw new Error(`login ${rol}: ${res.status} ${JSON.stringify(res.body)}`);
    tokens[rol] = res.body.accessToken;
  }

  const api = (rol: Rol | null) => {
    const auth = (t: request.Test) => (rol ? t.set('Authorization', `Bearer ${tokens[rol]}`) : t);
    return {
      get: (url: string) => auth(request(app).get(url)),
      post: (url: string, body: object = {}) => auth(request(app).post(url)).send(body),
      patch: (url: string, body: object = {}) => auth(request(app).patch(url)).send(body),
      put: (url: string, body: object = {}) => auth(request(app).put(url)).send(body),
    };
  };

  return { ctx, db, app, tokens, ids, api, close: () => db.close() };
}

export const hoy = () => new Date().toISOString().slice(0, 10);

/** Crea un productor, una bodega y devuelve el id del cultivo indicado. */
export async function datosBase(t: TestEnv, cultivo = 'Chile') {
  const admin = t.api('administrador');
  const p = await admin.post('/api/productores', { nombre: 'Productor', apellidos: 'De Prueba' });
  const b = await admin.post('/api/bodegas', { nombre: `Bodega ${Math.random().toString(36).slice(2, 8)}` });
  const c = (await admin.get('/api/cultivos')).body.find((x: { nombre: string }) => x.nombre === cultivo);
  return { productorId: p.body.id as string, bodegaId: b.body.id as string, cultivoId: c.id as string };
}
