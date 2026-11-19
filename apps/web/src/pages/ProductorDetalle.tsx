import type { Cosecha, Paginado, ProductorDetalle } from '@siga/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Power } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router';
import { CosechasTable } from '../components/tablas';
import { Badge, Button, Card, EmptyState, ErrorMessage, PageHeader, Pagination, Spinner, Volver } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtCant, fmtFecha } from '../lib/format';
import { nombreCompleto } from '../lib/queries';
import { ProductorForm } from './ProductorForm';

function Dato({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-0.5 text-[15px]">{value || '—'}</dd>
    </div>
  );
}

export function ProductorDetallePage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const qc = useQueryClient();
  const [editar, setEditar] = useState(false);
  const [page, setPage] = useState(1);

  const p = useQuery({ queryKey: ['productores', id], queryFn: () => api.get<ProductorDetalle>(`/productores/${id}`) });
  const cosechas = useQuery({
    queryKey: ['cosechas', 'productor', id, page],
    queryFn: () => api.get<Paginado<Cosecha>>(`/productores/${id}/cosechas`, { page, pageSize: 10 }),
    enabled: can('cosechas'),
  });
  const estado = useMutation({
    mutationFn: (activo: boolean) => api.patch(`/productores/${id}/estado`, { activo }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['productores'] }),
  });

  if (p.isLoading) return <Spinner />;
  if (p.error || !p.data) return <ErrorMessage error={p.error} />;
  const d = p.data;

  return (
    <>
      <PageHeader
        back={<Volver to="/productores" label="Productores" />}
        title={nombreCompleto(d)}
        subtitle={
          <span className="flex items-center gap-2">
            <span className="font-mono">{d.codigo}</span>
            {d.activo ? <Badge color="green">Activo</Badge> : <Badge>Inactivo</Badge>}
          </span>
        }
        actions={
          can('productores', 'editar') && (
            <>
              <Button
                variant="secondary"
                icon={<Power className="size-4" />}
                loading={estado.isPending}
                onClick={() => {
                  if (!d.activo || confirm('¿Desactivar este productor? No podrá registrar nuevas cosechas.')) estado.mutate(!d.activo);
                }}
              >
                {d.activo ? 'Desactivar' : 'Activar'}
              </Button>
              <Button icon={<Pencil className="size-4" />} onClick={() => setEditar(true)}>Editar</Button>
            </>
          )
        }
      />
      <ErrorMessage error={estado.error} />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Datos del productor" className="lg:col-span-2">
          <dl className="grid gap-4 sm:grid-cols-2">
            <Dato label="Teléfono" value={d.telefono} />
            <Dato label="Correo" value={d.email} />
            <Dato label="Comunidad" value={d.comunidad} />
            <Dato label="CURP" value={d.curp} />
            <Dato label="Dirección" value={d.direccion} />
            <Dato label="Registrado" value={fmtFecha(d.createdAt)} />
            <div className="sm:col-span-2">
              <Dato
                label="Cultivos"
                value={
                  d.cultivos.length ? (
                    <span className="flex flex-wrap gap-1.5">
                      {d.cultivos.map((c) => (
                        <Badge key={c.id} color="leaf">{c.nombre}{c.superficieHa != null ? ` · ${c.superficieHa} ha` : ''}</Badge>
                      ))}
                    </span>
                  ) : null
                }
              />
            </div>
            {d.notas && <div className="sm:col-span-2"><Dato label="Notas" value={d.notas} /></div>}
          </dl>
        </Card>

        <Card title="Producción acumulada">
          <p className="text-sm text-muted">
            {d.totalCosechas} cosecha(s){d.ultimaCosecha && ` · última el ${fmtFecha(d.ultimaCosecha)}`}
          </p>
          {d.produccion.length ? (
            <ul className="mt-3 divide-y divide-line">
              {d.produccion.map((x) => (
                <li key={`${x.cultivo}-${x.unidad}`} className="flex justify-between py-2.5 text-sm">
                  <span className="font-medium">{x.cultivo}</span>
                  <span className="tabular-nums">{fmtCant(x.cantidad, x.unidad)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="Sin cosechas registradas" />
          )}
        </Card>
      </div>

      {can('cosechas') && (
        <Card title="Historial de cosechas" className="mt-6">
          <ErrorMessage error={cosechas.error} />
          {cosechas.isLoading ? <Spinner /> : cosechas.data && (
            <>
              <CosechasTable rows={cosechas.data.data} ocultarProductor />
              <Pagination page={page} pageSize={10} total={cosechas.data.total} onChange={setPage} />
            </>
          )}
        </Card>
      )}
      <ProductorForm open={editar} onClose={() => setEditar(false)} productor={d} />
    </>
  );
}
