import { cosechasFiltroSchema, productorEditarSchema, productoresFiltroSchema, productorSchema } from '@siga/shared';
import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../../lib/context';
import { can, requireAuth } from '../../middleware/auth';
import { body, idParam, query } from '../../middleware/validate';
import * as cosechas from '../cosechas/service';
import * as svc from './service';

export function productoresRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth(ctx));

  r.get('/', can('productores', 'ver'), async (req, res) => {
    res.json(await svc.listar(ctx, query(req, productoresFiltroSchema)));
  });

  r.get('/:id', can('productores', 'ver'), async (req, res) => {
    res.json(await svc.obtener(ctx, idParam(req)));
  });

  r.get('/:id/cosechas', can('cosechas', 'ver'), async (req, res) => {
    const f = query(req, cosechasFiltroSchema.omit({ productorId: true }));
    res.json(await cosechas.listar(ctx, { ...f, productorId: idParam(req) }));
  });

  r.post('/', can('productores', 'crear'), async (req, res) => {
    res.status(201).json(await svc.crear(ctx, body(req, productorSchema), req.user!.id, req.ip));
  });

  r.patch('/:id', can('productores', 'editar'), async (req, res) => {
    res.json(await svc.editar(ctx, idParam(req), body(req, productorEditarSchema), req.user!.id, req.ip));
  });

  r.patch('/:id/estado', can('productores', 'editar'), async (req, res) => {
    const { activo } = body(req, z.object({ activo: z.boolean() }));
    res.json(await svc.editar(ctx, idParam(req), { activo }, req.user!.id, req.ip));
  });

  return r;
}
