import { z } from 'zod';
import {
  ESTADOS_JORNADA,
  ESTADOS_LOTE_MANUALES,
  METODOS_PAGO,
  MOTIVOS_MERMA,
  RESULTADOS_CALIDAD,
  ROLES,
  TIPOS_MOVIMIENTO,
  TIPOS_PAGO,
  UNIDADES,
} from './catalogos';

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

// ───────────── Inventario (fase 4) ─────────────
const clientId = uuid.optional();

export const salidaSchema = z.object({
  clientId,
  loteId: uuid,
  bodegaId: uuid,
  cantidad,
  destino: texto(200, 'El destino'),
  motivo: textoOpcional(500),
});

export const transferenciaSchema = z
  .object({
    clientId,
    loteId: uuid,
    bodegaOrigenId: uuid,
    bodegaDestinoId: uuid,
    cantidad,
    motivo: textoOpcional(500),
  })
  .refine((d) => d.bodegaOrigenId !== d.bodegaDestinoId, {
    message: 'La bodega de destino debe ser distinta a la de origen',
    path: ['bodegaDestinoId'],
  });

/** Corrección de existencias (sólo administrador). Siempre exige motivo y queda auditada. */
export const ajusteSchema = z.object({
  clientId,
  loteId: uuid,
  bodegaId: uuid,
  sentido: z.enum(['aumento', 'disminucion'], { error: 'Indique si el ajuste aumenta o disminuye' }),
  cantidad,
  motivo: texto(500, 'El motivo'),
});

export const nivelMinimoSchema = z.object({
  bodegaId: uuid,
  cultivoId: uuid,
  unidad,
  /** null elimina el nivel mínimo configurado. */
  cantidadMinima: z.number().min(0, 'No puede ser negativo').max(99_999_999_999).nullable(),
});

export const existenciasFiltroSchema = paginacionSchema.extend({
  q: z.string().trim().max(100).optional(),
  bodegaId: uuid.optional(),
  cultivoId: uuid.optional(),
});

export const movimientosFiltroSchema = paginacionSchema.extend({
  tipo: z.enum(TIPOS_MOVIMIENTO).optional(),
  loteId: uuid.optional(),
  bodegaId: uuid.optional(),
  desde: fechaISO.optional(),
  hasta: fechaISO.optional(),
});

// ───────────── Calidad ─────────────
export const revisionSchema = z.object({
  clientId,
  loteId: uuid,
  resultado: z.enum(RESULTADOS_CALIDAD, { error: 'Seleccione el resultado' }),
  defectos: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  observaciones: textoOpcional(1000),
});

export const revisionesFiltroSchema = paginacionSchema.extend({
  loteId: uuid.optional(),
  resultado: z.enum(RESULTADOS_CALIDAD).optional(),
  desde: fechaISO.optional(),
  hasta: fechaISO.optional(),
});

// ───────────── Mermas ─────────────
export const mermaSchema = z.object({
  clientId,
  loteId: uuid,
  bodegaId: uuid,
  cantidad,
  motivo: z.enum(MOTIVOS_MERMA, { error: 'Seleccione el motivo' }),
  fecha: fechaEvento,
  observaciones: textoOpcional(1000),
});

export const mermasFiltroSchema = paginacionSchema.extend({
  desde: fechaISO.optional(),
  hasta: fechaISO.optional(),
  motivo: z.enum(MOTIVOS_MERMA).optional(),
  bodegaId: uuid.optional(),
  cultivoId: uuid.optional(),
  productorId: uuid.optional(),
  loteId: uuid.optional(),
});

export const AGRUPACIONES_MERMA = ['productor', 'cultivo', 'lote', 'bodega', 'periodo', 'motivo'] as const;
export const mermasResumenSchema = mermasFiltroSchema
  .omit({ page: true, pageSize: true })
  .extend({ agrupar: z.enum(AGRUPACIONES_MERMA).default('cultivo') });

export type SalidaInput = z.infer<typeof salidaSchema>;
export type TransferenciaInput = z.infer<typeof transferenciaSchema>;
export type AjusteInput = z.infer<typeof ajusteSchema>;
export type NivelMinimoInput = z.infer<typeof nivelMinimoSchema>;
export type RevisionInput = z.infer<typeof revisionSchema>;
export type MermaInput = z.infer<typeof mermaSchema>;

// ───────────── Personal y pagos (fase 5) ─────────────
export const jornaleroSchema = z.object({
  nombre: texto(120, 'El nombre'),
  apellidos: textoOpcional(160),
  curp,
  telefono,
  direccion: textoOpcional(300),
  comunidad: textoOpcional(120),
  notas: textoOpcional(1000),
});
export const jornaleroEditarSchema = jornaleroSchema.partial();

export const jornalerosFiltroSchema = paginacionSchema.extend({
  q: z.string().trim().max(100).optional(),
  activo: booleanoQuery,
});

export const actividadSchema = z
  .object({
    nombre: texto(100, 'El nombre'),
    tipoPago: z.enum(TIPOS_PAGO, { error: 'Seleccione cómo se paga' }),
    unidadTrabajo: textoOpcional(30),
  })
  .refine((a) => a.tipoPago === 'jornada' || !!a.unidadTrabajo, {
    message: 'Indique la unidad de trabajo (caja, kg, surco…) para pagos a destajo',
    path: ['unidadTrabajo'],
  });
export const actividadEditarSchema = z.object({
  nombre: texto(100, 'El nombre').optional(),
  unidadTrabajo: textoOpcional(30).optional(),
  activo: z.boolean().optional(),
});

const dinero = z
  .number({ error: 'Monto inválido' })
  .positive('El monto debe ser mayor a cero')
  .max(9_999_999_999, 'Monto demasiado grande')
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, 'Máximo dos decimales');

export const tarifaSchema = z.object({
  actividadId: uuid,
  /** null = tarifa general para cualquier cultivo. */
  cultivoId: uuid.nullish(),
  monto: dinero,
  vigenteDesde: fechaISO,
});

export const tarifaVigenteSchema = z.object({
  actividadId: uuid,
  cultivoId: uuid.optional(),
  fecha: fechaISO,
});

const hora = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida (HH:MM)')
  .nullish()
  .or(z.literal(''))
  .transform((v) => (v ? v : null));

export const jornadaSchema = z
  .object({
    clientId: uuid.optional(),
    jornaleroId: uuid,
    fecha: fechaEvento,
    horaInicio: hora,
    horaFin: hora,
    actividadId: uuid,
    cultivoId: uuid.nullish(),
    cantidadTrabajo: cantidad.nullish(),
    observaciones: textoOpcional(1000),
  })
  .refine((j) => !j.horaInicio || !j.horaFin || j.horaFin > j.horaInicio, {
    message: 'La hora de fin debe ser posterior a la de inicio',
    path: ['horaFin'],
  });

export const jornadasFiltroSchema = paginacionSchema.extend({
  jornaleroId: uuid.optional(),
  actividadId: uuid.optional(),
  estado: z.enum(ESTADOS_JORNADA).optional(),
  desde: fechaISO.optional(),
  hasta: fechaISO.optional(),
});

export const anularSchema = z.object({ motivo: texto(500, 'El motivo') });

export const pagoSchema = z.object({
  jornaleroId: uuid,
  jornadaIds: z.array(uuid).min(1, 'Seleccione al menos una jornada').max(500),
  metodo: z.enum(METODOS_PAGO, { error: 'Seleccione el método de pago' }),
  fechaPago: fechaEvento,
  notas: textoOpcional(500),
});

export const pagosFiltroSchema = paginacionSchema.extend({
  jornaleroId: uuid.optional(),
  estado: z.enum(['registrado', 'anulado']).optional(),
  desde: fechaISO.optional(),
  hasta: fechaISO.optional(),
});

export type JornaleroInput = z.infer<typeof jornaleroSchema>;
export type ActividadInput = z.infer<typeof actividadSchema>;
export type TarifaInput = z.infer<typeof tarifaSchema>;
export type JornadaInput = z.infer<typeof jornadaSchema>;
export type PagoInput = z.infer<typeof pagoSchema>;

// ───────────── Reportes (fase 6) ─────────────
export const FILTROS_REPORTE = ['desde', 'hasta', 'cultivoId', 'productorId', 'bodegaId', 'jornaleroId'] as const;
export type FiltroReporte = (typeof FILTROS_REPORTE)[number];

export const reporteFiltroSchema = z
  .object({
    desde: fechaISO.optional(),
    hasta: fechaISO.optional(),
    cultivoId: uuid.optional(),
    productorId: uuid.optional(),
    bodegaId: uuid.optional(),
    jornaleroId: uuid.optional(),
    formato: z.enum(['json', 'pdf', 'xlsx']).default('json'),
  })
  .refine((f) => !f.desde || !f.hasta || f.desde <= f.hasta, {
    message: 'La fecha inicial no puede ser posterior a la final',
    path: ['hasta'],
  });
export type ReporteFiltros = z.infer<typeof reporteFiltroSchema>;
