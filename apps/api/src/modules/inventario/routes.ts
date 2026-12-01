import {
  ajusteSchema,
  existenciasFiltroSchema,
  movimientosFiltroSchema,
  nivelMinimoSchema,
  salidaSchema,
  transferenciaSchema,
} from '@siga/shared';
import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../../lib/context';
import { can, requireAuth } from '../../middleware/auth';
import { body, query } from '../../middleware/validate';
import * as svc from './service';

export function inventarioRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth(ctx));

  r.get('/existencias', can('inventario', 'ver'), async (req, res) => {
    res.json(await svc.listarExistencias(ctx, query(req, existenciasFiltroSchema)));
  });

  r.get('/resumen', can('inventario', 'ver'), async (req, res) => {
    const { soloBajos } = query(req, z.object({ soloBajos: z.enum(['true', 'false']).optional() }));
    res.json(await svc.resumen(ctx, soloBajos === 'true'));
  });

  r.get('/movimientos', can('inventario', 'ver'), async (req, res) => {
    res.json(await svc.listarMovimientos(ctx, query(req, movimientosFiltroSchema)));
  });

  r.post('/salidas', can('inventario', 'crear'), async (req, res) => {
    const { movimiento, duplicado } = await svc.registrarSalida(ctx, body(req, salidaSchema), req.user!.id, req.ip);
    res.status(duplicado ? 200 : 201).json(movimiento);
  });

  r.post('/transferencias', can('inventario', 'crear'), async (req, res) => {
    const { movimiento, duplicado } = await svc.registrarTransferencia(ctx, body(req, transferenciaSchema), req.user!.id, req.ip);
    res.status(duplicado ? 200 : 201).json(movimiento);
  });

  // Los ajustes corrigen existencias fuera del flujo normal: sólo el administrador (inventario:eliminar).
  r.post('/ajustes', can('inventario', 'eliminar'), async (req, res) => {
    const { movimiento, duplicado } = await svc.registrarAjuste(ctx, body(req, ajusteSchema), req.user!.id, req.ip);
    res.status(duplicado ? 200 : 201).json(movimiento);
  });

  r.put('/minimos', can('inventario', 'editar'), async (req, res) => {
    await svc.guardarNivelMinimo(ctx, body(req, nivelMinimoSchema), req.user!.id, req.ip);
    res.status(204).end();
  });

  return r;
}
