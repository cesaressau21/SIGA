import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import type { z } from 'zod';
import { ApiError } from './api';

/**
 * Estado de formulario validado con el mismo esquema zod que usa el backend.
 * `errors` contiene el primer mensaje por campo.
 */
export function useZodForm<S extends z.ZodType, V extends Record<string, unknown>>(schema: S, initial: V) {
  const [values, setValues] = useState<V>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const set = useCallback(<K extends keyof V>(key: K, value: V[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!e[key as string]) return e;
      const { [key as string]: _omit, ...rest } = e;
      return rest;
    });
  }, []);

  /** Devuelve los datos válidos o null (y llena `errors`). */
  const validate = useCallback(
    (data: unknown = values): z.output<S> | null => {
      const r = schema.safeParse(data);
      if (r.success) {
        setErrors({});
        return r.data;
      }
      const errs: Record<string, string> = {};
      for (const i of r.error.issues) {
        const k = i.path.join('.');
        errs[k] ??= i.message;
      }
      setErrors(errs);
      return null;
    },
    [schema, values],
  );

  /** Asigna errores de validación devueltos por el servidor. */
  const setServerErrors = useCallback((err: unknown) => {
    if (err instanceof ApiError && Array.isArray(err.details)) {
      const errs: Record<string, string> = {};
      for (const d of err.details as { campo: string; mensaje: string }[]) errs[d.campo] ??= d.mensaje;
      setErrors(errs);
    }
  }, []);

  const reset = useCallback((v: V) => {
    setValues(v);
    setErrors({});
  }, []);

  return { values, set, errors, validate, setServerErrors, reset };
}

/** Mutación que invalida las consultas indicadas al terminar con éxito. */
export function useSave<TIn, TOut>(fn: (input: TIn) => Promise<TOut>, invalidate: string[][], onSuccess?: (r: TOut) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (r) => {
      await Promise.all(invalidate.map((k) => qc.invalidateQueries({ queryKey: k })));
      onSuccess?.(r);
    },
  });
}

/** Convierte el texto de un input numérico a número (o undefined si está vacío). */
export const toNum = (v: string): number | undefined => (v.trim() === '' ? undefined : Number(v.replace(',', '.')));
