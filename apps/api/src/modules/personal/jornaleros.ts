import {
  type Jornalero,
  type JornaleroDetalle,
  jornaleroEditarSchema,
  jornalerosFiltroSchema,
  jornaleroSchema,
  type Paginado,
} from '@siga/shared';
import { Router } from 'express';
import { z } from 'zod';
import type { Queryable } from '../../db/client';
import { type AppContext, auditar, buildUpdate, camel } from '../../lib/context';
import { badRequest, notFound } from '../../lib/errors';
import { can, requireAuth } from '../../middleware/auth';
import { body, idParam, query } from '../../middleware/validate';

const COLS = 'id, codigo, nombre, apellidos, curp, telefono, direccion, comunidad, notas, activo, created_at';
const CAMPOS = {
  nombre: 'nombre',
  apellidos: 'apellidos',
  curp: 'curp',
  telefono: 'telefono',
  direccion: 'direccion',
  comunidad: 'comunidad',
  notas: 'notas',
  activo: 'activo',
};

async function obtener(q: Queryable, id: string): Promise<Jornalero> {
  const { rows } = await q.query<Record<string, unknown>>(`SELECT ${COLS} FROM jornaleros WHERE id = $1`, [id]);
  if (!rows[0]) throw notFound('Jornalero');
  return camel<Jornalero>(rows[0]);
}

export async function listar(ctx: AppContext, f: z.output<typeof jornalerosFiltroSchema>): Promise<Paginado<Jornalero>> {
  const cond: string[] = [];
  const params: unknown[] = [];
  if (f.q) {
    params.push(`%${f.q}%`);
    const n = params.length;
    cond.push(`(codigo ILIKE $${n} OR nombre ILIKE $${n} OR apellidos ILIKE $${n} OR comunidad ILIKE $${n}
               OR (nombre || ' ' || coalesce(apellidos, '')) ILIKE $${n})`);
  }
  if (f.activo !== undefined) {
    params.push(f.activo);
    cond.push(`activo = $${params.length}`);
  }
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  params.push(f.pageSize, (f.page - 1) * f.pageSize);
  const { rows } = await ctx.db.query<Record<string, unknown>>(
    `SELECT ${COLS}, count(*) OVER() AS total FROM jornaleros ${where}
      ORDER BY nombre, apellidos LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    data: rows.map(({ total: _t, ...j }) => camel<Jornalero>(j)),
    total: Number(rows[0]?.total ?? 0),
    page: f.page,
    pageSize: f.pageSize,
  };
}

export async function detalle(ctx: AppContext, id: string): Promise<JornaleroDetalle> {
  const base = await obtener(ctx.db, id);
  const { rows } = await ctx.db.query<{
    jornadas: number; ultima: string | null; pendientes: number; importe_pendiente: number; importe_pagado: number;
  }>(
    `SELECT count(*) FILTER (WHERE estado <> 'anulada')::int AS jornadas,
            max(fecha) FILTER (WHERE estado <> 'anulada') AS ultima,
            count(*) FILTER (WHERE estado = 'pendiente')::int AS pendientes,
            COALESCE(sum(importe) FILTER (WHERE estado = 'pendiente'), 0) AS importe_pendiente,
            COALESCE(sum(importe) FILTER (WHERE estado = 'pagada'), 0) AS importe_pagado
       FROM jornadas WHERE jornalero_id = $1`,
    [id],
  );
  const r = rows[0]!;
  return {
    ...base,
    resumen: {
      jornadas: r.jornadas,
      ultimaJornada: r.ultima,
      pendientes: r.pendientes,
      importePendiente: r.importe_pendiente,
      importePagado: r.importe_pagado,
    },
  };
}

export function jornalerosRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth(ctx));

  r.get('/', can('jornaleros', 'ver'), async (req, res) => {
    res.json(await listar(ctx, query(req, jornalerosFiltroSchema)));
  });

  r.get('/:id', can('jornaleros', 'ver'), async (req, res) => {
    res.json(await detalle(ctx, idParam(req)));
  });

  r.post('/', can('jornaleros', 'crear'), async (req, res) => {
    const d = body(req, jornaleroSchema);
    const j = await ctx.db.transaction(async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO jornaleros (nombre, apellidos, curp, telefono, direccion, comunidad, notas)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [d.nombre, d.apellidos, d.curp, d.telefono, d.direccion, d.comunidad, d.notas],
      );
      await auditar(tx, { usuarioId: req.user!.id, accion: 'crear', entidad: 'jornaleros', entidadId: rows[0]!.id, detalle: { nombre: d.nombre }, ip: req.ip });
      return obtener(tx, rows[0]!.id);
    });
    res.status(201).json(j);
  });

  const editar = async (id: string, d: Record<string, unknown>, usuarioId: string, ip?: string) => {
    const { sets, values } = buildUpdate(d, CAMPOS, 2);
    if (!sets.length) throw badRequest('No hay cambios');
    return ctx.db.transaction(async (tx) => {
      const r2 = await tx.query(`UPDATE jornaleros SET ${sets.join(', ')} WHERE id = $1`, [id, ...values]);
      if (!r2.rowCount) throw notFound('Jornalero');
      const accion = d.activo === undefined ? 'editar' : d.activo ? 'activar' : 'desactivar';
      await auditar(tx, { usuarioId, accion, entidad: 'jornaleros', entidadId: id, detalle: d, ip });
      return obtener(tx, id);
    });
  };

  r.patch('/:id', can('jornaleros', 'editar'), async (req, res) => {
    res.json(await editar(idParam(req), body(req, jornaleroEditarSchema), req.user!.id, req.ip));
  });

  r.patch('/:id/estado', can('jornaleros', 'editar'), async (req, res) => {
    res.json(await editar(idParam(req), body(req, z.object({ activo: z.boolean() })), req.user!.id, req.ip));
  });

  return r;
}
