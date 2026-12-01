import {
  anularSchema,
  type Jornada,
  type JornadaInput,
  type JornadasPaginado,
  jornadasFiltroSchema,
  jornadaSchema,
} from '@siga/shared';
import { Router } from 'express';
import type { z } from 'zod';
import type { Queryable } from '../../db/client';
import { type AppContext, auditar, camel } from '../../lib/context';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { can, requireAuth } from '../../middleware/auth';
import { body, idParam, query } from '../../middleware/validate';
import { tarifaVigente } from './tarifas';

export const JORNADA_SELECT = `
  SELECT j.id, j.fecha, to_char(j.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(j.hora_fin, 'HH24:MI') AS hora_fin,
         j.cantidad_trabajo, j.tarifa_aplicada, j.importe, j.estado, j.observaciones, j.motivo_anulacion, j.created_at,
         json_build_object('id', jo.id, 'codigo', jo.codigo,
                           'nombre', trim(jo.nombre || ' ' || coalesce(jo.apellidos, ''))) AS jornalero,
         json_build_object('id', a.id, 'nombre', a.nombre, 'tipoPago', a.tipo_pago, 'unidadTrabajo', a.unidad_trabajo) AS actividad,
         CASE WHEN c.id IS NULL THEN NULL ELSE json_build_object('id', c.id, 'nombre', c.nombre) END AS cultivo,
         u.nombre AS registrado_por,
         (j.estado <> 'anulada' AND EXISTS (
            SELECT 1 FROM jornadas j2
             WHERE j2.jornalero_id = j.jornalero_id AND j2.fecha = j.fecha AND j2.actividad_id = j.actividad_id
               AND j2.id <> j.id AND j2.estado <> 'anulada')) AS posible_duplicado,
         (SELECT json_build_object('id', p.id, 'folio', p.folio)
            FROM pago_detalle pd JOIN pagos p ON p.id = pd.pago_id
           WHERE pd.jornada_id = j.id AND pd.vigente) AS pago
    FROM jornadas j
    JOIN jornaleros jo ON jo.id = j.jornalero_id
    JOIN actividades a ON a.id = j.actividad_id
    LEFT JOIN cultivos c ON c.id = j.cultivo_id
    JOIN usuarios u ON u.id = j.registrado_por`;

async function obtener(q: Queryable, id: string): Promise<Jornada> {
  const { rows } = await q.query<Record<string, unknown>>(`${JORNADA_SELECT} WHERE j.id = $1`, [id]);
  if (!rows[0]) throw notFound('Jornada');
  return camel<Jornada>(rows[0]);
}

export async function listar(ctx: AppContext, f: z.output<typeof jornadasFiltroSchema>): Promise<JornadasPaginado> {
  const cond: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    cond.push(sql.replace('?', `$${params.length}`));
  };
  if (f.jornaleroId) add('j.jornalero_id = ?', f.jornaleroId);
  if (f.actividadId) add('j.actividad_id = ?', f.actividadId);
  if (f.estado) add('j.estado = ?', f.estado);
  if (f.desde) add('j.fecha >= ?', f.desde);
  if (f.hasta) add('j.fecha <= ?', f.hasta);
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  const filtro = [...params];
  params.push(f.pageSize, (f.page - 1) * f.pageSize);
  const [{ rows }, { rows: tot }] = await Promise.all([
    ctx.db.query<Record<string, unknown>>(
      `${JORNADA_SELECT.replace('SELECT j.id,', 'SELECT count(*) OVER() AS total, j.id,')} ${where}
        ORDER BY j.fecha DESC, j.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    ),
    ctx.db.query<{ jornadas: number; importe: number }>(
      `SELECT count(*)::int AS jornadas, COALESCE(sum(importe), 0) AS importe
         FROM jornadas j ${where ? `${where} AND` : 'WHERE'} j.estado <> 'anulada'`,
      filtro,
    ),
  ]);
  return {
    data: rows.map(({ total: _t, ...j }) => camel<Jornada>(j)),
    total: Number(rows[0]?.total ?? 0),
    page: f.page,
    pageSize: f.pageSize,
    resumen: tot[0]!,
  };
}

/**
 * Registra una jornada calculando su importe con la tarifa vigente en la fecha:
 * por jornada = tarifa; a destajo = tarifa × cantidad (redondeado a centavos en la BD).
 * La tarifa aplicada se copia en la jornada para conservar el historial aunque cambie después.
 */
export async function registrar(ctx: AppContext, d: JornadaInput, usuarioId: string, ip?: string) {
  return ctx.db.transaction(async (tx) => {
    if (d.clientId) {
      const { rows } = await tx.query<{ id: string }>('SELECT id FROM jornadas WHERE client_id = $1', [d.clientId]);
      if (rows[0]) return { jornada: await obtener(tx, rows[0].id), duplicada: true };
    }
    const { rows: js } = await tx.query<{ activo: boolean }>('SELECT activo FROM jornaleros WHERE id = $1', [d.jornaleroId]);
    if (!js[0]) throw notFound('Jornalero');
    if (!js[0].activo) throw badRequest('El jornalero está desactivado');
    const { rows: as } = await tx.query<{ activo: boolean; tipo_pago: string; nombre: string; unidad_trabajo: string | null }>(
      'SELECT activo, tipo_pago, nombre, unidad_trabajo FROM actividades WHERE id = $1',
      [d.actividadId],
    );
    const act = as[0];
    if (!act) throw notFound('Actividad');
    if (!act.activo) throw badRequest('La actividad está desactivada');
    if (d.cultivoId) {
      const { rows: c } = await tx.query('SELECT 1 FROM cultivos WHERE id = $1', [d.cultivoId]);
      if (!c[0]) throw notFound('Cultivo');
    }
    const destajo = act.tipo_pago === 'destajo';
    if (destajo && !d.cantidadTrabajo) {
      throw badRequest(`Indique la cantidad de trabajo realizada (${act.unidad_trabajo ?? 'unidades'})`, [
        { campo: 'cantidadTrabajo', mensaje: 'Obligatorio para actividades a destajo' },
      ]);
    }
    const tarifa = await tarifaVigente(tx, d.actividadId, d.cultivoId, d.fecha);
    if (!tarifa) {
      throw conflict('SIN_TARIFA', `No hay una tarifa vigente para «${act.nombre}» en esa fecha. Configúrela en Tarifas.`);
    }
    const { rows } = await tx.query<{ id: string; importe: number }>(
      `INSERT INTO jornadas (client_id, jornalero_id, fecha, hora_inicio, hora_fin, actividad_id, cultivo_id,
                             cantidad_trabajo, tarifa_id, tarifa_aplicada, importe, observaciones, registrado_por)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, round($10::numeric * $11::numeric, 2), $12, $13)
       RETURNING id, importe`,
      [
        d.clientId ?? null, d.jornaleroId, d.fecha, d.horaInicio, d.horaFin, d.actividadId, d.cultivoId ?? null,
        d.cantidadTrabajo ?? null, tarifa.id, tarifa.monto, destajo ? d.cantidadTrabajo : 1, d.observaciones, usuarioId,
      ],
    );
    await auditar(tx, {
      usuarioId,
      accion: 'crear',
      entidad: 'jornadas',
      entidadId: rows[0]!.id,
      detalle: { jornaleroId: d.jornaleroId, fecha: d.fecha, importe: rows[0]!.importe },
      ip,
    });
    return { jornada: await obtener(tx, rows[0]!.id), duplicada: false };
  });
}

export function jornadasRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth(ctx));

  r.get('/', can('jornadas', 'ver'), async (req, res) => {
    res.json(await listar(ctx, query(req, jornadasFiltroSchema)));
  });

  r.get('/:id', can('jornadas', 'ver'), async (req, res) => {
    res.json(await obtener(ctx.db, idParam(req)));
  });

  r.post('/', can('jornadas', 'crear'), async (req, res) => {
    const { jornada, duplicada } = await registrar(ctx, body(req, jornadaSchema), req.user!.id, req.ip);
    res.status(duplicada ? 200 : 201).json(jornada);
  });

  /** Sólo se anulan jornadas pendientes; una jornada pagada requiere anular primero el pago. */
  r.post('/:id/anular', can('jornadas', 'editar'), async (req, res) => {
    const id = idParam(req);
    const { motivo } = body(req, anularSchema);
    const j = await ctx.db.transaction(async (tx) => {
      const { rows } = await tx.query<{ estado: string }>('SELECT estado FROM jornadas WHERE id = $1 FOR UPDATE', [id]);
      if (!rows[0]) throw notFound('Jornada');
      if (rows[0].estado !== 'pendiente') {
        throw conflict(
          'JORNADA_NO_PENDIENTE',
          rows[0].estado === 'pagada'
            ? 'La jornada ya fue pagada. Anule primero el pago correspondiente.'
            : 'La jornada ya está anulada.',
        );
      }
      await tx.query("UPDATE jornadas SET estado = 'anulada', motivo_anulacion = $2 WHERE id = $1", [id, motivo]);
      await auditar(tx, { usuarioId: req.user!.id, accion: 'anular', entidad: 'jornadas', entidadId: id, detalle: { motivo }, ip: req.ip });
      return obtener(tx, id);
    });
    res.json(j);
  });

  return r;
}
