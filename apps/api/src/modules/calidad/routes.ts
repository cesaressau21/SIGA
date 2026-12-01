import {
  type Paginado,
  RESULTADO_CALIDAD_ETIQUETA,
  type Revision,
  type RevisionInput,
  revisionesFiltroSchema,
  revisionSchema,
} from '@siga/shared';
import { Router } from 'express';
import type { z } from 'zod';
import type { Queryable } from '../../db/client';
import { type AppContext, auditar, camel } from '../../lib/context';
import { notFound } from '../../lib/errors';
import { can, requireAuth } from '../../middleware/auth';
import { body, query } from '../../middleware/validate';
import { bloquearLote, cambiarEstadoAuto } from '../inventario/service';

const SELECT = `
  SELECT r.id, r.fecha, r.resultado, r.defectos, r.observaciones, u.nombre AS responsable,
         json_build_object('id', l.id, 'codigo', l.codigo) AS lote, c.nombre AS cultivo
    FROM revisiones_calidad r
    JOIN lotes l ON l.id = r.lote_id
    JOIN cosechas co ON co.id = l.cosecha_id
    JOIN cultivos c ON c.id = co.cultivo_id
    JOIN usuarios u ON u.id = r.responsable_id`;

async function obtener(q: Queryable, id: string): Promise<Revision> {
  const { rows } = await q.query<Record<string, unknown>>(`${SELECT} WHERE r.id = $1`, [id]);
  if (!rows[0]) throw notFound('Revisión');
  return camel<Revision>(rows[0]);
}

export async function listar(ctx: AppContext, f: z.output<typeof revisionesFiltroSchema>): Promise<Paginado<Revision>> {
  const cond: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    cond.push(sql.replace('?', `$${params.length}`));
  };
  if (f.loteId) add('r.lote_id = ?', f.loteId);
  if (f.resultado) add('r.resultado = ?', f.resultado);
  if (f.desde) add('r.fecha >= ?::date', f.desde);
  if (f.hasta) add("r.fecha < (?::date + interval '1 day')", f.hasta);
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  params.push(f.pageSize, (f.page - 1) * f.pageSize);
  const { rows } = await ctx.db.query<Record<string, unknown>>(
    `${SELECT.replace('SELECT r.id,', 'SELECT count(*) OVER() AS total, r.id,')} ${where}
      ORDER BY r.fecha DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    data: rows.map(({ total: _t, ...r }) => camel<Revision>(r)),
    total: Number(rows[0]?.total ?? 0),
    page: f.page,
    pageSize: f.pageSize,
  };
}

/**
 * Registra una inspección. Reglas automáticas de estado:
 * - «rechazado» retiene el lote (no puede salir hasta que se libere o se registre la merma);
 * - «aprobado» sobre un lote «en revisión» lo deja «disponible».
 */
export async function registrar(ctx: AppContext, d: RevisionInput, usuarioId: string, ip?: string) {
  return ctx.db.transaction(async (tx) => {
    if (d.clientId) {
      const { rows } = await tx.query<{ id: string }>('SELECT id FROM revisiones_calidad WHERE client_id = $1', [d.clientId]);
      if (rows[0]) return { revision: await obtener(tx, rows[0].id), duplicada: true };
    }
    const lote = await bloquearLote(tx, d.loteId, ['dado_de_baja', 'distribuido'], 'inspeccionar');
    const defectos = [...new Set(d.defectos)];
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO revisiones_calidad (client_id, lote_id, responsable_id, resultado, defectos, observaciones)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [d.clientId ?? null, lote.id, usuarioId, d.resultado, defectos, d.observaciones],
    );
    const motivo = `Inspección de calidad: ${RESULTADO_CALIDAD_ETIQUETA[d.resultado].toLowerCase()}`;
    if (d.resultado === 'rechazado') await cambiarEstadoAuto(tx, lote, 'retenido', motivo, usuarioId);
    else if (d.resultado === 'aprobado' && lote.estado === 'en_revision') {
      await cambiarEstadoAuto(tx, lote, 'disponible', motivo, usuarioId);
    }
    await auditar(tx, {
      usuarioId,
      accion: 'inspeccion',
      entidad: 'calidad',
      entidadId: rows[0]!.id,
      detalle: { codigo: lote.codigo, resultado: d.resultado },
      ip,
    });
    return { revision: await obtener(tx, rows[0]!.id), duplicada: false };
  });
}

export function calidadRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth(ctx));
  r.get('/', can('calidad', 'ver'), async (req, res) => {
    res.json(await listar(ctx, query(req, revisionesFiltroSchema)));
  });
  r.post('/', can('calidad', 'crear'), async (req, res) => {
    const { revision, duplicada } = await registrar(ctx, body(req, revisionSchema), req.user!.id, req.ip);
    res.status(duplicada ? 200 : 201).json(revision);
  });
  return r;
}
