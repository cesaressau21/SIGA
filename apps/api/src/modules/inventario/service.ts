import {
  type AjusteInput,
  ESTADO_LOTE_ETIQUETA,
  type EstadoLote,
  type Existencia,
  type existenciasFiltroSchema,
  type Movimiento,
  type movimientosFiltroSchema,
  type NivelMinimoInput,
  type Paginado,
  type ResumenInventario,
  type SalidaInput,
  type TipoMovimiento,
  type TransferenciaInput,
} from '@siga/shared';
import type { z } from 'zod';
import type { Queryable } from '../../db/client';
import { type AppContext, auditar, camel } from '../../lib/context';
import { badRequest, conflict, notFound } from '../../lib/errors';

const EPS = 0.0005;
const r3 = (n: number) => Number(n.toFixed(3));

export interface LoteBloqueado {
  id: string;
  codigo: string;
  estado: EstadoLote;
  unidad: string;
}

/**
 * Bloquea la fila del lote durante la transacción. Todas las operaciones que tocan
 * existencias de un lote pasan por aquí primero, así se serializan por lote y el orden
 * de bloqueo es siempre el mismo (lote → inventario), lo que evita interbloqueos.
 */
export async function bloquearLote(tx: Queryable, loteId: string, prohibidos: EstadoLote[], operacion: string) {
  const { rows } = await tx.query<LoteBloqueado>(
    'SELECT id, codigo, estado, unidad FROM lotes WHERE id = $1 FOR UPDATE',
    [loteId],
  );
  const lote = rows[0];
  if (!lote) throw notFound('Lote');
  if (prohibidos.includes(lote.estado)) {
    throw conflict(
      'LOTE_NO_DISPONIBLE',
      `No se puede ${operacion}: el lote ${lote.codigo} está «${ESTADO_LOTE_ETIQUETA[lote.estado].toLowerCase()}».`,
    );
  }
  return lote;
}

async function bodegaActiva(tx: Queryable, bodegaId: string) {
  const { rows } = await tx.query<{ activo: boolean; nombre: string }>('SELECT activo, nombre FROM bodegas WHERE id = $1', [
    bodegaId,
  ]);
  if (!rows[0]) throw notFound('Bodega');
  if (!rows[0].activo) throw badRequest(`La bodega ${rows[0].nombre} está desactivada`);
}

/**
 * Descuenta existencia de forma atómica: la condición `cantidad >= $3` en el mismo UPDATE
 * impide que dos operaciones simultáneas dejen el inventario en negativo.
 */
export async function descontar(tx: Queryable, lote: LoteBloqueado, bodegaId: string, cantidad: number) {
  const { rows } = await tx.query<{ cantidad: number }>(
    `UPDATE inventario SET cantidad = cantidad - $3
      WHERE lote_id = $1 AND bodega_id = $2 AND cantidad >= $3 RETURNING cantidad`,
    [lote.id, bodegaId, cantidad],
  );
  if (rows[0]) return rows[0].cantidad;
  const { rows: actual } = await tx.query<{ cantidad: number }>(
    'SELECT cantidad FROM inventario WHERE lote_id = $1 AND bodega_id = $2',
    [lote.id, bodegaId],
  );
  const disponible = actual[0]?.cantidad ?? 0;
  throw conflict(
    'EXISTENCIA_INSUFICIENTE',
    `Existencia insuficiente: el lote ${lote.codigo} tiene ${r3(disponible)} ${lote.unidad} en esa bodega.`,
    { disponible },
  );
}

async function sumar(tx: Queryable, loteId: string, bodegaId: string, cantidad: number) {
  await tx.query(
    `INSERT INTO inventario (lote_id, bodega_id, cantidad) VALUES ($1, $2, $3)
     ON CONFLICT (lote_id, bodega_id) DO UPDATE SET cantidad = inventario.cantidad + EXCLUDED.cantidad`,
    [loteId, bodegaId, cantidad],
  );
}

interface MovimientoNuevo {
  clientId?: string;
  tipo: TipoMovimiento;
  loteId: string;
  origen?: string | null;
  destino?: string | null;
  cantidad: number;
  destinoExterno?: string | null;
  motivo?: string | null;
  usuarioId: string;
}

export async function insertarMovimiento(tx: Queryable, m: MovimientoNuevo): Promise<number> {
  const { rows } = await tx.query<{ id: number }>(
    `INSERT INTO movimientos_inventario
       (client_id, tipo, lote_id, bodega_origen_id, bodega_destino_id, cantidad, destino, motivo, usuario_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [m.clientId ?? null, m.tipo, m.loteId, m.origen ?? null, m.destino ?? null, m.cantidad, m.destinoExterno ?? null, m.motivo ?? null, m.usuarioId],
  );
  return rows[0]!.id;
}

export async function cambiarEstadoAuto(tx: Queryable, lote: LoteBloqueado, nuevo: EstadoLote, motivo: string, usuarioId: string) {
  if (lote.estado === nuevo) return;
  await tx.query('UPDATE lotes SET estado = $2 WHERE id = $1', [lote.id, nuevo]);
  await tx.query(
    'INSERT INTO lote_estados (lote_id, estado_anterior, estado_nuevo, motivo, usuario_id) VALUES ($1, $2, $3, $4, $5)',
    [lote.id, lote.estado, nuevo, motivo, usuarioId],
  );
  lote.estado = nuevo;
}


async function movimientoExistente(tx: Queryable, clientId?: string): Promise<number | null> {
  if (!clientId) return null;
  const { rows } = await tx.query<{ id: number }>('SELECT id FROM movimientos_inventario WHERE client_id = $1', [clientId]);
  return rows[0]?.id ?? null;
}

// ───────────── Operaciones ─────────────
export async function registrarSalida(ctx: AppContext, d: SalidaInput, usuarioId: string, ip?: string) {
  return ctx.db.transaction(async (tx) => {
    const previo = await movimientoExistente(tx, d.clientId);
    if (previo) return { movimiento: await obtenerMovimiento(tx, previo), duplicado: true };

    const lote = await bloquearLote(
      tx,
      d.loteId,
      ['en_revision', 'retenido', 'distribuido', 'dado_de_baja'],
      'registrar la salida',
    );
    await descontar(tx, lote, d.bodegaId, d.cantidad);
    const id = await insertarMovimiento(tx, {
      clientId: d.clientId,
      tipo: 'salida',
      loteId: lote.id,
      origen: d.bodegaId,
      cantidad: d.cantidad,
      destinoExterno: d.destino,
      motivo: d.motivo,
      usuarioId,
    });
    // El estado de distribución se calcula a partir de la existencia restante.
    const { rows } = await tx.query<{ total: number }>(
      'SELECT COALESCE(sum(cantidad), 0) AS total FROM inventario WHERE lote_id = $1',
      [lote.id],
    );
    const restante = rows[0]!.total;
    await cambiarEstadoAuto(
      tx,
      lote,
      restante <= EPS ? 'distribuido' : 'parcialmente_distribuido',
      `Salida hacia ${d.destino}`,
      usuarioId,
    );
    await auditar(tx, {
      usuarioId,
      accion: 'salida',
      entidad: 'inventario',
      entidadId: lote.id,
      detalle: { codigo: lote.codigo, bodegaId: d.bodegaId, cantidad: d.cantidad, destino: d.destino },
      ip,
    });
    return { movimiento: await obtenerMovimiento(tx, id), duplicado: false };
  });
}

export async function registrarTransferencia(ctx: AppContext, d: TransferenciaInput, usuarioId: string, ip?: string) {
  return ctx.db.transaction(async (tx) => {
    const previo = await movimientoExistente(tx, d.clientId);
    if (previo) return { movimiento: await obtenerMovimiento(tx, previo), duplicado: true };

    const lote = await bloquearLote(tx, d.loteId, ['distribuido', 'dado_de_baja'], 'transferir');
    await bodegaActiva(tx, d.bodegaDestinoId);
    await descontar(tx, lote, d.bodegaOrigenId, d.cantidad);
    await sumar(tx, lote.id, d.bodegaDestinoId, d.cantidad);
    const id = await insertarMovimiento(tx, {
      clientId: d.clientId,
      tipo: 'transferencia',
      loteId: lote.id,
      origen: d.bodegaOrigenId,
      destino: d.bodegaDestinoId,
      cantidad: d.cantidad,
      motivo: d.motivo,
      usuarioId,
    });
    await auditar(tx, {
      usuarioId,
      accion: 'transferencia',
      entidad: 'inventario',
      entidadId: lote.id,
      detalle: { codigo: lote.codigo, de: d.bodegaOrigenId, a: d.bodegaDestinoId, cantidad: d.cantidad },
      ip,
    });
    return { movimiento: await obtenerMovimiento(tx, id), duplicado: false };
  });
}

export async function registrarAjuste(ctx: AppContext, d: AjusteInput, usuarioId: string, ip?: string) {
  return ctx.db.transaction(async (tx) => {
    const previo = await movimientoExistente(tx, d.clientId);
    if (previo) return { movimiento: await obtenerMovimiento(tx, previo), duplicado: true };

    const lote = await bloquearLote(tx, d.loteId, ['dado_de_baja'], 'ajustar');
    if (d.sentido === 'disminucion') {
      await descontar(tx, lote, d.bodegaId, d.cantidad);
    } else {
      await bodegaActiva(tx, d.bodegaId);
      await sumar(tx, lote.id, d.bodegaId, d.cantidad);
    }
    const id = await insertarMovimiento(tx, {
      clientId: d.clientId,
      tipo: 'ajuste',
      loteId: lote.id,
      origen: d.sentido === 'disminucion' ? d.bodegaId : null,
      destino: d.sentido === 'aumento' ? d.bodegaId : null,
      cantidad: d.cantidad,
      motivo: d.motivo,
      usuarioId,
    });
    await auditar(tx, {
      usuarioId,
      accion: 'ajuste',
      entidad: 'inventario',
      entidadId: lote.id,
      detalle: { codigo: lote.codigo, bodegaId: d.bodegaId, sentido: d.sentido, cantidad: d.cantidad, motivo: d.motivo },
      ip,
    });
    return { movimiento: await obtenerMovimiento(tx, id), duplicado: false };
  });
}

// ───────────── Consultas ─────────────
const MOV_SELECT = `
  SELECT m.id, m.tipo, m.fecha, m.cantidad, l.unidad, m.destino, m.motivo,
         json_build_object('id', l.id, 'codigo', l.codigo) AS lote,
         c.nombre AS cultivo,
         CASE WHEN bo.id IS NULL THEN NULL ELSE json_build_object('id', bo.id, 'nombre', bo.nombre) END AS bodega_origen,
         CASE WHEN bd.id IS NULL THEN NULL ELSE json_build_object('id', bd.id, 'nombre', bd.nombre) END AS bodega_destino,
         u.nombre AS usuario
    FROM movimientos_inventario m
    JOIN lotes l ON l.id = m.lote_id
    JOIN cosechas co ON co.id = l.cosecha_id
    JOIN cultivos c ON c.id = co.cultivo_id
    LEFT JOIN bodegas bo ON bo.id = m.bodega_origen_id
    LEFT JOIN bodegas bd ON bd.id = m.bodega_destino_id
    JOIN usuarios u ON u.id = m.usuario_id`;

export async function obtenerMovimiento(q: Queryable, id: number): Promise<Movimiento> {
  const { rows } = await q.query<Record<string, unknown>>(`${MOV_SELECT} WHERE m.id = $1`, [id]);
  if (!rows[0]) throw notFound('Movimiento');
  return camel<Movimiento>(rows[0]);
}

export async function listarMovimientos(
  ctx: AppContext,
  f: z.output<typeof movimientosFiltroSchema>,
): Promise<Paginado<Movimiento>> {
  const cond: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    cond.push(sql.replaceAll('?', `$${params.length}`));
  };
  if (f.tipo) add('m.tipo = ?', f.tipo);
  if (f.loteId) add('m.lote_id = ?', f.loteId);
  if (f.bodegaId) add('(m.bodega_origen_id = ? OR m.bodega_destino_id = ?)', f.bodegaId);
  if (f.desde) add('m.fecha >= ?::date', f.desde);
  if (f.hasta) add("m.fecha < (?::date + interval '1 day')", f.hasta);
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  params.push(f.pageSize, (f.page - 1) * f.pageSize);
  const { rows } = await ctx.db.query<Record<string, unknown>>(
    `${MOV_SELECT.replace('SELECT m.id,', 'SELECT count(*) OVER() AS total, m.id,')} ${where}
      ORDER BY m.fecha DESC, m.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    data: rows.map(({ total: _t, ...m }) => camel<Movimiento>(m)),
    total: Number(rows[0]?.total ?? 0),
    page: f.page,
    pageSize: f.pageSize,
  };
}

/** Existencias por lote y bodega (sólo filas con cantidad > 0). */
export async function listarExistencias(
  ctx: AppContext,
  f: z.output<typeof existenciasFiltroSchema>,
): Promise<Paginado<Existencia>> {
  const cond = ['i.cantidad > 0'];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    cond.push(sql.replaceAll('?', `$${params.length}`));
  };
  if (f.bodegaId) add('i.bodega_id = ?', f.bodegaId);
  if (f.cultivoId) add('co.cultivo_id = ?', f.cultivoId);
  if (f.q) add('(l.codigo ILIKE ? OR p.nombre ILIKE ? OR p.apellidos ILIKE ?)', `%${f.q}%`);
  params.push(f.pageSize, (f.page - 1) * f.pageSize);
  const { rows } = await ctx.db.query<Record<string, unknown>>(
    `SELECT count(*) OVER() AS total, l.id AS lote_id, l.codigo AS lote_codigo, l.estado, l.unidad, i.cantidad, i.updated_at,
            json_build_object('id', b.id, 'nombre', b.nombre) AS bodega,
            json_build_object('id', c.id, 'nombre', c.nombre) AS cultivo,
            json_build_object('id', p.id, 'nombre', trim(p.nombre || ' ' || coalesce(p.apellidos, ''))) AS productor
       FROM inventario i
       JOIN lotes l ON l.id = i.lote_id
       JOIN bodegas b ON b.id = i.bodega_id
       JOIN cosechas co ON co.id = l.cosecha_id
       JOIN cultivos c ON c.id = co.cultivo_id
       JOIN productores p ON p.id = co.productor_id
      WHERE ${cond.join(' AND ')}
      ORDER BY b.nombre, c.nombre, l.codigo
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    data: rows.map(({ total: _t, ...e }) => camel<Existencia>(e)),
    total: Number(rows[0]?.total ?? 0),
    page: f.page,
    pageSize: f.pageSize,
  };
}

/**
 * Existencia agregada por bodega, cultivo y unidad, comparada con el nivel mínimo.
 * Incluye combinaciones con mínimo configurado aunque la existencia sea cero.
 */
export async function resumen(ctx: AppContext, soloBajos = false): Promise<ResumenInventario[]> {
  const { rows } = await ctx.db.query<Record<string, unknown>>(
    `WITH stock AS (
       SELECT i.bodega_id, co.cultivo_id, l.unidad, sum(i.cantidad) AS cantidad,
              count(*) FILTER (WHERE i.cantidad > 0)::int AS lotes
         FROM inventario i JOIN lotes l ON l.id = i.lote_id JOIN cosechas co ON co.id = l.cosecha_id
        GROUP BY 1, 2, 3
     ), combinado AS (
       SELECT COALESCE(s.bodega_id, n.bodega_id) AS bodega_id,
              COALESCE(s.cultivo_id, n.cultivo_id) AS cultivo_id,
              COALESCE(s.unidad, n.unidad) AS unidad,
              COALESCE(s.cantidad, 0) AS cantidad,
              COALESCE(s.lotes, 0) AS lotes,
              n.cantidad_minima AS minimo
         FROM stock s
         FULL OUTER JOIN niveles_minimos n
           ON n.bodega_id = s.bodega_id AND n.cultivo_id = s.cultivo_id AND n.unidad = s.unidad
     )
     SELECT x.unidad, x.cantidad, x.lotes, x.minimo,
            (x.minimo IS NOT NULL AND x.cantidad < x.minimo) AS bajo,
            json_build_object('id', b.id, 'nombre', b.nombre) AS bodega,
            json_build_object('id', c.id, 'nombre', c.nombre) AS cultivo
       FROM combinado x JOIN bodegas b ON b.id = x.bodega_id JOIN cultivos c ON c.id = x.cultivo_id
      WHERE (x.cantidad > 0 OR x.minimo IS NOT NULL) ${soloBajos ? 'AND x.minimo IS NOT NULL AND x.cantidad < x.minimo' : ''}
      ORDER BY b.nombre, c.nombre, x.unidad`,
  );
  return rows.map((r) => camel<ResumenInventario>(r));
}

export async function guardarNivelMinimo(ctx: AppContext, d: NivelMinimoInput, usuarioId: string, ip?: string) {
  await ctx.db.transaction(async (tx) => {
    await bodegaActiva(tx, d.bodegaId);
    if (d.cantidadMinima === null) {
      await tx.query('DELETE FROM niveles_minimos WHERE bodega_id = $1 AND cultivo_id = $2 AND unidad = $3', [
        d.bodegaId,
        d.cultivoId,
        d.unidad,
      ]);
    } else {
      await tx.query(
        `INSERT INTO niveles_minimos (bodega_id, cultivo_id, unidad, cantidad_minima) VALUES ($1, $2, $3, $4)
         ON CONFLICT (bodega_id, cultivo_id, unidad) DO UPDATE SET cantidad_minima = EXCLUDED.cantidad_minima, updated_at = now()`,
        [d.bodegaId, d.cultivoId, d.unidad, d.cantidadMinima],
      );
    }
    await auditar(tx, { usuarioId, accion: 'nivel_minimo', entidad: 'inventario', detalle: d, ip });
  });
}
