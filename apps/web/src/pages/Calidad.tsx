import { type Paginado, RESULTADO_CALIDAD_ETIQUETA, RESULTADOS_CALIDAD, type Revision } from '@siga/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { OperacionPorCodigo } from '../components/LoteBuscador';
import { Badge, Button, Card, DataTable, ErrorMessage, FilterInput, FilterSelect, PageHeader, Pagination, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtFechaHora } from '../lib/format';

const COLOR = { aprobado: 'green', aprobado_con_observaciones: 'amber', rechazado: 'red' } as const;

export function CalidadPage() {
  const { can } = useAuth();
  const [f, setF] = useState({ resultado: '', desde: '', hasta: '' });
  const [page, setPage] = useState(1);
  const [nueva, setNueva] = useState(false);
  const set = (k: keyof typeof f, v: string) => {
    setF({ ...f, [k]: v });
    setPage(1);
  };
  const lista = useQuery({
    queryKey: ['calidad', f, page],
    queryFn: () => api.get<Paginado<Revision>>('/calidad', { ...f, page }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Control de calidad"
        subtitle="Inspecciones de lotes. Un resultado «rechazado» retiene el lote automáticamente."
        actions={can('calidad', 'crear') && <Button icon={<Plus className="size-4" />} onClick={() => setNueva(true)}>Nueva inspección</Button>}
      />
      <Card>
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <FilterSelect value={f.resultado} onChange={(e) => set('resultado', e.target.value)} aria-label="Resultado">
            <option value="">Todos los resultados</option>
            {RESULTADOS_CALIDAD.map((r) => <option key={r} value={r}>{RESULTADO_CALIDAD_ETIQUETA[r]}</option>)}
          </FilterSelect>
          <FilterInput type="date" value={f.desde} onChange={(e) => set('desde', e.target.value)} aria-label="Desde" title="Desde" />
          <FilterInput type="date" value={f.hasta} onChange={(e) => set('hasta', e.target.value)} aria-label="Hasta" title="Hasta" />
        </div>
        <ErrorMessage error={lista.error} />
        {lista.isLoading ? <Spinner /> : lista.data && (
          <>
            <DataTable
              rows={lista.data.data}
              rowKey={(r) => r.id}
              empty="No hay inspecciones registradas"
              columns={[
                { header: 'Fecha', cell: (r) => <span className="whitespace-nowrap">{fmtFechaHora(r.fecha)}</span> },
                { header: 'Lote', cell: (r) => <Link to={`/lotes/${r.lote.id}`} className="whitespace-nowrap font-mono text-xs font-semibold text-brand-700 hover:underline">{r.lote.codigo}</Link> },
                { header: 'Cultivo', hideOnMobile: true, cell: (r) => r.cultivo },
                { header: 'Resultado', cell: (r) => <Badge color={COLOR[r.resultado]}>{RESULTADO_CALIDAD_ETIQUETA[r.resultado]}</Badge> },
                { header: 'Defectos', hideOnMobile: true, cell: (r) => (r.defectos.length ? r.defectos.join(', ') : '—') },
                { header: 'Responsable', hideOnMobile: true, cell: (r) => r.responsable },
              ]}
            />
            <Pagination page={page} pageSize={lista.data.pageSize} total={lista.data.total} onChange={setPage} />
          </>
        )}
      </Card>
      <OperacionPorCodigo operacion="calidad" open={nueva} onClose={() => setNueva(false)} />
    </>
  );
}
