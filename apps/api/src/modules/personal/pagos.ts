import {
  anularSchema,
  type Jornada,
  type Paginado,
  type Pago,
  type PagoDetalle,
  type PagoInput,
  type PagoPendiente,
  pagoSchema,
  pagosFiltroSchema,
} from '@siga/shared';
import { Router } from 'express';
import { z } from 'zod';
import type { Queryable } from '../../db/client';
import { type AppContext, auditar, camel } from '../../lib/context';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { can, requireAuth } from '../../middleware/auth';
import { body, idParam, query } from '../../middleware/validate';
import { JORNADA_SELECT } from './jornadas';

const PAGO_SELECT = `
  SELECT p.id, p.folio, p.periodo_inicio, p.periodo_fin, p.total, p.metodo, p.fecha_pago, p.estado,
         p.motivo_anulacion, p.notas, p.created_at, u.nombre AS registrado_por,
         json_build_object('id', jo.id, 'codigo', jo.codigo,
                           'nombre', trim(jo.nombre || ' ' || coalesce(jo.apellidos, ''))) AS jornalero,
         (SELECT count(*)::int FROM pago_detalle pd WHERE pd.pago_id = p.id) AS jornadas
    FROM pagos p
    JOIN jornaleros jo ON jo.id = p.jornalero_id
    JOIN usuarios u ON u.id = p.registrado_por`;

export async function obtener(q: Queryable, id: string): Promise<PagoDetalle> {
  const { rows } = await q.query<Record<string, unknown>>(`${PAGO_SELECT} WHERE p.id = $1`, [id]);
  if (!rows[0]) throw notFound('Pago');
  const { rows: det } = await q.query<Record<string, unknown>>(
    `${JORNADA_SELECT} JOIN pago_detalle pd ON pd.jornada_id = j.id WHERE pd.pago_id = $1 ORDER BY j.fecha, j.created_at`,
    [id],
  );
  return { ...camel<Pago>(rows[0]), detalle: det.map((j) => camel<Jornada>(j)) };
}

export async function pendientes(ctx: AppContext, hasta?: string): Promise<PagoPendiente[]> {
  const { rows } = await ctx.db.query<Record<string, unknown>>(
    `SELECT json_build_object('id', jo.id, 'codigo', jo.codigo,
                              'nombre', trim(jo.nombre || ' ' || coalesce(jo.apellidos, ''))) AS jornalero,
            count(*)::int AS jornadas, sum(j.importe) AS importe, min(j.fecha) AS desde, max(j.fecha) AS hasta
       FROM jornadas j JOIN jornaleros jo ON jo.id = j.jornalero_id
      WHERE j.estado = 'pendiente' ${hasta ? 'AND j.fecha <= $1' : ''}
      GROUP BY jo.id ORDER BY jo.nombre, jo.apellidos`,
    hasta ? [hasta] : [],
  );
  return rows.map((r) => camel<PagoPendiente>(r));
}

/**
 * Registra el pago de un conjunto de jornadas pendientes de un jornalero.
 * Las jornadas se bloquean; si alguna ya no está pendiente (otro usuario la pagó o anuló)
 * se rechaza todo. El índice único parcial de pago_detalle garantiza, además, que una
 * jornada nunca quede en dos pagos vigentes. No realiza operaciones bancarias.
 */
export async function registrar(ctx: AppContext, d: PagoInput, usuarioId: string, ip?: string): Promise<PagoDetalle> {
  const ids = [...new Set(d.jornadaIds)];
  return ctx.db.transaction(async (tx) => {
    const { rows: jor } = await tx.query<{ activo: boolean }>('SELECT activo FROM jornaleros WHERE id = $1', [d.jornaleroId]);
    if (!jor[0]) throw notFound('Jornalero');
    const { rows } = await tx.query<{ id: string; importe: number; fecha: string }>(
      `SELECT id, importe, fecha FROM jornadas
        WHERE id = ANY($1::uuid[]) AND jornalero_id = $2 AND estado = 'pendiente'
        ORDER BY id FOR UPDATE`,
      [ids, d.jornaleroId],
    );
    if (rows.length !== ids.length) {
      throw conflict(
        'JORNADA_NO_PENDIENTE',
        'Alguna de las jornadas seleccionadas ya fue pagada, anulada o no pertenece al jornalero. Actualice la lista.',
      );
    }
    const fechas = rows.map((r) => r.fecha).sort();
    const { rows: pago } = await tx.query<{ id: string; folio: string; total: number }>(
      `INSERT INTO pagos (jornalero_id, periodo_inicio, periodo_fin, total, metodo, fecha_pago, notas, registrado_por)
       SELECT $1, $2, $3, sum(importe), $4, $5, $6, $7 FROM jornadas WHERE id = ANY($8::uuid[])
       HAVING sum(importe) > 0
       RETURNING id, folio, total`,
      [d.jornaleroId, fechas[0], fechas[fechas.length - 1], d.metodo, d.fechaPago, d.notas, usuarioId, ids],
    );
    if (!pago[0]) throw badRequest('El total a pagar debe ser mayor a cero');
    await tx.query(
      `INSERT INTO pago_detalle (pago_id, jornada_id, importe)
       SELECT $1, id, importe FROM jornadas WHERE id = ANY($2::uuid[])`,
      [pago[0].id, ids],
    );
    await tx.query("UPDATE jornadas SET estado = 'pagada' WHERE id = ANY($1::uuid[])", [ids]);
    await auditar(tx, {
      usuarioId,
      accion: 'crear',
      entidad: 'pagos',
      entidadId: pago[0].id,
      detalle: { codigo: pago[0].folio, total: pago[0].total, jornadas: ids.length },
      ip,
    });
    return obtener(tx, pago[0].id);
  });
}

export async function anular(ctx: AppContext, id: string, motivo: string, usuarioId: string, ip?: string) {
  return ctx.db.transaction(async (tx) => {
    const { rows } = await tx.query<{ estado: string; folio: string }>('SELECT estado, folio FROM pagos WHERE id = $1 FOR UPDATE', [id]);
    if (!rows[0]) throw notFound('Pago');
    if (rows[0].estado === 'anulado') throw conflict('PAGO_ANULADO', 'El pago ya está anulado');
    await tx.query("UPDATE pagos SET estado = 'anulado', motivo_anulacion = $2 WHERE id = $1", [id, motivo]);
    // Las jornadas vuelven a quedar pendientes; el detalle se conserva como historial.
    await tx.query(
      `UPDATE jornadas SET estado = 'pendiente'
        WHERE id IN (SELECT jornada_id FROM pago_detalle WHERE pago_id = $1 AND vigente)`,
      [id],
    );
    await tx.query('UPDATE pago_detalle SET vigente = false WHERE pago_id = $1', [id]);
    await auditar(tx, { usuarioId, accion: 'anular', entidad: 'pagos', entidadId: id, detalle: { codigo: rows[0].folio, motivo }, ip });
    return obtener(tx, id);
  });
}

export async function listar(ctx: AppContext, f: z.output<typeof pagosFiltroSchema>): Promise<Paginado<Pago>> {
  const cond: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    cond.push(sql.replace('?', `$${params.length}`));
  };
  if (f.jornaleroId) add('p.jornalero_id = ?', f.jornaleroId);
  if (f.estado) add('p.estado = ?', f.estado);
  if (f.desde) add('p.fecha_pago >= ?', f.desde);
  if (f.hasta) add('p.fecha_pago <= ?', f.hasta);
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  params.push(f.pageSize, (f.page - 1) * f.pageSize);
  const { rows } = await ctx.db.query<Record<string, unknown>>(
    `${PAGO_SELECT.replace('SELECT p.id,', 'SELECT count(*) OVER() AS total_filas, p.id,')} ${where}
      ORDER BY p.fecha_pago DESC, p.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    data: rows.map(({ total_filas: _t, ...p }) => camel<Pago>(p)),
    total: Number(rows[0]?.total_filas ?? 0),
    page: f.page,
    pageSize: f.pageSize,
  };
}

export function pagosRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth(ctx));

  r.get('/', can('pagos', 'ver'), async (req, res) => {
    res.json(await listar(ctx, query(req, pagosFiltroSchema)));
  });

  r.get('/pendientes', can('pagos', 'ver'), async (req, res) => {
    const { hasta } = query(req, z.object({ hasta: z.iso.date().optional() }));
    res.json(await pendientes(ctx, hasta));
  });

  r.get('/:id', can('pagos', 'ver'), async (req, res) => {
    res.json(await obtener(ctx.db, idParam(req)));
  });

  r.post('/', can('pagos', 'crear'), async (req, res) => {
    res.status(201).json(await registrar(ctx, body(req, pagoSchema), req.user!.id, req.ip));
  });

  r.post('/:id/anular', can('pagos', 'editar'), async (req, res) => {
    const { motivo } = body(req, anularSchema);
    res.json(await anular(ctx, idParam(req), motivo, req.user!.id, req.ip));
  });

  return r;
}
