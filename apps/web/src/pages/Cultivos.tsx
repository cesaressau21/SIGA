import { type Cultivo, cultivoSchema, UNIDAD_ETIQUETA, UNIDADES, type Unidad } from '@siga/shared';
import { Pencil, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, DataTable, ErrorMessage, Input, Modal, PageHeader, Select, Spinner, Textarea } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useSave, useZodForm } from '../lib/form';
import { useCultivos } from '../lib/queries';

function CultivoForm({ open, onClose, cultivo }: { open: boolean; onClose: () => void; cultivo?: Cultivo }) {
  const form = useZodForm(cultivoSchema, { nombre: '', unidadPredeterminada: 'kg' as Unidad, descripcion: '' });
  const [activo, setActivo] = useState(true);
  useEffect(() => {
    if (!open) return;
    form.reset({ nombre: cultivo?.nombre ?? '', unidadPredeterminada: cultivo?.unidadPredeterminada ?? 'kg', descripcion: cultivo?.descripcion ?? '' });
    setActivo(cultivo?.activo ?? true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, cultivo]);
  const save = useSave(
    (d: object) => (cultivo ? api.patch(`/cultivos/${cultivo.id}`, { ...d, activo }) : api.post('/cultivos', d)),
    [['cultivos']],
    onClose,
  );
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={cultivo ? 'Editar cultivo' : 'Nuevo cultivo'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button loading={save.isPending} onClick={() => form.validate() && save.mutate(form.values, { onError: form.setServerErrors })}>Guardar</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Nombre" required value={form.values.nombre} onChange={(e) => form.set('nombre', e.target.value)} error={form.errors.nombre} autoFocus />
        <Select label="Unidad de medida predeterminada" value={form.values.unidadPredeterminada} onChange={(e) => form.set('unidadPredeterminada', e.target.value as Unidad)}>
          {UNIDADES.map((u) => <option key={u} value={u}>{UNIDAD_ETIQUETA[u]}</option>)}
        </Select>
        <Textarea label="Descripción" value={form.values.descripcion} onChange={(e) => form.set('descripcion', e.target.value)} error={form.errors.descripcion} />
        {cultivo && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-brand-700" checked={activo} onChange={(e) => setActivo(e.target.checked)} />
            Activo (disponible para nuevas cosechas)
          </label>
        )}
        <ErrorMessage error={save.error} />
      </div>
    </Modal>
  );
}

export function CultivosPage() {
  const { can } = useAuth();
  const q = useCultivos();
  const [form, setForm] = useState<{ open: boolean; cultivo?: Cultivo }>({ open: false });
  return (
    <>
      <PageHeader
        title="Cultivos"
        subtitle="Catálogo de cultivos. Los cultivos no se eliminan: se desactivan para conservar el historial."
        actions={can('cultivos', 'crear') && <Button icon={<Plus className="size-4" />} onClick={() => setForm({ open: true })}>Nuevo cultivo</Button>}
      />
      <Card>
        <ErrorMessage error={q.error} />
        {q.isLoading ? <Spinner /> : (
          <DataTable
            rows={q.data ?? []}
            rowKey={(c) => c.id}
            columns={[
              { header: 'Cultivo', cell: (c) => <span className="font-medium">{c.nombre}</span> },
              { header: 'Unidad', cell: (c) => UNIDAD_ETIQUETA[c.unidadPredeterminada] },
              { header: 'Descripción', cell: (c) => c.descripcion ?? '—', hideOnMobile: true },
              { header: 'Estado', cell: (c) => (c.activo ? <Badge color="green">Activo</Badge> : <Badge>Inactivo</Badge>) },
              ...(can('cultivos', 'editar')
                ? [{ header: '', className: 'text-right', cell: (c: Cultivo) => <Button variant="ghost" className="px-2.5" aria-label={`Editar ${c.nombre}`} onClick={() => setForm({ open: true, cultivo: c })}><Pencil className="size-4" /></Button> }]
                : []),
            ]}
          />
        )}
      </Card>
      <CultivoForm open={form.open} cultivo={form.cultivo} onClose={() => setForm({ open: false })} />
    </>
  );
}
