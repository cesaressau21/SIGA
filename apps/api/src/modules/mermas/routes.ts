import {
  type Merma,
  type MermaInput,
  type MermaResumen,
  MOTIVO_MERMA_ETIQUETA,
  type MotivoMerma,
  mermasFiltroSchema,
  mermasResumenSchema,
  mermaSchema,
  type Paginado,
} from '@siga/shared';
import { Router } from 'express';
import type { z } from 'zod';
import type { Queryable } from '../../db/client';
import { type AppContext, auditar, camel } from '../../lib/context';
import { notFound } from '../../lib/errors';
import { can, requireAuth } from '../../middleware/auth';
import { body, query } from '../../middleware/validate';
import { bloquearLote, descontar, insertarMovimiento } from '../inventario/service';

const FROM = `
    FROM mermas m
    JOIN lotes l ON l.id = m.lote_id
    JOIN bodegas b ON b.id = m.bodega_id
    JOIN cosechas co ON co.id = l.cosecha_id
    JOIN cultivos c ON c.id = co.cultivo_id
    JOIN productores p ON p.id = co.productor_id
    JOIN usuarios u ON u.id = m.responsable_id`;

const SELECT = `
  SELECT m.id, m.fecha, m.cantidad, l.unidad, m.motivo, m.observaciones, m.created_at,
         u.nombre AS responsable, c.nombre AS cultivo,
         trim(p.nombre || ' ' || coalesce(p.apellidos, '')) AS productor,
         json_build_object('id', l.id, 'codigo', l.codigo) AS lote,
         json_build_object('id', b.id, 'nombre', b.nombre) AS bodega
  ${FROM}`;

type Filtro = Omit<z.output<typeof mermasFiltroSchema>, 'page' | 'pageSize'>;

function where(f: Filtro, params: unknown[]): string {
  const cond: string[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    cond.push(sql.replace('?', `$${params.length}`));
  };
  if (f.desde) add('m.fecha >= ?', f.desde);
  if (f.hasta) add('m.fecha <= ?', f.hasta);
  if (f.motivo) add('m.motivo = ?', f.motivo);
  if (f.bodegaId) add('m.bodega_id = ?', f.bodegaId);
  if (f.cultivoId) add('co.cultivo_id = ?', f.cultivoId);
  if (f.productorId) add('co.productor_id = ?', f.productorId);
  if (f.loteId) add('m.lote_id = ?', f.loteId);
  return cond.length ? `WHERE ${cond.join(' AND ')}` : '';
}

async function obtener(q: Queryable, id: string): Promise<Merma> {
  const { rows } = await q.query<Record<string, unknown>>(`${SELECT} WHERE m.id = $1`, [id]);
  if (!rows[0]) throw notFound('Merma');
  return camel<Merma>(rows[0]);
}

export async function listar(ctx: AppContext, f: z.output<typeof mermasFiltroSchema>): Promise<Paginado<Merma>> {
  const params: unknown[] = [];
  const w = where(f, params);
  params.push(f.pageSize, (f.page - 1) * f.pageSize);
  const { rows } = await ctx.db.query<Record<string, unknown>>(
    `${SELECT.replace('SELECT m.id,', 'SELECT count(*) OVER() AS total, m.id,')} ${w}
      ORDER BY m.fecha DESC, m.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    data: rows.map(({ total: _t, ...m }) => camel<Merma>(m)),
    total: Number(rows[0]?.total ?? 0),
    page: f.page,
    pageSize: f.pageSize,
  };
}

const CLAVE: Record<z.output<typeof mermasResumenSchema>['agrupar'], string> = {
  productor: "trim(p.nombre || ' ' || coalesce(p.apellidos, ''))",
  cultivo: 'c.nombre',
  lote: 'l.codigo',
  bodega: 'b.nombre',
  periodo: "to_char(m.fecha, 'YYYY-MM')",
  motivo: 'm.motivo',
};

/** Pérdidas agrupadas por productor, cultivo, lote, bodega, periodo o motivo (separadas por unidad). */
export async function resumen(ctx: AppContext, f: z.output<typeof mermasResumenSchema>): Promise<MermaResumen[]> {
  const params: unknown[] = [];
  const w = where(f, params);
  const { rows } = await ctx.db.query<MermaResumen>(
    `SELECT ${CLAVE[f.agrupar]} AS clave, l.unidad, sum(m.cantidad) AS cantidad, count(*)::int AS registros
       ${FROM} ${w}
      GROUP BY 1, 2 ORDER BY ${f.agrupar === 'periodo' ? '1' : '3 DESC'}`,
    params,
  );
  return f.agrupar === 'motivo'
    ? rows.map((r) => ({ ...r, clave: MOTIVO_MERMA_ETIQUETA[r.clave as MotivoMerma] ?? r.clave }))
    : rows;
}

/** Registra la pérdida y descuenta el inventario con un movimiento «merma» en la misma transacción. */
export async function registrar(ctx: AppContext, d: MermaInput, usuarioId: string, ip?: string) {
  return ctx.db.transaction(async (tx) => {
    if (d.clientId) {
      const { rows } = await tx.query<{ id: string }>('SELECT id FROM mermas WHERE client_id = $1', [d.clientId]);
      if (rows[0]) return { merma: await obtener(tx, rows[0].id), duplicada: true };
    }
    const lote = await bloquearLote(tx, d.loteId, ['dado_de_baja', 'distribuido'], 'registrar la merma');
    await descontar(tx, lote, d.bodegaId, d.cantidad);
    const movimientoId = await insertarMovimiento(tx, {
      tipo: 'merma',
      loteId: lote.id,
      origen: d.bodegaId,
      cantidad: d.cantidad,
      motivo: MOTIVO_MERMA_ETIQUETA[d.motivo] + (d.observaciones ? `: ${d.observaciones}` : ''),
      usuarioId,
    });
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO mermas (client_id, lote_id, bodega_id, cantidad, motivo, fecha, observaciones, responsable_id, movimiento_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [d.clientId ?? null, lote.id, d.bodegaId, d.cantidad, d.motivo, d.fecha, d.observaciones, usuarioId, movimientoId],
    );
    await auditar(tx, {
      usuarioId,
      accion: 'crear',
      entidad: 'mermas',
      entidadId: rows[0]!.id,
      detalle: { codigo: lote.codigo, cantidad: d.cantidad, motivo: d.motivo },
      ip,
    });
    return { merma: await obtener(tx, rows[0]!.id), duplicada: false };
  });
}

export function mermasRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth(ctx));
  r.get('/', can('mermas', 'ver'), async (req, res) => {
    res.json(await listar(ctx, query(req, mermasFiltroSchema)));
  });
  r.get('/resumen', can('mermas', 'ver'), async (req, res) => {
    res.json(await resumen(ctx, query(req, mermasResumenSchema)));
  });
  r.post('/', can('mermas', 'crear'), async (req, res) => {
    const { merma, duplicada } = await registrar(ctx, body(req, mermaSchema), req.user!.id, req.ip);
    res.status(duplicada ? 200 : 201).json(merma);
  });
  return r;
}
