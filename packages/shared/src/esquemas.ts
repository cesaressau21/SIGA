import { z } from 'zod';
import { ESTADOS_LOTE_MANUALES, ROLES, UNIDADES } from './catalogos';

// ───────────── Utilidades ─────────────
/** Texto opcional: cadena vacía se convierte en null (para limpiar el campo). */
const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .nullish()
    .transform((v) => (v ? v : null));

const texto = (max: number, campo: string) =>
  z.string({ error: `${campo} es obligatorio` }).trim().min(1, `${campo} es obligatorio`).max(max);

export const uuid = z.uuid({ error: 'Identificador inválido' });

/** Fecha local del sistema en formato AAAA-MM-DD. */
export function hoyISO(fecha = new Date()): string {
  const local = new Date(fecha.getTime() - fecha.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

const fechaISO = z.iso.date({ error: 'Fecha inválida (AAAA-MM-DD)' });
/** Fechas de eventos: no pueden estar en el futuro (se tolera un día por zonas horarias). */
const fechaEvento = fechaISO.refine(
  (v) => v <= hoyISO(new Date(Date.now() + 86_400_000)),
  'La fecha no puede ser futura',
);

const cantidad = z
  .number({ error: 'Cantidad inválida' })
  .positive('La cantidad debe ser mayor a cero')
  .max(99_999_999_999, 'Cantidad demasiado grande');

const unidad = z.enum(UNIDADES, { error: 'Unidad de medida inválida' });

const telefono = z
  .string()
  .trim()
  .regex(/^[0-9+\-\s()]{7,20}$/, 'Teléfono inválido')
  .nullish()
  .or(z.literal(''))
  .transform((v) => (v ? v : null));

const emailOpcional = z
  .email('Correo inválido')
  .trim()
  .nullish()
  .or(z.literal(''))
  .transform((v) => (v ? v.toLowerCase() : null));

const curp = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d$/, 'CURP inválida')
  .nullish()
  .or(z.literal(''))
  .transform((v) => (v ? v : null));

export const paginacionSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

const booleanoQuery = z
  .enum(['true', 'false'])
  .optional()
  .transform((v) => (v === undefined ? undefined : v === 'true'));

// ───────────── Autenticación y usuarios ─────────────
export const loginSchema = z.object({
  email: z.email('Correo inválido').trim().toLowerCase(),
  password: z.string().min(1, 'La contraseña es obligatoria').max(200),
});

export const passwordSchema = z
  .string()
  .min(10, 'Mínimo 10 caracteres')
  .max(128, 'Máximo 128 caracteres')
  .regex(/[A-Za-z]/, 'Debe incluir letras')
  .regex(/\d/, 'Debe incluir números');

export const usuarioCrearSchema = z.object({
  nombre: texto(120, 'El nombre'),
  email: z.email('Correo inválido').trim().toLowerCase(),
  password: passwordSchema,
  rol: z.enum(ROLES),
});

export const usuarioEditarSchema = z
  .object({
    nombre: texto(120, 'El nombre'),
    email: z.email('Correo inválido').trim().toLowerCase(),
    rol: z.enum(ROLES),
    activo: z.boolean(),
    password: passwordSchema,
  })
  .partial();

export const cambiarPasswordSchema = z.object({
  actual: z.string().min(1),
  nueva: passwordSchema,
});

// ───────────── Productores ─────────────
export const productorCultivoSchema = z.object({
  cultivoId: uuid,
  superficieHa: z.number().min(0).max(100_000).nullish(),
});

export const productorSchema = z.object({
  nombre: texto(120, 'El nombre'),
  apellidos: textoOpcional(160),
  curp,
  telefono,
  email: emailOpcional,
  direccion: textoOpcional(300),
  comunidad: textoOpcional(120),
  notas: textoOpcional(1000),
  cultivos: z.array(productorCultivoSchema).max(50).optional(),
});
export const productorEditarSchema = productorSchema.partial();

export const productoresFiltroSchema = paginacionSchema.extend({
  q: z.string().trim().max(100).optional(),
  activo: booleanoQuery,
  cultivoId: uuid.optional(),
});

// ───────────── Cultivos ─────────────
export const cultivoSchema = z.object({
  nombre: texto(80, 'El nombre'),
  unidadPredeterminada: unidad.default('kg'),
  descripcion: textoOpcional(500),
});
export const cultivoEditarSchema = cultivoSchema.partial().extend({ activo: z.boolean().optional() });

// ───────────── Bodegas ─────────────
export const bodegaSchema = z.object({
  nombre: texto(100, 'El nombre'),
  ubicacion: textoOpcional(300),
  descripcion: textoOpcional(500),
  capacidad: cantidad.nullish(),
});
export const bodegaEditarSchema = bodegaSchema.partial().extend({ activo: z.boolean().optional() });

// ───────────── Cosechas y lotes ─────────────
export const loteNuevoSchema = z.object({
  bodegaId: uuid,
  cantidad,
  ubicacion: textoOpcional(120),
});

export const cosechaSchema = z.object({
  clientId: uuid.optional(),
  productorId: uuid,
  cultivoId: uuid,
  fecha: fechaEvento,
  cantidad,
  unidad,
  observaciones: textoOpcional(1000),
  /** Lotes a generar en la misma operación (opcional). */
  lotes: z.array(loteNuevoSchema).max(50).optional(),
});

export const cosechaEditarSchema = z
  .object({
    fecha: fechaEvento,
    cantidad,
    observaciones: textoOpcional(1000),
  })
  .partial();

export const cosechasFiltroSchema = paginacionSchema.extend({
  q: z.string().trim().max(100).optional(),
  productorId: uuid.optional(),
  cultivoId: uuid.optional(),
  desde: fechaISO.optional(),
  hasta: fechaISO.optional(),
});

export const loteCrearSchema = loteNuevoSchema.extend({
  cosechaId: uuid,
  clientId: uuid.optional(),
});

export const loteEstadoSchema = z.object({
  estado: z.enum(ESTADOS_LOTE_MANUALES as [string, ...string[]], { error: 'Estado no permitido' }),
  motivo: texto(500, 'El motivo'),
});

export const lotesFiltroSchema = paginacionSchema.extend({
  q: z.string().trim().max(100).optional(),
  estado: z.string().max(30).optional(),
  bodegaId: uuid.optional(),
  cultivoId: uuid.optional(),
  productorId: uuid.optional(),
  cosechaId: uuid.optional(),
});

// ───────────── Dashboard ─────────────
export const dashboardFiltroSchema = z.object({
  desde: fechaISO.optional(),
  hasta: fechaISO.optional(),
  cultivoId: uuid.optional(),
  productorId: uuid.optional(),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type UsuarioCrearInput = z.infer<typeof usuarioCrearSchema>;
export type UsuarioEditarInput = z.infer<typeof usuarioEditarSchema>;
export type ProductorInput = z.infer<typeof productorSchema>;
export type ProductorEditarInput = z.infer<typeof productorEditarSchema>;
export type CultivoInput = z.infer<typeof cultivoSchema>;
export type BodegaInput = z.infer<typeof bodegaSchema>;
export type CosechaInput = z.infer<typeof cosechaSchema>;
export type CosechaEditarInput = z.infer<typeof cosechaEditarSchema>;
export type LoteCrearInput = z.infer<typeof loteCrearSchema>;
export type DashboardFiltro = z.infer<typeof dashboardFiltroSchema>;
