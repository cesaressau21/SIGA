import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Router } from 'express';
import helmet from 'helmet';
import { paginacionSchema } from '@siga/shared';
import type { AppContext } from './lib/context';
import { camel } from './lib/context';
import { can, requireAuth } from './middleware/auth';
import { errorHandler, notFoundHandler } from './middleware/errors';
import { query } from './middleware/validate';
import { authRoutes } from './modules/auth/routes';
import { bodegasRoutes, cultivosRoutes } from './modules/catalogos/routes';
import { cosechasRoutes } from './modules/cosechas/routes';
import { dashboardRoutes } from './modules/dashboard/routes';
import { lotesRoutes } from './modules/lotes/routes';
import { productoresRoutes } from './modules/productores/routes';
import { usuariosRoutes } from './modules/usuarios/routes';
import { calidadRoutes } from './modules/calidad/routes';
import { inventarioRoutes } from './modules/inventario/routes';
import { mermasRoutes } from './modules/mermas/routes';
import { jornadasRoutes } from './modules/personal/jornadas';
import { jornalerosRoutes } from './modules/personal/jornaleros';
import { pagosRoutes } from './modules/personal/pagos';
import { actividadesRoutes, tarifasRoutes } from './modules/personal/tarifas';
import { reportesRoutes } from './modules/reportes/routes';

function auditoriaRoutes(ctx: AppContext): Router {
  const r = Router();
  r.get('/', requireAuth(ctx), can('auditoria', 'ver'), async (req, res) => {
    const f = query(req, paginacionSchema);
    const { rows } = await ctx.db.query<Record<string, unknown>>(
      `SELECT a.id, a.accion, a.entidad, a.entidad_id, a.detalle, a.ip, a.created_at, u.nombre AS usuario,
              count(*) OVER() AS total
         FROM auditoria a LEFT JOIN usuarios u ON u.id = a.usuario_id
        ORDER BY a.created_at DESC, a.id DESC LIMIT $1 OFFSET $2`,
      [f.pageSize, (f.page - 1) * f.pageSize],
    );
    res.json({
      data: rows.map(({ total: _t, ...a }) => camel(a)),
      total: Number(rows[0]?.total ?? 0),
      page: f.page,
      pageSize: f.pageSize,
    });
  });
  return r;
}

export function createApp(ctx: AppContext) {
  const app = express();
  app.disable('x-powered-by');
  if (ctx.env.TRUST_PROXY) app.set('trust proxy', ctx.env.TRUST_PROXY);

  app.use(helmet());
  app.use(
    cors({
      origin: ctx.env.CORS_ORIGINS.split(',').map((o) => o.trim()),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', async (_req, res) => {
    await ctx.db.query('SELECT 1');
    res.json({ status: 'ok', db: ctx.db.driver, time: new Date().toISOString() });
  });

  app.use('/api/auth', authRoutes(ctx));
  app.use('/api/usuarios', usuariosRoutes(ctx));
  app.use('/api/auditoria', auditoriaRoutes(ctx));
  app.use('/api/dashboard', dashboardRoutes(ctx));
  app.use('/api/productores', productoresRoutes(ctx));
  app.use('/api/cultivos', cultivosRoutes(ctx));
  app.use('/api/bodegas', bodegasRoutes(ctx));
  app.use('/api/cosechas', cosechasRoutes(ctx));
  app.use('/api/lotes', lotesRoutes(ctx));
  app.use('/api/inventario', inventarioRoutes(ctx));
  app.use('/api/calidad', calidadRoutes(ctx));
  app.use('/api/mermas', mermasRoutes(ctx));
  app.use('/api/jornaleros', jornalerosRoutes(ctx));
  app.use('/api/actividades', actividadesRoutes(ctx));
  app.use('/api/tarifas', tarifasRoutes(ctx));
  app.use('/api/jornadas', jornadasRoutes(ctx));
  app.use('/api/pagos', pagosRoutes(ctx));
  app.use('/api/reportes', reportesRoutes(ctx));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
