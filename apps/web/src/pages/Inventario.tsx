import {
  type Existencia,
  type Movimiento,
  type Paginado,
  type ResumenInventario,
  TIPO_MOVIMIENTO_ETIQUETA,
  TIPOS_MOVIMIENTO,
  UNIDAD_ETIQUETA,
  UNIDADES,
  type Unidad,
} from '@siga/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AlertTriangle, Search, Settings2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { EstadoLoteBadge } from '../components/tablas';
import {
  Badge,
  Button,
  Card,
  cx,
  DataTable,
  ErrorMessage,
  FilterInput,
  FilterSelect,
  Input,
  Modal,
  PageHeader,
  Pagination,
  Select,
  Spinner,
} from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { toNum, useSave } from '../lib/form';
import { fmtCant, fmtFechaHora } from '../lib/format';
import { useDebounced } from '../lib/hooks';
import { useBodegas, useCultivos } from '../lib/queries';

type Tab = 'resumen' | 'existencias' | 'movimientos';

const COLOR_MOV: Record<string, 'green' | 'blue' | 'gray' | 'red' | 'amber'> = {
  entrada: 'green',
  salida: 'blue',
  transferencia: 'gray',
  merma: 'red',
  ajuste: 'amber',
};

export function InventarioPage() {
  const [tab, setTab] = useState<Tab>('resumen');
  const tabs: [Tab, string][] = [
    ['resumen', 'Resumen y alertas'],
    ['existencias', 'Existencias por lote'],
    ['movimientos', 'Movimientos'],
  ];
  return (
    <>
      <PageHeader
        title="Inventario"
        subtitle="Las existencias sólo cambian mediante movimientos registrados: entradas, salidas, transferencias, mermas y ajustes."
      />
      <div className="mb-4 flex gap-1 overflow-x-auto border-b border-line" role="tablist">
        {tabs.map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cx(
              '-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold',
              tab === k ? 'border-brand-700 text-brand-700' : 'border-transparent text-muted hover:text-ink',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'resumen' && <Resumen />}
      {tab === 'existencias' && <Existencias />}
      {tab === 'movimientos' && <Movimientos />}
    </>
  );
}

function Resumen() {
  const { can } = useAuth();
  const [minimo, setMinimo] = useState<Partial<ResumenInventario> | null>(null);
  const q = useQuery({ queryKey: ['inventario', 'resumen'], queryFn: () => api.get<ResumenInventario[]>('/inventario/resumen') });
  const bajos = q.data?.filter((r) => r.bajo) ?? [];
  return (
    <div className="flex flex-col gap-4">
      {bajos.length > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" />
          <div>
            <p className="font-semibold">{bajos.length} producto(s) por debajo del nivel mínimo</p>
            <p>{bajos.map((b) => `${b.cultivo.nombre} en ${b.bodega.nombre}`).join(' · ')}</p>
          </div>
        </div>
      )}
      <Card
        title="Existencias por bodega y cultivo"
        actions={can('inventario', 'editar') && (
          <Button variant="secondary" icon={<Settings2 className="size-4" />} onClick={() => setMinimo({})}>Configurar nivel mínimo</Button>
        )}
      >
        <ErrorMessage error={q.error} />
        {q.isLoading ? <Spinner /> : (
          <DataTable
            rows={q.data ?? []}
            rowKey={(r) => `${r.bodega.id}-${r.cultivo.id}-${r.unidad}`}
            empty="No hay existencias registradas"
            columns={[
              { header: 'Bodega', cell: (r) => <span className="font-medium">{r.bodega.nombre}</span> },
              { header: 'Cultivo', cell: (r) => r.cultivo.nombre },
              { header: 'Existencia', className: 'text-right', cell: (r) => <span className="tabular-nums font-semibold">{fmtCant(r.cantidad, r.unidad)}</span> },
              { header: 'Lotes', className: 'text-right', hideOnMobile: true, cell: (r) => r.lotes },
              { header: 'Mínimo', className: 'text-right', hideOnMobile: true, cell: (r) => (r.minimo == null ? '—' : fmtCant(r.minimo, r.unidad)) },
              { header: 'Estado', cell: (r) => (r.minimo == null ? <Badge>Sin mínimo</Badge> : r.bajo ? <Badge color="red">Bajo</Badge> : <Badge color="green">Suficiente</Badge>) },
              ...(can('inventario', 'editar')
                ? [{ header: '', className: 'text-right', cell: (r: ResumenInventario) => (
                    <Button variant="ghost" className="px-2.5" aria-label="Editar nivel mínimo" onClick={() => setMinimo(r)}>
                      <Settings2 className="size-4" />
                    </Button>
                  ) }]
                : []),
            ]}
          />
        )}
      </Card>
      {minimo && <NivelMinimoModal inicial={minimo} onClose={() => setMinimo(null)} />}
    </div>
  );
}

function NivelMinimoModal({ inicial, onClose }: { inicial: Partial<ResumenInventario>; onClose: () => void }) {
  const bodegas = useBodegas(true);
  const cultivos = useCultivos(true);
  const [v, setV] = useState({
    bodegaId: inicial.bodega?.id ?? '',
    cultivoId: inicial.cultivo?.id ?? '',
    unidad: (inicial.unidad ?? 'kg') as Unidad,
    cantidad: inicial.minimo?.toString() ?? '',
  });
  const [err, setErr] = useState<string | null>(null);
  const save = useSave((d: unknown) => api.put('/inventario/minimos', d), [['inventario'], ['dashboard']], onClose);
  const guardar = (quitar = false) => {
    if (!v.bodegaId || !v.cultivoId) return setErr('Seleccione bodega y cultivo');
    const cantidad = toNum(v.cantidad);
    if (!quitar && (cantidad === undefined || Number.isNaN(cantidad) || cantidad < 0)) return setErr('Escriba una cantidad válida');
    setErr(null);
    save.mutate({ bodegaId: v.bodegaId, cultivoId: v.cultivoId, unidad: v.unidad, cantidadMinima: quitar ? null : cantidad });
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Nivel mínimo de inventario"
      footer={
        <>
          {inicial.minimo != null && <Button variant="ghost" className="mr-auto text-red-700" onClick={() => guardar(true)}>Quitar mínimo</Button>}
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button loading={save.isPending} onClick={() => guardar()}>Guardar</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">Cuando la existencia baje de esta cantidad, el sistema mostrará una alerta.</p>
        <Select label="Bodega" required value={v.bodegaId} onChange={(e) => setV({ ...v, bodegaId: e.target.value })}>
          <option value="">Seleccione…</option>
          {bodegas.data?.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
        </Select>
        <Select label="Cultivo" required value={v.cultivoId} onChange={(e) => setV({ ...v, cultivoId: e.target.value })}>
          <option value="">Seleccione…</option>
          {cultivos.data?.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </Select>
        <div className="grid grid-cols-[1fr_9rem] gap-2">
          <Input label="Cantidad mínima" inputMode="decimal" required value={v.cantidad} onChange={(e) => setV({ ...v, cantidad: e.target.value })} />
          <Select label="Unidad" value={v.unidad} onChange={(e) => setV({ ...v, unidad: e.target.value as Unidad })}>
            {UNIDADES.map((u) => <option key={u} value={u}>{UNIDAD_ETIQUETA[u]}</option>)}
          </Select>
        </div>
        {err && <p className="text-sm text-red-600">{err}</p>}
        <ErrorMessage error={save.error} />
      </div>
    </Modal>
  );
}

function Existencias() {
  const navigate = useNavigate();
  const bodegas = useBodegas();
  const cultivos = useCultivos();
  const [f, setF] = useState({ q: '', bodegaId: '', cultivoId: '' });
  const [page, setPage] = useState(1);
  const q = useDebounced(f.q);
  const lista = useQuery({
    queryKey: ['inventario', 'existencias', { ...f, q, page }],
    queryFn: () => api.get<Paginado<Existencia>>('/inventario/existencias', { ...f, q, page }),
    placeholderData: keepPreviousData,
  });
  const set = (k: keyof typeof f, val: string) => {
    setF({ ...f, [k]: val });
    setPage(1);
  };
  return (
    <Card>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <FilterInput className="pl-9" placeholder="Código de lote o productor" value={f.q} onChange={(e) => set('q', e.target.value)} aria-label="Buscar" />
        </div>
        <FilterSelect value={f.bodegaId} onChange={(e) => set('bodegaId', e.target.value)} aria-label="Bodega">
          <option value="">Todas las bodegas</option>
          {bodegas.data?.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
        </FilterSelect>
        <FilterSelect value={f.cultivoId} onChange={(e) => set('cultivoId', e.target.value)} aria-label="Cultivo">
          <option value="">Todos los cultivos</option>
          {cultivos.data?.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </FilterSelect>
      </div>
      <ErrorMessage error={lista.error} />
      {lista.isLoading ? <Spinner /> : lista.data && (
        <>
          <DataTable
            rows={lista.data.data}
            rowKey={(e) => `${e.loteId}-${e.bodega.id}`}
            onRowClick={(e) => navigate(`/lotes/${e.loteId}`)}
            empty="No hay existencias con esos filtros"
            columns={[
              { header: 'Lote', cell: (e) => <span className="whitespace-nowrap font-mono text-xs font-semibold">{e.loteCodigo}</span> },
              { header: 'Bodega', cell: (e) => e.bodega.nombre },
              { header: 'Cultivo', cell: (e) => e.cultivo.nombre },
              { header: 'Productor', hideOnMobile: true, cell: (e) => e.productor.nombre },
              { header: 'Cantidad', className: 'text-right', cell: (e) => <span className="tabular-nums font-semibold">{fmtCant(e.cantidad, e.unidad)}</span> },
              { header: 'Estado', hideOnMobile: true, cell: (e) => <EstadoLoteBadge estado={e.estado} /> },
            ]}
          />
          <Pagination page={page} pageSize={lista.data.pageSize} total={lista.data.total} onChange={setPage} />
        </>
      )}
    </Card>
  );
}

function Movimientos() {
  const bodegas = useBodegas();
  const [f, setF] = useState({ tipo: '', bodegaId: '', desde: '', hasta: '' });
  const [page, setPage] = useState(1);
  const lista = useQuery({
    queryKey: ['inventario', 'movimientos', { ...f, page }],
    queryFn: () => api.get<Paginado<Movimiento>>('/inventario/movimientos', { ...f, page }),
    placeholderData: keepPreviousData,
  });
  const set = (k: keyof typeof f, val: string) => {
    setF({ ...f, [k]: val });
    setPage(1);
  };
  return (
    <Card>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <FilterSelect value={f.tipo} onChange={(e) => set('tipo', e.target.value)} aria-label="Tipo">
          <option value="">Todos los tipos</option>
          {TIPOS_MOVIMIENTO.map((t) => <option key={t} value={t}>{TIPO_MOVIMIENTO_ETIQUETA[t]}</option>)}
        </FilterSelect>
        <FilterSelect value={f.bodegaId} onChange={(e) => set('bodegaId', e.target.value)} aria-label="Bodega">
          <option value="">Todas las bodegas</option>
          {bodegas.data?.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
        </FilterSelect>
        <FilterInput type="date" value={f.desde} onChange={(e) => set('desde', e.target.value)} aria-label="Desde" title="Desde" />
        <FilterInput type="date" value={f.hasta} onChange={(e) => set('hasta', e.target.value)} aria-label="Hasta" title="Hasta" />
      </div>
      <ErrorMessage error={lista.error} />
      {lista.isLoading ? <Spinner /> : lista.data && (
        <>
          <DataTable
            rows={lista.data.data}
            rowKey={(m) => String(m.id)}
            empty="No hay movimientos con esos filtros"
            columns={[
              { header: 'Fecha', cell: (m) => <span className="whitespace-nowrap">{fmtFechaHora(m.fecha)}</span> },
              { header: 'Tipo', cell: (m) => <Badge color={COLOR_MOV[m.tipo]}>{TIPO_MOVIMIENTO_ETIQUETA[m.tipo]}</Badge> },
              { header: 'Lote', cell: (m) => <Link to={`/lotes/${m.lote.id}`} className="whitespace-nowrap font-mono text-xs font-semibold text-brand-700 hover:underline">{m.lote.codigo}</Link> },
              { header: 'Cantidad', className: 'text-right', cell: (m) => <span className="tabular-nums">{fmtCant(m.cantidad, m.unidad)}</span> },
              {
                header: 'Origen → destino',
                hideOnMobile: true,
                cell: (m) => [m.bodegaOrigen?.nombre, m.bodegaDestino?.nombre ?? m.destino].filter(Boolean).join(' → ') || '—',
              },
              { header: 'Motivo', hideOnMobile: true, cell: (m) => <span className="text-muted">{m.motivo ?? '—'}</span> },
              { header: 'Usuario', hideOnMobile: true, cell: (m) => m.usuario },
            ]}
          />
          <Pagination page={page} pageSize={lista.data.pageSize} total={lista.data.total} onChange={setPage} />
        </>
      )}
    </Card>
  );
}
