import type { ErrorRequestHandler, RequestHandler } from 'express';
import { AppError, fromPgError } from '../lib/errors';

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: 'RUTA_NO_ENCONTRADA', message: 'Recurso no encontrado' } });
};

/** Manejo centralizado de errores: nunca expone trazas ni SQL al cliente. */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err && typeof err === 'object' && 'type' in err && err.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'JSON_INVALIDO', message: 'El cuerpo de la solicitud no es JSON válido' } });
    return;
  }
  const appErr = err instanceof AppError ? err : fromPgError(err);
  if (appErr) {
    res.status(appErr.status).json({
      error: { code: appErr.code, message: appErr.message, ...(appErr.details ? { details: appErr.details } : {}) },
    });
    return;
  }
  console.error(`[error] ${req.method} ${req.originalUrl}`, err);
  res.status(500).json({ error: { code: 'ERROR_INTERNO', message: 'Ocurrió un error inesperado' } });
};
