import { paginacionSchema, type Usuario, usuarioCrearSchema, usuarioEditarSchema } from '@siga/shared';
import { Router } from 'express';
import { z } from 'zod';
import { type AppContext, auditar, buildUpdate, camel } from '../../lib/context';
import { badRequest, notFound } from '../../lib/errors';
import { can, requireAuth } from '../../middleware/auth';
import { body, idParam, query } from '../../middleware/validate';
import { hashPassword, USUARIO_COLUMNAS } from '../auth/service';

export function usuariosRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth(ctx));

  r.get('/', can('usuarios', 'ver'), async (req, res) => {
    const f = query(req, paginacionSchema.extend({ q: z.string().trim().max(100).optional() }));
    const params: unknown[] = [];
    let where = '';
    if (f.q) {
      params.push(`%${f.q}%`);
      where = 'WHERE nombre ILIKE $1 OR email ILIKE $1';
    }
    params.push(f.pageSize, (f.page - 1) * f.pageSize);
    const { rows } = await ctx.db.query<Record<string, unknown>>(
      `SELECT ${USUARIO_COLUMNAS}, count(*) OVER() AS total FROM usuarios ${where}
        ORDER BY nombre LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    res.json({
      data: rows.map(({ total: _t, ...u }) => camel<Usuario>(u)),
      total: Number(rows[0]?.total ?? 0),
      page: f.page,
      pageSize: f.pageSize,
    });
  });

  r.post('/', can('usuarios', 'crear'), async (req, res) => {
    const d = body(req, usuarioCrearSchema);
    const hash = await hashPassword(ctx, d.password);
    const u = await ctx.db.transaction(async (tx) => {
      const { rows } = await tx.query<Record<string, unknown>>(
        `INSERT INTO usuarios (nombre, email, password_hash, rol) VALUES ($1, $2, $3, $4)
         RETURNING ${USUARIO_COLUMNAS}`,
        [d.nombre, d.email, hash, d.rol],
      );
      const created = camel<Usuario>(rows[0]!);
      await auditar(tx, {
        usuarioId: req.user!.id,
        accion: 'crear',
        entidad: 'usuarios',
        entidadId: created.id,
        detalle: { email: d.email, rol: d.rol },
        ip: req.ip,
      });
      return created;
    });
    res.status(201).json(u);
  });

  r.patch('/:id', can('usuarios', 'editar'), async (req, res) => {
    const id = idParam(req);
    const d = body(req, usuarioEditarSchema);
    if (id === req.user!.id && (d.activo === false || (d.rol && d.rol !== 'administrador'))) {
      throw badRequest('No puede desactivar su propia cuenta ni quitarse el rol de administrador');
    }
    const campos: Record<string, unknown> = { ...d };
    if (d.password) campos.password = await hashPassword(ctx, d.password);
    const { sets, values } = buildUpdate(campos, {
      nombre: 'nombre',
      email: 'email',
      rol: 'rol',
      activo: 'activo',
      password: 'password_hash',
    }, 2);
    if (!sets.length) throw badRequest('No hay cambios');
    const u = await ctx.db.transaction(async (tx) => {
      const { rows } = await tx.query<Record<string, unknown>>(
        `UPDATE usuarios SET ${sets.join(', ')} WHERE id = $1 RETURNING ${USUARIO_COLUMNAS}`,
        [id, ...values],
      );
      if (!rows[0]) throw notFound('Usuario');
      // Al desactivar o cambiar contraseña/rol se cierran sus sesiones.
      if (d.activo === false || d.password || d.rol) {
        await tx.query('UPDATE sesiones SET revocada_en = now() WHERE usuario_id = $1 AND revocada_en IS NULL', [id]);
      }
      const { password: _p, ...detalle } = d;
      await auditar(tx, {
        usuarioId: req.user!.id,
        accion: 'editar',
        entidad: 'usuarios',
        entidadId: id,
        detalle: { ...detalle, passwordCambiada: !!d.password },
        ip: req.ip,
      });
      return camel<Usuario>(rows[0]);
    });
    res.json(u);
  });

  return r;
}
