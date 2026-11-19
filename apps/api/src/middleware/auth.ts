import { type Accion, type Modulo, puede, ROLES, type Rol } from '@siga/shared';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { AppContext } from '../lib/context';
import { forbidden, unauthorized } from '../lib/errors';

interface AccessPayload {
  sub: string;
  nombre: string;
  rol: Rol;
}

export function signAccessToken(ctx: AppContext, u: { id: string; nombre: string; rol: Rol }): string {
  return jwt.sign({ nombre: u.nombre, rol: u.rol }, ctx.env.JWT_SECRET, {
    subject: u.id,
    expiresIn: `${ctx.env.ACCESS_TOKEN_TTL_MIN}m`,
    issuer: 'siga',
    algorithm: 'HS256',
  });
}

/**
 * Verifica el JWT de acceso y comprueba en la base de datos que el usuario siga activo
 * (una cuenta desactivada pierde acceso inmediatamente, sin esperar a que caduque el token).
 */
export function requireAuth(ctx: AppContext): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw unauthorized();
    let payload: AccessPayload;
    try {
      payload = jwt.verify(header.slice(7), ctx.env.JWT_SECRET, {
        issuer: 'siga',
        algorithms: ['HS256'],
      }) as unknown as AccessPayload;
    } catch {
      throw unauthorized('La sesión expiró o no es válida');
    }
    const { rows } = await ctx.db.query<{ id: string; nombre: string; rol: Rol; activo: boolean }>(
      'SELECT id, nombre, rol, activo FROM usuarios WHERE id = $1',
      [payload.sub],
    );
    const u = rows[0];
    if (!u || !u.activo || !ROLES.includes(u.rol)) throw unauthorized('La cuenta no está activa');
    req.user = { id: u.id, nombre: u.nombre, rol: u.rol };
    next();
  };
}

/** Autorización por módulo y operación, validada en el servidor. */
export function can(modulo: Modulo, accion: Accion): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) throw unauthorized();
    if (!puede(req.user.rol, modulo, accion)) throw forbidden();
    next();
  };
}
