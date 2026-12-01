import type { Actividad, Bodega, Cultivo, Jornalero, Paginado, Productor } from '@siga/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export const useCultivos = (soloActivos = false) =>
  useQuery({
    queryKey: ['cultivos', soloActivos],
    queryFn: () => api.get<Cultivo[]>('/cultivos', soloActivos ? { activo: true } : undefined),
    staleTime: 5 * 60_000,
  });

export const useBodegas = (soloActivas = false) =>
  useQuery({
    queryKey: ['bodegas', soloActivas],
    queryFn: () => api.get<Bodega[]>('/bodegas', soloActivas ? { activo: true } : undefined),
  });

/** Productores activos para listas desplegables. */
export const useProductoresOpciones = () =>
  useQuery({
    queryKey: ['productores', 'opciones'],
    queryFn: () => api.get<Paginado<Productor>>('/productores', { activo: true, pageSize: 100 }),
    select: (r) => r.data,
    staleTime: 60_000,
  });

export const nombreCompleto = (p: { nombre: string; apellidos?: string | null }) =>
  [p.nombre, p.apellidos].filter(Boolean).join(' ');

export const useJornalerosOpciones = () =>
  useQuery({
    queryKey: ['jornaleros', 'opciones'],
    queryFn: () => api.get<Paginado<Jornalero>>('/jornaleros', { activo: true, pageSize: 100 }),
    select: (r) => r.data,
    staleTime: 60_000,
  });

export const useActividades = (soloActivas = false) =>
  useQuery({
    queryKey: ['actividades', soloActivas],
    queryFn: () => api.get<Actividad[]>('/actividades', soloActivas ? { activo: true } : undefined),
  });
