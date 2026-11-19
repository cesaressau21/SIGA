import type {
  Cosecha,
  CosechaDetalle,
  CosechaEditarInput,
  CosechaInput,
  cosechasFiltroSchema,
  Paginado,
} from '@siga/shared';
import type { z } from 'zod';
import type { Queryable } from '../../db/client';
import { type AppContext, auditar, buildUpdate, camel } from '../../lib/context';
import { badRequest, conflict, notFound } from '../../lib/errors';
import * as lotes from '../lotes/service';

const SELECT = `
  SELECT co.id, co.codigo, co.fecha, co.cantidad, co.unidad, co.observaciones, co.created_at,
         json_build_object('id', p.id, 'codigo', p.codigo,
                           'nombre', trim(p.nombre || ' ' || coalesce(p.apellidos, ''))) AS productor,
         json_build_object('id', c.id, 'nombre', c.nombre) AS cultivo,
         json_build_object('id', u.id, 'nombre', u.nombre) AS registrado_por,
         COALESCE(lt.asignado, 0) AS cantidad_en_lotes,
         COALESCE(lt.lotes, 0) AS lotes
    FROM cosechas co
    JOIN productores p ON p.id = co.productor_id
    JOIN cultivos c ON c.id = co.cultivo_id
    JOIN usuarios u ON u.id = co.registrado_por
    LEFT JOIN LATERAL (SELECT sum(cantidad_inicial) AS asignado, count(*)::int AS lotes
                         FROM lotes WHERE cosecha_id = co.id) lt ON true`;

type Filtro = z.output<typeof cosechasFiltroSchema>;

export async function listar(ctx: AppContext, f: Filtro): Promise<Paginado<Cosecha>> {
  const cond: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    cond.push(sql.replaceAll('?', `$${params.length}`));
  };
  if (f.q) add(`(co.codigo ILIKE ? OR p.nombre ILIKE ? OR p.apellidos ILIKE ? OR c.nombre ILIKE ?)`, `%${f.q}%`);
  if (f.productorId) add('co.productor_id = ?', f.productorId);
  if (f.cultivoId) add('co.cultivo_id = ?', f.cultivoId);
  if (f.desde) add('co.fecha >= ?', f.desde);
  if (f.hasta) add('co.fecha <= ?', f.hasta);
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  params.push(f.pageSize, (f.page - 1) * f.pageSize);
  const { rows } = await ctx.db.query<Record<string, unknown>>(
    `${SELECT.replace('SELECT co.id,', 'SELECT count(*) OVER() AS total, co.id,')} ${where}
      ORDER BY co.fecha DESC, co.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    data: rows.map(({ total: _t, ...c }) => camel<Cosecha>(c)),
    total: Number(rows[0]?.total ?? 0),
    page: f.page,
    pageSize: f.pageSize,
  };
}

async function obtenerBase(q: Queryable, id: string): Promise<Cosecha> {
  const { rows } = await q.query<Record<string, unknown>>(`${SELECT} WHERE co.id = $1`, [id]);
  if (!rows[0]) throw notFound('Cosecha');
  return camel<Cosecha>(rows[0]);
}

export async function obtener(ctx: AppContext, id: string, q: Queryable = ctx.db): Promise<CosechaDetalle> {
  const base = await obtenerBase(q, id);
  const l = await lotes.listar(ctx, { cosechaId: id, page: 1, pageSize: 100 }, q);
  return { ...base, detalleLotes: l.data };
}

/**
 * Registra una cosecha (y opcionalmente sus lotes) en una sola transacción.
 * Es idempotente cuando se envía `clientId`: reenviar la misma operación devuelve la existente.
 */
export async function crear(
  ctx: AppContext,
  d: CosechaInput,
  usuarioId: string,
  ip?: string,
): Promise<{ cosecha: CosechaDetalle; duplicada: boolean }> {
  return ctx.db.transaction(async (tx) => {
    if (d.clientId) {
      const { rows } = await tx.query<{ id: string }>('SELECT id FROM cosechas WHERE client_id = $1', [d.clientId]);
      if (rows[0]) return { cosecha: await obtener(ctx, rows[0].id, tx), duplicada: true };
    }

    const { rows: ps } = await tx.query<{ activo: boolean }>('SELECT activo FROM productores WHERE id = $1', [
      d.productorId,
    ]);
    if (!ps[0]) throw notFound('Productor');
    if (!ps[0].activo) throw badRequest('El productor está desactivado');
    const { rows: cs } = await tx.query<{ activo: boolean }>('SELECT activo FROM cultivos WHERE id = $1', [d.cultivoId]);
    if (!cs[0]) throw notFound('Cultivo');
    if (!cs[0].activo) throw badRequest('El cultivo está desactivado');

    const totalLotes = (d.lotes ?? []).reduce((s, l) => s + l.cantidad, 0);
    if (totalLotes > d.cantidad + 0.0005) {
      throw conflict('CANTIDAD_EXCEDE_COSECHA', 'La suma de los lotes supera la cantidad cosechada');
    }

    const { rows } = await tx.query<{ id: string; codigo: string }>(
      `INSERT INTO cosechas (client_id, productor_id, cultivo_id, fecha, cantidad, unidad, observaciones, registrado_por)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, codigo`,
      [d.clientId ?? null, d.productorId, d.cultivoId, d.fecha, d.cantidad, d.unidad, d.observaciones, usuarioId],
    );
    const cosecha = rows[0]!;
    // El productor queda asociado automáticamente al cultivo cosechado.
    await tx.query(
      'INSERT INTO productor_cultivos (productor_id, cultivo_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [d.productorId, d.cultivoId],
    );
    await auditar(tx, {
      usuarioId,
      accion: 'crear',
      entidad: 'cosechas',
      entidadId: cosecha.id,
      detalle: { codigo: cosecha.codigo, cantidad: d.cantidad, unidad: d.unidad },
      ip,
    });
    for (const l of d.lotes ?? []) {
      await lotes.crearEnTransaccion(tx, { ...l, cosechaId: cosecha.id }, usuarioId, ip);
    }
    return { cosecha: await obtener(ctx, cosecha.id, tx), duplicada: false };
  });
}

export async function editar(
  ctx: AppContext,
  id: string,
  d: CosechaEditarInput,
  usuarioId: string,
  ip?: string,
): Promise<CosechaDetalle> {
  return ctx.db.transaction(async (tx) => {
    const { rows } = await tx.query<{ cantidad: number }>('SELECT cantidad FROM cosechas WHERE id = $1 FOR UPDATE', [id]);
    if (!rows[0]) throw notFound('Cosecha');
    if (d.cantidad !== undefined) {
      const { rows: s } = await tx.query<{ asignado: number }>(
        'SELECT COALESCE(sum(cantidad_inicial), 0) AS asignado FROM lotes WHERE cosecha_id = $1',
        [id],
      );
      if (d.cantidad + 0.0005 < s[0]!.asignado) {
        throw conflict(
          'CANTIDAD_MENOR_A_LOTES',
          `La cantidad no puede ser menor a lo ya asignado en lotes (${s[0]!.asignado})`,
        );
      }
    }
    const { sets, values } = buildUpdate(d, { fecha: 'fecha', cantidad: 'cantidad', observaciones: 'observaciones' }, 2);
    if (!sets.length) throw badRequest('No hay cambios');
    await tx.query(`UPDATE cosechas SET ${sets.join(', ')} WHERE id = $1`, [id, ...values]);
    await auditar(tx, {
      usuarioId,
      accion: 'editar',
      entidad: 'cosechas',
      entidadId: id,
      detalle: { antes: { cantidad: rows[0].cantidad }, cambios: d },
      ip,
    });
    return obtener(ctx, id, tx);
  });
}
