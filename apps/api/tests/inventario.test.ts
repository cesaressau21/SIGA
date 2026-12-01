import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { datosBase, hoy, setup, type TestEnv } from './helpers';

let t: TestEnv;
let base: Awaited<ReturnType<typeof datosBase>>;
let bodega2: string;

beforeAll(async () => {
  t = await setup();
  base = await datosBase(t);
  bodega2 = (await t.api('administrador').post('/api/bodegas', { nombre: 'Bodega Dos' })).body.id;
});
afterAll(() => t.close());

/** Crea una cosecha con un lote de `cantidad` kg en la bodega base y devuelve el lote. */
async function nuevoLote(cantidad = 100) {
  const r = await t.api('administrador').post('/api/cosechas', {
    productorId: base.productorId,
    cultivoId: base.cultivoId,
    fecha: hoy(),
    cantidad,
    unidad: 'kg',
    lotes: [{ bodegaId: base.bodegaId, cantidad }],
  });
  return r.body.detalleLotes[0] as { id: string; codigo: string };
}

const existencia = async (loteId: string) =>
  (await t.api('administrador').get(`/api/lotes/${loteId}`)).body as {
    cantidadDisponible: number;
    estado: string;
    bodegas: { id: string; cantidad: number }[];
  };

describe('salidas', () => {
  it('descuenta inventario, registra destino y actualiza el estado de distribución', async () => {
    const lote = await nuevoLote(100);
    const e = t.api('encargado');
    const s1 = await e.post('/api/inventario/salidas', { loteId: lote.id, bodegaId: base.bodegaId, cantidad: 30, destino: 'Mercado de abastos' });
    expect(s1.status).toBe(201);
    expect(s1.body.tipo).toBe('salida');
    expect(s1.body.destino).toBe('Mercado de abastos');
    let l = await existencia(lote.id);
    expect(l.cantidadDisponible).toBe(70);
    expect(l.estado).toBe('parcialmente_distribuido');

    await e.post('/api/inventario/salidas', { loteId: lote.id, bodegaId: base.bodegaId, cantidad: 70, destino: 'Cliente A' });
    l = await existencia(lote.id);
    expect(l.cantidadDisponible).toBe(0);
    expect(l.estado).toBe('distribuido');

    // Un lote distribuido ya no admite salidas.
    const otra = await e.post('/api/inventario/salidas', { loteId: lote.id, bodegaId: base.bodegaId, cantidad: 1, destino: 'X' });
    expect(otra.status).toBe(409);
  });

  it('rechaza salidas mayores a la existencia sin modificar nada', async () => {
    const lote = await nuevoLote(10);
    const r = await t.api('encargado').post('/api/inventario/salidas', { loteId: lote.id, bodegaId: base.bodegaId, cantidad: 10.5, destino: 'X' });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('EXISTENCIA_INSUFICIENTE');
    expect((await existencia(lote.id)).cantidadDisponible).toBe(10);
    const movs = await t.api('administrador').get(`/api/inventario/movimientos?loteId=${lote.id}`);
    expect(movs.body.total).toBe(1); // sólo la entrada inicial
  });

  it('salidas concurrentes nunca dejan existencias negativas', async () => {
    const lote = await nuevoLote(100);
    const e = t.api('encargado');
    const rs = await Promise.all(
      Array.from({ length: 6 }, (_, i) => e.post('/api/inventario/salidas', { loteId: lote.id, bodegaId: base.bodegaId, cantidad: 30, destino: `Cliente ${i}` })),
    );
    expect(rs.filter((r) => r.status === 201)).toHaveLength(3);
    expect(rs.filter((r) => r.status === 409)).toHaveLength(3);
    expect((await existencia(lote.id)).cantidadDisponible).toBe(10);
  });

  it('es idempotente con clientId', async () => {
    const lote = await nuevoLote(50);
    const clientId = randomUUID();
    const body = { clientId, loteId: lote.id, bodegaId: base.bodegaId, cantidad: 5, destino: 'Cliente' };
    const a = await t.api('encargado').post('/api/inventario/salidas', body);
    const b = await t.api('encargado').post('/api/inventario/salidas', body);
    expect(a.status).toBe(201);
    expect(b.status).toBe(200);
    expect(b.body.id).toBe(a.body.id);
    expect((await existencia(lote.id)).cantidadDisponible).toBe(45);
  });

  it('no permite salidas de lotes retenidos o en revisión', async () => {
    const lote = await nuevoLote(20);
    await t.api('administrador').patch(`/api/lotes/${lote.id}/estado`, { estado: 'retenido', motivo: 'Sospecha de plaga' });
    const r = await t.api('encargado').post('/api/inventario/salidas', { loteId: lote.id, bodegaId: base.bodegaId, cantidad: 1, destino: 'X' });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('LOTE_NO_DISPONIBLE');
  });
});

describe('transferencias y ajustes', () => {
  it('mueve existencia entre bodegas conservando el total', async () => {
    const lote = await nuevoLote(80);
    const r = await t.api('encargado').post('/api/inventario/transferencias', {
      loteId: lote.id, bodegaOrigenId: base.bodegaId, bodegaDestinoId: bodega2, cantidad: 30,
    });
    expect(r.status).toBe(201);
    const l = await existencia(lote.id);
    expect(l.cantidadDisponible).toBe(80);
    expect(Object.fromEntries(l.bodegas.map((b) => [b.id, b.cantidad]))).toEqual({ [base.bodegaId]: 50, [bodega2]: 30 });

    const mismo = await t.api('encargado').post('/api/inventario/transferencias', {
      loteId: lote.id, bodegaOrigenId: base.bodegaId, bodegaDestinoId: base.bodegaId, cantidad: 1,
    });
    expect(mismo.status).toBe(400);
    const exceso = await t.api('encargado').post('/api/inventario/transferencias', {
      loteId: lote.id, bodegaOrigenId: bodega2, bodegaDestinoId: base.bodegaId, cantidad: 31,
    });
    expect(exceso.status).toBe(409);
  });

  it('sólo el administrador ajusta existencias y siempre con motivo', async () => {
    const lote = await nuevoLote(40);
    const body = { loteId: lote.id, bodegaId: base.bodegaId, sentido: 'disminucion', cantidad: 2, motivo: 'Conteo físico' };
    expect((await t.api('encargado').post('/api/inventario/ajustes', body)).status).toBe(403);
    expect((await t.api('administrador').post('/api/inventario/ajustes', { ...body, motivo: '' })).status).toBe(400);
    expect((await t.api('administrador').post('/api/inventario/ajustes', body)).status).toBe(201);
    expect((await t.api('administrador').post('/api/inventario/ajustes', { ...body, sentido: 'aumento', cantidad: 5 })).status).toBe(201);
    expect((await existencia(lote.id)).cantidadDisponible).toBe(43);
  });

  it('el rol consulta y el trabajador no registran movimientos', async () => {
    const lote = await nuevoLote(5);
    const body = { loteId: lote.id, bodegaId: base.bodegaId, cantidad: 1, destino: 'X' };
    expect((await t.api('consulta').post('/api/inventario/salidas', body)).status).toBe(403);
    expect((await t.api('trabajador').post('/api/inventario/salidas', body)).status).toBe(403);
    expect((await t.api('trabajador').get('/api/inventario/existencias')).status).toBe(200);
  });
});

describe('niveles mínimos y resumen', () => {
  it('marca como baja la existencia por debajo del mínimo', async () => {
    const a = t.api('administrador');
    const b = (await a.post('/api/bodegas', { nombre: 'Bodega Mínimos' })).body.id;
    expect((await a.put('/api/inventario/minimos', { bodegaId: b, cultivoId: base.cultivoId, unidad: 'kg', cantidadMinima: 500 })).status).toBe(204);
    let bajos = (await a.get('/api/inventario/resumen?soloBajos=true')).body;
    const fila = bajos.find((x: { bodega: { id: string } }) => x.bodega.id === b);
    expect(fila).toMatchObject({ cantidad: 0, minimo: 500, bajo: true });

    await a.put('/api/inventario/minimos', { bodegaId: b, cultivoId: base.cultivoId, unidad: 'kg', cantidadMinima: null });
    bajos = (await a.get('/api/inventario/resumen?soloBajos=true')).body;
    expect(bajos.some((x: { bodega: { id: string } }) => x.bodega.id === b)).toBe(false);
  });

  it('lista existencias por lote y bodega', async () => {
    const lote = await nuevoLote(12);
    const r = await t.api('consulta').get(`/api/inventario/existencias?q=${lote.codigo}`);
    expect(r.body.data).toHaveLength(1);
    expect(r.body.data[0]).toMatchObject({ loteCodigo: lote.codigo, cantidad: 12, unidad: 'kg' });
  });
});

describe('mermas', () => {
  it('descuenta el inventario mediante un movimiento de merma y aparece en reportes', async () => {
    const lote = await nuevoLote(60);
    const r = await t.api('encargado').post('/api/mermas', {
      loteId: lote.id, bodegaId: base.bodegaId, cantidad: 7.5, motivo: 'descomposicion', fecha: hoy(), observaciones: 'Calor',
    });
    expect(r.status).toBe(201);
    expect(r.body.cantidad).toBe(7.5);
    expect((await existencia(lote.id)).cantidadDisponible).toBe(52.5);

    const { rows } = await t.db.query<{ tipo: string; cantidad: number }>(
      'SELECT mv.tipo, mv.cantidad FROM mermas m JOIN movimientos_inventario mv ON mv.id = m.movimiento_id WHERE m.id = $1',
      [r.body.id],
    );
    expect(rows[0]).toEqual({ tipo: 'merma', cantidad: 7.5 });

    for (const agrupar of ['productor', 'cultivo', 'lote', 'bodega', 'periodo', 'motivo']) {
      const res = await t.api('consulta').get(`/api/mermas/resumen?agrupar=${agrupar}`);
      expect(res.status).toBe(200);
      expect(res.body.length).toBeGreaterThan(0);
    }
    const porLote = (await t.api('consulta').get(`/api/mermas/resumen?agrupar=lote&loteId=${lote.id}`)).body;
    expect(porLote).toEqual([{ clave: lote.codigo, unidad: 'kg', cantidad: 7.5, registros: 1 }]);
    const tr = await t.api('consulta').get(`/api/lotes/${lote.id}/trazabilidad`);
    expect(tr.body.eventos.some((e: { tipo: string }) => e.tipo === 'merma')).toBe(true);
  });

  it('no permite una merma mayor a la existencia y es idempotente', async () => {
    const lote = await nuevoLote(5);
    const mala = await t.api('encargado').post('/api/mermas', { loteId: lote.id, bodegaId: base.bodegaId, cantidad: 6, motivo: 'otro', fecha: hoy() });
    expect(mala.status).toBe(409);
    const clientId = randomUUID();
    const body = { clientId, loteId: lote.id, bodegaId: base.bodegaId, cantidad: 1, motivo: 'transporte', fecha: hoy() };
    const a = await t.api('encargado').post('/api/mermas', body);
    const b = await t.api('encargado').post('/api/mermas', body);
    expect([a.status, b.status]).toEqual([201, 200]);
    expect((await existencia(lote.id)).cantidadDisponible).toBe(4);
  });

  it('las mermas son inmutables y el trabajador no puede registrarlas', async () => {
    await expect(t.db.query('DELETE FROM mermas')).rejects.toThrow(/inmutables/);
    const lote = await nuevoLote(5);
    const r = await t.api('trabajador').post('/api/mermas', { loteId: lote.id, bodegaId: base.bodegaId, cantidad: 1, motivo: 'otro', fecha: hoy() });
    expect(r.status).toBe(403);
  });

  it('permite dar de baja el lote cuando la merma agota la existencia', async () => {
    const lote = await nuevoLote(3);
    await t.api('encargado').post('/api/mermas', { loteId: lote.id, bodegaId: base.bodegaId, cantidad: 3, motivo: 'calidad', fecha: hoy() });
    const baja = await t.api('encargado').patch(`/api/lotes/${lote.id}/estado`, { estado: 'dado_de_baja', motivo: 'Pérdida total' });
    expect(baja.status).toBe(200);
  });
});

describe('control de calidad', () => {
  it('registra inspecciones; rechazar retiene el lote y aprobar libera uno en revisión', async () => {
    const lote = await nuevoLote(30);
    const e = t.api('encargado');
    await t.api('administrador').patch(`/api/lotes/${lote.id}/estado`, { estado: 'en_revision', motivo: 'Muestreo' });
    const ok = await e.post('/api/calidad', { loteId: lote.id, resultado: 'aprobado', defectos: [], observaciones: 'Buen calibre' });
    expect(ok.status).toBe(201);
    expect((await existencia(lote.id)).estado).toBe('disponible');

    const mal = await e.post('/api/calidad', { loteId: lote.id, resultado: 'rechazado', defectos: ['Hongos o pudrición', 'Hongos o pudrición'] });
    expect(mal.body.defectos).toEqual(['Hongos o pudrición']);
    expect((await existencia(lote.id)).estado).toBe('retenido');

    const lista = await t.api('consulta').get(`/api/calidad?loteId=${lote.id}`);
    expect(lista.body.total).toBe(2);
    expect(lista.body.data[0].responsable).toBe('Usuario encargado');
    const tr = await t.api('consulta').get(`/api/lotes/${lote.id}/trazabilidad`);
    expect(tr.body.eventos.filter((x: { tipo: string }) => x.tipo === 'calidad')).toHaveLength(2);
  });

  it('valida el resultado y los permisos', async () => {
    const lote = await nuevoLote(5);
    expect((await t.api('encargado').post('/api/calidad', { loteId: lote.id, resultado: 'regular' })).status).toBe(400);
    expect((await t.api('trabajador').post('/api/calidad', { loteId: lote.id, resultado: 'aprobado' })).status).toBe(403);
  });
});
