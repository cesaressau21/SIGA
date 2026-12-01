import type { Rol } from './catalogos';

export const MODULOS = [
  'dashboard',
  'usuarios',
  'auditoria',
  'productores',
  'cultivos',
  'cosechas',
  'bodegas',
  'lotes',
  'inventario',
  'calidad',
  'mermas',
  'jornaleros',
  'jornadas',
  'pagos',
  'reportes',
] as const;
export type Modulo = (typeof MODULOS)[number];

export const ACCIONES = ['ver', 'crear', 'editar', 'eliminar'] as const;
export type Accion = (typeof ACCIONES)[number];

type Matriz = Record<Rol, Partial<Record<Modulo, readonly Accion[]>>>;

const TODO: readonly Accion[] = ACCIONES;
const VER: readonly Accion[] = ['ver'];
const REGISTRAR: readonly Accion[] = ['ver', 'crear'];
const GESTIONAR: readonly Accion[] = ['ver', 'crear', 'editar'];

/**
 * Matriz de permisos por rol, módulo y operación.
 * Es la única fuente de verdad: el backend la aplica en cada ruta y
 * el frontend la usa sólo para ocultar opciones no disponibles.
 */
export const PERMISOS: Matriz = {
  administrador: Object.fromEntries(MODULOS.map((m) => [m, TODO])),
  encargado: {
    dashboard: VER,
    productores: VER,
    cultivos: VER,
    cosechas: GESTIONAR,
    bodegas: GESTIONAR,
    lotes: GESTIONAR,
    inventario: GESTIONAR,
    calidad: GESTIONAR,
    mermas: REGISTRAR,
    jornaleros: VER,
    jornadas: GESTIONAR,
    pagos: VER,
    reportes: VER,
  },
  trabajador: {
    dashboard: VER,
    productores: VER,
    cultivos: VER,
    cosechas: REGISTRAR,
    bodegas: VER,
    lotes: VER,
    inventario: VER,
    calidad: VER,
    jornaleros: VER,
    jornadas: REGISTRAR,
  },
  consulta: {
    dashboard: VER,
    productores: VER,
    cultivos: VER,
    cosechas: VER,
    bodegas: VER,
    lotes: VER,
    inventario: VER,
    calidad: VER,
    mermas: VER,
    jornaleros: VER,
    jornadas: VER,
    pagos: VER,
    reportes: VER,
  },
};

export function puede(rol: Rol, modulo: Modulo, accion: Accion): boolean {
  return PERMISOS[rol]?.[modulo]?.includes(accion) ?? false;
}
