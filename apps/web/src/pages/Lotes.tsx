import { ESTADO_LOTE_ETIQUETA, ESTADOS_LOTE, type Lote, type Paginado } from '@siga/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { LotesTable } from '../components/tablas';
import { Card, ErrorMessage, FilterInput, FilterSelect, PageHeader, Pagination, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useDebounced } from '../lib/hooks';
import { useBodegas, useCultivos } from '../lib/queries';

export function LotesPage() {
  const cultivos = useCultivos();
  const bodegas = useBodegas();
  const [params] = useSearchParams();
  const [f, setF] = useState({ q: '', estado: '', bodegaId: params.get('bodegaId') ?? '', cultivoId: '' });
  const [page, setPage] = useState(1);
  const q = useDebounced(f.q);
  const set = (k: keyof typeof f, v: string) => {
    setF({ ...f, [k]: v });
    setPage(1);
  };
  const lista = useQuery({
    queryKey: ['lotes', { ...f, q, page }],
    queryFn: () => api.get<Paginado<Lote>>('/lotes', { ...f, q, page }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader title="Lotes" subtitle="Cada lote tiene un código QR único para su trazabilidad. Se generan desde una cosecha." />
      <Card>
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <FilterInput className="pl-9" placeholder="Código de lote, cosecha o productor" value={f.q} onChange={(e) => set('q', e.target.value)} aria-label="Buscar" />
          </div>
          <FilterSelect value={f.estado} onChange={(e) => set('estado', e.target.value)} aria-label="Estado">
            <option value="">Todos los estados</option>
            {ESTADOS_LOTE.map((s) => <option key={s} value={s}>{ESTADO_LOTE_ETIQUETA[s]}</option>)}
          </FilterSelect>
          <FilterSelect value={f.bodegaId} onChange={(e) => set('bodegaId', e.target.value)} aria-label="Bodega">
            <option value="">Todas las bodegas</option>
            {bodegas.data?.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
          </FilterSelect>
          <FilterSelect value={f.cultivoId} onChange={(e) => set('cultivoId', e.target.value)} aria-label="Cultivo">
            <option value="">Todos los cultivos</option>
            {cultivos.data?.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </FilterSelect>
        </div>
        <ErrorMessage error={lista.error} />
        {lista.isLoading ? <Spinner /> : lista.data && (
          <>
            <LotesTable rows={lista.data.data} />
            <Pagination page={page} pageSize={lista.data.pageSize} total={lista.data.total} onChange={setPage} />
          </>
        )}
      </Card>
    </>
  );
}
