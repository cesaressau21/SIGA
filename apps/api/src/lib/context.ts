import type { Rol } from '@siga/shared';
import type { Env } from '../config/env';
import type { Database, Queryable } from '../db/client';

export interface AppContext {
  db: Database;
  env: Env;
}

export interface UsuarioSesion {
  id: string;
  nombre: string;
  rol: Rol;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: UsuarioSesion;
    }
  }
}

export interface Auditoria {
  usuarioId: string | null;
  accion: string;
  entidad: string;
  entidadId?: string | null;
  detalle?: unknown;
  ip?: string | null;
}

/** Registra una acción importante. Se llama dentro de la misma transacción que la operación. */
export async function auditar(q: Queryable, a: Auditoria): Promise<void> {
  await q.query(
    `INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, detalle, ip)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [a.usuarioId, a.accion, a.entidad, a.entidadId ?? null, a.detalle ? JSON.stringify(a.detalle) : null, a.ip ?? null],
  );
}

/** Convierte claves snake_case de una fila a camelCase (sólo primer nivel). */
export function camel<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())] = v instanceof Date ? v.toISOString() : v;
  }
  return out as T;
}

/** Construye UPDATE dinámico parametrizado a partir de un objeto parcial. */
export function buildUpdate(
  campos: Record<string, unknown>,
  columnas: Record<string, string>,
  startIndex = 1,
): { sets: string[]; values: unknown[] } {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, col] of Object.entries(columnas)) {
    if (campos[key] !== undefined) {
      values.push(campos[key]);
      sets.push(`${col} = $${startIndex + values.length - 1}`);
    }
  }
  return { sets, values };
}
