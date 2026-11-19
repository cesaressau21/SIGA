import type { Cosecha, Paginado } from '@siga/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { CosechasTable } from '../components/tablas';
import { Button, Card, ErrorMessage, FilterInput, FilterSelect, PageHeader, Pagination, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDebounced } from '../lib/hooks';
import { nombreCompleto, useCultivos, useProductoresOpciones } from '../lib/queries';
import { CosechaForm } from './CosechaForm';

export function CosechasPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const cultivos = useCultivos();
  const productores = useProductoresOpciones();
  const [f, setF] = useState({ q: '', productorId: '', cultivoId: '', desde: '', hasta: '' });
  const [page, setPage] = useState(1);
  const [nueva, setNueva] = useState(false);
  const q = useDebounced(f.q);
  const set = (k: keyof typeof f, v: string) => {
    setF({ ...f, [k]: v });
    setPage(1);
  };

  const lista = useQuery({
    queryKey: ['cosechas', { ...f, q, page }],
    queryFn: () => api.get<Paginado<Cosecha>>('/cosechas', { ...f, q, page }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Cosechas"
        subtitle="Registro de lo recolectado por cada productor."
        actions={can('cosechas', 'crear') && <Button icon={<Plus className="size-4" />} onClick={() => setNueva(true)}>Registrar cosecha</Button>}
      />
      <Card>
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <FilterInput className="pl-9" placeholder="Buscar código o productor" value={f.q} onChange={(e) => set('q', e.target.value)} aria-label="Buscar" />
          </div>
          <FilterSelect value={f.productorId} onChange={(e) => set('productorId', e.target.value)} aria-label="Productor">
            <option value="">Todos los productores</option>
            {productores.data?.map((p) => <option key={p.id} value={p.id}>{nombreCompleto(p)}</option>)}
          </FilterSelect>
          <FilterSelect value={f.cultivoId} onChange={(e) => set('cultivoId', e.target.value)} aria-label="Cultivo">
            <option value="">Todos los cultivos</option>
            {cultivos.data?.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </FilterSelect>
          <FilterInput type="date" value={f.desde} onChange={(e) => set('desde', e.target.value)} aria-label="Desde" title="Desde" />
          <FilterInput type="date" value={f.hasta} onChange={(e) => set('hasta', e.target.value)} aria-label="Hasta" title="Hasta" />
        </div>
        <ErrorMessage error={lista.error} />
        {lista.isLoading ? <Spinner /> : lista.data && (
          <>
            <CosechasTable rows={lista.data.data} />
            <Pagination page={page} pageSize={lista.data.pageSize} total={lista.data.total} onChange={setPage} />
          </>
        )}
      </Card>
      <CosechaForm open={nueva} onClose={() => setNueva(false)} onSaved={(c) => navigate(`/cosechas/${c.id}`)} />
    </>
  );
}
