import type { Trazabilidad } from '@siga/shared';
import { useQuery } from '@tanstack/react-query';
import { Camera, QrCode, Search } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { EscanerQR } from '../components/EscanerQR';
import { EstadoLoteBadge } from '../components/tablas';
import { Timeline } from '../components/Timeline';
import { Button, Card, ErrorMessage, FilterInput, PageHeader, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { LoteResumen } from './LoteDetalle';
import { extraerCodigo } from '../lib/qr';


export function TrazabilidadPage() {
  const { codigo } = useParams();
  const navigate = useNavigate();
  const [texto, setTexto] = useState(codigo ?? '');
  const [invalido, setInvalido] = useState(false);
  const [camara, setCamara] = useState(false);
  useEffect(() => setTexto(codigo ?? ''), [codigo]);

  const q = useQuery({
    queryKey: ['lotes', 'codigo', codigo],
    queryFn: () => api.get<Trazabilidad>(`/lotes/codigo/${codigo}`),
    enabled: !!codigo,
  });

  const buscar = (e: FormEvent) => {
    e.preventDefault();
    const c = extraerCodigo(texto);
    setInvalido(!c);
    if (c) navigate(`/trazabilidad/${c}`);
  };

  return (
    <>
      <PageHeader title="Trazabilidad" subtitle="Consulte el recorrido completo de un lote: cosecha, almacenamiento, calidad, mermas y distribución." />
      <Card className="mb-6">
        <form onSubmit={buscar} className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <QrCode className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <FilterInput
              className="h-12 pl-9 font-mono text-base"
              placeholder="LOT-2026-000001 o el contenido del QR"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              aria-label="Código de lote"
              autoFocus
            />
          </div>
          <Button type="submit" className="h-12" icon={<Search className="size-4" />}>Consultar</Button>
          <Button variant="secondary" className="h-12" icon={<Camera className="size-4" />} onClick={() => setCamara((v) => !v)}>
            {camara ? 'Cerrar cámara' : 'Escanear con cámara'}
          </Button>
        </form>
        {camara && (
          <div className="mx-auto mt-4 max-w-md">
            <EscanerQR
              onDetect={(valor) => {
                setCamara(false);
                const c = extraerCodigo(valor);
                setInvalido(!c);
                if (c) navigate(`/trazabilidad/${c}`);
              }}
            />
          </div>
        )}
        {invalido && <p className="mt-2 text-sm text-red-600">El código no es válido. Debe tener el formato LOT-AAAA-000000.</p>}
        <p className="mt-2 text-xs text-muted">También puede usar un lector de códigos conectado a la computadora: escanee con el cursor en el campo.</p>
      </Card>

      {codigo && (q.isLoading ? <Spinner /> : q.error ? <ErrorMessage error={q.error} /> : q.data && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card
            title={<span className="flex items-center gap-2 font-mono">{q.data.lote.codigo} <EstadoLoteBadge estado={q.data.lote.estado} /></span>}
            actions={<Link to={`/lotes/${q.data.lote.id}`} className="text-sm font-medium text-brand-700 hover:underline">Ver lote</Link>}
          >
            <LoteResumen t={q.data} />
          </Card>
          <Card title="Línea de tiempo" className="lg:col-span-2">
            <Timeline eventos={q.data.eventos} />
          </Card>
        </div>
      ))}
    </>
  );
}
