import { type Dashboard, UNIDAD_ETIQUETA, type Unidad } from '@siga/shared';
import { useQuery } from '@tanstack/react-query';
import { Boxes, HandCoins, PackageMinus, Tractor, Users, Warehouse } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Button, Card, EmptyState, ErrorMessage, FilterInput, FilterSelect, PageHeader, Spinner, StatCard } from '../components/ui';
import { api } from '../lib/api';
import { fmtCant, fmtFechaHora, fmtMoney, fmtNum, fmtPeriodo } from '../lib/format';
import { nombreCompleto, useCultivos, useProductoresOpciones } from '../lib/queries';

const COLORES = ['#1f4d2b', '#7cb342', '#c9a227', '#5b8fb9', '#a0522d'];
const ejes = { fontSize: 12, fill: '#5f6b62' };

const listaCant = (xs: { unidad: Unidad; cantidad: number }[]) =>
  xs.length ? xs.map((x) => fmtCant(x.cantidad, x.unidad)).join(' · ') : '0';

function ChartBox({ title, children, empty }: { title: string; children: React.ReactElement; empty: boolean }) {
  return (
    <Card title={title}>
      {empty ? (
        <EmptyState title="Sin datos para el periodo" />
      ) : (
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

export function DashboardPage() {
  const [f, setF] = useState({ desde: '', hasta: '', cultivoId: '', productorId: '' });
  const cultivos = useCultivos();
  const productores = useProductoresOpciones();
  const q = useQuery({
    queryKey: ['dashboard', f],
    queryFn: () => api.get<Dashboard>('/dashboard', f),
  });
  const d = q.data;

  // Una serie por unidad de medida (no se suman kg con cajas).
  const { evolucion, unidades } = useMemo(() => {
    const map = new Map<string, Record<string, number | string>>();
    const us = new Set<string>();
    for (const r of d?.cosechasPorPeriodo ?? []) {
      const row = map.get(r.periodo) ?? { periodo: fmtPeriodo(r.periodo), cosechas: 0 };
      row[r.unidad] = r.cantidad;
      row.cosechas = (row.cosechas as number) + r.cosechas;
      map.set(r.periodo, row);
      us.add(r.unidad);
    }
    return { evolucion: [...map.values()], unidades: [...us] };
  }, [d]);

  const etiquetar = <T extends { unidad: Unidad; cantidad: number }>(xs: T[], key: keyof T) =>
    xs.map((x) => ({ nombre: `${String(x[key])} (${x.unidad})`, cantidad: x.cantidad }));

  return (
    <>
      <PageHeader title="Panel principal" subtitle="Estado general de la asociación con información actualizada." />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-5">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Desde
          <FilterInput type="date" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Hasta
          <FilterInput type="date" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Cultivo
          <FilterSelect value={f.cultivoId} onChange={(e) => setF({ ...f, cultivoId: e.target.value })}>
            <option value="">Todos</option>
            {cultivos.data?.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </FilterSelect>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Productor
          <FilterSelect value={f.productorId} onChange={(e) => setF({ ...f, productorId: e.target.value })}>
            <option value="">Todos</option>
            {productores.data?.map((p) => <option key={p.id} value={p.id}>{nombreCompleto(p)}</option>)}
          </FilterSelect>
        </label>
        <div className="col-span-2 flex items-end md:col-span-1">
          <Button variant="secondary" className="w-full" onClick={() => setF({ desde: '', hasta: '', cultivoId: '', productorId: '' })}>
            Limpiar filtros
          </Button>
        </div>
      </div>

      <ErrorMessage error={q.error} />
      {q.isLoading || !d ? (
        !q.error && <Spinner />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Productores activos" value={fmtNum(d.totales.productores)} icon={<Users className="size-4" />} />
            <StatCard label="Cosechas" value={fmtNum(d.totales.cosechas)} icon={<Tractor className="size-4" />} />
            <StatCard label="Lotes registrados" value={fmtNum(d.totales.lotes)} hint={`${fmtNum(d.totales.lotesConExistencia)} con existencia`} icon={<Boxes className="size-4" />} />
            <StatCard label="Producto disponible" value={<span className="text-lg">{listaCant(d.existencias)}</span>} hint={`${d.totales.bodegas} bodegas activas`} icon={<Warehouse className="size-4" />} />
            <StatCard label="Mermas acumuladas" value={<span className="text-lg">{listaCant(d.mermas)}</span>} icon={<PackageMinus className="size-4" />} />
            <StatCard label="Jornaleros activos" value={fmtNum(d.totales.jornaleros)} icon={<Users className="size-4" />} />
            <StatCard label="Pagos pendientes" value={fmtMoney(d.totales.importePendientePago)} hint={`${d.totales.jornadasPendientesPago} jornadas sin pagar`} icon={<HandCoins className="size-4" />} />
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <ChartBox title="Cosechas por periodo" empty={!evolucion.length}>
              <BarChart data={evolucion}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e3e6df" />
                <XAxis dataKey="periodo" tick={ejes} />
                <YAxis allowDecimals={false} tick={ejes} width={40} />
                <Tooltip />
                <Bar dataKey="cosechas" name="Cosechas" fill={COLORES[0]} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ChartBox>

            <ChartBox title="Evolución de la producción" empty={!evolucion.length}>
              <LineChart data={evolucion}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e3e6df" />
                <XAxis dataKey="periodo" tick={ejes} />
                <YAxis tick={ejes} width={56} />
                <Tooltip formatter={(v) => fmtNum(Number(v))} />
                <Legend />
                {unidades.map((u, i) => (
                  <Line key={u} type="monotone" dataKey={u} name={UNIDAD_ETIQUETA[u as Unidad]} stroke={COLORES[i % COLORES.length]} strokeWidth={2.5} dot={{ r: 3 }} />
                ))}
              </LineChart>
            </ChartBox>

            <ChartBox title="Producción por cultivo" empty={!d.produccionPorCultivo.length}>
              <BarChart data={etiquetar(d.produccionPorCultivo, 'cultivo')} layout="vertical" margin={{ left: 24 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e3e6df" />
                <XAxis type="number" tick={ejes} />
                <YAxis type="category" dataKey="nombre" tick={ejes} width={120} />
                <Tooltip formatter={(v) => fmtNum(Number(v))} />
                <Bar dataKey="cantidad" name="Cantidad" fill={COLORES[1]} radius={[0, 4, 4, 0]} />
              </BarChart>
            </ChartBox>

            <ChartBox title="Producción por productor (10 principales)" empty={!d.produccionPorProductor.length}>
              <BarChart data={etiquetar(d.produccionPorProductor, 'productor')} layout="vertical" margin={{ left: 24 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e3e6df" />
                <XAxis type="number" tick={ejes} />
                <YAxis type="category" dataKey="nombre" tick={ejes} width={170} />
                <Tooltip formatter={(v) => fmtNum(Number(v))} />
                <Bar dataKey="cantidad" name="Cantidad" fill={COLORES[0]} radius={[0, 4, 4, 0]} />
              </BarChart>
            </ChartBox>

            <ChartBox title="Movimientos de inventario (número de registros)" empty={!d.movimientosPorPeriodo.length}>
              <BarChart data={d.movimientosPorPeriodo.map((m) => ({ ...m, periodo: fmtPeriodo(m.periodo) }))}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e3e6df" />
                <XAxis dataKey="periodo" tick={ejes} />
                <YAxis allowDecimals={false} tick={ejes} width={40} />
                <Tooltip />
                <Legend />
                <Bar dataKey="entradas" name="Entradas" fill={COLORES[0]} radius={[4, 4, 0, 0]} />
                <Bar dataKey="salidas" name="Salidas" fill={COLORES[3]} radius={[4, 4, 0, 0]} />
                <Bar dataKey="mermas" name="Mermas" fill={COLORES[4]} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ChartBox>

            <Card title="Existencias por bodega">
              {d.existenciasPorBodega.length ? (
                <ul className="divide-y divide-line">
                  {d.existenciasPorBodega.map((e) => (
                    <li key={`${e.bodega}-${e.unidad}`} className="flex justify-between py-2.5 text-sm">
                      <span className="font-medium">{e.bodega}</span>
                      <span className="tabular-nums text-muted">{fmtCant(e.cantidad, e.unidad)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState title="Sin existencias registradas" />
              )}
            </Card>
          </div>

          <Card title="Actividad reciente">
            {d.actividadReciente.length ? (
              <ul className="divide-y divide-line">
                {d.actividadReciente.map((a, i) => (
                  <li key={i} className="flex flex-wrap justify-between gap-2 py-2.5 text-sm">
                    <span>
                      <span className="font-medium">{a.descripcion}</span>
                      {a.usuario && <span className="text-muted"> · {a.usuario}</span>}
                    </span>
                    <span className="text-muted">{fmtFechaHora(a.fecha)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="Aún no hay actividad" />
            )}
          </Card>
        </div>
      )}
    </>
  );
}
