import { ESTADO_LOTE_ETIQUETA, ESTADOS_LOTE_MANUALES, type EstadoLote, loteEstadoSchema, type Trazabilidad } from '@siga/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowRightLeft, ClipboardCheck, PackageMinus, Printer, RefreshCw, SlidersHorizontal, Truck } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { type Operacion, OperacionLoteModal } from '../components/OperacionesLote';
import { EstadoLoteBadge } from '../components/tablas';
import { Timeline } from '../components/Timeline';
import { Button, Card, ErrorMessage, Modal, PageHeader, Select, Spinner, Textarea, Volver } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useSave, useZodForm } from '../lib/form';
import { fmtCant, fmtFecha } from '../lib/format';

/** URL que se codifica en el QR: abre la trazabilidad del lote en SIGA. */
export const qrUrl = (codigo: string) => `${window.location.origin}/trazabilidad/${codigo}`;

function CambiarEstadoModal({ id, actual, open, onClose }: { id: string; actual: EstadoLote; open: boolean; onClose: () => void }) {
  const opciones = ESTADOS_LOTE_MANUALES.filter((e) => e !== actual);
  const form = useZodForm(loteEstadoSchema, { estado: opciones[0] ?? '', motivo: '' });
  useEffect(() => {
    if (open) form.reset({ estado: opciones[0] ?? '', motivo: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const save = useSave((d: unknown) => api.patch(`/lotes/${id}/estado`, d), [['lotes'], ['dashboard']], onClose);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Cambiar estado del lote"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button loading={save.isPending} onClick={() => form.validate() && save.mutate(form.values, { onError: form.setServerErrors })}>Guardar</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Select label="Nuevo estado" value={form.values.estado} onChange={(e) => form.set('estado', e.target.value)} error={form.errors.estado}>
          {opciones.map((e) => <option key={e} value={e}>{ESTADO_LOTE_ETIQUETA[e]}</option>)}
        </Select>
        <Textarea label="Motivo" required value={form.values.motivo} onChange={(e) => form.set('motivo', e.target.value)} error={form.errors.motivo} />
        <ErrorMessage error={save.error} />
      </div>
    </Modal>
  );
}

export function LoteResumen({ t }: { t: Trazabilidad }) {
  const l = t.lote;
  const filas: [string, React.ReactNode][] = [
    ['Productor de origen', <Link key="p" className="text-brand-700 hover:underline" to={`/productores/${l.productor.id}`}>{l.productor.nombre}</Link>],
    ['Cultivo', l.cultivo.nombre],
    ['Cosecha', <Link key="c" className="font-mono text-brand-700 hover:underline" to={`/cosechas/${l.cosecha.id}`}>{l.cosecha.codigo}</Link>],
    ['Fecha de cosecha', fmtFecha(l.cosecha.fecha)],
    ['Cantidad inicial', fmtCant(l.cantidadInicial, l.unidad)],
    ['Cantidad disponible', <strong key="d">{fmtCant(l.cantidadDisponible, l.unidad)}</strong>],
    ['Bodega actual', l.bodegas.length ? l.bodegas.map((b) => `${b.nombre} (${fmtCant(b.cantidad, l.unidad)})`).join(', ') : 'Sin existencia'],
    ['Ubicación', l.ubicacion ?? '—'],
    ['Generado', fmtFecha(l.createdAt)],
  ];
  return (
    <dl className="divide-y divide-line">
      {filas.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-4 py-2.5 text-sm">
          <dt className="text-muted">{k}</dt>
          <dd className="text-right">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function LoteDetallePage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const [estado, setEstado] = useState(false);
  const [operacion, setOperacion] = useState<Operacion | null>(null);
  const q = useQuery({ queryKey: ['lotes', id, 'traza'], queryFn: () => api.get<Trazabilidad>(`/lotes/${id}/trazabilidad`) });

  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorMessage error={q.error} />;
  const l = q.data.lote;
  const editable = can('lotes', 'editar') && !['distribuido', 'dado_de_baja'].includes(l.estado);

  return (
    <>
      <PageHeader
        back={<Volver to="/lotes" label="Lotes" />}
        title={`Lote ${l.codigo}`}
        subtitle={<EstadoLoteBadge estado={l.estado} />}
        actions={
          <div className="no-print flex gap-2">
            <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => window.print()}>Imprimir etiqueta</Button>
            {editable && <Button icon={<RefreshCw className="size-4" />} onClick={() => setEstado(true)}>Cambiar estado</Button>}
          </div>
        }
      />
      <AccionesLote t={q.data} onOperacion={setOperacion} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6">
          <Card title="Código QR">
            <div className="flex flex-col items-center gap-3 text-center">
              <QRCodeSVG value={qrUrl(l.codigo)} size={196} level="M" marginSize={2} title={`QR del lote ${l.codigo}`} />
              <p className="font-mono text-lg font-bold">{l.codigo}</p>
              <p className="text-sm text-muted">{l.cultivo.nombre} · {l.productor.nombre}</p>
              <p className="text-xs text-muted">Escanee para consultar la trazabilidad completa.</p>
            </div>
          </Card>
          <Card title="Información del lote" className="no-print">
            <LoteResumen t={q.data} />
          </Card>
        </div>
        <Card title="Historial del lote" className="no-print lg:col-span-2">
          <Timeline eventos={q.data.eventos} />
        </Card>
      </div>
      <CambiarEstadoModal id={l.id} actual={l.estado} open={estado} onClose={() => setEstado(false)} />
      <OperacionLoteModal lote={l} operacion={operacion} onClose={() => setOperacion(null)} />
    </>
  );
}

/** Botones grandes con las operaciones permitidas para el rol y el estado del lote. */
function AccionesLote({ t, onOperacion }: { t: Trazabilidad; onOperacion: (o: Operacion) => void }) {
  const { can } = useAuth();
  const l = t.lote;
  const conExistencia = l.cantidadDisponible > 0;
  const final = ['distribuido', 'dado_de_baja'].includes(l.estado);
  const acciones: { op: Operacion; label: string; icon: React.ReactNode; visible: boolean; nota?: string }[] = [
    {
      op: 'salida', label: 'Registrar salida', icon: <Truck className="size-5" />,
      visible: can('inventario', 'crear') && conExistencia && !final,
      nota: ['retenido', 'en_revision'].includes(l.estado) ? 'Lote retenido o en revisión' : undefined,
    },
    { op: 'transferencia', label: 'Transferir', icon: <ArrowRightLeft className="size-5" />, visible: can('inventario', 'crear') && conExistencia && !final },
    { op: 'merma', label: 'Registrar merma', icon: <PackageMinus className="size-5" />, visible: can('mermas', 'crear') && conExistencia && !final },
    { op: 'calidad', label: 'Inspección de calidad', icon: <ClipboardCheck className="size-5" />, visible: can('calidad', 'crear') && !final },
    { op: 'ajuste', label: 'Ajuste', icon: <SlidersHorizontal className="size-5" />, visible: can('inventario', 'eliminar') && l.estado !== 'dado_de_baja' },
  ];
  const visibles = acciones.filter((a) => a.visible);
  if (!visibles.length) return null;
  return (
    <div className="no-print mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {visibles.map((a) => (
        <button
          key={a.op}
          type="button"
          disabled={!!a.nota}
          title={a.nota}
          onClick={() => onOperacion(a.op)}
          className="flex min-h-16 items-center gap-3 rounded-xl border border-line bg-white px-4 py-3 text-left text-sm font-semibold shadow-sm transition-colors hover:border-brand-200 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span className="rounded-lg bg-brand-50 p-2 text-brand-700">{a.icon}</span>
          <span>
            {a.label}
            {a.nota && <span className="block text-xs font-normal text-muted">{a.nota}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}
