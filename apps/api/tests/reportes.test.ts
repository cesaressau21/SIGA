import ExcelJS from 'exceljs';
import type { Response } from 'superagent';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { datosBase, hoy, setup, type TestEnv } from './helpers';

let t: TestEnv;
let base: Awaited<ReturnType<typeof datosBase>>;

/** Recibe la respuesta como Buffer (PDF / Excel). */
const binario = (res: Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

beforeAll(async () => {
  t = await setup();
  base = await datosBase(t);
  const a = t.api('administrador');
  const c1 = (await a.post('/api/cosechas', {
    productorId: base.productorId, cultivoId: base.cultivoId, fecha: hoy(), cantidad: 100, unidad: 'kg',
    lotes: [{ bodegaId: base.bodegaId, cantidad: 100 }],
  })).body;
  await a.post('/api/cosechas', { productorId: base.productorId, cultivoId: base.cultivoId, fecha: '2025-01-15', cantidad: 40, unidad: 'kg' });
  const lote = c1.detalleLotes[0];
  await a.post('/api/inventario/salidas', { loteId: lote.id, bodegaId: base.bodegaId, cantidad: 30, destino: 'Mercado' });
  await a.post('/api/mermas', { loteId: lote.id, bodegaId: base.bodegaId, cantidad: 5, motivo: 'transporte', fecha: hoy() });

  const act = (await a.get('/api/actividades')).body.find((x: { nombre: string }) => x.nombre === 'Jornada general');
  await a.post('/api/tarifas', { actividadId: act.id, monto: 350, vigenteDesde: '2026-01-01' });
  const jor = (await a.post('/api/jornaleros', { nombre: 'Ana', apellidos: 'Reyes' })).body;
  const j1 = (await a.post('/api/jornadas', { jornaleroId: jor.id, fecha: hoy(), actividadId: act.id })).body;
  await a.post('/api/jornadas', { jornaleroId: jor.id, fecha: hoy(), actividadId: act.id, observaciones: 'segunda' });
  await a.post('/api/pagos', { jornaleroId: jor.id, jornadaIds: [j1.id], metodo: 'efectivo', fechaPago: hoy() });
});
afterAll(() => t.close());

describe('catálogo y permisos', () => {
  it('lista los 10 reportes sin exponer SQL', async () => {
    const r = await t.api('consulta').get('/api/reportes');
    expect(r.status).toBe(200);
    expect(r.body.map((x: { id: string }) => x.id)).toEqual([
      'cosechas', 'cosechas-productor', 'produccion-cultivo', 'inventario-bodega', 'movimientos',
      'lotes', 'mermas', 'jornadas', 'pagos-pendientes', 'pagos',
    ]);
    expect(JSON.stringify(r.body)).not.toMatch(/SELECT/i);
  });

  it('el trabajador no tiene acceso a reportes', async () => {
    expect((await t.api('trabajador').get('/api/reportes')).status).toBe(403);
    expect((await t.api('trabajador').get('/api/reportes/cosechas')).status).toBe(403);
  });

  it('valida filtros y reporte inexistente', async () => {
    const c = t.api('consulta');
    expect((await c.get('/api/reportes/no-existe')).status).toBe(404);
    expect((await c.get('/api/reportes/cosechas?desde=2026-12-31&hasta=2026-01-01')).status).toBe(400);
    expect((await c.get(`/api/reportes/cosechas?cultivoId=${encodeURIComponent("x' OR 1=1 --")}`)).status).toBe(400);
  });
});

describe('datos de los reportes', () => {
  it('todos los reportes responden con las columnas declaradas', async () => {
    const catalogo = (await t.api('consulta').get('/api/reportes')).body as { id: string; columnas: { clave: string }[] }[];
    for (const rep of catalogo) {
      const r = await t.api('consulta').get(`/api/reportes/${rep.id}`);
      expect(r.status, rep.id).toBe(200);
      expect(r.body.totales.length, rep.id).toBeGreaterThan(0);
      for (const fila of r.body.filas) {
        for (const col of rep.columnas) expect(fila, `${rep.id}.${col.clave}`).toHaveProperty(col.clave);
      }
    }
  });

  it('cosechas: totales reales y filtro por fechas', async () => {
    const todo = (await t.api('consulta').get('/api/reportes/cosechas')).body;
    expect(todo.filas).toHaveLength(2);
    expect(todo.totales).toContain('Total cosechado: 140 kg');
    const periodo = (await t.api('consulta').get(`/api/reportes/cosechas?desde=2026-01-01&hasta=${hoy()}`)).body;
    expect(periodo.filas).toHaveLength(1);
    expect(periodo.filtros).toEqual([`Desde 01/01/2026`, `Hasta ${hoy().split('-').reverse().join('/')}`]);
  });

  it('inventario y lotes reflejan salidas y mermas', async () => {
    const inv = (await t.api('consulta').get('/api/reportes/inventario-bodega')).body;
    expect(inv.filas).toHaveLength(1);
    expect(inv.filas[0]).toMatchObject({ cantidad: 65, unidad: 'kg', estado: 'Parcialmente distribuido' });
    const lotes = (await t.api('consulta').get('/api/reportes/lotes')).body;
    expect(lotes.filas[0]).toMatchObject({ inicial: 100, salidas: 30, mermas: 5, disponible: 65 });
    const movs = (await t.api('consulta').get('/api/reportes/movimientos')).body;
    expect(movs.filas.map((m: { tipo: string }) => m.tipo)).toEqual(['Entrada', 'Salida', 'Merma']);
  });

  it('personal: pendientes y pagos con totales correctos', async () => {
    const pend = (await t.api('consulta').get('/api/reportes/pagos-pendientes')).body;
    expect(pend.filas).toHaveLength(1);
    expect(pend.filas[0]).toMatchObject({ jornadas: 1, importe: 350 });
    const pagos = (await t.api('consulta').get('/api/reportes/pagos')).body;
    expect(pagos.filas[0]).toMatchObject({ total: 350, estado: 'Registrado', metodo: 'Efectivo' });
    const jornadas = (await t.api('consulta').get('/api/reportes/jornadas')).body;
    expect(jornadas.totales[0]).toContain('2 jornada(s) válidas');
  });
});

describe('exportación', () => {
  it('genera un PDF válido y lo registra en la bitácora', async () => {
    const r = await t.api('encargado').get('/api/reportes/cosechas?formato=pdf').buffer(true).parse(binario);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('application/pdf');
    expect(r.headers['content-disposition']).toMatch(/attachment; filename="siga-cosechas-\d{4}-\d{2}-\d{2}\.pdf"/);
    expect((r.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const { rows } = await t.db.query<{ detalle: { formato: string } }>(
      "SELECT detalle FROM auditoria WHERE accion = 'exportar' AND entidad_id = 'cosechas' ORDER BY id DESC LIMIT 1",
    );
    expect(rows[0]!.detalle.formato).toBe('pdf');
  });

  it('genera un Excel con encabezados, datos numéricos y totales', async () => {
    const r = await t.api('consulta').get('/api/reportes/inventario-bodega?formato=xlsx').buffer(true).parse(binario);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/spreadsheetml/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((r.body as Buffer).buffer as ArrayBuffer);
    const ws = wb.worksheets[0]!;
    const valores: unknown[][] = [];
    ws.eachRow((row) => valores.push((row.values as unknown[]).slice(1)));
    const iEnc = valores.findIndex((v) => v[0] === 'Bodega');
    expect(valores[iEnc]).toEqual(['Bodega', 'Lote', 'Cultivo', 'Productor', 'Estado', 'Existencia', 'Unidad']);
    expect(valores[iEnc + 1]![5]).toBe(65);
    expect(valores.some((v) => String(v[0]).startsWith('1 lote(s) con existencia'))).toBe(true);
  });

  it('exporta todos los reportes en ambos formatos (incluso vacíos)', async () => {
    const ids = ((await t.api('consulta').get('/api/reportes')).body as { id: string }[]).map((x) => x.id);
    for (const id of ids) {
      for (const formato of ['pdf', 'xlsx']) {
        const r = await t.api('consulta').get(`/api/reportes/${id}?formato=${formato}&desde=2000-01-01&hasta=2000-01-02`).buffer(true).parse(binario);
        expect(r.status, `${id}.${formato}`).toBe(200);
        expect((r.body as Buffer).length, `${id}.${formato}`).toBeGreaterThan(500);
      }
    }
  });
});
