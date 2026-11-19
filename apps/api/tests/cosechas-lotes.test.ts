import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { datosBase, hoy, setup, type TestEnv } from './helpers';

let t: TestEnv;
let base: Awaited<ReturnType<typeof datosBase>>;
beforeAll(async () => {
  t = await setup();
  base = await datosBase(t);
});
afterAll(() => t.close());

const nuevaCosecha = (extra: object = {}) => ({
  productorId: base.productorId,
  cultivoId: base.cultivoId,
  fecha: hoy(),
  cantidad: 100,
  unidad: 'kg',
  ...extra,
});

describe('cosechas', () => {
  it('registra con código único y responsable', async () => {
    const r = await t.api('encargado').post('/api/cosechas', nuevaCosecha({ observaciones: 'Buena calidad' }));
    expect(r.status).toBe(201);
    expect(r.body.codigo).toMatch(/^COS-\d{4}-\d{6}$/);
    expect(r.body.registradoPor.id).toBe(t.ids.encargado);
    expect(r.body.cantidad).toBe(100);
    expect(r.body.fecha).toBe(hoy());
  });

  it('rechaza cantidades no positivas, fechas futuras y unidades inválidas', async () => {
    const a = t.api('administrador');
    expect((await a.post('/api/cosechas', nuevaCosecha({ cantidad: 0 }))).status).toBe(400);
    expect((await a.post('/api/cosechas', nuevaCosecha({ cantidad: -5 }))).status).toBe(400);
    expect((await a.post('/api/cosechas', nuevaCosecha({ fecha: '2999-01-01' }))).status).toBe(400);
    expect((await a.post('/api/cosechas', nuevaCosecha({ unidad: 'litros' }))).status).toBe(400);
  });

  it('es idempotente con clientId (reenvíos desde el móvil sin conexión)', async () => {
    const clientId = randomUUID();
    const a = t.api('trabajador');
    const r1 = await a.post('/api/cosechas', nuevaCosecha({ clientId }));
    const r2 = await a.post('/api/cosechas', nuevaCosecha({ clientId }));
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(200);
    expect(r2.body.id).toBe(r1.body.id);
    const { rows } = await t.db.query<{ n: number }>('SELECT count(*)::int AS n FROM cosechas WHERE client_id = $1', [clientId]);
    expect(rows[0]!.n).toBe(1);
  });

  it('no permite reducir la cantidad por debajo de lo asignado en lotes', async () => {
    const a = t.api('administrador');
    const c = (await a.post('/api/cosechas', nuevaCosecha({ lotes: [{ bodegaId: base.bodegaId, cantidad: 80 }] }))).body;
    expect((await a.patch(`/api/cosechas/${c.id}`, { cantidad: 70 })).status).toBe(409);
    const ok = await a.patch(`/api/cosechas/${c.id}`, { cantidad: 90 });
    expect(ok.status).toBe(200);
    expect(ok.body.cantidad).toBe(90);
  });
});

describe('generación de lotes', () => {
  it('genera uno o varios lotes con código único, entrada de inventario y existencia', async () => {
    const a = t.api('administrador');
    const r = await a.post('/api/cosechas', nuevaCosecha({
      cantidad: 250,
      lotes: [
        { bodegaId: base.bodegaId, cantidad: 150, ubicacion: 'Pasillo 1' },
        { bodegaId: base.bodegaId, cantidad: 100 },
      ],
    }));
    expect(r.status).toBe(201);
    expect(r.body.lotes).toBe(2);
    expect(r.body.cantidadEnLotes).toBe(250);
    const [l1, l2] = r.body.detalleLotes;
    expect(l1.codigo).toMatch(/^LOT-\d{4}-\d{6}$/);
    expect(l1.codigo).not.toBe(l2.codigo);
    for (const l of r.body.detalleLotes) {
      expect(l.estado).toBe('en_almacenamiento');
      expect(l.unidad).toBe('kg');
      expect(l.cantidadDisponible).toBe(l.cantidadInicial);
      expect(l.bodegas[0].id).toBe(base.bodegaId);
    }
    const { rows } = await t.db.query<{ tipo: string; cantidad: number }>(
      'SELECT tipo, cantidad FROM movimientos_inventario WHERE lote_id = ANY($1::uuid[]) ORDER BY cantidad',
      [[l1.id, l2.id]],
    );
    expect(rows).toEqual([{ tipo: 'entrada', cantidad: 100 }, { tipo: 'entrada', cantidad: 150 }]);
  });

  it('no permite asignar a lotes más de lo cosechado', async () => {
    const a = t.api('administrador');
    const c = (await a.post('/api/cosechas', nuevaCosecha({ cantidad: 100 }))).body;
    expect((await a.post('/api/lotes', { cosechaId: c.id, bodegaId: base.bodegaId, cantidad: 60 })).status).toBe(201);
    const exceso = await a.post('/api/lotes', { cosechaId: c.id, bodegaId: base.bodegaId, cantidad: 40.001 });
    expect(exceso.status).toBe(409);
    expect(exceso.body.error.code).toBe('CANTIDAD_EXCEDE_COSECHA');
    expect((await a.post('/api/lotes', { cosechaId: c.id, bodegaId: base.bodegaId, cantidad: 40 })).status).toBe(201);
    const enLotes = (await a.post('/api/cosechas', nuevaCosecha({ cantidad: 10, lotes: [{ bodegaId: base.bodegaId, cantidad: 11 }] })));
    expect(enLotes.status).toBe(409);
  });

  it('serializa lotes concurrentes sobre la misma cosecha sin exceder la cantidad', async () => {
    const a = t.api('administrador');
    const c = (await a.post('/api/cosechas', nuevaCosecha({ cantidad: 100 }))).body;
    const intentos = await Promise.all(
      Array.from({ length: 5 }, () => a.post('/api/lotes', { cosechaId: c.id, bodegaId: base.bodegaId, cantidad: 30 })),
    );
    expect(intentos.filter((r) => r.status === 201)).toHaveLength(3);
    expect(intentos.filter((r) => r.status === 409)).toHaveLength(2);
    const det = await a.get(`/api/cosechas/${c.id}`);
    expect(det.body.cantidadEnLotes).toBe(90);
  });

  it('si falla un lote, no se guarda nada de la operación (transacción)', async () => {
    const a = t.api('administrador');
    const antes = (await a.get('/api/cosechas')).body.total;
    const r = await a.post('/api/cosechas', nuevaCosecha({
      lotes: [{ bodegaId: base.bodegaId, cantidad: 10 }, { bodegaId: '00000000-0000-4000-8000-000000000000', cantidad: 10 }],
    }));
    expect(r.status).toBe(404);
    expect((await a.get('/api/cosechas')).body.total).toBe(antes);
  });

  it('no permite editar ni borrar movimientos de inventario', async () => {
    await expect(t.db.query('UPDATE movimientos_inventario SET cantidad = 1')).rejects.toThrow(/inmutables/);
    await expect(t.db.query('DELETE FROM movimientos_inventario')).rejects.toThrow(/inmutables/);
  });

  it('la base de datos impide existencias negativas', async () => {
    await expect(t.db.query('UPDATE inventario SET cantidad = -1')).rejects.toThrow();
  });
});

describe('trazabilidad y estados', () => {
  it('consulta por código (QR) con línea de tiempo cronológica', async () => {
    const a = t.api('administrador');
    const c = (await a.post('/api/cosechas', nuevaCosecha({ lotes: [{ bodegaId: base.bodegaId, cantidad: 50 }] }))).body;
    const lote = c.detalleLotes[0];
    await a.patch(`/api/lotes/${lote.id}/estado`, { estado: 'en_revision', motivo: 'Inspección programada' });

    const tr = await t.api('consulta').get(`/api/lotes/codigo/${lote.codigo.toLowerCase()}`);
    expect(tr.status).toBe(200);
    expect(tr.body.lote.id).toBe(lote.id);
    expect(tr.body.lote.estado).toBe('en_revision');
    expect(tr.body.eventos.map((e: { tipo: string }) => e.tipo)).toEqual(['cosecha', 'lote', 'movimiento', 'estado']);
    const fechas = tr.body.eventos.map((e: { fecha: string }) => e.fecha);
    expect([...fechas].sort()).toEqual(fechas);

    expect((await a.get('/api/lotes/codigo/LOT-1999-000000')).status).toBe(404);
    expect((await a.get('/api/lotes/codigo/malicioso;DROP')).status).toBe(400);
  });

  it('no permite dar de baja un lote con existencia ni cambiar estados finales', async () => {
    const a = t.api('administrador');
    const c = (await a.post('/api/cosechas', nuevaCosecha({ lotes: [{ bodegaId: base.bodegaId, cantidad: 5 }] }))).body;
    const id = c.detalleLotes[0].id;
    const baja = await a.patch(`/api/lotes/${id}/estado`, { estado: 'dado_de_baja', motivo: 'x' });
    expect(baja.status).toBe(409);
    expect((await a.patch(`/api/lotes/${id}/estado`, { estado: 'distribuido', motivo: 'x' })).status).toBe(400);
  });
});

describe('dashboard', () => {
  it('calcula indicadores reales desde la base de datos', async () => {
    const d = await t.api('consulta').get('/api/dashboard');
    expect(d.status).toBe(200);
    const { rows } = await t.db.query<{ n: number }>('SELECT count(*)::int AS n FROM cosechas');
    expect(d.body.totales.cosechas).toBe(rows[0]!.n);
    expect(d.body.existencias[0].unidad).toBe('kg');
    expect(d.body.produccionPorCultivo[0].cultivo).toBe('Chile');
    expect(d.body.actividadReciente.length).toBeGreaterThan(0);

    const filtrado = await t.api('consulta').get('/api/dashboard?desde=2000-01-01&hasta=2000-12-31');
    expect(filtrado.body.totales.cosechas).toBe(0);
  });
});
