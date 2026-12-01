import {
  type Actividad,
  actividadEditarSchema,
  actividadSchema,
  hoyISO,
  type Tarifa,
  tarifaSchema,
  tarifaVigenteSchema,
} from '@siga/shared';
import { Router } from 'express';
import { z } from 'zod';
import type { Queryable } from '../../db/client';
import { type AppContext, auditar, buildUpdate, camel } from '../../lib/context';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { can, requireAuth } from '../../middleware/auth';
import { body, idParam, query } from '../../middleware/validate';

const TARIFA_SELECT = `
  SELECT t.id, t.actividad_id, t.monto, t.vigente_desde, t.vigente_hasta, u.nombre AS creado_por,
         CASE WHEN c.id IS NULL THEN NULL ELSE json_build_object('id', c.id, 'nombre', c.nombre) END AS cultivo
    FROM tarifas t
    LEFT JOIN cultivos c ON c.id = t.cultivo_id
    JOIN usuarios u ON u.id = t.creado_por`;

const VIGENTE = (fecha: string) =>
  `t.vigente_desde <= ${fecha} AND (t.vigente_hasta IS NULL OR t.vigente_hasta >= ${fecha})`;

/**
 * Tarifa aplicable a una actividad en una fecha. Una tarifa específica del cultivo
 * tiene prioridad sobre la tarifa general (cultivo NULL).
 */
export async function tarifaVigente(
  q: Queryable,
  actividadId: string,
  cultivoId: string | null | undefined,
  fecha: string,
): Promise<Tarifa | null> {
  const { rows } = await q.query<Record<string, unknown>>(
    `${TARIFA_SELECT}
      WHERE t.actividad_id = $1 AND (t.cultivo_id = $2 OR t.cultivo_id IS NULL) AND ${VIGENTE('$3::date')}
      ORDER BY (t.cultivo_id IS NULL), t.vigente_desde DESC LIMIT 1`,
    [actividadId, cultivoId ?? null, fecha],
  );
  return rows[0] ? camel<Tarifa>(rows[0]) : null;
}

const ACT_SELECT = `
  SELECT a.id, a.nombre, a.tipo_pago, a.unidad_trabajo, a.activo,
         COALESCE((SELECT json_agg(json_build_object(
                     'id', t.id, 'actividadId', t.actividad_id, 'monto', t.monto,
                     'vigenteDesde', t.vigente_desde, 'vigenteHasta', t.vigente_hasta,
                     'cultivo', CASE WHEN c.id IS NULL THEN NULL ELSE json_build_object('id', c.id, 'nombre', c.nombre) END)
                     ORDER BY c.nombre NULLS FIRST)
                     FROM tarifas t LEFT JOIN cultivos c ON c.id = t.cultivo_id
                    WHERE t.actividad_id = a.id AND ${VIGENTE('$1::date')}), '[]'::json) AS tarifas_vigentes
    FROM actividades a`;

async function obtenerActividad(q: Queryable, id: string): Promise<Actividad> {
  const { rows } = await q.query<Record<string, unknown>>(`${ACT_SELECT} WHERE a.id = $2`, [hoyISO(), id]);
  if (!rows[0]) throw notFound('Actividad');
  return camel<Actividad>(rows[0]);
}

export function actividadesRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth(ctx));

  r.get('/', can('jornadas', 'ver'), async (req, res) => {
    const { activo } = query(req, z.object({ activo: z.enum(['true', 'false']).optional() }));
    const { rows } = await ctx.db.query<Record<string, unknown>>(
      `${ACT_SELECT} ${activo ? 'WHERE a.activo = $2' : ''} ORDER BY a.nombre`,
      activo ? [hoyISO(), activo === 'true'] : [hoyISO()],
    );
    res.json(rows.map((a) => camel<Actividad>(a)));
  });

  // Actividades y tarifas determinan importes a pagar: sólo quien administra pagos.
  r.post('/', can('pagos', 'editar'), async (req, res) => {
    const d = body(req, actividadSchema);
    const a = await ctx.db.transaction(async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        'INSERT INTO actividades (nombre, tipo_pago, unidad_trabajo) VALUES ($1, $2, $3) RETURNING id',
        [d.nombre, d.tipoPago, d.tipoPago === 'destajo' ? d.unidadTrabajo : null],
      );
      await auditar(tx, { usuarioId: req.user!.id, accion: 'crear', entidad: 'actividades', entidadId: rows[0]!.id, detalle: d, ip: req.ip });
      return obtenerActividad(tx, rows[0]!.id);
    });
    res.status(201).json(a);
  });

  r.patch('/:id', can('pagos', 'editar'), async (req, res) => {
    const id = idParam(req);
    const d = body(req, actividadEditarSchema);
    const { sets, values } = buildUpdate(d, { nombre: 'nombre', unidadTrabajo: 'unidad_trabajo', activo: 'activo' }, 2);
    if (!sets.length) throw badRequest('No hay cambios');
    const a = await ctx.db.transaction(async (tx) => {
      const r2 = await tx.query(`UPDATE actividades SET ${sets.join(', ')} WHERE id = $1`, [id, ...values]);
      if (!r2.rowCount) throw notFound('Actividad');
      await auditar(tx, { usuarioId: req.user!.id, accion: 'editar', entidad: 'actividades', entidadId: id, detalle: d, ip: req.ip });
      return obtenerActividad(tx, id);
    });
    res.json(a);
  });

  return r;
}

export function tarifasRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth(ctx));

  /** Historial de tarifas de una actividad. */
  r.get('/', can('jornadas', 'ver'), async (req, res) => {
    const { actividadId } = query(req, z.object({ actividadId: z.uuid() }));
    const { rows } = await ctx.db.query<Record<string, unknown>>(
      `${TARIFA_SELECT} WHERE t.actividad_id = $1 ORDER BY c.nombre NULLS FIRST, t.vigente_desde DESC`,
      [actividadId],
    );
    res.json(rows.map((t) => camel<Tarifa>(t)));
  });

  /** Tarifa que se aplicaría a una jornada (para mostrar el importe antes de guardar). */
  r.get('/vigente', can('jornadas', 'ver'), async (req, res) => {
    const f = query(req, tarifaVigenteSchema);
    res.json(await tarifaVigente(ctx.db, f.actividadId, f.cultivoId, f.fecha));
  });

  /**
   * Nueva tarifa. Las tarifas no se modifican: se cierra la vigencia de la anterior
   * (día previo al inicio de la nueva) y se crea otra. Las jornadas ya registradas
   * conservan la tarifa con la que se calcularon.
   */
  r.post('/', can('pagos', 'editar'), async (req, res) => {
    const d = body(req, tarifaSchema);
    const t = await ctx.db.transaction(async (tx) => {
      const { rows: act } = await tx.query<{ id: string }>('SELECT id FROM actividades WHERE id = $1 FOR UPDATE', [d.actividadId]);
      if (!act[0]) throw notFound('Actividad');
      if (d.cultivoId) {
        const { rows: c } = await tx.query('SELECT 1 FROM cultivos WHERE id = $1', [d.cultivoId]);
        if (!c[0]) throw notFound('Cultivo');
      }
      const { rows: abiertas } = await tx.query<{ id: string; vigente_desde: string }>(
        `SELECT id, vigente_desde FROM tarifas
          WHERE actividad_id = $1 AND cultivo_id IS NOT DISTINCT FROM $2 AND vigente_hasta IS NULL FOR UPDATE`,
        [d.actividadId, d.cultivoId ?? null],
      );
      const abierta = abiertas[0];
      if (abierta) {
        if (d.vigenteDesde <= abierta.vigente_desde) {
          throw conflict(
            'TARIFA_SOLAPADA',
            `La nueva tarifa debe iniciar después del ${abierta.vigente_desde}, fecha de inicio de la tarifa actual.`,
          );
        }
        await tx.query("UPDATE tarifas SET vigente_hasta = $2::date - interval '1 day' WHERE id = $1", [abierta.id, d.vigenteDesde]);
      }
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO tarifas (actividad_id, cultivo_id, monto, vigente_desde, creado_por)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [d.actividadId, d.cultivoId ?? null, d.monto, d.vigenteDesde, req.user!.id],
      );
      await auditar(tx, { usuarioId: req.user!.id, accion: 'crear', entidad: 'tarifas', entidadId: rows[0]!.id, detalle: d, ip: req.ip });
      const { rows: out } = await tx.query<Record<string, unknown>>(`${TARIFA_SELECT} WHERE t.id = $1`, [rows[0]!.id]);
      return camel<Tarifa>(out[0]!);
    });
    res.status(201).json(t);
  });

  return r;
}
