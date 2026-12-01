import type { ColumnaReporte, ReporteInfo, ReporteResultado } from '@siga/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { FileSpreadsheet, FileText, FileBarChart } from 'lucide-react';
import { useState } from 'react';
import { Button, Card, cx, DataTable, EmptyState, ErrorMessage, FilterInput, FilterSelect, PageHeader, Spinner } from '../components/ui';
import { api, descargar } from '../lib/api';
import { fmtFecha, fmtFechaHora, fmtMoney, fmtNum } from '../lib/format';
import { nombreCompleto, useBodegas, useCultivos, useJornalerosOpciones, useProductoresOpciones } from '../lib/queries';

type Filtros = { desde: string; hasta: string; cultivoId: string; productorId: string; bodegaId: string; jornaleroId: string };
const VACIOS: Filtros = { desde: '', hasta: '', cultivoId: '', productorId: '', bodegaId: '', jornaleroId: '' };

function celda(c: ColumnaReporte, v: string | number | null | undefined) {
  if (v === null || v === undefined || v === '') return <span className="text-muted">—</span>;
  switch (c.tipo) {
    case 'numero':
      return <span className="tabular-nums">{fmtNum(Number(v))}</span>;
    case 'dinero':
      return <span className="tabular-nums">{fmtMoney(Number(v))}</span>;
    case 'fecha':
      return <span className="whitespace-nowrap">{fmtFecha(String(v))}</span>;
    case 'fechahora':
      return <span className="whitespace-nowrap">{fmtFechaHora(String(v))}</span>;
    default:
      // Códigos (LOT-…, COS-…, PAG-…, PRD-…, JOR-…) en una sola línea.
      return /^[A-Z]{3}-\d{4,}(-\d+)?$/.test(String(v)) ? <span className="whitespace-nowrap font-mono text-xs">{String(v)}</span> : String(v);
  }
}

export function ReportesPage() {
  const catalogo = useQuery({ queryKey: ['reportes'], queryFn: () => api.get<ReporteInfo[]>('/reportes'), staleTime: Infinity });
  const [id, setId] = useState('cosechas');
  const [f, setF] = useState<Filtros>(VACIOS);
  const [exportando, setExportando] = useState<'pdf' | 'xlsx' | null>(null);
  const [errorExport, setErrorExport] = useState<unknown>(null);
  const cultivos = useCultivos();
  const productores = useProductoresOpciones();
  const bodegas = useBodegas();
  const jornaleros = useJornalerosOpciones();

  const rep = catalogo.data?.find((r) => r.id === id);
  // Sólo se envían los filtros que el reporte admite.
  const params = Object.fromEntries(Object.entries(f).filter(([k, v]) => v && rep?.filtros.includes(k as keyof Filtros)));
  const resultado = useQuery({
    queryKey: ['reportes', id, params],
    queryFn: () => api.get<ReporteResultado & { totalFilas: number }>(`/reportes/${id}`, params),
    enabled: !!rep,
    placeholderData: keepPreviousData,
  });

  const exportar = async (formato: 'pdf' | 'xlsx') => {
    setExportando(formato);
    setErrorExport(null);
    try {
      await descargar(`/reportes/${id}`, { ...params, formato });
    } catch (e) {
      setErrorExport(e);
    } finally {
      setExportando(null);
    }
  };

  const grupos = ['Producción', 'Inventario', 'Personal'] as const;
  const tiene = (k: keyof Filtros) => rep?.filtros.includes(k);
  const r = resultado.data;

  return (
    <>
      <PageHeader title="Reportes" subtitle="Informes con información real y actualizada. Elija un reporte, ajuste los filtros y exporte a PDF o Excel." />
      <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
        <nav aria-label="Reportes disponibles" className="flex flex-col gap-4">
          <ErrorMessage error={catalogo.error} />
          {catalogo.isLoading && <Spinner />}
          {grupos.map((g) => {
            const items = catalogo.data?.filter((x) => x.grupo === g) ?? [];
            if (!items.length) return null;
            return (
              <div key={g}>
                <p className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-muted">{g}</p>
                <ul className="flex flex-row flex-wrap gap-1.5 lg:flex-col">
                  {items.map((x) => (
                    <li key={x.id}>
                      <button
                        type="button"
                        onClick={() => setId(x.id)}
                        aria-current={x.id === id}
                        className={cx(
                          'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors',
                          x.id === id ? 'bg-brand-700 text-white' : 'bg-white text-ink ring-1 ring-line hover:bg-brand-50',
                        )}
                      >
                        <FileBarChart className="size-4 shrink-0" aria-hidden />
                        {x.titulo}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>

        <div className="min-w-0">
          {rep && (
            <Card
              title={rep.titulo}
              actions={
                <div className="flex gap-2">
                  <Button variant="secondary" icon={<FileText className="size-4" />} loading={exportando === 'pdf'} disabled={!!exportando} onClick={() => exportar('pdf')}>PDF</Button>
                  <Button variant="secondary" icon={<FileSpreadsheet className="size-4" />} loading={exportando === 'xlsx'} disabled={!!exportando} onClick={() => exportar('xlsx')}>Excel</Button>
                </div>
              }
            >
              <p className="mb-4 text-sm text-muted">{rep.descripcion}</p>
              <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {tiene('desde') && (
                  <label className="flex flex-col gap-1 text-xs font-medium text-muted">Desde
                    <FilterInput type="date" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} />
                  </label>
                )}
                {tiene('hasta') && (
                  <label className="flex flex-col gap-1 text-xs font-medium text-muted">Hasta
                    <FilterInput type="date" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} />
                  </label>
                )}
                {tiene('cultivoId') && (
                  <label className="flex flex-col gap-1 text-xs font-medium text-muted">Cultivo
                    <FilterSelect value={f.cultivoId} onChange={(e) => setF({ ...f, cultivoId: e.target.value })}>
                      <option value="">Todos</option>
                      {cultivos.data?.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                    </FilterSelect>
                  </label>
                )}
                {tiene('productorId') && (
                  <label className="flex flex-col gap-1 text-xs font-medium text-muted">Productor
                    <FilterSelect value={f.productorId} onChange={(e) => setF({ ...f, productorId: e.target.value })}>
                      <option value="">Todos</option>
                      {productores.data?.map((p) => <option key={p.id} value={p.id}>{nombreCompleto(p)}</option>)}
                    </FilterSelect>
                  </label>
                )}
                {tiene('bodegaId') && (
                  <label className="flex flex-col gap-1 text-xs font-medium text-muted">Bodega
                    <FilterSelect value={f.bodegaId} onChange={(e) => setF({ ...f, bodegaId: e.target.value })}>
                      <option value="">Todas</option>
                      {bodegas.data?.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
                    </FilterSelect>
                  </label>
                )}
                {tiene('jornaleroId') && (
                  <label className="flex flex-col gap-1 text-xs font-medium text-muted">Jornalero
                    <FilterSelect value={f.jornaleroId} onChange={(e) => setF({ ...f, jornaleroId: e.target.value })}>
                      <option value="">Todos</option>
                      {jornaleros.data?.map((j) => <option key={j.id} value={j.id}>{nombreCompleto(j)}</option>)}
                    </FilterSelect>
                  </label>
                )}
              </div>
              {Object.values(f).some(Boolean) && (
                <Button variant="ghost" className="mb-3 -ml-2" onClick={() => setF(VACIOS)}>Limpiar filtros</Button>
              )}
              <ErrorMessage error={errorExport} />
              <ErrorMessage error={resultado.error} />
              {resultado.isLoading ? <Spinner /> : r && (
                <>
                  <div className="mb-4 rounded-xl border border-brand-100 bg-brand-50/60 px-4 py-3 text-sm" aria-live="polite">
                    {r.totales.map((t) => <p key={t} className="font-semibold text-brand-800">{t}</p>)}
                    {r.truncado && <p className="mt-1 text-amber-800">El resultado supera el máximo permitido; acote las fechas o filtros.</p>}
                  </div>
                  {r.filas.length ? (
                    <div className={cx(resultado.isFetching && 'opacity-60 transition-opacity')}>
                      <DataTable
                        rows={r.filas.map((x, i) => ({ ...x, __i: i }))}
                        rowKey={(fila) => String(fila.__i)}
                        columns={rep.columnas.map((c) => ({
                          header: c.titulo,
                          className: c.tipo === 'numero' || c.tipo === 'dinero' ? 'text-right' : undefined,
                          cell: (fila: Record<string, string | number | null>) => celda(c, fila[c.clave]),
                        }))}
                      />
                      {r.totalFilas > r.filas.length && (
                        <p className="mt-3 text-sm text-muted">
                          Se muestran {r.filas.length} de {r.totalFilas} filas. Exporte a PDF o Excel para verlas todas.
                        </p>
                      )}
                    </div>
                  ) : <EmptyState title="Sin registros con estos filtros" />}
                </>
              )}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
