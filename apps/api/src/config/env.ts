import { existsSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

// Carga apps/api/.env si existe (Node >= 20.12). En producción se usan variables reales.
const envFile = path.resolve(process.cwd(), '.env');
if (existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(4000),
    /** postgres://usuario:clave@host:5432/siga — obligatorio en producción. */
    DATABASE_URL: z.string().optional(),
    /** Directorio de datos de PGlite cuando no hay DATABASE_URL (sólo desarrollo). */
    PGLITE_DATA_DIR: z.string().default('./.data/pglite'),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET debe tener al menos 32 caracteres'),
    ACCESS_TOKEN_TTL_MIN: z.coerce.number().int().min(1).default(15),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).default(7),
    CORS_ORIGINS: z.string().default('http://localhost:5173'),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    /** Zona horaria para fechas y horas en reportes exportados. */
    APP_TIMEZONE: z.string().default('America/Mexico_City'),
  })
  .refine((e) => e.NODE_ENV !== 'production' || !!e.DATABASE_URL, {
    message: 'DATABASE_URL es obligatorio en producción',
    path: ['DATABASE_URL'],
  });

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const detalle = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Configuración inválida:\n${detalle}`);
  }
  return parsed.data;
}
