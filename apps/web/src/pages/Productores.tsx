import type { Paginado, Productor } from '@siga/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Badge, Button, Card, DataTable, ErrorMessage, FilterInput, FilterSelect, PageHeader, Pagination, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDebounced } from '../lib/hooks';
import { nombreCompleto, useCultivos } from '../lib/queries';
import { ProductorForm } from './ProductorForm';

export function ProductoresPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const cultivos = useCultivos();
  const [q, setQ] = useState('');
  const [activo, setActivo] = useState('true');
  const [cultivoId, setCultivoId] = useState('');
  const [page, setPage] = useState(1);
  const [nuevo, setNuevo] = useState(false);
  const qDeb = useDebounced(q);

  const lista = useQuery({
    queryKey: ['productores', { qDeb, activo, cultivoId, page }],
    queryFn: () => api.get<Paginado<Productor>>('/productores', { q: qDeb, activo, cultivoId, page }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Productores"
        subtitle="Agricultores asociados y los cultivos que producen."
        actions={can('productores', 'crear') && <Button icon={<Plus className="size-4" />} onClick={() => setNuevo(true)}>Nuevo productor</Button>}
      />
      <Card>
        <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_auto_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <FilterInput className="pl-9" placeholder="Buscar por nombre, código o comunidad" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Buscar" />
          </div>
          <FilterSelect value={cultivoId} onChange={(e) => { setCultivoId(e.target.value); setPage(1); }} aria-label="Cultivo">
            <option value="">Todos los cultivos</option>
            {cultivos.data?.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </FilterSelect>
          <FilterSelect value={activo} onChange={(e) => { setActivo(e.target.value); setPage(1); }} aria-label="Estado">
            <option value="true">Activos</option>
            <option value="false">Inactivos</option>
            <option value="">Todos</option>
          </FilterSelect>
        </div>
        <ErrorMessage error={lista.error} />
        {lista.isLoading ? (
          <Spinner />
        ) : (
          lista.data && (
            <>
              <DataTable
                rows={lista.data.data}
                rowKey={(p) => p.id}
                onRowClick={(p) => navigate(`/productores/${p.id}`)}
                empty="No se encontraron productores"
                columns={[
                  { header: 'Código', cell: (p) => <span className="whitespace-nowrap font-mono text-xs text-muted">{p.codigo}</span> },
                  { header: 'Nombre', cell: (p) => <span className="font-medium">{nombreCompleto(p)}</span> },
                  { header: 'Comunidad', cell: (p) => p.comunidad ?? '—', hideOnMobile: true },
                  { header: 'Teléfono', cell: (p) => p.telefono ?? '—', hideOnMobile: true },
                  {
                    header: 'Cultivos',
                    hideOnMobile: true,
                    cell: (p) => (
                      <div className="flex flex-wrap gap-1">
                        {p.cultivos.length ? p.cultivos.map((c) => <Badge key={c.id} color="leaf">{c.nombre}</Badge>) : '—'}
                      </div>
                    ),
                  },
                  { header: 'Estado', cell: (p) => (p.activo ? <Badge color="green">Activo</Badge> : <Badge>Inactivo</Badge>) },
                ]}
              />
              <Pagination page={page} pageSize={lista.data.pageSize} total={lista.data.total} onChange={setPage} />
            </>
          )
        )}
      </Card>
      <ProductorForm open={nuevo} onClose={() => setNuevo(false)} onSaved={(p) => navigate(`/productores/${p.id}`)} />
    </>
  );
}
