import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { datosBase, hoy, setup, type TestEnv } from './helpers';

let t: TestEnv;
let base: Awaited<ReturnType<typeof datosBase>>;
beforeAll(async () => {
  t = await setup();
  base = await datosBase(t);
});
afterAll(() => t.close());

describe('permisos validados en el backend', () => {
  it('sólo el administrador gestiona usuarios', async () => {
    expect((await t.api('administrador').get('/api/usuarios')).status).toBe(200);
    for (const rol of ['encargado', 'trabajador', 'consulta'] as const) {
      expect((await t.api(rol).get('/api/usuarios')).status).toBe(403);
      const r = await t.api(rol).post('/api/usuarios', { nombre: 'x', email: `x-${rol}@t.local`, password: 'Abcdefgh123', rol: 'administrador' });
      expect(r.status).toBe(403);
    }
  });

  it('el rol consulta puede ver pero no modificar', async () => {
    const c = t.api('consulta');
    expect((await c.get('/api/productores')).status).toBe(200);
    expect((await c.get('/api/dashboard')).status).toBe(200);
    expect((await c.post('/api/productores', { nombre: 'No' })).status).toBe(403);
    const cos = await c.post('/api/cosechas', { productorId: base.productorId, cultivoId: base.cultivoId, fecha: hoy(), cantidad: 10, unidad: 'kg' });
    expect(cos.status).toBe(403);
  });

  it('el trabajador registra cosechas pero no puede generar lotes', async () => {
    const w = t.api('trabajador');
    const ok = await w.post('/api/cosechas', { productorId: base.productorId, cultivoId: base.cultivoId, fecha: hoy(), cantidad: 10, unidad: 'kg' });
    expect(ok.status).toBe(201);
    const conLotes = await w.post('/api/cosechas', {
      productorId: base.productorId, cultivoId: base.cultivoId, fecha: hoy(), cantidad: 10, unidad: 'kg',
      lotes: [{ bodegaId: base.bodegaId, cantidad: 5 }],
    });
    expect(conLotes.status).toBe(403);
    expect((await w.post('/api/lotes', { cosechaId: ok.body.id, bodegaId: base.bodegaId, cantidad: 5 })).status).toBe(403);
    expect((await w.post('/api/productores', { nombre: 'No' })).status).toBe(403);
  });

  it('el encargado genera lotes pero no administra productores ni usuarios', async () => {
    const e = t.api('encargado');
    const cos = await e.post('/api/cosechas', { productorId: base.productorId, cultivoId: base.cultivoId, fecha: hoy(), cantidad: 10, unidad: 'kg' });
    expect(cos.status).toBe(201);
    expect((await e.post('/api/lotes', { cosechaId: cos.body.id, bodegaId: base.bodegaId, cantidad: 5 })).status).toBe(201);
    expect((await e.post('/api/productores', { nombre: 'No' })).status).toBe(403);
    expect((await e.get('/api/auditoria')).status).toBe(403);
  });
});
