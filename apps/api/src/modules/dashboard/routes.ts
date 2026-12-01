import { type Dashboard, dashboardFiltroSchema, type DashboardFiltro } from '@siga/shared';
import { Router } from 'express';
import type { AppContext } from '../../lib/context';
import { can, requireAuth } from '../../middleware/auth';
import { query } from '../../middleware/validate';

const ENTIDAD: Record<string, string> = {
  usuarios: 'usuario',
  productores: 'productor',
  cultivos: 'cultivo',
  cosechas: 'cosecha',
  bodegas: 'bodega',
  lotes: 'lote',
  inventario: 'lote',
  mermas: 'merma del lote',
  calidad: 'inspección del lote',
  jornaleros: 'jornalero',
  jornadas: 'jornada',
  pagos: 'pago',
  tarifas: 'tarifa',
  actividades: 'actividad',
  reportes: 'reporte',
};
const ACCION: Record<string, string> = {
  crear: 'Registro de',
  editar: 'Actualización de',
  activar: 'Activación de',
  desactivar: 'Desactivación de',
  cambiar_estado: 'Cambio de estado de',
  salida: 'Salida de',
  transferencia: 'Transferencia de',
  ajuste: 'Ajuste de inventario de',
  inspeccion: 'Registro de',
  nivel_minimo: 'Nivel mínimo de',
  anular: 'Anulación de',
  exportar: 'Exportación de',
};

/** Filtro común sobre la tabla `cosechas` (alias co). */
function filtroCosechas(f: DashboardFiltro, params: unknown[], incluirFechas = true): string {
  const cond: string[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    cond.push(sql.replace('?', `$${params.length}`));
  };
  if (incluirFechas && f.desde) add('co.fecha >= ?', f.desde);
  if (incluirFechas && f.hasta) add('co.fecha <= ?', f.hasta);
  if (f.cultivoId) add('co.cultivo_id = ?', f.cultivoId);
  if (f.productorId) add('co.productor_id = ?', f.productorId);
  return cond.length ? cond.join(' AND ') : 'true';
}

export async function obtenerDashboard(ctx: AppContext, f: DashboardFiltro): Promise<Dashboard> {
  const q = ctx.db;
  const conFecha = (sql: (w: string) => string, fechas = true) => {
    const params: unknown[] = [];
    const w = filtroCosechas(f, params, fechas);
    return q.query<Record<string, unknown>>(sql(w), params);
  };
  // Para gráficas por periodo, sin rango explícito se muestran los últimos 12 meses.
  const fp: DashboardFiltro = f.desde || f.hasta ? f : { ...f, desde: new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10) };
  const conPeriodo = (sql: (w: string) => string) => {
    const params: unknown[] = [];
    const w = filtroCosechas(fp, params);
    return q.query<Record<string, unknown>>(sql(w), params);
  };

  const [tot, existencias, porBodega, mermas, porPeriodo, porCultivo, porProductor, movimientos, actividad] = await Promise.all([
    conFecha(
      (w) => `SELECT
        (SELECT count(*)::int FROM productores WHERE activo) AS productores,
        (SELECT count(*)::int FROM cosechas co WHERE ${w}) AS cosechas,
        (SELECT count(*)::int FROM lotes l JOIN cosechas co ON co.id = l.cosecha_id WHERE ${w}) AS lotes,
        (SELECT count(DISTINCT i.lote_id)::int FROM inventario i JOIN lotes l ON l.id = i.lote_id
           JOIN cosechas co ON co.id = l.cosecha_id WHERE i.cantidad > 0 AND ${w}) AS lotes_con_existencia,
        (SELECT count(*)::int FROM bodegas WHERE activo) AS bodegas,
        (SELECT count(*)::int FROM jornaleros WHERE activo) AS jornaleros,
        (SELECT count(*)::int FROM jornadas WHERE estado = 'pendiente') AS jornadas_pendientes_pago,
        (SELECT COALESCE(sum(importe), 0) FROM jornadas WHERE estado = 'pendiente') AS importe_pendiente_pago`,
    ),
    conFecha(
      (w) => `SELECT l.unidad, sum(i.cantidad) AS cantidad
        FROM inventario i JOIN lotes l ON l.id = i.lote_id JOIN cosechas co ON co.id = l.cosecha_id
       WHERE i.cantidad > 0 AND ${w} GROUP BY l.unidad ORDER BY l.unidad`,
      false,
    ),
    conFecha(
      (w) => `SELECT b.nombre AS bodega, l.unidad, sum(i.cantidad) AS cantidad
        FROM inventario i JOIN bodegas b ON b.id = i.bodega_id JOIN lotes l ON l.id = i.lote_id
        JOIN cosechas co ON co.id = l.cosecha_id
       WHERE i.cantidad > 0 AND ${w} GROUP BY b.nombre, l.unidad ORDER BY b.nombre`,
      false,
    ),
    (() => {
      const params: unknown[] = [];
      const w = filtroCosechas(f, params, false);
      const fechas: string[] = [];
      if (f.desde) { params.push(f.desde); fechas.push(`m.fecha >= $${params.length}`); }
      if (f.hasta) { params.push(f.hasta); fechas.push(`m.fecha <= $${params.length}`); }
      return q.query<Record<string, unknown>>(
        `SELECT l.unidad, sum(m.cantidad) AS cantidad
           FROM mermas m JOIN lotes l ON l.id = m.lote_id JOIN cosechas co ON co.id = l.cosecha_id
          WHERE ${[w, ...fechas].join(' AND ')} GROUP BY l.unidad ORDER BY l.unidad`,
        params,
      );
    })(),
    conPeriodo(
      (w) => `SELECT to_char(co.fecha, 'YYYY-MM') AS periodo, co.unidad, count(*)::int AS cosechas, sum(co.cantidad) AS cantidad
        FROM cosechas co WHERE ${w} GROUP BY 1, 2 ORDER BY 1, 2`,
    ),
    conFecha(
      (w) => `SELECT c.nombre AS cultivo, co.unidad, sum(co.cantidad) AS cantidad
        FROM cosechas co JOIN cultivos c ON c.id = co.cultivo_id WHERE ${w}
       GROUP BY c.nombre, co.unidad ORDER BY cantidad DESC`,
    ),
    conFecha(
      (w) => `SELECT trim(p.nombre || ' ' || coalesce(p.apellidos, '')) AS productor, co.unidad, sum(co.cantidad) AS cantidad
        FROM cosechas co JOIN productores p ON p.id = co.productor_id WHERE ${w}
       GROUP BY 1, 2 ORDER BY cantidad DESC LIMIT 10`,
    ),
    conPeriodo(
      (w) => `SELECT to_char(m.fecha, 'YYYY-MM') AS periodo,
              count(*) FILTER (WHERE m.tipo = 'entrada')::int AS entradas,
              count(*) FILTER (WHERE m.tipo = 'salida')::int AS salidas,
              count(*) FILTER (WHERE m.tipo = 'merma')::int AS mermas
         FROM movimientos_inventario m JOIN lotes l ON l.id = m.lote_id JOIN cosechas co ON co.id = l.cosecha_id
        WHERE ${w.replaceAll('co.fecha', 'm.fecha::date')} GROUP BY 1 ORDER BY 1`,
    ),
    q.query<Record<string, unknown>>(
      `SELECT a.created_at AS fecha, a.accion, a.entidad, a.detalle, u.nombre AS usuario
         FROM auditoria a LEFT JOIN usuarios u ON u.id = a.usuario_id
        WHERE a.accion NOT IN ('login', 'login_fallido', 'refresh_reutilizado', 'cambio_password')
        ORDER BY a.created_at DESC, a.id DESC LIMIT 10`,
    ),
  ]);

  const t = tot.rows[0]!;
  return {
    totales: {
      productores: t.productores as number,
      cosechas: t.cosechas as number,
      lotes: t.lotes as number,
      lotesConExistencia: t.lotes_con_existencia as number,
      bodegas: t.bodegas as number,
      jornaleros: t.jornaleros as number,
      jornadasPendientesPago: t.jornadas_pendientes_pago as number,
      importePendientePago: t.importe_pendiente_pago as number,
    },
    existencias: existencias.rows as Dashboard['existencias'],
    existenciasPorBodega: porBodega.rows as Dashboard['existenciasPorBodega'],
    mermas: mermas.rows as Dashboard['mermas'],
    cosechasPorPeriodo: porPeriodo.rows as Dashboard['cosechasPorPeriodo'],
    produccionPorCultivo: porCultivo.rows as Dashboard['produccionPorCultivo'],
    produccionPorProductor: porProductor.rows as Dashboard['produccionPorProductor'],
    movimientosPorPeriodo: movimientos.rows as Dashboard['movimientosPorPeriodo'],
    actividadReciente: actividad.rows.map((a) => {
      const det = (a.detalle ?? {}) as Record<string, unknown>;
      const ref = (det.codigo ?? det.nombre ?? det.email ?? '') as string;
      return {
        fecha: new Date(a.fecha as string).toISOString(),
        accion: a.accion as string,
        entidad: a.entidad as string,
        descripcion: `${ACCION[a.accion as string] ?? a.accion} ${ENTIDAD[a.entidad as string] ?? a.entidad}${ref ? ` ${ref}` : ''}`,
        usuario: (a.usuario as string) ?? null,
      };
    }),
  };
}

export function dashboardRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth(ctx));
  r.get('/', can('dashboard', 'ver'), async (req, res) => {
    res.json(await obtenerDashboard(ctx, query(req, dashboardFiltroSchema)));
  });
  return r;
}
