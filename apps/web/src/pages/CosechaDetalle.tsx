import { type CosechaDetalle, loteCrearSchema } from '@siga/shared';
import { useQuery } from '@tanstack/react-query';
import { PackagePlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { LotesTable } from '../components/tablas';
import { Button, Card, ErrorMessage, Input, Modal, PageHeader, Select, Spinner, StatCard, Volver } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { toNum, useSave, useZodForm } from '../lib/form';
import { fmtCant, fmtFecha, fmtFechaHora, unidadEtiqueta } from '../lib/format';
import { useBodegas } from '../lib/queries';

function GenerarLoteModal({ cosecha, open, onClose }: { cosecha: CosechaDetalle; open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const bodegas = useBodegas(true);
  const restante = Number((cosecha.cantidad - cosecha.cantidadEnLotes).toFixed(3));
  const form = useZodForm(loteCrearSchema, { cosechaId: cosecha.id, bodegaId: '', cantidad: '', ubicacion: '' });

  useEffect(() => {
    if (open) form.reset({ cosechaId: cosecha.id, bodegaId: bodegas.data?.[0]?.id ?? '', cantidad: String(restante), ubicacion: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const save = useSave(
    (d: unknown) => api.post<{ id: string }>('/lotes', d),
    [['cosechas'], ['lotes'], ['dashboard'], ['bodegas']],
    (l) => navigate(`/lotes/${l.id}`),
  );
  const guardar = () => {
    const payload = { ...form.values, cantidad: toNum(form.values.cantidad), clientId: crypto.randomUUID() };
    if (form.validate(payload)) save.mutate(payload, { onError: form.setServerErrors });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Generar lote"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={guardar} loading={save.isPending}>Generar lote y QR</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          Restan <strong className="text-ink">{fmtCant(restante, cosecha.unidad)}</strong> de esta cosecha por asignar a lotes.
        </p>
        <Select label="Bodega" required value={form.values.bodegaId} onChange={(e) => form.set('bodegaId', e.target.value)} error={form.errors.bodegaId}>
          <option value="">Seleccione…</option>
          {bodegas.data?.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
        </Select>
        <Input label={`Cantidad (${unidadEtiqueta(cosecha.unidad)})`} required inputMode="decimal" value={form.values.cantidad} onChange={(e) => form.set('cantidad', e.target.value)} error={form.errors.cantidad} />
        <Input label="Ubicación dentro de la bodega" placeholder="Ej. Pasillo 2, rack B" value={form.values.ubicacion} onChange={(e) => form.set('ubicacion', e.target.value)} error={form.errors.ubicacion} />
        <ErrorMessage error={save.error} />
      </div>
    </Modal>
  );
}

export function CosechaDetallePage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const [generar, setGenerar] = useState(false);
  const q = useQuery({ queryKey: ['cosechas', id], queryFn: () => api.get<CosechaDetalle>(`/cosechas/${id}`) });

  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorMessage error={q.error} />;
  const c = q.data;
  const restante = Number((c.cantidad - c.cantidadEnLotes).toFixed(3));

  return (
    <>
      <PageHeader
        back={<Volver to="/cosechas" label="Cosechas" />}
        title={`Cosecha ${c.codigo}`}
        subtitle={`${c.cultivo.nombre} · ${c.productor.nombre} · ${fmtFecha(c.fecha)}`}
        actions={
          can('lotes', 'crear') && restante > 0 && (
            <Button icon={<PackagePlus className="size-4" />} onClick={() => setGenerar(true)}>Generar lote</Button>
          )
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Cantidad cosechada" value={fmtCant(c.cantidad, c.unidad)} />
        <StatCard label="Asignado a lotes" value={fmtCant(c.cantidadEnLotes, c.unidad)} hint={`${c.lotes} lote(s)`} />
        <StatCard label="Por asignar" value={fmtCant(restante, c.unidad)} />
        <StatCard label="Registró" value={<span className="text-lg">{c.registradoPor.nombre}</span>} hint={fmtFechaHora(c.createdAt)} />
      </div>
      {c.observaciones && (
        <Card title="Observaciones" className="mb-6">
          <p className="text-sm">{c.observaciones}</p>
        </Card>
      )}
      <Card title="Lotes generados">
        <LotesTable rows={c.detalleLotes} compacto />
      </Card>
      <GenerarLoteModal cosecha={c} open={generar} onClose={() => setGenerar(false)} />
    </>
  );
}
