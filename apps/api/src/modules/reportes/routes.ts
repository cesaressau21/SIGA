import { type ReporteFiltros, reporteFiltroSchema, type ReporteResultado } from '@siga/shared';
import { Router } from 'express';
import type { Queryable } from '../../db/client';
import { type AppContext, auditar } from '../../lib/context';
import { notFound } from '../../lib/errors';
import { fmtFecha } from '../../lib/format';
import { can, requireAuth } from '../../middleware/auth';
import { query } from '../../middleware/validate';
import { ejecutar, info, REPORTES, reportePorId } from './definiciones';
import { aExcel, aPdf } from './exportar';

/** Máximo de filas por reporte (exportación y cálculo de totales). */
export const MAX_FILAS = 10_000;
/** Filas que se envían a la vista previa en pantalla. */
export const FILAS_VISTA_PREVIA = 500;

/** Describe los filtros aplicados con nombres legibles (para la cabecera del documento). */
async function describirFiltros(q: Queryable, f: ReporteFiltros, aplicables: string[]): Promise<string[]> {
  const out: string[] = [];
  const nombre = async (tabla: string, id: string, expr = 'nombre') => {
    const { rows } = await q.query<{ n: string }>(`SELECT ${expr} AS n FROM ${tabla} WHERE id = $1`, [id]);
    return rows[0]?.n ?? id;
  };
  if (aplicables.includes('desde') && f.desde) out.push(`Desde ${fmtFecha(f.desde)}`);
  if (aplicables.includes('hasta') && f.hasta) out.push(`Hasta ${fmtFecha(f.hasta)}`);
  if (aplicables.includes('cultivoId') && f.cultivoId) out.push(`Cultivo: ${await nombre('cultivos', f.cultivoId)}`);
  if (aplicables.includes('productorId') && f.productorId) {
    out.push(`Productor: ${await nombre('productores', f.productorId, "trim(nombre || ' ' || coalesce(apellidos, ''))")}`);
  }
  if (aplicables.includes('bodegaId') && f.bodegaId) out.push(`Bodega: ${await nombre('bodegas', f.bodegaId)}`);
  if (aplicables.includes('jornaleroId') && f.jornaleroId) {
    out.push(`Jornalero: ${await nombre('jornaleros', f.jornaleroId, "trim(nombre || ' ' || coalesce(apellidos, ''))")}`);
  }
  return out;
}

const nombreArchivo = (id: string, ext: string) => `siga-${id}-${new Date().toISOString().slice(0, 10)}.${ext}`;

export function reportesRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth(ctx), can('reportes', 'ver'));

  r.get('/', (_req, res) => {
    res.json(REPORTES.map(info));
  });

  r.get('/:id', async (req, res) => {
    const def = reportePorId(String(req.params.id));
    if (!def) throw notFound('Reporte');
    const f = query(req, reporteFiltroSchema);
    const { filas, truncado, totales } = await ejecutar(ctx.db, def, f, MAX_FILAS);
    const filtros = await describirFiltros(ctx.db, f, def.filtros);
    const generado = new Date();

    if (f.formato === 'json') {
      const resultado: ReporteResultado & { totalFilas: number } = {
        reporte: info(def),
        filas: filas.slice(0, FILAS_VISTA_PREVIA),
        totalFilas: filas.length,
        totales,
        filtros,
        truncado,
        generado: generado.toISOString(),
      };
      res.json(resultado);
      return;
    }

    const datos = {
      reporte: info(def),
      filas,
      totales,
      filtros,
      truncado,
      generado,
      usuario: req.user!.nombre,
      zonaHoraria: ctx.env.APP_TIMEZONE,
    };
    const archivo = f.formato === 'pdf' ? await aPdf(datos) : await aExcel(datos);
    await auditar(ctx.db, {
      usuarioId: req.user!.id,
      accion: 'exportar',
      entidad: 'reportes',
      entidadId: def.id,
      detalle: { formato: f.formato, filas: filas.length, filtros },
      ip: req.ip,
    });
    res.setHeader(
      'Content-Type',
      f.formato === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${nombreArchivo(def.id, f.formato)}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(archivo);
  });

  return r;
}
