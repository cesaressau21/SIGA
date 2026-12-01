import type { ErrorApi, SesionRespuesta } from '@siga/shared';

const BASE = import.meta.env.VITE_API_URL ?? '/api';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

let accessToken: string | null = null;
let refreshing: Promise<SesionRespuesta | null> | null = null;
let onSessionLost: (() => void) | null = null;

export const setAccessToken = (t: string | null) => {
  accessToken = t;
};
export const setOnSessionLost = (fn: () => void) => {
  onSessionLost = fn;
};

/** Renueva la sesión con la cookie httpOnly. Varias peticiones concurrentes comparten un solo refresco. */
export function refreshSession(): Promise<SesionRespuesta | null> {
  refreshing ??= fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'include' })
    .then(async (r) => {
      if (!r.ok) return null;
      const s = (await r.json()) as SesionRespuesta;
      accessToken = s.accessToken;
      return s;
    })
    .catch(() => null)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

async function toError(r: Response): Promise<ApiError> {
  const body = (await r.json().catch(() => null)) as ErrorApi | null;
  const message =
    body?.error?.message ??
    (r.status >= 500 ? 'El servidor no está disponible. Intente más tarde.' : 'No se pudo completar la operación');
  return new ApiError(r.status, body?.error?.code ?? 'ERROR', message, body?.error?.details);
}

type Params = Record<string, string | number | boolean | undefined | null>;

export function qs(params?: Params): string {
  if (!params) return '';
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : '';
}

export async function request<T>(method: string, path: string, body?: unknown, retry = true): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${BASE}${path}`, {
      method,
      credentials: 'include',
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'SIN_CONEXION', 'No hay conexión con el servidor. Revise su internet.');
  }
  if (r.status === 401 && retry && !path.startsWith('/auth/')) {
    const s = await refreshSession();
    if (s) return request<T>(method, path, body, false);
    onSessionLost?.();
  }
  if (!r.ok) throw await toError(r);
  if (r.status === 204) return undefined as T;
  return (await r.json()) as T;
}

export const api = {
  get: <T>(path: string, params?: Params) => request<T>('GET', `${path}${qs(params)}`),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
};

/**
 * Descarga un archivo generado por la API (PDF, Excel) con la sesión actual
 * y lo guarda con el nombre que indica el servidor.
 */
export async function descargar(path: string, params?: Params, intento = true): Promise<void> {
  let r: Response;
  try {
    r = await fetch(`${BASE}${path}${qs(params)}`, {
      credentials: 'include',
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    });
  } catch {
    throw new ApiError(0, 'SIN_CONEXION', 'No hay conexión con el servidor. Revise su internet.');
  }
  if (r.status === 401 && intento) {
    if (await refreshSession()) return descargar(path, params, false);
    onSessionLost?.();
  }
  if (!r.ok) throw await toError(r);
  const nombre = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'reporte';
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
