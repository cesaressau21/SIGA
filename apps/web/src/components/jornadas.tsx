import {
  hoyISO,
  type Jornada,
  jornadaSchema,
  type Tarifa,
} from '@siga/shared';
import { useQuery } from '@tanstack/react-query';
import { Ban } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { toNum, useSave, useZodForm } from '../lib/form';
import { fmtFecha, fmtMoney, fmtNum } from '../lib/format';
import { nombreCompleto, useActividades, useCultivos, useJornalerosOpciones } from '../lib/queries';
import { Badge, Button, DataTable, ErrorMessage, Input, Modal, Select, Textarea } from './ui';

const INVALIDAR = [['jornadas'], ['jornaleros'], ['pagos'], ['dashboard']];

const ESTADO = {
  pendiente: <Badge color="amber">Pendiente</Badge>,
  pagada: <Badge color="green">Pagada</Badge>,
  anulada: <Badge>Anulada</Badge>,
} as const;

export function JornadasTable({ rows, ocultarJornalero, onAnular }: { rows: Jornada[]; ocultarJornalero?: boolean; onAnular?: (j: Jornada) => void }) {
  return (
    <DataTable
      rows={rows}
      rowKey={(j) => j.id}
      empty="No hay jornadas registradas"
      columns={[
        { header: 'Fecha', cell: (j) => <span className="whitespace-nowrap">{fmtFecha(j.fecha)}</span> },
        ...(ocultarJornalero ? [] : [{ header: 'Jornalero', cell: (j: Jornada) => <span className="font-medium">{j.jornalero.nombre}</span> }]),
        {
          header: 'Actividad',
          cell: (j) => (
            <span>
              {j.actividad.nombre}
              {j.cultivo && <span className="text-muted"> · {j.cultivo.nombre}</span>}
              {j.posibleDuplicado && <span className="ml-2"><Badge color="amber">¿Duplicada?</Badge></span>}
            </span>
          ),
        },
        {
          header: 'Trabajo',
          hideOnMobile: true,
          cell: (j) =>
            j.actividad.tipoPago === 'destajo'
              ? `${fmtNum(j.cantidadTrabajo)} ${j.actividad.unidadTrabajo ?? ''} × ${fmtMoney(j.tarifaAplicada)}`
              : [j.horaInicio && j.horaFin ? `${j.horaInicio}–${j.horaFin}` : 'Jornada', fmtMoney(j.tarifaAplicada)].join(' · '),
        },
        { header: 'Importe', className: 'text-right', cell: (j) => <span className={`tabular-nums font-semibold ${j.estado === 'anulada' ? 'text-muted line-through' : ''}`}>{fmtMoney(j.importe)}</span> },
        {
          header: 'Estado',
          cell: (j) => (
            <span title={j.motivoAnulacion ?? j.pago?.folio ?? undefined}>
              {ESTADO[j.estado]}
              {j.pago && <span className="ml-1 hidden font-mono text-xs text-muted lg:inline">{j.pago.folio}</span>}
            </span>
          ),
        },
        { header: 'Registró', hideOnMobile: true, cell: (j) => j.registradoPor },
        ...(onAnular
          ? [{
              header: '',
              className: 'text-right',
              cell: (j: Jornada) =>
                j.estado === 'pendiente' ? (
                  <Button variant="ghost" className="px-2.5 text-red-700" aria-label="Anular jornada" title="Anular jornada" onClick={() => onAnular(j)}>
                    <Ban className="size-4" />
                  </Button>
                ) : null,
            }]
          : []),
      ]}
    />
  );
}

/** Formulario corto para registrar el trabajo de un jornalero; muestra el importe antes de guardar. */
export function JornadaForm({ open, onClose, jornaleroId }: { open: boolean; onClose: () => void; jornaleroId?: string }) {
  const jornaleros = useJornalerosOpciones();
  const actividades = useActividades(true);
  const cultivos = useCultivos(true);
  const inicial = () => ({
    jornaleroId: jornaleroId ?? '',
    fecha: hoyISO(),
    horaInicio: '',
    horaFin: '',
    actividadId: '',
    cultivoId: '',
    cantidadTrabajo: '',
    observaciones: '',
  });
  const form = useZodForm(jornadaSchema, inicial());
  const [clientId, setClientId] = useState(() => crypto.randomUUID());
  useEffect(() => {
    if (!open) return;
    form.reset(inicial());
    setClientId(crypto.randomUUID());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, jornaleroId]);

  const v = form.values;
  const actividad = actividades.data?.find((a) => a.id === v.actividadId);
  const destajo = actividad?.tipoPago === 'destajo';
  const tarifa = useQuery({
    queryKey: ['tarifas', 'vigente', v.actividadId, v.cultivoId, v.fecha],
    queryFn: () => api.get<Tarifa | null>('/tarifas/vigente', { actividadId: v.actividadId, cultivoId: v.cultivoId, fecha: v.fecha }),
    enabled: !!v.actividadId && /^\d{4}-\d{2}-\d{2}$/.test(v.fecha),
  });
  const cantidad = toNum(v.cantidadTrabajo);
  const estimado = tarifa.data ? (destajo ? (cantidad ? Math.round(tarifa.data.monto * cantidad * 100) / 100 : null) : tarifa.data.monto) : null;

  const save = useSave((d: unknown) => api.post('/jornadas', d), INVALIDAR, onClose);
  const guardar = () => {
    const payload = {
      ...v,
      clientId,
      cultivoId: v.cultivoId || null,
      cantidadTrabajo: destajo ? cantidad : null,
    };
    if (form.validate(payload)) save.mutate(payload, { onError: form.setServerErrors });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Registrar jornada"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={guardar} loading={save.isPending}>Guardar jornada</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Select label="Jornalero" required value={v.jornaleroId} onChange={(e) => form.set('jornaleroId', e.target.value)} error={form.errors.jornaleroId}>
            <option value="">Seleccione…</option>
            {jornaleros.data?.map((j) => <option key={j.id} value={j.id}>{nombreCompleto(j)} ({j.codigo})</option>)}
          </Select>
        </div>
        <Select label="Actividad" required value={v.actividadId} onChange={(e) => form.set('actividadId', e.target.value)} error={form.errors.actividadId}>
          <option value="">Seleccione…</option>
          {actividades.data?.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
        </Select>
        <Select label="Cultivo (si aplica)" value={v.cultivoId} onChange={(e) => form.set('cultivoId', e.target.value)}>
          <option value="">Ninguno</option>
          {cultivos.data?.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </Select>
        <Input label="Fecha" type="date" required max={hoyISO()} value={v.fecha} onChange={(e) => form.set('fecha', e.target.value)} error={form.errors.fecha} />
        {destajo ? (
          <Input label={`Cantidad (${actividad?.unidadTrabajo ?? 'unidades'})`} required inputMode="decimal" value={v.cantidadTrabajo} onChange={(e) => form.set('cantidadTrabajo', e.target.value)} error={form.errors.cantidadTrabajo} />
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Input label="Entrada" type="time" value={v.horaInicio} onChange={(e) => form.set('horaInicio', e.target.value)} error={form.errors.horaInicio} />
            <Input label="Salida" type="time" value={v.horaFin} onChange={(e) => form.set('horaFin', e.target.value)} error={form.errors.horaFin} />
          </div>
        )}
        <div className="sm:col-span-2">
          <Textarea label="Observaciones" value={v.observaciones} onChange={(e) => form.set('observaciones', e.target.value)} error={form.errors.observaciones} />
        </div>
        {v.actividadId && (
          <div className="rounded-xl border border-line bg-canvas/60 px-4 py-3 text-sm sm:col-span-2" aria-live="polite">
            {tarifa.isLoading ? 'Consultando tarifa…' : tarifa.data ? (
              <span>
                Tarifa: <strong>{fmtMoney(tarifa.data.monto)}</strong>
                {destajo ? ` por ${actividad?.unidadTrabajo ?? 'unidad'}` : ' por jornada'}
                {tarifa.data.cultivo && ` (${tarifa.data.cultivo.nombre})`}
                {estimado != null && <> · Importe: <strong className="text-brand-700">{fmtMoney(estimado)}</strong></>}
              </span>
            ) : (
              <span className="text-amber-800">No hay tarifa vigente para esta actividad en la fecha. El administrador debe configurarla en Tarifas.</span>
            )}
          </div>
        )}
        <div className="sm:col-span-2"><ErrorMessage error={save.error} /></div>
      </div>
    </Modal>
  );
}

export function AnularModal({ titulo, url, invalidar, onClose, aviso }: { titulo: string; url: string; invalidar?: string[][]; onClose: () => void; aviso?: string }) {
  const [motivo, setMotivo] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const save = useSave((d: unknown) => api.post(url, d), invalidar ?? INVALIDAR, onClose);
  return (
    <Modal
      open
      onClose={onClose}
      title={titulo}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button variant="danger" loading={save.isPending} onClick={() => (motivo.trim() ? save.mutate({ motivo }) : setErr('Escriba el motivo'))}>Anular</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {aviso && <p className="text-sm text-muted">{aviso}</p>}
        <Textarea label="Motivo" required value={motivo} onChange={(e) => { setMotivo(e.target.value); setErr(null); }} error={err ?? undefined} autoFocus />
        <ErrorMessage error={save.error} />
      </div>
    </Modal>
  );
}

