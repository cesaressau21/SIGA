import type { Request } from 'express';
import type { z } from 'zod';
import { badRequest } from '../lib/errors';

function parse<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const r = schema.safeParse(data);
  if (!r.success) {
    const campos = r.error.issues.map((i) => ({ campo: i.path.join('.'), mensaje: i.message }));
    throw badRequest(campos[0]?.mensaje ?? 'Datos inválidos', campos);
  }
  return r.data;
}

export const body = <S extends z.ZodType>(req: Request, schema: S) => parse(schema, req.body ?? {});
export const query = <S extends z.ZodType>(req: Request, schema: S) => parse(schema, req.query);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function idParam(req: Request, name = 'id'): string {
  const v = req.params[name];
  if (typeof v !== 'string' || !UUID_RE.test(v)) throw badRequest('Identificador inválido');
  return v;
}
