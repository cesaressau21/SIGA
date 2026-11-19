import type {
  Paginado,
  Productor,
  ProductorDetalle,
  ProductorEditarInput,
  ProductorInput,
  productoresFiltroSchema,
} from '@siga/shared';
import type { z } from 'zod';
import type { Queryable } from '../../db/client';
import { type AppContext, auditar, buildUpdate, camel } from '../../lib/context';
import { badRequest, notFound } from '../../lib/errors';

const SELECT = `
  SELECT p.id, p.codigo, p.nombre, p.apellidos, p.curp, p.telefono, p.email, p.direccion,
         p.comunidad, p.notas, p.activo, p.created_at,
         COALESCE((SELECT json_agg(json_build_object('id', c.id, 'nombre', c.nombre,
                                                     'superficieHa', pc.superficie_ha) ORDER BY c.nombre)
                     FROM productor_cultivos pc JOIN cultivos c ON c.id = pc.cultivo_id
                    WHERE pc.productor_id = p.id), '[]'::json) AS cultivos
    FROM productores p`;

const COLUMNAS: Record<string, string> = {
  nombre: 'nombre',
  apellidos: 'apellidos',
  curp: 'curp',
  telefono: 'telefono',
  email: 'email',
  direccion: 'direccion',
  comunidad: 'comunidad',
  notas: 'notas',
};

type Filtro = z.output<typeof productoresFiltroSchema>;

export async function listar(ctx: AppContext, f: Filtro): Promise<Paginado<Productor>> {
  const cond: string[] = [];
  const params: unknown[] = [];
  if (f.q) {
    params.push(`%${f.q}%`);
    cond.push(`(p.codigo ILIKE $${params.length} OR p.nombre ILIKE $${params.length}
               OR p.apellidos ILIKE $${params.length} OR p.comunidad ILIKE $${params.length}
               OR (p.nombre || ' ' || coalesce(p.apellidos, '')) ILIKE $${params.length})`);
  }
  if (f.activo !== undefined) {
    params.push(f.activo);
    cond.push(`p.activo = $${params.length}`);
  }
  if (f.cultivoId) {
    params.push(f.cultivoId);
    cond.push(`EXISTS (SELECT 1 FROM productor_cultivos x WHERE x.productor_id = p.id AND x.cultivo_id = $${params.length})`);
  }
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  params.push(f.pageSize, (f.page - 1) * f.pageSize);
  const { rows } = await ctx.db.query<Record<string, unknown>>(
    `SELECT *, count(*) OVER() AS total FROM (${SELECT} ${where}) t
      ORDER BY nombre, apellidos LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    data: rows.map(({ total: _t, ...p }) => camel<Productor>(p)),
    total: Number(rows[0]?.total ?? 0),
    page: f.page,
    pageSize: f.pageSize,
  };
}

async function obtenerBase(q: Queryable, id: string): Promise<Productor> {
  const { rows } = await q.query<Record<string, unknown>>(`${SELECT} WHERE p.id = $1`, [id]);
  if (!rows[0]) throw notFound('Productor');
  return camel<Productor>(rows[0]);
}

export async function obtener(ctx: AppContext, id: string): Promise<ProductorDetalle> {
  const base = await obtenerBase(ctx.db, id);
  const { rows } = await ctx.db.query<{ cultivo: string; unidad: string; cantidad: number; cosechas: number }>(
    `SELECT c.nombre AS cultivo, co.unidad, sum(co.cantidad) AS cantidad, count(*)::int AS cosechas
       FROM cosechas co JOIN cultivos c ON c.id = co.cultivo_id
      WHERE co.productor_id = $1
      GROUP BY c.nombre, co.unidad ORDER BY c.nombre`,
    [id],
  );
  const { rows: res } = await ctx.db.query<{ total: number; ultima: string | null }>(
    'SELECT count(*)::int AS total, max(fecha) AS ultima FROM cosechas WHERE productor_id = $1',
    [id],
  );
  return {
    ...base,
    produccion: rows as ProductorDetalle['produccion'],
    totalCosechas: res[0]?.total ?? 0,
    ultimaCosecha: res[0]?.ultima ?? null,
  };
}

async function guardarCultivos(q: Queryable, productorId: string, cultivos: NonNullable<ProductorInput['cultivos']>) {
  const ids = cultivos.map((c) => c.cultivoId);
  if (new Set(ids).size !== ids.length) throw badRequest('Hay cultivos repetidos');
  if (ids.length) {
    const { rows } = await q.query<{ n: number }>('SELECT count(*)::int AS n FROM cultivos WHERE id = ANY($1::uuid[])', [
      ids,
    ]);
    if (rows[0]?.n !== ids.length) throw badRequest('Alguno de los cultivos no existe');
  }
  await q.query('DELETE FROM productor_cultivos WHERE productor_id = $1 AND NOT (cultivo_id = ANY($2::uuid[]))', [
    productorId,
    ids,
  ]);
  for (const c of cultivos) {
    await q.query(
      `INSERT INTO productor_cultivos (productor_id, cultivo_id, superficie_ha) VALUES ($1, $2, $3)
       ON CONFLICT (productor_id, cultivo_id) DO UPDATE SET superficie_ha = EXCLUDED.superficie_ha`,
      [productorId, c.cultivoId, c.superficieHa ?? null],
    );
  }
}

export async function crear(ctx: AppContext, d: ProductorInput, usuarioId: string, ip?: string): Promise<Productor> {
  return ctx.db.transaction(async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO productores (nombre, apellidos, curp, telefono, email, direccion, comunidad, notas)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [d.nombre, d.apellidos, d.curp, d.telefono, d.email, d.direccion, d.comunidad, d.notas],
    );
    const id = rows[0]!.id;
    if (d.cultivos?.length) await guardarCultivos(tx, id, d.cultivos);
    await auditar(tx, { usuarioId, accion: 'crear', entidad: 'productores', entidadId: id, detalle: { nombre: d.nombre }, ip });
    return obtenerBase(tx, id);
  });
}

export async function editar(
  ctx: AppContext,
  id: string,
  d: ProductorEditarInput & { activo?: boolean },
  usuarioId: string,
  ip?: string,
): Promise<Productor> {
  return ctx.db.transaction(async (tx) => {
    const { sets, values } = buildUpdate(d, { ...COLUMNAS, activo: 'activo' }, 2);
    if (sets.length) {
      const r = await tx.query(`UPDATE productores SET ${sets.join(', ')} WHERE id = $1`, [id, ...values]);
      if (!r.rowCount) throw notFound('Productor');
    } else {
      await obtenerBase(tx, id);
    }
    if (d.cultivos) await guardarCultivos(tx, id, d.cultivos);
    const accion = d.activo === undefined ? 'editar' : d.activo ? 'activar' : 'desactivar';
    await auditar(tx, { usuarioId, accion, entidad: 'productores', entidadId: id, detalle: d, ip });
    return obtenerBase(tx, id);
  });
}
