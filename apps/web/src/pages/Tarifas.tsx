import { type Actividad, actividadSchema, hoyISO, type Tarifa, TIPO_PAGO_ETIQUETA, TIPOS_PAGO, type TipoPago } from '@siga/shared';
import { useQuery } from '@tanstack/react-query';
import { History, Plus } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, DataTable, EmptyState, ErrorMessage, Input, Modal, PageHeader, Select, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { toNum, useSave, useZodForm } from '../lib/form';
import { fmtFecha, fmtMoney } from '../lib/format';
import { useActividades, useCultivos } from '../lib/queries';

const INVALIDAR = [['actividades'], ['tarifas']];

function ActividadForm({ onClose }: { onClose: () => void }) {
  const form = useZodForm(actividadSchema, { nombre: '', tipoPago: 'jornada' as TipoPago, unidadTrabajo: '' });
  const save = useSave((d: unknown) => api.post('/actividades', d), INVALIDAR, onClose);
  const v = form.values;
  return (
    <Modal open onClose={onClose} title="Nueva actividad"
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={save.isPending} onClick={() => form.validate() && save.mutate(v, { onError: form.setServerErrors })}>Guardar</Button></>}>
      <div className="flex flex-col gap-4">
        <Input label="Nombre" required value={v.nombre} onChange={(e) => form.set('nombre', e.target.value)} error={form.errors.nombre} autoFocus />
        <Select label="Forma de pago" value={v.tipoPago} onChange={(e) => form.set('tipoPago', e.target.value as TipoPago)}>
          {TIPOS_PAGO.map((t) => <option key={t} value={t}>{TIPO_PAGO_ETIQUETA[t]}</option>)}
        </Select>
        {v.tipoPago === 'destajo' && (
          <Input label="Unidad de trabajo" required placeholder="caja, kg, surco…" value={v.unidadTrabajo} onChange={(e) => form.set('unidadTrabajo', e.target.value)} error={form.errors.unidadTrabajo} />
        )}
        <p className="text-xs text-muted">Después de crearla, configure su tarifa.</p>
        <ErrorMessage error={save.error} />
      </div>
    </Modal>
  );
}

function TarifaForm({ actividad, onClose }: { actividad: Actividad; onClose: () => void }) {
  const cultivos = useCultivos(true);
  const [v, setV] = useState({ cultivoId: '', monto: '', vigenteDesde: hoyISO() });
  const [err, setErr] = useState<string | null>(null);
  const save = useSave((d: unknown) => api.post('/tarifas', d), INVALIDAR, onClose);
  const guardar = () => {
    const monto = toNum(v.monto);
    if (!monto || monto <= 0) return setErr('Escriba un monto mayor a cero');
    setErr(null);
    save.mutate({ actividadId: actividad.id, cultivoId: v.cultivoId || null, monto, vigenteDesde: v.vigenteDesde });
  };
  return (
    <Modal open onClose={onClose} title={`Nueva tarifa · ${actividad.nombre}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={save.isPending} onClick={guardar}>Guardar</Button></>}>
      <div className="flex flex-col gap-4">
        <Input
          label={actividad.tipoPago === 'destajo' ? `Monto por ${actividad.unidadTrabajo} (MXN)` : 'Monto por jornada (MXN)'}
          required inputMode="decimal" value={v.monto} onChange={(e) => setV({ ...v, monto: e.target.value })} error={err ?? undefined} autoFocus
        />
        <Select label="Aplica a" value={v.cultivoId} onChange={(e) => setV({ ...v, cultivoId: e.target.value })} hint="Una tarifa por cultivo tiene prioridad sobre la general.">
          <option value="">Todos los cultivos (tarifa general)</option>
          {cultivos.data?.map((c) => <option key={c.id} value={c.id}>Sólo {c.nombre}</option>)}
        </Select>
        <Input label="Vigente desde" type="date" required value={v.vigenteDesde} onChange={(e) => setV({ ...v, vigenteDesde: e.target.value })}
          hint="La tarifa anterior se cierra automáticamente el día previo. Las jornadas ya registradas no cambian." />
        <ErrorMessage error={save.error} />
      </div>
    </Modal>
  );
}

function HistorialModal({ actividad, onClose }: { actividad: Actividad; onClose: () => void }) {
  const q = useQuery({ queryKey: ['tarifas', actividad.id], queryFn: () => api.get<Tarifa[]>('/tarifas', { actividadId: actividad.id }) });
  return (
    <Modal open onClose={onClose} title={`Historial de tarifas · ${actividad.nombre}`} wide>
      <ErrorMessage error={q.error} />
      {q.isLoading ? <Spinner /> : (
        <DataTable
          rows={q.data ?? []}
          rowKey={(t) => t.id}
          empty="Sin tarifas registradas"
          columns={[
            { header: 'Aplica a', cell: (t) => t.cultivo?.nombre ?? 'General' },
            { header: 'Monto', className: 'text-right', cell: (t) => <span className="tabular-nums font-semibold">{fmtMoney(t.monto)}</span> },
            { header: 'Desde', cell: (t) => fmtFecha(t.vigenteDesde) },
            { header: 'Hasta', cell: (t) => (t.vigenteHasta ? fmtFecha(t.vigenteHasta) : <Badge color="green">Vigente</Badge>) },
            { header: 'Registró', hideOnMobile: true, cell: (t) => t.creadoPor },
          ]}
        />
      )}
    </Modal>
  );
}

export function TarifasPage() {
  const { can } = useAuth();
  const editable = can('pagos', 'editar');
  const q = useActividades();
  const [nueva, setNueva] = useState(false);
  const [tarifa, setTarifa] = useState<Actividad | null>(null);
  const [historial, setHistorial] = useState<Actividad | null>(null);
  return (
    <>
      <PageHeader
        title="Actividades y tarifas"
        subtitle="Cuánto se paga por cada labor. Las tarifas tienen vigencia y nunca se sobrescriben."
        actions={editable && <Button icon={<Plus className="size-4" />} onClick={() => setNueva(true)}>Nueva actividad</Button>}
      />
      <Card>
        <ErrorMessage error={q.error} />
        {q.isLoading ? <Spinner /> : !q.data?.length ? <EmptyState title="No hay actividades" /> : (
          <DataTable
            rows={q.data}
            rowKey={(a) => a.id}
            columns={[
              { header: 'Actividad', cell: (a) => <span className="font-medium">{a.nombre}{!a.activo && <span className="ml-2"><Badge>Inactiva</Badge></span>}</span> },
              { header: 'Forma de pago', hideOnMobile: true, cell: (a) => (a.tipoPago === 'destajo' ? `A destajo (por ${a.unidadTrabajo})` : 'Por jornada') },
              {
                header: 'Tarifa vigente',
                cell: (a) =>
                  a.tarifasVigentes.length ? (
                    <span className="flex flex-col">
                      {a.tarifasVigentes.map((t) => (
                        <span key={t.id} className="tabular-nums">
                          <strong>{fmtMoney(t.monto)}</strong>
                          <span className="text-muted"> {a.tipoPago === 'destajo' ? `/ ${a.unidadTrabajo}` : '/ jornada'}{t.cultivo ? ` · ${t.cultivo.nombre}` : ''}</span>
                        </span>
                      ))}
                    </span>
                  ) : <Badge color="amber">Sin tarifa</Badge>,
              },
              {
                header: '',
                className: 'text-right',
                cell: (a) => (
                  <span className="flex justify-end gap-1">
                    <Button variant="ghost" className="px-2.5" aria-label={`Historial de ${a.nombre}`} title="Historial" onClick={() => setHistorial(a)}><History className="size-4" /></Button>
                    {editable && <Button variant="secondary" onClick={() => setTarifa(a)}>Nueva tarifa</Button>}
                  </span>
                ),
              },
            ]}
          />
        )}
      </Card>
      {nueva && <ActividadForm onClose={() => setNueva(false)} />}
      {tarifa && <TarifaForm actividad={tarifa} onClose={() => setTarifa(null)} />}
      {historial && <HistorialModal actividad={historial} onClose={() => setHistorial(null)} />}
    </>
  );
}
