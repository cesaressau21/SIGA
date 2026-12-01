const num = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 3 });
const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

export const fmtNum = (n: number) => num.format(Number(n.toFixed(3)));
export const fmtMoney = (n: number) => money.format(n);

/** «120 cajas», «1 caja», «35 kg», «2 t». */
export const cant = (n: number, unidad: string) =>
  `${fmtNum(n)} ${unidad === 'kg' ? 'kg' : unidad === 'ton' ? 't' : n === 1 ? unidad : `${unidad}s`}`;

/** «2026-11-30» → «30/11/2026» (sin conversión de zona horaria). */
export const fmtFecha = (v: string) => {
  const [y, m, d] = v.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
};

/** Suma `campo` agrupando por `unidad` y devuelve «1,200 kg · 35 cajas». */
export function sumaPorUnidad(filas: Record<string, unknown>[], campo = 'cantidad', unidad = 'unidad'): string {
  const acc = new Map<string, number>();
  for (const f of filas) acc.set(String(f[unidad]), (acc.get(String(f[unidad])) ?? 0) + Number(f[campo] ?? 0));
  return [...acc.entries()].map(([u, n]) => cant(n, u)).join(' · ') || '0';
}
