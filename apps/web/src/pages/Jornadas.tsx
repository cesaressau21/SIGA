import type { Jornada, JornadasPaginado } from '@siga/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { AnularModal, JornadaForm, JornadasTable } from '../components/jornadas';
import { Button, Card, ErrorMessage, FilterInput, FilterSelect, PageHeader, Pagination, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtMoney } from '../lib/format';
import { nombreCompleto, useActividades, useJornalerosOpciones } from '../lib/queries';

export function JornadasPage() {
  const { can } = useAuth();
  const jornaleros = useJornalerosOpciones();
  const actividades = useActividades();
  const [f, setF] = useState({ jornaleroId: '', actividadId: '', estado: '', desde: '', hasta: '' });
  const [page, setPage] = useState(1);
  const [nueva, setNueva] = useState(false);
  const [anular, setAnular] = useState<Jornada | null>(null);
  const set = (k: keyof typeof f, v: string) => {
    setF({ ...f, [k]: v });
    setPage(1);
  };
  const lista = useQuery({
    queryKey: ['jornadas', f, page],
    queryFn: () => api.get<JornadasPaginado>('/jornadas', { ...f, page }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Jornadas laborales"
        subtitle="Actividades realizadas por los jornaleros. El importe se calcula con la tarifa vigente en la fecha."
        actions={can('jornadas', 'crear') && <Button icon={<Plus className="size-4" />} onClick={() => setNueva(true)}>Registrar jornada</Button>}
      />
      <Card>
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <FilterSelect value={f.jornaleroId} onChange={(e) => set('jornaleroId', e.target.value)} aria-label="Jornalero">
            <option value="">Todos los jornaleros</option>
            {jornaleros.data?.map((j) => <option key={j.id} value={j.id}>{nombreCompleto(j)}</option>)}
          </FilterSelect>
          <FilterSelect value={f.actividadId} onChange={(e) => set('actividadId', e.target.value)} aria-label="Actividad">
            <option value="">Todas las actividades</option>
            {actividades.data?.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
          </FilterSelect>
          <FilterSelect value={f.estado} onChange={(e) => set('estado', e.target.value)} aria-label="Estado">
            <option value="">Todos los estados</option>
            <option value="pendiente">Pendientes de pago</option>
            <option value="pagada">Pagadas</option>
            <option value="anulada">Anuladas</option>
          </FilterSelect>
          <FilterInput type="date" value={f.desde} onChange={(e) => set('desde', e.target.value)} aria-label="Desde" title="Desde" />
          <FilterInput type="date" value={f.hasta} onChange={(e) => set('hasta', e.target.value)} aria-label="Hasta" title="Hasta" />
        </div>
        {lista.data && (
          <p className="mb-3 text-sm text-muted">
            {lista.data.resumen.jornadas} jornada(s) válidas · total <strong className="text-ink">{fmtMoney(lista.data.resumen.importe)}</strong>
          </p>
        )}
        <ErrorMessage error={lista.error} />
        {lista.isLoading ? <Spinner /> : lista.data && (
          <>
            <JornadasTable rows={lista.data.data} onAnular={can('jornadas', 'editar') ? setAnular : undefined} />
            <Pagination page={page} pageSize={lista.data.pageSize} total={lista.data.total} onChange={setPage} />
          </>
        )}
      </Card>
      <JornadaForm open={nueva} onClose={() => setNueva(false)} />
      {anular && <AnularModal titulo="Anular jornada" url={`/jornadas/${anular.id}/anular`} onClose={() => setAnular(null)} aviso={`${anular.jornalero.nombre} · ${anular.actividad.nombre} · ${fmtMoney(anular.importe)}. La jornada queda anulada (no se borra).`} />}
    </>
  );
}
