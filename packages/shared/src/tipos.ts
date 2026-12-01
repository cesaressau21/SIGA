import type { EstadoJornada, EstadoLote, MetodoPago, Rol, TipoMovimiento, TipoPago, Unidad } from './catalogos';

export interface Paginado<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ErrorApi {
  error: { code: string; message: string; details?: unknown };
}

export interface Usuario {
  id: string;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
  ultimoAcceso: string | null;
  createdAt: string;
}

export interface SesionRespuesta {
  accessToken: string;
  refreshToken?: string;
  usuario: Usuario;
}

export interface CultivoRef {
  id: string;
  nombre: string;
}

export interface Cultivo extends CultivoRef {
  unidadPredeterminada: Unidad;
  descripcion: string | null;
  activo: boolean;
}

export interface Productor {
  id: string;
  codigo: string;
  nombre: string;
  apellidos: string | null;
  curp: string | null;
  telefono: string | null;
  email: string | null;
  direccion: string | null;
  comunidad: string | null;
  notas: string | null;
  activo: boolean;
  createdAt: string;
  cultivos: (CultivoRef & { superficieHa: number | null })[];
}

export interface ProduccionResumen {
  cultivo: string;
  unidad: Unidad;
  cantidad: number;
  cosechas: number;
}

export interface ProductorDetalle extends Productor {
  produccion: ProduccionResumen[];
  totalCosechas: number;
  ultimaCosecha: string | null;
}

export interface Bodega {
  id: string;
  nombre: string;
  ubicacion: string | null;
  descripcion: string | null;
  capacidad: number | null;
  activo: boolean;
  lotes: number;
  existencias: { unidad: Unidad; cantidad: number }[];
}

export interface Cosecha {
  id: string;
  codigo: string;
  fecha: string;
  cantidad: number;
  unidad: Unidad;
  observaciones: string | null;
  productor: { id: string; codigo: string; nombre: string };
  cultivo: CultivoRef;
  registradoPor: { id: string; nombre: string };
  cantidadEnLotes: number;
  lotes: number;
  createdAt: string;
}

export interface Lote {
  id: string;
  codigo: string;
  estado: EstadoLote;
  cantidadInicial: number;
  cantidadDisponible: number;
  unidad: Unidad;
  ubicacion: string | null;
  createdAt: string;
  cosecha: { id: string; codigo: string; fecha: string };
  productor: { id: string; codigo: string; nombre: string };
  cultivo: CultivoRef;
  bodegas: { id: string; nombre: string; cantidad: number }[];
}

export interface CosechaDetalle extends Cosecha {
  detalleLotes: Lote[];
}

export type TipoEventoTraza =
  | 'cosecha'
  | 'lote'
  | 'movimiento'
  | 'estado'
  | 'calidad'
  | 'merma';

export interface EventoTraza {
  tipo: TipoEventoTraza;
  fecha: string;
  titulo: string;
  descripcion: string;
  usuario: string | null;
  movimiento?: TipoMovimiento;
}

export interface Trazabilidad {
  lote: Lote;
  eventos: EventoTraza[];
}

export interface Dashboard {
  totales: {
    productores: number;
    cosechas: number;
    lotes: number;
    lotesConExistencia: number;
    bodegas: number;
    jornaleros: number;
    jornadasPendientesPago: number;
    importePendientePago: number;
  };
  existencias: { unidad: Unidad; cantidad: number }[];
  mermas: { unidad: Unidad; cantidad: number }[];
  existenciasPorBodega: { bodega: string; unidad: Unidad; cantidad: number }[];
  cosechasPorPeriodo: { periodo: string; cosechas: number; cantidad: number; unidad: Unidad }[];
  produccionPorCultivo: { cultivo: string; unidad: Unidad; cantidad: number }[];
  produccionPorProductor: { productor: string; unidad: Unidad; cantidad: number }[];
  movimientosPorPeriodo: { periodo: string; entradas: number; salidas: number; mermas: number }[];
  actividadReciente: { fecha: string; accion: string; entidad: string; descripcion: string; usuario: string | null }[];
}

// ───────────── Fase 4 ─────────────
export interface Existencia {
  loteId: string;
  loteCodigo: string;
  estado: EstadoLote;
  bodega: { id: string; nombre: string };
  cultivo: CultivoRef;
  productor: { id: string; nombre: string };
  unidad: Unidad;
  cantidad: number;
  updatedAt: string;
}

export interface ResumenInventario {
  bodega: { id: string; nombre: string };
  cultivo: CultivoRef;
  unidad: Unidad;
  cantidad: number;
  lotes: number;
  minimo: number | null;
  bajo: boolean;
}

export interface Movimiento {
  id: number;
  tipo: TipoMovimiento;
  fecha: string;
  cantidad: number;
  unidad: Unidad;
  lote: { id: string; codigo: string };
  cultivo: string;
  bodegaOrigen: { id: string; nombre: string } | null;
  bodegaDestino: { id: string; nombre: string } | null;
  destino: string | null;
  motivo: string | null;
  usuario: string;
}

export interface Revision {
  id: string;
  fecha: string;
  resultado: 'aprobado' | 'aprobado_con_observaciones' | 'rechazado';
  defectos: string[];
  observaciones: string | null;
  responsable: string;
  lote: { id: string; codigo: string };
  cultivo: string;
}

export interface Merma {
  id: string;
  fecha: string;
  cantidad: number;
  unidad: Unidad;
  motivo: string;
  observaciones: string | null;
  responsable: string;
  lote: { id: string; codigo: string };
  bodega: { id: string; nombre: string };
  cultivo: string;
  productor: string;
  createdAt: string;
}

export interface MermaResumen {
  clave: string;
  unidad: Unidad;
  cantidad: number;
  registros: number;
}

// ───────────── Fase 5 ─────────────
export interface Jornalero {
  id: string;
  codigo: string;
  nombre: string;
  apellidos: string | null;
  curp: string | null;
  telefono: string | null;
  direccion: string | null;
  comunidad: string | null;
  notas: string | null;
  activo: boolean;
  createdAt: string;
}

export interface JornaleroDetalle extends Jornalero {
  resumen: {
    jornadas: number;
    ultimaJornada: string | null;
    pendientes: number;
    importePendiente: number;
    importePagado: number;
  };
}

export interface Tarifa {
  id: string;
  actividadId: string;
  cultivo: CultivoRef | null;
  monto: number;
  vigenteDesde: string;
  vigenteHasta: string | null;
  creadoPor: string;
}

export interface Actividad {
  id: string;
  nombre: string;
  tipoPago: TipoPago;
  unidadTrabajo: string | null;
  activo: boolean;
  /** Tarifas vigentes hoy (general y por cultivo). */
  tarifasVigentes: Tarifa[];
}

export interface Jornada {
  id: string;
  fecha: string;
  horaInicio: string | null;
  horaFin: string | null;
  jornalero: { id: string; codigo: string; nombre: string };
  actividad: { id: string; nombre: string; tipoPago: TipoPago; unidadTrabajo: string | null };
  cultivo: CultivoRef | null;
  cantidadTrabajo: number | null;
  tarifaAplicada: number;
  importe: number;
  estado: EstadoJornada;
  observaciones: string | null;
  motivoAnulacion: string | null;
  registradoPor: string;
  posibleDuplicado: boolean;
  pago: { id: string; folio: string } | null;
  createdAt: string;
}

export interface JornadasPaginado extends Paginado<Jornada> {
  resumen: { jornadas: number; importe: number };
}

export interface PagoPendiente {
  jornalero: { id: string; codigo: string; nombre: string };
  jornadas: number;
  importe: number;
  desde: string;
  hasta: string;
}

export interface Pago {
  id: string;
  folio: string;
  jornalero: { id: string; codigo: string; nombre: string };
  periodoInicio: string;
  periodoFin: string;
  total: number;
  metodo: MetodoPago;
  fechaPago: string;
  estado: 'registrado' | 'anulado';
  motivoAnulacion: string | null;
  notas: string | null;
  registradoPor: string;
  jornadas: number;
  createdAt: string;
}

export interface PagoDetalle extends Pago {
  detalle: Jornada[];
}

// ───────────── Fase 6 ─────────────
export type TipoColumna = 'texto' | 'numero' | 'dinero' | 'fecha' | 'fechahora';

export interface ColumnaReporte {
  clave: string;
  titulo: string;
  tipo: TipoColumna;
  /** Ancho relativo para PDF y Excel (1 = normal). */
  ancho?: number;
}

export interface ReporteInfo {
  id: string;
  titulo: string;
  descripcion: string;
  grupo: 'Producción' | 'Inventario' | 'Personal';
  filtros: ('desde' | 'hasta' | 'cultivoId' | 'productorId' | 'bodegaId' | 'jornaleroId')[];
  columnas: ColumnaReporte[];
}

export interface ReporteResultado {
  reporte: ReporteInfo;
  filas: Record<string, string | number | null>[];
  totales: string[];
  /** Descripción legible de los filtros aplicados. */
  filtros: string[];
  truncado: boolean;
  generado: string;
}
