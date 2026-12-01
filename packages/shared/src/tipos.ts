import type { EstadoLote, Rol, TipoMovimiento, Unidad } from './catalogos';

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
