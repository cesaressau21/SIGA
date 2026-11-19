import { type Cosecha, ESTADO_LOTE_ETIQUETA, type EstadoLote, type Lote } from '@siga/shared';
import { useNavigate } from 'react-router';
import { fmtCant, fmtFecha } from '../lib/format';
import { Badge, DataTable } from './ui';

const ESTADO_COLOR: Record<EstadoLote, 'green' | 'leaf' | 'gray' | 'amber' | 'red' | 'blue'> = {
  recien_cosechado: 'leaf',
  en_almacenamiento: 'green',
  en_revision: 'amber',
  disponible: 'blue',
  parcialmente_distribuido: 'blue',
  distribuido: 'gray',
  retenido: 'red',
  dado_de_baja: 'gray',
};

export const EstadoLoteBadge = ({ estado }: { estado: EstadoLote }) => (
  <Badge color={ESTADO_COLOR[estado]}>{ESTADO_LOTE_ETIQUETA[estado]}</Badge>
);

export function CosechasTable({ rows, ocultarProductor }: { rows: Cosecha[]; ocultarProductor?: boolean }) {
  const navigate = useNavigate();
  return (
    <DataTable
      rows={rows}
      rowKey={(c) => c.id}
      onRowClick={(c) => navigate(`/cosechas/${c.id}`)}
      empty="No hay cosechas registradas"
      columns={[
        { header: 'Código', cell: (c) => <span className="whitespace-nowrap font-mono text-xs text-muted">{c.codigo}</span> },
        { header: 'Fecha', cell: (c) => fmtFecha(c.fecha) },
        ...(ocultarProductor ? [] : [{ header: 'Productor', cell: (c: Cosecha) => <span className="font-medium">{c.productor.nombre}</span> }]),
        { header: 'Cultivo', cell: (c) => c.cultivo.nombre },
        { header: 'Cantidad', cell: (c) => <span className="tabular-nums">{fmtCant(c.cantidad, c.unidad)}</span>, className: 'text-right' },
        {
          header: 'En lotes',
          hideOnMobile: true,
          className: 'text-right',
          cell: (c) =>
            c.lotes ? (
              <span className="tabular-nums">{c.lotes} · {fmtCant(c.cantidadEnLotes, c.unidad)}</span>
            ) : (
              <Badge color="amber">Sin lotes</Badge>
            ),
        },
        { header: 'Registró', cell: (c) => c.registradoPor.nombre, hideOnMobile: true },
      ]}
    />
  );
}

export function LotesTable({ rows, compacto }: { rows: Lote[]; compacto?: boolean }) {
  const navigate = useNavigate();
  return (
    <DataTable
      rows={rows}
      rowKey={(l) => l.id}
      onRowClick={(l) => navigate(`/lotes/${l.id}`)}
      empty="No hay lotes"
      columns={[
        { header: 'Lote', cell: (l) => <span className="whitespace-nowrap font-mono text-xs font-semibold">{l.codigo}</span> },
        ...(compacto
          ? []
          : [
              { header: 'Productor', cell: (l: Lote) => l.productor.nombre, hideOnMobile: true },
              { header: 'Cultivo', cell: (l: Lote) => l.cultivo.nombre },
            ]),
        { header: 'Disponible', className: 'text-right', cell: (l) => <span className="tabular-nums">{fmtCant(l.cantidadDisponible, l.unidad)}</span> },
        { header: 'Inicial', className: 'text-right', hideOnMobile: true, cell: (l) => <span className="tabular-nums text-muted">{fmtCant(l.cantidadInicial, l.unidad)}</span> },
        { header: 'Bodega', hideOnMobile: true, cell: (l) => l.bodegas.map((b) => b.nombre).join(', ') || '—' },
        { header: 'Estado', cell: (l) => <EstadoLoteBadge estado={l.estado} /> },
      ]}
    />
  );
}
