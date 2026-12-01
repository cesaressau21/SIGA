import { UNIDAD_ETIQUETA, type Unidad } from '@siga/shared';

const num = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 3 });
const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

export const fmtNum = (n: number | null | undefined) => (n == null ? '—' : num.format(n));
export const fmtMoney = (n: number) => money.format(n);
export const fmtCant = (n: number | null | undefined, unidad: Unidad | string) =>
  `${fmtNum(n)} ${unidad === 'kg' ? 'kg' : (UNIDAD_ETIQUETA[unidad as Unidad] ?? unidad).toLowerCase()}`;

/** Fechas de negocio (AAAA-MM-DD) se muestran sin conversión de zona horaria. */
export function fmtFecha(v: string | null | undefined): string {
  if (!v) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split('-').map(Number);
    return new Date(y!, m! - 1, d!).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  return new Date(v).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function fmtFechaHora(v: string | null | undefined): string {
  if (!v) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return fmtFecha(v);
  return new Date(v).toLocaleString('es-MX', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function fmtPeriodo(p: string): string {
  const [y, m] = p.split('-').map(Number);
  return new Date(y!, m! - 1, 1).toLocaleDateString('es-MX', { month: 'short', year: '2-digit' });
}

export { hoyISO } from '@siga/shared';

/** Nombre de la unidad para etiquetas de campos: «kg», «cajas», «arpillas»… */
export const unidadEtiqueta = (unidad: Unidad | string) =>
  unidad === 'kg' ? 'kg' : (UNIDAD_ETIQUETA[unidad as Unidad] ?? unidad).toLowerCase();
