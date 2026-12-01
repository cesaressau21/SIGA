import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashToken } from '../src/modules/auth/service';
import { PASSWORD, setup, type TestEnv } from './helpers';

let t: TestEnv;
beforeAll(async () => {
  t = await setup();
});
afterAll(() => t.close());

describe('autenticación', () => {
  it('rechaza credenciales incorrectas con mensaje genérico', async () => {
    const r = await request(t.app).post('/api/auth/login').send({ email: 'consulta@test.local', password: 'mala-clave-1' });
    expect(r.status).toBe(401);
    expect(r.body.error.message).toBe('Correo o contraseña incorrectos');
    const r2 = await request(t.app).post('/api/auth/login').send({ email: 'noexiste@test.local', password: 'x' });
    expect(r2.status).toBe(401);
    expect(r2.body.error.message).toBe(r.body.error.message);
  });

  it('no guarda contraseñas en texto plano', async () => {
    const { rows } = await t.db.query<{ password_hash: string }>("SELECT password_hash FROM usuarios WHERE email = 'administrador@test.local'");
    expect(rows[0]!.password_hash).not.toContain(PASSWORD);
    expect(rows[0]!.password_hash).toMatch(/^\$2[aby]\$/);
  });

  it('inicia sesión, entrega cookie httpOnly y permite consultar /me', async () => {
    const r = await request(t.app).post('/api/auth/login').send({ email: 'ENCARGADO@test.local', password: PASSWORD });
    expect(r.status).toBe(200);
    expect(r.body.usuario.rol).toBe('encargado');
    expect(r.body.refreshToken).toBeUndefined();
    expect(String(r.headers['set-cookie'])).toMatch(/siga_rt=.*HttpOnly/i);
    const me = await request(t.app).get('/api/auth/me').set('Authorization', `Bearer ${r.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.email).toBe('encargado@test.local');
    expect(me.body.password_hash).toBeUndefined();
    expect(me.body.passwordHash).toBeUndefined();
  });

  it('rechaza peticiones sin token o con token alterado', async () => {
    expect((await t.api(null).get('/api/productores')).status).toBe(401);
    const r = await request(t.app).get('/api/productores').set('Authorization', `Bearer ${t.tokens.administrador}x`);
    expect(r.status).toBe(401);
  });

  it('rota el token de refresco y detecta su reutilización', async () => {
    const login = await request(t.app)
      .post('/api/auth/login')
      .set('x-client-type', 'mobile')
      .send({ email: 'trabajador@test.local', password: PASSWORD });
    const rt1 = login.body.refreshToken as string;
    expect(rt1).toBeTruthy();

    const r1 = await request(t.app).post('/api/auth/refresh').set('x-client-type', 'mobile').send({ refreshToken: rt1 });
    expect(r1.status).toBe(200);
    const rt2 = r1.body.refreshToken as string;
    expect(rt2).not.toBe(rt1);

    // Reutilizar el token viejo (fuera de la ventana de gracia) invalida todas las sesiones, incluida la nueva.
    await t.db.query("UPDATE sesiones SET revocada_en = now() - interval '5 minutes' WHERE token_hash = $1", [hashToken(rt1)]);
    const reuse = await request(t.app).post('/api/auth/refresh').set('x-client-type', 'mobile').send({ refreshToken: rt1 });
    expect(reuse.status).toBe(401);
    const r2 = await request(t.app).post('/api/auth/refresh').set('x-client-type', 'mobile').send({ refreshToken: rt2 });
    expect(r2.status).toBe(401);
  });

  it('tolera renovaciones simultáneas desde varias pestañas sin cerrar la sesión', async () => {
    const login = await request(t.app)
      .post('/api/auth/login')
      .set('x-client-type', 'mobile')
      .send({ email: 'consulta@test.local', password: PASSWORD });
    const rt = login.body.refreshToken as string;
    const rs = await Promise.all(
      [1, 2, 3].map(() => request(t.app).post('/api/auth/refresh').set('x-client-type', 'mobile').send({ refreshToken: rt })),
    );
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200]);
    // Las sesiones resultantes siguen siendo válidas.
    for (const r of rs) {
      const again = await request(t.app).post('/api/auth/refresh').set('x-client-type', 'mobile').send({ refreshToken: r.body.refreshToken });
      expect(again.status).toBe(200);
    }
    const { rows } = await t.db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM auditoria a JOIN usuarios u ON u.id = a.usuario_id WHERE u.email = 'consulta@test.local' AND a.accion = 'refresh_reutilizado'",
    );
    expect(rows[0]!.n).toBe(0);
  });

  it('un token de una sesión cerrada no sirve para renovar', async () => {
    const login = await request(t.app)
      .post('/api/auth/login')
      .set('x-client-type', 'mobile')
      .send({ email: 'encargado@test.local', password: PASSWORD });
    const rt = login.body.refreshToken as string;
    await request(t.app).post('/api/auth/logout').send({ refreshToken: rt });
    const r = await request(t.app).post('/api/auth/refresh').set('x-client-type', 'mobile').send({ refreshToken: rt });
    expect(r.status).toBe(401);
  });

  it('bloquea la cuenta tras 5 intentos fallidos', async () => {
    await t.api('administrador').post('/api/usuarios', { nombre: 'Víctima', email: 'bloqueo@test.local', password: PASSWORD, rol: 'consulta' });
    for (let i = 0; i < 5; i++) {
      await request(t.app).post('/api/auth/login').send({ email: 'bloqueo@test.local', password: 'incorrecta-1' });
    }
    const r = await request(t.app).post('/api/auth/login').send({ email: 'bloqueo@test.local', password: PASSWORD });
    expect(r.status).toBe(423);
  });

  it('un usuario desactivado pierde el acceso de inmediato', async () => {
    const admin = t.api('administrador');
    const nuevo = await admin.post('/api/usuarios', { nombre: 'Temporal', email: 'temp@test.local', password: PASSWORD, rol: 'consulta' });
    expect(nuevo.status).toBe(201);
    const login = await request(t.app).post('/api/auth/login').send({ email: 'temp@test.local', password: PASSWORD });
    const token = login.body.accessToken;
    expect((await request(t.app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(200);
    await admin.patch(`/api/usuarios/${nuevo.body.id}`, { activo: false });
    expect((await request(t.app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
  });

  it('exige contraseñas robustas al crear usuarios', async () => {
    const r = await t.api('administrador').post('/api/usuarios', { nombre: 'X', email: 'debil@test.local', password: '123', rol: 'consulta' });
    expect(r.status).toBe(400);
  });
});
