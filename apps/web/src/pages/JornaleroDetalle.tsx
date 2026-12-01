import type { Jornada, JornadasPaginado, JornaleroDetalle, Paginado, Pago } from '@siga/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Power } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router';
import { AnularModal, JornadaForm, JornadasTable } from '../components/jornadas';
import { Badge, Button, Card, ErrorMessage, PageHeader, Pagination, Spinner, StatCard, Volver } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtFecha, fmtMoney } from '../lib/format';
import { nombreCompleto } from '../lib/queries';
import { JornaleroForm } from './Jornaleros';
import { PagosTable } from './Pagos';

export function JornaleroDetallePage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const qc = useQueryClient();
  const [editar, setEditar] = useState(false);
  const [registrar, setRegistrar] = useState(false);
  const [anular, setAnular] = useState<Jornada | null>(null);
  const [page, setPage] = useState(1);

  const j = useQuery({ queryKey: ['jornaleros', id], queryFn: () => api.get<JornaleroDetalle>(`/jornaleros/${id}`) });
  const jornadas = useQuery({
    queryKey: ['jornadas', 'jornalero', id, page],
    queryFn: () => api.get<JornadasPaginado>('/jornadas', { jornaleroId: id, page, pageSize: 15 }),
  });
  const pagos = useQuery({
    queryKey: ['pagos', 'jornalero', id],
    queryFn: () => api.get<Paginado<Pago>>('/pagos', { jornaleroId: id, pageSize: 50 }),
    enabled: can('pagos'),
  });
  const estado = useMutation({
    mutationFn: (activo: boolean) => api.patch(`/jornaleros/${id}/estado`, { activo }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['jornaleros'] }),
  });

  if (j.isLoading) return <Spinner />;
  if (j.error || !j.data) return <ErrorMessage error={j.error} />;
  const d = j.data;

  return (
    <>
      <PageHeader
        back={<Volver to="/jornaleros" label="Jornaleros" />}
        title={nombreCompleto(d)}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{d.codigo}</span>
            {d.activo ? <Badge color="green">Activo</Badge> : <Badge>Inactivo</Badge>}
            {d.comunidad && <span>· {d.comunidad}</span>}
            {d.telefono && <span>· {d.telefono}</span>}
          </span>
        }
        actions={
          <>
            {can('jornaleros', 'editar') && (
              <>
                <Button variant="secondary" icon={<Power className="size-4" />} loading={estado.isPending}
                  onClick={() => (!d.activo || confirm('¿Desactivar este jornalero? No podrá registrar nuevas jornadas.')) && estado.mutate(!d.activo)}>
                  {d.activo ? 'Desactivar' : 'Activar'}
                </Button>
                <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setEditar(true)}>Editar</Button>
              </>
            )}
            {can('jornadas', 'crear') && d.activo && <Button icon={<Plus className="size-4" />} onClick={() => setRegistrar(true)}>Registrar jornada</Button>}
          </>
        }
      />
      <ErrorMessage error={estado.error} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Jornadas trabajadas" value={d.resumen.jornadas} hint={d.resumen.ultimaJornada ? `Última: ${fmtFecha(d.resumen.ultimaJornada)}` : undefined} />
        <StatCard label="Pendiente de pago" value={fmtMoney(d.resumen.importePendiente)} hint={`${d.resumen.pendientes} jornada(s)`} />
        <StatCard label="Pagado" value={fmtMoney(d.resumen.importePagado)} />
        <StatCard label="Registrado" value={<span className="text-lg">{fmtFecha(d.createdAt)}</span>} />
      </div>

      <Card title="Historial laboral" className="mb-6">
        <ErrorMessage error={jornadas.error} />
        {jornadas.isLoading ? <Spinner /> : jornadas.data && (
          <>
            <JornadasTable rows={jornadas.data.data} ocultarJornalero onAnular={can('jornadas', 'editar') ? setAnular : undefined} />
            <Pagination page={page} pageSize={15} total={jornadas.data.total} onChange={setPage} />
          </>
        )}
      </Card>

      {can('pagos') && (
        <Card title="Pagos">
          <ErrorMessage error={pagos.error} />
          {pagos.isLoading ? <Spinner /> : <PagosTable rows={pagos.data?.data ?? []} ocultarJornalero />}
        </Card>
      )}

      <JornaleroForm open={editar} onClose={() => setEditar(false)} jornalero={d} />
      <JornadaForm open={registrar} onClose={() => setRegistrar(false)} jornaleroId={d.id} />
      {anular && <AnularModal titulo="Anular jornada" url={`/jornadas/${anular.id}/anular`} onClose={() => setAnular(null)} aviso="La jornada no se borra: queda anulada con el motivo y deja de contar para pagos." />}
    </>
  );
}
