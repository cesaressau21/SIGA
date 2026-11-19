import {
  type Bodega,
  bodegaEditarSchema,
  bodegaSchema,
  type Cultivo,
  cultivoEditarSchema,
  cultivoSchema,
} from '@siga/shared';
import { Router } from 'express';
import { z } from 'zod';
import { type AppContext, auditar, buildUpdate, camel } from '../../lib/context';
import { badRequest, notFound } from '../../lib/errors';
import { can, requireAuth } from '../../middleware/auth';
import { body, idParam, query } from '../../middleware/validate';

const soloActivos = z.object({ activo: z.enum(['true', 'false']).optional() });

// ───────────── Cultivos ─────────────
export function cultivosRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth(ctx));
  const COLS = 'id, nombre, unidad_predeterminada, descripcion, activo';

  r.get('/', can('cultivos', 'ver'), async (req, res) => {
    const { activo } = query(req, soloActivos);
    const { rows } = await ctx.db.query<Record<string, unknown>>(
      `SELECT ${COLS} FROM cultivos ${activo ? 'WHERE activo = $1' : ''} ORDER BY nombre`,
      activo ? [activo === 'true'] : [],
    );
    res.json(rows.map((c) => camel<Cultivo>(c)));
  });

  r.post('/', can('cultivos', 'crear'), async (req, res) => {
    const d = body(req, cultivoSchema);
    const c = await ctx.db.transaction(async (tx) => {
      const { rows } = await tx.query<Record<string, unknown>>(
        `INSERT INTO cultivos (nombre, unidad_predeterminada, descripcion) VALUES ($1, $2, $3) RETURNING ${COLS}`,
        [d.nombre, d.unidadPredeterminada, d.descripcion],
      );
      const created = camel<Cultivo>(rows[0]!);
      await auditar(tx, { usuarioId: req.user!.id, accion: 'crear', entidad: 'cultivos', entidadId: created.id, detalle: d, ip: req.ip });
      return created;
    });
    res.status(201).json(c);
  });

  r.patch('/:id', can('cultivos', 'editar'), async (req, res) => {
    const id = idParam(req);
    const d = body(req, cultivoEditarSchema);
    const { sets, values } = buildUpdate(
      d,
      { nombre: 'nombre', unidadPredeterminada: 'unidad_predeterminada', descripcion: 'descripcion', activo: 'activo' },
      2,
    );
    if (!sets.length) throw badRequest('No hay cambios');
    const c = await ctx.db.transaction(async (tx) => {
      const { rows } = await tx.query<Record<string, unknown>>(
        `UPDATE cultivos SET ${sets.join(', ')} WHERE id = $1 RETURNING ${COLS}`,
        [id, ...values],
      );
      if (!rows[0]) throw notFound('Cultivo');
      await auditar(tx, { usuarioId: req.user!.id, accion: 'editar', entidad: 'cultivos', entidadId: id, detalle: d, ip: req.ip });
      return camel<Cultivo>(rows[0]);
    });
    res.json(c);
  });

  return r;
}

// ───────────── Bodegas ─────────────
export function bodegasRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth(ctx));

  const SELECT = `
    SELECT b.id, b.nombre, b.ubicacion, b.descripcion, b.capacidad, b.activo,
           (SELECT count(*)::int FROM inventario i WHERE i.bodega_id = b.id AND i.cantidad > 0) AS lotes,
           COALESCE((SELECT json_agg(json_build_object('unidad', x.unidad, 'cantidad', x.cantidad))
                       FROM (SELECT l.unidad, sum(i.cantidad) AS cantidad
                               FROM inventario i JOIN lotes l ON l.id = i.lote_id
                              WHERE i.bodega_id = b.id AND i.cantidad > 0
                              GROUP BY l.unidad) x), '[]'::json) AS existencias
      FROM bodegas b`;

  const obtener = async (id: string, q = ctx.db) => {
    const { rows } = await q.query<Record<string, unknown>>(`${SELECT} WHERE b.id = $1`, [id]);
    if (!rows[0]) throw notFound('Bodega');
    return camel<Bodega>(rows[0]);
  };

  r.get('/', can('bodegas', 'ver'), async (req, res) => {
    const { activo } = query(req, soloActivos);
    const { rows } = await ctx.db.query<Record<string, unknown>>(
      `${SELECT} ${activo ? 'WHERE b.activo = $1' : ''} ORDER BY b.nombre`,
      activo ? [activo === 'true'] : [],
    );
    res.json(rows.map((b) => camel<Bodega>(b)));
  });

  r.get('/:id', can('bodegas', 'ver'), async (req, res) => {
    res.json(await obtener(idParam(req)));
  });

  r.post('/', can('bodegas', 'crear'), async (req, res) => {
    const d = body(req, bodegaSchema);
    const id = await ctx.db.transaction(async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        'INSERT INTO bodegas (nombre, ubicacion, descripcion, capacidad) VALUES ($1, $2, $3, $4) RETURNING id',
        [d.nombre, d.ubicacion, d.descripcion, d.capacidad ?? null],
      );
      await auditar(tx, { usuarioId: req.user!.id, accion: 'crear', entidad: 'bodegas', entidadId: rows[0]!.id, detalle: d, ip: req.ip });
      return rows[0]!.id;
    });
    res.status(201).json(await obtener(id));
  });

  r.patch('/:id', can('bodegas', 'editar'), async (req, res) => {
    const id = idParam(req);
    const d = body(req, bodegaEditarSchema);
    const { sets, values } = buildUpdate(
      d,
      { nombre: 'nombre', ubicacion: 'ubicacion', descripcion: 'descripcion', capacidad: 'capacidad', activo: 'activo' },
      2,
    );
    if (!sets.length) throw badRequest('No hay cambios');
    await ctx.db.transaction(async (tx) => {
      if (d.activo === false) {
        const { rows } = await tx.query<{ n: number }>(
          'SELECT count(*)::int AS n FROM inventario WHERE bodega_id = $1 AND cantidad > 0',
          [id],
        );
        if (rows[0]!.n > 0) throw badRequest('No se puede desactivar una bodega con existencias');
      }
      const r2 = await tx.query(`UPDATE bodegas SET ${sets.join(', ')} WHERE id = $1`, [id, ...values]);
      if (!r2.rowCount) throw notFound('Bodega');
      await auditar(tx, { usuarioId: req.user!.id, accion: 'editar', entidad: 'bodegas', entidadId: id, detalle: d, ip: req.ip });
    });
    res.json(await obtener(id));
  });

  return r;
}
