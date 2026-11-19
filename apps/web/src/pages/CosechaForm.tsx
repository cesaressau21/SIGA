import { cosechaSchema, type CosechaDetalle, hoyISO, UNIDAD_ETIQUETA, UNIDADES, type Unidad } from '@siga/shared';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Button, ErrorMessage, FilterInput, FilterSelect, Input, Modal, Select, Textarea } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { toNum, useSave, useZodForm } from '../lib/form';
import { fmtNum } from '../lib/format';
import { nombreCompleto, useBodegas, useCultivos, useProductoresOpciones } from '../lib/queries';

interface LoteFila {
  bodegaId: string;
  cantidad: string;
  ubicacion: string;
}

const inicial = () => ({
  productorId: '',
  cultivoId: '',
  fecha: hoyISO(),
  cantidad: '',
  unidad: 'kg' as Unidad,
  observaciones: '',
});

export function CosechaForm({
  open,
  onClose,
  productorId,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  productorId?: string;
  onSaved?: (c: CosechaDetalle) => void;
}) {
  const { can } = useAuth();
  const puedeLotes = can('lotes', 'crear');
  const productores = useProductoresOpciones();
  const cultivos = useCultivos(true);
  const bodegas = useBodegas(true);
  const form = useZodForm(cosechaSchema, inicial());
  const [lotes, setLotes] = useState<LoteFila[]>([]);
  const [clientId, setClientId] = useState(() => crypto.randomUUID());

  useEffect(() => {
    if (!open) return;
    form.reset({ ...inicial(), productorId: productorId ?? '' });
    setLotes([]);
    // Un identificador por intento de registro: evita duplicados si se pulsa «Guardar» dos veces.
    setClientId(crypto.randomUUID());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, productorId]);

  const cantidad = toNum(form.values.cantidad);
  const asignado = lotes.reduce((s, l) => s + (toNum(l.cantidad) ?? 0), 0);
  const productor = productores.data?.find((p) => p.id === form.values.productorId);
  // Primero los cultivos que el productor ya tiene registrados.
  const cultivosOrdenados = useMemo(() => {
    const suyos = new Set(productor?.cultivos.map((c) => c.id));
    return [...(cultivos.data ?? [])].sort((a, b) => Number(suyos.has(b.id)) - Number(suyos.has(a.id)));
  }, [cultivos.data, productor]);

  const save = useSave(
    (data: unknown) => api.post<CosechaDetalle>('/cosechas', data),
    [['cosechas'], ['lotes'], ['productores'], ['dashboard'], ['bodegas']],
    (c) => {
      onSaved?.(c);
      onClose();
    },
  );

  const guardar = () => {
    const payload = {
      ...form.values,
      clientId,
      cantidad,
      lotes: lotes.length
        ? lotes.map((l) => ({ bodegaId: l.bodegaId, cantidad: toNum(l.cantidad), ubicacion: l.ubicacion }))
        : undefined,
    };
    if (!form.validate(payload)) return;
    save.mutate(payload, { onError: form.setServerErrors });
  };

  const errLote = Object.entries(form.errors).find(([k]) => k.startsWith('lotes'))?.[1];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Registrar cosecha"
      wide
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={guardar} loading={save.isPending}>Guardar cosecha</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Productor" required value={form.values.productorId} onChange={(e) => form.set('productorId', e.target.value)} error={form.errors.productorId}>
          <option value="">Seleccione un productor…</option>
          {productores.data?.map((p) => <option key={p.id} value={p.id}>{nombreCompleto(p)} ({p.codigo})</option>)}
        </Select>
        <Select
          label="Cultivo"
          required
          value={form.values.cultivoId}
          onChange={(e) => {
            form.set('cultivoId', e.target.value);
            const c = cultivos.data?.find((x) => x.id === e.target.value);
            if (c) form.set('unidad', c.unidadPredeterminada);
          }}
          error={form.errors.cultivoId}
        >
          <option value="">Seleccione un cultivo…</option>
          {cultivosOrdenados.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </Select>
        <Input label="Fecha de cosecha" type="date" required max={hoyISO()} value={form.values.fecha} onChange={(e) => form.set('fecha', e.target.value)} error={form.errors.fecha} />
        <div className="grid grid-cols-[1fr_9rem] gap-2">
          <Input label="Cantidad recolectada" required inputMode="decimal" value={form.values.cantidad} onChange={(e) => form.set('cantidad', e.target.value)} error={form.errors.cantidad} />
          <Select label="Unidad" value={form.values.unidad} onChange={(e) => form.set('unidad', e.target.value as Unidad)} error={form.errors.unidad}>
            {UNIDADES.map((u) => <option key={u} value={u}>{UNIDAD_ETIQUETA[u]}</option>)}
          </Select>
        </div>
        <div className="sm:col-span-2">
          <Textarea label="Observaciones" value={form.values.observaciones} onChange={(e) => form.set('observaciones', e.target.value)} error={form.errors.observaciones} />
        </div>

        {puedeLotes && (
          <div className="rounded-xl border border-line bg-canvas/60 p-4 sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold">Generar lotes (opcional)</p>
                <p className="text-xs text-muted">Cada lote recibe su propio código QR y entra al inventario de la bodega elegida.</p>
              </div>
              <div className="flex gap-2">
                {!lotes.length && cantidad && bodegas.data?.[0] ? (
                  <Button variant="secondary" onClick={() => setLotes([{ bodegaId: bodegas.data[0]!.id, cantidad: String(cantidad), ubicacion: '' }])}>
                    Un lote con todo
                  </Button>
                ) : null}
                <Button variant="ghost" icon={<Plus className="size-4" />} onClick={() => setLotes([...lotes, { bodegaId: bodegas.data?.[0]?.id ?? '', cantidad: '', ubicacion: '' }])}>
                  Agregar lote
                </Button>
              </div>
            </div>
            {lotes.length > 0 && (
              <div className="mt-3 flex flex-col gap-2">
                {lotes.map((l, i) => (
                  <div key={i} className="grid grid-cols-[1fr_7rem_auto] gap-2 sm:grid-cols-[1fr_8rem_1fr_auto]">
                    <FilterSelect aria-label="Bodega" value={l.bodegaId} onChange={(e) => setLotes(lotes.map((x, j) => (j === i ? { ...x, bodegaId: e.target.value } : x)))}>
                      {bodegas.data?.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
                    </FilterSelect>
                    <FilterInput aria-label="Cantidad del lote" placeholder="Cantidad" inputMode="decimal" value={l.cantidad} onChange={(e) => setLotes(lotes.map((x, j) => (j === i ? { ...x, cantidad: e.target.value } : x)))} />
                    <FilterInput aria-label="Ubicación" placeholder="Ubicación (pasillo, rack…)" className="hidden sm:block" value={l.ubicacion} onChange={(e) => setLotes(lotes.map((x, j) => (j === i ? { ...x, ubicacion: e.target.value } : x)))} />
                    <Button variant="ghost" className="px-2.5" onClick={() => setLotes(lotes.filter((_, j) => j !== i))} aria-label="Quitar lote">
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                ))}
                <p className={`text-xs ${cantidad !== undefined && asignado > cantidad ? 'font-semibold text-red-600' : 'text-muted'}`}>
                  Asignado a lotes: {fmtNum(asignado)} de {fmtNum(cantidad ?? 0)} {form.values.unidad}
                </p>
                {errLote && <p className="text-sm text-red-600">{errLote}</p>}
              </div>
            )}
            {!bodegas.data?.length && <p className="mt-2 text-sm text-amber-700">No hay bodegas activas. Registre una bodega para generar lotes.</p>}
          </div>
        )}
        <div className="sm:col-span-2">
          <ErrorMessage error={save.error} />
        </div>
      </div>
    </Modal>
  );
}
