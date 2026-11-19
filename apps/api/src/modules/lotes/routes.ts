import { type EstadoLote, loteCrearSchema, loteEstadoSchema, lotesFiltroSchema } from '@siga/shared';
import { Router } from 'express';
import type { AppContext } from '../../lib/context';
import { badRequest } from '../../lib/errors';
import { can, requireAuth } from '../../middleware/auth';
import { body, idParam, query } from '../../middleware/validate';
import * as svc from './service';

const CODIGO_RE = /^LOT-\d{4}-\d{6}$/i;

export function lotesRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth(ctx));

  r.get('/', can('lotes', 'ver'), async (req, res) => {
    res.json(await svc.listar(ctx, query(req, lotesFiltroSchema)));
  });

  /** Consulta por código (el contenido del QR). */
  r.get('/codigo/:codigo', can('lotes', 'ver'), async (req, res) => {
    const codigo = String(req.params.codigo);
    if (!CODIGO_RE.test(codigo)) throw badRequest('Código de lote inválido');
    const lote = await svc.obtenerPorCodigo(ctx.db, codigo);
    res.json(await svc.trazabilidad(ctx, lote));
  });

  r.get('/:id', can('lotes', 'ver'), async (req, res) => {
    res.json(await svc.obtener(ctx.db, idParam(req)));
  });

  r.get('/:id/trazabilidad', can('lotes', 'ver'), async (req, res) => {
    const lote = await svc.obtener(ctx.db, idParam(req));
    res.json(await svc.trazabilidad(ctx, lote));
  });

  r.post('/', can('lotes', 'crear'), async (req, res) => {
    const { lote, duplicado } = await svc.crear(ctx, body(req, loteCrearSchema), req.user!.id, req.ip);
    res.status(duplicado ? 200 : 201).json(lote);
  });

  r.patch('/:id/estado', can('lotes', 'editar'), async (req, res) => {
    const d = body(req, loteEstadoSchema);
    res.json(await svc.cambiarEstado(ctx, idParam(req), d.estado as EstadoLote, d.motivo, req.user!.id, req.ip));
  });

  return r;
}
