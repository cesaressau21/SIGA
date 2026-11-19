import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hoy, setup, type TestEnv } from './helpers';

let t: TestEnv;
beforeAll(async () => {
  t = await setup();
});
afterAll(() => t.close());

describe('productores', () => {
  it('registra con código único y cultivos, y lo consulta', async () => {
    const admin = t.api('administrador');
    const cultivos = (await admin.get('/api/cultivos')).body as { id: string; nombre: string }[];
    expect(cultivos.map((c) => c.nombre).sort()).toEqual(['Chile', 'Jitomate', 'Mango']);

    const r = await admin.post('/api/productores', {
      nombre: 'Ana', apellidos: 'López', telefono: '322 123 4567', email: 'ANA@Correo.com', curp: '',
      cultivos: [{ cultivoId: cultivos[0]!.id, superficieHa: 3.5 }],
    });
    expect(r.status).toBe(201);
    expect(r.body.codigo).toMatch(/^PRD-\d{5}$/);
    expect(r.body.email).toBe('ana@correo.com');
    expect(r.body.curp).toBeNull();
    expect(r.body.cultivos).toHaveLength(1);
    expect(r.body.cultivos[0].superficieHa).toBe(3.5);

    const r2 = await admin.post('/api/productores', { nombre: 'Luis' });
    expect(r2.body.codigo).not.toBe(r.body.codigo);

    const lista = await admin.get('/api/productores?q=ana');
    expect(lista.body.total).toBe(1);
    expect(lista.body.data[0].id).toBe(r.body.id);
  });

  it('valida datos en el servidor', async () => {
    const admin = t.api('administrador');
    expect((await admin.post('/api/productores', { nombre: '' })).status).toBe(400);
    expect((await admin.post('/api/productores', { nombre: 'X', telefono: 'abc' })).status).toBe(400);
    expect((await admin.post('/api/productores', { nombre: 'X', curp: 'NOVALIDA' })).status).toBe(400);
    expect((await admin.get('/api/productores/no-es-uuid')).status).toBe(400);
  });

  it('edita, desactiva y muestra historial y producción acumulada', async () => {
    const admin = t.api('administrador');
    const p = (await admin.post('/api/productores', { nombre: 'Carlos' })).body;
    const chile = (await admin.get('/api/cultivos')).body.find((c: { nombre: string }) => c.nombre === 'Chile');
    await admin.post('/api/cosechas', { productorId: p.id, cultivoId: chile.id, fecha: hoy(), cantidad: 100.5, unidad: 'kg' });
    await admin.post('/api/cosechas', { productorId: p.id, cultivoId: chile.id, fecha: hoy(), cantidad: 50, unidad: 'kg' });

    const det = await admin.get(`/api/productores/${p.id}`);
    expect(det.body.totalCosechas).toBe(2);
    expect(det.body.produccion).toEqual([{ cultivo: 'Chile', unidad: 'kg', cantidad: 150.5, cosechas: 2 }]);
    // La cosecha asocia automáticamente el cultivo al productor.
    expect(det.body.cultivos.map((c: { nombre: string }) => c.nombre)).toEqual(['Chile']);

    const hist = await admin.get(`/api/productores/${p.id}/cosechas`);
    expect(hist.body.total).toBe(2);

    const ed = await admin.patch(`/api/productores/${p.id}`, { telefono: '3220000000' });
    expect(ed.body.telefono).toBe('3220000000');

    const off = await admin.patch(`/api/productores/${p.id}/estado`, { activo: false });
    expect(off.body.activo).toBe(false);
    const cos = await admin.post('/api/cosechas', { productorId: p.id, cultivoId: chile.id, fecha: hoy(), cantidad: 1, unidad: 'kg' });
    expect(cos.status).toBe(400);

    const { rows } = await t.db.query<{ accion: string }>(
      "SELECT accion FROM auditoria WHERE entidad = 'productores' AND entidad_id = $1 ORDER BY id",
      [p.id],
    );
    expect(rows.map((r) => r.accion)).toEqual(['crear', 'editar', 'desactivar']);
  });
});
