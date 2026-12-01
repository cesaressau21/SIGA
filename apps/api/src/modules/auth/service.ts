import { createHash, randomBytes } from 'node:crypto';
import type { Rol, Usuario } from '@siga/shared';
import bcrypt from 'bcryptjs';
import type { Queryable } from '../../db/client';
import { type AppContext, auditar, camel } from '../../lib/context';
import { AppError, unauthorized } from '../../lib/errors';
import { signAccessToken } from '../../middleware/auth';

const MAX_INTENTOS = 5;
const BLOQUEO_MIN = 15;
// Hash ficticio para igualar el tiempo de respuesta cuando el correo no existe.
let dummyHash: string | undefined;
const getDummyHash = (rounds: number) => (dummyHash ??= bcrypt.hashSync('siga-dummy-password', rounds));

export const USUARIO_COLUMNAS = 'id, nombre, email, rol, activo, ultimo_acceso, created_at';

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

export function hashPassword(ctx: AppContext, password: string): Promise<string> {
  return bcrypt.hash(password, ctx.env.BCRYPT_ROUNDS);
}

interface Meta {
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * Segundos durante los cuales un token recién rotado todavía se acepta. Cubre renovaciones
 * simultáneas legítimas (varias pestañas abiertas, recargas). Fuera de esta ventana, volver a
 * presentar un token rotado se trata como posible robo.
 */
export const GRACIA_ROTACION_SEG = 30;

async function crearSesion(ctx: AppContext, q: Queryable, usuarioId: string, meta: Meta) {
  const token = randomBytes(48).toString('base64url');
  const { rows } = await q.query<{ id: string }>(
    `INSERT INTO sesiones (usuario_id, token_hash, expira_en, user_agent, ip)
     VALUES ($1, $2, now() + make_interval(days => $3), $4, $5) RETURNING id`,
    [usuarioId, hashToken(token), ctx.env.REFRESH_TOKEN_TTL_DAYS, meta.userAgent?.slice(0, 300) ?? null, meta.ip ?? null],
  );
  return { token, id: rows[0]!.id };
}

/** Revoca todas las sesiones activas de un usuario (cambio de credenciales, desactivación, robo). */
export async function revocarSesiones(q: Queryable, usuarioId: string, motivo: 'credenciales' | 'reutilizacion') {
  await q.query(
    'UPDATE sesiones SET revocada_en = now(), motivo_revocacion = $2 WHERE usuario_id = $1 AND revocada_en IS NULL',
    [usuarioId, motivo],
  );
}

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  usuario: Usuario;
}

export async function login(ctx: AppContext, email: string, password: string, meta: Meta): Promise<Tokens> {
  const { rows } = await ctx.db.query<{
    id: string;
    nombre: string;
    rol: Rol;
    activo: boolean;
    password_hash: string;
    intentos_fallidos: number;
    bloqueado: boolean;
  }>(
    `SELECT id, nombre, rol, activo, password_hash, intentos_fallidos,
            (bloqueado_hasta IS NOT NULL AND bloqueado_hasta > now()) AS bloqueado
       FROM usuarios WHERE lower(email) = lower($1)`,
    [email],
  );
  const u = rows[0];
  const ok = await bcrypt.compare(password, u?.password_hash ?? getDummyHash(ctx.env.BCRYPT_ROUNDS));

  if (u?.bloqueado) {
    throw new AppError(423, 'CUENTA_BLOQUEADA', `Demasiados intentos. Intente de nuevo en ${BLOQUEO_MIN} minutos.`);
  }
  if (!u || !ok) {
    if (u) {
      await ctx.db.transaction(async (tx) => {
        await tx.query(
          `UPDATE usuarios SET intentos_fallidos = intentos_fallidos + 1,
                  bloqueado_hasta = CASE WHEN intentos_fallidos + 1 >= $2
                                         THEN now() + make_interval(mins => $3) ELSE NULL END
            WHERE id = $1`,
          [u.id, MAX_INTENTOS, BLOQUEO_MIN],
        );
        await auditar(tx, { usuarioId: u.id, accion: 'login_fallido', entidad: 'usuarios', entidadId: u.id, ip: meta.ip });
      });
    }
    throw unauthorized('Correo o contraseña incorrectos');
  }
  if (!u.activo) throw unauthorized('La cuenta está desactivada. Contacte al administrador.');

  return ctx.db.transaction(async (tx) => {
    const { rows: upd } = await tx.query<Record<string, unknown>>(
      `UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL, ultimo_acceso = now()
        WHERE id = $1 RETURNING ${USUARIO_COLUMNAS}`,
      [u.id],
    );
    const { token: refreshToken } = await crearSesion(ctx, tx, u.id, meta);
    await auditar(tx, { usuarioId: u.id, accion: 'login', entidad: 'usuarios', entidadId: u.id, ip: meta.ip });
    return {
      accessToken: signAccessToken(ctx, u),
      refreshToken,
      usuario: camel<Usuario>(upd[0]!),
    };
  });
}

/**
 * Rotación de token de refresco con detección de reutilización.
 * - Token vigente: se revoca (motivo «rotacion») y se entrega uno nuevo.
 * - Token rotado hace menos de GRACIA_ROTACION_SEG cuya sucesora sigue activa: renovación
 *   simultánea legítima (otra pestaña); se entrega una sesión nueva sin cerrar las demás.
 * - Cualquier otro token revocado: posible robo; se cierran todas las sesiones del usuario.
 */
export async function refresh(ctx: AppContext, token: string, meta: Meta): Promise<Tokens> {
  // La revocación por reutilización debe confirmarse (COMMIT) antes de rechazar la solicitud,
  // por eso la transacción devuelve 'reutilizado' en lugar de lanzar el error dentro de ella.
  const result = await ctx.db.transaction(async (tx): Promise<Tokens | 'reutilizado'> => {
    const { rows } = await tx.query<{
      id: string; usuario_id: string; revocada: boolean; expirada: boolean; en_gracia: boolean;
    }>(
      `SELECT s.id, s.usuario_id, s.revocada_en IS NOT NULL AS revocada, s.expira_en <= now() AS expirada,
              (s.motivo_revocacion = 'rotacion'
                 AND s.revocada_en > now() - make_interval(secs => $2)
                 AND EXISTS (SELECT 1 FROM sesiones n WHERE n.id = s.reemplazada_por
                               AND (n.revocada_en IS NULL OR n.motivo_revocacion = 'rotacion'))) AS en_gracia
         FROM sesiones s WHERE s.token_hash = $1 FOR UPDATE`,
      [hashToken(token), GRACIA_ROTACION_SEG],
    );
    const s = rows[0];
    if (!s) throw unauthorized('Sesión no válida');
    if (s.revocada && !s.en_gracia) {
      // Un token ya usado volvió a presentarse fuera de la ventana de gracia: posible robo.
      await revocarSesiones(tx, s.usuario_id, 'reutilizacion');
      await auditar(tx, { usuarioId: s.usuario_id, accion: 'refresh_reutilizado', entidad: 'sesiones', ip: meta.ip });
      return 'reutilizado';
    }
    if (s.expirada) throw unauthorized('La sesión expiró');

    const { rows: us } = await tx.query<Record<string, unknown> & { id: string; nombre: string; rol: Rol }>(
      `SELECT ${USUARIO_COLUMNAS} FROM usuarios WHERE id = $1 AND activo`,
      [s.usuario_id],
    );
    const u = us[0];
    if (!u) throw unauthorized('La cuenta no está activa');
    const nueva = await crearSesion(ctx, tx, u.id, meta);
    if (!s.revocada) {
      await tx.query(
        "UPDATE sesiones SET revocada_en = now(), motivo_revocacion = 'rotacion', reemplazada_por = $2 WHERE id = $1",
        [s.id, nueva.id],
      );
    }
    return { accessToken: signAccessToken(ctx, u), refreshToken: nueva.token, usuario: camel<Usuario>(u) };
  });
  if (result === 'reutilizado') throw unauthorized('Sesión no válida');
  return result;
}

export async function logout(ctx: AppContext, token: string): Promise<void> {
  await ctx.db.query(
    "UPDATE sesiones SET revocada_en = now(), motivo_revocacion = 'logout' WHERE token_hash = $1 AND revocada_en IS NULL",
    [hashToken(token)],
  );
}

export async function obtenerUsuario(ctx: AppContext, id: string): Promise<Usuario> {
  const { rows } = await ctx.db.query<Record<string, unknown>>(`SELECT ${USUARIO_COLUMNAS} FROM usuarios WHERE id = $1`, [id]);
  if (!rows[0]) throw unauthorized();
  return camel<Usuario>(rows[0]);
}

export async function cambiarPassword(ctx: AppContext, usuarioId: string, actual: string, nueva: string, ip?: string) {
  const { rows } = await ctx.db.query<{ password_hash: string }>('SELECT password_hash FROM usuarios WHERE id = $1', [
    usuarioId,
  ]);
  if (!rows[0] || !(await bcrypt.compare(actual, rows[0].password_hash))) {
    throw new AppError(400, 'PASSWORD_INCORRECTA', 'La contraseña actual no es correcta');
  }
  const hash = await hashPassword(ctx, nueva);
  await ctx.db.transaction(async (tx) => {
    await tx.query('UPDATE usuarios SET password_hash = $2 WHERE id = $1', [usuarioId, hash]);
    await revocarSesiones(tx, usuarioId, 'credenciales');
    await auditar(tx, { usuarioId, accion: 'cambio_password', entidad: 'usuarios', entidadId: usuarioId, ip });
  });
}
