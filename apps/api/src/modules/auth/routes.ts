import { cambiarPasswordSchema, loginSchema } from '@siga/shared';
import { type CookieOptions, type Request, type Response, Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { AppContext } from '../../lib/context';
import { unauthorized } from '../../lib/errors';
import { requireAuth } from '../../middleware/auth';
import { body } from '../../middleware/validate';
import * as auth from './service';

const COOKIE = 'siga_rt';

export function authRoutes(ctx: AppContext): Router {
  const r = Router();
  const cookieOpts: CookieOptions = {
    httpOnly: true,
    sameSite: 'strict',
    secure: ctx.env.NODE_ENV === 'production',
    path: '/api/auth',
    maxAge: ctx.env.REFRESH_TOKEN_TTL_DAYS * 86_400_000,
  };
  const meta = (req: Request) => ({ ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null });
  // Clientes móviles reciben el token de refresco en el cuerpo; la web, en cookie httpOnly.
  const isMobile = (req: Request) => req.get('x-client-type') === 'mobile';

  const responder = (req: Request, res: Response, t: auth.Tokens) => {
    if (isMobile(req)) {
      res.json(t);
      return;
    }
    res.cookie(COOKIE, t.refreshToken, cookieOpts);
    res.json({ accessToken: t.accessToken, usuario: t.usuario });
  };

  const tokenDe = (req: Request): string | undefined => {
    const fromBody = z.object({ refreshToken: z.string().min(20).max(200) }).safeParse(req.body ?? {});
    return (req.cookies?.[COOKIE] as string | undefined) ?? (fromBody.success ? fromBody.data.refreshToken : undefined);
  };

  const loginLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: ctx.env.NODE_ENV === 'test' ? 1000 : 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: { code: 'DEMASIADOS_INTENTOS', message: 'Demasiados intentos. Espere unos minutos.' } },
  });

  r.post('/login', loginLimiter, async (req, res) => {
    const { email, password } = body(req, loginSchema);
    responder(req, res, await auth.login(ctx, email, password, meta(req)));
  });

  r.post('/refresh', async (req, res) => {
    const token = tokenDe(req);
    if (!token) throw unauthorized('Sesión no válida');
    try {
      responder(req, res, await auth.refresh(ctx, token, meta(req)));
    } catch (e) {
      res.clearCookie(COOKIE, { ...cookieOpts, maxAge: undefined });
      throw e;
    }
  });

  r.post('/logout', async (req, res) => {
    const token = tokenDe(req);
    if (token) await auth.logout(ctx, token);
    res.clearCookie(COOKIE, { ...cookieOpts, maxAge: undefined });
    res.status(204).end();
  });

  r.get('/me', requireAuth(ctx), async (req, res) => {
    res.json(await auth.obtenerUsuario(ctx, req.user!.id));
  });

  r.post('/password', requireAuth(ctx), async (req, res) => {
    const { actual, nueva } = body(req, cambiarPasswordSchema);
    await auth.cambiarPassword(ctx, req.user!.id, actual, nueva, req.ip);
    res.clearCookie(COOKIE, { ...cookieOpts, maxAge: undefined });
    res.status(204).end();
  });

  return r;
}
