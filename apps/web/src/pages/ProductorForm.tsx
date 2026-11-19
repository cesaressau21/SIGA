import { type Productor, productorSchema } from '@siga/shared';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, ErrorMessage, FilterSelect, Input, Modal, Textarea } from '../components/ui';
import { api } from '../lib/api';
import { toNum, useSave, useZodForm } from '../lib/form';
import { useCultivos } from '../lib/queries';

const vacio = {
  nombre: '',
  apellidos: '',
  curp: '',
  telefono: '',
  email: '',
  comunidad: '',
  direccion: '',
  notas: '',
};

export function ProductorForm({
  open,
  onClose,
  productor,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  productor?: Productor;
  onSaved?: (p: Productor) => void;
}) {
  const cultivos = useCultivos(true);
  const form = useZodForm(productorSchema, vacio);
  const [lista, setLista] = useState<{ cultivoId: string; superficieHa: string }[]>([]);

  useEffect(() => {
    if (!open) return;
    form.reset(
      productor
        ? {
            nombre: productor.nombre,
            apellidos: productor.apellidos ?? '',
            curp: productor.curp ?? '',
            telefono: productor.telefono ?? '',
            email: productor.email ?? '',
            comunidad: productor.comunidad ?? '',
            direccion: productor.direccion ?? '',
            notas: productor.notas ?? '',
          }
        : vacio,
    );
    setLista(productor?.cultivos.map((c) => ({ cultivoId: c.id, superficieHa: c.superficieHa?.toString() ?? '' })) ?? []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, productor]);

  const save = useSave(
    (data: unknown) => (productor ? api.patch<Productor>(`/productores/${productor.id}`, data) : api.post<Productor>('/productores', data)),
    [['productores']],
    (p) => {
      onSaved?.(p);
      onClose();
    },
  );

  const guardar = () => {
    const payload = {
      ...form.values,
      cultivos: lista.filter((c) => c.cultivoId).map((c) => ({ cultivoId: c.cultivoId, superficieHa: toNum(c.superficieHa) ?? null })),
    };
    const d = form.validate(payload);
    if (!d) return;
    save.mutate(payload, { onError: form.setServerErrors });
  };

  const disponibles = (actual: string) =>
    (cultivos.data ?? []).filter((c) => c.id === actual || !lista.some((l) => l.cultivoId === c.id));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={productor ? `Editar productor ${productor.codigo}` : 'Nuevo productor'}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={guardar} loading={save.isPending}>Guardar</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Nombre(s)" required value={form.values.nombre} onChange={(e) => form.set('nombre', e.target.value)} error={form.errors.nombre} autoFocus />
        <Input label="Apellidos" value={form.values.apellidos} onChange={(e) => form.set('apellidos', e.target.value)} error={form.errors.apellidos} />
        <Input label="Teléfono" type="tel" inputMode="tel" value={form.values.telefono} onChange={(e) => form.set('telefono', e.target.value)} error={form.errors.telefono} />
        <Input label="Correo electrónico" type="email" value={form.values.email} onChange={(e) => form.set('email', e.target.value)} error={form.errors.email} />
        <Input label="CURP" value={form.values.curp} maxLength={18} onChange={(e) => form.set('curp', e.target.value.toUpperCase())} error={form.errors.curp} hint="Opcional" />
        <Input label="Comunidad / ejido" value={form.values.comunidad} onChange={(e) => form.set('comunidad', e.target.value)} error={form.errors.comunidad} />
        <div className="sm:col-span-2">
          <Input label="Dirección" value={form.values.direccion} onChange={(e) => form.set('direccion', e.target.value)} error={form.errors.direccion} />
        </div>

        <div className="sm:col-span-2">
          <p className="mb-2 text-sm font-medium">Cultivos que produce</p>
          <div className="flex flex-col gap-2">
            {lista.map((c, i) => (
              <div key={i} className="flex gap-2">
                <FilterSelect
                  aria-label="Cultivo"
                  value={c.cultivoId}
                  onChange={(e) => setLista(lista.map((x, j) => (j === i ? { ...x, cultivoId: e.target.value } : x)))}
                >
                  <option value="">Seleccione…</option>
                  {disponibles(c.cultivoId).map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
                </FilterSelect>
                <input
                  aria-label="Superficie en hectáreas"
                  placeholder="Hectáreas"
                  inputMode="decimal"
                  value={c.superficieHa}
                  onChange={(e) => setLista(lista.map((x, j) => (j === i ? { ...x, superficieHa: e.target.value } : x)))}
                  className="h-10 w-32 rounded-lg border border-line px-3 text-[15px]"
                />
                <Button variant="ghost" className="px-2.5" onClick={() => setLista(lista.filter((_, j) => j !== i))} aria-label="Quitar cultivo">
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
            <div>
              <Button variant="ghost" icon={<Plus className="size-4" />} onClick={() => setLista([...lista, { cultivoId: '', superficieHa: '' }])} disabled={lista.length >= (cultivos.data?.length ?? 0)}>
                Agregar cultivo
              </Button>
            </div>
            {form.errors.cultivos && <p className="text-sm text-red-600">{form.errors.cultivos}</p>}
          </div>
        </div>

        <div className="sm:col-span-2">
          <Textarea label="Notas" value={form.values.notas} onChange={(e) => form.set('notas', e.target.value)} error={form.errors.notas} />
        </div>
        <div className="sm:col-span-2">
          <ErrorMessage error={save.error} />
        </div>
      </div>
    </Modal>
  );
}
