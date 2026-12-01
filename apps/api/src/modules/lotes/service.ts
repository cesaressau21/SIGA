import {
  ESTADO_LOTE_ETIQUETA,
  type EstadoLote,
  type EventoTraza,
  type Lote,
  type LoteCrearInput,
  lotesFiltroSchema,
  type Paginado,
  type TipoMovimiento,
  type Trazabilidad,
} from '@siga/shared';
import type { z } from 'zod';
import type { Queryable } from '../../db/client';
import { type AppContext, auditar, camel } from '../../lib/context';
import { badRequest, conflict, notFound } from '../../lib/errors';

/** Tolerancia para comparar cantidades numeric(14,3) convertidas a number. */
const EPS = 0.0005;

export const LOTE_SELECT = `
  SELECT l.id, l.codigo, l.estado, l.cantidad_inicial, l.unidad, l.ubicacion, l.created_at,
         json_build_object('id', co.id, 'codigo', co.codigo, 'fecha', co.fecha) AS cosecha,
         json_build_object('id', p.id, 'codigo', p.codigo,
                           'nombre', trim(p.nombre || ' ' || coalesce(p.apellidos, ''))) AS productor,
         json_build_object('id', c.id, 'nombre', c.nombre) AS cultivo,
         COALESCE(inv.cantidad, 0) AS cantidad_disponible,
         COALESCE(inv.bodegas, '[]'::json) AS bodegas
    FROM lotes l
    JOIN cosechas co ON co.id = l.cosecha_id
    JOIN productores p ON p.id = co.productor_id
    JOIN cultivos c ON c.id = co.cultivo_id
    LEFT JOIN LATERAL (
      SELECT sum(i.cantidad) AS cantidad,
             json_agg(json_build_object('id', b.id, 'nombre', b.nombre, 'cantidad', i.cantidad)
                      ORDER BY b.nombre) FILTER (WHERE i.cantidad > 0) AS bodegas
        FROM inventario i JOIN bodegas b ON b.id = i.bodega_id
       WHERE i.lote_id = l.id
    ) inv ON true`;

type Filtro = z.output<typeof lotesFiltroSchema>;

export async function listar(ctx: AppContext, f: Filtro, q: Queryable = ctx.db): Promise<Paginado<Lote>> {
  const cond: string[] = [];
  const params: unknown[] = [];
  /** Agrega una condición; cada `?` se sustituye por el mismo parámetro. */
  const add = (sql: string, v: unknown) => {
    params.push(v);
    cond.push(sql.replaceAll('?', `$${params.length}`));
  };
  if (f.q) add('(l.codigo ILIKE ? OR co.codigo ILIKE ? OR p.nombre ILIKE ?)', `%${f.q}%`);
  if (f.estado) add('l.estado = ?', f.estado);
  if (f.cultivoId) add('co.cultivo_id = ?', f.cultivoId);
  if (f.productorId) add('co.productor_id = ?', f.productorId);
  if (f.cosechaId) add('l.cosecha_id = ?', f.cosechaId);
  if (f.bodegaId) add('EXISTS (SELECT 1 FROM inventario x WHERE x.lote_id = l.id AND x.cantidad > 0 AND x.bodega_id = ?)', f.bodegaId);
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  params.push(f.pageSize, (f.page - 1) * f.pageSize);
  const { rows } = await q.query<Record<string, unknown>>(
    `${LOTE_SELECT.replace('SELECT l.id,', 'SELECT count(*) OVER() AS total, l.id,')} ${where}
      ORDER BY l.created_at DESC, l.codigo DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    data: rows.map(({ total: _t, ...l }) => camel<Lote>(l)),
    total: Number(rows[0]?.total ?? 0),
    page: f.page,
    pageSize: f.pageSize,
  };
}

export async function obtener(q: Queryable, id: string): Promise<Lote> {
  const { rows } = await q.query<Record<string, unknown>>(`${LOTE_SELECT} WHERE l.id = $1`, [id]);
  if (!rows[0]) throw notFound('Lote');
  return camel<Lote>(rows[0]);
}

export async function obtenerPorCodigo(q: Queryable, codigo: string): Promise<Lote> {
  const { rows } = await q.query<Record<string, unknown>>(`${LOTE_SELECT} WHERE l.codigo = upper($1)`, [codigo.trim()]);
  if (!rows[0]) throw notFound('Lote');
  return camel<Lote>(rows[0]);
}

/**
 * Crea un lote a partir de una cosecha dentro de una transacción existente:
 * 1) bloquea la cosecha para serializar la asignación de cantidades,
 * 2) valida que la suma de lotes no supere lo cosechado,
 * 3) registra el lote, su estado inicial, el movimiento de entrada y la existencia en bodega.
 */
export async function crearEnTransaccion(
  tx: Queryable,
  d: LoteCrearInput,
  usuarioId: string,
  ip?: string | null,
): Promise<{ id: string; duplicado: boolean }> {
  if (d.clientId) {
    const { rows } = await tx.query<{ id: string }>('SELECT id FROM lotes WHERE client_id = $1', [d.clientId]);
    if (rows[0]) return { id: rows[0].id, duplicado: true };
  }

  const { rows: cs } = await tx.query<{ id: string; cantidad: number; unidad: string }>(
    'SELECT id, cantidad, unidad FROM cosechas WHERE id = $1 FOR UPDATE',
    [d.cosechaId],
  );
  const cosecha = cs[0];
  if (!cosecha) throw notFound('Cosecha');

  const { rows: bs } = await tx.query<{ activo: boolean }>('SELECT activo FROM bodegas WHERE id = $1', [d.bodegaId]);
  if (!bs[0]) throw notFound('Bodega');
  if (!bs[0].activo) throw badRequest('La bodega seleccionada está desactivada');

  const { rows: sum } = await tx.query<{ asignado: number }>(
    'SELECT COALESCE(sum(cantidad_inicial), 0) AS asignado FROM lotes WHERE cosecha_id = $1',
    [d.cosechaId],
  );
  const asignado = sum[0]!.asignado;
  const restante = cosecha.cantidad - asignado;
  if (d.cantidad > restante + EPS) {
    throw conflict(
      'CANTIDAD_EXCEDE_COSECHA',
      `La cantidad supera lo disponible de la cosecha. Restan ${Number(restante.toFixed(3))} ${cosecha.unidad} por asignar.`,
      { restante },
    );
  }

  const { rows: ls } = await tx.query<{ id: string; codigo: string }>(
    `INSERT INTO lotes (client_id, cosecha_id, cantidad_inicial, unidad, ubicacion, creado_por)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, codigo`,
    [d.clientId ?? null, d.cosechaId, d.cantidad, cosecha.unidad, d.ubicacion ?? null, usuarioId],
  );
  const lote = ls[0]!;
  await tx.query(
    `INSERT INTO lote_estados (lote_id, estado_anterior, estado_nuevo, motivo, usuario_id)
     VALUES ($1, NULL, 'en_almacenamiento', 'Creación del lote', $2)`,
    [lote.id, usuarioId],
  );
  await tx.query(
    `INSERT INTO movimientos_inventario (tipo, lote_id, bodega_destino_id, cantidad, motivo, usuario_id)
     VALUES ('entrada', $1, $2, $3, 'Entrada inicial por generación de lote', $4)`,
    [lote.id, d.bodegaId, d.cantidad, usuarioId],
  );
  await tx.query('INSERT INTO inventario (lote_id, bodega_id, cantidad) VALUES ($1, $2, $3)', [
    lote.id,
    d.bodegaId,
    d.cantidad,
  ]);
  await auditar(tx, {
    usuarioId,
    accion: 'crear',
    entidad: 'lotes',
    entidadId: lote.id,
    detalle: { codigo: lote.codigo, cosechaId: d.cosechaId, cantidad: d.cantidad, bodegaId: d.bodegaId },
    ip,
  });
  return { id: lote.id, duplicado: false };
}

export async function crear(ctx: AppContext, d: LoteCrearInput, usuarioId: string, ip?: string) {
  return ctx.db.transaction(async (tx) => {
    const r = await crearEnTransaccion(tx, d, usuarioId, ip);
    return { lote: await obtener(tx, r.id), duplicado: r.duplicado };
  });
}

const ESTADOS_FINALES: EstadoLote[] = ['distribuido', 'dado_de_baja'];

export async function cambiarEstado(
  ctx: AppContext,
  id: string,
  estado: EstadoLote,
  motivo: string,
  usuarioId: string,
  ip?: string,
): Promise<Lote> {
  return ctx.db.transaction(async (tx) => {
    const { rows } = await tx.query<{ estado: EstadoLote }>('SELECT estado FROM lotes WHERE id = $1 FOR UPDATE', [id]);
    const actual = rows[0]?.estado;
    if (!actual) throw notFound('Lote');
    if (actual === estado) throw badRequest('El lote ya se encuentra en ese estado');
    if (ESTADOS_FINALES.includes(actual)) {
      throw conflict('ESTADO_FINAL', `Un lote ${ESTADO_LOTE_ETIQUETA[actual].toLowerCase()} no puede cambiar de estado`);
    }
    if (estado === 'dado_de_baja') {
      const { rows: inv } = await tx.query<{ total: number }>(
        'SELECT COALESCE(sum(cantidad), 0) AS total FROM inventario WHERE lote_id = $1',
        [id],
      );
      if (inv[0]!.total > EPS) {
        throw conflict(
          'LOTE_CON_EXISTENCIA',
          'El lote aún tiene existencia. Registre la merma o salida correspondiente antes de darlo de baja.',
        );
      }
    }
    await tx.query('UPDATE lotes SET estado = $2 WHERE id = $1', [id, estado]);
    await tx.query(
      'INSERT INTO lote_estados (lote_id, estado_anterior, estado_nuevo, motivo, usuario_id) VALUES ($1, $2, $3, $4, $5)',
      [id, actual, estado, motivo, usuarioId],
    );
    await auditar(tx, { usuarioId, accion: 'cambiar_estado', entidad: 'lotes', entidadId: id, detalle: { de: actual, a: estado, motivo }, ip });
    return obtener(tx, id);
  });
}

// ───────────── Trazabilidad ─────────────
const fmt = (n: number) => Number(n.toFixed(3)).toLocaleString('es-MX');
/** «120 cajas», «1 caja», «35 kg», «2 t». */
const cant = (n: number, unidad: string) =>
  `${fmt(n)} ${unidad === 'kg' ? 'kg' : unidad === 'ton' ? 't' : n === 1 ? unidad : `${unidad}s`}`;

const TITULO_MOV: Record<TipoMovimiento, string> = {
  entrada: 'Entrada a bodega',
  salida: 'Salida / distribución',
  transferencia: 'Transferencia entre bodegas',
  merma: 'Merma registrada',
  ajuste: 'Ajuste de inventario',
};

export async function trazabilidad(ctx: AppContext, lote: Lote): Promise<Trazabilidad> {
  const eventos: EventoTraza[] = [];

  const { rows: cos } = await ctx.db.query<{ fecha: string; cantidad: number; unidad: string; usuario: string; observaciones: string | null }>(
    `SELECT co.fecha, co.cantidad, co.unidad, u.nombre AS usuario, co.observaciones
       FROM cosechas co JOIN usuarios u ON u.id = co.registrado_por WHERE co.id = $1`,
    [lote.cosecha.id],
  );
  const c = cos[0]!;
  eventos.push({
    tipo: 'cosecha',
    fecha: c.fecha,
    titulo: 'Cosecha',
    descripcion: `${lote.cultivo.nombre} de ${lote.productor.nombre}: ${cant(c.cantidad, c.unidad)} (cosecha ${lote.cosecha.codigo})${c.observaciones ? `. ${c.observaciones}` : ''}`,
    usuario: c.usuario,
  });

  const { rows: creador } = await ctx.db.query<{ usuario: string }>(
    'SELECT u.nombre AS usuario FROM lotes l JOIN usuarios u ON u.id = l.creado_por WHERE l.id = $1',
    [lote.id],
  );
  eventos.push({
    tipo: 'lote',
    fecha: lote.createdAt,
    titulo: 'Generación del lote y código QR',
    descripcion: `Lote ${lote.codigo} con ${cant(lote.cantidadInicial, lote.unidad)}`,
    usuario: creador[0]?.usuario ?? null,
  });

  const { rows: movs } = await ctx.db.query<{
    tipo: TipoMovimiento; cantidad: number; fecha: Date; origen: string | null; destino_b: string | null;
    destino: string | null; motivo: string | null; usuario: string;
  }>(
    `SELECT m.tipo, m.cantidad, m.fecha, bo.nombre AS origen, bd.nombre AS destino_b, m.destino, m.motivo, u.nombre AS usuario
       FROM movimientos_inventario m
       LEFT JOIN bodegas bo ON bo.id = m.bodega_origen_id
       LEFT JOIN bodegas bd ON bd.id = m.bodega_destino_id
       JOIN usuarios u ON u.id = m.usuario_id
      WHERE m.lote_id = $1 ORDER BY m.fecha, m.id`,
    [lote.id],
  );
  for (const m of movs) {
    const partes = [cant(m.cantidad, lote.unidad)];
    if (m.origen) partes.push(`desde ${m.origen}`);
    if (m.destino_b) partes.push(`hacia ${m.destino_b}`);
    if (m.destino) partes.push(`destino: ${m.destino}`);
    if (m.motivo) partes.push(`(${m.motivo})`);
    eventos.push({
      tipo: m.tipo === 'merma' ? 'merma' : 'movimiento',
      movimiento: m.tipo,
      fecha: new Date(m.fecha).toISOString(),
      titulo: TITULO_MOV[m.tipo],
      descripcion: partes.join(' '),
      usuario: m.usuario,
    });
  }

  const { rows: est } = await ctx.db.query<{ estado_anterior: EstadoLote; estado_nuevo: EstadoLote; motivo: string | null; created_at: Date; usuario: string }>(
    `SELECT e.estado_anterior, e.estado_nuevo, e.motivo, e.created_at, u.nombre AS usuario
       FROM lote_estados e JOIN usuarios u ON u.id = e.usuario_id
      WHERE e.lote_id = $1 AND e.estado_anterior IS NOT NULL ORDER BY e.created_at, e.id`,
    [lote.id],
  );
  for (const e of est) {
    eventos.push({
      tipo: 'estado',
      fecha: new Date(e.created_at).toISOString(),
      titulo: `Cambio de estado: ${ESTADO_LOTE_ETIQUETA[e.estado_nuevo]}`,
      descripcion: `De «${ESTADO_LOTE_ETIQUETA[e.estado_anterior]}» a «${ESTADO_LOTE_ETIQUETA[e.estado_nuevo]}»${e.motivo ? `. ${e.motivo}` : ''}`,
      usuario: e.usuario,
    });
  }

  const { rows: rev } = await ctx.db.query<{ fecha: Date; resultado: string; defectos: string[]; observaciones: string | null; usuario: string }>(
    `SELECT r.fecha, r.resultado, r.defectos, r.observaciones, u.nombre AS usuario
       FROM revisiones_calidad r JOIN usuarios u ON u.id = r.responsable_id WHERE r.lote_id = $1 ORDER BY r.fecha`,
    [lote.id],
  );
  for (const r of rev) {
    eventos.push({
      tipo: 'calidad',
      fecha: new Date(r.fecha).toISOString(),
      titulo: 'Inspección de calidad',
      descripcion: `Resultado: ${r.resultado.replace(/_/g, ' ')}${r.defectos.length ? `. Defectos: ${r.defectos.join(', ')}` : ''}${r.observaciones ? `. ${r.observaciones}` : ''}`,
      usuario: r.usuario,
    });
  }

  // Orden cronológico estable (la cosecha va primero dentro del mismo día).
  const orden = eventos.map((e, i) => ({ e, i }));
  orden.sort((a, b) => (a.e.fecha < b.e.fecha ? -1 : a.e.fecha > b.e.fecha ? 1 : a.i - b.i));
  return { lote, eventos: orden.map((x) => x.e) };
}
