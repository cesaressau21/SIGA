import {
  AGRUPACIONES_MERMA,
  type Merma,
  type MermaResumen,
  MOTIVO_MERMA_ETIQUETA,
  MOTIVOS_MERMA,
  type MotivoMerma,
  type Paginado,
} from '@siga/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { OperacionPorCodigo } from '../components/LoteBuscador';
import { Button, Card, DataTable, EmptyState, ErrorMessage, FilterInput, FilterSelect, PageHeader, Pagination, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtCant, fmtFecha, fmtNum, fmtPeriodo } from '../lib/format';
import { nombreCompleto, useBodegas, useCultivos, useProductoresOpciones } from '../lib/queries';

const AGRUPAR_ETIQUETA: Record<(typeof AGRUPACIONES_MERMA)[number], string> = {
  productor: 'Productor',
  cultivo: 'Cultivo',
  lote: 'Lote',
  bodega: 'Bodega',
  periodo: 'Mes',
  motivo: 'Motivo',
};

export function MermasPage() {
  const { can } = useAuth();
  const bodegas = useBodegas();
  const cultivos = useCultivos();
  const productores = useProductoresOpciones();
  const [f, setF] = useState({ desde: '', hasta: '', motivo: '', bodegaId: '', cultivoId: '', productorId: '' });
  const [agrupar, setAgrupar] = useState<(typeof AGRUPACIONES_MERMA)[number]>('cultivo');
  const [page, setPage] = useState(1);
  const [nueva, setNueva] = useState(false);
  const set = (k: keyof typeof f, v: string) => {
    setF({ ...f, [k]: v });
    setPage(1);
  };

  const resumen = useQuery({
    queryKey: ['mermas', 'resumen', f, agrupar],
    queryFn: () => api.get<MermaResumen[]>('/mermas/resumen', { ...f, agrupar }),
  });
  const lista = useQuery({
    queryKey: ['mermas', 'lista', f, page],
    queryFn: () => api.get<Paginado<Merma>>('/mermas', { ...f, page }),
    placeholderData: keepPreviousData,
  });

  // Totales por unidad (no se suman kilos con cajas).
  const totales = Object.values(
    (resumen.data ?? []).reduce<Record<string, { unidad: string; cantidad: number }>>((acc, r) => {
      acc[r.unidad] = { unidad: r.unidad, cantidad: (acc[r.unidad]?.cantidad ?? 0) + r.cantidad };
      return acc;
    }, {}),
  );
  const datos = (resumen.data ?? []).map((r) => ({
    nombre: `${agrupar === 'periodo' ? fmtPeriodo(r.clave) : r.clave} (${r.unidad})`,
    cantidad: r.cantidad,
  }));

  return (
    <>
      <PageHeader
        title="Mermas"
        subtitle="Pérdidas de producto. Cada merma descuenta automáticamente el inventario de su bodega."
        actions={can('mermas', 'crear') && <Button icon={<Plus className="size-4" />} onClick={() => setNueva(true)}>Registrar merma</Button>}
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <FilterInput type="date" value={f.desde} onChange={(e) => set('desde', e.target.value)} aria-label="Desde" title="Desde" />
        <FilterInput type="date" value={f.hasta} onChange={(e) => set('hasta', e.target.value)} aria-label="Hasta" title="Hasta" />
        <FilterSelect value={f.motivo} onChange={(e) => set('motivo', e.target.value)} aria-label="Motivo">
          <option value="">Todos los motivos</option>
          {MOTIVOS_MERMA.map((m) => <option key={m} value={m}>{MOTIVO_MERMA_ETIQUETA[m]}</option>)}
        </FilterSelect>
        <FilterSelect value={f.bodegaId} onChange={(e) => set('bodegaId', e.target.value)} aria-label="Bodega">
          <option value="">Todas las bodegas</option>
          {bodegas.data?.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
        </FilterSelect>
        <FilterSelect value={f.cultivoId} onChange={(e) => set('cultivoId', e.target.value)} aria-label="Cultivo">
          <option value="">Todos los cultivos</option>
          {cultivos.data?.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </FilterSelect>
        <FilterSelect value={f.productorId} onChange={(e) => set('productorId', e.target.value)} aria-label="Productor">
          <option value="">Todos los productores</option>
          {productores.data?.map((p) => <option key={p.id} value={p.id}>{nombreCompleto(p)}</option>)}
        </FilterSelect>
      </div>

      <Card
        className="mb-6"
        title={
          <span>
            Pérdidas por {AGRUPAR_ETIQUETA[agrupar].toLowerCase()}
            {totales.length > 0 && <span className="ml-2 font-normal text-muted">· total {totales.map((t) => fmtCant(t.cantidad, t.unidad)).join(' · ')}</span>}
          </span>
        }
        actions={
          <FilterSelect className="w-auto!" value={agrupar} onChange={(e) => setAgrupar(e.target.value as typeof agrupar)} aria-label="Agrupar por">
            {AGRUPACIONES_MERMA.map((a) => <option key={a} value={a}>Agrupar por {AGRUPAR_ETIQUETA[a].toLowerCase()}</option>)}
          </FilterSelect>
        }
      >
        <ErrorMessage error={resumen.error} />
        {resumen.isLoading ? <Spinner /> : datos.length ? (
          <div style={{ height: Math.max(220, datos.length * 36) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={datos} layout="vertical" margin={{ left: 24 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e3e6df" />
                <XAxis type="number" tick={{ fontSize: 12, fill: '#5f6b62' }} />
                <YAxis type="category" dataKey="nombre" width={180} tick={{ fontSize: 12, fill: '#5f6b62' }} />
                <Tooltip formatter={(v) => fmtNum(Number(v))} />
                <Bar dataKey="cantidad" name="Cantidad perdida" fill="#a0522d" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : <EmptyState title="Sin mermas en el periodo" />}
      </Card>

      <Card title="Historial de mermas">
        <ErrorMessage error={lista.error} />
        {lista.isLoading ? <Spinner /> : lista.data && (
          <>
            <DataTable
              rows={lista.data.data}
              rowKey={(m) => m.id}
              empty="No hay mermas registradas"
              columns={[
                { header: 'Fecha', cell: (m) => fmtFecha(m.fecha) },
                { header: 'Lote', cell: (m) => <Link to={`/lotes/${m.lote.id}`} className="whitespace-nowrap font-mono text-xs font-semibold text-brand-700 hover:underline">{m.lote.codigo}</Link> },
                { header: 'Cultivo', hideOnMobile: true, cell: (m) => m.cultivo },
                { header: 'Cantidad', className: 'text-right', cell: (m) => <span className="tabular-nums font-semibold">{fmtCant(m.cantidad, m.unidad)}</span> },
                { header: 'Motivo', cell: (m) => MOTIVO_MERMA_ETIQUETA[m.motivo as MotivoMerma] ?? m.motivo },
                { header: 'Bodega', hideOnMobile: true, cell: (m) => m.bodega.nombre },
                { header: 'Responsable', hideOnMobile: true, cell: (m) => m.responsable },
              ]}
            />
            <Pagination page={page} pageSize={lista.data.pageSize} total={lista.data.total} onChange={setPage} />
          </>
        )}
      </Card>
      <OperacionPorCodigo operacion="merma" open={nueva} onClose={() => setNueva(false)} />
    </>
  );
}
