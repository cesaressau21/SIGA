export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new AppError(400, 'SOLICITUD_INVALIDA', message, details);
export const unauthorized = (message = 'Debe iniciar sesión') => new AppError(401, 'NO_AUTENTICADO', message);
export const forbidden = (message = 'No tiene permiso para realizar esta acción') =>
  new AppError(403, 'SIN_PERMISO', message);
export const notFound = (entidad: string) => new AppError(404, 'NO_ENCONTRADO', `${entidad} no encontrado`);
export const conflict = (code: string, message: string, details?: unknown) =>
  new AppError(409, code, message, details);

/** Traduce errores de PostgreSQL a mensajes comprensibles. */
export function fromPgError(err: unknown): AppError | null {
  if (!err || typeof err !== 'object' || !('code' in err)) return null;
  const e = err as { code?: string; constraint?: string; detail?: string; message?: string };
  switch (e.code) {
    case '23505':
      return conflict('DUPLICADO', 'Ya existe un registro con esos datos', { constraint: e.constraint });
    case '23503':
      return conflict('REFERENCIA_INVALIDA', 'El registro está relacionado con otros datos', {
        constraint: e.constraint,
      });
    case '23514':
      return badRequest('Los datos no cumplen las reglas del sistema', { constraint: e.constraint });
    case '22P02':
      return badRequest('Formato de dato inválido');
    case '23001':
      return conflict('OPERACION_NO_PERMITIDA', e.message ?? 'Operación no permitida');
    default:
      return null;
  }
}
