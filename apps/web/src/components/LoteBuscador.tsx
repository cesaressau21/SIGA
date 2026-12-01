import type { Trazabilidad } from '@siga/shared';
import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { extraerCodigo } from '../lib/qr';
import { type Operacion, OperacionLoteModal } from './OperacionesLote';
import { EscanerQR } from './EscanerQR';
import { Button, ErrorMessage, FilterInput, Modal } from './ui';

/**
 * Primero pide el lote (por código escrito o escaneando el QR) y después abre el
 * formulario de la operación sobre ese lote.
 */
export function OperacionPorCodigo({ operacion, open, onClose }: { operacion: Operacion; open: boolean; onClose: () => void }) {
  const [texto, setTexto] = useState('');
  const [lote, setLote] = useState<Trazabilidad['lote'] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [buscando, setBuscando] = useState(false);
  const [escanear, setEscanear] = useState(false);

  useEffect(() => {
    if (open) {
      setTexto('');
      setLote(null);
      setError(null);
      setEscanear(false);
    }
  }, [open]);

  const buscar = async (valor: string) => {
    const codigo = extraerCodigo(valor);
    if (!codigo) {
      setError(new Error('Escriba un código con el formato LOT-AAAA-000000'));
      return;
    }
    setBuscando(true);
    setError(null);
    try {
      const t = await api.get<Trazabilidad>(`/lotes/codigo/${codigo}`);
      if (operacion !== 'calidad' && t.lote.cantidadDisponible <= 0) {
        setError(new Error(`El lote ${t.lote.codigo} no tiene existencia disponible`));
      } else setLote(t.lote);
    } catch (e) {
      setError(e);
    } finally {
      setBuscando(false);
    }
  };

  if (!open) return null;
  if (lote) return <OperacionLoteModal lote={lote} operacion={operacion} onClose={onClose} />;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void buscar(texto);
  };

  return (
    <Modal open onClose={onClose} title="Seleccione el lote">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <FilterInput
          className="h-12 font-mono text-base"
          placeholder="LOT-2026-000001"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          aria-label="Código de lote"
          autoFocus
        />
        <div className="grid grid-cols-2 gap-2">
          <Button type="submit" loading={buscando}>Buscar lote</Button>
          <Button variant="secondary" onClick={() => setEscanear((v) => !v)}>{escanear ? 'Cerrar cámara' : 'Escanear QR'}</Button>
        </div>
        {escanear && (
          <EscanerQR
            onDetect={(v) => {
              setEscanear(false);
              setTexto(extraerCodigo(v) ?? v);
              void buscar(v);
            }}
          />
        )}
        <ErrorMessage error={error} />
      </form>
    </Modal>
  );
}
