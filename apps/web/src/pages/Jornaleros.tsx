import { type Jornalero, jornaleroSchema, type Paginado } from '@siga/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Badge, Button, Card, DataTable, ErrorMessage, FilterInput, FilterSelect, Input, Modal, PageHeader, Pagination, Spinner, Textarea } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useSave, useZodForm } from '../lib/form';
import { useDebounced } from '../lib/hooks';
import { nombreCompleto } from '../lib/queries';

const vacio = { nombre: '', apellidos: '', curp: '', telefono: '', comunidad: '', direccion: '', notas: '' };

export function JornaleroForm({ open, onClose, jornalero, onSaved }: {
  open: boolean; onClose: () => void; jornalero?: Jornalero; onSaved?: (j: Jornalero) => void;
}) {
  const form = useZodForm(jornaleroSchema, vacio);
  useEffect(() => {
    if (!open) return;
    form.reset(jornalero
      ? {
          nombre: jornalero.nombre,
          apellidos: jornalero.apellidos ?? '',
          curp: jornalero.curp ?? '',
          telefono: jornalero.telefono ?? '',
          comunidad: jornalero.comunidad ?? '',
          direccion: jornalero.direccion ?? '',
          notas: jornalero.notas ?? '',
        }
      : vacio);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, jornalero]);
  const save = useSave(
    (d: unknown) => (jornalero ? api.patch<Jornalero>(`/jornaleros/${jornalero.id}`, d) : api.post<Jornalero>('/jornaleros', d)),
    [['jornaleros']],
    (j) => {
      onSaved?.(j);
      onClose();
    },
  );
  const v = form.values;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={jornalero ? `Editar jornalero ${jornalero.codigo}` : 'Nuevo jornalero'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button loading={save.isPending} onClick={() => form.validate() && save.mutate(v, { onError: form.setServerErrors })}>Guardar</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Nombre(s)" required value={v.nombre} onChange={(e) => form.set('nombre', e.target.value)} error={form.errors.nombre} autoFocus />
        <Input label="Apellidos" value={v.apellidos} onChange={(e) => form.set('apellidos', e.target.value)} error={form.errors.apellidos} />
        <Input label="Teléfono" type="tel" inputMode="tel" value={v.telefono} onChange={(e) => form.set('telefono', e.target.value)} error={form.errors.telefono} />
        <Input label="CURP" maxLength={18} hint="Opcional" value={v.curp} onChange={(e) => form.set('curp', e.target.value.toUpperCase())} error={form.errors.curp} />
        <Input label="Comunidad" value={v.comunidad} onChange={(e) => form.set('comunidad', e.target.value)} error={form.errors.comunidad} />
        <Input label="Dirección" value={v.direccion} onChange={(e) => form.set('direccion', e.target.value)} error={form.errors.direccion} />
        <div className="sm:col-span-2">
          <Textarea label="Notas" value={v.notas} onChange={(e) => form.set('notas', e.target.value)} error={form.errors.notas} />
        </div>
        <div className="sm:col-span-2"><ErrorMessage error={save.error} /></div>
      </div>
    </Modal>
  );
}

export function JornalerosPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [activo, setActivo] = useState('true');
  const [page, setPage] = useState(1);
  const [nuevo, setNuevo] = useState(false);
  const qDeb = useDebounced(q);
  const lista = useQuery({
    queryKey: ['jornaleros', { qDeb, activo, page }],
    queryFn: () => api.get<Paginado<Jornalero>>('/jornaleros', { q: qDeb, activo, page }),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader
        title="Jornaleros"
        subtitle="Trabajadores agrícolas de la asociación."
        actions={can('jornaleros', 'crear') && <Button icon={<Plus className="size-4" />} onClick={() => setNuevo(true)}>Nuevo jornalero</Button>}
      />
      <Card>
        <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <FilterInput className="pl-9" placeholder="Buscar por nombre, código o comunidad" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Buscar" />
          </div>
          <FilterSelect value={activo} onChange={(e) => { setActivo(e.target.value); setPage(1); }} aria-label="Estado">
            <option value="true">Activos</option>
            <option value="false">Inactivos</option>
            <option value="">Todos</option>
          </FilterSelect>
        </div>
        <ErrorMessage error={lista.error} />
        {lista.isLoading ? <Spinner /> : lista.data && (
          <>
            <DataTable
              rows={lista.data.data}
              rowKey={(j) => j.id}
              onRowClick={(j) => navigate(`/jornaleros/${j.id}`)}
              empty="No se encontraron jornaleros"
              columns={[
                { header: 'Código', cell: (j) => <span className="whitespace-nowrap font-mono text-xs text-muted">{j.codigo}</span> },
                { header: 'Nombre', cell: (j) => <span className="font-medium">{nombreCompleto(j)}</span> },
                { header: 'Comunidad', hideOnMobile: true, cell: (j) => j.comunidad ?? '—' },
                { header: 'Teléfono', hideOnMobile: true, cell: (j) => j.telefono ?? '—' },
                { header: 'Estado', cell: (j) => (j.activo ? <Badge color="green">Activo</Badge> : <Badge>Inactivo</Badge>) },
              ]}
            />
            <Pagination page={page} pageSize={lista.data.pageSize} total={lista.data.total} onChange={setPage} />
          </>
        )}
      </Card>
      <JornaleroForm open={nuevo} onClose={() => setNuevo(false)} onSaved={(j) => navigate(`/jornaleros/${j.id}`)} />
    </>
  );
}
