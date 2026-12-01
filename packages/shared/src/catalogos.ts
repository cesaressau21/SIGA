export const UNIDADES = ['kg', 'ton', 'caja', 'arpilla', 'pieza'] as const;
export type Unidad = (typeof UNIDADES)[number];

export const UNIDAD_ETIQUETA: Record<Unidad, string> = {
  kg: 'Kilogramos',
  ton: 'Toneladas',
  caja: 'Cajas',
  arpilla: 'Arpillas',
  pieza: 'Piezas',
};

export const ROLES = ['administrador', 'encargado', 'trabajador', 'consulta'] as const;
export type Rol = (typeof ROLES)[number];

export const ROL_ETIQUETA: Record<Rol, string> = {
  administrador: 'Administrador',
  encargado: 'Encargado',
  trabajador: 'Trabajador',
  consulta: 'Consulta',
};

export const ESTADOS_LOTE = [
  'recien_cosechado',
  'en_almacenamiento',
  'en_revision',
  'disponible',
  'parcialmente_distribuido',
  'distribuido',
  'retenido',
  'dado_de_baja',
] as const;
export type EstadoLote = (typeof ESTADOS_LOTE)[number];

export const ESTADO_LOTE_ETIQUETA: Record<EstadoLote, string> = {
  recien_cosechado: 'Recién cosechado',
  en_almacenamiento: 'En almacenamiento',
  en_revision: 'En revisión',
  disponible: 'Disponible',
  parcialmente_distribuido: 'Parcialmente distribuido',
  distribuido: 'Distribuido',
  retenido: 'Retenido',
  dado_de_baja: 'Dado de baja',
};

/** Estados que el usuario puede asignar manualmente. Los de distribución los calcula el sistema. */
export const ESTADOS_LOTE_MANUALES: readonly EstadoLote[] = [
  'en_almacenamiento',
  'en_revision',
  'disponible',
  'retenido',
  'dado_de_baja',
];

export const TIPOS_MOVIMIENTO = ['entrada', 'salida', 'transferencia', 'merma', 'ajuste'] as const;
export type TipoMovimiento = (typeof TIPOS_MOVIMIENTO)[number];

export const MOTIVOS_MERMA = [
  'producto_danado',
  'descomposicion',
  'almacenamiento',
  'transporte',
  'calidad',
  'otro',
] as const;
export type MotivoMerma = (typeof MOTIVOS_MERMA)[number];

export const MOTIVO_MERMA_ETIQUETA: Record<MotivoMerma, string> = {
  producto_danado: 'Producto dañado',
  descomposicion: 'Descomposición',
  almacenamiento: 'Problemas de almacenamiento',
  transporte: 'Daño durante transporte',
  calidad: 'Descartado por calidad',
  otro: 'Otros',
};

export const RESULTADOS_CALIDAD = ['aprobado', 'aprobado_con_observaciones', 'rechazado'] as const;
export type ResultadoCalidad = (typeof RESULTADOS_CALIDAD)[number];

export const RESULTADO_CALIDAD_ETIQUETA: Record<ResultadoCalidad, string> = {
  aprobado: 'Aprobado',
  aprobado_con_observaciones: 'Aprobado con observaciones',
  rechazado: 'Rechazado',
};

/** Defectos sugeridos en las inspecciones (se pueden escribir otros). */
export const DEFECTOS_COMUNES = [
  'Golpes o magulladuras',
  'Sobremaduración',
  'Inmadurez',
  'Plaga o enfermedad',
  'Hongos o pudrición',
  'Tamaño fuera de norma',
  'Color irregular',
  'Daño mecánico',
  'Humedad excesiva',
] as const;

export const TIPO_MOVIMIENTO_ETIQUETA: Record<TipoMovimiento, string> = {
  entrada: 'Entrada',
  salida: 'Salida',
  transferencia: 'Transferencia',
  merma: 'Merma',
  ajuste: 'Ajuste',
};

export const TIPOS_PAGO = ['jornada', 'destajo'] as const;
export type TipoPago = (typeof TIPOS_PAGO)[number];
export const TIPO_PAGO_ETIQUETA: Record<TipoPago, string> = {
  jornada: 'Por jornada',
  destajo: 'A destajo (por cantidad)',
};

export const METODOS_PAGO = ['efectivo', 'transferencia', 'otro'] as const;
export type MetodoPago = (typeof METODOS_PAGO)[number];
export const METODO_PAGO_ETIQUETA: Record<MetodoPago, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  otro: 'Otro',
};

export const ESTADOS_JORNADA = ['pendiente', 'pagada', 'anulada'] as const;
export type EstadoJornada = (typeof ESTADOS_JORNADA)[number];
