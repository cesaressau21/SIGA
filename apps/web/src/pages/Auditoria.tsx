import type { Paginado } from '@siga/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Card, DataTable, ErrorMessage, PageHeader, Pagination, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { fmtFechaHora } from '../lib/format';

interface Registro {
  id: number;
  accion: string;
  entidad: string;
  entidadId: string | null;
  detalle: Record<string, unknown> | null;
  ip: string | null;
  createdAt: string;
  usuario: string | null;
}

export function AuditoriaPage() {
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['auditoria', page],
    queryFn: () => api.get<Paginado<Registro>>('/auditoria', { page, pageSize: 50 }),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader title="Bitácora de acciones" subtitle="Registro de las operaciones importantes realizadas en el sistema." />
      <Card>
        <ErrorMessage error={q.error} />
        {q.isLoading ? <Spinner /> : q.data && (
          <>
            <DataTable
              rows={q.data.data}
              rowKey={(r) => String(r.id)}
              columns={[
                { header: 'Fecha', cell: (r) => <span className="whitespace-nowrap">{fmtFechaHora(r.createdAt)}</span> },
                { header: 'Usuario', cell: (r) => r.usuario ?? '—' },
                { header: 'Acción', cell: (r) => r.accion.replace(/_/g, ' ') },
                { header: 'Módulo', cell: (r) => r.entidad },
                {
                  header: 'Detalle',
                  hideOnMobile: true,
                  cell: (r) => <code className="block max-w-md truncate text-xs text-muted" title={JSON.stringify(r.detalle)}>{r.detalle ? JSON.stringify(r.detalle) : '—'}</code>,
                },
                { header: 'IP', cell: (r) => r.ip ?? '—', hideOnMobile: true },
              ]}
            />
            <Pagination page={page} pageSize={50} total={q.data.total} onChange={setPage} />
          </>
        )}
      </Card>
    </>
  );
}
