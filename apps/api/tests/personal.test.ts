import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hoy, setup, type TestEnv } from './helpers';

let t: TestEnv;
let jornadaGeneral: string; // actividad por jornada
let corteChile: string; // actividad a destajo (kg)
let chile: string;

const dias = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  t = await setup();
  const acts = (await t.api('administrador').get('/api/actividades')).body as { id: string; nombre: string }[];
  jornadaGeneral = acts.find((a) => a.nombre === 'Jornada general')!.id;
  corteChile = acts.find((a) => a.nombre === 'Corte de chile')!.id;
  chile = (await t.api('administrador').get('/api/cultivos')).body.find((c: { nombre: string }) => c.nombre === 'Chile').id;
  const a = t.api('administrador');
  await a.post('/api/tarifas', { actividadId: jornadaGeneral, monto: 350, vigenteDesde: dias(60) });
  await a.post('/api/tarifas', { actividadId: corteChile, monto: 4.5, vigenteDesde: dias(60) });
});
afterAll(() => t.close());

async function nuevoJornalero(nombre = 'Jornalero') {
  return (await t.api('administrador').post('/api/jornaleros', { nombre, apellidos: 'Prueba' })).body as { id: string; codigo: string };
}

describe('jornaleros', () => {
  it('registra, edita, desactiva y consulta el historial', async () => {
    const a = t.api('administrador');
    const j = await nuevoJornalero('Mateo');
    expect(j.codigo).toMatch(/^JOR-\d{5}$/);
    expect((await a.patch(`/api/jornaleros/${j.id}`, { telefono: '3221234567' })).body.telefono).toBe('3221234567');
    expect((await a.get('/api/jornaleros?q=mateo')).body.total).toBe(1);
    await a.patch(`/api/jornaleros/${j.id}/estado`, { activo: false });
    const r = await t.api('encargado').post('/api/jornadas', { jornaleroId: j.id, fecha: hoy(), actividadId: jornadaGeneral });
    expect(r.status).toBe(400);
  });

  it('sólo el administrador gestiona jornaleros; el trabajador puede consultarlos', async () => {
    expect((await t.api('encargado').post('/api/jornaleros', { nombre: 'X' })).status).toBe(403);
    expect((await t.api('trabajador').get('/api/jornaleros')).status).toBe(200);
  });
});

describe('tarifas', () => {
  it('versiona las tarifas sin solaparlas y prioriza la del cultivo', async () => {
    const a = t.api('administrador');
    const r = await a.post('/api/tarifas', { actividadId: corteChile, monto: 5, vigenteDesde: dias(10) });
    expect(r.status).toBe(201);
    const historial = (await a.get(`/api/tarifas?actividadId=${corteChile}`)).body as { monto: number; vigenteHasta: string | null }[];
    expect(historial.map((x) => [x.monto, x.vigenteHasta])).toEqual([[5, null], [4.5, dias(11)]]);

    const solapada = await a.post('/api/tarifas', { actividadId: corteChile, monto: 6, vigenteDesde: dias(20) });
    expect(solapada.status).toBe(409);
    expect(solapada.body.error.code).toBe('TARIFA_SOLAPADA');

    // La tarifa vigente depende de la fecha.
    expect((await a.get(`/api/tarifas/vigente?actividadId=${corteChile}&fecha=${dias(30)}`)).body.monto).toBe(4.5);
    expect((await a.get(`/api/tarifas/vigente?actividadId=${corteChile}&fecha=${dias(5)}`)).body.monto).toBe(5);
    // Tarifa específica del cultivo: tiene prioridad sobre la general.
    await a.post('/api/tarifas', { actividadId: corteChile, cultivoId: chile, monto: 5.25, vigenteDesde: dias(5) });
    expect((await a.get(`/api/tarifas/vigente?actividadId=${corteChile}&cultivoId=${chile}&fecha=${hoy()}`)).body.monto).toBe(5.25);
  });

  it('valida montos y permisos', async () => {
    expect((await t.api('administrador').post('/api/tarifas', { actividadId: jornadaGeneral, monto: 10.123, vigenteDesde: hoy() })).status).toBe(400);
    expect((await t.api('administrador').post('/api/tarifas', { actividadId: jornadaGeneral, monto: -1, vigenteDesde: hoy() })).status).toBe(400);
    expect((await t.api('encargado').post('/api/tarifas', { actividadId: jornadaGeneral, monto: 400, vigenteDesde: hoy() })).status).toBe(403);
  });
});

describe('jornadas', () => {
  it('calcula el importe por jornada y a destajo con la tarifa vigente en la fecha', async () => {
    const j = await nuevoJornalero();
    const e = t.api('encargado');
    const dia = await e.post('/api/jornadas', { jornaleroId: j.id, fecha: dias(2), horaInicio: '07:00', horaFin: '15:00', actividadId: jornadaGeneral });
    expect(dia.status).toBe(201);
    expect(dia.body).toMatchObject({ tarifaAplicada: 350, importe: 350, estado: 'pendiente', horaInicio: '07:00' });

    // 4.5 vigente hace 30 días: 123.4 kg × 4.5 = 555.30
    const antes = await e.post('/api/jornadas', { jornaleroId: j.id, fecha: dias(30), actividadId: corteChile, cantidadTrabajo: 123.4 });
    expect(antes.body).toMatchObject({ tarifaAplicada: 4.5, importe: 555.3 });
    // 33.333 kg × 5 = 166.665 → 166.67 (redondeo a centavos en la base de datos)
    const despues = await e.post('/api/jornadas', { jornaleroId: j.id, fecha: dias(3), actividadId: corteChile, cantidadTrabajo: 33.333 });
    expect(despues.body.importe).toBe(166.67);

    const lista = await e.get(`/api/jornadas?jornaleroId=${j.id}`);
    expect(lista.body.total).toBe(3);
    expect(lista.body.resumen).toEqual({ jornadas: 3, importe: 1071.97 });
  });

  it('exige cantidad a destajo, tarifa vigente y horas coherentes', async () => {
    const j = await nuevoJornalero();
    const e = t.api('trabajador');
    expect((await e.post('/api/jornadas', { jornaleroId: j.id, fecha: hoy(), actividadId: corteChile })).status).toBe(400);
    const sinTarifa = await e.post('/api/jornadas', { jornaleroId: j.id, fecha: dias(400), actividadId: jornadaGeneral });
    expect(sinTarifa.status).toBe(409);
    expect(sinTarifa.body.error.code).toBe('SIN_TARIFA');
    const horas = await e.post('/api/jornadas', { jornaleroId: j.id, fecha: hoy(), actividadId: jornadaGeneral, horaInicio: '15:00', horaFin: '07:00' });
    expect(horas.status).toBe(400);
  });

  it('una tarifa nueva no modifica jornadas ya registradas', async () => {
    const j = await nuevoJornalero();
    const r = await t.api('encargado').post('/api/jornadas', { jornaleroId: j.id, fecha: hoy(), actividadId: jornadaGeneral });
    await t.api('administrador').post('/api/tarifas', { actividadId: jornadaGeneral, monto: 400, vigenteDesde: hoy() });
    const despues = await t.api('encargado').get(`/api/jornadas/${r.body.id}`);
    expect(despues.body.importe).toBe(350);
  });

  it('es idempotente con clientId y marca posibles duplicados', async () => {
    const j = await nuevoJornalero();
    const clientId = randomUUID();
    const body = { clientId, jornaleroId: j.id, fecha: dias(1), actividadId: jornadaGeneral };
    const a = await t.api('trabajador').post('/api/jornadas', body);
    const b = await t.api('trabajador').post('/api/jornadas', body);
    expect([a.status, b.status]).toEqual([201, 200]);
    expect(b.body.id).toBe(a.body.id);
    expect(a.body.posibleDuplicado).toBe(false);
    const otra = await t.api('trabajador').post('/api/jornadas', { ...body, clientId: randomUUID() });
    expect(otra.body.posibleDuplicado).toBe(true);
  });

  it('anula jornadas pendientes con motivo', async () => {
    const j = await nuevoJornalero();
    const r = await t.api('encargado').post('/api/jornadas', { jornaleroId: j.id, fecha: hoy(), actividadId: jornadaGeneral });
    expect((await t.api('encargado').post(`/api/jornadas/${r.body.id}/anular`, { motivo: '' })).status).toBe(400);
    const an = await t.api('encargado').post(`/api/jornadas/${r.body.id}/anular`, { motivo: 'Registrada por error' });
    expect(an.body).toMatchObject({ estado: 'anulada', motivoAnulacion: 'Registrada por error' });
    expect((await t.api('trabajador').post(`/api/jornadas/${r.body.id}/anular`, { motivo: 'x' })).status).toBe(403);
  });
});

describe('pagos', () => {
  async function jornalConJornadas(n: number) {
    const j = await nuevoJornalero();
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      ids.push((await t.api('encargado').post('/api/jornadas', { jornaleroId: j.id, fecha: dias(5 + i), actividadId: jornadaGeneral })).body.id);
    }
    return { jornaleroId: j.id, ids };
  }

  it('calcula pendientes, registra el pago y marca las jornadas como pagadas', async () => {
    const { jornaleroId, ids } = await jornalConJornadas(3);
    const pend = (await t.api('administrador').get('/api/pagos/pendientes')).body.find((p: { jornalero: { id: string } }) => p.jornalero.id === jornaleroId);
    expect(pend).toMatchObject({ jornadas: 3, importe: 1050, desde: dias(7), hasta: dias(5) });

    const r = await t.api('administrador').post('/api/pagos', { jornaleroId, jornadaIds: ids, metodo: 'efectivo', fechaPago: hoy() });
    expect(r.status).toBe(201);
    expect(r.body.folio).toMatch(/^PAG-\d{4}-\d{6}$/);
    expect(r.body).toMatchObject({ total: 1050, periodoInicio: dias(7), periodoFin: dias(5), jornadas: 3, estado: 'registrado' });
    expect(r.body.detalle.every((j: { estado: string }) => j.estado === 'pagada')).toBe(true);
    const sinPend = (await t.api('administrador').get('/api/pagos/pendientes')).body;
    expect(sinPend.some((p: { jornalero: { id: string } }) => p.jornalero.id === jornaleroId)).toBe(false);
  });

  it('impide pagar dos veces la misma jornada, incluso con solicitudes simultáneas', async () => {
    const { jornaleroId, ids } = await jornalConJornadas(2);
    const body = { jornaleroId, jornadaIds: ids, metodo: 'efectivo', fechaPago: hoy() };
    const rs = await Promise.all([1, 2, 3].map(() => t.api('administrador').post('/api/pagos', body)));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 409).every((r) => r.body.error.code === 'JORNADA_NO_PENDIENTE')).toBe(true);
    const { rows } = await t.db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM pago_detalle WHERE jornada_id = ANY($1::uuid[]) AND vigente',
      [ids],
    );
    expect(rows[0]!.n).toBe(2);
    // La base de datos también lo impide directamente.
    const pagoId = rs.find((r) => r.status === 201)!.body.id;
    const { rows: otro } = await t.db.query<{ id: string }>(
      `INSERT INTO pagos (jornalero_id, periodo_inicio, periodo_fin, total, metodo, fecha_pago, registrado_por)
       VALUES ($1, current_date, current_date, 1, 'efectivo', current_date, $2) RETURNING id`,
      [jornaleroId, t.ids.administrador],
    );
    await expect(
      t.db.query('INSERT INTO pago_detalle (pago_id, jornada_id, importe) VALUES ($1, $2, 1)', [otro[0]!.id, ids[0]]),
    ).rejects.toThrow();
    expect(pagoId).toBeTruthy();
  });

  it('no paga jornadas de otro jornalero ni anuladas', async () => {
    const a = await jornalConJornadas(1);
    const b = await jornalConJornadas(1);
    const mezcla = await t.api('administrador').post('/api/pagos', { jornaleroId: a.jornaleroId, jornadaIds: [...a.ids, ...b.ids], metodo: 'efectivo', fechaPago: hoy() });
    expect(mezcla.status).toBe(409);
    await t.api('encargado').post(`/api/jornadas/${a.ids[0]}/anular`, { motivo: 'Error' });
    const anulada = await t.api('administrador').post('/api/pagos', { jornaleroId: a.jornaleroId, jornadaIds: a.ids, metodo: 'efectivo', fechaPago: hoy() });
    expect(anulada.status).toBe(409);
  });

  it('anular un pago devuelve las jornadas a pendientes y permite volver a pagarlas', async () => {
    const { jornaleroId, ids } = await jornalConJornadas(2);
    const a = t.api('administrador');
    const p = (await a.post('/api/pagos', { jornaleroId, jornadaIds: ids, metodo: 'transferencia', fechaPago: hoy() })).body;
    // Una jornada pagada no se puede anular directamente.
    expect((await t.api('encargado').post(`/api/jornadas/${ids[0]}/anular`, { motivo: 'x' })).status).toBe(409);

    const an = await a.post(`/api/pagos/${p.id}/anular`, { motivo: 'Monto equivocado' });
    expect(an.body).toMatchObject({ estado: 'anulado', motivoAnulacion: 'Monto equivocado' });
    expect(an.body.detalle.every((j: { estado: string }) => j.estado === 'pendiente')).toBe(true);
    expect((await a.post(`/api/pagos/${p.id}/anular`, { motivo: 'otra vez' })).status).toBe(409);

    const nuevo = await a.post('/api/pagos', { jornaleroId, jornadaIds: ids, metodo: 'efectivo', fechaPago: hoy() });
    expect(nuevo.status).toBe(201);
    expect((await a.get(`/api/pagos?jornaleroId=${jornaleroId}`)).body.total).toBe(2);
  });

  it('sólo el administrador registra y anula pagos', async () => {
    const { jornaleroId, ids } = await jornalConJornadas(1);
    const body = { jornaleroId, jornadaIds: ids, metodo: 'efectivo', fechaPago: hoy() };
    expect((await t.api('encargado').post('/api/pagos', body)).status).toBe(403);
    expect((await t.api('consulta').get('/api/pagos')).status).toBe(200);
    expect((await t.api('trabajador').get('/api/pagos')).status).toBe(403);
  });

  it('el panel refleja los pagos pendientes reales', async () => {
    const d = (await t.api('consulta').get('/api/dashboard')).body;
    const { rows } = await t.db.query<{ n: number; s: number }>(
      "SELECT count(*)::int AS n, COALESCE(sum(importe), 0) AS s FROM jornadas WHERE estado = 'pendiente'",
    );
    expect(d.totales.jornadasPendientesPago).toBe(rows[0]!.n);
    expect(d.totales.importePendientePago).toBe(rows[0]!.s);
  });
});
