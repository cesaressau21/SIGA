import { cosechaEditarSchema, cosechaSchema, cosechasFiltroSchema, puede } from '@siga/shared';
import { Router } from 'express';
import type { AppContext } from '../../lib/context';
import { forbidden } from '../../lib/errors';
import { can, requireAuth } from '../../middleware/auth';
import { body, idParam, query } from '../../middleware/validate';
import * as svc from './service';

export function cosechasRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth(ctx));

  r.get('/', can('cosechas', 'ver'), async (req, res) => {
    res.json(await svc.listar(ctx, query(req, cosechasFiltroSchema)));
  });

  r.get('/:id', can('cosechas', 'ver'), async (req, res) => {
    res.json(await svc.obtener(ctx, idParam(req)));
  });

  r.post('/', can('cosechas', 'crear'), async (req, res) => {
    const d = body(req, cosechaSchema);
    if (d.lotes?.length && !puede(req.user!.rol, 'lotes', 'crear')) {
      throw forbidden('No tiene permiso para generar lotes');
    }
    const { cosecha, duplicada } = await svc.crear(ctx, d, req.user!.id, req.ip);
    res.status(duplicada ? 200 : 201).json(cosecha);
  });

  r.patch('/:id', can('cosechas', 'editar'), async (req, res) => {
    res.json(await svc.editar(ctx, idParam(req), body(req, cosechaEditarSchema), req.user!.id, req.ip));
  });

  return r;
}
