import {
  hoyISO,
  type JornadasPaginado,
  METODO_PAGO_ETIQUETA,
  METODOS_PAGO,
  type MetodoPago,
  type Paginado,
  type Pago,
  type PagoDetalle,
  type PagoPendiente,
} from '@siga/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Ban, HandCoins, Printer } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { AnularModal } from '../components/jornadas';
import { Badge, Button, Card, cx, DataTable, ErrorMessage, FilterInput, FilterSelect, Input, Modal, PageHeader, Pagination, Select, Spinner, StatCard, Textarea } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useSave } from '../lib/form';
import { fmtFecha, fmtMoney, fmtNum } from '../lib/format';
import { nombreCompleto, useJornalerosOpciones } from '../lib/queries';

const INVALIDAR = [['pagos'], ['jornadas'], ['jornaleros'], ['dashboard']];

export function PagosTable({ rows, ocultarJornalero, onVer }: { rows: Pago[]; ocultarJornalero?: boolean; onVer?: (p: Pago) => void }) {
  const [ver, setVer] = useState<string | null>(null);
  return (
    <>
      <DataTable
        rows={rows}
        rowKey={(p) => p.id}
        onRowClick={(p) => (onVer ? onVer(p) : setVer(p.id))}
        empty="No hay pagos registrados"
        columns={[
          { header: 'Folio', cell: (p) => <span className="whitespace-nowrap font-mono text-xs font-semibold">{p.folio}</span> },
          { header: 'Fecha de pago', cell: (p) => fmtFecha(p.fechaPago) },
          ...(ocultarJornalero ? [] : [{ header: 'Jornalero', cell: (p: Pago) => <span className="font-medium">{p.jornalero.nombre}</span> }]),
          { header: 'Periodo', hideOnMobile: true, cell: (p) => `${fmtFecha(p.periodoInicio)} – ${fmtFecha(p.periodoFin)}` },
          { header: 'Jornadas', hideOnMobile: true, className: 'text-right', cell: (p) => p.jornadas },
          { header: 'Total', className: 'text-right', cell: (p) => <span className={cx('tabular-nums font-semibold', p.estado === 'anulado' && 'text-muted line-through')}>{fmtMoney(p.total)}</span> },
          { header: 'Método', hideOnMobile: true, cell: (p) => METODO_PAGO_ETIQUETA[p.metodo] },
          { header: 'Estado', cell: (p) => (p.estado === 'anulado' ? <Badge color="red">Anulado</Badge> : <Badge color="green">Registrado</Badge>) },
        ]}
      />
      {ver && <PagoDetalleModal id={ver} onClose={() => setVer(null)} />}
    </>
  );
}

/** Comprobante del pago (imprimible) con opción de anularlo. */
function PagoDetalleModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useAuth();
  const [anular, setAnular] = useState(false);
  const q = useQuery({ queryKey: ['pagos', id], queryFn: () => api.get<PagoDetalle>(`/pagos/${id}`) });
  const p = q.data;
  if (anular && p) {
    return (
      <AnularModal
        titulo={`Anular pago ${p.folio}`}
        url={`/pagos/${p.id}/anular`}
        invalidar={INVALIDAR}
        onClose={() => setAnular(false)}
        aviso="Las jornadas incluidas volverán a quedar pendientes de pago. El comprobante se conserva como anulado."
      />
    );
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={p ? `Comprobante ${p.folio}` : 'Comprobante de pago'}
      wide
      footer={p && (
        <>
          {can('pagos', 'editar') && p.estado === 'registrado' && (
            <Button variant="ghost" className="mr-auto text-red-700" icon={<Ban className="size-4" />} onClick={() => setAnular(true)}>Anular pago</Button>
          )}
          <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => window.print()}>Imprimir</Button>
          <Button onClick={onClose}>Cerrar</Button>
        </>
      )}
    >
      <ErrorMessage error={q.error} />
      {q.isLoading || !p ? !q.error && <Spinner /> : (
        <div className="flex flex-col gap-4 text-sm">
          {p.estado === 'anulado' && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-red-800">Pago anulado: {p.motivoAnulacion}</p>
          )}
          <dl className="grid gap-3 sm:grid-cols-2">
            <div><dt className="text-muted">Jornalero</dt><dd className="font-semibold">{p.jornalero.nombre} ({p.jornalero.codigo})</dd></div>
            <div><dt className="text-muted">Fecha de pago</dt><dd className="font-semibold">{fmtFecha(p.fechaPago)}</dd></div>
            <div><dt className="text-muted">Periodo</dt><dd>{fmtFecha(p.periodoInicio)} – {fmtFecha(p.periodoFin)}</dd></div>
            <div><dt className="text-muted">Método</dt><dd>{METODO_PAGO_ETIQUETA[p.metodo]}</dd></div>
            <div><dt className="text-muted">Registró</dt><dd>{p.registradoPor}</dd></div>
            {p.notas && <div><dt className="text-muted">Notas</dt><dd>{p.notas}</dd></div>}
          </dl>
          <table className="w-full text-left">
            <thead><tr className="border-b border-line text-xs uppercase text-muted"><th className="py-2">Fecha</th><th>Actividad</th><th className="text-right">Importe</th></tr></thead>
            <tbody>
              {p.detalle.map((j) => (
                <tr key={j.id} className="border-b border-line/60">
                  <td className="py-2">{fmtFecha(j.fecha)}</td>
                  <td>{j.actividad.nombre}{j.actividad.tipoPago === 'destajo' && ` · ${fmtNum(j.cantidadTrabajo)} ${j.actividad.unidadTrabajo ?? ''}`}</td>
                  <td className="text-right tabular-nums">{fmtMoney(j.importe)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={2} className="py-2 text-right font-semibold">Total</td><td className="text-right text-base font-bold tabular-nums">{fmtMoney(p.total)}</td></tr></tfoot>
          </table>
          <div className="mt-6 hidden grid-cols-2 gap-10 pt-10 print:grid">
            <p className="border-t border-ink pt-1 text-center">Firma de quien paga</p>
            <p className="border-t border-ink pt-1 text-center">Firma de quien recibe</p>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Selección de jornadas pendientes de un jornalero y registro del pago. */
function PagarModal({ pendiente, onClose }: { pendiente: PagoPendiente; onClose: () => void }) {
  const q = useQuery({
    queryKey: ['jornadas', 'pendientes', pendiente.jornalero.id],
    queryFn: () => api.get<JornadasPaginado>('/jornadas', { jornaleroId: pendiente.jornalero.id, estado: 'pendiente', pageSize: 100 }),
  });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [metodo, setMetodo] = useState<MetodoPago>('efectivo');
  const [fecha, setFecha] = useState(hoyISO());
  const [notas, setNotas] = useState('');
  const [ver, setVer] = useState<string | null>(null);
  useEffect(() => {
    if (q.data) setSel(new Set(q.data.data.map((j) => j.id)));
  }, [q.data]);
  const total = useMemo(
    () => Math.round((q.data?.data ?? []).filter((j) => sel.has(j.id)).reduce((s, j) => s + j.importe * 100, 0)) / 100,
    [q.data, sel],
  );
  const save = useSave(
    (d: unknown) => api.post<PagoDetalle>('/pagos', d),
    INVALIDAR,
    (p) => setVer(p.id),
  );
  if (ver) return <PagoDetalleModal id={ver} onClose={onClose} />;
  const toggle = (id: string) => {
    const s = new Set(sel);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    setSel(s);
  };
  const rows = q.data?.data ?? [];
  return (
    <Modal
      open
      onClose={onClose}
      title={`Registrar pago · ${pendiente.jornalero.nombre}`}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button
            loading={save.isPending}
            disabled={!sel.size || total <= 0}
            onClick={() => save.mutate({ jornaleroId: pendiente.jornalero.id, jornadaIds: [...sel], metodo, fechaPago: fecha, notas })}
          >
            Registrar pago de {fmtMoney(total)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">El sistema sólo registra el pago; no realiza transferencias bancarias.</p>
        {q.isLoading ? <Spinner /> : (
          <div className="max-h-72 overflow-y-auto rounded-lg border border-line">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-canvas text-xs uppercase text-muted">
                <tr>
                  <th className="w-10 px-3 py-2">
                    <input type="checkbox" aria-label="Seleccionar todas" className="size-4 accent-brand-700"
                      checked={sel.size === rows.length && rows.length > 0}
                      onChange={(e) => setSel(e.target.checked ? new Set(rows.map((j) => j.id)) : new Set())} />
                  </th>
                  <th className="py-2 text-left">Fecha</th>
                  <th className="text-left">Actividad</th>
                  <th className="px-3 text-right">Importe</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((j) => (
                  <tr key={j.id} className="border-t border-line/60">
                    <td className="px-3 py-2"><input type="checkbox" aria-label={`Incluir jornada del ${j.fecha}`} className="size-4 accent-brand-700" checked={sel.has(j.id)} onChange={() => toggle(j.id)} /></td>
                    <td>{fmtFecha(j.fecha)}</td>
                    <td>{j.actividad.nombre}{j.posibleDuplicado && <span className="ml-2"><Badge color="amber">¿Duplicada?</Badge></span>}</td>
                    <td className="px-3 text-right tabular-nums">{fmtMoney(j.importe)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Método de pago" value={metodo} onChange={(e) => setMetodo(e.target.value as MetodoPago)}>
            {METODOS_PAGO.map((m) => <option key={m} value={m}>{METODO_PAGO_ETIQUETA[m]}</option>)}
          </Select>
          <Input label="Fecha de pago" type="date" max={hoyISO()} value={fecha} onChange={(e) => setFecha(e.target.value)} />
          <div className="sm:col-span-2"><Textarea label="Notas" value={notas} onChange={(e) => setNotas(e.target.value)} /></div>
        </div>
        <ErrorMessage error={save.error} />
      </div>
    </Modal>
  );
}

export function PagosPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'pendientes' | 'historial'>('pendientes');
  return (
    <>
      <PageHeader title="Pagos a jornaleros" subtitle="Cálculo de pendientes y registro de pagos. Cada jornada sólo puede pagarse una vez." />
      <div className="mb-4 flex gap-1 border-b border-line" role="tablist">
        {(['pendientes', 'historial'] as const).map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={cx('-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold', tab === k ? 'border-brand-700 text-brand-700' : 'border-transparent text-muted hover:text-ink')}>
            {k === 'pendientes' ? 'Pendientes de pago' : 'Pagos realizados'}
          </button>
        ))}
      </div>
      {tab === 'pendientes' ? <Pendientes puedePagar={can('pagos', 'crear')} /> : <Historial />}
    </>
  );
}

function Pendientes({ puedePagar }: { puedePagar: boolean }) {
  const [pagar, setPagar] = useState<PagoPendiente | null>(null);
  const q = useQuery({ queryKey: ['pagos', 'pendientes'], queryFn: () => api.get<PagoPendiente[]>('/pagos/pendientes') });
  const total = (q.data ?? []).reduce((s, p) => s + p.importe, 0);
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Total pendiente" value={fmtMoney(total)} icon={<HandCoins className="size-4" />} />
        <StatCard label="Jornaleros con pendientes" value={q.data?.length ?? 0} />
      </div>
      <Card>
        <ErrorMessage error={q.error} />
        {q.isLoading ? <Spinner /> : (
          <DataTable
            rows={q.data ?? []}
            rowKey={(p) => p.jornalero.id}
            empty="No hay pagos pendientes"
            columns={[
              { header: 'Jornalero', cell: (p) => <span className="font-medium">{p.jornalero.nombre}</span> },
              { header: 'Jornadas', className: 'text-right', cell: (p) => p.jornadas },
              { header: 'Periodo', hideOnMobile: true, cell: (p) => `${fmtFecha(p.desde)} – ${fmtFecha(p.hasta)}` },
              { header: 'Importe', className: 'text-right', cell: (p) => <span className="tabular-nums font-semibold">{fmtMoney(p.importe)}</span> },
              ...(puedePagar ? [{ header: '', className: 'text-right', cell: (p: PagoPendiente) => <Button onClick={() => setPagar(p)}>Pagar</Button> }] : []),
            ]}
          />
        )}
      </Card>
      {pagar && <PagarModal pendiente={pagar} onClose={() => setPagar(null)} />}
    </>
  );
}

function Historial() {
  const jornaleros = useJornalerosOpciones();
  const [f, setF] = useState({ jornaleroId: '', estado: '', desde: '', hasta: '' });
  const [page, setPage] = useState(1);
  const set = (k: keyof typeof f, v: string) => {
    setF({ ...f, [k]: v });
    setPage(1);
  };
  const q = useQuery({
    queryKey: ['pagos', 'lista', f, page],
    queryFn: () => api.get<Paginado<Pago>>('/pagos', { ...f, page }),
    placeholderData: keepPreviousData,
  });
  return (
    <Card>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <FilterSelect value={f.jornaleroId} onChange={(e) => set('jornaleroId', e.target.value)} aria-label="Jornalero">
          <option value="">Todos los jornaleros</option>
          {jornaleros.data?.map((j) => <option key={j.id} value={j.id}>{nombreCompleto(j)}</option>)}
        </FilterSelect>
        <FilterSelect value={f.estado} onChange={(e) => set('estado', e.target.value)} aria-label="Estado">
          <option value="">Todos</option>
          <option value="registrado">Registrados</option>
          <option value="anulado">Anulados</option>
        </FilterSelect>
        <FilterInput type="date" value={f.desde} onChange={(e) => set('desde', e.target.value)} aria-label="Desde" title="Desde" />
        <FilterInput type="date" value={f.hasta} onChange={(e) => set('hasta', e.target.value)} aria-label="Hasta" title="Hasta" />
      </div>
      <ErrorMessage error={q.error} />
      {q.isLoading ? <Spinner /> : q.data && (
        <>
          <PagosTable rows={q.data.data} />
          <Pagination page={page} pageSize={q.data.pageSize} total={q.data.total} onChange={setPage} />
        </>
      )}
    </Card>
  );
}
