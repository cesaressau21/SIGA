import { type Bodega, bodegaSchema } from '@siga/shared';
import { Pencil, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Badge, Button, Card, DataTable, ErrorMessage, Input, Modal, PageHeader, Spinner, Textarea } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { toNum, useSave, useZodForm } from '../lib/form';
import { fmtCant } from '../lib/format';
import { useBodegas } from '../lib/queries';

function BodegaForm({ open, onClose, bodega }: { open: boolean; onClose: () => void; bodega?: Bodega }) {
  const form = useZodForm(bodegaSchema, { nombre: '', ubicacion: '', descripcion: '', capacidad: '' });
  const [activo, setActivo] = useState(true);
  useEffect(() => {
    if (!open) return;
    form.reset({
      nombre: bodega?.nombre ?? '',
      ubicacion: bodega?.ubicacion ?? '',
      descripcion: bodega?.descripcion ?? '',
      capacidad: bodega?.capacidad?.toString() ?? '',
    });
    setActivo(bodega?.activo ?? true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, bodega]);
  const save = useSave(
    (d: object) => (bodega ? api.patch(`/bodegas/${bodega.id}`, { ...d, activo }) : api.post('/bodegas', d)),
    [['bodegas'], ['dashboard']],
    onClose,
  );
  const guardar = () => {
    const payload = { ...form.values, capacidad: toNum(form.values.capacidad) ?? null };
    if (form.validate(payload)) save.mutate(payload, { onError: form.setServerErrors });
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={bodega ? 'Editar bodega' : 'Nueva bodega'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button loading={save.isPending} onClick={guardar}>Guardar</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Nombre" required value={form.values.nombre} onChange={(e) => form.set('nombre', e.target.value)} error={form.errors.nombre} autoFocus />
        <Input label="Ubicación" value={form.values.ubicacion} onChange={(e) => form.set('ubicacion', e.target.value)} error={form.errors.ubicacion} />
        <Input label="Capacidad aproximada" inputMode="decimal" hint="Opcional" value={form.values.capacidad} onChange={(e) => form.set('capacidad', e.target.value)} error={form.errors.capacidad} />
        <Textarea label="Descripción" value={form.values.descripcion} onChange={(e) => form.set('descripcion', e.target.value)} error={form.errors.descripcion} />
        {bodega && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-brand-700" checked={activo} onChange={(e) => setActivo(e.target.checked)} />
            Activa (sólo puede desactivarse sin existencias)
          </label>
        )}
        <ErrorMessage error={save.error} />
      </div>
    </Modal>
  );
}

export function BodegasPage() {
  const { can } = useAuth();
  const q = useBodegas();
  const [form, setForm] = useState<{ open: boolean; bodega?: Bodega }>({ open: false });
  return (
    <>
      <PageHeader
        title="Bodegas"
        subtitle="Almacenes de la asociación y sus existencias actuales."
        actions={can('bodegas', 'crear') && <Button icon={<Plus className="size-4" />} onClick={() => setForm({ open: true })}>Nueva bodega</Button>}
      />
      <Card>
        <ErrorMessage error={q.error} />
        {q.isLoading ? <Spinner /> : (
          <DataTable
            rows={q.data ?? []}
            rowKey={(b) => b.id}
            empty="No hay bodegas registradas"
            columns={[
              { header: 'Bodega', cell: (b) => <span className="font-medium">{b.nombre}</span> },
              { header: 'Ubicación', cell: (b) => b.ubicacion ?? '—', hideOnMobile: true },
              { header: 'Lotes', cell: (b) => <Link className="text-brand-700 hover:underline" to={`/lotes?bodegaId=${b.id}`}>{b.lotes}</Link> },
              { header: 'Existencias', cell: (b) => (b.existencias.length ? b.existencias.map((e) => fmtCant(e.cantidad, e.unidad)).join(' · ') : '—') },
              { header: 'Estado', cell: (b) => (b.activo ? <Badge color="green">Activa</Badge> : <Badge>Inactiva</Badge>) },
              ...(can('bodegas', 'editar')
                ? [{ header: '', className: 'text-right', cell: (b: Bodega) => <Button variant="ghost" className="px-2.5" aria-label={`Editar ${b.nombre}`} onClick={() => setForm({ open: true, bodega: b })}><Pencil className="size-4" /></Button> }]
                : []),
            ]}
          />
        )}
      </Card>
      <BodegaForm open={form.open} bodega={form.bodega} onClose={() => setForm({ open: false })} />
    </>
  );
}
