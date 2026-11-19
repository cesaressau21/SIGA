import type { EventoTraza, TipoEventoTraza } from '@siga/shared';
import { ArrowRightLeft, Boxes, ClipboardCheck, PackageMinus, RefreshCw, Tractor } from 'lucide-react';
import type { ReactNode } from 'react';
import { fmtFechaHora } from '../lib/format';
import { cx, EmptyState } from './ui';

const ICONO: Record<TipoEventoTraza, { icon: ReactNode; cls: string }> = {
  cosecha: { icon: <Tractor className="size-4" />, cls: 'bg-leaf-100 text-leaf-600' },
  lote: { icon: <Boxes className="size-4" />, cls: 'bg-brand-100 text-brand-700' },
  movimiento: { icon: <ArrowRightLeft className="size-4" />, cls: 'bg-sky-100 text-sky-700' },
  estado: { icon: <RefreshCw className="size-4" />, cls: 'bg-amber-100 text-amber-700' },
  calidad: { icon: <ClipboardCheck className="size-4" />, cls: 'bg-violet-100 text-violet-700' },
  merma: { icon: <PackageMinus className="size-4" />, cls: 'bg-red-100 text-red-700' },
};

/** Línea de tiempo cronológica del recorrido de un lote. */
export function Timeline({ eventos }: { eventos: EventoTraza[] }) {
  if (!eventos.length) return <EmptyState title="Sin eventos registrados" />;
  return (
    <ol className="relative">
      {eventos.map((e, i) => (
        <li key={i} className="relative flex gap-4 pb-6 last:pb-0">
          {i < eventos.length - 1 && <span className="absolute left-[17px] top-9 h-[calc(100%-2.25rem)] w-px bg-line" aria-hidden />}
          <span className={cx('flex size-9 shrink-0 items-center justify-center rounded-full', ICONO[e.tipo].cls)}>{ICONO[e.tipo].icon}</span>
          <div className="min-w-0 pt-1">
            <p className="font-semibold leading-tight">{e.titulo}</p>
            <p className="mt-1 text-sm text-ink/80">{e.descripcion}</p>
            <p className="mt-1 text-xs text-muted">
              {fmtFechaHora(e.fecha)}
              {e.usuario && ` · ${e.usuario}`}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
