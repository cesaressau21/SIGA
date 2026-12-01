import {
  ajusteSchema,
  DEFECTOS_COMUNES,
  hoyISO,
  type Lote,
  mermaSchema,
  MOTIVO_MERMA_ETIQUETA,
  MOTIVOS_MERMA,
  RESULTADO_CALIDAD_ETIQUETA,
  RESULTADOS_CALIDAD,
  revisionSchema,
  salidaSchema,
  transferenciaSchema,
} from '@siga/shared';
import { useEffect, useMemo, useState } from 'react';
import type { z } from 'zod';
import { api } from '../lib/api';
import { toNum, useSave, useZodForm } from '../lib/form';
import { fmtCant, unidadEtiqueta } from '../lib/format';
import { useBodegas } from '../lib/queries';
import { Button, cx, ErrorMessage, Input, Modal, Select, Textarea } from './ui';

export type Operacion = 'salida' | 'transferencia' | 'merma' | 'calidad' | 'ajuste';

const TITULO: Record<Operacion, string> = {
  salida: 'Registrar salida',
  transferencia: 'Transferir a otra bodega',
  merma: 'Registrar merma',
  calidad: 'Inspección de calidad',
  ajuste: 'Ajuste de inventario',
};

/** Consultas que cambian después de cualquier operación sobre un lote. */
const INVALIDAR = [['lotes'], ['inventario'], ['mermas'], ['calidad'], ['dashboard'], ['bodegas'], ['cosechas']];

interface Props {
  lote: Lote;
  operacion: Operacion | null;
  onClose: () => void;
}

/** Selector de bodega que muestra sólo las bodegas donde el lote tiene existencia. */
function BodegaOrigen({ lote, value, onChange, error }: { lote: Lote; value: string; onChange: (v: string) => void; error?: string }) {
  return (
    <Select label="Bodega de origen" required value={value} onChange={(e) => onChange(e.target.value)} error={error}>
      {lote.bodegas.map((b) => (
        <option key={b.id} value={b.id}>
          {b.nombre} — {fmtCant(b.cantidad, lote.unidad)} disponibles
        </option>
      ))}
    </Select>
  );
}

function useOperacion<S extends z.ZodType>(schema: S, inicial: Record<string, unknown>, url: string, open: boolean, onClose: () => void) {
  const form = useZodForm(schema, inicial);
  const [clientId, setClientId] = useState(() => crypto.randomUUID());
  useEffect(() => {
    if (!open) return;
    form.reset(inicial);
    // Un identificador por intento: si se pulsa «Guardar» dos veces, sólo se registra una vez.
    setClientId(crypto.randomUUID());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const save = useSave((d: unknown) => api.post(url, d), INVALIDAR, onClose);
  const enviar = (payload: Record<string, unknown>) => {
    const data = { ...payload, clientId };
    if (form.validate(data)) save.mutate(data, { onError: form.setServerErrors });
  };
  return { form, save, enviar };
}

export function OperacionLoteModal({ lote, operacion, onClose }: Props) {
  if (!operacion) return null;
  const C = { salida: Salida, transferencia: Transferencia, merma: MermaForm, calidad: Calidad, ajuste: Ajuste }[operacion];
  return <C lote={lote} onClose={onClose} />;
}

function Shell({ titulo, onClose, onSave, pending, error, children }: {
  titulo: string; onClose: () => void; onSave: () => void; pending: boolean; error: unknown; children: React.ReactNode;
}) {
  return (
    <Modal
      open
      onClose={onClose}
      title={titulo}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={onSave} loading={pending}>Guardar</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {children}
        <ErrorMessage error={error} />
      </div>
    </Modal>
  );
}

type FormProps = { lote: Lote; onClose: () => void };
const primeraBodega = (l: Lote) => l.bodegas[0]?.id ?? '';
const disponibleEn = (l: Lote, bodegaId: string) => l.bodegas.find((b) => b.id === bodegaId)?.cantidad ?? 0;

function Salida({ lote, onClose }: FormProps) {
  const { form, save, enviar } = useOperacion(
    salidaSchema,
    { loteId: lote.id, bodegaId: primeraBodega(lote), cantidad: '', destino: '', motivo: '' },
    '/inventario/salidas', true, onClose,
  );
  const v = form.values as Record<string, string>;
  return (
    <Shell titulo={`${TITULO.salida} · ${lote.codigo}`} onClose={onClose} pending={save.isPending} error={save.error}
      onSave={() => enviar({ ...v, cantidad: toNum(v.cantidad ?? "") })}>
      <BodegaOrigen lote={lote} value={v.bodegaId!} onChange={(x) => form.set('bodegaId', x)} error={form.errors.bodegaId} />
      <CantidadConTodo lote={lote} value={v.cantidad!} max={disponibleEn(lote, v.bodegaId!)} onChange={(x) => form.set('cantidad', x)} error={form.errors.cantidad} />
      <Input label="Destino" required placeholder="Cliente, mercado, empacadora…" value={v.destino} onChange={(e) => form.set('destino', e.target.value)} error={form.errors.destino} />
      <Textarea label="Observaciones" value={v.motivo} onChange={(e) => form.set('motivo', e.target.value)} error={form.errors.motivo} />
    </Shell>
  );
}

function Transferencia({ lote, onClose }: FormProps) {
  const bodegas = useBodegas(true);
  const { form, save, enviar } = useOperacion(
    transferenciaSchema,
    { loteId: lote.id, bodegaOrigenId: primeraBodega(lote), bodegaDestinoId: '', cantidad: '', motivo: '' },
    '/inventario/transferencias', true, onClose,
  );
  const v = form.values as Record<string, string>;
  return (
    <Shell titulo={`${TITULO.transferencia} · ${lote.codigo}`} onClose={onClose} pending={save.isPending} error={save.error}
      onSave={() => enviar({ ...v, cantidad: toNum(v.cantidad ?? "") })}>
      <BodegaOrigen lote={lote} value={v.bodegaOrigenId!} onChange={(x) => form.set('bodegaOrigenId', x)} error={form.errors.bodegaOrigenId} />
      <Select label="Bodega de destino" required value={v.bodegaDestinoId} onChange={(e) => form.set('bodegaDestinoId', e.target.value)} error={form.errors.bodegaDestinoId}>
        <option value="">Seleccione…</option>
        {bodegas.data?.filter((b) => b.id !== v.bodegaOrigenId).map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
      </Select>
      <CantidadConTodo lote={lote} value={v.cantidad!} max={disponibleEn(lote, v.bodegaOrigenId!)} onChange={(x) => form.set('cantidad', x)} error={form.errors.cantidad} />
      <Textarea label="Motivo" value={v.motivo} onChange={(e) => form.set('motivo', e.target.value)} error={form.errors.motivo} />
    </Shell>
  );
}

function MermaForm({ lote, onClose }: FormProps) {
  const { form, save, enviar } = useOperacion(
    mermaSchema,
    { loteId: lote.id, bodegaId: primeraBodega(lote), cantidad: '', motivo: '', fecha: hoyISO(), observaciones: '' },
    '/mermas', true, onClose,
  );
  const v = form.values as Record<string, string>;
  return (
    <Shell titulo={`${TITULO.merma} · ${lote.codigo}`} onClose={onClose} pending={save.isPending} error={save.error}
      onSave={() => enviar({ ...v, cantidad: toNum(v.cantidad ?? "") })}>
      <BodegaOrigen lote={lote} value={v.bodegaId!} onChange={(x) => form.set('bodegaId', x)} error={form.errors.bodegaId} />
      <CantidadConTodo label="Cantidad perdida" lote={lote} value={v.cantidad!} max={disponibleEn(lote, v.bodegaId!)} onChange={(x) => form.set('cantidad', x)} error={form.errors.cantidad} />
      <Select label="Motivo" required value={v.motivo} onChange={(e) => form.set('motivo', e.target.value)} error={form.errors.motivo}>
        <option value="">Seleccione…</option>
        {MOTIVOS_MERMA.map((m) => <option key={m} value={m}>{MOTIVO_MERMA_ETIQUETA[m]}</option>)}
      </Select>
      <Input label="Fecha" type="date" required max={hoyISO()} value={v.fecha} onChange={(e) => form.set('fecha', e.target.value)} error={form.errors.fecha} />
      <Textarea label="Observaciones" value={v.observaciones} onChange={(e) => form.set('observaciones', e.target.value)} error={form.errors.observaciones} />
      <p className="text-xs text-muted">La cantidad se descontará del inventario de la bodega seleccionada.</p>
    </Shell>
  );
}

function Calidad({ lote, onClose }: FormProps) {
  const { form, save, enviar } = useOperacion(
    revisionSchema,
    { loteId: lote.id, resultado: '', defectos: [], observaciones: '' },
    '/calidad', true, onClose,
  );
  const v = form.values as { resultado: string; defectos: string[]; observaciones: string };
  const [otro, setOtro] = useState('');
  const toggle = (d: string) =>
    form.set('defectos', v.defectos.includes(d) ? v.defectos.filter((x) => x !== d) : [...v.defectos, d]);
  const extras = useMemo(() => v.defectos.filter((d) => !(DEFECTOS_COMUNES as readonly string[]).includes(d)), [v.defectos]);
  return (
    <Shell titulo={`${TITULO.calidad} · ${lote.codigo}`} onClose={onClose} pending={save.isPending} error={save.error}
      onSave={() => enviar({ ...v, loteId: lote.id })}>
      <div>
        <p className="mb-2 text-sm font-medium">Resultado <span className="text-red-600">*</span></p>
        <div className="grid gap-2 sm:grid-cols-3">
          {RESULTADOS_CALIDAD.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => form.set('resultado', r)}
              className={cx(
                'min-h-12 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors',
                v.resultado === r
                  ? r === 'rechazado' ? 'border-red-500 bg-red-50 text-red-700' : 'border-brand-600 bg-brand-50 text-brand-700'
                  : 'border-line bg-white hover:bg-canvas',
              )}
            >
              {RESULTADO_CALIDAD_ETIQUETA[r]}
            </button>
          ))}
        </div>
        {form.errors.resultado && <p className="mt-1 text-sm text-red-600">{form.errors.resultado}</p>}
        {v.resultado === 'rechazado' && <p className="mt-2 text-xs text-red-700">El lote quedará retenido y no podrá salir hasta que se libere.</p>}
      </div>
      <div>
        <p className="mb-2 text-sm font-medium">Defectos identificados</p>
        <div className="flex flex-wrap gap-2">
          {[...DEFECTOS_COMUNES, ...extras].map((d) => (
            <button key={d} type="button" onClick={() => toggle(d)}
              className={cx('rounded-full border px-3 py-1.5 text-sm', v.defectos.includes(d) ? 'border-amber-500 bg-amber-50 text-amber-800' : 'border-line bg-white hover:bg-canvas')}>
              {d}
            </button>
          ))}
        </div>
        <div className="mt-2 flex gap-2">
          <input value={otro} onChange={(e) => setOtro(e.target.value)} placeholder="Otro defecto"
            className="h-10 flex-1 rounded-lg border border-line px-3 text-[15px]" aria-label="Otro defecto" />
          <Button variant="secondary" disabled={!otro.trim()} onClick={() => { toggle(otro.trim()); setOtro(''); }}>Agregar</Button>
        </div>
      </div>
      <Textarea label="Observaciones" value={v.observaciones} onChange={(e) => form.set('observaciones', e.target.value)} error={form.errors.observaciones} />
    </Shell>
  );
}

function Ajuste({ lote, onClose }: FormProps) {
  const bodegas = useBodegas(true);
  const { form, save, enviar } = useOperacion(
    ajusteSchema,
    { loteId: lote.id, bodegaId: primeraBodega(lote), sentido: 'disminucion', cantidad: '', motivo: '' },
    '/inventario/ajustes', true, onClose,
  );
  const v = form.values as Record<string, string>;
  return (
    <Shell titulo={`${TITULO.ajuste} · ${lote.codigo}`} onClose={onClose} pending={save.isPending} error={save.error}
      onSave={() => enviar({ ...v, cantidad: toNum(v.cantidad ?? "") })}>
      <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
        Use ajustes sólo para corregir diferencias de conteo. Para pérdidas registre una merma; para envíos, una salida.
      </p>
      <Select label="Tipo de ajuste" value={v.sentido} onChange={(e) => form.set('sentido', e.target.value)}>
        <option value="disminucion">Disminuir existencia</option>
        <option value="aumento">Aumentar existencia</option>
      </Select>
      <Select label="Bodega" required value={v.bodegaId} onChange={(e) => form.set('bodegaId', e.target.value)} error={form.errors.bodegaId}>
        {(v.sentido === 'aumento' ? bodegas.data ?? [] : lote.bodegas).map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
      </Select>
      <Input label={`Cantidad (${unidadEtiqueta(lote.unidad)})`} required inputMode="decimal" value={v.cantidad} onChange={(e) => form.set('cantidad', e.target.value)} error={form.errors.cantidad} />
      <Textarea label="Motivo" required value={v.motivo} onChange={(e) => form.set('motivo', e.target.value)} error={form.errors.motivo} />
    </Shell>
  );
}

function CantidadConTodo({ lote, value, max, onChange, error, label = 'Cantidad' }: {
  lote: Lote; value: string; max: number; onChange: (v: string) => void; error?: string; label?: string;
}) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-end gap-2">
      <Input label={`${label} (${unidadEtiqueta(lote.unidad)})`} required inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} error={error}
        hint={`Disponible en esta bodega: ${fmtCant(max, lote.unidad)}`} />
      <Button variant="secondary" className="mb-6" onClick={() => onChange(String(max))} disabled={!max}>Todo</Button>
    </div>
  );
}
